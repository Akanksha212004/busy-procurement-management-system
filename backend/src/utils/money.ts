import { Prisma } from '../generated/prisma/client';

/**
 * Exact decimal arithmetic for money. Prisma's default Decimal keeps 20 significant digits,
 * which is not enough for quantity (12,3) x unit price (14,2) before rounding, so this works
 * on a clone with 40 digits of precision and half-up rounding. Floats are never used.
 */
const Dec = Prisma.Decimal.clone({ precision: 40, rounding: Prisma.Decimal.ROUND_HALF_UP });

/** Largest value that fits DECIMAL(14,2) (and the approval limit's 12 integer digits). */
export const MAX_MONEY = new Dec('999999999999.99');

/** quantity x unitPrice, rounded half-up to 2 decimals. Inputs are exact decimal strings. */
export function computeLineTotal(quantity: string, unitPrice: string): Prisma.Decimal {
  const total = new Dec(quantity).mul(new Dec(unitPrice)).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  return new Prisma.Decimal(total.toFixed(2));
}

/** Exact sum of already-rounded line totals. */
export function sumMoney(values: Array<Prisma.Decimal | string>): Prisma.Decimal {
  const total = values.reduce<InstanceType<typeof Dec>>((acc, value) => acc.plus(new Dec(value.toString())), new Dec(0));
  return new Prisma.Decimal(total.toFixed(2));
}

export function exceedsMaxMoney(value: Prisma.Decimal | string): boolean {
  return new Dec(value.toString()).greaterThan(MAX_MONEY);
}

/** JSON number for the frontend (same convention as approvalLimit); exact for <= 14 significant digits. */
export function moneyToNumber(value: Prisma.Decimal): number {
  return value.toNumber();
}
