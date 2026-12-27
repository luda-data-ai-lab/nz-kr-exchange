import type { NextRequest } from "next/server";
import { adminRoute, json, readBody, requestToken } from "../../../../../../lib/auth/http";
import { authService } from "../../../../../../lib/auth/service";

export function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  return adminRoute(request, async () => json(await authService().changeGroupMembership(
    requestToken(request), (await params).id, await readBody(request),
  )));
}
