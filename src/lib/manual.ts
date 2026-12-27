import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { isLocale } from "./i18n";

const manualFiles = { ko: "manual-ko.md", en: "manual-en.md" } as const;

export async function loadManual(locale: string) {
  if (!isLocale(locale)) throw new Error("Unsupported manual locale");
  return readFile(join(process.cwd(), "docs", manualFiles[locale]), "utf8");
}
