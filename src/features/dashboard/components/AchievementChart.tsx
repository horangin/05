import { useId } from "react";
import type { DashboardWeek } from "@/types";

const WIDTH = 560;
const HEIGHT = 220;
const PAD = { top: 16, right: 16, bottom: 36, left: 44 };
const PLOT_W = WIDTH - PAD.left - PAD.right;
const PLOT_H = HEIGHT - PAD.top - PAD.bottom;
const Y_TICKS = [0, 50, 100];

function describe(week: DashboardWeek): string {
  const { percent, done, total } = week.progress;
  const value = percent === null ? "할 일 없음" : `${percent}% (${done}/${total})`;
  return `${week.title} (${week.startDate} ~ ${week.endDate}): ${value}${week.fromSnapshot ? ", 종료 시점 스냅샷" : ""}`;
}

function shortDate(date: string): string {
  return date.slice(5);
}

/**
 * Weekly achievement trend of one goal as an SVG line chart (0-100%).
 * Weeks without tasks have no percentage: they keep their x slot but break the line instead of plotting 0%.
 * Accessible through role="img" + title/desc, per-point <title> tooltips and a visually hidden data table.
 */
export function AchievementChart({ goalTitle, series }: { goalTitle: string; series: DashboardWeek[] }) {
  const titleId = useId();
  const descId = useId();
  const x = (index: number) =>
    PAD.left + (series.length === 1 ? PLOT_W / 2 : (index / (series.length - 1)) * PLOT_W);
  const y = (percent: number) => PAD.top + (1 - percent / 100) * PLOT_H;

  // Consecutive weeks with a percentage form one segment; an empty week breaks the line.
  const segments: string[] = [];
  let current: string[] = [];
  series.forEach((week, index) => {
    if (week.progress.percent === null) {
      if (current.length > 0) segments.push(current.join(" "));
      current = [];
      return;
    }
    current.push(`${x(index)},${y(week.progress.percent)}`);
  });
  if (current.length > 0) segments.push(current.join(" "));

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-labelledby={`${titleId} ${descId}`}>
        <title id={titleId}>{`${goalTitle} 주차별 달성률 추이`}</title>
        <desc id={descId}>{series.map(describe).join(" / ")}</desc>

        {Y_TICKS.map((tick) => (
          <g key={tick} aria-hidden="true">
            <line className="chart__grid" x1={PAD.left} x2={WIDTH - PAD.right} y1={y(tick)} y2={y(tick)} />
            <text className="chart__axis-label" x={PAD.left - 8} y={y(tick) + 4} textAnchor="end">
              {tick}%
            </text>
          </g>
        ))}

        {series.map((week, index) => (
          <text
            key={week.weeklyPlanId}
            aria-hidden="true"
            className="chart__axis-label"
            x={x(index)}
            y={HEIGHT - PAD.bottom + 18}
            textAnchor="middle"
          >
            {shortDate(week.startDate)}
          </text>
        ))}

        {segments.map((points) => (
          <polyline key={points} className="chart__line" points={points} aria-hidden="true" />
        ))}

        {series.map((week, index) =>
          week.progress.percent === null ? null : (
            <circle
              key={week.weeklyPlanId}
              className={`chart__point${week.fromSnapshot ? " chart__point--snapshot" : ""}`}
              cx={x(index)}
              cy={y(week.progress.percent)}
              r={5}
            >
              <title>{describe(week)}</title>
            </circle>
          ),
        )}
      </svg>

      <table className="visually-hidden">
        <caption>{`${goalTitle} 주차별 달성률 데이터`}</caption>
        <thead>
          <tr>
            <th scope="col">주간 계획</th>
            <th scope="col">기간</th>
            <th scope="col">달성률</th>
          </tr>
        </thead>
        <tbody>
          {series.map((week) => (
            <tr key={week.weeklyPlanId}>
              <th scope="row">{week.title}</th>
              <td>
                {week.startDate} ~ {week.endDate}
              </td>
              <td>
                {week.progress.percent === null ? "할 일 없음" : `${week.progress.percent}%`}
                {week.fromSnapshot ? " (스냅샷)" : ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
