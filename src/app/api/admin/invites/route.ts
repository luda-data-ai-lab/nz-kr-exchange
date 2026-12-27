import type { NextRequest } from "next/server";
import { adminRoute, json, readBody, requestToken } from "../../../../lib/auth/http";
import { authService } from "../../../../lib/auth/service";

export function GET(request: NextRequest) {
  return adminRoute(request, async () => json({ invites: await authService().invites(requestToken(request)) }));
}

export function POST(request: NextRequest) {
  return adminRoute(request, async () => json(await authService().createInvite(requestToken(request), await readBody(request)), 201));
}
