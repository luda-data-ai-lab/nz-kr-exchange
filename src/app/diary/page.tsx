import { redirect } from "next/navigation";
import { DiaryHub } from "../../components/DiaryHub";
import { currentUser } from "../../lib/auth/server";

export default async function DiaryPage() {
  const user = await currentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  return <DiaryHub />;
}
