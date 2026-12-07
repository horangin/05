import { calculateProgress } from "@/lib/progress";
import type { Progress } from "@/types";

interface ProgressBarProps {
  progress: Progress;
  label: string;
}

/** Shared progress display. Empty denominator renders "할 일 없음" instead of 0%. */
export function ProgressBar({ progress, label }: ProgressBarProps) {
  const normalized = calculateProgress(progress.done, progress.total);

  if (normalized.empty || normalized.percent === null) {
    return (
      <div className="progress progress--empty">
        <span className="progress__text">할 일 없음</span>
        <div className="progress__track" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="progress">
      <span className="progress__text">
        <strong>{normalized.percent}%</strong>
        <span className="muted">
          {" "}
          ({normalized.done}/{normalized.total})
        </span>
      </span>
      <div
        className="progress__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={normalized.percent}
      >
        <div className="progress__fill" style={{ width: `${normalized.percent}%` }} />
      </div>
    </div>
  );
}
