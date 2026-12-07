"use client";

import { useState } from "react";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Loading } from "@/components/Loading";
import { GoalForm } from "@/features/goal/components/GoalForm";
import { GoalList } from "@/features/goal/components/GoalList";
import { useGoalMutations, useGoals } from "@/features/goal/hooks/useGoals";
import { errorMessage } from "@/lib/http";

export function GoalsView() {
  const currentYear = new Date().getFullYear();
  const [yearFilter, setYearFilter] = useState(String(currentYear));
  const year = /^\d{4}$/.test(yearFilter) ? Number(yearFilter) : undefined;
  const goals = useGoals(year);
  const { create } = useGoalMutations();

  return (
    <section>
      <h1>연간 목표</h1>

      <div className="toolbar">
        <div className="field">
          <label htmlFor="goal-year-filter">연도 필터</label>
          <input
            id="goal-year-filter"
            type="number"
            min={1900}
            max={9999}
            placeholder="전체"
            value={yearFilter}
            onChange={(e) => setYearFilter(e.target.value)}
          />
        </div>
        <button type="button" className="btn" onClick={() => setYearFilter("")}>
          전체 연도 보기
        </button>
      </div>

      <div className="panel">
        <h2>새 목표</h2>
        <GoalForm
          initial={{ title: "", year: year ?? currentYear }}
          submitLabel="목표 추가"
          resetOnSuccess
          onSubmit={(input) => create.mutateAsync(input)}
        />
      </div>

      {goals.isPending && <Loading />}
      {goals.isError && <ErrorMessage message={errorMessage(goals.error)} />}
      {goals.isSuccess && <GoalList goals={goals.data} />}
    </section>
  );
}
