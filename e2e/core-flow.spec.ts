import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
import { ALICE, loginAs, test, unique } from "./helpers";

/** 'YYYY-MM-DD' in the local time zone (browser and server run on the same machine). */
function localDate(offsetDays = 0): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Real pointer drag for dnd-kit: press on the handle, move past the PointerSensor activation
 * distance (5px) in small steps, glide to the target's centre, then release.
 */
async function dragTo(page: Page, handle: Locator, target: Locator): Promise<void> {
  // Keep both ends out of dnd-kit's auto-scroll zones (outer 20% of the viewport): a drop point near
  // the bottom edge scrolls the window mid-drag and the card ends up below the column it aimed at.
  await target.evaluate((el) => el.scrollIntoView({ block: "center" }));
  const from = await handle.boundingBox();
  const to = await target.boundingBox();
  if (!from || !to) throw new Error("drag source or target is not visible");

  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  const endX = to.x + to.width / 2;
  const endY = to.y + to.height / 2;

  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 10, startY + 2, { steps: 5 });
  await page.mouse.move(endX, endY, { steps: 20 });
  await page.mouse.move(endX + 1, endY + 1, { steps: 2 });
  // The column highlights once dnd-kit resolves it as the drop target; release only then.
  await expect(target).toHaveClass(/kanban__column--over/);
  await page.mouse.up();
}

async function createGoalViaApi(request: APIRequestContext, title: string): Promise<string> {
  const res = await request.post("/api/goals", { data: { title, year: new Date().getFullYear() } });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

async function createPlanViaApi(
  request: APIRequestContext,
  goalId: string,
  title: string,
  startDate: string,
  endDate: string,
): Promise<string> {
  const res = await request.post("/api/weekly-plans", { data: { goalId, title, startDate, endDate } });
  expect(res.status()).toBe(201);
  return ((await res.json()) as { id: string }).id;
}

test("goal → weekly plan → 2 tasks → drag one to Done → weekly 50% and goal 50%", async ({ page }) => {
  const goalTitle = unique("E2E 목표");
  const planTitle = unique("E2E 주간");
  const taskA = unique("할 일 A");
  const taskB = unique("할 일 B");
  await loginAs(page, ALICE);

  // 1. 1년 목표 생성
  await page.goto("/goals");
  await page.getByLabel("목표 제목").fill(goalTitle);
  await page.getByRole("button", { name: "목표 추가" }).click();
  const goalLink = page.getByRole("link", { name: goalTitle });
  await expect(goalLink).toBeVisible();

  // 2. 주간 계획 생성 (기본 기간: 오늘 ~ 오늘+6)
  await goalLink.click();
  await expect(page.getByRole("heading", { level: 1, name: new RegExp(goalTitle) })).toBeVisible();
  await page.getByLabel("주간 계획 제목").fill(planTitle);
  await expect(page.getByLabel("시작일")).toHaveValue(localDate());
  await expect(page.getByLabel("종료일")).toHaveValue(localDate(6));
  await page.getByRole("button", { name: "주간 계획 추가" }).click();
  const planLink = page.getByRole("link", { name: planTitle });
  await expect(planLink).toBeVisible();

  // 3. 할 일 2개 생성
  await planLink.click();
  await expect(page.getByRole("heading", { level: 1, name: planTitle })).toBeVisible();
  const todoColumn = page.getByRole("region", { name: "할 일 (Todo)" });
  const doneColumn = page.getByRole("region", { name: "완료 (Done)" });
  for (const title of [taskA, taskB]) {
    await page.getByLabel("할 일 제목").fill(title);
    await page.getByRole("button", { name: "할 일 추가" }).click();
    await expect(todoColumn.getByText(title)).toBeVisible();
  }
  const weekly = page.getByRole("progressbar", { name: `${planTitle} 주간 진행률` });
  const goal = page.getByRole("progressbar", { name: `${goalTitle} 목표 달성률` });
  await expect(weekly).toHaveAttribute("aria-valuenow", "0");
  await expect(goal).toHaveAttribute("aria-valuenow", "0");

  // 4. 하나를 Done 컬럼으로 실제 마우스 드래그
  const statusRequest = page.waitForResponse(
    (res) => res.url().includes("/status") && res.request().method() === "PATCH",
  );
  await dragTo(page, page.getByRole("button", { name: `${taskA} 이동` }), doneColumn);
  expect((await statusRequest).status()).toBe(200);
  await expect(doneColumn.getByText(taskA)).toBeVisible();
  await expect(todoColumn.getByText(taskB)).toBeVisible();
  await expect(page.getByRole("combobox", { name: `${taskA} 상태` })).toHaveValue("done");

  // 5. 주간 진행률 50%, 목표 달성률 50% (새로고침 없이 반영)
  await expect(weekly).toHaveAttribute("aria-valuenow", "50");
  await expect(goal).toHaveAttribute("aria-valuenow", "50");
  await expect(page.locator(".progress", { has: weekly })).toContainText("50%");
  await expect(page.locator(".progress", { has: goal })).toContainText("50%");

  // 서버에 저장된 값이 다시 읽어도 유지되고, 목표 목록 카드에도 표시된다
  await page.reload();
  await expect(page.getByRole("region", { name: "완료 (Done)" }).getByText(taskA)).toBeVisible();
  await expect(weekly).toHaveAttribute("aria-valuenow", "50");
  await page.goto("/goals");
  await expect(page.getByRole("progressbar", { name: `${goalTitle} 달성률` })).toHaveAttribute("aria-valuenow", "50");
});

test("due date outside the weekly plan period is rejected", async ({ page }) => {
  await loginAs(page, ALICE);
  // API calls share the browser's session cookie.
  const request = page.request;
  const start = localDate();
  const end = localDate(6);
  const goalId = await createGoalViaApi(request, unique("기간 목표"));
  const planId = await createPlanViaApi(request, goalId, unique("기간 주간"), start, end);
  const taskTitle = unique("기간 밖 할 일");

  await page.goto(`/weeks/${planId}`);
  const due = page.getByLabel("마감일");
  await expect(due).toHaveAttribute("min", start);
  await expect(due).toHaveAttribute("max", end);

  // The browser refuses to submit a date after the max.
  await page.getByLabel("할 일 제목").fill(taskTitle);
  await due.fill(localDate(7));
  await page.getByRole("button", { name: "할 일 추가" }).click();
  expect(await due.evaluate((el: HTMLInputElement) => el.validity.rangeOverflow)).toBe(true);

  // Even with native validation bypassed, the form's own check shows the guidance message.
  await page.locator("form", { has: due }).evaluate((form: HTMLFormElement) => (form.noValidate = true));
  await due.fill(localDate(-1));
  await page.getByRole("button", { name: "할 일 추가" }).click();
  await expect(page.locator("form", { has: due }).getByRole("alert")).toHaveText(`마감일은 주간 계획 기간(${start} ~ ${end}) 안이어야 합니다.`);
  await expect(page.getByText("이 주간 계획에 할 일이 없습니다.")).toBeVisible();

  // The API rejects it too, and nothing was saved.
  const res = await request.post("/api/tasks", { data: { weeklyPlanId: planId, title: taskTitle, dueDate: localDate(7) } });
  expect(res.status()).toBe(400);
  expect(((await res.json()) as { error: { code: string } }).error.code).toBe("DUE_DATE_OUT_OF_RANGE");
  const tasks = await request.get(`/api/tasks?view=weekly&weeklyPlanId=${planId}`);
  expect(await tasks.json()).toEqual([]);
});

test("deleting a goal that has weekly plans is blocked with a guidance message", async ({ page }) => {
  await loginAs(page, ALICE);
  // API calls share the browser's session cookie.
  const request = page.request;
  const goalTitle = unique("삭제 목표");
  const goalId = await createGoalViaApi(request, goalTitle);
  await createPlanViaApi(request, goalId, unique("삭제 주간"), localDate(), localDate(6));

  await page.goto("/goals");
  const card = page.getByRole("listitem").filter({ has: page.getByRole("link", { name: goalTitle }) });
  page.once("dialog", (dialog) => void dialog.accept());
  await card.getByRole("button", { name: "삭제" }).click();

  await expect(card.getByRole("alert")).toHaveText(
    "연결된 주간 계획이 1개 있어 1년 목표를 삭제할 수 없습니다. 주간 계획을 먼저 삭제하세요.",
  );
  // The warning modal offers the P1 options; closing it keeps the goal.
  const modal = page.getByRole("dialog", { name: `'${goalTitle}' 목표 삭제` });
  await expect(modal).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(modal).toBeHidden();

  await page.reload();
  await expect(page.getByRole("link", { name: goalTitle })).toBeVisible();
  expect((await request.get(`/api/goals/${goalId}`)).status()).toBe(200);
});
