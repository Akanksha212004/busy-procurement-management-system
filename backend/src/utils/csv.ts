/**
 * Minimal, dependency-free CSV writer (RFC 4180) with spreadsheet formula-injection protection.
 *
 * A cell that starts with `=`, `+`, `-`, `@`, TAB or CR is interpreted as a formula by Excel / Sheets /
 * LibreOffice, so free text that a user typed (item names, vendor names, titles ...) could execute when
 * the exported file is opened (CSV injection, OWASP). Such strings are prefixed with a single quote.
 * Numbers produced by the server are written as-is and are never prefixed.
 */

const FORMULA_TRIGGER = /^[=+\-@\t\r]/;
// Control characters other than TAB / LF / CR have no business in a CSV cell.
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export type CsvValue = string | number | null | undefined;

/** Defuse a user-controlled string so a spreadsheet shows it as text instead of evaluating it. */
export function neutralizeFormula(text: string): string {
  return FORMULA_TRIGGER.test(text) ? `'${text}` : text;
}

export function csvCell(value: CsvValue): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  const safe = neutralizeFormula(value.replace(CONTROL_CHARS, ''));
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** One record, terminated by CRLF as RFC 4180 specifies. */
export function csvRow(values: readonly CsvValue[]): string {
  return `${values.map(csvCell).join(',')}\r\n`;
}

/** UTF-8 byte order mark: makes Excel open the file as UTF-8 (accents, non-Latin names) instead of ANSI. */
export const CSV_BOM = '\uFEFF';
