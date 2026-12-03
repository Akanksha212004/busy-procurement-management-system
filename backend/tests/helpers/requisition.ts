import { createApp } from '../../src/app';
import { browserClient } from './http';

export const FUTURE_DATE = '2099-12-31';

export type Client = ReturnType<typeof browserClient>;

/** A browser-like client that is already signed in through the REAL /api/auth/login. */
export async function signIn(email: string, password: string): Promise<Client> {
  const client = browserClient(createApp());
  const res = await client.post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`test sign-in failed for ${email}: ${res.status}`);
  return client;
}

export function validPayload(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Laptops for the design team',
    description: 'Replacement of 3-year-old machines',
    priority: 'HIGH',
    neededBy: FUTURE_DATE,
    lineItems: [
      { itemName: 'Laptop 14 inch', quantity: 3, unit: 'each', unitPrice: '1299.99' },
      { itemName: 'USB-C dock', quantity: '3', unitPrice: 149.5 },
    ],
    ...overrides,
  };
}

export async function createDraft(client: Client, overrides: Record<string, unknown> = {}) {
  const res = await client.post('/api/requisitions').send(validPayload(overrides));
  if (res.status !== 201) throw new Error(`createDraft failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.data as {
    id: string;
    status: string;
    totalAmount: number;
    lineItems: Array<{ id: string; lineNumber: number; lineTotal: number }>;
  };
}
