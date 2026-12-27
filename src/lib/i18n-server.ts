import { cookies } from "next/headers";
import { LOCALE_COOKIE_NAME, normalizeLocale } from "./i18n";

export async function getServerLocale() {
  return normalizeLocale((await cookies()).get(LOCALE_COOKIE_NAME)?.value);
}
