"use client";

import { useId, useState, type FormEvent } from "react";
import { ErrorMessage } from "@/components/ErrorMessage";
import type { GoalInput } from "@/features/goal/api";
import { errorMessage } from "@/lib/http";

interface GoalFormProps {
  initial: GoalInput;
  submitLabel: string;
  onSubmit: (input: GoalInput) => Promise<unknown>;
  onCancel?: () => void;
  resetOnSuccess?: boolean;
}

export function GoalForm({ initial, submitLabel, onSubmit, onCancel, resetOnSuccess }: GoalFormProps) {
  const id = useId();
  const [title, setTitle] = useState(initial.title);
  const [year, setYear] = useState(String(initial.year));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setPending(true);
    try {
      await onSubmit({ title: title.trim(), year: Number(year) });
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
        <label htmlFor={`${id}-title`}>목표 제목</label>
        <input id={`${id}-title`} value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
      </div>
      <div className="field">
        <label htmlFor={`${id}-year`}>연도</label>
        <input
          id={`${id}-year`}
          type="number"
          min={1900}
          max={9999}
          value={year}
          onChange={(e) => setYear(e.target.value)}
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
