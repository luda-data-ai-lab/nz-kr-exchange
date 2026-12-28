// @vitest-environment happy-dom

import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { MessagesView } from "../lib/exchange";
import { LocaleProvider } from "./LocaleProvider";
import { MessagesHub } from "./MessagesHub";

const group = { id: "first-group", name: "First group" };
const otherGroup = { id: "second-group", name: "Second group" };
const author = { nickname: "kiwi_mia", avatarPreset: "kiwi" };
const createdAt = "2026-12-28T09:00:00Z";
const first = { id: "reading", title: "Reading together", createdAt, updatedAt: createdAt, author };
const second = { ...first, id: "music", title: "Listening to music" };
const draft = { title: "My new topic", body: "This is not a reply." };
const page = <T,>(items: T[]) => ({ items, offset: 0, limit: 20, hasMore: false });
const initial: MessagesView = { enableVoiceClips: false, groupId: group.id, groups: page([group, otherGroup]),
  threads: page([first, second]), conversation: null };
const detail = (thread: typeof first) => ({
  ...initial, conversation: { thread, messages: page([{ id: "reply", body: `Reply to ${thread.title}`, createdAt, author }]) },
});

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function render() {
  await act(() => root.render(<LocaleProvider initialLocale="en"><MessagesHub /></LocaleProvider>));
}

function button(label: string) {
  const element = [...container.querySelectorAll("button")].find((item) => item.textContent === label);
  if (!element) throw new Error(`Missing button: ${label}`);
  return element;
}

function fields() {
  const form = button("Start thread").form!;
  return {
    title: form.querySelector<HTMLInputElement>('input[name="title"]')!,
    body: form.querySelector<HTMLTextAreaElement>('textarea[name="body"]')!,
  };
}

function type(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

async function writeDraft() {
  await act(() => {
    const composer = fields();
    type(composer.title, draft.title);
    type(composer.body, draft.body);
  });
}

function draftValues() {
  const { title, body } = fields();
  return { title: title.value, body: body.value };
}

it("keeps the new-thread title and body when opening and switching existing threads", async () => {
  const firstLoad = Promise.withResolvers<Response>();
  vi.stubGlobal("fetch", vi.fn((url: string) => {
    const id = new URL(url, "http://localhost").searchParams.get("threadId");
    if (id === first.id) return firstLoad.promise;
    return Promise.resolve(Response.json(id === second.id ? detail(second) : initial));
  }));
  await render();
  await writeDraft();
  await act(() => button(first.title).click());
  expect(container.textContent).toContain("Loading…");
  await act(() => firstLoad.resolve(Response.json(detail(first))));
  expect(container.textContent).toContain("Reply to Reading together");
  expect(draftValues()).toEqual(draft);
  await act(() => button(second.title).click());
  expect(container.textContent).toContain("Reply to Listening to music");
  expect(draftValues()).toEqual(draft);
  expect(button("Post reply").form?.querySelector("textarea")?.value).toBe("");
});

it("keeps the draft after a failed detail load and does not show it in another group", async () => {
  let failFirstLoad = true;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const params = new URL(url, "http://localhost").searchParams;
    if (params.get("groupId") === otherGroup.id) {
      return Response.json({ ...initial, groupId: otherGroup.id, threads: page([]) });
    }
    if (params.get("threadId") === first.id) {
      if (failFirstLoad) {
        failFirstLoad = false;
        return Response.json({ error: "FORBIDDEN" }, { status: 403 });
      }
      return Response.json(detail(first));
    }
    return Response.json(initial);
  }));
  await render();
  await writeDraft();
  await act(() => button(first.title).click());
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("permission");
  expect(container.textContent).not.toContain("Reply to Reading together");
  await act(() => button("Try again").click());
  expect(draftValues()).toEqual(draft);
  await act(() => {
    const select = container.querySelector("select")!;
    select.value = otherGroup.id;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(container.textContent).toContain("No threads on this page.");
  expect(draftValues()).toEqual({ title: "", body: "" });
});

it("clears a draft only after successfully starting the new thread", async () => {
  const created = { ...first, id: "created", title: draft.title };
  let failWrite = true;
  const fetch = vi.fn(async (url: string, options?: RequestInit) => {
    if (options?.method === "POST") {
      expect(JSON.parse(String(options.body))).toEqual({ groupId: group.id, ...draft });
      if (failWrite) {
        failWrite = false;
        return Response.json({ error: "SAFETY_BLOCKED" }, { status: 422 });
      }
      return Response.json({ thread: created }, { status: 201 });
    }
    return Response.json(new URL(url, "http://localhost").searchParams.has("threadId") ? detail(created) : initial);
  });
  vi.stubGlobal("fetch", fetch);
  await render();
  await writeDraft();
  const submit = () => button("Start thread").form!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await act(() => { submit(); });
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("Remove links");
  expect(draftValues()).toEqual(draft);
  await act(() => { submit(); });
  expect(container.textContent).toContain("Reply to My new topic");
  expect(draftValues()).toEqual({ title: "", body: "" });
});

it("never requests a hidden conversation again after blocking its author", async () => {
  const replier = { nickname: "seoul_jina", avatarPreset: "kiwi" };
  const open = { ...detail(first), conversation: { thread: first,
    messages: page([{ id: "other-reply", body: "Another reply", createdAt, author: replier }]) } };
  let hidden = false;
  const requests: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    requests.push(url);
    if (url === "/api/blocks") return Response.json({ ok: true }, { status: 201 });
    const id = new URL(url, "http://localhost").searchParams.get("threadId");
    if (hidden && id) return Response.json({ error: "FORBIDDEN" }, { status: 403 });
    return Response.json(id ? open : initial);
  }));

  async function block(nickname: string) {
    await act(() => container.querySelector<HTMLButtonElement>(`button[aria-label="Block: ${nickname}"]`)!.click());
    requests.length = 0;
    await act(() => button("Block this member").click());
  }

  await render();
  await act(() => button(first.title).click());
  const { title } = fields();
  await act(() => type(title, draft.title));
  const reply = container.querySelectorAll("textarea")[1];
  await act(() => type(reply, "Unsent reply"));
  await block(replier.nickname);
  expect(requests.some((url) => url.includes("threadId=reading"))).toBe(true);
  expect(reply.isConnected).toBe(true);
  expect(reply.value).toBe("Unsent reply");

  await block(author.nickname);
  expect(requests).toHaveLength(2);
  expect(requests.some((url) => url.includes("threadId"))).toBe(false);
  expect(title.isConnected).toBe(true);
  expect(title.value).toBe(draft.title);
  expect(container.textContent).not.toContain("Another reply");
  expect(container.querySelector('[role="alert"]')).toBeNull();

  await act(() => button(first.title).click());
  hidden = true;
  await block(replier.nickname);
  expect(container.textContent).not.toContain("Another reply");
  expect(container.querySelector('[role="alert"]')).toBeNull();
});

it("keeps blocked members reachable after the last group is removed", async () => {
  vi.stubGlobal("fetch", vi.fn(async () =>
    Response.json({ ...initial, groupId: null, groups: page([]), threads: page([]) })));
  await render();
  expect(container.querySelector("summary")?.textContent).toBe("Members you blocked");
});
