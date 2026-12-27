import { getMode } from "../../../lib/env";

export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(
    { status: "ok", mode: getMode(), timestamp: new Date().toISOString() },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
