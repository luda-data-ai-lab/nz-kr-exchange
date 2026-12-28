import type { NextRequest } from "next/server";
import { authRoute, clientIp, json, readBody, requestToken } from "../../../lib/auth/http";
import { authService } from "../../../lib/auth/service";

export function GET(request: NextRequest) {
  return authRoute(request, async () => json(await authService().blocks(
    requestToken(request), clientIp(request), request.nextUrl.searchParams,
  )), true);
}

export function POST(request: NextRequest) {
  return authRoute(request, async () => json(await authService().block(
    requestToken(request), await readBody(request), clientIp(request),
  ), 201));
}
