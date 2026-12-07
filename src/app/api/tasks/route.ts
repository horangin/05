import { handle, json, parseBody, parseQuery } from "@/lib/api";
import { createTask, createTaskSchema, listTasks, listTasksQuerySchema } from "@/lib/server/tasks";

export async function GET(request: Request): Promise<Response> {
  return handle(request, async () => json(await listTasks(parseQuery(request, listTasksQuerySchema))));
}

export async function POST(request: Request): Promise<Response> {
  return handle(request, async () => json(await createTask(await parseBody(request, createTaskSchema)), 201));
}
