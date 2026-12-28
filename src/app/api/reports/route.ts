import type { NextRequest } from "next/server";
import { authRoute, clientIp, json, readBody, requestToken } from "../../../lib/auth/http";
import { authService } from "../../../lib/auth/service";

export function POST(request: NextRequest) {
  return authRoute(request, async () => json(await authService().report(
    requestToken(request), await readBody(request), clientIp(request),
  ), 201));
}
