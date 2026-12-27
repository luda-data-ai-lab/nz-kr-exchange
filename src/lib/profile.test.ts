import { describe, expect, it } from "vitest";
import { getMessages } from "./i18n";
import { formatZonedTime, interestPresets, utcOffsetHours } from "./profile";

describe("NZ/KR time zone conversion", () => {
  it.each([
    ["winter", "2026-09-26T13:59:00Z", 12], ["NZ daylight time starts", "2026-09-26T14:00:00Z", 13],
    ["summer", "2027-04-03T13:59:00Z", 13], ["NZ daylight time ends", "2027-04-03T14:00:00Z", 12],
  ])("handles %s", (_, iso, auckland) => {
    const date = new Date(iso);
    expect(utcOffsetHours(date, "Pacific/Auckland")).toBe(auckland);
    expect(utcOffsetHours(date, "Asia/Seoul")).toBe(9);
  });

  it("shows one instant on each local calendar day", () => {
    const date = new Date("2026-12-31T11:30:45Z");
    expect(formatZonedTime(date, "Pacific/Auckland", "en")).toMatch(/Fri.*1 January.*00:30/);
    expect(formatZonedTime(date, "Asia/Seoul", "en")).toMatch(/Thu.*31 December.*20:30/);
    expect(formatZonedTime(date, "Asia/Seoul", "ko")).toMatch(/12월 31일.*20:30/);
    expect(utcOffsetHours(date, "Pacific/Auckland")).toBe(13);
  });
});

it("has the same profile messages in both languages", () => {
  const shape = (value: object): unknown => Object.entries(value).map(([key, entry]) =>
    [key, typeof entry === "string" ? entry.trim() !== "" : shape(entry)]).sort();
  expect(shape(getMessages("ko").profile)).toEqual(shape(getMessages("en").profile));
  expect(Object.keys(getMessages("en").profile.interestNames)).toEqual([...interestPresets]);
});
