import type { NextRequest } from "next/server";
import { authRoute, clientIp, requestToken } from "../../../../lib/auth/http";
import { authService } from "../../../../lib/auth/service";
import { voiceResponse } from "../../../../lib/auth/voice-http";

export function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return authRoute(request, async () => voiceResponse(await authService().voice(
    requestToken(request), clientIp(request), (await params).id,
  ), request.headers.get("range")), true);
}
