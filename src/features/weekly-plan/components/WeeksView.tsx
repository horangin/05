"use client";

import Link from "next/link";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Loading } from "@/components/Loading";
import { useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { useGoals } from "@/features/goal/hooks/useGoals";
import { WeeklyPlanForm } from "@/features/weekly-plan/components/WeeklyPlanForm";
import { WeeklyPlanList } from "@/features/weekly-plan/components/WeeklyPlanList";
import { useWeeklyPlanMutations, useWeeklyPlans } from "@/features/weekly-plan/hooks/useWeeklyPlans";
import { addDays, todayLocal } from "@/lib/date";
import { errorMessage } from "@/lib/http";
import { isDateInRange } from "@/lib/validation";

/** Weekly entry point: every weekly plan, with shortcuts to the plans covering today. */
export function WeeksView() {
  const plans = useWeeklyPlans();
  const today = todayLocal();

  return (
    <section>
      <h1>주간 계획</h1>
      <NewWeeklyPlan today={today} />
      {plans.isPending && <Loading />}
      {plans.isError && <ErrorMessage message={errorMessage(plans.error)} />}
      {plans.isSuccess && (
        <>
          {plans.data
            .filter((plan) => isDateInRange(today, plan.startDate, plan.endDate))
            .map((plan) => (
              <p key={plan.id}>
                이번 주: <Link href={`/weeks/${plan.id}`}>{plan.title}</Link>
              </p>
            ))}
          <WeeklyPlanList plans={plans.data} />
        </>
      )}
    </section>
  );
}

/** Create form for the weekly entry point: a weekly plan always belongs to a yearly goal, so pick one. */
function NewWeeklyPlan({ today }: { today: string }) {
  const goals = useGoals();
  const { create } = useWeeklyPlanMutations();
  const [chosenGoalId, setChosenGoalId] = useState("");
  const goalId = chosenGoalId || goals.data?.[0]?.id || "";

  return (
    <div className="panel">
      <h2>새 주간 계획</h2>
      {goals.isPending && <Loading />}
      {goals.isError && <ErrorMessage message={errorMessage(goals.error)} />}
      {goals.isSuccess && goals.data.length === 0 && (
        <EmptyState>
          주간 계획은 1년 목표에 속합니다. 먼저 <Link href="/goals">연간 목표</Link>를 만드세요.
        </EmptyState>
      )}
      {goals.isSuccess && goals.data.length > 0 && (
        <>
          <div className="field">
            <label htmlFor="new-plan-goal">상위 1년 목표</label>
            <select id="new-plan-goal" value={goalId} onChange={(e) => setChosenGoalId(e.target.value)}>
              {goals.data.map((goal) => (
                <option key={goal.id} value={goal.id}>
                  {goal.title} ({goal.year})
                </option>
              ))}
            </select>
          </div>
          <WeeklyPlanForm
            initial={{ title: "", startDate: today, endDate: addDays(today, 6) }}
            submitLabel="주간 계획 추가"
            resetOnSuccess
            onSubmit={(values) => create.mutateAsync({ goalId, ...values })}
          />
        </>
      )}
    </div>
  );
}
