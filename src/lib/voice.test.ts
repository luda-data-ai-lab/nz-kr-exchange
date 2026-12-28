import { execFileSync } from "node:child_process";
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

it("normalizes supported browser MIME aliases and rejects non-audio MIME", () => {
  expect(voiceMime("audio/WebM;codecs=opus")).toBe("audio/webm");
  expect(voiceMime("audio/x-m4a")).toBe("audio/mp4");
  expect(voiceMime("audio/m4a")).toBe("audio/mp4");
  expect(voiceMime("video/mp4")).toBeNull();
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
try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch { ffmpeg = false; }

it.skipIf(!ffmpeg)("decodes real audio, rejects malformed media, and enforces actual length", async () => {
  const audio = await normalizeVoiceAudio(silentWave(30), "audio/wav");
  expect(audio?.durationSec).toBe(30);
  expect(matchesVoiceContainer("audio/wav", audio!.audioData)).toBe(true);
  expect(audio!.audioData.byteLength).toBe(960_044);
  expect(await normalizeVoiceAudio(Buffer.from("524946460000000057415645", "hex"), "audio/wav")).toBeNull();
  expect(await normalizeVoiceAudio(silentWave(30.25), "audio/wav")).toBeNull();
});
