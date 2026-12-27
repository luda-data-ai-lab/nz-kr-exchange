import type { NextRequest } from "next/server";
import { authRoute, clientIp, json, readBody } from "../../../../lib/auth/http";
import { authService } from "../../../../lib/auth/service";

export function POST(request: NextRequest) {
  return authRoute(request, async () => json(await authService().signup(await readBody(request), clientIp(request)), 201));
}
