import { handle, json, noContent, parseBody, parseId } from "@/lib/api";
import { deleteTask, getTask, updateTask, updateTaskSchema } from "@/lib/server/tasks";

interface Context {
  params: Promise<{ id: string }>;
}

export async function GET(request: Request, { params }: Context): Promise<Response> {
  return handle(request, async () => json(await getTask(parseId((await params).id))));
}

export async function PATCH(request: Request, { params }: Context): Promise<Response> {
  return handle(request, async () => {
    const id = parseId((await params).id);
    return json(await updateTask(id, await parseBody(request, updateTaskSchema)));
  });
}

export async function DELETE(request: Request, { params }: Context): Promise<Response> {
  return handle(request, async () => {
    await deleteTask(parseId((await params).id));
    return noContent();
  });
}
