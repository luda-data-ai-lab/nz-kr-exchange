import type { NextRequest } from "next/server";
import { adminRoute, json, readBody, requestToken } from "../../../../lib/auth/http";
import { authService } from "../../../../lib/auth/service";

export function GET(request: NextRequest) {
  return adminRoute(request, async () => json({ groups: await authService().groups(requestToken(request)) }));
}

export function POST(request: NextRequest) {
  return adminRoute(request, async () => json({ group: await authService().createGroup(requestToken(request), await readBody(request)) }, 201));
}
