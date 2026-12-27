import { redirect } from "next/navigation";
import { ProfileForm } from "../../components/ProfileForm";
import { currentToken, currentUser } from "../../lib/auth/server";
import { authService } from "../../lib/auth/service";

export default async function ProfilePage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  return <ProfileForm initial={await authService().profile(await currentToken())} />;
}
