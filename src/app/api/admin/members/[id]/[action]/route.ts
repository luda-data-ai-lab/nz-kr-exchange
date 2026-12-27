import type { NextRequest } from "next/server";
import { authRoute, json, readBody, requestToken } from "../../../../../../lib/auth/http";
import { authService, AuthError } from "../../../../../../lib/auth/service";

export function POST(request: NextRequest, context: { params: Promise<{ id: string; action: string }> }) {
  return authRoute(request, async () => {
    const { id, action } = await context.params;
    if (action !== "approve" && action !== "reject" && action !== "suspend" &&
        action !== "temp-password" && action !== "revoke-sessions") throw new AuthError(404, "NOT_FOUND");
    const body = action === "approve" ? await readBody(request) : {};
    return json(await authService().manage(requestToken(request), id, action, body));
  });
}
