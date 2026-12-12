export function localDate(value = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

export function startOfDay(value: Date | string): Date {
  const date = typeof value === 'string' ? new Date(value + 'T00:00:00') : new Date(value);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function isDate(value: unknown): boolean {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && localDate(startOfDay(value)) === value;
}

export function addMonths(date: Date, months: number, day = date.getDate()): Date {
  const year = date.getFullYear();
  const month = date.getMonth() + months;
  return new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
}

export function daysBetween(a: Date, b: Date) {
  const utc = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return (utc(b) - utc(a)) / 86400000;
}
