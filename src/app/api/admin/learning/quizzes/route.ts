import type { NextRequest } from "next/server";
import { adminRoute, clientIp, json, readBody, requestToken } from "../../../../../lib/auth/http";
import { authService } from "../../../../../lib/auth/service";

export function POST(request: NextRequest) {
  return adminRoute(request, async () => json(await authService().saveLearning(
    requestToken(request), "quizzes", await readBody(request, 12_288), clientIp(request),
  )));
}
