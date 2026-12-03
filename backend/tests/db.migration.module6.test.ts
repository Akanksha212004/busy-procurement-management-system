import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Proves the Module 6 migrations upgrade a database that already holds Module 1-5 data: the existing rows keep
 * working, the audit trail is back-filled with the creation / submission / partial-delivery events that could
 * not have been recorded before, and the new triggers / constraints are live afterwards. Runs in a throwaway
 * schema, so the shared test database is untouched.
 */
const SCHEMA = 'mig_module6_test';
const FIRST = '20261202000010_add_audit_timeline_event_types';
const SECOND = '20261202000011_add_overdue_alerts_audit_timeline';
const migrationsDir = join(process.cwd(), 'prisma', 'migrations');
const folders = readdirSync(migrationsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const sql = (folder: string) => readFileSync(join(migrationsDir, folder, 'migration.sql'), 'utf8');

let client: Client;
const ids: Record<string, string> = {};

beforeAll(async () => {
  client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  await client.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}; SET search_path TO ${SCHEMA}`);
});

afterAll(async () => {
  await client.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await client.end();
});

const one = async (text: string, params: unknown[] = []) => (await client.query(text, params)).rows[0];

describe('migration: Module 6 (audit timeline + alert dismissals) on top of existing data', () => {
  it('the two migrations are the last ones and run after everything from Modules 1-5', () => {
    expect(folders.slice(-2)).toEqual([FIRST, SECOND]);
  });

  it('seeds Module 1-5 data under the OLD schema', async () => {
    for (const folder of folders.filter((f) => f < FIRST)) await client.query(sql(folder));
    ids['rita'] = (await one(`INSERT INTO users (name,email,password_hash,role,updated_at) VALUES ('Rita','rita@example.com','x','REQUESTER',now()) RETURNING id`)).id;
    ids['alan'] = (await one(`INSERT INTO users (name,email,password_hash,role,approval_limit,updated_at) VALUES ('Alan','alan@example.com','x','APPROVER',1000,now()) RETURNING id`)).id;

    ids['draft'] = (await one(`INSERT INTO requisitions (title,requester_id,updated_at,created_at) VALUES ('Old draft',$1,now(),'2026-01-01T10:00:00Z') RETURNING id`, [ids['rita']])).id;

    const ordered = (id: string, title: string) =>
      client.query(
        `INSERT INTO requisitions (id,title,requester_id,status,submitted_at,total_amount,assigned_approver_id,assigned_at,decided_at,decided_by_id,ordered_at,ordered_by_id,expected_delivery_date,updated_at,created_at)
         VALUES ($1,$2,$3,'ORDERED','2026-01-02T10:00:00Z',100.00,$4,'2026-01-02T11:00:00Z','2026-01-03T10:00:00Z',$4,'2026-01-04T10:00:00Z',$4,'2026-02-01',now(),'2026-01-01T09:00:00Z')`,
        [id, title, ids['rita'], ids['alan']],
      );
    ids['partial'] = (await one(`SELECT gen_random_uuid() AS id`)).id;
    ids['done'] = (await one(`SELECT gen_random_uuid() AS id`)).id;
    await ordered(ids['partial']!, 'Old partially received');
    await ordered(ids['done']!, 'Old fully received');

    for (const key of ['partial', 'done']) {
      const line = await one(
        `INSERT INTO requisition_line_items (requisition_id,line_number,item_name,quantity,unit_price,line_total,updated_at) VALUES ($1,1,'Widget',10,10.00,100.00,now()) RETURNING id`,
        [ids[key]],
      );
      ids[`${key}Line`] = line.id;
      const receipts = key === 'partial' ? [[3, '2026-01-10T10:00:00Z', 'first']] : [[6, '2026-01-10T10:00:00Z', 'first'], [4, '2026-01-12T10:00:00Z', 'last']];
      for (const [qty, at, comment] of receipts as Array<[number, string, string]>) {
        const receipt = await one(
          `INSERT INTO requisition_receipts (requisition_id,received_by_id,receiver_name,receiver_role,received_at,comment,created_at) VALUES ($1,$2,'Rita','REQUESTER',$3,$4,$3) RETURNING id`,
          [ids[key], ids['rita'], at, comment],
        );
        await client.query(`INSERT INTO requisition_receipt_lines (receipt_id,requisition_id,line_item_id,quantity) VALUES ($1,$2,$3,$4)`, [receipt.id, ids[key], line.id, qty]);
      }
      await client.query(`UPDATE requisition_line_items SET received_quantity = $2 WHERE id = $1`, [line.id, key === 'partial' ? 3 : 10]);
    }
    await client.query(`UPDATE requisitions SET status='RECEIVED', received_at='2026-01-12T10:00:00Z' WHERE id=$1`, [ids['done']]);
    await client.query(
      `INSERT INTO requisition_audit_events (requisition_id,event_type,actor_id,actor_name,actor_role,previous_status,new_status,created_at)
       VALUES ($1,'RECEIVED',$2,'Rita','REQUESTER','ORDERED','RECEIVED','2026-01-12T10:00:01Z')`,
      [ids['done'], ids['rita']],
    );
  });

  it('applies both migrations to that data without error', async () => {
    await client.query(sql(FIRST));
    await client.query(sql(SECOND));
  });

  it('back-fills CREATED for every requisition and SUBMITTED for every submitted one, at their original times', async () => {
    const created = await client.query(`SELECT requisition_id, created_at, details, actor_id FROM requisition_audit_events WHERE event_type='CREATED'`);
    expect(created.rows).toHaveLength(3);
    expect(created.rows.every((r) => r.details.backfilled === true && r.actor_id === ids['rita'])).toBe(true);
    expect(created.rows.find((r) => r.requisition_id === ids['draft'])!.created_at.toISOString()).toBe('2026-01-01T10:00:00.000Z');

    const submitted = await client.query(`SELECT requisition_id, created_at FROM requisition_audit_events WHERE event_type='SUBMITTED' ORDER BY requisition_id`);
    expect(submitted.rows.map((r) => r.requisition_id).sort()).toEqual([ids['partial'], ids['done']].sort());
    expect(submitted.rows.every((r) => r.created_at.toISOString() === '2026-01-02T10:00:00.000Z')).toBe(true);
  });

  it('back-fills PARTIALLY_RECEIVED for every delivery except the one that completed the order (it already has RECEIVED)', async () => {
    // Both first deliveries share one timestamp in the seed data, so order by requisition, not by time.
    const rows = await client.query(
      `SELECT requisition_id, comment, details FROM requisition_audit_events WHERE event_type='PARTIALLY_RECEIVED' ORDER BY (requisition_id = $1) DESC`,
      [ids['partial']],
    );
    expect(rows.rows.map((r) => [r.requisition_id === ids['partial'] ? 'partial' : 'done', r.comment])).toEqual([['partial', 'first'], ['done', 'first']]);
    const detail = rows.rows[0].details;
    expect(detail).toMatchObject({ backfilled: true, lines: [{ lineItemId: ids['partialLine'], lineNumber: 1, itemName: 'Widget' }] });
    expect(Number(detail.lines[0].quantity)).toBe(3);
    expect(detail.receiptId).toEqual(expect.any(String));
    expect(await client.query(`SELECT 1 FROM requisition_audit_events WHERE event_type='RECEIVED'`).then((r) => r.rowCount)).toBe(1);
  });

  it('leaves existing events untouched and gives them (and the new ones) a sequence number', async () => {
    const received = await one(`SELECT created_at, details, seq FROM requisition_audit_events WHERE event_type='RECEIVED'`);
    expect(received.details).toBeNull();
    expect(received.seq).toEqual(expect.any(Number));
    const dup = await one(`SELECT count(*)::int AS n FROM (SELECT seq FROM requisition_audit_events GROUP BY seq HAVING count(*) > 1) x`);
    expect(dup.n).toBe(0);
  });

  it('starts every existing requisition at due_date_revision 0 and allows no dismissals yet', async () => {
    expect((await one(`SELECT max(due_date_revision)::int AS m FROM requisitions`)).m).toBe(0);
    expect((await one(`SELECT count(*)::int AS n FROM requisition_alert_dismissals`)).n).toBe(0);
  });

  it('the new rules are live: revision trigger, dismissal rules, new audit transitions, append-only', async () => {
    await client.query(`UPDATE requisitions SET expected_delivery_date='2026-03-01' WHERE id=$1`, [ids['partial']]);
    expect((await one(`SELECT due_date_revision AS r FROM requisitions WHERE id=$1`, [ids['partial']])).r).toBe(1);

    // stale revision refused, current revision accepted, then immutable
    const insert = (revision: number, requisition = ids['partial']) =>
      client.query(`INSERT INTO requisition_alert_dismissals (requisition_id,due_date_revision,due_date,dismissed_by_id,dismisser_name,dismisser_role) VALUES ($1,$2,'2026-03-01',$3,'Alan','APPROVER')`, [requisition, revision, ids['alan']]);
    await expect(insert(0)).rejects.toThrow(/stale dismissal/);
    await expect(insert(1, ids['draft'])).rejects.toThrow(/ORDERED/);
    await insert(1);
    await expect(client.query(`UPDATE requisition_alert_dismissals SET comment='x'`)).rejects.toThrow(/append-only/);
    await expect(client.query(`DELETE FROM requisition_alert_dismissals`)).rejects.toThrow(/append-only/);

    await expect(
      client.query(`INSERT INTO requisition_audit_events (requisition_id,event_type,actor_id,actor_name,actor_role,previous_status,new_status) VALUES ($1,'SUBMITTED',$2,'Rita','REQUESTER','ORDERED','ORDERED')`, [ids['partial'], ids['rita']]),
    ).rejects.toThrow(/transition_chk/);
  });
});
