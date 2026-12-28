import { renderToString } from "react-dom/server";
import { expect, it } from "vitest";
import { AdminOverview } from "./AdminOverview";
import { LocaleProvider } from "./LocaleProvider";

it("renders audit times without locale data that can differ between server and browser", () => {
  const html = renderToString(<LocaleProvider initialLocale="ko"><AdminOverview
    admin={{ id: "admin", nickname: "admin_james" } as Parameters<typeof AdminOverview>[0]["admin"]}
    initial={{ members: [], safety: { openCount: 0, escalatedCount: 0 }, openReports: 0, audit: [{
      id: "record", actorId: "admin", targetUserId: "admin", action: "MFA_VERIFIED",
      createdAt: "2026-12-28T13:05:00.000Z",
    }] } as unknown as Parameters<typeof AdminOverview>[0]["initial"]} /></LocaleProvider>);
  expect(html).toContain('<time dateTime="2026-12-28T13:05:00.000Z">2026-12-28 13:05 UTC</time>');
});
