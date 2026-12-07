import { handle, json, parseBody, parseId } from "@/lib/api";
import { updateTaskStatus, updateTaskStatusSchema } from "@/lib/server/tasks";

interface Context {
  params: Promise<{ id: string }>;
}

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  return handle(request, async () => {
    const id = parseId((await params).id);
    return json(await updateTaskStatus(id, await parseBody(request, updateTaskStatusSchema)));
  });
}
