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

export function voiceResponse({ audioData, mimeType }: { audioData: Uint8Array; mimeType: string }) {
  return new NextResponse(new Uint8Array(audioData), { headers: {
    "Content-Type": mimeType,
    "Content-Disposition": "inline",
    "Content-Length": String(audioData.byteLength),
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
