import { redirect } from "next/navigation";
import { AdminConsole } from "../../components/AdminConsole";
import { currentToken, currentUser } from "../../lib/auth/server";
import { authService, AuthError } from "../../lib/auth/service";

export default async function AdminPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  if (user.role !== "ADMIN") redirect("/");
  const initial = await authService().overview(await currentToken()).catch((error: unknown) => {
    if (error instanceof AuthError) redirect("/");
    throw error;
  });
  return <AdminConsole initial={initial} admin={user} />;
}
