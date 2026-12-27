import en from "../../messages/en.json";
import ko from "../../messages/ko.json";

export type Locale = "ko" | "en";
export const LOCALE_COOKIE_NAME = "nzkr_locale";

const messages: Record<Locale, typeof ko> = { ko, en };

export function isLocale(value: unknown): value is Locale {
  return value === "ko" || value === "en";
}

export function normalizeLocale(value: unknown): Locale {
  return isLocale(value) ? value : "ko";
}

export function getMessages(locale: Locale) {
  return messages[locale];
}
