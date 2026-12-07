import { deleteOptionsSchema, handle, json, noContent, parseBody, parseId, parseQuery } from "@/lib/api";
import { deleteGoal, getGoal, updateGoal, updateGoalSchema } from "@/lib/server/goals";

interface Context {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Context): Promise<Response> {
  return handle(request, async () => json(await getGoal(parseId((await params).id))));
}

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  return handle(request, async () => {
    const id = parseId((await params).id);
    return json(await updateGoal(id, await parseBody(request, updateGoalSchema)));
  });
}

export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  return handle(request, async () => {
    const id = parseId((await params).id);
    await deleteGoal(id, parseQuery(request, deleteOptionsSchema));
    return noContent();
  });
}
