import { cookies } from "next/headers";
import { expect, it, vi } from "vitest";
import { LOCALE_COOKIE_NAME } from "./i18n";
import { getServerLocale } from "./i18n-server";

vi.mock("next/headers", () => ({ cookies: vi.fn() }));

it.each([["en", "en"], ["ko", "ko"], ["invalid", "ko"], [undefined, "ko"]])(
  "uses the locale cookie %s to resolve %s",
  async (value, locale) => {
    const get = vi.fn(() => value === undefined ? undefined : { value });
    vi.mocked(cookies).mockResolvedValue({ get } as unknown as Awaited<ReturnType<typeof cookies>>);

    await expect(getServerLocale()).resolves.toBe(locale);
    expect(get).toHaveBeenCalledWith(LOCALE_COOKIE_NAME);
  },
);
