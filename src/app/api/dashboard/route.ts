import { handle, json, parseQuery } from "@/lib/api";
import { dashboardQuerySchema, getDashboard } from "@/lib/server/dashboard";

export async function GET(request: Request): Promise<Response> {
  return handle(request, async () => json(await getDashboard(parseQuery(request, dashboardQuerySchema))));
}
