// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProgressBar } from "@/components/ProgressBar";
import { calculateProgress } from "@/lib/progress";

describe("ProgressBar", () => {
  it("shows the percent, counts and an accessible progressbar", () => {
    render(<ProgressBar progress={calculateProgress(1, 4)} label="주간 진행률" />);
    expect(screen.getByText("25%")).toBeInTheDocument();
    expect(screen.getByText("(1/4)")).toBeInTheDocument();
    const bar = screen.getByRole("progressbar", { name: "주간 진행률" });
    expect(bar).toHaveAttribute("aria-valuenow", "25");
  });

  it("shows '할 일 없음' instead of 0% when the denominator is 0", () => {
    render(<ProgressBar progress={calculateProgress(0, 0)} label="주간 진행률" />);
    expect(screen.getByText("할 일 없음")).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
    expect(screen.queryByText("0%")).not.toBeInTheDocument();
  });

  it("derives display values through lib/progress (percent recomputed from done/total)", () => {
    // A stale/inconsistent percent from the caller is ignored; calculateProgress(3, 4) => 75.
    render(<ProgressBar progress={{ done: 3, total: 4, percent: 10, empty: false }} label="달성률" />);
    expect(screen.getByText("75%")).toBeInTheDocument();
  });
});
