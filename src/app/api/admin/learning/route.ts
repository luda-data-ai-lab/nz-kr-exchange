import type { NextRequest } from "next/server";
import { adminRoute, clientIp, json, requestToken } from "../../../../lib/auth/http";
import { authService } from "../../../../lib/auth/service";

export function GET(request: NextRequest) {
  return adminRoute(request, async () => json(await authService().adminLearning(
    requestToken(request), clientIp(request), request.nextUrl.searchParams,
  )));
}
