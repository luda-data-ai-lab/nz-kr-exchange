import type { NextRequest } from "next/server";
import { adminRoute, json, readBody, requestToken } from "../../../../lib/auth/http";
import { authService } from "../../../../lib/auth/service";

export function GET(request: NextRequest) {
  return adminRoute(request, async () => json(await authService().settings(requestToken(request))));
}

export function POST(request: NextRequest) {
  return adminRoute(request, async () => json(await authService().updateSettings(requestToken(request), await readBody(request, 32_768))));
}
