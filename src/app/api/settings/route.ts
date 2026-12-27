import type { NextRequest } from "next/server";
import { authRoute, json } from "../../../lib/auth/http";
import { authService } from "../../../lib/auth/service";

export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  return authRoute(request, async () => json(await authService().publicSettings()));
}
