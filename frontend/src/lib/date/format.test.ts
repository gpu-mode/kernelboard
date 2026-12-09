// Dates are built from local parts, so these hold in any time zone the tests run in.
import { describe, expect, it } from "vitest";
import { dayParts, formatDate, formatDateRange, formatList, formatMonthDay, formatMonthYear, formatTimeAgo, formatTimeRange, formatWeekday, parseDay } from "./format";

describe("parseDay", () => {
  it("reads YYYY-MM-DD as that local day's midnight", () => {
    const day = parseDay("2026-08-17")!;
    expect([day.getFullYear(), day.getMonth(), day.getDate(), day.getHours(), day.getMinutes()]).toEqual([2026, 7, 17, 0, 0]);
  });

  it("does not shift a day near midnight UTC (a bare Date.parse would read it as UTC)", () => {
    expect(formatDate(parseDay("2026-01-01")!)).toBe("Jan 1, 2026");
    expect(formatDate(parseDay("2025-12-31")!)).toBe("Dec 31, 2025");
  });

  it("rejects anything that isn't a real calendar day", () => {
    expect(parseDay("2026-02-30")).toBeNull();
    expect(parseDay("2026-13-01")).toBeNull();
    expect(parseDay("2026-8-17")).toBeNull();
    expect(parseDay("2026-08-17T10:00:00Z")).toBeNull();
    expect(parseDay("")).toBeNull();
    expect(parseDay("2024-02-29")).not.toBeNull(); // leap day
    expect(parseDay("2025-02-29")).toBeNull();
  });
});

describe("formatters", () => {
  it("writes a day as 'Mon D, YYYY'", () => {
    expect(formatDate(new Date(2026, 7, 17))).toBe("Aug 17, 2026");
    expect(formatDate(new Date(2026, 2, 6, 23, 59))).toBe("Mar 6, 2026");
  });

  it("collapses the shared month and year of a range", () => {
    // ICU separates the halves with thin spaces around the en dash.
    expect(formatDateRange(new Date(2026, 2, 6), new Date(2026, 2, 30))).toMatch(/^Mar 6\s–\s30, 2026$/u);
    expect(formatDateRange(new Date(2026, 6, 16), new Date(2026, 7, 30))).toMatch(/^Jul 16\s–\sAug 30, 2026$/u);
    expect(formatDateRange(new Date(2025, 10, 3), new Date(2026, 1, 20))).toMatch(/^Nov 3, 2025\s–\sFeb 20, 2026$/u);
    expect(formatDateRange(new Date(2026, 2, 6), new Date(2026, 2, 6, 18))).toBe("Mar 6, 2026");
  });

  it("writes month-year, date-block parts and weekdays", () => {
    expect(formatMonthYear(new Date(2026, 7, 17))).toBe("Aug 2026");
    expect(dayParts(new Date(2026, 4, 8))).toEqual({ month: "May", day: "8" });
    expect(formatWeekday(new Date(2026, 4, 8))).toBe("Fri");
  });

  it("writes a time with its zone, and a same-day range once", () => {
    expect(formatTimeRange(new Date(2026, 4, 8, 17), null)).toMatch(/^5:00\sPM \S+$/u);
    expect(formatTimeRange(new Date(2026, 4, 8, 17), new Date(2026, 4, 8, 18, 30))).toMatch(/^5:00\s–\s6:30\sPM \S+$/u);
  });
});

describe("formatTimeAgo", () => {
  const now = Date.UTC(2026, 11, 9, 12, 0, 0);
  const ago = (ms: number) => formatTimeAgo(now - ms, now);
  const MIN = 60 * 1000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  it("says the largest whole unit", () => {
    expect(ago(0)).toBe("just now");
    expect(ago(59 * 1000)).toBe("just now");
    expect(ago(MIN)).toBe("1 minute ago");
    expect(ago(59 * MIN)).toBe("59 minutes ago");
    expect(ago(HOUR)).toBe("1 hour ago");
    expect(ago(23 * HOUR + 59 * MIN)).toBe("23 hours ago");
    expect(ago(DAY)).toBe("1 day ago");
    expect(ago(6 * DAY)).toBe("6 days ago");
    expect(ago(7 * DAY)).toBe("1 week ago");
    expect(ago(29 * DAY)).toBe("4 weeks ago");
    expect(ago(30 * DAY)).toBe("1 month ago");
    expect(ago(92 * DAY)).toBe("3 months ago");
    expect(ago(364 * DAY)).toBe("11 months ago");
    expect(ago(365 * DAY)).toBe("1 year ago");
    expect(ago(800 * DAY)).toBe("2 years ago");
  });

  it("reads a time in the future (a skewed clock) as now", () => {
    expect(ago(-5 * MIN)).toBe("just now");
  });
});

describe("formatMonthDay and formatList", () => {
  it("writes 'Mon D' and an English list", () => {
    expect(formatMonthDay(new Date(2026, 11, 11))).toBe("Dec 11");
    expect(formatList(["B200"])).toBe("B200");
    expect(formatList(["B200", "H100"])).toBe("B200 and H100");
    expect(formatList(["B200", "H100", "MI300"])).toBe("B200, H100, and MI300");
  });
});
