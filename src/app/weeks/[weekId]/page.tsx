import { WeekView } from "@/features/weekly-plan/components/WeekView";

export default async function WeekPage({ params }: { params: Promise<{ weekId: string }> }) {
  const { weekId } = await params;
  return <WeekView weekId={weekId} />;
}
