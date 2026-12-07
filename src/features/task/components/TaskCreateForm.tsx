"use client";

import { useId, useState, type FormEvent } from "react";
import { ErrorMessage } from "@/components/ErrorMessage";
import { usePlanTasks, useTaskMutations } from "@/features/task/hooks/useTasks";
import { useWeeklyPlans } from "@/features/weekly-plan/hooks/useWeeklyPlans";
import { todayLocal } from "@/lib/date";
import { errorMessage } from "@/lib/http";
import { isDateInRange } from "@/lib/validation";
import type { WeeklyPlan } from "@/types";

type PlanRange = Pick<WeeklyPlan, "id" | "title" | "startDate" | "endDate">;

const STATUS_LABEL: Record<string, string> = { todo: "할 일", in_progress: "진행 중", done: "완료", carried_over: "이월" };

function pickDueDate(plan: PlanRange | undefined, preferred: string): string {
  if (!plan) return preferred;
  return isDateInRange(preferred, plan.startDate, plan.endDate) ? preferred : plan.startDate;
}

/**
 * Create form with a weekly plan link. The plan list is loaded from the API; the selected plan limits the due
 * date (min/max) and its existing tasks are shown so the new task can be linked alongside them.
 * `plan` is the initial selection; `preferredDate` is the due date used when it falls inside the plan.
 */
export function TaskCreateForm({ plan: initialPlan, preferredDate }: { plan?: PlanRange; preferredDate?: string }) {
  const id = useId();
  const { create } = useTaskMutations();
  const plans = useWeeklyPlans();
  const wanted = preferredDate ?? todayLocal();

  const options: PlanRange[] = plans.data ?? (initialPlan ? [initialPlan] : []);
  const [planId, setPlanId] = useState(
    initialPlan?.id ??
      "",
  );
  const selectedId = planId || (options.find((p) => isDateInRange(wanted, p.startDate, p.endDate)) ?? options[0])?.id || "";
  const selected = options.find((p) => p.id === selectedId);

  const [title, setTitle] = useState("");
  const [dueDate, setDueDate] = useState(pickDueDate(initialPlan, wanted));
  const [error, setError] = useState<string | null>(null);
  const linked = usePlanTasks(selectedId, Boolean(selectedId));

  function choosePlan(nextId: string) {
    setPlanId(nextId);
    setError(null);
    const next = options.find((p) => p.id === nextId);
    if (next) setDueDate((current) => pickDueDate(next, isDateInRange(current, next.startDate, next.endDate) ? current : wanted));
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!selected) {
      setError("연결할 주간 계획을 선택하세요.");
      return;
    }
    if (!isDateInRange(dueDate, selected.startDate, selected.endDate)) {
      setError(`마감일은 주간 계획 기간(${selected.startDate} ~ ${selected.endDate}) 안이어야 합니다.`);
      return;
    }
    try {
      await create.mutateAsync({ weeklyPlanId: selected.id, title: title.trim(), dueDate });
      setTitle("");
    } catch (e) {
      setError(errorMessage(e));
    }
  }

  return (
    <form className="form" onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor={`${id}-plan`}>주간 계획 연결</label>
        <select id={`${id}-plan`} value={selectedId} onChange={(e) => choosePlan(e.target.value)} required>
          {options.length === 0 && <option value="">연결할 주간 계획이 없습니다</option>}
          {options.map((p) => (
            <option key={p.id} value={p.id}>
              {p.title} ({p.startDate} ~ {p.endDate})
            </option>
          ))}
        </select>
      </div>
      <div className="field field--grow">
        <label htmlFor={`${id}-title`}>할 일 제목</label>
        <input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-due`}>마감일</label>
        <input
          id={`${id}-due`}
          type="date"
          value={dueDate}
          min={selected?.startDate}
          max={selected?.endDate}
          onChange={(e) => setDueDate(e.target.value)}
          required
        />
      </div>
      <div className="form__actions">
        <button type="submit" className="btn btn--primary" disabled={create.isPending || !selected}>
          할 일 추가
        </button>
      </div>
      {error && <ErrorMessage message={error} />}
      {plans.isError && <ErrorMessage message={errorMessage(plans.error)} />}
      {selected && linked.isSuccess && (
        <div className="muted" aria-label="연결된 할 일">
          <p>이 주간 계획에 연결된 할 일 {linked.data.length}개</p>
          {linked.data.length > 0 && (
            <ul>
              {linked.data.map((t) => (
                <li key={t.id}>
                  {t.title} · {t.dueDate} · {STATUS_LABEL[t.status] ?? t.status}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </form>
  );
}
