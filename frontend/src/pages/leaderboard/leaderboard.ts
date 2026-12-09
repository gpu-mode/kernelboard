// Leaderboard (/leaderboard/:id?tab=): the header (status, deadline, name, GPUs, the CLI
// guide), Description and Benchmark Shapes, and three tabs: Rankings (GPU tables + the
// Performance Trend card), Starter Code, and Submission History. Any ranking, history row or
// chart point opens the code sidebar.
import { fetchCodes, fetchLeaderBoard, type LeaderboardDetail } from "../../api/api";
import { h, icon, textSlot, writeText, type TextSlot } from "../../dom";
import { isExpired, shouldHideTimeRemaining, toDateLocal } from "../../lib/date/utils";
import { scheduleRender } from "../../loop";
import { loadMarkdown, markdownModule } from "../../markdown/lazyMarkdown";
import { needsLoad, settle, settledRemote } from "../../remote";
import { encode, type LeaderboardTab, type Route } from "../../route";
import type { Effects, Frame, FrameEvents, Nav, PageState, State } from "../../state";
import { errorAlertNode, loadingNode } from "../../ui";
import { closeFirstSubmission, firstSubmissionCloseRequested, renderFirstSubmission } from "../competitions/firstSubmission";
import { codeView, copyToClipboard, renderCodeView, type CodeViewDom } from "./codeView";
import { historyDialogOpen, historyInput, leaveHistory, loadHistory, renderHistory, type Viewer } from "./history";
import { rankingsDom, rankingsInput, renderRankings, type RankingsDom } from "./rankings";
import { renderSidebar, SIDEBAR_DEFAULT_PX, sidebarCode, sidebarCodeScrollTop, sidebarInput } from "./sidebar";
import type { NavigationItem, SelectedSubmission } from "./submissionTypes";
import { initialTrendState, leaveTrendChart, renderTrendChart, trendInput, type TrendInputs } from "./trendChart";

export type LeaderboardRoute = Extract<Route, { type: "leaderboard" }>;
type LeaderboardPage = Extract<PageState, { type: "leaderboard" }>;

/** Invariant: on a leaderboard route, st.page is that board's state (pageStateFor in app.ts). */
export function leaderboardPageState(page: PageState): LeaderboardPage {
  if (page.type !== "leaderboard") throw new Error(`leaderboard: page state is ${page.type}`);
  return page;
}

export function initialLeaderboardPage(id: string): LeaderboardPage {
  return {
    type: "leaderboard",
    id,
    firstSubmissionOpen: false,
    collapsedGpus: [],
    sidebar: null,
    sidebarWidth: SIDEBAR_DEFAULT_PX,
    resizing: null,
    history: { page: 1, seq: 0, requestedAt: null },
    openRuns: [],
    report: null,
    copyRequest: null,
    tabScroll: 0,
    copiedUntil: { starter: 0, sidebar: 0 },
    trend: null,
  };
}

const TABS: { tab: LeaderboardTab; label: string }[] = [
  { tab: "rankings", label: "Rankings" },
  { tab: "reference", label: "Starter Code" },
  { tab: "submission", label: "Submission History" },
];

// Same as home: a fast load goes from blank to content without a spinner flash.
const LOADING_GRACE_MS = 200;
const COPIED_MS = 1500;
const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------------------------------------
// DOM reads (frame start, before any write)
// ---------------------------------------------------------------------------------------------

export type LeaderboardReads = {
  viewportWidth: number; // body.clientWidth: the room beside a classic scrollbar
  viewportHeight: number;
  codeScrollTop: number; // the sidebar's code scroller
  tabs: { left: number; max: number; width: number }; // the tab strip's scroll (narrow screens)
};

/** Browser state this page follows: inner scroll positions and the viewport. Cheap when unmounted. */
export function readLeaderboard(): LeaderboardReads {
  const strip = domCache?.tabStrip ?? null;
  return {
    viewportWidth: document.body.clientWidth,
    viewportHeight: document.documentElement.clientHeight,
    codeScrollTop: sidebarCodeScrollTop(),
    tabs: strip === null ? { left: 0, max: 0, width: 0 } : { left: strip.scrollLeft, max: strip.scrollWidth - strip.clientWidth, width: strip.clientWidth },
  };
}

// ---------------------------------------------------------------------------------------------
// What the page shows, derived each frame
// ---------------------------------------------------------------------------------------------

function signedInViewer(st: State): Viewer | null {
  const me = st.data.me;
  return me.type === "loaded" && me.data.authenticated ? me.data.user : null;
}

function isAdmin(st: State): boolean {
  const me = st.data.me;
  return me.type === "loaded" && me.data.user.is_admin;
}

/** The board for this route, once loaded. */
function loadedBoard(st: State, id: string): LeaderboardDetail | null {
  const slot = st.data.leaderboard;
  return slot.type === "loaded" && slot.key === id ? slot.data : null;
}

// The chart starts on the GPU with the most ranked users.
function defaultGpuType(rankings: LeaderboardDetail["rankings"]): string | null {
  let best: string | null = null;
  let bestCount = -1;
  for (const [gpu, entries] of Object.entries(rankings)) {
    if (entries.length > bestCount) {
      best = gpu;
      bestCount = entries.length;
    }
  }
  return best;
}

function trendInputs(id: string, board: LeaderboardDetail, expired: boolean): TrendInputs {
  return { leaderboardId: id, closed: expired, rankings: board.rankings, defaultGpuType: defaultGpuType(board.rankings) };
}

/**
 * Whose code the server would send: it sends code only to a logged-in viewer, so a code slot
 * is valid for the viewer it was fetched for. null: /api/me hasn't answered yet.
 */
function codeViewerKey(st: State): string | null {
  const me = st.data.me;
  switch (me.type) {
    case "idle":
    case "loading":
      return null;
    case "error":
      return "anonymous";
    case "loaded":
      return me.data.authenticated ? `user ${me.data.user.identity ?? ""}` : "anonymous";
  }
}

type Status =
  | { type: "blank" }
  | { type: "loading"; seed: number }
  | { type: "error"; status: number; message: string }
  | { type: "loaded"; board: LeaderboardDetail };

function boardStatus(st: State, id: string, wallNow: number): Status {
  const slot = st.data.leaderboard;
  switch (slot.type) {
    case "idle":
      return { type: "blank" };
    case "loading":
      return wallNow - slot.since < LOADING_GRACE_MS ? { type: "blank" } : { type: "loading", seed: slot.since };
    case "error":
      return { type: "error", status: slot.status, message: slot.message };
    case "loaded":
      return slot.key === id ? { type: "loaded", board: slot.data } : { type: "blank" };
  }
}

// ---------------------------------------------------------------------------------------------
// domCache
// ---------------------------------------------------------------------------------------------

type StatusDom = { root: HTMLDivElement; shown: Status };

type TabDom = { tab: LeaderboardTab; button: HTMLButtonElement; panel: HTMLDivElement };

type LeaderboardDom = {
  root: HTMLDivElement; // cache lifetime: app (built on the first leaderboard frame)
  status: StatusDom;
  content: HTMLDivElement;
  board: LeaderboardDetail | null; // what the header chips and benchmarks were built from
  statusLabel: HTMLSpanElement;
  statusText: TextSlot;
  deadline: TextSlot;
  title: TextSlot;
  gpus: HTMLUListElement;
  headerOpen: HTMLButtonElement; // "Make your first submission"
  description: HTMLDivElement;
  descriptionShown: string | null; // the source last rendered (null: not rendered yet)
  descriptionHighlighted: boolean; // rendered as markdown (else plain text while it loads)
  benchmarks: HTMLDetailsElement;
  benchmarkCount: TextSlot;
  benchmarkList: HTMLUListElement;
  tabStrip: HTMLDivElement;
  tabLeft: HTMLButtonElement;
  tabRight: HTMLButtonElement;
  tabs: TabDom[];
  tabInView: LeaderboardTab | null; // the selected tab we last scrolled the strip to
  rankings: RankingsDom;
  starterCode: CodeViewDom;
  starterEmpty: HTMLParagraphElement;
};

let domCache: LeaderboardDom | null = null;

function disclosure(label: string, nested: boolean): { details: HTMLDetailsElement; summary: HTMLElement } {
  const details = h("details", nested ? "lb-disclosure lb-disclosure-nested" : "lb-disclosure");
  const summary = h("summary", "lb-summary");
  summary.append(icon("expandMore", "icon-20 lb-chevron"), label);
  details.append(summary);
  return { details, summary };
}

function tabArrow(name: "arrowLeft" | "arrowRight", label: string): HTMLButtonElement {
  const button = h("button", "lb-tabs-arrow");
  button.type = "button";
  button.tabIndex = -1;
  button.setAttribute("aria-label", label);
  button.append(icon(name, "icon-20"));
  return button;
}

function buildDom(): LeaderboardDom {
  const root = h("div", "lb-page");
  const container = h("div", "container");
  const status = { root: h("div", "lb-status"), shown: { type: "blank" } } satisfies StatusDom;
  const content = h("div");

  // Header
  const header = h("header", "lb-header");
  const headMain = h("div", "lb-header-main");
  const statusRow = h("div", "lb-status-row");
  const statusLabel = h("span", "status-label");
  const dot = h("span", "status-dot");
  dot.setAttribute("aria-hidden", "true");
  const statusText = h("span");
  statusLabel.append(dot, statusText);
  const deadline = h("p", "lb-deadline");
  statusRow.append(statusLabel, deadline);
  const title = h("h1", "lb-title");
  const gpus = h("ul", "lb-gpus");
  gpus.setAttribute("aria-label", "GPUs");
  headMain.append(statusRow, title, gpus);
  const headerOpen = h("button", "button button-contained lb-header-open");
  headerOpen.type = "button";
  headerOpen.append(icon("terminal", "icon-20 button-start-icon"), "Make your first submission");
  header.append(headMain, headerOpen);

  // Description and Benchmark Shapes
  const about = h("div", "lb-card lb-about");
  const descriptionBox = disclosure("Description", false);
  const aboutBody = h("div", "lb-disclosure-body");
  const description = h("div", "markdown lb-description");
  const benchmarkBox = disclosure("Benchmark Shapes", true);
  const benchmarkCount = h("span", "lb-benchmark-count");
  benchmarkBox.summary.append(benchmarkCount);
  const benchmarkList = h("ul", "lb-benchmarks");
  benchmarkBox.details.append(benchmarkList);
  aboutBody.append(description, benchmarkBox.details);
  descriptionBox.details.append(aboutBody);
  about.append(descriptionBox.details);

  // Tabs
  const tabsBar = h("div", "lb-tabs");
  const tabLeft = tabArrow("arrowLeft", "Scroll tabs left");
  const tabRight = tabArrow("arrowRight", "Scroll tabs right");
  const tabStrip = h("div", "lb-tabs-strip");
  tabStrip.setAttribute("role", "tablist");
  tabStrip.setAttribute("aria-label", "Leaderboard Tabs");
  tabsBar.append(tabLeft, tabStrip, tabRight);
  const tabs: TabDom[] = [];
  const panels = h("div");
  for (const { tab, label } of TABS) {
    const button = h("button", "lb-tab", label);
    button.type = "button";
    button.id = `leaderboard-tab-${tab}`;
    button.setAttribute("role", "tab");
    button.setAttribute("aria-controls", `leaderboard-tabpanel-${tab}`);
    tabStrip.append(button);
    const panel = h("div", "lb-panel");
    panel.id = `leaderboard-tabpanel-${tab}`;
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", button.id);
    panels.append(panel);
    tabs.push({ tab, button, panel });
  }

  const rankings = rankingsDom();
  const starterCard = h("div", "lb-card lb-card-padded");
  const starterCode = codeView("inline");
  const starterEmpty = h("p", "lb-starter-empty", "No starter submission is available for this problem.");
  starterCard.append(h("p", "lb-card-title", "Starter Submission"), starterCode.root, starterEmpty);
  tabs[0]!.panel.append(rankings.root);
  tabs[1]!.panel.append(starterCard);

  content.append(header, about, tabsBar, panels);
  container.append(status.root, content);
  root.append(container);
  return {
    root,
    status,
    content,
    board: null,
    statusLabel,
    statusText: textSlot(statusText),
    deadline: textSlot(deadline),
    title: textSlot(title),
    gpus,
    headerOpen,
    description,
    descriptionShown: null,
    descriptionHighlighted: false,
    benchmarks: benchmarkBox.details,
    benchmarkCount: textSlot(benchmarkCount),
    benchmarkList,
    tabStrip,
    tabLeft,
    tabRight,
    tabs,
    tabInView: null,
    rankings,
    starterCode,
    starterEmpty,
  };
}

function leaderboardDom(): LeaderboardDom {
  domCache ??= buildDom();
  return domCache;
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------

// A failed load with one of these statuses shows the matching error page, as the React page
// did (useApi's default redirect map, for the board and the history alike).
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

/** Opens the code sidebar on `list[index]`. Code that failed to load is retried on an open. */
function openSidebar(st: State, page: LeaderboardPage, submission: SelectedSubmission, list: NavigationItem[], index: number): void {
  page.sidebar = { submission, list, index };
  for (const item of list) {
    if (st.data.codes.get(item.submissionId)?.type === "error") st.data.codes.delete(item.submissionId);
  }
}

export function leaderboardInput(st: State, page: LeaderboardPage, route: LeaderboardRoute, ev: FrameEvents, reads: LeaderboardReads): Nav | null {
  const dom = leaderboardDom();
  let nav: Nav | null = null;
  // Before this frame's input closes them: an Escape that closed a dialog was the dialog's.
  const dialogWasOpen = page.firstSubmissionOpen || historyDialogOpen(page);
  for (const click of ev.clicks) {
    const target = click.target instanceof Node ? click.target : null;
    if (target === null) continue;
    if (dom.headerOpen.contains(target)) page.firstSubmissionOpen = true;
    for (const { tab, button } of dom.tabs) {
      // The tab is in the URL; switching refines this entry rather than adding one.
      if (button.contains(target)) nav = { route: { ...route, tab }, history: "replace" };
    }
    if (dom.tabLeft.contains(target)) page.tabScroll = -1;
    if (dom.tabRight.contains(target)) page.tabScroll = 1;
  }
  if (firstSubmissionCloseRequested(ev)) page.firstSubmissionOpen = false;

  const open = (submission: SelectedSubmission, list: NavigationItem[], index: number) => openSidebar(st, page, submission, list, index);
  const board = loadedBoard(st, route.id);
  if (board !== null) {
    rankingsInput(dom.rankings, page, board.rankings, ev, open);
    historyInput(st, page, signedInViewer(st), ev, open);
    if (page.trend !== null) trendInput(st, page.trend, ev, open);
  }
  for (const click of ev.clicks) {
    const target = click.target instanceof Node ? click.target : null;
    if (target !== null && dom.starterCode.copy.contains(target)) page.copyRequest = "starter";
  }
  sidebarInput(page, ev, reads.viewportWidth, dialogWasOpen || page.firstSubmissionOpen || historyDialogOpen(page));

  // A settled fetch is input too: some failures show an error page.
  const boardSlot = st.data.leaderboard;
  const boardError = boardSlot.type === "error" ? errorPageFor(boardSlot.status) : null;
  if (boardError !== null) {
    st.data.leaderboard = { type: "idle" }; // coming back should try again
    nav = { route: boardError, history: "push" };
  }
  const historySlot = st.data.submissions;
  const historyError = historySlot.type === "error" ? errorPageFor(historySlot.status) : null;
  if (historyError !== null) {
    st.data.submissions = { type: "idle" };
    nav = { route: historyError, history: "push" };
  }
  return nav;
}

/** The page is leaving the screen (its root is about to be detached). */
export function leaveLeaderboard(): void {
  // A detached scroller forgets its scroll position: bring the tab into view again on return.
  if (domCache !== null) domCache.tabInView = null;
  closeFirstSubmission();
  leaveHistory();
  leaveTrendChart();
}

// ---------------------------------------------------------------------------------------------
// Render: commit data needs, then DOM writes
// ---------------------------------------------------------------------------------------------

function loadBoard(st: State, id: string, frame: Frame, fx: Effects): void {
  if (!needsLoad(st.data.leaderboard, id)) return;
  st.data.leaderboard = { type: "loading", key: id, since: frame.wallNow };
  fx.run.push(() => {
    void settle(fetchLeaderBoard(id)).then((result) => {
      const slot = st.data.leaderboard;
      if (slot.type === "loading" && slot.key === id) st.data.leaderboard = settledRemote(id, result);
      scheduleRender();
    });
  });
}

/** The open sidebar's list: fetch, in one request, the code this viewer doesn't have yet. */
function loadCodes(st: State, page: LeaderboardPage, frame: Frame, fx: Effects): void {
  const key = codeViewerKey(st);
  if (page.sidebar === null || key === null) return;
  const codes = st.data.codes;
  // Marking every id loading also dedupes ids repeated in the list and ids already in flight,
  // so opening B before A's code arrives shows "Loading", never a login prompt.
  const ids: number[] = [];
  for (const item of page.sidebar.list) {
    const slot = codes.get(item.submissionId);
    if (slot !== undefined && slot.type !== "idle" && slot.key === key) continue;
    codes.set(item.submissionId, { type: "loading", key, since: frame.wallNow });
    ids.push(item.submissionId);
  }
  if (ids.length === 0) return;
  const boardId = page.id;
  fx.run.push(() => {
    void settle(fetchCodes(boardId, ids)).then((result) => {
      const byId = new Map<number, string>();
      if (result.ok) for (const item of result.data.results) byId.set(item.submission_id, item.code);
      for (const id of ids) {
        const slot = codes.get(id);
        if (slot?.type !== "loading" || slot.key !== key) continue;
        codes.set(id, result.ok ? { type: "loaded", key, data: byId.get(id) ?? null } : { type: "error", key, status: result.status, message: result.message });
      }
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

function benchmarkText(benchmark: Record<string, unknown>): string {
  const shown: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(benchmark)) if (key !== "seed") shown[key] = value;
  return JSON.stringify(shown);
}

/** Header chips and benchmarks: rebuilt when the board's data changes. */
function buildBoard(dom: LeaderboardDom, board: LeaderboardDetail): void {
  dom.gpus.textContent = "";
  for (const gpu of board.gpu_types) dom.gpus.append(h("li", "lb-gpu", gpu));
  dom.benchmarkList.textContent = "";
  for (const benchmark of board.benchmarks) {
    const li = h("li");
    li.append(h("code", "", benchmarkText(benchmark)));
    dom.benchmarkList.append(li);
  }
  writeText(dom.benchmarkCount, String(board.benchmarks.length));
  dom.board = board;
}

function writeDescription(dom: LeaderboardDom, description: string, fx: Effects): void {
  fx.run.push(loadMarkdown);
  const lazy = markdownModule();
  const highlighted = lazy.type === "loaded";
  if (dom.descriptionShown === description && dom.descriptionHighlighted === highlighted) return;
  if (lazy.type === "loaded") {
    dom.description.innerHTML = lazy.markdown.renderMarkdown(description);
  } else {
    // Until the markdown chunk lands (it's usually in before anyone opens the disclosure).
    dom.description.replaceChildren(h("p", "lb-description-plain", description));
  }
  dom.descriptionShown = description;
  dom.descriptionHighlighted = highlighted;
}

export function renderLeaderboard(st: State, page: LeaderboardPage, route: LeaderboardRoute, frame: Frame, fx: Effects, reads: LeaderboardReads): HTMLElement {
  const now = frame.wallNow;
  // Commit: data needs.
  loadBoard(st, route.id, frame, fx);
  const board = loadedBoard(st, route.id);
  const expired = board !== null && isExpired(board.deadline, now);
  if (board !== null && page.trend === null) page.trend = initialTrendState(trendInputs(route.id, board, expired));
  loadCodes(st, page, frame, fx);
  const viewer = signedInViewer(st);
  if (board !== null && viewer !== null && route.tab === "submission") loadHistory(st, route.id, viewer, page, frame, fx);
  const loginHref = encode({ type: "login", returnTo: route, error: null });

  const dom = leaderboardDom();
  // Clicks whose effect is a side effect.
  switch (page.copyRequest) {
    case "starter":
      if (board !== null && board.starter !== "") {
        const code = board.starter;
        fx.run.push(() => copyToClipboard(code));
        page.copiedUntil = { ...page.copiedUntil, starter: now + COPIED_MS };
      }
      break;
    case "sidebar": {
      const code = sidebarCode(st, page);
      if (code !== null) {
        fx.run.push(() => copyToClipboard(code));
        page.copiedUntil = { ...page.copiedUntil, sidebar: now + COPIED_MS };
      }
      break;
    }
    case null:
      break;
  }
  page.copyRequest = null;
  if (page.tabScroll !== 0) {
    const strip = dom.tabStrip;
    const left = page.tabScroll * reads.tabs.width;
    fx.run.push(() => strip.scrollBy({ left, behavior: "smooth" }));
    page.tabScroll = 0;
  }
  for (const until of [page.copiedUntil.starter, page.copiedUntil.sidebar]) if (until > now) fx.wakeAt = Math.min(fx.wakeAt, until);

  // DOM writes.
  const status = boardStatus(st, route.id, now);
  const slot = st.data.leaderboard;
  if (slot.type === "loading") fx.wakeAt = Math.min(fx.wakeAt, slot.since + LOADING_GRACE_MS);
  writeStatus(dom.status, status);
  dom.content.style.display = board === null ? "none" : "block";
  const sidebarOpen = page.sidebar !== null;
  dom.root.className = page.resizing === null ? "lb-page" : "lb-page lb-page-resizing";
  dom.root.style.setProperty("--lb-sidebar-w", `${page.sidebarWidth}px`);
  dom.root.style.setProperty("--lb-sidebar-cut", sidebarOpen ? `${page.sidebarWidth}px` : "0px");

  if (board !== null) {
    if (dom.board !== board) buildBoard(dom, board);
    const alwaysOpen = shouldHideTimeRemaining(board.deadline, now);
    dom.statusLabel.className = expired ? "status-label status-label-ended" : "status-label";
    writeText(dom.statusText, expired ? "Ended" : alwaysOpen ? "Open" : "Live");
    // The status label already says "Ended"; only a live deadline needs a verb.
    writeText(dom.deadline, expired ? toDateLocal(board.deadline) : `Ends ${toDateLocal(board.deadline)}`);
    writeText(dom.title, board.name);
    dom.gpus.style.display = board.gpu_types.length > 0 ? "flex" : "none";
    dom.headerOpen.style.display = expired ? "none" : "inline-flex";
    writeDescription(dom, board.description, fx);
    dom.benchmarks.style.display = board.benchmarks.length > 0 ? "block" : "none";
    // The board ends while on screen: wake then (at most a day out; timers overflow past ~24 days).
    if (!expired) fx.wakeAt = Math.min(fx.wakeAt, Date.parse(board.deadline), now + DAY_MS);

    // Tabs. The strip scrolls when it doesn't fit (CSS shows the arrows then); each arrow is on
    // while there's more that way. `max` is a layout read, so it's 0 (unknown) until a frame
    // runs after the strip is laid out: the right arrow stays on unless we've seen the end.
    for (const { tab, button, panel } of dom.tabs) {
      const selected = route.tab === tab;
      button.setAttribute("aria-selected", String(selected));
      button.tabIndex = selected ? 0 : -1;
      panel.style.display = selected ? "block" : "none";
    }
    if (dom.tabInView !== route.tab) {
      // As MUI's scrollable tabs: a newly selected tab scrolls the strip to show it whole.
      // Positions are layout reads, so they happen here, after this frame's writes.
      const strip = dom.tabStrip;
      const selected = dom.tabs.find((t) => t.tab === route.tab)!.button;
      fx.run.push(() => {
        const start = selected.offsetLeft;
        const end = start + selected.offsetWidth;
        if (start < strip.scrollLeft) strip.scrollLeft = start;
        else if (end > strip.scrollLeft + strip.clientWidth) strip.scrollLeft = end - strip.clientWidth;
      });
      dom.tabInView = route.tab;
    }
    const { left, max } = reads.tabs;
    dom.tabLeft.className = left > 1 ? "lb-tabs-arrow lb-tabs-arrow-on" : "lb-tabs-arrow lb-tabs-arrow-off";
    dom.tabRight.className = max > 0 && left >= max - 1 ? "lb-tabs-arrow lb-tabs-arrow-off" : "lb-tabs-arrow lb-tabs-arrow-on";

    switch (route.tab) {
      case "rankings": {
        const view = { canOpenCode: expired || isAdmin(st), isAdmin: isAdmin(st), expired };
        const hasRankings = renderRankings(dom.rankings, page, board.rankings, view);
        if (hasRankings && page.trend !== null) {
          const chart = renderTrendChart(st, page.trend, trendInputs(route.id, board, expired), frame, fx);
          if (chart.parentNode !== dom.rankings.trendSlot) dom.rankings.trendSlot.replaceChildren(chart);
        }
        break;
      }
      case "reference": {
        const hasStarter = board.starter !== "";
        dom.starterCode.root.style.display = hasStarter ? "flex" : "none";
        dom.starterEmpty.style.display = hasStarter ? "none" : "block";
        if (hasStarter) renderCodeView(dom.starterCode, board.starter, page.copiedUntil.starter > now, 0, reads.viewportHeight, fx);
        break;
      }
      case "submission": {
        const historyRoot = renderHistory(st, page, viewer, st.data.me.type === "loaded", loginHref, expired, expired || isAdmin(st), frame, fx);
        const panel = dom.tabs[2]!.panel;
        if (historyRoot.parentNode !== panel) panel.append(historyRoot);
        break;
      }
    }
    fx.title = `${board.name} | GPU MODE`;
  }

  const sidebar = renderSidebar(st, page, loginHref, page.copiedUntil.sidebar > now, reads.codeScrollTop, reads.viewportHeight, fx);
  if (sidebar.parentNode !== dom.root) dom.root.append(sidebar);
  const dialog = renderFirstSubmission(page.firstSubmissionOpen, fx);
  if (dialog.parentNode !== dom.root) dom.root.append(dialog);
  return dom.root;
}
