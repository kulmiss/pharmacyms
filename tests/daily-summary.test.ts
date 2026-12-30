import { describe, expect, it } from "vitest";
import { summaryDay } from "../src/modules/outside-alerts/daily-summary";

describe("the day of the daily summary", () => {
  const tz = "Africa/Nairobi"; // 3 hours before UTC
  it("in the evening it is today", () => {
    expect(summaryDay(new Date("2027-03-01T17:00:00Z"), tz, 20)).toBe("2027-03-01");
    expect(summaryDay(new Date("2027-03-01T20:59:00Z"), tz, 20)).toBe("2027-03-01");
  });
  it("for a pharmacy that closes at midnight it is the day that just ended, not the new empty one", () => {
    expect(summaryDay(new Date("2027-02-28T21:05:00Z"), tz, 0)).toBe("2027-02-28"); // 00:05 on 1 March
    expect(summaryDay(new Date("2027-03-01T00:10:00Z"), tz, 3)).toBe("2027-02-28"); // 03:10 on 1 March
    // The server was off at night: the message comes later on the same day, still about the day before.
    expect(summaryDay(new Date("2027-03-01T09:00:00Z"), tz, 0)).toBe("2027-02-28");
  });
});
