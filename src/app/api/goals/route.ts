import { handle, json, parseBody, parseQuery } from "@/lib/api";
import { createGoal, createGoalSchema, listGoals, listGoalsQuerySchema } from "@/lib/server/goals";

export async function GET(request: Request): Promise<Response> {
  return handle(request, async () => json(await listGoals(parseQuery(request, listGoalsQuerySchema))));
}

export async function POST(request: Request): Promise<Response> {
  return handle(request, async () => json(await createGoal(await parseBody(request, createGoalSchema)), 201));
}
