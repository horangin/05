"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import { CSS } from "@dnd-kit/utilities";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { EmptyState } from "@/components/EmptyState";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Modal } from "@/components/Modal";
import {
  groupByColumn,
  KANBAN_COLUMNS,
  resolveStatusChange,
  STATUS_LABELS,
  statusChangeFromDragEnd,
  type KanbanStatus,
} from "@/features/kanban/status";
import { useTaskStatusMutation } from "@/features/kanban/useTaskStatusMutation";
import { TaskEditForm } from "@/features/task/components/TaskEditForm";
import { useTaskMutations } from "@/features/task/hooks/useTasks";
import { errorMessage } from "@/lib/http";
import type { Task } from "@/types";

interface KanbanBoardProps {
  tasks: Task[];
  emptyText: string;
  /** Shows a link to each task's weekly plan (used by the daily view). */
  showPlanLink?: boolean;
}

/**
 * Todo/Doing/Done board. Cards move between columns by drag and drop (pointer or keyboard:
 * focus the handle, Space to lift, arrows to move, Space to drop) or with the per-card status select.
 * carried_over cards are listed in a separate area and are never draggable.
 */
export function KanbanBoard({ tasks, emptyText, showPlanLink }: KanbanBoardProps) {
  const statusMutation = useTaskStatusMutation();
  const { remove } = useTaskMutations();
  const [editing, setEditing] = useState<Task | null>(null);
  const [deleteError, setDeleteError] = useState<{ id: string; message: string } | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor),
  );

  function changeStatus(task: Task, target: unknown) {
    const status = resolveStatusChange(task, target);
    if (status !== null) statusMutation.mutate({ taskId: task.id, status });
  }

  function handleDragEnd(event: DragEndEvent) {
    const change = statusChangeFromDragEnd(tasks, event);
    if (change) statusMutation.mutate(change);
  }

  async function handleDelete(task: Task) {
    if (!window.confirm(`'${task.title}' 할 일을 삭제할까요?`)) return;
    setDeleteError(null);
    try {
      await remove.mutateAsync(task.id);
    } catch (e) {
      setDeleteError({ id: task.id, message: errorMessage(e) });
    }
  }

  if (tasks.length === 0) return <EmptyState>{emptyText}</EmptyState>;

  const groups = groupByColumn(tasks);
  const renderCard = (task: Task, statusControl?: ReactNode) => (
    <TaskCardBody
      task={task}
      showPlanLink={showPlanLink}
      statusControl={statusControl}
      onEdit={() => setEditing(task)}
      onDelete={() => handleDelete(task)}
      deleteError={deleteError?.id === task.id ? deleteError.message : undefined}
    />
  );

  return (
    <>
      {statusMutation.isError && (
        <ErrorMessage message={`상태를 변경하지 못했습니다: ${errorMessage(statusMutation.error)}`} />
      )}
      <DndContext sensors={sensors} onDragEnd={handleDragEnd}>
        <div className="kanban">
          {KANBAN_COLUMNS.map((status) => (
            <KanbanColumn key={status} status={status} count={groups[status].length}>
              {groups[status].map((task) => (
                <DraggableCard key={task.id} task={task}>
                  {renderCard(
                    task,
                    <select
                      aria-label={`${task.title} 상태`}
                      value={task.status}
                      onChange={(e) => changeStatus(task, e.target.value)}
                    >
                      {KANBAN_COLUMNS.map((option) => (
                        <option key={option} value={option}>
                          {STATUS_LABELS[option]}
                        </option>
                      ))}
                    </select>,
                  )}
                </DraggableCard>
              ))}
            </KanbanColumn>
          ))}
        </div>
      </DndContext>

      {groups.carried_over.length > 0 && (
        <section className="status-group status-group--carried" aria-label={STATUS_LABELS.carried_over}>
          <h3>
            {STATUS_LABELS.carried_over} <span className="muted">{groups.carried_over.length}</span>
          </h3>
          <p className="muted">이월된 할 일은 상태를 바꿀 수 없습니다.</p>
          <ul className="task-list">
            {groups.carried_over.map((task) => (
              <li key={task.id} className="task">
                {renderCard(task)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {editing && (
        <Modal title="할 일 수정" onClose={() => setEditing(null)}>
          <TaskEditForm task={editing} onDone={() => setEditing(null)} />
        </Modal>
      )}
    </>
  );
}

function KanbanColumn({ status, count, children }: { status: KanbanStatus; count: number; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: status });
  return (
    <section
      ref={setNodeRef}
      className={`status-group kanban__column${isOver ? " kanban__column--over" : ""}`}
      aria-label={STATUS_LABELS[status]}
    >
      <h3>
        {STATUS_LABELS[status]} <span className="muted">{count}</span>
      </h3>
      {count === 0 ? <p className="muted">없음</p> : <ul className="task-list">{children}</ul>}
    </section>
  );
}

function DraggableCard({ task, children }: { task: Task; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, isDragging } = useDraggable({
    id: task.id,
  });
  return (
    <li
      ref={setNodeRef}
      className={`task task--draggable${isDragging ? " task--dragging" : ""}`}
      style={{ transform: CSS.Translate.toString(transform) }}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        className="btn btn--small drag-handle"
        aria-label={`${task.title} 이동`}
        {...attributes}
        {...listeners}
      >
        ⠿
      </button>
      {children}
    </li>
  );
}

interface TaskCardBodyProps {
  task: Task;
  showPlanLink?: boolean;
  statusControl?: ReactNode;
  onEdit: () => void;
  onDelete: () => void;
  deleteError?: string;
}

function TaskCardBody({ task, showPlanLink, statusControl, onEdit, onDelete, deleteError }: TaskCardBodyProps) {
  return (
    <>
      <div className="task__main">
        <span className="task__title">{task.title}</span>
        <span className="muted">마감 {task.dueDate}</span>
        {showPlanLink && <Link href={`/weeks/${task.weeklyPlanId}`}>주간 계획 보기</Link>}
      </div>
      <div className="card__actions">
        {statusControl}
        <button type="button" className="btn btn--small" onClick={onEdit}>
          수정
        </button>
        <button type="button" className="btn btn--small btn--danger" onClick={onDelete}>
          삭제
        </button>
      </div>
      {deleteError && <ErrorMessage message={deleteError} />}
    </>
  );
}
