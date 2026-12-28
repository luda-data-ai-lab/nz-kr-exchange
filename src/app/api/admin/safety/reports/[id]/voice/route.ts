import type { NextRequest } from "next/server";
import { adminRoute, clientIp, requestToken } from "../../../../../../../lib/auth/http";
import { authService } from "../../../../../../../lib/auth/service";
import { voiceResponse } from "../../../../../../../lib/auth/voice-http";

export function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return adminRoute(request, async () => voiceResponse(await authService().safetyReportVoice(
    requestToken(request), clientIp(request), (await params).id,
  ), request.headers.get("range")));
}
