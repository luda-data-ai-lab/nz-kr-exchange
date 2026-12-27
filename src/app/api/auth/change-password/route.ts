import type { NextRequest } from "next/server";
import { authRoute, clientIp, readBody, requestToken, sessionResponse } from "../../../../lib/auth/http";
import { authService } from "../../../../lib/auth/service";

export function POST(request: NextRequest) {
  return authRoute(request, async () => {
    const { user, token, maxAge } = await authService().changePassword(
      requestToken(request), await readBody(request), clientIp(request));
    return sessionResponse({ user }, token, maxAge);
  });
}
