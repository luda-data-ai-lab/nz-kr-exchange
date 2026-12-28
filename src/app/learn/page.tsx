import { redirect } from "next/navigation";
import { LearningHub } from "../../components/LearningHub";
import { currentUser } from "../../lib/auth/server";

export default async function LearnPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  return <LearningHub />;
}
