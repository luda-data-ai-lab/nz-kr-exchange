import type { NextRequest } from "next/server";
import { authRoute, requestToken, sessionResponse } from "../../../../lib/auth/http";
import { authService } from "../../../../lib/auth/service";

export function POST(request: NextRequest) {
  return authRoute(request, async () => {
    await authService().logout(requestToken(request));
    return sessionResponse({ ok: true });
  });
}
