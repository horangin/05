"use client";

import { useState } from "react";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Loading } from "@/components/Loading";
import { CarryOverPanel } from "@/features/carry-over/components/CarryOverPanel";
import { KanbanBoard } from "@/features/kanban/components/KanbanBoard";
import { TaskCreateForm } from "@/features/task/components/TaskCreateForm";
import { useDailyTasks } from "@/features/task/hooks/useTasks";
import { addDays, todayLocal } from "@/lib/date";
import { errorMessage } from "@/lib/http";
import { isValidDateString } from "@/lib/validation";

/** Daily view: tasks due on the selected date (today by default) with day-by-day navigation. */
export function TodayView({ initialDate }: { initialDate?: string }) {
  const today = todayLocal();
  const [date, setDate] = useState(initialDate ?? today);
  const tasks = useDailyTasks(date);

  return (
    <section>
      <h1>{date === today ? "오늘 할 일" : `${date} 할 일`}</h1>

      <div className="toolbar">
        <button type="button" className="btn" onClick={() => setDate(addDays(date, -1))}>
          ← 이전 날
        </button>
        <div className="field">
          <label htmlFor="daily-date">날짜</label>
          <input
            id="daily-date"
            type="date"
            value={date}
            onChange={(e) => {
              if (isValidDateString(e.target.value)) setDate(e.target.value);
            }}
          />
        </div>
        <button type="button" className="btn" onClick={() => setDate(addDays(date, 1))}>
          다음 날 →
        </button>
        <button type="button" className="btn" onClick={() => setDate(today)} disabled={date === today}>
          오늘
        </button>
      </div>

      <div className="panel">
        <h2>새 할 일</h2>
        <TaskCreateForm key={date} preferredDate={date} />
      </div>

      {tasks.isPending && <Loading />}
      {tasks.isError && <ErrorMessage message={errorMessage(tasks.error)} />}
      {tasks.isSuccess && <KanbanBoard tasks={tasks.data} emptyText={`${date} 마감인 할 일이 없습니다.`} showPlanLink />}
      {tasks.isSuccess && <CarryOverPanel key={date} scope={{ date }} tasks={tasks.data} />}
    </section>
  );
}
