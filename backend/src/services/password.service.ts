import bcrypt from 'bcrypt';
import { env } from '../config/env';

export function hashPassword(plain: string, rounds: number = env.BCRYPT_ROUNDS): Promise<string> {
  return bcrypt.hash(plain, rounds);
}

export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

let dummyHash: Promise<string> | undefined;

/**
 * Burn the same CPU as a real verification when the email is unknown, so
 * response time does not reveal which emails are registered.
 */
export async function verifyAgainstDummy(plain: string): Promise<void> {
  dummyHash ??= hashPassword('not-a-real-password');
  await bcrypt.compare(plain, await dummyHash);
}
