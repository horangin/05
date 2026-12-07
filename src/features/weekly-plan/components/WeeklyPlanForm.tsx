"use client";

import { useId, useState, type FormEvent } from "react";
import { ErrorMessage } from "@/components/ErrorMessage";
import { errorMessage } from "@/lib/http";
import { isValidRange } from "@/lib/validation";

export interface WeeklyPlanFormValues {
  title: string;
  startDate: string;
  endDate: string;
}

interface WeeklyPlanFormProps {
  initial: WeeklyPlanFormValues;
  submitLabel: string;
  onSubmit: (values: WeeklyPlanFormValues) => Promise<unknown>;
  onCancel?: () => void;
  resetOnSuccess?: boolean;
}

export function WeeklyPlanForm({ initial, submitLabel, onSubmit, onCancel, resetOnSuccess }: WeeklyPlanFormProps) {
  const id = useId();
  const [title, setTitle] = useState(initial.title);
  const [startDate, setStartDate] = useState(initial.startDate);
  const [endDate, setEndDate] = useState(initial.endDate);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (!isValidRange(startDate, endDate)) {
      setError("시작일은 종료일보다 늦을 수 없습니다.");
      return;
    }
    setPending(true);
    try {
      await onSubmit({ title: title.trim(), startDate, endDate });
      if (resetOnSuccess) setTitle("");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <form className="form" onSubmit={handleSubmit}>
      <div className="field field--grow">
        <label htmlFor={`${id}-title`}>주간 계획 제목</label>
        <input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-start`}>시작일</label>
        <input
          id={`${id}-start`}
          type="date"
          value={startDate}
          max={endDate || undefined}
          onChange={(e) => setStartDate(e.target.value)}
          required
        />
      </div>
      <div className="field">
        <label htmlFor={`${id}-end`}>종료일</label>
        <input
          id={`${id}-end`}
          type="date"
          value={endDate}
          min={startDate || undefined}
          onChange={(e) => setEndDate(e.target.value)}
          required
        />
      </div>
      <div className="form__actions">
        <button type="submit" className="btn btn--primary" disabled={pending}>
          {submitLabel}
        </button>
        {onCancel && (
          <button type="button" className="btn" onClick={onCancel}>
            취소
          </button>
        )}
      </div>
      {error && <ErrorMessage message={error} />}
    </form>
  );
}
