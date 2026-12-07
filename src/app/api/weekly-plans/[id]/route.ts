import { deleteOptionsSchema, handle, json, noContent, parseBody, parseId, parseQuery } from "@/lib/api";
import { deleteWeeklyPlan, getWeeklyPlan, updateWeeklyPlan, updateWeeklyPlanSchema } from "@/lib/server/weeklyPlans";

interface Context {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Context): Promise<Response> {
  return handle(request, async () => json(await getWeeklyPlan(parseId((await params).id))));
}

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  return handle(request, async () => {
    const id = parseId((await params).id);
    return json(await updateWeeklyPlan(id, await parseBody(request, updateWeeklyPlanSchema)));
  });
}

export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  return handle(request, async () => {
    const id = parseId((await params).id);
    await deleteWeeklyPlan(id, parseQuery(request, deleteOptionsSchema));
    return noContent();
  });
}
