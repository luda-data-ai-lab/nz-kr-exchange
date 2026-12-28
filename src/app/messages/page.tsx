import { redirect } from "next/navigation";
import { MessagesHub } from "../../components/MessagesHub";
import { currentUser } from "../../lib/auth/server";

export default async function MessagesPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  return <MessagesHub />;
}
