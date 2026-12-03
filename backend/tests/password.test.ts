import { describe, expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/services/password.service';

describe('password hashing (bcrypt)', () => {
  it('produces a bcrypt hash that is not the plaintext', async () => {
    const hash = await hashPassword('CorrectHorse1');
    expect(hash).not.toBe('CorrectHorse1');
    expect(hash).toMatch(/^\$2[aby]\$04\$/); // cost 4 in the test environment
  });

  it('verifies the right password and rejects the wrong one', async () => {
    const hash = await hashPassword('CorrectHorse1');
    expect(await verifyPassword('CorrectHorse1', hash)).toBe(true);
    expect(await verifyPassword('correcthorse1', hash)).toBe(false);
    expect(await verifyPassword('', hash)).toBe(false);
  });

  it('salts each hash: same password, different hashes, both verify', async () => {
    const [a, b] = await Promise.all([hashPassword('CorrectHorse1'), hashPassword('CorrectHorse1')]);
    expect(a).not.toBe(b);
    expect(await verifyPassword('CorrectHorse1', a)).toBe(true);
    expect(await verifyPassword('CorrectHorse1', b)).toBe(true);
  });
});
