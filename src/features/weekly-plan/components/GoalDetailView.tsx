"use client";

import Link from "next/link";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Loading } from "@/components/Loading";
import { ProgressBar } from "@/components/ProgressBar";
import { useGoal } from "@/features/goal/hooks/useGoals";
import { WeeklyPlanForm } from "@/features/weekly-plan/components/WeeklyPlanForm";
import { WeeklyPlanList } from "@/features/weekly-plan/components/WeeklyPlanList";
import { useWeeklyPlanMutations, useWeeklyPlans } from "@/features/weekly-plan/hooks/useWeeklyPlans";
import { addDays, todayLocal } from "@/lib/date";
import { errorMessage } from "@/lib/http";

export function GoalDetailView({ goalId }: { goalId: string }) {
  const goal = useGoal(goalId);
  const plans = useWeeklyPlans(goalId);
  const { create } = useWeeklyPlanMutations();
  const today = todayLocal();

  if (goal.isPending) return <Loading />;
  if (goal.isError) return <ErrorMessage message={errorMessage(goal.error)} />;

  return (
    <section>
      <p>
        <Link href="/goals">← 연간 목표</Link>
      </p>
      <h1>
        {goal.data.title} <span className="badge">{goal.data.year}</span>
      </h1>
      <ProgressBar progress={goal.data.progress} label={`${goal.data.title} 달성률`} />

      <div className="panel">
        <h2>새 주간 계획</h2>
        <WeeklyPlanForm
          initial={{ title: "", startDate: today, endDate: addDays(today, 6) }}
          submitLabel="주간 계획 추가"
          resetOnSuccess
          onSubmit={(values) => create.mutateAsync({ goalId, ...values })}
        />
      </div>

      <h2>주간 계획</h2>
      {plans.isPending && <Loading />}
      {plans.isError && <ErrorMessage message={errorMessage(plans.error)} />}
      {plans.isSuccess && <WeeklyPlanList plans={plans.data} />}
    </section>
  );
}
