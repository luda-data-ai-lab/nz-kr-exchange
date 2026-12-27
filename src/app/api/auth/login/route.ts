import type { NextRequest } from "next/server";
import { authRoute, clientIp, readBody, requestToken, sessionResponse } from "../../../../lib/auth/http";
import { authService } from "../../../../lib/auth/service";

export function POST(request: NextRequest) {
  return authRoute(request, async () => {
    const { user, token, maxAge, mfaRequired } = await authService().login(
      await readBody(request), clientIp(request), requestToken(request));
    return sessionResponse(mfaRequired ? { mfaRequired } : { user, mfaRequired }, token, maxAge);
  });
}
