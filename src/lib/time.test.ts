import { expect, test } from "vitest";
import { formatUtcMinute } from "./time";

test.each([
  ["2026-12-28T00:35:19.999Z", "2026-12-28 00:35 UTC"],
  ["2026-12-28T13:05:00.000Z", "2026-12-28 13:05 UTC"],
  ["2026-12-28T01:02:00+09:00", "2026-12-27 16:02 UTC"],
])("formats %s as a fixed UTC minute", (timestamp, expected) => {
  expect(formatUtcMinute(timestamp)).toBe(expected);
});
