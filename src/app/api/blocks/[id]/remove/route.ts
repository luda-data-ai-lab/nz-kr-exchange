import type { NextRequest } from "next/server";
import { authRoute, clientIp, json, requestToken } from "../../../../../lib/auth/http";
import { authService } from "../../../../../lib/auth/service";

export function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return authRoute(request, async () => json(await authService().unblock(
    requestToken(request), (await params).id, clientIp(request),
  )));
}
