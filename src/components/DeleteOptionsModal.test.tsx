// @vitest-environment jsdom
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { DeleteOptionsModal } from "@/components/DeleteOptionsModal";
import { ApiClientError } from "@/lib/http";

function setup(overrides: Partial<Parameters<typeof DeleteOptionsModal>[0]> = {}) {
  const onConfirm = vi.fn(async () => undefined);
  const onClose = vi.fn();
  render(
    <DeleteOptionsModal
      title="'운동' 목표 삭제"
      childLabel="주간 계획"
      childCount={3}
      cascadeHint="모두 삭제합니다."
      detachHint="옮깁니다."
      targetLabel="이동할 목표"
      targets={[{ id: "g2", label: "독서 (2026)" }]}
      onConfirm={onConfirm}
      onClose={onClose}
      {...overrides}
    />,
  );
  return { onConfirm, onClose };
}

describe("DeleteOptionsModal", () => {
  it("shows the child count and both options, defaulting to '일괄 삭제'", async () => {
    const { onConfirm } = setup();
    const dialog = screen.getByRole("dialog", { name: "'운동' 목표 삭제" });
    expect(dialog).toHaveTextContent("연결된 주간 계획이(가) 3개 있습니다.");
    expect(screen.getByRole("radio", { name: "일괄 삭제" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "다른 상위로 이동" })).not.toBeChecked();

    await userEvent.click(screen.getByRole("button", { name: "모두 삭제" }));
    expect(onConfirm).toHaveBeenCalledWith({ mode: "cascade" });
  });

  it("requires a target for '다른 상위로 이동' and sends it", async () => {
    const { onConfirm } = setup();
    await userEvent.click(screen.getByRole("radio", { name: "다른 상위로 이동" }));
    const submit = screen.getByRole("button", { name: "이동 후 삭제" });
    expect(submit).toBeDisabled();

    await userEvent.selectOptions(screen.getByLabelText("이동할 목표"), "g2");
    expect(submit).toBeEnabled();
    await userEvent.click(submit);
    expect(onConfirm).toHaveBeenCalledWith({ mode: "detach", targetId: "g2" });
  });

  it("explains when there is no other parent to move to", async () => {
    setup({ targets: [] });
    await userEvent.click(screen.getByRole("radio", { name: "다른 상위로 이동" }));
    expect(screen.getByText("이동할 수 있는 대상이 없습니다.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "이동 후 삭제" })).toBeDisabled();
  });

  it("keeps the modal open and shows the API error when the request fails", async () => {
    const onConfirm = vi.fn(async () => {
      throw new ApiClientError(422, "TASKS_OUT_OF_TARGET_RANGE", "마감일이 대상 기간을 벗어납니다.");
    });
    setup({ onConfirm });
    await userEvent.click(screen.getByRole("button", { name: "모두 삭제" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("마감일이 대상 기간을 벗어납니다.");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("closes on 취소", async () => {
    const { onClose, onConfirm } = setup();
    await userEvent.click(screen.getByRole("button", { name: "취소" }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
