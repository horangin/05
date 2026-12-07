"use client";

import Link from "next/link";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Loading } from "@/components/Loading";
import { ProgressBar } from "@/components/ProgressBar";
import { CarryOverPanel } from "@/features/carry-over/components/CarryOverPanel";
import { useGoal } from "@/features/goal/hooks/useGoals";
import { KanbanBoard } from "@/features/kanban/components/KanbanBoard";
import { TaskCreateForm } from "@/features/task/components/TaskCreateForm";
import { usePlanTasks } from "@/features/task/hooks/useTasks";
import { useWeeklyPlan } from "@/features/weekly-plan/hooks/useWeeklyPlans";
import { errorMessage } from "@/lib/http";

export function WeekView({ weekId }: { weekId: string }) {
  const plan = useWeeklyPlan(weekId);
  const tasks = usePlanTasks(weekId);

  if (plan.isPending) return <Loading />;
  if (plan.isError) return <ErrorMessage message={errorMessage(plan.error)} />;

  return (
    <section>
      <p>
        <Link href={`/goals/${plan.data.goalId}`}>← 상위 목표</Link>
      </p>
      <h1>{plan.data.title}</h1>
      <p className="muted">
        기간 {plan.data.startDate} ~ {plan.data.endDate}
      </p>
      <ProgressBar progress={plan.data.progress} label={`${plan.data.title} 주간 진행률`} />
      <GoalProgress goalId={plan.data.goalId} />

      <div className="panel">
        <h2>새 할 일</h2>
        <TaskCreateForm plan={plan.data} />
      </div>

      <h2>이번 주 할 일</h2>
      {tasks.isPending && <Loading />}
      {tasks.isError && <ErrorMessage message={errorMessage(tasks.error)} />}
      {tasks.isSuccess && <KanbanBoard tasks={tasks.data} emptyText="이 주간 계획에 할 일이 없습니다." />}
      {tasks.isSuccess && <CarryOverPanel scope={{ weeklyPlanId: weekId }} tasks={tasks.data} />}
    </section>
  );
}

/** Achievement of the parent goal, shown next to the weekly progress so both refresh together. */
function GoalProgress({ goalId }: { goalId: string }) {
  const goal = useGoal(goalId);
  if (goal.isPending) return null;
  if (goal.isError) return <ErrorMessage message={errorMessage(goal.error)} />;
  return <ProgressBar progress={goal.data.progress} label={`${goal.data.title} 목표 달성률`} />;
}
