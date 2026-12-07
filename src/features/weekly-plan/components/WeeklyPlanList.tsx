"use client";

import Link from "next/link";
import { useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { DeleteOptionsModal } from "@/components/DeleteOptionsModal";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Modal } from "@/components/Modal";
import { ProgressBar } from "@/components/ProgressBar";
import type { WeeklyPlanWithProgress } from "@/features/weekly-plan/api";
import { WeeklyPlanForm } from "@/features/weekly-plan/components/WeeklyPlanForm";
import { useWeeklyPlanMutations, useWeeklyPlans } from "@/features/weekly-plan/hooks/useWeeklyPlans";
import { ApiClientError, errorMessage } from "@/lib/http";
import type { DeleteChildrenOptions } from "@/types";

interface PendingDelete {
  plan: WeeklyPlanWithProgress;
  taskCount: number;
}

export function WeeklyPlanList({ plans }: { plans: WeeklyPlanWithProgress[] }) {
  const { update, remove } = useWeeklyPlanMutations();
  const [editing, setEditing] = useState<WeeklyPlanWithProgress | null>(null);
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);

  async function handleDelete(plan: WeeklyPlanWithProgress) {
    if (!window.confirm(`'${plan.title}' 주간 계획을 삭제할까요?`)) return;
    setDeleteError(null);
    try {
      await remove.mutateAsync({ id: plan.id });
    } catch (e) {
      setDeleteError({ id: plan.id, message: errorMessage(e) });
      // 409 HAS_TASKS: keep the API guidance visible and offer cascade / detach in the warning modal.
      if (e instanceof ApiClientError && e.code === "HAS_TASKS") {
        const details = e.details as { taskCount?: number } | undefined;
        setPendingDelete({ plan, taskCount: details?.taskCount ?? 0 });
      }
    }
  }

  async function handleDeleteWithOptions(options: DeleteChildrenOptions) {
    if (!pendingDelete) return;
    await remove.mutateAsync({ id: pendingDelete.plan.id, options });
    setPendingDelete(null);
    setDeleteError(null);
  }

  if (plans.length === 0) return <EmptyState>등록된 주간 계획이 없습니다. 위에서 새 주간 계획을 추가하세요.</EmptyState>;

  return (
    <>
      <ul className="card-list">
        {plans.map((plan) => (
          <li key={plan.id} className="card">
            <div className="card__head">
              <h3>
                <Link href={`/weeks/${plan.id}`}>{plan.title}</Link>
              </h3>
              <span className="badge">
                {plan.startDate} ~ {plan.endDate}
              </span>
            </div>
            <ProgressBar progress={plan.progress} label={`${plan.title} 진행률`} />
            <div className="card__actions">
              <button type="button" className="btn btn--small" onClick={() => setEditing(plan)}>
                수정
              </button>
              <button type="button" className="btn btn--small btn--danger" onClick={() => handleDelete(plan)}>
                삭제
              </button>
            </div>
            {deleteError?.id === plan.id && <ErrorMessage message={deleteError.message} />}
          </li>
        ))}
      </ul>
      {editing && (
        <Modal title="주간 계획 수정" onClose={() => setEditing(null)}>
          <WeeklyPlanForm
            initial={{ title: editing.title, startDate: editing.startDate, endDate: editing.endDate }}
            submitLabel="저장"
            onCancel={() => setEditing(null)}
            onSubmit={async (values) => {
              await update.mutateAsync({ id: editing.id, input: values });
              setEditing(null);
            }}
          />
        </Modal>
      )}
      {pendingDelete && (
        <PlanDeleteOptions
          pending={pendingDelete}
          onConfirm={handleDeleteWithOptions}
          onClose={() => setPendingDelete(null)}
        />
      )}
    </>
  );
}

/** Loads every weekly plan as detach targets, excluding the plan being deleted. */
function PlanDeleteOptions({
  pending,
  onConfirm,
  onClose,
}: {
  pending: PendingDelete;
  onConfirm: (options: DeleteChildrenOptions) => Promise<void>;
  onClose: () => void;
}) {
  const plans = useWeeklyPlans();
  const targets = plans.data
    ?.filter((plan) => plan.id !== pending.plan.id)
    .map((plan) => ({ id: plan.id, label: `${plan.title} (${plan.startDate} ~ ${plan.endDate})` }));

  return (
    <DeleteOptionsModal
      title={`'${pending.plan.title}' 주간 계획 삭제`}
      childLabel="할 일"
      childCount={pending.taskCount}
      cascadeHint="연결된 할 일을 모두 삭제합니다."
      detachHint="연결된 할 일을 선택한 주간 계획으로 옮긴 뒤 이 주간 계획만 삭제합니다. 마감일이 대상 기간 밖이면 이동할 수 없습니다."
      targetLabel="이동할 주간 계획"
      targets={targets}
      targetsError={plans.isError ? errorMessage(plans.error) : undefined}
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
