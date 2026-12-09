// Dates shown to people. Every page writes a day the same way ("Aug 17, 2026"), in en-US (the
// site's language), in the visitor's time zone. Callers parse first (parseDay for the
// "YYYY-MM-DD" days of posts and hand-written events, `new Date(iso)` for timestamps) and only
// pass valid Dates: Intl throws on an invalid one.

const DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" });
const MONTH_YEAR = new Intl.DateTimeFormat("en-US", { month: "short", year: "numeric" });
const MONTH = new Intl.DateTimeFormat("en-US", { month: "short" });
const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "short" });
const TIME = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
const MONTH_DAY = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" });
const AGO = new Intl.RelativeTimeFormat("en-US", { numeric: "always" });
const LIST = new Intl.ListFormat("en-US", { style: "long", type: "conjunction" });

/** A "YYYY-MM-DD" calendar day as its local midnight, or null if it isn't a real day. */
export function parseDay(day: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const date = Number(match[3]);
  const parsed = new Date(year, month, date);
  // Date rolls impossible days over (Feb 30 -> Mar 2); a real day survives the round trip.
  return parsed.getFullYear() === year && parsed.getMonth() === month && parsed.getDate() === date ? parsed : null;
}

/** "Aug 17, 2026" */
export function formatDate(date: Date): string {
  return DAY.format(date);
}

/** "Mar 6 – 30, 2026", "Jul 16 – Aug 30, 2026", "Nov 3, 2025 – Feb 20, 2026"; one day: "Mar 6, 2026". */
export function formatDateRange(start: Date, end: Date): string {
  return DAY.formatRange(start, end);
}

/** "Aug 2026" */
export function formatMonthYear(date: Date): string {
  return MONTH_YEAR.format(date);
}

/** The two halves of a calendar-page date block: { month: "Aug", day: "17" }. */
export function dayParts(date: Date): { month: string; day: string } {
  return { month: MONTH.format(date), day: String(date.getDate()) };
}

/** "Fri" */
export function formatWeekday(date: Date): string {
  return WEEKDAY.format(date);
}

/** "5:00 PM PDT", or with an end "5:00 – 6:30 PM PDT". */
export function formatTimeRange(start: Date, end: Date | null): string {
  return end === null ? TIME.format(start) : TIME.formatRange(start, end);
}

/** "Dec 11" */
export function formatMonthDay(date: Date): string {
  return MONTH_DAY.format(date);
}

const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

/**
 * How long before `now` `at` was, in its largest whole unit: "just now", "5 minutes ago",
 * "3 hours ago", "1 day ago", "2 weeks ago", "3 months ago", "1 year ago". Times are epoch ms;
 * `now` is the frame's wall clock, so every label in a frame agrees. The future reads as now.
 */
export function formatTimeAgo(at: number, now: number): string {
  const elapsed = Math.max(0, now - at);
  const days = Math.floor(elapsed / DAY_MS);
  if (elapsed < MINUTE_MS) return "just now";
  if (elapsed < HOUR_MS) return AGO.format(-Math.floor(elapsed / MINUTE_MS), "minute");
  if (elapsed < DAY_MS) return AGO.format(-Math.floor(elapsed / HOUR_MS), "hour");
  if (days < 7) return AGO.format(-days, "day");
  if (days < 30) return AGO.format(-Math.floor(days / 7), "week");
  // A month is 30.44 days on average; 30 to 30.44 days still says "1 month".
  if (days < 365) return AGO.format(-Math.max(1, Math.floor(days / 30.44)), "month");
  return AGO.format(-Math.floor(days / 365), "year");
}

/** "B200, H100, and MI300" */
export function formatList(items: string[]): string {
  return LIST.format(items);
}
