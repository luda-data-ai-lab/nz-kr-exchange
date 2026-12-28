import type { NextRequest } from "next/server";
import { authRoute, clientIp, json, requestToken } from "../../../lib/auth/http";
import { authService } from "../../../lib/auth/service";
import { readVoiceForm } from "../../../lib/auth/voice-http";

export function POST(request: NextRequest) {
  return authRoute(request, async () => json(await authService().postVoice(
    requestToken(request), clientIp(request), () => readVoiceForm(request),
  ), 201));
}
