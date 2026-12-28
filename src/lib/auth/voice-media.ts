import { execFile } from "node:child_process";
import { voiceMaxSeconds, type VoiceMime } from "../voice";

const demuxers: Record<VoiceMime, string> = {
  "audio/webm": "matroska", "audio/ogg": "ogg", "audio/wav": "wav", "audio/mp4": "mov",
};
const sampleRate = 16_000;
const sampleBytes = 2;
const bytesPerSecond = sampleRate * sampleBytes;

export class VoiceDecoderUnavailable extends Error {}

function probeVoiceAudio(bytes: Uint8Array, input: string[]) {
  return new Promise<boolean>((resolve, reject) => {
    const probe = execFile("ffprobe", [
      "-v", "error", ...input, "-show_entries", "stream=codec_type", "-of", "json",
    ], { timeout: 5_000, killSignal: "SIGKILL", maxBuffer: 16_384 }, (error, output) => {
      if (error && (error.code === "ENOENT" || error.code === "EACCES")) return reject(new VoiceDecoderUnavailable());
      if (error) return resolve(false);
      try {
        const { streams } = JSON.parse(output) as { streams: { codec_type?: string }[] };
        resolve(streams.some((stream) => stream.codec_type === "audio") &&
          !streams.some((stream) => stream.codec_type === "video"));
      } catch {
        resolve(false);
      }
    });
    probe.stdin?.on("error", () => {});
    probe.stdin?.end(bytes);
  });
}

export async function normalizeVoiceAudio(bytes: Uint8Array, mime: VoiceMime) {
  const seekable = mime === "audio/mp4";
  const input = [
    "-max_alloc", "16777216", "-protocol_whitelist", seekable ? "cache,pipe" : "pipe",
    "-threads", "1", "-f", demuxers[mime], "-i", seekable ? "cache:pipe:0" : "pipe:0",
  ];
  if (!await probeVoiceAudio(bytes, input)) return null;
  return new Promise<{ audioData: Uint8Array<ArrayBuffer>; durationSec: number } | null>((resolve, reject) => {
    const decoder = execFile("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-nostdin", "-xerror", ...input,
      "-map", "0:a:0", "-map_metadata", "-1", "-filter_threads", "1", "-vn", "-sn", "-dn",
      "-ac", "1", "-ar", String(sampleRate), "-t", String(voiceMaxSeconds + 1), "-f", "s16le", "pipe:1",
    ], { encoding: "buffer", timeout: 5_000, killSignal: "SIGKILL", maxBuffer: (voiceMaxSeconds + 1) * bytesPerSecond },
    (error, pcm) => {
      if (error && (error.code === "ENOENT" || error.code === "EACCES")) return reject(new VoiceDecoderUnavailable());
      if (error || !pcm.length || pcm.length > voiceMaxSeconds * bytesPerSecond || pcm.length % sampleBytes) return resolve(null);
      const audioData = Buffer.alloc(44 + pcm.length);
      audioData.write("RIFF", 0);
      audioData.writeUInt32LE(pcm.length + 36, 4);
      audioData.write("WAVEfmt ", 8);
      audioData.writeUInt32LE(16, 16);
      audioData.writeUInt16LE(1, 20);
      audioData.writeUInt16LE(1, 22);
      audioData.writeUInt32LE(sampleRate, 24);
      audioData.writeUInt32LE(bytesPerSecond, 28);
      audioData.writeUInt16LE(sampleBytes, 32);
      audioData.writeUInt16LE(sampleBytes * 8, 34);
      audioData.write("data", 36);
      audioData.writeUInt32LE(pcm.length, 40);
      pcm.copy(audioData, 44);
      resolve({ audioData, durationSec: Math.ceil(pcm.length / bytesPerSecond) });
    });
    decoder.stdin?.on("error", () => {});
    decoder.stdin?.end(bytes);
  });
}
