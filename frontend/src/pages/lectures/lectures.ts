// Lectures (/lectures, also /events): the upcoming lectures from Discord (/api/events) with the
// calendar feed and the YouTube archive, then the hand-maintained hackathons and kernel
// competitions (hackathons.ts).
import { fetchEvents, type DiscordEvent } from "../../api/api";
import { h, icon, textSlot, writeText, type TextSlot } from "../../dom";
import { dayParts, formatDate, formatDateRange, formatTimeRange, formatWeekday, parseDay } from "../../lib/date/format";
import { scheduleRender } from "../../loop";
import { needsLoad, settle, settledRemote } from "../../remote";
import type { Effects, Frame, FrameEvents, Lecture, PageState, State } from "../../state";
import { externalButton, externalLink, sectionHeader } from "../../ui";
import { inPersonEvents, kernelCompetitions } from "./hackathons";

type LecturesPage = Extract<PageState, { type: "lectures" }>;

/** Invariant: on the lectures route, st.page is this page's state (pageStateFor in app.ts). */
export function lecturesPageState(page: PageState): LecturesPage {
  if (page.type !== "lectures") throw new Error(`lectures: page state is ${page.type}`);
  return page;
}

export function initialLecturesPage(): LecturesPage {
  return { type: "lectures", calendarCopy: "idle" };
}

const LECTURE_CALENDAR_FEED_URL = "https://www.gpumode.com/api/events/calendar.ics";
const GOOGLE_CALENDAR_ADD_BY_URL = "https://calendar.google.com/calendar/r/settings/addbyurl";
const DISCORD_URL = "https://discord.gg/gpumode";
const YOUTUBE_URL = "https://www.youtube.com/@GPUMODE";
const LOADING_GRACE_MS = 200;
const EVENTS_KEY = "all";
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

// ---------------------------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------------------------

/** /api/events -> lectures. An event whose start isn't a time can't be scheduled: dropped. */
function parseLectures(events: DiscordEvent[]): Lecture[] {
  const lectures: Lecture[] = [];
  for (const event of events) {
    const start = Date.parse(event.scheduled_start_time);
    if (Number.isNaN(start)) continue;
    const end = event.scheduled_end_time === undefined ? Number.NaN : Date.parse(event.scheduled_end_time);
    lectures.push({
      id: event.id,
      name: event.name,
      description: event.description,
      start,
      end: Number.isNaN(end) || end < start ? null : end,
      url: event.event_url,
    });
  }
  return lectures;
}

// A lecture without an end time is listed until it starts.
const lectureEnd = (lecture: Lecture) => lecture.end ?? lecture.start;

const utcStamp = (t: number) => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** Google Calendar's "new event" form, filled in. A lecture without an end gets an hour. */
export function googleCalendarEventUrl(lecture: Lecture): string {
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: lecture.name,
    dates: `${utcStamp(lecture.start)}/${utcStamp(lecture.end ?? lecture.start + HOUR_MS)}`,
    details: lecture.url === "" ? lecture.description : `${lecture.description}\n\n${lecture.url}`.trim(),
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

// The hand-maintained lists, merged and in date order. In-person events are one local day; a
// competition runs from its first through its last local day, or stays open (lastDay null).
type Hackathon = {
  title: string;
  firstDay: Date;
  lastDay: Date | null;
  location: string;
  url: string;
  description: string | null;
  onLabel: "Today" | "Ongoing"; // the chip while it's on
};

// Hand-written dates: a typo is a bug in hackathons.ts, so it throws.
function day(date: string): Date {
  const parsed = parseDay(date);
  if (parsed === null) throw new Error(`Invalid hardcoded event date: ${date}`);
  return parsed;
}

function hackathons(): Hackathon[] {
  const all: Hackathon[] = [];
  for (const event of inPersonEvents) {
    const date = day(event.date);
    all.push({ title: event.title, firstDay: date, lastDay: date, location: event.location, url: event.lumaUrl, description: event.description ?? null, onLabel: "Today" });
  }
  for (const event of kernelCompetitions) {
    all.push({
      title: event.title,
      firstDay: day(event.startDate),
      lastDay: event.endDate === undefined ? null : day(event.endDate),
      location: event.location,
      url: event.lumaUrl,
      description: event.description ?? null,
      onLabel: "Ongoing",
    });
  }
  return all.sort((a, b) => a.firstDay.getTime() - b.firstDay.getTime());
}

// The moment after a local day: its next midnight.
const dayAfter = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();

// ---------------------------------------------------------------------------------------------
// domCache
// ---------------------------------------------------------------------------------------------

// A hackathon row never changes, so it's built once and placed while the event isn't over;
// only its chip moves with the clock.
type HackathonRow = { event: Hackathon; li: HTMLLIElement; chip: HTMLSpanElement; chipText: TextSlot };

// A lecture row, keyed by event id; rebuilt when its lecture changes. The chip shows while it's on.
type LectureRow = { li: HTMLLIElement; lecture: Lecture; live: HTMLSpanElement; stamp: number };

type LecturesDom = {
  root: HTMLDivElement; // cache lifetime: app (built on the first lectures frame)
  lectureCount: TextSlot;
  lectureList: HTMLUListElement;
  lectureEmpty: HTMLLIElement; // placed when there are no rows to show
  lectureEmptyText: TextSlot;
  lectureRows: Map<string, LectureRow>; // cache lifetime: while upcoming and placed each frame
  stamp: number;
  copyButton: HTMLButtonElement;
  copyLabel: TextSlot;
  copyHelp: HTMLParagraphElement;
  copyHelpText: TextSlot;
  hackathonCount: TextSlot;
  hackathonList: HTMLUListElement;
  hackathonEmpty: HTMLLIElement;
  hackathons: HackathonRow[];
};

let domCache: LecturesDom | null = null;

/** Makes `list`'s children exactly `nodes`, moving only what is out of place (focus survives). */
function placeChildren(list: HTMLUListElement, nodes: HTMLElement[]): void {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    if (list.children[i] !== node) list.insertBefore(node, list.children[i] ?? null);
  }
  while (list.children.length > nodes.length) list.lastElementChild!.remove();
}

function dateBlock(date: Date): HTMLSpanElement {
  const { month, day } = dayParts(date);
  const block = h("span", "date-block");
  block.setAttribute("aria-hidden", "true"); // the meta line says the full date
  block.append(h("span", "date-block-month", month), h("span", "date-block-day", day));
  return block;
}

function chipNode(): { chip: HTMLSpanElement; text: TextSlot } {
  const chip = h("span", "status-label");
  const dot = h("span", "status-dot");
  dot.setAttribute("aria-hidden", "true");
  const text = h("span");
  chip.append(dot, text);
  return { chip, text: textSlot(text) };
}

function hackathonRow(event: Hackathon): HackathonRow {
  const li = h("li", "list-item");
  // A site path (a news post) stays in the app; everything else opens in a new tab.
  const inApp = event.url.startsWith("/");
  const a = inApp ? h("a", "list-row event-row") : externalLink("list-row event-row", "", event.url);
  if (inApp) a.href = event.url;
  const main = h("div", "event-row-main");
  const title = h("h3", "list-row-title event-row-title", event.title);
  if (!inApp) title.append(icon("arrowOutward", "icon-16 event-row-out"));
  const when = event.lastDay === null ? "Open now" : formatDateRange(event.firstDay, event.lastDay);
  main.append(title, h("p", "event-row-meta", `${when} · ${event.location}`));
  if (event.description !== null) main.append(h("p", "event-row-description", event.description));
  const aside = h("div", "event-row-aside");
  const { chip, text } = chipNode();
  aside.append(chip);
  a.append(dateBlock(event.firstDay), main, aside);
  li.append(a);
  return { event, li, chip, chipText: text };
}

function buildLectureRow(row: LectureRow): void {
  const { li, lecture } = row;
  li.textContent = "";
  const start = new Date(lecture.start);
  const div = h("div", "list-row event-row");
  const main = h("div", "event-row-main");
  main.append(
    h("h3", "list-row-title event-row-title", lecture.name),
    h("p", "event-row-meta", `${formatWeekday(start)}, ${formatDate(start)} · ${formatTimeRange(start, lecture.end === null ? null : new Date(lecture.end))}`),
  );
  if (lecture.description !== "") main.append(h("p", "event-row-description", lecture.description));
  const aside = h("div", "event-row-aside");
  const { chip, text } = chipNode();
  writeText(text, "Live");
  row.live = chip;
  aside.append(chip, externalButton("Add to calendar", googleCalendarEventUrl(lecture)));
  if (lecture.url !== "") aside.append(externalButton("Open in Discord", lecture.url));
  div.append(dateBlock(start), main, aside);
  li.append(div);
}

function buildLecturesDom(): LecturesDom {
  const root = h("div", "container");
  const header = h("div", "page-header");
  header.append(
    h("h1", "page-title", "Lectures"),
    h("p", "page-lede", "Talks by experts in GPU programming, live on Discord and archived on YouTube, plus our hackathons and kernel competitions."),
  );

  // Upcoming lectures, then the ways to follow them: the calendar feed and the archive.
  const lectures = h("section", "page-section");
  const lecturesHeader = sectionHeader("Upcoming lectures", "Scheduled on the GPU MODE Discord. Times are in your time zone.", [externalButton("Join Discord", DISCORD_URL)]);
  const lectureList = h("ul", "list");
  const lectureEmpty = h("li", "list-item list-empty");
  lectureEmpty.setAttribute("role", "status");

  const follow = h("ul", "list list-follow");
  const subscribe = h("li", "list-item subscribe");
  const subscribeLine = h("div", "subscribe-line");
  const url = h("code", "subscribe-url", LECTURE_CALENDAR_FEED_URL);
  const copyButton = h("button", "button button-outlined button-small");
  copyButton.type = "button";
  const actions = h("div", "subscribe-actions");
  actions.append(copyButton, externalButton("Google Calendar", GOOGLE_CALENDAR_ADD_BY_URL));
  subscribeLine.append(h("h3", "list-row-title", "Subscribe"), url, actions);
  const copyHelp = h("p", "subscribe-help");
  copyHelp.setAttribute("aria-live", "polite");
  subscribe.append(subscribeLine, copyHelp);

  const archive = h("li", "list-item");
  const archiveLink = externalLink("list-row link-row", "", YOUTUBE_URL);
  const archiveText = h("div", "link-row-text");
  archiveText.append(h("h3", "list-row-title", "Lecture archive"), h("p", "link-row-description", "Every past lecture and tutorial, on YouTube."));
  archiveLink.append(archiveText, h("span", "link-row-host", "youtube.com/@GPUMODE"), icon("arrowOutward", "icon-18 list-row-arrow"));
  archive.append(archiveLink);
  follow.append(subscribe, archive);
  lectures.append(lecturesHeader.root, lectureList, follow);

  const events = h("section", "page-section");
  const eventsHeader = sectionHeader("Hackathons & competitions", "In-person hackathons and online kernel competitions.", []);
  const hackathonList = h("ul", "list");
  const hackathonEmpty = h("li", "list-item list-empty", "Nothing on the calendar right now. New events are announced on Discord.");
  const rows: HackathonRow[] = [];
  for (const event of hackathons()) rows.push(hackathonRow(event));
  events.append(eventsHeader.root, hackathonList);

  root.append(header, lectures, events);
  return {
    root,
    lectureCount: lecturesHeader.count,
    lectureList,
    lectureEmpty,
    lectureEmptyText: textSlot(lectureEmpty),
    lectureRows: new Map(),
    stamp: 0,
    copyButton,
    copyLabel: textSlot(copyButton),
    copyHelp,
    copyHelpText: textSlot(copyHelp),
    hackathonCount: eventsHeader.count,
    hackathonList,
    hackathonEmpty,
    hackathons: rows,
  };
}

function lecturesDom(): LecturesDom {
  domCache ??= buildLecturesDom();
  return domCache;
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------

export function lecturesInput(page: LecturesPage, ev: FrameEvents): void {
  const dom = lecturesDom();
  for (const click of ev.clicks) {
    if (click.target instanceof Node && dom.copyButton.contains(click.target)) page.calendarCopy = "requested";
  }
}

// ---------------------------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------------------------

// Browsers only expose navigator.clipboard in secure contexts (not e.g. plain-http previews),
// though lib.dom types it as always present; fall back to a selected textarea there.
function copyCalendarFeedUrl(): Promise<void> {
  if ("clipboard" in navigator) return navigator.clipboard.writeText(LECTURE_CALENDAR_FEED_URL);
  const textarea = document.createElement("textarea");
  textarea.value = LECTURE_CALENDAR_FEED_URL;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.append(textarea);
  textarea.select();
  const copied = document.execCommand("copy");
  textarea.remove();
  return copied ? Promise.resolve() : Promise.reject(new Error("Unable to copy calendar feed URL"));
}

function loadEvents(st: State, frame: Frame, fx: Effects): void {
  if (!needsLoad(st.data.events, EVENTS_KEY)) return;
  st.data.events = { type: "loading", key: EVENTS_KEY, since: frame.wallNow };
  fx.run.push(() => {
    void settle(fetchEvents().then(parseLectures)).then((result) => {
      const slot = st.data.events;
      if (slot.type === "loading" && slot.key === EVENTS_KEY) st.data.events = settledRemote(EVENTS_KEY, result);
      scheduleRender();
    });
  });
}

function setChip(chip: HTMLSpanElement, live: boolean): void {
  chip.className = live ? "status-label" : "status-label status-label-upcoming";
}

/** Places the upcoming lectures (or the one quiet line saying why there are none). */
function writeLectures(dom: LecturesDom, st: State, now: number, later: (t: number) => void): void {
  const slot = st.data.events;
  dom.stamp++;
  const placed: HTMLElement[] = [];
  let empty: string | null = null;
  switch (slot.type) {
    case "idle":
      empty = "";
      break;
    case "loading":
      // Inside the grace period the line stays blank: fast loads go straight to the rows.
      empty = now - slot.since < LOADING_GRACE_MS ? "" : "Loading upcoming lectures…";
      later(slot.since + LOADING_GRACE_MS);
      break;
    case "error":
      empty = "Couldn't load the upcoming lectures. They're also listed on Discord.";
      break;
    case "loaded":
      for (const lecture of slot.data) {
        if (lectureEnd(lecture) < now) continue;
        let row = dom.lectureRows.get(lecture.id);
        if (row === undefined) {
          row = { li: h("li", "list-item"), lecture, live: h("span"), stamp: 0 };
          buildLectureRow(row);
          dom.lectureRows.set(lecture.id, row);
        } else if (row.lecture !== lecture) {
          row.lecture = lecture;
          buildLectureRow(row);
        }
        row.stamp = dom.stamp;
        const live = now >= lecture.start && lecture.end !== null && now < lecture.end;
        row.live.style.display = live ? "inline-flex" : "none";
        later(lecture.start);
        later(lectureEnd(lecture) + 1);
        placed.push(row.li);
      }
      if (placed.length === 0) empty = "No lectures scheduled right now. New ones are announced on Discord.";
      break;
  }
  for (const [id, row] of dom.lectureRows) {
    if (row.stamp === dom.stamp) continue;
    row.li.remove();
    dom.lectureRows.delete(id);
  }
  writeText(dom.lectureCount, placed.length > 0 ? String(placed.length) : "");
  writeText(dom.lectureEmptyText, empty ?? "");
  if (empty !== null) placed.push(dom.lectureEmpty);
  placeChildren(dom.lectureList, placed);
}

export function renderLectures(st: State, page: LecturesPage, frame: Frame, fx: Effects): HTMLElement {
  loadEvents(st, frame, fx);
  if (page.calendarCopy === "requested") {
    page.calendarCopy = "copying";
    fx.run.push(() => {
      copyCalendarFeedUrl().then(
        () => {
          page.calendarCopy = "copied";
          scheduleRender();
        },
        () => {
          page.calendarCopy = "error";
          scheduleRender();
        },
      );
    });
  }

  const dom = lecturesDom();
  const now = frame.wallNow;
  // The next moment something here changes (an event starting, a day ending), so the page
  // follows the clock. Capped at a day: timers misbehave past ~24.8 days.
  let next = now + DAY_MS;
  const later = (t: number) => {
    if (t > now && t < next) next = t;
  };

  writeLectures(dom, st, now, later);

  writeText(dom.copyLabel, page.calendarCopy === "copied" ? "Copied" : "Copy URL");
  const copyFailed = page.calendarCopy === "error";
  dom.copyHelp.className = copyFailed ? "subscribe-help subscribe-help-error" : "subscribe-help";
  writeText(
    dom.copyHelpText,
    copyFailed
      ? "Couldn't copy automatically. Select the URL above and copy it."
      : "Add the feed once in Google Calendar (“From URL”) or any calendar app, and new lectures show up on their own.",
  );

  const shown: HTMLElement[] = [];
  for (const row of dom.hackathons) {
    const start = row.event.firstDay.getTime();
    const end = row.event.lastDay === null ? Infinity : dayAfter(row.event.lastDay);
    if (end <= now) continue;
    const on = now >= start;
    setChip(row.chip, on);
    writeText(row.chipText, on ? row.event.onLabel : "Upcoming");
    later(start);
    later(end);
    shown.push(row.li);
  }
  writeText(dom.hackathonCount, shown.length > 0 ? String(shown.length) : "");
  if (shown.length === 0) shown.push(dom.hackathonEmpty);
  placeChildren(dom.hackathonList, shown);

  fx.wakeAt = Math.min(fx.wakeAt, next);
  return dom.root;
}
