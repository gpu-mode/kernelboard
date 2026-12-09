// Deadline and date formatting. Times are epoch milliseconds; `now` is read once per frame by
// the caller (render), so every card in a frame agrees on the same instant.

const DAY_MS = 24 * 60 * 60 * 1000;
const ALWAYS_OPEN_DEADLINE_THRESHOLD_MS = 365 * DAY_MS;

const pad2 = (n: number) => String(n).padStart(2, "0");

/** "YYYY-MM-DD HH:mm" in UTC. */
export function toDateUtc(raw: string): string {
  const d = new Date(raw);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

export function toDateLocal(raw: string, timeZone?: string): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "Invalid date";
  const options: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  };
  if (timeZone !== undefined) options.timeZone = timeZone;
  try {
    return new Intl.DateTimeFormat(undefined, options).format(date);
  } catch {
    // An unknown time zone throws RangeError.
    return `${toDateUtc(raw)} UTC`;
  }
}

/**
 * "N days M hours remaining" (or minutes/seconds under an hour), "ended" for past or
 * unparseable deadlines. Matches the Python to_time_left function.
 */
export function getTimeLeft(deadline: string, now: number = Date.now()): string {
  const end = Date.parse(deadline);
  // NaN compares false, so an unparseable deadline also reads as ended.
  if (!(end > now)) return "ended";

  const totalSeconds = Math.floor((end - now) / 1000);
  const days = Math.floor(totalSeconds / (60 * 60 * 24));
  const hours = Math.floor((totalSeconds % (60 * 60 * 24)) / (60 * 60));

  if (days === 0 && hours === 0) {
    const minutes = Math.floor((totalSeconds % (60 * 60)) / 60);
    const seconds = totalSeconds % 60;
    return `${minutes} ${minutes === 1 ? "minute" : "minutes"} ${seconds} ${seconds === 1 ? "second" : "seconds"} remaining`;
  }
  return `${days} ${days === 1 ? "day" : "days"} ${hours} ${hours === 1 ? "hour" : "hours"} remaining`;
}

/** Deadlines over a year out are effectively always-open practice boards. */
export function shouldHideTimeRemaining(deadline: string, now: number = Date.now()): boolean {
  const end = Date.parse(deadline);
  return end - now > ALWAYS_OPEN_DEADLINE_THRESHOLD_MS;
}

/** Unparseable deadlines count as expired. */
export function isExpired(deadline: string, now: number = Date.now()): boolean {
  const end = Date.parse(deadline);
  return !(end > now);
}
