import { AdminOverview } from "../../components/AdminOverview";
import { currentAdmin, currentToken } from "../../lib/auth/server";
import { authService } from "../../lib/auth/service";

export default async function AdminPage() {
  const admin = await currentAdmin();
  const initial = await authService().overview(await currentToken());
  return <AdminOverview initial={initial} admin={admin} />;
}
