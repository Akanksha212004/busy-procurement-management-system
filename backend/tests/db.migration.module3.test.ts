import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Proves the two Module 3 migrations upgrade a database that already holds Module 2 data
 * (a draft and a SUBMITTED requisition with a line). Replayed in a throwaway schema so the
 * shared test database used by the other suites is untouched.
 */
const SCHEMA = 'mig_module3_test';
const STATUS_MIGRATION = '20261202000006_add_requisition_decision_statuses';
const WORKFLOW_MIGRATION = '20261202000007_add_approval_workflow';
const migrationsDir = join(process.cwd(), 'prisma', 'migrations');
const folders = readdirSync(migrationsDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
const sql = (folder: string) => readFileSync(join(migrationsDir, folder, 'migration.sql'), 'utf8');

let client: Client;

beforeAll(async () => {
  client = new Client({ connectionString: process.env.TEST_DATABASE_URL });
  await client.connect();
  await client.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE; CREATE SCHEMA ${SCHEMA}; SET search_path TO ${SCHEMA}`);
});

afterAll(async () => {
  await client.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await client.end();
});

describe('migrations: approval workflow (upgrade of existing Module 2 data)', () => {
  it('are ordered after the Module 2 migrations, status values first', () => {
    expect(folders.indexOf(STATUS_MIGRATION)).toBeGreaterThan(folders.indexOf('20261202000005_vendor_submitted_status_line_item_name'));
    expect(folders.indexOf(WORKFLOW_MIGRATION)).toBe(folders.indexOf(STATUS_MIGRATION) + 1);
  });

  it('keep existing rows and add the new columns as NULL', async () => {
    for (const folder of folders.filter((f) => f < STATUS_MIGRATION)) await client.query(sql(folder));
    const user = await client.query(
      `INSERT INTO users (name, email, password_hash, role, updated_at) VALUES ('Rita', 'rita@example.com', 'x', 'REQUESTER', now()) RETURNING id`,
    );
    const userId = user.rows[0].id as string;
    await client.query(`INSERT INTO requisitions (title, requester_id, updated_at) VALUES ('Old draft', $1, now())`, [userId]);
    await client.query(
      `INSERT INTO requisitions (title, requester_id, status, submitted_at, total_amount, updated_at)
       VALUES ('Old submitted', $1, 'SUBMITTED', now(), 30.00, now())`,
      [userId],
    );

    await client.query(sql(STATUS_MIGRATION));
    await client.query(sql(WORKFLOW_MIGRATION));

    const rows = await client.query(
      `SELECT title, status::text AS status, assigned_approver_id, assigned_at, decided_at, decided_by_id, decision_comment
       FROM requisitions ORDER BY title`,
    );
    expect(rows.rows).toEqual([
      { title: 'Old draft', status: 'DRAFT', assigned_approver_id: null, assigned_at: null, decided_at: null, decided_by_id: null, decision_comment: null },
      { title: 'Old submitted', status: 'SUBMITTED', assigned_approver_id: null, assigned_at: null, decided_at: null, decided_by_id: null, decision_comment: null },
    ]);
  });

  it('extend the status enum to DRAFT, SUBMITTED, APPROVED, REJECTED', async () => {
    const labels = await client.query(
      `SELECT e.enumlabel FROM pg_enum e JOIN pg_type t ON t.oid = e.enumtypid JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE t.typname = 'requisition_status' AND n.nspname = $1 ORDER BY e.enumsortorder`,
      [SCHEMA],
    );
    expect(labels.rows.map((r) => r.enumlabel)).toEqual(['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED']);
  });

  it('leave the new rules enforced on upgraded data, and the audit table append-only', async () => {
    const userId = (await client.query(`SELECT id FROM users LIMIT 1`)).rows[0].id as string;
    const submitted = (await client.query(`SELECT id FROM requisitions WHERE title = 'Old submitted'`)).rows[0].id as string;
    await expect(client.query(`UPDATE requisitions SET status = 'APPROVED' WHERE id = $1`, [submitted])).rejects.toThrow(/requisitions_decision_state_chk/);
    await client.query(
      `INSERT INTO requisition_audit_events (requisition_id, event_type, actor_id, actor_name, actor_role, previous_status, new_status, assigned_approver_id)
       VALUES ($1, 'APPROVER_ASSIGNED', $2, 'Rita', 'REQUESTER', 'SUBMITTED', 'SUBMITTED', $2)`,
      [submitted, userId],
    );
    await expect(client.query(`DELETE FROM requisition_audit_events`)).rejects.toThrow(/append-only/);
  });
});
