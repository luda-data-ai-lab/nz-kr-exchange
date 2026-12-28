import type { NextRequest } from "next/server";
import { authRoute, clientIp, json, requestToken } from "../../../lib/auth/http";
import { authService } from "../../../lib/auth/service";
export function GET(request: NextRequest) {
  return authRoute(request, async () => json(await authService().learning(
    requestToken(request), clientIp(request), request.nextUrl.searchParams,
  )), true);
}
