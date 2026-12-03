import { describe, expect, it } from 'vitest';
import { computeLineTotal, exceedsMaxMoney, sumMoney } from '../src/utils/money';

describe('money arithmetic (exact Decimal, no floats)', () => {
  it('multiplies without float drift', () => {
    expect(0.1 * 3).not.toBe(0.3); // the bug we are avoiding
    expect(computeLineTotal('3', '0.10').toFixed(2)).toBe('0.30');
    expect(computeLineTotal('3', '1299.99').toFixed(2)).toBe('3899.97');
  });

  it('rounds the line total half-up to 2 decimals', () => {
    expect(computeLineTotal('1.5', '0.01').toFixed(2)).toBe('0.02'); // 0.015
    expect(computeLineTotal('0.5', '0.01').toFixed(2)).toBe('0.01'); // 0.005
    expect(computeLineTotal('1.005', '1.00').toFixed(2)).toBe('1.01'); // float math gives 1.00
    expect(computeLineTotal('0.333', '1.00').toFixed(2)).toBe('0.33');
    expect(computeLineTotal('2.675', '1.00').toFixed(2)).toBe('2.68'); // float math gives 2.67
    // exact products of x.xx5 that binary floats land just BELOW: 1.005 * 3 = 3.0149999999999997
    expect(1.005 * 3).toBeLessThan(3.015);
    expect(computeLineTotal('1.005', '3.00').toFixed(2)).toBe('3.02');
    expect(computeLineTotal('2.675', '3.00').toFixed(2)).toBe('8.03'); // 8.025 exactly
  });

  it('is exact with full-width operands (beyond decimal.js default 20 digits and beyond float precision)', () => {
    // quantity 123456789.123 -> 123456789123 thousandths; price 98765432109.87 -> 9876543210987 hundredths.
    const product = 123456789123n * 9876543210987n; // exact, in 1e-5 units
    const cents = (product + 500n) / 1000n; // half-up to cents
    const expected = `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`;
    expect(expected.replace('.', '').length).toBeGreaterThan(20); // more digits than the default precision keeps
    expect(computeLineTotal('123456789.123', '98765432109.87').toFixed(2)).toBe(expected);
  });

  it('sums exactly', () => {
    expect(sumMoney(Array.from({ length: 10 }, () => '0.10')).toFixed(2)).toBe('1.00');
    expect(sumMoney(['3899.97', '448.50']).toFixed(2)).toBe('4348.47');
    expect(sumMoney([]).toFixed(2)).toBe('0.00');
  });

  it('detects values above DECIMAL(14,2)', () => {
    expect(exceedsMaxMoney('999999999999.99')).toBe(false);
    expect(exceedsMaxMoney('1000000000000.00')).toBe(true);
  });
});
