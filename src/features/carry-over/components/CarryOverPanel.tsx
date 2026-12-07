"use client";

import { useState } from "react";
import { ErrorMessage } from "@/components/ErrorMessage";
import type { CarryOverScope, CarryOverTarget } from "@/features/carry-over/api";
import { useCarryOver } from "@/features/carry-over/useCarryOver";
import { errorMessage } from "@/lib/http";
import type { Task } from "@/types";

const TARGET_LABELS: Record<CarryOverTarget, string> = { "next-day": "다음 날", "next-week": "차주" };

/** Copies went to another weekly plan; moved tasks stayed in their own plan with only the due date changed. */
function successMessage(copied: number, moved: number, label: string): string {
  const parts: string[] = [];
  if (copied > 0 || moved === 0) parts.push(`${copied}개를 ${label}(으)로 이월했습니다.`);
  if (moved > 0) parts.push(`같은 주간 계획 안의 ${moved}개는 ${label}(으)로 날짜만 옮겼습니다.`);
  return parts.join(" ");
}

/** Bulk carry-over of every unfinished (todo/doing) task in the scope to the next day or the next week. */
export function CarryOverPanel({ scope, tasks }: { scope: CarryOverScope; tasks: readonly Task[] }) {
  const [target, setTarget] = useState<CarryOverTarget>("next-week");
  const carryOver = useCarryOver();
  const unfinished = tasks.filter((task) => task.status === "todo" || task.status === "doing").length;

  return (
    <div className="panel" role="group" aria-label="기간 이월">
      <h2>미완료 이월</h2>
      <div className="toolbar">
        <div className="field">
          <label htmlFor="carry-over-target">이월 대상</label>
          <select
            id="carry-over-target"
            value={target}
            onChange={(e) => {
              setTarget(e.target.value as CarryOverTarget);
              carryOver.reset();
            }}
          >
            {Object.entries(TARGET_LABELS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button
          type="button"
          className="btn"
          disabled={unfinished === 0 || carryOver.isPending}
          onClick={() => carryOver.mutate({ ...scope, target })}
        >
          미완료 {unfinished}개 일괄 이월
        </button>
      </div>
      {carryOver.isError && <ErrorMessage message={errorMessage(carryOver.error)} />}
      {carryOver.isSuccess && (
        <p className="muted" role="status">
          {successMessage(carryOver.data.copies.length, carryOver.data.moved.length, TARGET_LABELS[target])}
        </p>
      )}
    </div>
  );
}
