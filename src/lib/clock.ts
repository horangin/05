import { todayLocal } from "@/lib/date";
import type { DateString } from "@/types";

let now: () => Date = () => new Date();

/** Today ('YYYY-MM-DD', local time) according to the injectable clock. */
export function getToday(): DateString {
  return todayLocal(now());
}

/** Current instant according to the injectable clock. */
export function getNow(): Date {
  return now();
}

/** Replaces the clock (tests). Pass null to restore the real clock. */
export function setClock(clock: (() => Date) | null): void {
  now = clock ?? (() => new Date());
}
