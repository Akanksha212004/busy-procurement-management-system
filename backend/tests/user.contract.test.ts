import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/lib/prisma';
import { createUser } from '../src/services/auth.service';
import { browserClient } from './helpers/http';
import { REQUESTER_PASSWORD, resetDatabase } from './helpers/db';

const app = createApp();
const valid = { name: 'Rita Requester', email: 'rita@example.com', password: 'Str0ngPassword' };

/** The frontend `User` contract: every key below must always be present with this type. */
function expectUserContract(user: Record<string, unknown>) {
  expect(user).toEqual(
    expect.objectContaining({
      id: expect.any(String),
      name: expect.any(String),
      email: expect.any(String),
      initials: expect.any(String),
      role: expect.stringMatching(/^(REQUESTER|APPROVER)$/),
      department: expect.any(String),
      createdAt: expect.any(String),
    }),
  );
}

beforeEach(resetDatabase);

describe('User.department contract', () => {
  it('register returns department "" when omitted (never undefined/null)', async () => {
    const res = await browserClient(app).post('/api/auth/register').send(valid);
    expect(res.status).toBe(201);
    expectUserContract(res.body.data.user);
    expect(res.body.data.user.department).toBe('');
  });

  it('register accepts, trims and stores a department', async () => {
    const res = await browserClient(app)
      .post('/api/auth/register')
      .send({ ...valid, department: '  Finance  ' });
    expect(res.status).toBe(201);
    expect(res.body.data.user.department).toBe('Finance');
    const row = await prisma.user.findUniqueOrThrow({ where: { email: valid.email } });
    expect(row.department).toBe('Finance');
  });

  it('register rejects a department over 100 characters with field details', async () => {
    const res = await browserClient(app)
      .post('/api/auth/register')
      .send({ ...valid, department: 'x'.repeat(101) });
    expect(res.status).toBe(400);
    expect(res.body.details.department).toBeDefined();
  });

  it('register still rejects role / approvalLimit injection', async () => {
    const res = await browserClient(app)
      .post('/api/auth/register')
      .send({ ...valid, department: 'Finance', role: 'APPROVER' });
    expect(res.status).toBe(400);
    expect(res.body.details.role).toBeDefined();
  });

  it('login and /auth/me both return department, matching the stored value', async () => {
    await createUser({ name: 'Alan Approver', email: 'alan@example.com', password: REQUESTER_PASSWORD, role: 'APPROVER', approvalLimit: '100.00', department: 'Operations' });
    const client = browserClient(app);
    const login = await client.post('/api/auth/login').send({ email: 'alan@example.com', password: REQUESTER_PASSWORD });
    expect(login.status).toBe(200);
    expectUserContract(login.body.data.user);
    expect(login.body.data.user.department).toBe('Operations');

    const me = await client.get('/api/auth/me');
    expect(me.status).toBe(200);
    expectUserContract(me.body.data);
    expect(me.body.data.department).toBe('Operations');
  });

  it('users created without a department (legacy callers / rows) read back as ""', async () => {
    const user = await createUser({ name: 'Old User', email: 'old@example.com', password: REQUESTER_PASSWORD, role: 'REQUESTER' });
    expect(user.department).toBe('');
  });
});
