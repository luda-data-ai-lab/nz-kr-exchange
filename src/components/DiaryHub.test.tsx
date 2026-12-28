// @vitest-environment happy-dom

import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { DiaryView } from "../lib/exchange";
import { DiaryHub } from "./DiaryHub";
import { LocaleProvider } from "./LocaleProvider";

const author = { nickname: "seoul_jina", avatarPreset: "kiwi" };
const createdAt = "2026-12-28T09:00:00Z";
const page = <T,>(items: T[]) => ({ items, offset: 0, limit: 20, hasMore: false });
const entry = { id: "rainy", title: "A rainy day", body: "It rained.", language: "en" as const,
  createdAt, updatedAt: createdAt, author, notes: page([]) };
const initial: DiaryView = { groupId: "group", groups: page([{ id: "group", name: "Group" }]),
  entries: page([entry]), discussion: null };

it("does not request an open entry again after blocking its author", async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  const requests: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    requests.push(url);
    if (url === "/api/blocks") return Response.json({ ok: true }, { status: 201 });
    const open = new URL(url, "http://localhost").searchParams.has("entryId");
    return Response.json(open ? { ...initial, discussion: { entry, notes: page([]) } } : initial);
  }));
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  const click = (label: string) => act(() =>
    [...container.querySelectorAll("button")].find((item) => item.textContent === label)!.click());

  await act(() => root.render(<LocaleProvider initialLocale="en"><DiaryHub /></LocaleProvider>));
  await click("Open notes");
  expect(container.textContent).toContain("Close notes");
  await click("Block");
  requests.length = 0;
  await click("Block this member");

  expect(requests).toHaveLength(2);
  expect(requests.some((url) => url.includes("entryId"))).toBe(false);
  expect(container.textContent).not.toContain("Close notes");
  await act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});
