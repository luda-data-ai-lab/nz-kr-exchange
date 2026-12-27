import { AdminInvites } from "../../../components/AdminInvites";
import { currentAdmin, currentToken } from "../../../lib/auth/server";
import { authService } from "../../../lib/auth/service";

export default async function InvitesPage() {
  await currentAdmin();
  const token = await currentToken();
  const service = authService();
  const [invites, groups] = await Promise.all([service.invites(token), service.groups(token)]);
  return <AdminInvites invites={invites} groups={groups} />;
}
