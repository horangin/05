"use client";

import Link from "next/link";
import { useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { DeleteOptionsModal } from "@/components/DeleteOptionsModal";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Modal } from "@/components/Modal";
import { ProgressBar } from "@/components/ProgressBar";
import type { GoalWithProgress } from "@/features/goal/api";
import { GoalForm } from "@/features/goal/components/GoalForm";
import { useGoalMutations, useGoals } from "@/features/goal/hooks/useGoals";
import { ApiClientError, errorMessage } from "@/lib/http";
import type { DeleteChildrenOptions } from "@/types";

interface PendingDelete {
  goal: GoalWithProgress;
  planCount: number;
}

export function GoalList({ goals }: { goals: GoalWithProgress[] }) {
  const { update, remove } = useGoalMutations();
  const [editing, setEditing] = useState<GoalWithProgress | null>(null);
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  async function handleDelete(goal: GoalWithProgress) {
    if (!window.confirm(`'${goal.title}' 목표를 삭제할까요?`)) return;
    setDeleteError(null);
    try {
      await remove.mutateAsync({ id: goal.id });
    } catch (e) {
      setDeleteError({ id: goal.id, message: errorMessage(e) });
      // 409 HAS_WEEKLY_PLANS: keep the API guidance visible and offer cascade / detach in the warning modal.
      if (e instanceof ApiClientError && e.code === "HAS_WEEKLY_PLANS") {
        const details = e.details as { weeklyPlanCount?: number } | undefined;
        setPendingDelete({ goal, planCount: details?.weeklyPlanCount ?? 0 });
      }
    }
  }

  async function handleDeleteWithOptions(options: DeleteChildrenOptions) {
    if (!pendingDelete) return;
    await remove.mutateAsync({ id: pendingDelete.goal.id, options });
    setPendingDelete(null);
    setDeleteError(null);
  }

  if (goals.length === 0) return <EmptyState>등록된 목표가 없습니다. 위에서 새 목표를 추가하세요.</EmptyState>;

  return (
    <>
      <ul className="card-list">
        {goals.map((goal) => (
          <li key={goal.id} className="card">
            <div className="card__head">
              <h3>
                <Link href={`/goals/${goal.id}`}>{goal.title}</Link>
              </h3>
              <span className="badge">{goal.year}</span>
            </div>
            <ProgressBar progress={goal.progress} label={`${goal.title} 달성률`} />
            <div className="card__actions">
              <button type="button" className="btn btn--small" onClick={() => setEditing(goal)}>
                수정
              </button>
              <button type="button" className="btn btn--small btn--danger" onClick={() => handleDelete(goal)}>
                삭제
              </button>
            </div>
            {deleteError?.id === goal.id && <ErrorMessage message={deleteError.message} />}
          </li>
        ))}
      </ul>
      {editing && (
        <Modal title="목표 수정" onClose={() => setEditing(null)}>
          <GoalForm
            initial={{ title: editing.title, year: editing.year }}
            submitLabel="저장"
            onCancel={() => setEditing(null)}
            onSubmit={async (input) => {
              await update.mutateAsync({ id: editing.id, input });
              setEditing(null);
            }}
          />
        </Modal>
      )}
      {pendingDelete && (
        <GoalDeleteOptions
          pending={pendingDelete}
          onConfirm={handleDeleteWithOptions}
          onClose={() => setPendingDelete(null)}
        />
      )}
    </>
  );
}

/** Loads every goal (all years) as detach targets, excluding the goal being deleted. */
function GoalDeleteOptions({
  pending,
  onConfirm,
  onClose,
}: {
  pending: PendingDelete;
  onConfirm: (options: DeleteChildrenOptions) => Promise<void>;
  onClose: () => void;
}) {
  const goals = useGoals();
  const targets = goals.data
    ?.filter((goal) => goal.id !== pending.goal.id)
    .map((goal) => ({ id: goal.id, label: `${goal.title} (${goal.year})` }));

  return (
    <DeleteOptionsModal
      title={`'${pending.goal.title}' 목표 삭제`}
      childLabel="주간 계획"
      childCount={pending.planCount}
      cascadeHint="연결된 주간 계획과 그 안의 할 일을 모두 삭제합니다."
      detachHint="연결된 주간 계획(할 일 포함)을 선택한 목표로 옮긴 뒤 이 목표만 삭제합니다."
      targetLabel="이동할 목표"
      targets={targets}
      targetsError={goals.isError ? errorMessage(goals.error) : undefined}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
