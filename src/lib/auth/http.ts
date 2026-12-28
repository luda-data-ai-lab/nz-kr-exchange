import { isIP } from "node:net";
import { NextResponse, type NextRequest } from "next/server";
import { AuthError, SafetyBlockedError } from "./service";

export const sessionCookie = "nzkr_session";

export function requestToken(request: NextRequest) {
  return request.cookies.get(sessionCookie)?.value;
}

export function clientIp(request: NextRequest) {
  const ip = request.headers.get("x-real-ip")?.trim();
  return ip && isIP(ip) ? ip : "unknown";
}

function sameOrigin(request: NextRequest) {
  const source = request.headers.get("origin") ?? request.headers.get("referer");
  if (request.method === "GET" && source === null) return request.headers.get("sec-fetch-site") === "same-origin";
  try {
    const origin = new URL(source ?? "").origin;
    const configured = process.env.APP_URL;
    const local = request.nextUrl.origin;
    if (process.env.NODE_ENV === "production" && !configured) return false;
    if (origin === new URL(configured ?? local).origin) return true;
    return process.env.NODE_ENV !== "production" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(request.nextUrl.hostname) && origin === local;
  } catch {
    return false;
  }
}

export async function readBody(request: NextRequest, maxBytes = 4096): Promise<Record<string, unknown>> {
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json") {
    throw new AuthError(415, "INVALID_INPUT");
  }
  const reader = request.body?.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let json = "";
  let bytes = 0;
  try {
    if (!reader) throw new Error();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) {
        await reader.cancel();
        throw new AuthError(413, "INVALID_INPUT");
      }
      json += decoder.decode(value, { stream: true });
    }
    const body = JSON.parse(json + decoder.decode());
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error();
    return body;
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError(400, "INVALID_INPUT");
  }
}

export function json(data: unknown, status = 200) {
  return NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export function sessionResponse(data: unknown, token = "", maxAge = 0) {
  const response = json(data);
  response.cookies.set(sessionCookie, token, {
    httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge,
  });
  return response;
}

export async function authRoute(request: NextRequest, work: () => Promise<NextResponse>, checkReads = false) {
  try {
    if ((request.method !== "GET" || checkReads) && !sameOrigin(request)) throw new AuthError(403, "INVALID_ORIGIN");
    return await work();
  } catch (error) {
    if (error instanceof SafetyBlockedError) return json({
      ok: false, error: error.code, categories: error.categories, escalated: error.escalated,
    }, error.status);
    if (error instanceof AuthError) return json({ error: error.code }, error.status);
    const code = error instanceof Error && "code" in error && /^P[0-9]{4}$/.test(String(error.code))
      ? String(error.code) : undefined;
    console.error("Authentication request failed; details suppressed.", code ?? "");
    return json({ error: "INTERNAL_ERROR" }, 500);
  }
}

export function adminRoute(request: NextRequest, work: () => Promise<NextResponse>) {
  return authRoute(request, work, true);
}
