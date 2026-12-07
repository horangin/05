import { handle, json, parseBody, parseQuery } from "@/lib/api";
import {
  createWeeklyPlan,
  createWeeklyPlanSchema,
  listWeeklyPlans,
  listWeeklyPlansQuerySchema,
} from "@/lib/server/weeklyPlans";

export async function GET(request: Request): Promise<Response> {
  return handle(request, async () => json(await listWeeklyPlans(parseQuery(request, listWeeklyPlansQuerySchema))));
}

export async function POST(request: Request): Promise<Response> {
  return handle(request, async () => json(await createWeeklyPlan(await parseBody(request, createWeeklyPlanSchema)), 201));
}
