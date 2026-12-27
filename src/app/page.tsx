import { redirect } from "next/navigation";
import { LandingContent } from "../components/LandingContent";
import { currentUser } from "../lib/auth/server";

export default async function Home() {
  if ((await currentUser())?.mustChangePassword) redirect("/change-password");
  return <LandingContent />;
}
