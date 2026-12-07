"use client";

import { useState } from "react";
import { EmptyState } from "@/components/EmptyState";
import { ErrorMessage } from "@/components/ErrorMessage";
import { Loading } from "@/components/Loading";
import { ProgressBar } from "@/components/ProgressBar";
import { AchievementChart } from "@/features/dashboard/components/AchievementChart";
import { useDashboard } from "@/features/dashboard/hooks/useDashboard";
import { errorMessage } from "@/lib/http";
import type { Dashboard } from "@/types";

export function DashboardView() {
  const [yearText, setYearText] = useState(String(new Date().getFullYear()));
  const year = /^\d{4}$/.test(yearText) ? Number(yearText) : undefined;
  const dashboard = useDashboard(year);

  return (
    <section>
      <h1>달성률 대시보드</h1>
      <div className="toolbar">
        <div className="field">
          <label htmlFor="dashboard-year">연도</label>
          <input
            id="dashboard-year"
            type="number"
            min={1900}
            max={9999}
            value={yearText}
            onChange={(e) => setYearText(e.target.value)}
          />
        </div>
      </div>

      {year === undefined && <p className="muted">연도를 4자리 숫자로 입력하세요.</p>}
      {year !== undefined && dashboard.isPending && <Loading />}
      {dashboard.isError && <ErrorMessage message={errorMessage(dashboard.error)} />}
      {dashboard.isSuccess && <DashboardContent data={dashboard.data} />}
    </section>
  );
}

function DashboardContent({ data }: { data: Dashboard }) {
  if (data.goals.length === 0) {
    return <EmptyState>{data.year}년에 등록된 목표가 없어 표시할 데이터가 없습니다.</EmptyState>;
  }

  return (
    <>
      <section aria-labelledby="dashboard-trend">
        <h2 id="dashboard-trend">목표별 달성률 추이</h2>
        {data.goals.map((goal) => (
          <article key={goal.id} className="panel">
            <h3>{goal.title}</h3>
            <ProgressBar progress={goal.progress} label={`${goal.title} 연간 달성률`} />
            {goal.series.length === 0 ? (
              <EmptyState>주간 계획이 없어 추이를 표시할 수 없습니다.</EmptyState>
            ) : (
              <AchievementChart goalTitle={goal.title} series={goal.series} />
            )}
          </article>
        ))}
        <p className="muted">진한 점은 종료된 주간 계획의 스냅샷 값입니다. 할 일이 없는 주는 선이 끊깁니다.</p>
      </section>

      <section aria-labelledby="dashboard-weeks">
        <h2 id="dashboard-weeks">주간 진행률 비교</h2>
        {data.weeks.length === 0 ? (
          <EmptyState>비교할 주간 계획이 없습니다.</EmptyState>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th scope="col">주간 계획</th>
                <th scope="col">목표</th>
                <th scope="col">기간</th>
                <th scope="col">진행률</th>
                <th scope="col">이월</th>
              </tr>
            </thead>
            <tbody>
              {data.weeks.map((week) => (
                <tr key={week.weeklyPlanId}>
                  <th scope="row">
                    {week.title}
                    {week.fromSnapshot && <span className="muted"> (종료)</span>}
                  </th>
                  <td>{week.goalTitle}</td>
                  <td>
                    {week.startDate} ~ {week.endDate}
                  </td>
                  <td>
                    <ProgressBar progress={week.progress} label={`${week.goalTitle} ${week.title} 진행률`} />
                  </td>
                  <td>{week.carriedOver}건</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="dashboard-carry-over">
        <h2 id="dashboard-carry-over">이월 통계</h2>
        <div className="panel">
          <p className="muted">총 이월 건수</p>
          <p className="stat" aria-label={`총 이월 건수 ${data.carryOver.total}건`}>
            {data.carryOver.total}건
          </p>
          {data.carryOver.total === 0 ? (
            <EmptyState>이월된 할 일이 없습니다.</EmptyState>
          ) : (
            <ul>
              {data.goals.map((goal) => (
                <li key={goal.id}>
                  {goal.title}: {goal.carriedOver}건
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </>
  );
}
