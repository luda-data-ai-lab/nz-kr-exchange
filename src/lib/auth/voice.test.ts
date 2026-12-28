import { NextRequest } from "next/server";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { GET as evidence } from "../../app/api/admin/safety/reports/[id]/voice/route";
import { POST as block } from "../../app/api/blocks/route";
import { POST as report } from "../../app/api/reports/route";
import { GET as play } from "../../app/api/voice/[id]/route";
import { POST as upload } from "../../app/api/voice/route";
import { voiceMaxBytes } from "../voice";
import { digest, randomCredential } from "./credentials";
import { demoData } from "./demo";
import { MockAuthRepository } from "./repository";
import { AuthService } from "./service";
import { normalizeVoiceAudio, VoiceDecoderUnavailable } from "./voice-media";

vi.mock("./service", async (original) => ({
  ...await original<typeof import("./service")>(), authService: () => service,
}));
vi.mock("./voice-media", async (original) => ({
  ...await original<typeof import("./voice-media")>(), normalizeVoiceAudio: vi.fn(),
}));

const origin = "http://localhost:3000";
const accounts = { admin: "demo-0", owner: "demo-1", sender: "demo-2", reader: "demo-3", outside: "demo-4", pending: "demo-5" };
type Account = keyof typeof accounts | "challenge";
const tokens = Object.fromEntries([...Object.keys(accounts), "challenge"].map((name) => [name, randomCredential()]));
const wav = Uint8Array.from(Buffer.from("524946460000000057415645", "hex"));
let seed: Awaited<ReturnType<typeof demoData>>;
let repository: MockAuthRepository;
let service: AuthService;
let now: Date;

beforeAll(async () => { seed = await demoData(); });
beforeEach(async () => {
  vi.mocked(normalizeVoiceAudio).mockReset().mockResolvedValue({ audioData: wav, durationSec: 2 });
  now = new Date(seed.group.createdAt.getTime() + 60_000);
  repository = new MockAuthRepository(Promise.resolve(structuredClone(seed)));
  service = new AuthService(repository, () => now);
  await repository.transaction(async (tx) => {
    await tx.removeMembership("demo-group", accounts.outside);
    for (const [account, id] of [...Object.entries(accounts), ["challenge", accounts.admin]]) {
      await tx.addSession({ userId: id, tokenHash: digest(tokens[account]), tokenVersion: 0,
        mfaVerified: account === "admin", expiresAt: new Date(now.getTime() + 3_600_000), lastActiveAt: now, createdAt: now });
    }
  });
});

function setVoice(active: boolean) {
  return repository.transaction((tx) => tx.saveSettings({ ...seed.settings, enableVoiceClips: active }, accounts.admin, now));
}

function clip(body?: string, bytes = wav, mime = "audio/wav") {
  const data = new FormData();
  data.set("threadId", "demo-thread");
  data.set("durationSec", "30");
  data.set("audio", new Blob([bytes], { type: mime }), "private-filename.wav");
  if (body !== undefined) data.set("body", body);
  return data;
}

function request(path: string, account?: Account, body?: FormData | object, source = origin, range?: string) {
  const headers = new Headers({ origin: source, "x-real-ip": "192.0.2.10" });
  if (range !== undefined) headers.set("range", range);
  if (account) headers.set("cookie", `nzkr_session=${tokens[account]}`);
  if (body && !(body instanceof FormData)) headers.set("content-type", "application/json");
  return new NextRequest(origin + path, { headers, method: body ? "POST" : "GET",
    body: body instanceof FormData ? body : body && JSON.stringify(body) });
}

const params = (id: string) => ({ params: Promise.resolve({ id }) });
const publish = (account?: Account, form = clip(), source = origin) => upload(request("/api/voice", account, form, source));
const listen = (id: string, account?: Account, source = origin, range?: string) =>
  play(request(`/api/voice/${id}`, account, undefined, source, range), params(id));
const proof = (id: string, account?: Account, source = origin, range?: string) =>
  evidence(request(`/api/admin/safety/reports/${id}/voice`, account, undefined, source, range), params(id));

it("serves single ranges only after authorizing clip playback", async () => {
  await setVoice(true);
  const { message } = await (await publish("sender")).json();
  const id = message.voiceClip.id;
  expect((await listen(id, "outside", origin, "bytes=0-1")).status).toBe(403);
  for (const [range, start, end] of [
    ["bytes=0-1", 0, 1], ["bytes=0-", 0, wav.length - 1], ["bytes=-2", wav.length - 2, wav.length - 1],
  ] as const) {
    const response = await listen(id, "reader", origin, range);
    expect(response.status).toBe(206);
    expect(response.headers.get("accept-ranges")).toBe("bytes");
    expect(response.headers.get("content-range")).toBe(`bytes ${start}-${end}/${wav.length}`);
    expect(response.headers.get("content-length")).toBe(String(end - start + 1));
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(wav.subarray(start, end + 1));
  }
  for (const range of ["bytes=garbage", "bytes=2-1", `bytes=${wav.length}-`]) {
    const response = await listen(id, "reader", origin, range);
    expect(response.status).toBe(416);
    expect(response.headers.get("content-range")).toBe(`bytes */${wav.length}`);
    expect(await response.text()).toBe("");
  }
});

it("requires enabled uploads, same origin, approved membership and administrator MFA", async () => {
  expect((await publish("sender")).status).toBe(403);
  await setVoice(true);
  expect((await publish()).status).toBe(401);
  for (const user of ["admin", "challenge", "pending", "outside"] as const) expect((await publish(user)).status).toBe(403);
  expect((await publish("sender", clip(), "https://elsewhere.invalid")).status).toBe(403);
  await repository.transaction((tx) => tx.updateUser(accounts.sender, { mustChangePassword: true }));
  expect(await (await publish("sender")).json()).toEqual({ error: "PASSWORD_CHANGE_REQUIRED" });
  expect(normalizeVoiceAudio).not.toHaveBeenCalled();
});

it("rejects malformed, empty and oversized requests and rate-limits attempts before decoding", async () => {
  await setVoice(true);
  const malformed = clip(); malformed.append("durationSec", "1");
  const tooLong = clip(); tooLong.set("durationSec", "31");
  for (const form of [malformed, tooLong, clip(undefined, new Uint8Array()), clip(undefined, wav, "video/mp4"),
    clip(undefined, new Uint8Array(12))]) expect((await publish("sender", form)).status).toBe(400);
  expect((await publish("sender", clip(undefined, new Uint8Array(voiceMaxBytes + 1)))).status).toBe(413);
  expect((await publish("sender", clip(undefined, new Uint8Array(voiceMaxBytes + 32_768)))).status).toBe(413);
  expect(normalizeVoiceAudio).not.toHaveBeenCalled();
  vi.mocked(normalizeVoiceAudio).mockRejectedValueOnce(new VoiceDecoderUnavailable());
  expect((await publish("sender")).status).toBe(503);
  vi.mocked(normalizeVoiceAudio).mockResolvedValueOnce(null);
  expect((await publish("sender")).status).toBe(400);
  expect((await publish("sender")).status).toBe(201);
  expect((await publish("sender")).status).toBe(429);
});

it("filters captions in the server-owned message context and exposes only paginated metadata", async () => {
  await setVoice(true);
  const forbidden = "example@example.invalid";
  expect((await publish("sender", clip(forbidden))).status).toBe(422);
  const flagged = await repository.transaction((tx) => tx.listSafetyFlags("all", 0, 10));
  expect(flagged[0]).toMatchObject({ context: "message", contentLength: forbidden.length, categories: ["email"] });
  expect(JSON.stringify(flagged)).not.toContain(forbidden);
  const response = await publish("sender");
  expect(response.status).toBe(201);
  const { message } = await response.json();
  expect(message).toMatchObject({ body: "", voiceClip: { mimeType: "audio/wav", durationSec: 2, byteSize: wav.length } });
  const page = await service.messages(tokens.reader, "192.0.2.10", new URLSearchParams("threadId=demo-thread&detailLimit=1"));
  expect(page).toMatchObject({ enableVoiceClips: true, conversation: { messages: { items: [message], hasMore: true } } });
  expect(JSON.stringify(page)).not.toMatch(/audioData|private-filename/);
  const audit = await repository.transaction((tx) => tx.recentAudit());
  expect(audit).toHaveLength(1);
  expect(audit[0]).toMatchObject({ action: "VOICE_CLIP_POSTED", metadata: {
    groupId: "demo-group", messageId: message.id, threadId: "demo-thread", clipId: message.voiceClip.id,
  } });
  expect(JSON.stringify(audit)).not.toMatch(/audioData|private-filename|example@example/);
});

it("enforces clip and thread blocks both ways, and isolates immutable report audio from group access", async () => {
  await setVoice(true);
  const { message } = await (await publish("sender", clip("Practising hello"))).json();
  const id = message.voiceClip.id;
  expect((await listen(id)).status).toBe(401);
  expect((await listen(id, "reader", "https://elsewhere.invalid")).status).toBe(403);
  for (const user of ["admin", "challenge", "pending", "outside"] as const) expect((await listen(id, user)).status).toBe(403);
  expect((await listen("missing", "reader")).status).toBe(404);
  const audio = await listen(id, "reader");
  expect(audio.status).toBe(200);
  expect(audio.headers.get("accept-ranges")).toBe("bytes");
  expect(audio.headers.get("content-type")).toBe("audio/wav");
  expect(audio.headers.get("content-disposition")).toBe("inline");
  expect(audio.headers.get("cache-control")).toBe("private, no-store");
  expect(audio.headers.get("x-content-type-options")).toBe("nosniff");
  expect(new Uint8Array(await audio.arrayBuffer())).toEqual(wav);
  const target = { targetId: message.id, targetType: "MESSAGE" };
  expect((await report(request("/api/reports", "reader", { ...target, scope: "CONTENT", reason: "OTHER" }))).status).toBe(201);
  expect((await block(request("/api/blocks", "reader", target))).status).toBe(201);
  expect((await listen(id, "reader")).status).toBe(403);
  await repository.transaction(async (tx) => {
    await tx.reports.addBlock({ blockerId: accounts.owner, blockedId: accounts.reader, createdAt: now });
  });
  const { message: other } = await (await publish("sender")).json();
  expect((await listen(other.voiceClip.id, "reader")).status).toBe(403);
  expect((await publish("reader")).status).toBe(403);
  await setVoice(false);
  expect((await listen(id, "sender")).status).toBe(200);
  const saved = await service.safetyReports(tokens.admin);
  expect(saved.reports.map(({ kind }) => kind).sort()).toEqual(["BLOCK", "REPORT"]);
  expect(JSON.stringify(saved)).not.toContain("evidenceAudio");
  for (const item of saved.reports) {
    expect(item.evidence.content.voiceClip).toEqual(message.voiceClip);
    expect((await proof(item.id, "reader")).status).toBe(403);
    expect((await proof(item.id, "challenge")).status).toBe(403);
    expect((await proof(item.id, "admin", "https://elsewhere.invalid")).status).toBe(403);
    const response = await proof(item.id, "admin");
    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(wav);
    expect((await proof(item.id, "reader", origin, "bytes=0-1")).status).toBe(403);
    const partial = await proof(item.id, "admin", origin, "bytes=0-1");
    expect(partial.status).toBe(206);
    expect(partial.headers.get("content-range")).toBe(`bytes 0-1/${wav.length}`);
    expect(new Uint8Array(await partial.arrayBuffer())).toEqual(wav.subarray(0, 2));
  }
  expect((await proof("missing", "admin")).status).toBe(404);
  const audit = await repository.transaction((tx) => tx.recentAudit());
  expect(audit.filter(({ action }) => action === "SAFETY_REPORT_VOICE_VIEWED")).toHaveLength(4);
});
