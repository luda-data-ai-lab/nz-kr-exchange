import { redirect } from "next/navigation";
import { AuthForm } from "../../components/AuthForm";
import { currentUser } from "../../lib/auth/server";

export default async function ChangePasswordPage() {
  if (!(await currentUser())) redirect("/login");
  return <AuthForm mode="change-password" />;
}
