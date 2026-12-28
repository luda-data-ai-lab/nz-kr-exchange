import type { NextRequest } from "next/server";
import { authRoute, clientIp, json, readBody, requestToken } from "../../../../lib/auth/http";
import { authService } from "../../../../lib/auth/service";
import { exchangeBodyBytes } from "../../../../lib/exchange";

export function POST(request: NextRequest) {
  return authRoute(request, async () => json(await authService().postDiaryNote(
    requestToken(request), await readBody(request, exchangeBodyBytes), clientIp(request),
  ), 201), true);
}
