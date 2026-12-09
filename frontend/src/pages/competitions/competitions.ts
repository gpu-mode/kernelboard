// Competitions (/competitions; the old /home redirects here): active, beginner and private
// competitions as cards, the completed competitions archive with search, a completed
// competition's cards (?competition=), and the first-submission CLI guide.
import { fetchLeaderboardSummaries, type LeaderboardSummary } from "../../api/api";
import { h, icon, textSlot, writeText, type TextSlot } from "../../dom";
import { formatDate, formatMonthYear } from "../../lib/date/format";
import { getTimeLeft, shouldHideTimeRemaining } from "../../lib/date/utils";
import { getMedal } from "../../lib/medals";
import { toColor } from "../../lib/utils/color";
import { formatMicroseconds } from "../../lib/utils/ranking";
import { scheduleRender } from "../../loop";
import { needsLoad, settle, settledRemote } from "../../remote";
import { encode, type Route } from "../../route";
import type { Effects, Frame, FrameEvents, Nav, PageState, State } from "../../state";
import { errorAlertNode, externalButton, loadingNode, sectionHeader } from "../../ui";
import { groupLeaderboards, splitSections, type CompetitionGroup } from "./groups";
import { closeFirstSubmission, firstSubmissionCloseRequested, renderFirstSubmission } from "./firstSubmission";

export type CompetitionsRoute = Extract<Route, { type: "competitions" }>;
type CompetitionsPage = Extract<PageState, { type: "competitions" }>;

/** Invariant: on the competitions route, st.page is this page's state (pageStateFor in app.ts). */
export function competitionsPageState(page: PageState): CompetitionsPage {
  if (page.type !== "competitions") throw new Error(`competitions: page state is ${page.type}`);
  return page;
}

export function initialCompetitionsPage(): CompetitionsPage {
  return { type: "competitions", firstSubmissionOpen: false, focusPending: false };
}

// The spinner only appears if the summaries take longer than this; fast loads go straight
// from blank to content.
const LOADING_GRACE_MS = 200;

function leaderboardCount(count: number): string {
  return `${count} leaderboard${count === 1 ? "" : "s"}`;
}

// ---------------------------------------------------------------------------------------------
// What the page shows, derived each frame from the summaries slot, the route and the clock.
// ---------------------------------------------------------------------------------------------

type Status =
  | { type: "blank" } // not requested yet, or still inside the grace period
  | { type: "loading"; seed: number }
  | { type: "error"; status: number; message: string }
  | { type: "loaded"; leaderboards: LeaderboardSummary[] };

function summariesStatus(st: State, wallNow: number): Status {
  const slot = st.data.summaries;
  switch (slot.type) {
    case "idle":
      return { type: "blank" };
    case "loading":
      return wallNow - slot.since < LOADING_GRACE_MS ? { type: "blank" } : { type: "loading", seed: slot.since };
    case "error":
      return { type: "error", status: slot.status, message: slot.message };
    case "loaded":
      return { type: "loaded", leaderboards: slot.data.leaderboards };
  }
}

function matchesSearch(group: CompetitionGroup, query: string): boolean {
  if (group.title.toLowerCase().includes(query)) return true;
  for (const lb of group.leaderboards) if (lb.name.toLowerCase().includes(query)) return true;
  return false;
}

// ---------------------------------------------------------------------------------------------
// domCache
// ---------------------------------------------------------------------------------------------

// A competition card. The <a> survives data refreshes (it can hold focus); its contents are
// rebuilt when the summary or the variant changes. Per-frame props: status and time left.
type CardDom = {
  a: HTMLAnchorElement;
  summary: LeaderboardSummary; // built from
  expired: boolean; // built as the completed-competition variant
  status: HTMLSpanElement;
  statusText: TextSlot;
  timeRow: HTMLDivElement | null; // null in the expired variant
  timeLeft: TextSlot | null;
  stamp: number; // last frame it was placed
};

type RowDom = {
  li: HTMLLIElement;
  a: HTMLAnchorElement;
  group: CompetitionGroup; // built from
  stamp: number;
};

type SectionDom = { root: HTMLElement; count: TextSlot; grid: HTMLDivElement };

// A loading/error chunk: tiny, rebuilt whenever what it shows changes.
type StatusDom = { root: HTMLDivElement; shown: Status };

type CompetitionsDom = {
  root: HTMLDivElement; // cache lifetime: app (built on the first competitions frame)
  overview: HTMLDivElement;
  overviewStatus: StatusDom;
  empty: HTMLParagraphElement;
  sections: { active: SectionDom; beginner: SectionDom; private: SectionDom };
  openButtons: HTMLButtonElement[]; // "Make your first submission"
  archive: HTMLElement;
  archiveCount: TextSlot;
  search: HTMLInputElement;
  archiveList: HTMLUListElement;
  archiveEmpty: HTMLParagraphElement;
  competition: HTMLDivElement;
  competitionStatus: StatusDom;
  back: HTMLAnchorElement;
  competitionTitle: HTMLHeadingElement;
  competitionTitleText: TextSlot;
  competitionSub: TextSlot;
  competitionGrid: HTMLDivElement;
  cards: Map<number, CardDom>; // cache lifetime: while placed in a visible grid each frame
  rows: Map<string, RowDom>; // cache lifetime: while listed in the visible archive each frame
  stamp: number; // frame counter for the two maps' eviction
};

let domCache: CompetitionsDom | null = null;

function cardSection(title: string, description: string | null, actions: HTMLElement[]): SectionDom {
  const root = h("section", "page-section");
  const header = sectionHeader(title, description, actions);
  const grid = h("div", "tile-grid");
  root.append(header.root, grid);
  return { root, count: header.count, grid };
}

function openGuideButton(contained: boolean): HTMLButtonElement {
  const button = h("button", contained ? "button button-contained button-small" : "button button-outlined button-small");
  button.type = "button";
  if (contained) button.append(icon("terminal", "icon-18 button-start-icon"));
  button.append("Make your first submission");
  return button;
}

function statusDom(): StatusDom {
  return { root: h("div", "competitions-status"), shown: { type: "blank" } };
}

function buildCompetitionsDom(): CompetitionsDom {
  const root = h("div", "container competitions");

  const overview = h("div");
  const intro = h("div", "page-header");
  intro.append(
    h("h1", "page-title", "Competitions"),
    h("p", "page-lede", "GPU kernel competitions. Submit a kernel, get benchmarked on real hardware, and climb the rankings."),
  );
  const overviewStatus = statusDom();
  const empty = h("p", "text-secondary", "No active leaderboards found.");

  const activeOpen = openGuideButton(false);
  const beginnerOpen = openGuideButton(true);
  const sections = {
    active: cardSection("Active Competitions", null, [activeOpen]),
    beginner: cardSection("Getting Started", "New to GPU programming? Start here.", [
      externalButton("Resources", "https://github.com/gpu-mode/resource-stream"),
      externalButton("Lectures", "https://www.youtube.com/@GPUMODE/videos"),
      beginnerOpen,
    ]),
    private: cardSection("Private Competitions", "Invite-only competitions with dedicated leaderboard pages.", []),
  };

  const search = h("input", "field-input");
  search.type = "search";
  search.placeholder = "Competition or leaderboard name";
  search.setAttribute("aria-label", "Search completed competitions");
  search.autocomplete = "off";
  const field = h("label", "field");
  const outline = h("span", "field-outline");
  outline.append(h("span", "field-label", "Search completed competitions"));
  field.append(icon("search", "icon-20 field-icon"), search, outline);

  const archive = h("section", "competitions-archive");
  archive.id = "completed-competitions";
  archive.tabIndex = -1;
  const archiveHeader = sectionHeader("Completed Competitions", "Browse past competitions and their leaderboard results.", [field]);
  const archiveList = h("ul", "list");
  const archiveEmpty = h("p", "text-secondary", "No completed competitions match your search.");
  archiveEmpty.setAttribute("role", "status");
  archive.append(archiveHeader.root, archiveList, archiveEmpty);

  overview.append(intro, overviewStatus.root, empty, sections.active.root, sections.beginner.root, sections.private.root, archive);

  const competition = h("div");
  const competitionStatus = statusDom();
  const back = h("a", "button button-text button-small competition-back");
  back.append(icon("arrowBack", "icon-18 button-start-icon"), "All completed competitions");
  const competitionTitle = h("h1", "page-title competition-title");
  competitionTitle.tabIndex = -1;
  const competitionSub = h("p", "competition-sub");
  const competitionGrid = h("div", "tile-grid");
  competition.append(competitionStatus.root, back, competitionTitle, competitionSub, competitionGrid);

  root.append(overview, competition);
  return {
    root,
    overview,
    overviewStatus,
    empty,
    sections,
    openButtons: [activeOpen, beginnerOpen],
    archive,
    archiveCount: archiveHeader.count,
    search,
    archiveList,
    archiveEmpty,
    competition,
    competitionStatus,
    back,
    competitionTitle,
    competitionTitleText: textSlot(competitionTitle),
    competitionSub: textSlot(competitionSub),
    competitionGrid,
    cards: new Map(),
    rows: new Map(),
    stamp: 0,
  };
}

function competitionsDom(): CompetitionsDom {
  domCache ??= buildCompetitionsDom();
  return domCache;
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------

// A failed summaries load with one of these statuses shows the matching error page, as the
// React page did (useApi's redirect map). Other statuses stay here and show the alert.
function errorPageFor(status: number): Route | null {
  switch (status) {
    case 401:
      return { type: "error", code: 401 };
    case 404:
      return { type: "notFound", path: "/404" };
    case 0:
    case 500:
      return { type: "error", code: 500 };
    default:
      return null;
  }
}

/**
 * Opens/closes the guide, turns archive search typing into a history replace, and sends a
 * failed load to its error page (a settled fetch is input too).
 */
export function competitionsInput(st: State, page: CompetitionsPage, route: CompetitionsRoute, ev: FrameEvents): Nav | null {
  const dom = competitionsDom();
  for (const click of ev.clicks) {
    const target = click.target instanceof Element ? click.target : null;
    if (target === null) continue;
    for (const button of dom.openButtons) if (button.contains(target)) page.firstSubmissionOpen = true;
  }
  if (firstSubmissionCloseRequested(ev)) page.firstSubmissionOpen = false;

  let nav: Nav | null = null;
  for (const input of ev.inputs) {
    if (input.target !== dom.search) continue;
    nav = { route: { ...route, archiveSearch: dom.search.value }, history: "replace" };
  }

  const slot = st.data.summaries;
  const errorPage = slot.type === "error" ? errorPageFor(slot.status) : null;
  if (errorPage !== null) {
    // Coming back to /competitions should try again rather than bounce to the error page.
    st.data.summaries = { type: "idle" };
    nav = { route: errorPage, history: "push" };
  }
  return nav;
}

/** The page is leaving the screen (its root is about to be detached). */
export function leaveCompetitions(): void {
  closeFirstSubmission();
}

// ---------------------------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------------------------

type SummariesFlags = { useBeta: boolean; forceRefresh: boolean };

/**
 * Starts the summaries load unless the slot already holds this request. The home page shares
 * the slot (the plain, unflagged request), so going between the two pages shows it at once.
 */
export function summariesKey(flags: SummariesFlags): string {
  return `use_beta=${flags.useBeta} force_refresh=${flags.forceRefresh}`;
}

export function loadSummaries(st: State, flags: SummariesFlags, frame: Frame, fx: Effects): void {
  const key = summariesKey(flags);
  if (!needsLoad(st.data.summaries, key)) return;
  st.data.summaries = { type: "loading", key, since: frame.wallNow };
  fx.run.push(() => {
    void settle(fetchLeaderboardSummaries(flags.useBeta, flags.forceRefresh)).then((result) => {
      const slot = st.data.summaries;
      if (slot.type === "loading" && slot.key === key) st.data.summaries = settledRemote(key, result);
      scheduleRender();
    });
  });
}

function writeStatus(dom: StatusDom, status: Status): void {
  const shown = dom.shown;
  const same =
    shown.type === status.type &&
    (status.type !== "loading" || (shown.type === "loading" && shown.seed === status.seed)) &&
    (status.type !== "error" || (shown.type === "error" && shown.status === status.status && shown.message === status.message));
  if (!same) {
    dom.root.textContent = "";
    switch (status.type) {
      case "loading":
        dom.root.append(loadingNode(status.seed));
        break;
      case "error":
        dom.root.append(errorAlertNode(status.status, status.message));
        break;
      case "blank":
      case "loaded":
        break;
    }
    dom.shown = status;
  }
  dom.root.style.display = status.type === "loading" || status.type === "error" ? "block" : "none";
}

function statusLabel(status: "live" | "open" | "ended"): string {
  switch (status) {
    case "live":
      return "Live";
    case "open":
      return "Open";
    case "ended":
      return "Ended";
  }
}

function buildCardContents(card: CardDom): void {
  const { a, summary, expired } = card;
  a.textContent = "";
  const head = h("div", "tile-head");
  const titleRow = h("div", "tile-title-row");
  const square = h("span", "color-square");
  square.style.backgroundColor = toColor(summary.name);
  square.setAttribute("aria-hidden", "true");
  const status = h("span", "status-label");
  const dot = h("span", "status-dot");
  dot.setAttribute("aria-hidden", "true");
  const statusText = h("span");
  status.append(dot, statusText);
  // The label sits in a block wrapper on a body-height line box, as the React card did; that
  // line box, not the 22px label, sets the row height.
  const statusSlot = h("div", "tile-status");
  statusSlot.append(status);
  titleRow.append(square, h("h3", "tile-title", summary.name), statusSlot);
  head.append(titleRow, h("div", "tile-meta", summary.gpu_types.join(", ")));

  const deadline = new Date(summary.deadline);
  const deadlineText = Number.isNaN(deadline.getTime()) ? null : formatDate(deadline);
  card.status = status;
  card.statusText = textSlot(statusText);
  card.timeRow = null;
  card.timeLeft = null;
  if (expired) {
    if (deadlineText !== null) head.append(h("p", "tile-deadline", deadlineText));
  } else {
    const timeRow = h("div", "tile-time");
    const timeLeft = h("span", "tile-time-left");
    timeRow.append(timeLeft);
    if (deadlineText !== null) {
      const ends = h("span", "tile-deadline");
      ends.append("· ends ", deadlineText);
      timeRow.append(ends);
    }
    head.append(timeRow);
    card.timeRow = timeRow;
    card.timeLeft = textSlot(timeLeft);
  }
  a.append(head);

  const topUsers = summary.top_users ?? [];
  if (topUsers.length > 0) {
    const podium = h("div", "tile-podium");
    const podiumHead = h("div", "tile-podium-head");
    podiumHead.append(h("span", "overline", "Top"), h("span", "gpu-chip", summary.priority_gpu_type));
    podium.append(podiumHead);
    for (const user of topUsers) {
      const row = h("div", "tile-podium-row");
      const medal = getMedal(user.rank);
      const rank = h("span", `rank-badge rank-${user.rank === 1 ? "gold" : user.rank === 2 ? "silver" : user.rank === 3 ? "bronze" : "plain"}`, String(user.rank));
      if (medal !== null) rank.title = medal.label;
      // A non-breaking space keeps the row's height when the name is empty.
      const name = h("span", user.rank === 1 ? "tile-user tile-user-first" : "tile-user", user.user_name === "" ? "\u00a0" : user.user_name);
      row.append(rank, name, h("span", "tile-score", formatMicroseconds(user.score)));
      podium.append(row);
    }
    a.append(podium);
  }
}

/** JIT-creates, updates and orders the cards of one grid. Cards not placed this frame get evicted. */
function placeCards(dom: CompetitionsDom, grid: HTMLDivElement, leaderboards: LeaderboardSummary[], expired: boolean, now: number): void {
  for (let i = 0; i < leaderboards.length; i++) {
    const summary = leaderboards[i]!;
    let card = dom.cards.get(summary.id);
    if (card === undefined) {
      const a = h("a", "tile");
      a.href = `/leaderboard/${summary.id}`;
      card = { a, summary, expired, status: h("span"), statusText: textSlot(h("span")), timeRow: null, timeLeft: null, stamp: 0 };
      buildCardContents(card);
      dom.cards.set(summary.id, card);
    } else if (card.summary !== summary || card.expired !== expired) {
      card.summary = summary;
      card.expired = expired;
      buildCardContents(card);
    }
    card.stamp = dom.stamp;

    // Per frame: the status word and the countdown move with the clock.
    const alwaysOpen = shouldHideTimeRemaining(summary.deadline, now);
    const status = expired ? "ended" : alwaysOpen ? "open" : "live";
    card.status.className = status === "ended" ? "status-label status-label-ended" : "status-label";
    writeText(card.statusText, statusLabel(status));
    if (card.timeRow !== null && card.timeLeft !== null) {
      card.timeRow.style.display = alwaysOpen ? "none" : "flex";
      writeText(card.timeLeft, getTimeLeft(summary.deadline, now));
    }

    // Re-appending a focused node drops focus, so only move what is out of place.
    if (grid.children[i] !== card.a) grid.insertBefore(card.a, grid.children[i] ?? null);
  }
  while (grid.children.length > leaderboards.length) grid.lastElementChild!.remove();
}

function sameGroup(a: CompetitionGroup, b: CompetitionGroup): boolean {
  if (a.title !== b.title || a.latestDeadline !== b.latestDeadline || a.leaderboards.length !== b.leaderboards.length) return false;
  for (let i = 0; i < a.leaderboards.length; i++) if (a.leaderboards[i] !== b.leaderboards[i]) return false;
  return true;
}

function buildRowContents(row: RowDom): void {
  const { a, group } = row;
  a.textContent = "";
  const title = h("div", "archive-row-title");
  const line = h("div", "archive-row-line");
  const square = h("span", "color-square");
  square.style.backgroundColor = toColor(group.id);
  square.setAttribute("aria-hidden", "true");
  line.append(square, h("h3", "list-row-title", group.title));
  title.append(line);
  // A fallback group is titled after its only board; don't repeat the name.
  const memberNames: string[] = [];
  for (const lb of group.leaderboards) if (lb.name !== group.title) memberNames.push(lb.name);
  if (memberNames.length > 0) title.append(h("div", "archive-row-members", memberNames.join("  ")));
  const ended = Number.isFinite(Date.parse(group.latestDeadline)) ? `Ended ${formatMonthYear(new Date(group.latestDeadline))}` : "Completed";
  a.append(
    title,
    h("span", "archive-row-count", leaderboardCount(group.leaderboards.length)),
    h("span", "archive-row-ended", ended),
    icon("chevronRight", "icon-20 list-row-arrow"),
  );
}

function placeRows(dom: CompetitionsDom, groups: CompetitionGroup[], route: CompetitionsRoute): void {
  const list = dom.archiveList;
  for (let i = 0; i < groups.length; i++) {
    const group = groups[i]!;
    let row = dom.rows.get(group.id);
    if (row === undefined) {
      const li = h("li", "list-item");
      const a = h("a", "list-row archive-row");
      li.append(a);
      row = { li, a, group, stamp: 0 };
      buildRowContents(row);
      dom.rows.set(group.id, row);
    } else if (!sameGroup(row.group, group)) {
      row.group = group;
      buildRowContents(row);
    }
    row.stamp = dom.stamp;
    // The link keeps the visitor's flags and search, so "back" returns to the same list.
    row.a.setAttribute("href", encode({ ...route, competition: group.id, anchor: null }));
    if (list.children[i] !== row.li) list.insertBefore(row.li, list.children[i] ?? null);
  }
  while (list.children.length > groups.length) list.lastElementChild!.remove();
}

function evictUnplaced(dom: CompetitionsDom): void {
  for (const [id, card] of dom.cards) {
    if (card.stamp === dom.stamp) continue;
    card.a.remove();
    dom.cards.delete(id);
  }
  for (const [id, row] of dom.rows) {
    if (row.stamp === dom.stamp) continue;
    row.li.remove();
    dom.rows.delete(id);
  }
}

function writeSection(dom: CompetitionsDom, section: SectionDom, leaderboards: LeaderboardSummary[], now: number): void {
  section.root.style.display = leaderboards.length > 0 ? "block" : "none";
  writeText(section.count, String(leaderboards.length));
  placeCards(dom, section.grid, leaderboards, false, now);
}

/** Commits page data needs and projects the page. Returns the page root to mount in <main>. */
export function renderCompetitions(st: State, page: CompetitionsPage, route: CompetitionsRoute, frame: Frame, fx: Effects): HTMLElement {
  // Commit: data the page needs, and whether a navigation here should move focus once the
  // content is in (the competition heading, or the archive for #completed-competitions).
  loadSummaries(st, route, frame, fx);
  const history = frame.nav?.history ?? null;
  if (history === "push" || history === "boot") page.focusPending = route.competition !== null || route.anchor !== null;

  const dom = competitionsDom();
  const now = frame.wallNow;
  const status = summariesStatus(st, now);
  const slot = st.data.summaries;
  if (slot.type === "loading") fx.wakeAt = Math.min(fx.wakeAt, slot.since + LOADING_GRACE_MS);
  const leaderboards = status.type === "loaded" ? status.leaderboards : [];
  const sections = splitSections(leaderboards, now);
  const groups = groupLeaderboards(sections.completed);
  dom.stamp++;

  const showCompetition = route.competition !== null;
  dom.overview.style.display = showCompetition ? "none" : "block";
  dom.competition.style.display = showCompetition ? "block" : "none";

  if (showCompetition) {
    writeStatus(dom.competitionStatus, status);
    const loaded = status.type === "loaded";
    const selected = groups.find((group) => group.id === route.competition) ?? null;
    dom.back.style.display = loaded ? "inline-flex" : "none";
    dom.back.setAttribute("href", encode({ ...route, competition: null, anchor: "completed-competitions" }));
    dom.competitionTitle.style.display = loaded ? "block" : "none";
    writeText(dom.competitionTitleText, selected === null ? "Competition not found" : selected.title);
    dom.competitionSub.node.style.display = loaded ? "block" : "none";
    writeText(
      dom.competitionSub,
      selected === null
        ? "This competition has no completed leaderboards available. Browse all completed competitions to find results."
        : `${leaderboardCount(selected.leaderboards.length)} · Completed results`,
    );
    placeCards(dom, dom.competitionGrid, selected === null ? [] : selected.leaderboards, true, now);
    if (loaded && page.focusPending) {
      fx.focus = dom.competitionTitle;
      page.focusPending = false;
    }
  } else {
    writeStatus(dom.overviewStatus, status);
    const loaded = status.type === "loaded";
    dom.empty.style.display = loaded && leaderboards.length === 0 ? "block" : "none";
    writeSection(dom, dom.sections.active, sections.active, now);
    writeSection(dom, dom.sections.beginner, sections.beginner, now);
    writeSection(dom, dom.sections.private, sections.private, now);

    const query = route.archiveSearch.trim().toLowerCase();
    const matches: CompetitionGroup[] = [];
    for (const group of groups) if (matchesSearch(group, query)) matches.push(group);
    dom.archive.style.display = groups.length > 0 ? "block" : "none";
    writeText(dom.archiveCount, String(groups.length));
    // Same-value input.value writes are harmless (no caret or selection reset).
    dom.search.value = route.archiveSearch;
    dom.archiveList.style.display = matches.length > 0 ? "block" : "none";
    dom.archiveEmpty.style.display = matches.length === 0 ? "block" : "none";
    placeRows(dom, matches, route);
    // Countdowns tick, and boards move to the archive when their deadline passes.
    if (sections.active.length + sections.beginner.length + sections.private.length > 0) {
      fx.wakeAt = Math.min(fx.wakeAt, now + 1000);
    }
    if (loaded && page.focusPending) {
      fx.focus = dom.archive;
      page.focusPending = false;
    }
  }
  evictUnplaced(dom);

  const dialog = renderFirstSubmission(page.firstSubmissionOpen, fx);
  if (dialog.parentNode !== dom.root) dom.root.append(dialog);
  return dom.root;
}
