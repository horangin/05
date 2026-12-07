"use client";

import { useId, useState, type FormEvent } from "react";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Modal } from "@/components/Modal";
import { errorMessage } from "@/lib/http";
import type { DeleteChildrenOptions, DeleteMode } from "@/types";

export interface DeleteTarget {
  id: string;
  label: string;
}

interface DeleteOptionsModalProps {
  title: string;
  /** Child entity name, e.g. "주간 계획" or "할 일". */
  childLabel: string;
  childCount: number;
  /** What "일괄 삭제" removes, shown under the option. */
  cascadeHint: string;
  /** What "다른 상위로 이동" does, shown under the option. */
  detachHint: string;
  /** Label of the target select, e.g. "이동할 목표". */
  targetLabel: string;
  /** Candidate parents (the item itself excluded). undefined while loading. */
  targets: DeleteTarget[] | undefined;
  targetsError?: string;
  onConfirm: (options: DeleteChildrenOptions) => Promise<void>;
  onClose: () => void;
}

/**
 * Warning shown when a parent with children is deleted: shows the child count and lets the user choose
 * between deleting every child ('일괄 삭제') or moving them to another parent ('다른 상위로 이동').
 */
export function DeleteOptionsModal({
  title,
  childLabel,
  childCount,
  cascadeHint,
  detachHint,
  targetLabel,
  targets,
  targetsError,
  onConfirm,
  onClose,
}: DeleteOptionsModalProps) {
  const selectId = useId();
  const [mode, setMode] = useState<DeleteMode>("cascade");
  const [targetId, setTargetId] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const needsTarget = mode === "detach";
  const canSubmit = !pending && (!needsTarget || targetId !== "");

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (!canSubmit) return;
    setError(null);
    setPending(true);
    try {
      await onConfirm(needsTarget ? { mode, targetId } : { mode });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form className="form form--stacked" onSubmit={handleSubmit}>
        <p className="alert alert--warning">
          연결된 {childLabel}이(가) <strong>{childCount}개</strong> 있습니다. 삭제하기 전에 처리 방법을 선택하세요.
        </p>

        <fieldset className="choice-group">
          <legend>하위 {childLabel} 처리</legend>
          <label className="choice">
            <input
              type="radio"
              name="delete-mode"
              value="cascade"
              checked={mode === "cascade"}
              onChange={() => setMode("cascade")}
            />
            일괄 삭제
          </label>
          <p className="muted choice__hint">{cascadeHint}</p>
          <label className="choice">
            <input
              type="radio"
              name="delete-mode"
              value="detach"
              checked={mode === "detach"}
              onChange={() => setMode("detach")}
            />
            다른 상위로 이동
          </label>
          <p className="muted choice__hint">{detachHint}</p>
        </fieldset>

        {needsTarget && (
          <div className="field">
            <label htmlFor={selectId}>{targetLabel}</label>
            {targetsError ? (
              <ErrorMessage message={targetsError} />
            ) : targets === undefined ? (
              <p className="muted">대상 목록을 불러오는 중...</p>
            ) : targets.length === 0 ? (
              <p className="muted">이동할 수 있는 대상이 없습니다.</p>
            ) : (
              <select id={selectId} value={targetId} onChange={(e) => setTargetId(e.target.value)}>
                <option value="">대상을 선택하세요</option>
                {targets.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.label}
                  </option>
                ))}
              </select>
            )}
          </div>
        )}

        {error && <ErrorMessage message={error} />}

        <div className="form__actions">
          <button type="button" className="btn" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="btn btn--danger" disabled={!canSubmit}>
            {mode === "cascade" ? "모두 삭제" : "이동 후 삭제"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
