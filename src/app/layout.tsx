import type { Metadata } from "next";
import type { ReactNode } from "react";
import { AppFooter } from "../components/AppFooter";
import { AppHeader } from "../components/AppHeader";
import { LocaleProvider } from "../components/LocaleProvider";
import { currentUser } from "../lib/auth/server";
import { authService } from "../lib/auth/service";
import { getServerLocale } from "../lib/i18n-server";
import "./globals.css";

export const metadata: Metadata = {
  title: "NZ-KR Exchange",
  description: "Private student language exchange between New Zealand and Korea.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [locale, user] = await Promise.all([getServerLocale(), currentUser()]);
  const settings = await authService().publicSettings();

  return (
    <html lang={locale}>
      <body className="flex min-h-screen flex-col">
        <LocaleProvider initialLocale={locale}>
          <AppHeader user={user} settings={settings} />
          {children}
          <AppFooter />
        </LocaleProvider>
      </body>
    </html>
  );
}
