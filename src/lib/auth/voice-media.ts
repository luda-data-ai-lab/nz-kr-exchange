import { execFile } from "node:child_process";
import { voiceMaxSeconds, type VoiceMime } from "../voice";

const demuxers: Record<VoiceMime, string> = {
  "audio/webm": "matroska", "audio/ogg": "ogg", "audio/wav": "wav", "audio/mp4": "mov",
};
const sampleRate = 16_000;
const sampleBytes = 2;
const bytesPerSecond = sampleRate * sampleBytes;
const maxPcmBytes = voiceMaxSeconds * bytesPerSecond;
const aacFrameSamples = 1024;

type VoiceStream = {
  codec_type?: string;
  codec_name?: string;
  duration_ts?: number;
  time_base?: string;
  sample_rate?: string;
  disposition?: { attached_pic?: number };
};

export class VoiceDecoderUnavailable extends Error {}

function probeVoiceAudio(bytes: Uint8Array, input: string[]) {
  return new Promise<VoiceStream | null>((resolve, reject) => {
    const probe = execFile("ffprobe", [
      "-v", "error", ...input, "-show_entries",
      "stream=codec_type,codec_name,duration_ts,time_base,sample_rate:stream_disposition=attached_pic", "-of", "json",
    ], { timeout: 5_000, killSignal: "SIGKILL", maxBuffer: 16_384 }, (error, output) => {
      if (error && (error.code === "ENOENT" || error.code === "EACCES")) return reject(new VoiceDecoderUnavailable());
      if (error) return resolve(null);
      try {
        const { streams } = JSON.parse(output) as { streams: VoiceStream[] };
        resolve(streams.some((stream) => stream.codec_type === "video" && stream.disposition?.attached_pic !== 1) ? null :
          streams.find((stream) => stream.codec_type === "audio") ?? null);
      } catch {
        resolve(null);
      }
    });
    probe.stdin?.on("error", () => {});
    probe.stdin?.end(bytes);
  });
}

function aacDuration(stream: VoiceStream) {
  const { duration_ts: ticks, time_base: timeBase } = stream;
  const [numerator, denominator] = (timeBase ?? "").split("/").map(Number);
  return ticks !== undefined && Number.isSafeInteger(ticks) && ticks > 0 && numerator > 0 && denominator > 0 ?
    ticks * numerator / denominator : null;
}

export async function normalizeVoiceAudio(bytes: Uint8Array, mime: VoiceMime) {
  const seekable = mime === "audio/mp4";
  const input = [
    "-max_alloc", "16777216", "-protocol_whitelist", seekable ? "cache,pipe" : "pipe",
    "-threads", "1", "-f", demuxers[mime], "-i", seekable ? "cache:pipe:0" : "pipe:0",
  ];
  const stream = await probeVoiceAudio(bytes, input);
  if (!stream) return null;
  const duration = seekable && stream.codec_name === "aac" ? aacDuration(stream) : null;
  if (duration !== null && duration > voiceMaxSeconds) return null;
  const sourceRate = Number(stream.sample_rate);
  const paddingBytes = duration !== null && sourceRate >= 7_350 ?
    (Math.ceil(aacFrameSamples * sampleRate / sourceRate) + 1) * sampleBytes : 0;
  return new Promise<{ audioData: Uint8Array<ArrayBuffer>; durationSec: number } | null>((resolve, reject) => {
    const decoder = execFile("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-nostdin", "-xerror", ...input,
      "-map", "0:a:0", "-map_metadata", "-1", "-filter_threads", "1", "-vn", "-sn", "-dn",
      "-ac", "1", "-ar", String(sampleRate), "-t", String(voiceMaxSeconds + 1), "-f", "s16le", "pipe:1",
    ], { encoding: "buffer", timeout: 5_000, killSignal: "SIGKILL", maxBuffer: (voiceMaxSeconds + 1) * bytesPerSecond },
    (error, pcm) => {
      if (error && (error.code === "ENOENT" || error.code === "EACCES")) return reject(new VoiceDecoderUnavailable());
      if (error || !pcm.length || pcm.length > maxPcmBytes + paddingBytes || pcm.length % sampleBytes) return resolve(null);
      if (pcm.length > maxPcmBytes) pcm = pcm.subarray(0, maxPcmBytes);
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
