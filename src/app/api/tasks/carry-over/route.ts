import { handle, json, parseBody } from "@/lib/api";
import { carryOverSchema, carryOverTasks } from "@/lib/server/carryOver";

// Static segment: Next.js matches /api/tasks/carry-over here before the dynamic /api/tasks/[id].
export async function POST(request: Request): Promise<Response> {
  return handle(request, async () => json(await carryOverTasks(await parseBody(request, carryOverSchema))));
}
