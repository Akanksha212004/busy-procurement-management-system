import { describe, expect, it } from 'vitest';
import { CSV_BOM, csvCell, csvRow, neutralizeFormula } from '../src/utils/csv';
import { parseCsv } from './helpers/csv';

describe('csv utility', () => {
  it('leaves plain text and numbers alone', () => {
    expect(csvCell('Office chairs')).toBe('Office chairs');
    expect(csvCell(42)).toBe('42');
    expect(csvCell(0)).toBe('0');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  it('quotes cells containing commas, quotes or line breaks and doubles embedded quotes', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('line1\nline2')).toBe('"line1\nline2"');
    expect(csvCell('line1\r\nline2')).toBe('"line1\r\nline2"');
  });

  it.each(['=1+1', '+1', '-1', '@SUM(A1)', '\tcmd', '\rcmd', '=HYPERLINK("http://x","y")'])(
    'neutralises the spreadsheet formula trigger %j',
    (value) => {
      expect(neutralizeFormula(value).startsWith("'")).toBe(true);
      expect(csvCell(value).replace(/^"/, '').startsWith("'")).toBe(true);
    },
  );

  it('does not prefix text that merely contains a trigger character later on', () => {
    expect(csvCell('a=b')).toBe('a=b');
    expect(csvCell('x-ray')).toBe('x-ray');
    expect(csvCell('mail@example.com')).toBe('mail@example.com');
  });

  it('never prefixes real numbers (the server only writes non-negative exact values)', () => {
    expect(csvCell(-5)).toBe('-5');
  });

  it('strips control characters but keeps TAB inside text', () => {
    expect(csvCell('a\u0000b\u0007c')).toBe('abc');
    expect(csvCell('a\tb')).toBe('a\tb');
  });

  it('writes CRLF-terminated records that round-trip through a strict parser', () => {
    const cells = ['plain', 'with,comma', 'with "quote"', 'multi\nline', '', '=evil()'];
    const line = csvRow(cells);
    expect(line.endsWith('\r\n')).toBe(true);
    const [parsed] = parseCsv(CSV_BOM + line);
    expect(parsed).toEqual(['plain', 'with,comma', 'with "quote"', 'multi\nline', '', "'=evil()"]);
  });
});
