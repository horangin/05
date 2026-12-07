import { TodayView } from "@/features/task/components/TodayView";
import { isValidDateString } from "@/lib/validation";

/** /today?date=YYYY-MM-DD opens a specific day; reading searchParams also keeps "today" from being baked in at build time. */
export default async function TodayPage({ searchParams }: { searchParams: Promise<{ date?: string | string[] }> }) {
  const { date } = await searchParams;
  return <TodayView initialDate={isValidDateString(date) ? date : undefined} />;
}
