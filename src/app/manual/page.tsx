import { redirect } from "next/navigation";
import { getServerLocale } from "../../lib/i18n-server";

export default async function ManualIndex() {
  redirect(`/manual/${await getServerLocale()}`);
}
