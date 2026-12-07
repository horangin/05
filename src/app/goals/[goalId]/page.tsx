import { GoalDetailView } from "@/features/weekly-plan/components/GoalDetailView";

export default async function GoalDetailPage({ params }: { params: Promise<{ goalId: string }> }) {
  const { goalId } = await params;
  return <GoalDetailView goalId={goalId} />;
}
