// Home (/): a plain typographic index. What GPU MODE is, one section per level (Learn: lectures,
// Compete: kernel competitions, Build: working groups), then what happened recently. Every line
// is real data, and a link. Signed in, "Your boards" takes the intro's place. On top, one block
// for what's live: announcements (highlights, scheduled by the server) and any running
// (non-practice) competition. Nothing here fails the page: a
// source that can't load leaves its lines out, or says so in one quiet line.
import { fetchCommunity, fetchMyBoards, type Community, type Highlight, type LeaderboardSummary, type Lecture, type MyBoard, type SubmissionStatus } from "../../api/api";
import { h, textSlot, writeText, type TextSlot } from "../../dom";
import { formatDate, formatDateRange, formatList, formatMonthDay, formatTimeAgo, formatWeekday } from "../../lib/date/format";
import { compareGpuTypes } from "../../lib/utils/gpu";
import { formatMicroseconds } from "../../lib/utils/ranking";
import { scheduleRender } from "../../loop";
import { needsLoad, settle, settledRemote } from "../../remote";
import { encode } from "../../route";
import type { Effects, Frame, FrameEvents, PageState, Remote, State } from "../../state";
import { externalLink } from "../../ui";
import { loadSummaries, summariesKey } from "../competitions/competitions";
import { closeFirstSubmission, firstSubmissionCloseRequested, renderFirstSubmission } from "../competitions/firstSubmission";
import { competitionClosed, groupLeaderboards, splitSections, type CompetitionGroup } from "../competitions/groups";
import { hackathons, type Hackathon } from "../lectures/lectures";
import { activeProjects } from "../workingGroups/workingGroups";
import { recentItems, recentKey, type RecentItem } from "./recently";

type HomePage = Extract<PageState, { type: "home" }>;

/** Invariant: on the home route, st.page is the home page's state (pageStateFor in app.ts). */
export function homePageState(page: PageState): HomePage {
  if (page.type !== "home") throw new Error(`home: page state is ${page.type}`);
  return page;
}

export function initialHomePage(): HomePage {
  return { type: "home", firstSubmissionOpen: false };
}

const DISCORD_URL = "https://discord.gg/gpumode";
const YOUTUBE_URL = "https://www.youtube.com/@GPUMODE";
// The home page asks for the plain summaries, so it shares the boot prefetch and the grid's slot.
const SUMMARIES = { useBeta: false, forceRefresh: false };
const COMMUNITY_KEY = "community";
const UPCOMING_SHOWN = 3;
const PAST_SHOWN = 6;
const RECENT_SHOWN = 5;
// Relative times, countdown-free deadlines and lectures ending all move with the clock; a
// frame a minute keeps every label right to the minute.
const TICK_MS = 60 * 1000;

const COUNT = new Intl.NumberFormat("en-US");

// ---------------------------------------------------------------------------------------------
// What the page shows, derived each frame from the slots and the clock.
// ---------------------------------------------------------------------------------------------

/** A slot, as far as this frame is concerned: still coming (or another request's), or settled. */
type Source<T> = { type: "pending" } | { type: "error" } | { type: "loaded"; data: T };

function source<T>(slot: Remote<T>, key: string): Source<T> {
  switch (slot.type) {
    case "idle":
    case "loading":
      return { type: "pending" };
    case "error":
      return slot.key === key ? { type: "error" } : { type: "pending" };
    case "loaded":
      return slot.key === key ? { type: "loaded", data: slot.data } : { type: "pending" };
  }
}

type Competitions = {
  running: CompetitionGroup[]; // open, non-practice: "Now running"
  practice: LeaderboardSummary[]; // open practice problems
  past: CompetitionGroup[]; // fully closed, newest first
  all: CompetitionGroup[]; // every public board, grouped (Recently)
  boardCount: number;
  gpus: string[]; // what the open boards run on, in GPU order
};

function competitionsView(leaderboards: LeaderboardSummary[], now: number): Competitions {
  // Invite-only boards have their own pages; the home page speaks for the public ones.
  const publicBoards: LeaderboardSummary[] = [];
  for (const lb of leaderboards) if (lb.visibility !== "closed") publicBoards.push(lb);
  const sections = splitSections(publicBoards, now);
  const all = groupLeaderboards(publicBoards);
  const past: CompetitionGroup[] = [];
  for (const group of all) if (competitionClosed(group, now)) past.push(group);
  const gpus: string[] = [];
  for (const lb of [...sections.active, ...sections.beginner]) {
    for (const gpu of lb.gpu_types) if (!gpus.includes(gpu)) gpus.push(gpu);
  }
  gpus.sort(compareGpuTypes);
  return { running: groupLeaderboards(sections.active), practice: sections.beginner, past, all, boardCount: publicBoards.length, gpus };
}

/** Gap to the next rank up, as the share of your time you'd need to cut: "−1.7%". */
function gapText(board: MyBoard): string {
  const standing = board.standing;
  if (standing === null) return "—";
  if (standing.nextScore === null) return "first";
  const percent = ((standing.score - standing.nextScore) / standing.score) * 100;
  return `−${percent.toFixed(percent < 0.1 ? 2 : 1)}%`;
}

function statusWord(status: SubmissionStatus): string {
  switch (status) {
    case "pending":
      return "queued";
    case "running":
      return "running";
    case "timed_out":
      return "timed out";
    case "failed":
      return "failed";
    case "passed":
      return "passed";
  }
}

function lastSubmissionText(board: MyBoard, now: number): string {
  const word = statusWord(board.latest.status);
  switch (board.latest.status) {
    case "pending":
    case "running":
      return word;
    case "timed_out":
    case "failed":
    case "passed":
      return `${word}, ${formatTimeAgo(board.latest.time, now)}`;
  }
}

/** "Eve 44.390μs, Frank 48.660μs, Bob 57.010μs." on the board's priority GPU, or null: nobody yet. */
function leaders(lb: LeaderboardSummary): string | null {
  const users = lb.top_users ?? [];
  if (users.length === 0) return null;
  const parts: string[] = [];
  for (const user of users) parts.push(`${user.user_name === "" ? "unnamed" : user.user_name} ${formatMicroseconds(user.score)}`);
  return `${parts.join(", ")}.`;
}

const NO_LEADERS = "No ranked submissions yet.";

// ---------------------------------------------------------------------------------------------
// domCache
// ---------------------------------------------------------------------------------------------

// A chunk of inline links (a sentence), rebuilt when the boards it was built from change: a
// board closing, or the summaries reloading. That can drop focus from one of its links; it
// happens a few times a year.
type InlineDom = { root: HTMLElement; shown: LeaderboardSummary[] };

// Rows keyed by id: built once from `built`, rebuilt only when that changes, moved only when out
// of place (focus survives), evicted when not placed in a frame.
type LectureRow = { li: HTMLLIElement; built: Lecture; stamp: number };
type RecentRow = { li: HTMLLIElement; built: RecentItem; time: TextSlot; stamp: number };
type BoardRow = { tr: HTMLTableRowElement; built: MyBoard; last: TextSlot; stamp: number };

type HomeDom = {
  root: HTMLDivElement; // cache lifetime: app (built on the first home frame), like every field
  top: HTMLDivElement; // the bordered block holding highlights and "Now running"
  highlights: HTMLDivElement;
  highlightsShown: Highlight[]; // what `highlights` was built from (not DOM; same lifetime)
  now: InlineDom;
  intro: HTMLDivElement;
  members: HTMLSpanElement; // the "N of us on Discord." sentence
  membersText: TextSlot;
  subscribers: TextSlot; // " (N subscribers)" after YouTube, or ""
  yours: HTMLDivElement;
  boardRows: Map<number, BoardRow>; // cache lifetime: while listed each frame
  boardBody: HTMLTableSectionElement;
  upcoming: HTMLUListElement;
  lectureRows: Map<string, LectureRow>; // cache lifetime: while upcoming and placed each frame
  learnQuiet: TextSlot;
  allLectures: TextSlot;
  competeLead: TextSlot;
  practice: InlineDom;
  past: InlineDom;
  competeQuiet: TextSlot;
  allBoards: TextSlot;
  howToSubmit: HTMLButtonElement;
  recent: HTMLUListElement;
  recentRows: Map<string, RecentRow>; // cache lifetime: while among the newest, placed each frame
  recentQuiet: TextSlot;
  hackathons: Hackathon[]; // the hand-written events, parsed once (not DOM; same lifetime)
  stamp: number; // frame counter for the row maps' eviction
};

let domCache: HomeDom | null = null;

function link(text: string, href: string, className = ""): HTMLAnchorElement {
  const a = h("a", className, text);
  a.href = href;
  return a;
}

// A site path routes in the app; anything else opens in a new tab.
function anyLink(text: string, href: string, className = ""): HTMLAnchorElement {
  return href.startsWith("/") ? link(text, href, className) : externalLink(className, text, href);
}

function section(label: string, sub: string | null): { root: HTMLElement; body: HTMLDivElement } {
  const root = h("section", "home-sec");
  const heading = h("h2", "home-sec-label", label);
  if (sub !== null) heading.append(h("small", "home-sec-sub", sub));
  const body = h("div", "home-sec-body");
  root.append(heading, body);
  return { root, body };
}

function quiet(): { node: HTMLParagraphElement; slot: TextSlot } {
  const node = h("p", "home-quiet");
  node.setAttribute("role", "status");
  return { node, slot: textSlot(node) };
}

// A section's closing "All …" link whose count arrives with the data.
function countedLink(href: string): { a: HTMLAnchorElement; slot: TextSlot } {
  const a = h("a", "home-more");
  a.href = href;
  return { a, slot: textSlot(a) };
}

function buildHomeDom(): HomeDom {
  const root = h("div", "container home");

  const top = h("div", "home-now");
  const highlights = h("div");
  const now = h("div");
  top.append(highlights, now);

  const intro = h("div", "home-intro");
  const more1 = h("p", "home-intro-more");
  const members = h("span");
  const membersText = h("span");
  members.append(" ", membersText, link("Discord", DISCORD_URL), ".");
  more1.append("Lectures for beginners, kernel competitions for intermediates, and working groups for the advanced.", members);
  intro.append(h("p", "home-intro-lead", "GPU MODE is a community for ML systems developers."), more1);

  // Your boards: a plain table, in the intro's place. The wrapper is what render shows/hides.
  const yours = h("div");
  const yoursSection = h("section", "home-sec home-yours");
  const yoursHead = h("h2", "home-sec-label", "Your boards");
  const yoursBody = h("div", "home-sec-body");
  const scroller = h("div", "home-table-scroll");
  const table = h("table", "home-table");
  const head = h("thead");
  const headRow = h("tr");
  for (const [label, numeric] of [["Board", false], ["Rank", true], ["Best", true], ["To next rank", true], ["Last submission", false]] as const) {
    headRow.append(h("th", numeric ? "home-num" : "", label));
  }
  head.append(headRow);
  const boardBody = h("tbody");
  table.append(head, boardBody);
  scroller.append(table);
  yoursBody.append(scroller);
  yoursSection.append(yoursHead, yoursBody);
  yours.append(yoursSection);

  const learn = section("Learn", "Lectures");
  const learnLead = h("p", "home-text");
  const subscribers = h("span");
  learnLead.append("Weekly talks on ", link("Discord", DISCORD_URL), ", archived on ", externalLink("", "YouTube", YOUTUBE_URL), subscribers, ".");
  const upcoming = h("ul", "home-list");
  const learnQuiet = quiet();
  const allLectures = countedLink("/lectures");
  learn.body.append(learnLead, upcoming, learnQuiet.node, allLectures.a);

  const compete = section("Compete", "Kernel competitions");
  const competeLead = h("p", "home-text");
  const practice = h("p", "home-inline");
  const past = h("p", "home-inline");
  const competeQuiet = quiet();
  const allBoards = countedLink("/competitions");
  const howToSubmit = h("button", "home-more home-link-button", "How to submit");
  howToSubmit.type = "button";
  const competeMore = h("p", "home-more-line");
  competeMore.append(allBoards.a, " · ", howToSubmit);
  compete.body.append(competeLead, practice, past, competeQuiet.node, competeMore);

  const build = section("Build", "Working groups");
  const groups = h("p", "home-inline");
  for (let i = 0; i < activeProjects.length; i++) {
    const project = activeProjects[i]!;
    if (i > 0) groups.append(", ");
    groups.append(project.link === undefined ? h("span", "home-strong", project.name) : externalLink("", project.name, project.link));
  }
  groups.append(".");
  build.body.append(
    h("p", "home-text", "Open-source projects built in the open on our channels. Bring a project, or join one."),
    groups,
    link("All working groups", "/working-groups", "home-more"),
  );

  const recently = section("Recently", null);
  const recent = h("ul", "home-list");
  const recentQuiet = quiet();
  recently.body.append(recent, recentQuiet.node, link("All news", "/news", "home-more"));

  root.append(top, intro, yours, learn.root, compete.root, build.root, recently.root);
  return {
    root,
    top,
    highlights,
    highlightsShown: [],
    now: { root: now, shown: [] },
    intro,
    members,
    membersText: textSlot(membersText),
    subscribers: textSlot(subscribers),
    yours,
    boardRows: new Map(),
    boardBody,
    upcoming,
    lectureRows: new Map(),
    learnQuiet: learnQuiet.slot,
    allLectures: allLectures.slot,
    competeLead: textSlot(competeLead),
    practice: { root: practice, shown: [] },
    past: { root: past, shown: [] },
    competeQuiet: competeQuiet.slot,
    allBoards: allBoards.slot,
    howToSubmit,
    recent,
    recentRows: new Map(),
    recentQuiet: recentQuiet.slot,
    hackathons: hackathons(),
    stamp: 0,
  };
}

function homeDom(): HomeDom {
  domCache ??= buildHomeDom();
  return domCache;
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------

/** "How to submit" opens the CLI guide; its Close, the backdrop or Escape close it. */
export function homeInput(page: HomePage, ev: FrameEvents): void {
  const dom = homeDom();
  for (const click of ev.clicks) {
    if (click.target instanceof Node && dom.howToSubmit.contains(click.target)) page.firstSubmissionOpen = true;
  }
  if (firstSubmissionCloseRequested(ev)) page.firstSubmissionOpen = false;
}

/** The page is leaving the screen (its root is about to be detached). */
export function leaveHome(): void {
  closeFirstSubmission();
}

// ---------------------------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------------------------

function loadCommunity(st: State, frame: Frame, fx: Effects): void {
  if (!needsLoad(st.data.community, COMMUNITY_KEY)) return;
  st.data.community = { type: "loading", key: COMMUNITY_KEY, since: frame.wallNow };
  fx.run.push(() => {
    void settle(fetchCommunity()).then((result) => {
      const slot = st.data.community;
      if (slot.type === "loading" && slot.key === COMMUNITY_KEY) st.data.community = settledRemote(COMMUNITY_KEY, result);
      scheduleRender();
    });
  });
}

// Keyed by the user: a reply for someone who has since logged out is never shown as yours.
function loadMyBoards(st: State, userId: string, frame: Frame, fx: Effects): void {
  if (!needsLoad(st.data.myBoards, userId)) return;
  st.data.myBoards = { type: "loading", key: userId, since: frame.wallNow };
  fx.run.push(() => {
    void settle(fetchMyBoards()).then((result) => {
      const slot = st.data.myBoards;
      if (slot.type === "loading" && slot.key === userId) st.data.myBoards = settledRemote(userId, result);
      scheduleRender();
    });
  });
}

function sameBoards(a: LeaderboardSummary[], b: LeaderboardSummary[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function boardsOf(groups: CompetitionGroup[]): LeaderboardSummary[] {
  const boards: LeaderboardSummary[] = [];
  for (const group of groups) for (const lb of group.leaderboards) boards.push(lb);
  return boards;
}

/** Rebuilds an inline chunk when the boards it shows change. */
function writeInline(chunk: InlineDom, boards: LeaderboardSummary[], build: (root: HTMLElement) => void): void {
  if (!sameBoards(chunk.shown, boards)) {
    chunk.root.textContent = "";
    if (boards.length > 0) build(chunk.root);
    chunk.shown = boards;
  }
  chunk.root.style.display = boards.length > 0 ? "block" : "none";
}

function boardLink(lb: LeaderboardSummary): HTMLAnchorElement {
  return link(lb.name, `/leaderboard/${lb.id}`, "home-mono");
}

function buildHighlights(root: HTMLElement, highlights: Highlight[]): void {
  root.textContent = "";
  for (const highlight of highlights) {
    const p = h("p", "home-now-item");
    const title = h("b", "home-strong");
    title.append(anyLink(highlight.title, highlight.href));
    p.append(title);
    if (highlight.text !== "") p.append(h("br"), h("span", "home-muted", highlight.text));
    root.append(p);
  }
}

function buildNowRunning(root: HTMLElement, groups: CompetitionGroup[]): void {
  for (const group of groups) {
    const p = h("p", "home-now-item");
    const ends = ` · ends ${formatDate(new Date(group.latestDeadline))}`;
    const title = h("b", "home-strong", "Now running: ");
    const only = group.leaderboards.length === 1 ? group.leaderboards[0]! : null;
    if (only !== null) {
      title.append(boardLink(only));
      p.append(title, h("span", "home-muted", ` · on ${only.priority_gpu_type}${ends}`), h("br"));
      const top = leaders(only);
      p.append(h("span", "home-muted", top === null ? NO_LEADERS : `Leading: ${top}`), " ", link("Enter", `/leaderboard/${only.id}`));
    } else {
      title.append(group.title);
      p.append(title, h("span", "home-muted", ends));
      for (const lb of group.leaderboards) {
        p.append(h("br"), boardLink(lb), h("span", "home-muted", ` on ${lb.priority_gpu_type}: ${leaders(lb) ?? NO_LEADERS}`));
      }
    }
    root.append(p);
  }
}

function buildPractice(root: HTMLElement, practice: LeaderboardSummary[]): void {
  root.append(`Open now, ${practice.length} practice problem${practice.length === 1 ? "" : "s"}: `);
  for (let i = 0; i < practice.length; i++) {
    if (i > 0) root.append(", ");
    root.append(boardLink(practice[i]!));
  }
  root.append(".");
}

function buildPast(root: HTMLElement, past: CompetitionGroup[]): void {
  root.append("Past: ");
  for (let i = 0; i < past.length; i++) {
    const group = past[i]!;
    if (i > 0) root.append(", ");
    root.append(link(group.title, encode({ type: "competitions", useBeta: false, forceRefresh: false, competition: group.id, archiveSearch: "", anchor: null })));
  }
  root.append(".");
}

/** Makes `parent`'s children exactly `nodes`, moving only what is out of place (focus survives). */
function placeChildren(parent: HTMLElement, nodes: HTMLElement[]): void {
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] ?? null);
  }
  while (parent.children.length > nodes.length) parent.lastElementChild!.remove();
}

function buildLectureRow(row: LectureRow): void {
  const lecture = row.built;
  const start = new Date(lecture.start);
  row.li.textContent = "";
  const content = h("span");
  content.append(lecture.url === "" ? h("span", "home-strong", lecture.name) : externalLink("", lecture.name, lecture.url));
  row.li.append(h("span", "home-date", `${formatWeekday(start)} ${formatMonthDay(start)}`), content);
}

function sameRecent(a: RecentItem, b: RecentItem): boolean {
  switch (a.type) {
    case "lecture":
      return b.type === "lecture" && a.lecture === b.lecture;
    case "competitionClosed":
      return b.type === "competitionClosed" && a.group.title === b.group.title && sameBoards(a.group.leaderboards, b.group.leaderboards);
    case "eventEnded":
      return b.type === "eventEnded" && a.event === b.event;
  }
}

function buildRecentRow(row: RecentRow): void {
  const item = row.built;
  row.li.textContent = "";
  const time = h("span", "home-date");
  row.time = textSlot(time);
  const content = h("span");
  switch (item.type) {
    case "lecture": {
      const { number, title, url } = item.lecture;
      content.append(externalLink("", title === "" ? `Lecture ${number}` : `Lecture ${number}: ${title}`, url));
      break;
    }
    case "competitionClosed": {
      const { group } = item;
      content.append(link(group.title, encode({ type: "competitions", useBeta: false, forceRefresh: false, competition: group.id, archiveSearch: "", anchor: null })), " closed");
      const count = group.leaderboards.length;
      if (count > 1) content.append(h("span", "home-muted", ` · ${count} leaderboards`));
      break;
    }
    case "eventEnded": {
      const { event, lastDay } = item;
      content.append(anyLink(event.title, event.url), " wrapped up", h("span", "home-muted", ` · ${event.location}, ${formatDateRange(event.firstDay, lastDay)}`));
      break;
    }
  }
  row.li.append(time, content);
}

function buildBoardRow(row: BoardRow): void {
  const board = row.built;
  const standing = board.standing;
  row.tr.textContent = "";
  const name = h("td");
  name.append(link(board.name, `/leaderboard/${board.id}`, "home-mono"));
  if (board.gpuType !== null) name.append(h("span", "home-muted", ` on ${board.gpuType}`));
  const last = h("td");
  const lastLink = h("a");
  lastLink.href = `/leaderboard/${board.id}?tab=submission`;
  last.append(lastLink);
  row.last = textSlot(lastLink);
  row.tr.append(
    name,
    h("td", "home-num", standing === null ? "—" : `${standing.rank} of ${board.ranked}`),
    h("td", "home-num", standing === null ? "—" : formatMicroseconds(standing.score)),
    h("td", "home-num", gapText(board)),
    last,
  );
}

type Viewer = { type: "pending" } | { type: "signedOut" } | { type: "signedIn"; id: string };

function viewer(st: State): Viewer {
  const me = st.data.me;
  switch (me.type) {
    case "idle":
    case "loading":
      return { type: "pending" };
    case "error":
      return { type: "signedOut" };
    case "loaded":
      // An authenticated session always has an id ("provider:identity").
      return me.data.authenticated && me.data.user.id !== null ? { type: "signedIn", id: me.data.user.id } : { type: "signedOut" };
  }
}

/** Commits the page's data needs and projects it. Returns the page root to mount in <main>. */
export function renderHome(st: State, page: HomePage, frame: Frame, fx: Effects): HTMLElement {
  const now = frame.wallNow;
  loadSummaries(st, SUMMARIES, frame, fx);
  loadCommunity(st, frame, fx);
  const who = viewer(st);
  if (who.type === "signedIn") loadMyBoards(st, who.id, frame, fx);

  const summaries = source(st.data.summaries, summariesKey(SUMMARIES));
  const community: Source<Community> = source(st.data.community, COMMUNITY_KEY);
  const mine: Source<MyBoard[]> = who.type === "signedIn" ? source(st.data.myBoards, who.id) : { type: "pending" };
  const view = summaries.type === "loaded" ? competitionsView(summaries.data.leaderboards, now) : null;
  const info = community.type === "loaded" ? community.data : null;

  const dom = homeDom();
  dom.stamp++;

  // On top: highlights, then what's running.
  const highlights = info === null ? [] : info.highlights;
  if (highlights !== dom.highlightsShown) {
    buildHighlights(dom.highlights, highlights);
    dom.highlightsShown = highlights;
  }
  dom.highlights.style.display = highlights.length > 0 ? "block" : "none";
  const running = view === null ? [] : view.running;
  writeInline(dom.now, boardsOf(running), (root) => buildNowRunning(root, running));
  dom.top.style.display = highlights.length > 0 || running.length > 0 ? "flex" : "none";

  // Signed in with boards: the table. Signed out (or none yet): the intro. While /api/me (or
  // your boards) is in flight, neither, so one doesn't flash before the other.
  const myBoards = mine.type === "loaded" ? mine.data : [];
  const showYours = myBoards.length > 0;
  const showIntro = who.type === "signedOut" || (who.type === "signedIn" && mine.type !== "pending" && !showYours);
  dom.intro.style.display = showIntro ? "block" : "none";
  dom.yours.style.display = showYours ? "block" : "none";
  const memberCount = info === null ? null : info.discordMembers;
  dom.members.style.display = community.type === "pending" ? "none" : "inline";
  writeText(dom.membersText, memberCount === null ? "Find us on " : `${COUNT.format(memberCount)} of us on `);
  const boardRows: HTMLElement[] = [];
  for (const board of myBoards) {
    let row = dom.boardRows.get(board.id);
    if (row === undefined) {
      row = { tr: h("tr"), built: board, last: textSlot(h("span")), stamp: 0 };
      buildBoardRow(row);
      dom.boardRows.set(board.id, row);
    } else if (row.built !== board) {
      row.built = board;
      buildBoardRow(row);
    }
    row.stamp = dom.stamp;
    writeText(row.last, lastSubmissionText(board, now));
    boardRows.push(row.tr);
  }
  placeChildren(dom.boardBody, boardRows);

  // Learn: the next lectures on Discord.
  const lectureRows: HTMLElement[] = [];
  if (info !== null) {
    for (const lecture of info.upcoming) {
      if ((lecture.end ?? lecture.start) < now || lectureRows.length === UPCOMING_SHOWN) continue;
      let row = dom.lectureRows.get(lecture.id);
      if (row === undefined) {
        row = { li: h("li", "home-list-row"), built: lecture, stamp: 0 };
        buildLectureRow(row);
        dom.lectureRows.set(lecture.id, row);
      } else if (row.built !== lecture) {
        row.built = lecture;
        buildLectureRow(row);
      }
      row.stamp = dom.stamp;
      lectureRows.push(row.li);
    }
  }
  placeChildren(dom.upcoming, lectureRows);
  dom.upcoming.style.display = lectureRows.length > 0 ? "block" : "none";
  writeText(
    dom.learnQuiet,
    community.type === "error"
      ? "Couldn't load the lecture schedule. It's also on Discord."
      : info !== null && lectureRows.length === 0
        ? "No lectures scheduled right now. New ones are announced on Discord."
        : "",
  );
  const subscriberCount = info === null ? null : info.youtubeSubscribers;
  writeText(dom.subscribers, subscriberCount === null ? "" : ` (${COUNT.format(subscriberCount)} subscribers)`);
  const lectureCount = info === null ? null : info.lectureCount;
  writeText(dom.allLectures, lectureCount === null ? "All lectures" : `All ${lectureCount} lectures`);

  // Compete.
  const gpus = view === null ? [] : view.gpus;
  writeText(dom.competeLead, `Write a kernel, get it benchmarked on ${gpus.length > 0 ? formatList(gpus) : "real GPUs"}, see where you rank.`);
  const practice = view === null ? [] : view.practice;
  writeInline(dom.practice, practice, (root) => buildPractice(root, practice));
  const past = view === null ? [] : view.past.slice(0, PAST_SHOWN);
  writeInline(dom.past, boardsOf(past), (root) => buildPast(root, past));
  writeText(dom.competeQuiet, summaries.type === "error" ? "Couldn't load the competitions right now." : "");
  writeText(dom.allBoards, view === null ? "All leaderboards" : `All ${view.boardCount} leaderboards`);

  // Recently: once both of its live sources have answered (or failed), so rows don't reshuffle.
  const settled = summaries.type !== "pending" && community.type !== "pending";
  const items = settled ? recentItems(info === null ? [] : info.recentLectures, view === null ? [] : view.all, dom.hackathons, now, RECENT_SHOWN) : [];
  const recentRows: HTMLElement[] = [];
  for (const item of items) {
    const key = recentKey(item);
    let row = dom.recentRows.get(key);
    if (row === undefined) {
      row = { li: h("li", "home-list-row"), built: item, time: textSlot(h("span")), stamp: 0 };
      buildRecentRow(row);
      dom.recentRows.set(key, row);
    } else if (!sameRecent(row.built, item)) {
      row.built = item;
      buildRecentRow(row);
    }
    row.stamp = dom.stamp;
    writeText(row.time, formatTimeAgo(item.at, now));
    recentRows.push(row.li);
  }
  placeChildren(dom.recent, recentRows);
  dom.recent.style.display = recentRows.length > 0 ? "block" : "none";
  writeText(dom.recentQuiet, settled && recentRows.length === 0 ? "Nothing yet." : "");

  for (const quietSlot of [dom.learnQuiet, dom.competeQuiet, dom.recentQuiet]) quietSlot.node.style.display = quietSlot.text === "" ? "none" : "block";
  for (const [id, row] of dom.boardRows) if (row.stamp !== dom.stamp) dom.boardRows.delete(id);
  for (const [id, row] of dom.lectureRows) if (row.stamp !== dom.stamp) dom.lectureRows.delete(id);
  for (const [key, row] of dom.recentRows) if (row.stamp !== dom.stamp) dom.recentRows.delete(key);

  const dialog = renderFirstSubmission(page.firstSubmissionOpen, fx);
  if (dialog.parentNode !== dom.root) dom.root.append(dialog);
  fx.wakeAt = Math.min(fx.wakeAt, now + TICK_MS);
  return dom.root;
}
