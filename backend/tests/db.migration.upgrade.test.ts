import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Client } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

/**
 * Proves the vendor / SUBMITTED / item-name migration upgrades a database that already holds
 * data written under the OLD schema (status PENDING_APPROVAL, line items with only a
 * description). It replays the migrations inside a throwaway schema, so the shared test
 * database used by the other suites is untouched.
 */
const SCHEMA = 'mig_upgrade_test';
const NEW_MIGRATION = '20261202000005_vendor_submitted_status_line_item_name';
const migrationsDir = join(process.cwd(), 'prisma', 'migrations');
const folders = readdirSync(migrationsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort();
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

describe('migration: vendor_name + SUBMITTED + item_name (upgrade of existing data)', () => {
  it('runs on top of the original Module 1 / Module 2 migrations (later migrations are tested separately)', () => {
    expect(folders).toContain(NEW_MIGRATION);
    expect(folders.indexOf(NEW_MIGRATION)).toBeGreaterThan(0);
  });

  it('keeps existing rows: PENDING_APPROVAL becomes SUBMITTED and descriptions become item names', async () => {
    for (const folder of folders.filter((f) => f < NEW_MIGRATION)) await client.query(sql(folder));

    const user = await client.query(
      `INSERT INTO users (name, email, password_hash, role, updated_at) VALUES ('Rita', 'rita@example.com', 'x', 'REQUESTER', now()) RETURNING id`,
    );
    const userId = user.rows[0].id as string;
    const draft = await client.query(`INSERT INTO requisitions (title, requester_id, updated_at) VALUES ('Old draft', $1, now()) RETURNING id`, [userId]);
    const pending = await client.query(
      `INSERT INTO requisitions (title, requester_id, status, submitted_at, total_amount, updated_at)
       VALUES ('Old submitted', $1, 'PENDING_APPROVAL', now(), 30.00, now()) RETURNING id`,
      [userId],
    );
    await client.query(
      `INSERT INTO requisition_line_items (requisition_id, line_number, description, quantity, unit_price, line_total, updated_at)
       VALUES ($1, 1, 'Legacy laptop', 3, 10.00, 30.00, now())`,
      [pending.rows[0].id],
    );

    await client.query(sql(NEW_MIGRATION));

    const reqs = await client.query(`SELECT title, status::text AS status, vendor_name FROM requisitions ORDER BY title`);
    expect(reqs.rows).toEqual([
      { title: 'Old draft', status: 'DRAFT', vendor_name: '' },
      { title: 'Old submitted', status: 'SUBMITTED', vendor_name: '' },
    ]);
    expect(draft.rows).toHaveLength(1);

    const lines = await client.query(`SELECT item_name, description, line_total::text AS line_total FROM requisition_line_items`);
    expect(lines.rows).toEqual([{ item_name: 'Legacy laptop', description: 'Legacy laptop', line_total: '30.00' }]);
  });

  it('keeps the submitted-state CHECK working after the enum rename', async () => {
    const userId = (await client.query(`SELECT id FROM users LIMIT 1`)).rows[0].id as string;
    await expect(
      client.query(`INSERT INTO requisitions (title, requester_id, status, total_amount, updated_at) VALUES ('Bad', $1, 'SUBMITTED', 5, now())`, [userId]),
    ).rejects.toThrow(/requisitions_submitted_state_chk/);
    await expect(
      client.query(`INSERT INTO requisitions (title, requester_id, status, updated_at) VALUES ('Bad', $1, 'PENDING_APPROVAL', now())`, [userId]),
    ).rejects.toThrow(/invalid input value for enum/);
  });
});
