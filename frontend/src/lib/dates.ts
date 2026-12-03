function parseDateOnly(isoOrDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoOrDate);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(year, month - 1, day);
}

export function formatDisplayDate(isoOrDate: string | undefined | null): string {
  if (!isoOrDate) return '—';
  const dateOnly = parseDateOnly(isoOrDate.slice(0, 10));
  const parsed = isoOrDate.length === 10 && dateOnly ? dateOnly : new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
  }).format(parsed);
}

export function todayUtcInputValue(): string {
  return new Date().toISOString().slice(0, 10);
}

export function formatDateTime(isoOrDate: string | undefined | null): string {
  if (!isoOrDate) return '—';
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return isoOrDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function toDateInputValue(isoOrDate: string | undefined | null): string {
  if (!isoOrDate) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrDate)) return isoOrDate;
  const parsed = new Date(isoOrDate);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
}
