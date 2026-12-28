import type { VoiceClip } from "@prisma/client";

export const voiceMaxSeconds = 30;
export const voiceMaxBytes = 1_048_576;
export const voiceMetadataSelect = { id: true, mimeType: true, durationSec: true, byteSize: true } as const;
export type VoiceMetadata = Pick<VoiceClip, keyof typeof voiceMetadataSelect>;

export function voiceMetadata({ id, mimeType, durationSec, byteSize }: VoiceMetadata): VoiceMetadata {
  return { id, mimeType, durationSec, byteSize };
}

const containers = {
  "audio/webm": { offset: 0, signature: [0x1a, 0x45, 0xdf, 0xa3] },
  "audio/ogg": { offset: 0, signature: [0x4f, 0x67, 0x67, 0x53] },
  "audio/wav": { offset: 0, signature: [0x52, 0x49, 0x46, 0x46] },
  "audio/mp4": { offset: 4, signature: [0x66, 0x74, 0x79, 0x70] },
} as const;

export type VoiceMime = keyof typeof containers;
export const voiceMimes = Object.keys(containers) as VoiceMime[];

export function voiceMime(value: string): VoiceMime | null {
  const mime = value.trim().toLowerCase().split(";")[0].trim();
  if (mime === "audio/m4a" || mime === "audio/x-m4a" || mime === "video/mp4") return "audio/mp4";
  if (mime === "audio/x-wav" || mime === "audio/wave" || mime === "audio/vnd.wave") return "audio/wav";
  if (mime === "video/webm") return "audio/webm";
  return voiceMimes.find((kind) => mime === kind) ?? null;
}

export function voiceCaps(duration: string, byteSize: number) {
  return /^[1-9][0-9]?$/.test(duration) && Number(duration) <= voiceMaxSeconds &&
    Number.isInteger(byteSize) && byteSize >= 1 && byteSize <= voiceMaxBytes;
}

export function matchesVoiceContainer(mime: VoiceMime, bytes: Uint8Array) {
  const { offset, signature } = containers[mime];
  return signature.every((byte, i) => bytes[offset + i] === byte) &&
    (mime !== "audio/wav" || [0x57, 0x41, 0x56, 0x45].every((byte, i) => bytes[8 + i] === byte));
}
