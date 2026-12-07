"use client";

import { useId, useState, type FormEvent } from "react";
import { ErrorMessage } from "@/components/ErrorMessage";
import { useTaskMutations } from "@/features/task/hooks/useTasks";
import { useWeeklyPlan } from "@/features/weekly-plan/hooks/useWeeklyPlans";
import { ApiClientError, errorMessage } from "@/lib/http";
import type { Task } from "@/types";

interface Suggestion {
  weeklyPlanId: string;
  message: string;
}

/** Reads suggestedWeeklyPlanId from a 409 SUGGEST_WEEKLY_PLAN error, if that is what the API returned. */
function suggestionFrom(error: unknown): Suggestion | null {
  if (!(error instanceof ApiClientError) || error.status !== 409) return null;
  const details = error.details as { suggestedWeeklyPlanId?: unknown } | undefined;
  if (typeof details?.suggestedWeeklyPlanId !== "string") return null;
  return { weeklyPlanId: details.suggestedWeeklyPlanId, message: error.message };
}

function SuggestedPlanName({ id }: { id: string }) {
  const plan = useWeeklyPlan(id);
  if (!plan.isSuccess) return null;
  return (
    <strong>
      {plan.data.title} ({plan.data.startDate} ~ {plan.data.endDate})
    </strong>
  );
}

interface TaskEditFormProps {
  task: Task;
  onDone: () => void;
}

/**
 * Edits title / due date. The due date is intentionally not limited to the current plan: moving it outside
 * the plan makes the API suggest the plan containing the new date (409) or refuse when none exists (422).
 */
export function TaskEditForm({ task, onDone }: TaskEditFormProps) {
  const id = useId();
  const { update } = useTaskMutations();
  const [title, setTitle] = useState(task.title);
  const [dueDate, setDueDate] = useState(task.dueDate);
  const [error, setError] = useState<string | null>(null);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);

  async function save(weeklyPlanId?: string) {
    setError(null);
    setSuggestion(null);
    try {
      await update.mutateAsync({
        id: task.id,
        input: { title: title.trim(), dueDate, ...(weeklyPlanId ? { weeklyPlanId } : {}) },
      });
      onDone();
    } catch (e) {
      const next = suggestionFrom(e);
      if (next) setSuggestion(next);
      else setError(errorMessage(e));
    }
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    void save();
  }

  return (
    <form className="form" onSubmit={handleSubmit}>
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
          onChange={(e) => {
            setDueDate(e.target.value);
            setSuggestion(null);
          }}
          required
        />
      </div>
      <div className="form__actions">
        <button type="submit" className="btn btn--primary" disabled={update.isPending}>
          저장
        </button>
        <button type="button" className="btn" onClick={onDone}>
          취소
        </button>
      </div>

      {suggestion && (
        <div className="alert alert--warning" role="alertdialog" aria-label="상위 주간 계획 변경 제안">
          <p>{suggestion.message}</p>
          <p>
            제안된 주간 계획: <SuggestedPlanName id={suggestion.weeklyPlanId} />
          </p>
          <div className="form__actions">
            <button
              type="button"
              className="btn btn--primary"
              disabled={update.isPending}
              onClick={() => void save(suggestion.weeklyPlanId)}
            >
              해당 주간 계획으로 연결 변경 후 저장
            </button>
            <button type="button" className="btn" onClick={() => setSuggestion(null)}>
              변경하지 않음
            </button>
          </div>
        </div>
      )}
      {error && <ErrorMessage message={error} />}
    </form>
  );
}
