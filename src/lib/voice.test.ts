import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { silentWave } from "./auth/voice-fixtures";
import { normalizeVoiceAudio } from "./auth/voice-media";
import { matchesVoiceContainer, voiceCaps, voiceMaxBytes, voiceMime, type VoiceMime } from "./voice";

it.each<[VoiceMime, string]>([
  ["audio/webm", "1a45dfa3"], ["audio/ogg", "4f676753"], ["audio/wav", "524946460000000057415645"],
  ["audio/mp4", "0000001866747970"],
])("verifies %s matches its own signature only", (mime, hex) => {
  const bytes = Buffer.from(hex, "hex");
  expect(matchesVoiceContainer(mime, bytes)).toBe(true);
  expect(matchesVoiceContainer(mime, bytes.subarray(0, -1))).toBe(false);
  expect(matchesVoiceContainer(mime, Buffer.from("text/html"))).toBe(false);
});

it("normalizes supported browser MIME aliases and rejects unsupported MIME", () => {
  expect(voiceMime("audio/WebM;codecs=opus")).toBe("audio/webm");
  expect(voiceMime("audio/x-m4a")).toBe("audio/mp4");
  expect(voiceMime("audio/m4a")).toBe("audio/mp4");
  expect(voiceMime("audio/x-wav")).toBe("audio/wav");
  expect(voiceMime("audio/wave")).toBe("audio/wav");
  expect(voiceMime("audio/vnd.wave")).toBe("audio/wav");
  expect(voiceMime("video/webm")).toBe("audio/webm");
  expect(voiceMime("video/mp4")).toBe("audio/mp4");
  expect(voiceMime("video/quicktime")).toBeNull();
  expect(voiceMime("application/octet-stream")).toBeNull();
});

it("enforces integer duration and byte limits, including empty input", () => {
  expect(voiceCaps("1", 1)).toBe(true);
  expect(voiceCaps("30", voiceMaxBytes)).toBe(true);
  for (const value of ["", "0", "31", "1.5", "01", "1e1", " 1", "1000000000000000000"]) {
    expect(voiceCaps(value, 1)).toBe(false);
  }
  for (const bytes of [0, 1.1, voiceMaxBytes + 1]) expect(voiceCaps("1", bytes)).toBe(false);
});

let ffmpeg = true;
try {
  for (const command of ["ffmpeg", "ffprobe"]) execFileSync(command, ["-version"], { stdio: "ignore" });
} catch { ffmpeg = false; }

it.skipIf(!ffmpeg)("rejects files containing video even when they also contain audio", async () => {
  const video = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=s=16x16:d=1",
    "-i", "pipe:0", "-t", "1", "-c:v", "mpeg4", "-c:a", "aac", "-movflags", "frag_keyframe+empty_moov",
    "-f", "mp4", "pipe:1"], { input: silentWave(1) });
  expect(matchesVoiceContainer("audio/mp4", video)).toBe(true);
  expect(await normalizeVoiceAudio(video, "audio/mp4")).toBeNull();
});

it.skipIf(!ffmpeg)("accepts M4A with attached cover art and normalizes it to WAV without the art", async () => {
  const directory = mkdtempSync(join(tmpdir(), "voice-cover-"));
  try {
    const path = join(directory, "voice.m4a");
    const args = ["-v", "error", "-y", "-i", "pipe:0", "-f", "lavfi", "-i", "color=s=32x32",
      "-t", "1", "-map", "0:a", "-map", "1:v", "-c:a", "aac", "-c:v", "mjpeg", "-frames:v", "1"];
    execFileSync("ffmpeg", [...args, "-disposition:v", "attached_pic", path], { input: silentWave(1), timeout: 5_000 });
    const covered = readFileSync(path);
    const streams = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v",
      "-show_entries", "stream_disposition=attached_pic", "-of", "csv=p=0", path], { encoding: "utf8" });
    expect(streams.trim()).toBe("1");
    const untaggedPath = join(directory, "untagged.m4a");
    execFileSync("ffmpeg", ["-v", "error", "-i", path, "-map", "0:a", "-c", "copy", untaggedPath]);
    const audio = await normalizeVoiceAudio(covered, "audio/mp4");
    expect(audio?.audioData).toBeDefined();
    expect(audio?.audioData).toEqual((await normalizeVoiceAudio(readFileSync(untaggedPath), "audio/mp4"))?.audioData);
    expect(matchesVoiceContainer("audio/wav", audio!.audioData)).toBe(true);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

it.skipIf(!ffmpeg)("decodes real audio, rejects malformed media, and enforces actual length", async () => {
  const audio = await normalizeVoiceAudio(silentWave(30), "audio/wav");
  expect(audio?.durationSec).toBe(30);
  expect(matchesVoiceContainer("audio/wav", audio!.audioData)).toBe(true);
  expect(audio!.audioData.byteLength).toBe(960_044);
  expect(await normalizeVoiceAudio(Buffer.from("524946460000000057415645", "hex"), "audio/wav")).toBeNull();
  expect(await normalizeVoiceAudio(silentWave(30.25), "audio/wav")).toBeNull();
});

it.skipIf(!ffmpeg)("trims AAC frame padding at 30 seconds and rejects longer M4A tracks", async () => {
  const directory = mkdtempSync(join(tmpdir(), "voice-aac-"));
  try {
    const path = join(directory, "voice.m4a");
    for (const seconds of [30, 30.01, 31]) {
      execFileSync("ffmpeg", ["-v", "error", "-y", "-i", "pipe:0", "-c:a", "aac", path], {
        input: silentWave(seconds),
      });
      const audio = await normalizeVoiceAudio(readFileSync(path), "audio/mp4");
      if (seconds === 30) {
        expect(audio?.durationSec).toBe(30);
        expect(audio?.audioData.byteLength).toBe(960_044);
      } else {
        expect(audio).toBeNull();
      }
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
