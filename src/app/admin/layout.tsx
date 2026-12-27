import type { ReactNode } from "react";
import { AdminNav } from "../../components/AdminNav";
import { currentAdmin } from "../../lib/auth/server";

export default async function AdminLayout({ children }: { children: ReactNode }) {
  await currentAdmin();
  return (
    <main className="mx-auto w-full max-w-5xl flex-1 px-5 py-8 sm:px-8">
      <AdminNav />
      {children}
    </main>
  );
}
