import { redirect } from "next/navigation";
import { AuthForm } from "../../components/AuthForm";
import { demoInvite, demoPassword, demoTotpBase32 } from "../../lib/auth/demo";
import { currentUser } from "../../lib/auth/server";
import { getMode } from "../../lib/env";

export default async function LoginPage() {
  const user = await currentUser();
  if (user) redirect(user.mustChangePassword ? "/change-password" : user.role === "ADMIN" ? "/admin" : "/");
  const demo = process.env.NODE_ENV !== "production" && getMode() === "mock"
    ? { invite: demoInvite, password: demoPassword, authenticatorKey: demoTotpBase32 } : undefined;
  return <AuthForm mode="login" demo={demo} />;
}
