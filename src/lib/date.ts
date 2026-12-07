import type { DateString } from "@/types";

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** Today as a local-time 'YYYY-MM-DD' string (not UTC). */
export function todayLocal(now: Date = new Date()): DateString {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Shifts a 'YYYY-MM-DD' date by whole days using calendar arithmetic (DST-safe). */
export function addDays(date: DateString, days: number): DateString {
  const [year, month, day] = date.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
}
