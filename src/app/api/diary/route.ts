import type { NextRequest } from "next/server";
import { authRoute, clientIp, json, readBody, requestToken } from "../../../lib/auth/http";
import { authService } from "../../../lib/auth/service";
import { exchangeBodyBytes } from "../../../lib/exchange";

export function GET(request: NextRequest) {
  return authRoute(request, async () => json(await authService().diary(
    requestToken(request), clientIp(request), request.nextUrl.searchParams,
  )), true);
}

export function POST(request: NextRequest) {
  return authRoute(request, async () => json(await authService().postDiary(
    requestToken(request), await readBody(request, exchangeBodyBytes), clientIp(request),
  ), 201), true);
}
