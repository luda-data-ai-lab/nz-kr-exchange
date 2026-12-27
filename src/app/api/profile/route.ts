import type { NextRequest } from "next/server";
import { authRoute, clientIp, json, readBody, requestToken } from "../../../lib/auth/http";
import { authService } from "../../../lib/auth/service";

export function GET(request: NextRequest) {
  return authRoute(request, async () => json(await authService().profile(requestToken(request))), true);
}

export function POST(request: NextRequest) {
  return authRoute(request, async () =>
    json(await authService().updateProfile(requestToken(request), await readBody(request), clientIp(request))));
}
