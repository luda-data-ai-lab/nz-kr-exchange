import { AdminConsole } from "../../../components/AdminConsole";
import { currentAdmin, currentToken } from "../../../lib/auth/server";
import { authService } from "../../../lib/auth/service";

export default async function MembersPage() {
  const admin = await currentAdmin();
  const token = await currentToken();
  const service = authService();
  const [initial, groups] = await Promise.all([service.overview(token), service.groups(token)]);
  return <AdminConsole initial={initial} admin={admin} groups={groups} />;
}
