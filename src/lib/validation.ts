const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True when value is a 'YYYY-MM-DD' string that denotes a real calendar date. */
export function isValidDateString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = DATE_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

/** True when start and end are valid dates and start <= end. */
export function isValidRange(start: string, end: string): boolean {
  return isValidDateString(start) && isValidDateString(end) && start <= end;
}

/** True when date lies within [start, end], both bounds inclusive. Invalid input => false. */
export function isDateInRange(date: string, start: string, end: string): boolean {
  return isValidDateString(date) && isValidRange(start, end) && start <= date && date <= end;
}
