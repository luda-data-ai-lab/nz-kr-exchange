import type { NextRequest } from "next/server";
import { authRoute, json, requestToken } from "../../../../lib/auth/http";
import { authService } from "../../../../lib/auth/service";

export function GET(request: NextRequest) {
  return authRoute(request, async () => json({ user: await authService().me(requestToken(request)) }));
}
