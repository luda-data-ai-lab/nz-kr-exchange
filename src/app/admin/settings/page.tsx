import { AdminSettingsForm } from "../../../components/AdminSettingsForm";
import { currentAdmin, currentToken } from "../../../lib/auth/server";
import { authService } from "../../../lib/auth/service";

export default async function SettingsPage() {
  await currentAdmin();
  const settings = await authService().settings(await currentToken());
  return <AdminSettingsForm initial={settings} />;
}
