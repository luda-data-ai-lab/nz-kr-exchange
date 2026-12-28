import { NextResponse, type NextRequest } from "next/server";
import { AuthError } from "./service";
import { voiceMaxBytes } from "../voice";

const maxMultipart = voiceMaxBytes + 16_384;

export async function readVoiceForm(request: NextRequest) {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.split(";")[0].trim().toLowerCase() !== "multipart/form-data") throw new AuthError(415, "INVALID_INPUT");
  const length = Number(request.headers.get("content-length"));
  const reader = request.body?.getReader();
  if (!reader) throw new AuthError(400, "INVALID_INPUT");
  try {
    if (length > maxMultipart) {
      await reader.cancel();
      throw new AuthError(413, "INVALID_INPUT");
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxMultipart) {
        await reader.cancel();
        throw new AuthError(413, "INVALID_INPUT");
      }
      chunks.push(value);
    }
    return await new Response(Buffer.concat(chunks, size), { headers: { "Content-Type": contentType } }).formData();
  } catch (error) {
    if (error instanceof AuthError) throw error;
    throw new AuthError(400, "INVALID_INPUT");
  }
}

export function voiceResponse({ audioData, mimeType }: { audioData: Uint8Array; mimeType: string }, range: string | null) {
  const total = audioData.byteLength;
  const headers = new Headers({
    "Content-Type": mimeType,
    "Content-Disposition": "inline",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (range === null) {
    headers.set("Content-Length", String(total));
    return new NextResponse(new Uint8Array(audioData), { headers });
  }

  const match = /^bytes=(\d*)-(\d*)$/i.exec(range);
  if (match && (match[1] || match[2])) {
    const start = match[1] ? Number(match[1]) : Math.max(0, total - Number(match[2]));
    const end = match[1] && match[2] ? Math.min(total - 1, Number(match[2])) : total - 1;
    if (start <= end) {
      headers.set("Content-Range", `bytes ${start}-${end}/${total}`);
      headers.set("Content-Length", String(end - start + 1));
      return new NextResponse(new Uint8Array(audioData.subarray(start, end + 1)), { status: 206, headers });
    }
  }
  headers.set("Content-Range", `bytes */${total}`);
  return new NextResponse(null, { status: 416, headers });
}
