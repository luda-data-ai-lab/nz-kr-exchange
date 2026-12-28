import type { NextRequest } from "next/server";
import { adminRoute, json, requestToken } from "../../../../../lib/auth/http";
import { authService } from "../../../../../lib/auth/service";

export function GET(request: NextRequest) {
  return adminRoute(request, async () => json(await authService().safetyFlags(
    requestToken(request), request.nextUrl.searchParams.get("status") ?? undefined,
  )));
}
