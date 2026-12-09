// Submission History tab (logged in): the viewer's submissions on this board, a page at a
// time, with a refresh button, an expandable runs table per submission and a report dialog.
// The request on screen is st.page.history ({ page, seq, requestedAt }); paging and refreshing
// bump seq, and the one fetch path (loadHistory) fetches once per distinct request.
import { fetchUserSubmissions, type UserSubmissionsResponse } from "../../api/api";
import { h, icon, textSlot, writeText, type TextSlot } from "../../dom";
import { getExitCodeMessage } from "../../lib/types/exit_code";
import type { User } from "../../lib/types/user";
import { fmt } from "../../lib/utils/date";
import { formatMicroseconds } from "../../lib/utils/ranking";
import { scheduleRender } from "../../loop";
import { needsLoad, settle, settledRemote } from "../../remote";
import type { Effects, Frame, FrameEvents, PageState, State } from "../../state";
import type { NavigationItem, SelectedSubmission } from "./submissionTypes";

type LeaderboardPage = Extract<PageState, { type: "leaderboard" }>;
type Submission = UserSubmissionsResponse["items"][number];
type Run = NonNullable<Submission["runs"]>[number];

export const HISTORY_PAGE_SIZE = 10;
const STALE_AFTER_MS = 10 * 60 * 1000;
const SKELETON_ROWS = 8;

export type Viewer = User["user"];

// requestedAt makes a revisit (a fresh page state, seq 0 again) a new request, as React's
// remount was; seq tells apart two presses within one millisecond.
function historyKey(boardId: string, viewer: Viewer, page: number, seq: number, requestedAt: number): string {
  return `board=${boardId} viewer=${viewer.identity ?? ""} page=${page} request=${seq} at=${requestedAt}`;
}

function totalPages(data: UserSubmissionsResponse): number {
  return data.limit > 0 ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;
}

/** Commit: the one fetch path. Starts the request `page.history` names, once. */
export function loadHistory(st: State, boardId: string, viewer: Viewer, page: LeaderboardPage, frame: Frame, fx: Effects): void {
  // requestedAt null: a request is due (first view, a refresh, a page change); it's now.
  let { page: requestPage, seq } = page.history;
  let requestedAt = page.history.requestedAt ?? frame.wallNow;
  // The server says there are fewer pages now: ask for the last one instead.
  const slot = st.data.submissions;
  if (slot.type === "loaded" && slot.key === historyKey(boardId, viewer, requestPage, seq, requestedAt) && requestPage > totalPages(slot.data)) {
    requestPage = totalPages(slot.data);
    requestedAt = frame.wallNow;
    seq++;
  }
  page.history = { page: requestPage, seq, requestedAt };
  const key = historyKey(boardId, viewer, requestPage, seq, requestedAt);
  if (!needsLoad(st.data.submissions, key)) return;
  st.data.submissions = { type: "loading", key, since: frame.wallNow };
  fx.run.push(() => {
    void settle(fetchUserSubmissions(boardId, requestPage, HISTORY_PAGE_SIZE)).then((result) => {
      const current = st.data.submissions;
      if (current.type === "loading" && current.key === key) st.data.submissions = settledRemote(key, result);
      scheduleRender();
    });
  });
}

function fileLabel(s: Submission): string {
  const name = s.file_name ?? "";
  return name === "" ? `Submission #${s.submission_id}` : name;
}

// No status and an empty status both mean "nothing recorded".
function parseStatus(raw: string | null | undefined): string | null {
  const status = raw ?? "";
  return status === "" ? null : status;
}

function isErrorStatus(v: string): boolean {
  return v.includes("fail") || v.includes("err") || v.includes("hack") || v.includes("timed") || v.includes("timeout");
}

// Newest first (the server's order isn't guaranteed).
function sortedItems(items: Submission[]): Submission[] {
  return [...items].sort((a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at));
}

// The submission's official score: its best leaderboard-mode run.
function leaderboardScore(s: Submission): number | null {
  let best: number | null = null;
  for (const run of s.runs ?? []) {
    if (run.mode !== "leaderboard" || run.score === null) continue;
    if (best === null || run.score < best) best = run.score;
  }
  return best;
}

function navigationItem(s: Submission, viewer: Viewer): NavigationItem {
  const submittedAt = Date.parse(s.submitted_at);
  const item: NavigationItem = {
    submissionId: s.submission_id,
    userName: viewer.display_name ?? "You",
    fileName: fileLabel(s),
    timestamp: Number.isNaN(submittedAt) ? 0 : submittedAt,
    isFastest: false, // your own history says nothing about the fastest
  };
  if (!Number.isNaN(submittedAt)) item.originalTimestamp = submittedAt;
  const score = leaderboardScore(s);
  if (score !== null) item.score = score;
  return item;
}

// ---------------------------------------------------------------------------------------------
// domCache
// ---------------------------------------------------------------------------------------------

type ItemDom = {
  main: HTMLTableRowElement; // the row persists; cells rebuild when the item or `canOpen` changes
  detail: HTMLTableRowElement; // the runs row: an empty 1px row while collapsed, as MUI's was
  detailCell: HTMLTableCellElement;
  item: Submission; // built from
  canOpen: boolean;
  file: HTMLButtonElement | null; // opens the code sidebar
  toggle: HTMLButtonElement | null; // open(n) / hide; null without runs
  toggleText: TextSlot | null;
  detailOpen: boolean; // the runs table is built into detailCell
  reports: { button: HTMLButtonElement; report: string }[]; // the runs' "click" buttons
  stamp: number;
};

type ReportDom = {
  dialog: HTMLDialogElement;
  pre: HTMLPreElement;
  text: TextSlot;
  shownOpen: boolean; // last open state written to the browser
};

type HistoryDom = {
  root: HTMLDivElement; // cache lifetime: app (built on first use)
  login: HTMLParagraphElement;
  loginLink: HTMLAnchorElement;
  card: HTMLDivElement;
  deadlinePassed: HTMLParagraphElement;
  refreshedAt: TextSlot;
  stale: HTMLSpanElement;
  refresh: HTMLButtonElement;
  error: HTMLDivElement;
  errorText: TextSlot;
  empty: HTMLParagraphElement;
  scroller: HTMLDivElement;
  body: HTMLTableSectionElement;
  skeletons: HTMLTableRowElement[];
  noData: HTMLTableRowElement;
  items: Map<number, ItemDom>; // by submission id. cache lifetime: while on the shown page
  range: TextSlot;
  pagerLabel: TextSlot;
  first: HTMLButtonElement;
  prev: HTMLButtonElement;
  next: HTMLButtonElement;
  last: HTMLButtonElement;
  report: ReportDom;
  stamp: number;
};

let domCache: HistoryDom | null = null;

function pagerButton(name: "firstPage" | "arrowLeft" | "arrowRight" | "lastPage", label: string): HTMLButtonElement {
  const button = h("button", "icon-button lb-pager-button");
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.append(icon(name, "icon-24"));
  return button;
}

function skeletonRow(): HTMLTableRowElement {
  const tr = h("tr", "lb-history-row");
  const td = h("td", "lb-history-cell");
  td.colSpan = 6;
  const line = h("div", "lb-skeleton-line");
  line.append(h("span", "lb-skeleton lb-skeleton-circle"), h("span", "lb-skeleton lb-skeleton-text"));
  td.append(line);
  tr.append(td);
  return tr;
}

function reportDom(): ReportDom {
  const dialog = h("dialog", "dialog lb-report-dialog");
  dialog.setAttribute("aria-labelledby", "lb-report-title");
  const title = h("h2", "dialog-title", "Report JSON");
  title.id = "lb-report-title";
  const content = h("div", "dialog-content");
  const pre = h("pre", "lb-report-pre");
  content.append(pre);
  dialog.append(title, content);
  return { dialog, pre, text: textSlot(pre), shownOpen: false };
}

function historyDom(): HistoryDom {
  if (domCache !== null) return domCache;
  const root = h("div");
  const login = h("p", "lb-history-login");
  const loginLink = h("a", "", "Log in");
  login.append(loginLink, " to view your submission history.");

  const card = h("div", "lb-card lb-card-padded lb-history-card");
  const deadlinePassed = h("p", "lb-history-deadline", "The submission deadline has passed. Your submission history is still available.");
  deadlinePassed.dataset["testid"] = "deadline-passed-text";
  const section = h("div", "lb-history");
  section.dataset["testid"] = "submission-history-section";
  const head = h("div", "lb-history-head");
  const refreshRow = h("div", "lb-history-refresh");
  const refreshedAt = h("span");
  const stale = h("span", "", " (> 10 mins ago)");
  const refreshed = h("p", "lb-history-refreshed");
  refreshed.append(refreshedAt, stale);
  const refresh = h("button", "icon-button lb-history-refresh-button");
  refresh.type = "button";
  refresh.title = "Refresh";
  refresh.setAttribute("aria-label", "Refresh");
  refresh.append(icon("refresh", "icon-24"));
  refreshRow.append(refreshed, refresh);
  head.append(h("h3", "lb-history-title", "Your submission history"), refreshRow);

  const error = h("div", "alert alert-error lb-history-error");
  error.setAttribute("role", "alert");
  const errorIcon = h("span", "alert-icon");
  errorIcon.append(icon("errorOutline", "icon-22"));
  const errorBody = h("div", "alert-body alert-message");
  error.append(errorIcon, errorBody);

  const list = h("div", "lb-history-list");
  const empty = h("p", "lb-history-empty", "No submissions.");
  const scroller = h("div", "lb-history-scroller");
  const table = h("table", "lb-history-table");
  table.setAttribute("aria-label", "submission table");
  const colgroup = h("colgroup");
  for (const width of ["10%", "15%", "15%", "10%", "10%", "10%"]) {
    const col = h("col");
    col.style.width = width;
    colgroup.append(col);
  }
  const thead = h("thead");
  const headRow = h("tr");
  for (const label of ["Id", "File", "Submitted At", "Submission Signal", "Finished", "Run Reports"]) {
    headRow.append(h("th", label === "Finished" ? "lb-history-th lb-center" : "lb-history-th", label));
  }
  thead.append(headRow);
  const body = h("tbody");
  table.append(colgroup, thead, body);
  scroller.append(table);
  list.append(empty, scroller);

  const noData = h("tr", "lb-history-row");
  const noDataCell = h("td", "lb-history-cell lb-history-nodata", "No data.");
  noDataCell.colSpan = 6;
  noData.append(noDataCell);
  const skeletons: HTMLTableRowElement[] = [];
  for (let i = 0; i < SKELETON_ROWS; i++) skeletons.push(skeletonRow());

  const foot = h("div", "lb-history-foot");
  const range = h("span", "lb-history-range");
  const pager = h("div", "lb-pager");
  const pagerLabel = h("p", "lb-pager-label");
  const first = pagerButton("firstPage", "Go to first page");
  const prev = pagerButton("arrowLeft", "Go to previous page");
  const next = pagerButton("arrowRight", "Go to next page");
  const last = pagerButton("lastPage", "Go to last page");
  const pagerActions = h("div", "lb-pager-actions");
  pagerActions.append(first, prev, next, last);
  pager.append(pagerLabel, pagerActions);
  foot.append(range, pager);

  section.append(head, error, list, foot);
  card.append(h("p", "lb-card-title lb-history-card-title", "Submission History"), deadlinePassed, section);
  const report = reportDom();
  root.append(login, card, report.dialog);
  domCache = {
    root,
    login,
    loginLink,
    card,
    deadlinePassed,
    refreshedAt: textSlot(refreshedAt),
    stale,
    refresh,
    error,
    errorText: textSlot(errorBody),
    empty,
    scroller,
    body,
    skeletons,
    noData,
    items: new Map(),
    range: textSlot(range),
    pagerLabel: textSlot(pagerLabel),
    first,
    prev,
    next,
    last,
    report,
    stamp: 0,
  };
  return domCache;
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------

/** Refresh, paging, runs toggles, the report dialog, and opening a file's code. */
export function historyInput(
  st: State,
  page: LeaderboardPage,
  viewer: Viewer | null,
  ev: FrameEvents,
  open: (submission: SelectedSubmission, list: NavigationItem[], index: number) => void,
): void {
  const dom = historyDom();
  const report = dom.report;
  // The browser closed the report (Escape). A 'close' can trail our own close() by a task.
  if (!report.dialog.open && ev.dialogCloses.some((e) => e.target === report.dialog)) {
    report.shownOpen = false;
    page.report = null;
  }
  const slot = st.data.submissions;
  const loading = slot.type === "loading";
  const loaded = slot.type === "loaded" ? slot.data : null;
  const items = loaded === null ? [] : sortedItems(loaded.items);
  const pages = loaded === null ? 1 : totalPages(loaded);
  const pagerEnabled = !loading && loaded !== null && loaded.total > HISTORY_PAGE_SIZE;
  // One new request per press; loadHistory stamps it with the frame's clock and fetches it.
  const requestPage = (n: number) => {
    page.history = { page: n, seq: page.history.seq + 1, requestedAt: null };
  };
  for (const click of ev.clicks) {
    const target = click.target instanceof Node ? click.target : null;
    if (target === null) continue;
    if (target === report.dialog) page.report = null; // the backdrop
    if (!dom.card.contains(target)) continue;
    if (dom.refresh.contains(target) && !loading) requestPage(page.history.page);
    if (pagerEnabled) {
      const current = page.history.page;
      if (dom.first.contains(target) && current > 1) requestPage(1);
      if (dom.prev.contains(target) && current > 1) requestPage(current - 1);
      if (dom.next.contains(target) && current < pages) requestPage(current + 1);
      if (dom.last.contains(target) && current < pages) requestPage(pages);
    }
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!;
      const row = dom.items.get(item.submission_id);
      if (row === undefined) continue;
      if (row.toggle?.contains(target) === true) {
        const id = item.submission_id;
        page.openRuns = page.openRuns.includes(id) ? page.openRuns.filter((x) => x !== id) : [...page.openRuns, id];
      }
      if (row.file?.contains(target) === true && viewer !== null) {
        const list: NavigationItem[] = [];
        for (const s of items) list.push(navigationItem(s, viewer));
        open(navigationItem(item, viewer), list, i);
      }
      for (const r of row.reports) if (r.button.contains(target)) page.report = r.report;
    }
  }
}

/** A report dialog is open (Escape belongs to it). */
export function historyDialogOpen(page: LeaderboardPage): boolean {
  return page.report !== null;
}

/** Leaving the page: a removed modal would come back non-modal (see firstSubmission.ts). */
export function leaveHistory(): void {
  if (domCache === null || !domCache.report.shownOpen) return;
  domCache.report.dialog.close();
  domCache.report.shownOpen = false;
}

// ---------------------------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------------------------

function statusChip(status: string | null): HTMLSpanElement {
  const v = status === null ? "" : status.toLowerCase();
  const isSuccess = v.includes("ok") || v.includes("succ");
  const isRunning = v.includes("run");
  const color = isRunning ? "warning" : isSuccess ? "success" : isErrorStatus(v) ? "error" : "default";
  const label = status === null ? "via CLI/Discord bot" : isSuccess ? "finished" : v;
  const chip = h("span", `lb-chip lb-chip-${color}`, label);
  if (status === null) chip.title = "No job status recorded; likely submitted through the CLI or Discord bot (not the web UI).";
  return chip;
}

function doneIcon(done: boolean, status: string | null): HTMLSpanElement {
  const v = status === null ? "" : status.toLowerCase();
  const wrap = h("span", "lb-done");
  if (!done) {
    wrap.title = "In progress";
    wrap.append(icon("hourglass", "icon-20"));
  } else if (isErrorStatus(v)) {
    wrap.title = `Completed with status: ${v}`;
    wrap.append(icon("errorOutline", "icon-20 lb-icon-error"));
  } else {
    wrap.title = "Completed";
    wrap.append(icon("checkCircleOutline", "icon-20"));
  }
  return wrap;
}

function td(text = ""): HTMLTableCellElement {
  return h("td", "lb-history-cell", text);
}

function buildMainRow(row: ItemDom): void {
  const s = row.item;
  row.main.textContent = "";
  const status = parseStatus(s.status);
  const runs = s.runs ?? [];
  const file = td();
  if (row.canOpen) {
    const button = h("button", "lb-history-file", fileLabel(s));
    button.type = "button";
    button.title = "View submission code";
    file.append(button);
    row.file = button;
  } else {
    file.textContent = fileLabel(s);
    row.file = null;
  }
  const chip = td();
  chip.append(statusChip(status));
  const done = h("td", "lb-history-cell lb-center");
  done.append(doneIcon(s.submission_done, status));
  const reports = td();
  if (runs.length > 0) {
    const toggle = h("button", "lb-report-toggle");
    toggle.type = "button";
    const text = h("span", "lb-report-toggle-text");
    toggle.append(text);
    reports.append(toggle);
    row.toggle = toggle;
    row.toggleText = textSlot(text);
  } else {
    reports.textContent = "N/A";
    row.toggle = null;
    row.toggleText = null;
  }
  row.main.append(td(String(s.submission_id)), file, td(fmt(s.submitted_at)), chip, done, reports);
}

function debugInfo(run: Run): string {
  const meta = run.meta;
  if (meta === null) return "";
  const exitCode = meta["exit_code"];
  return JSON.stringify(
    {
      stderr: meta["stderr"],
      success: meta["success"],
      exit_code: exitCode,
      exit_code_info: typeof exitCode === "number" ? getExitCodeMessage(exitCode) : null,
      duration: meta["duration"],
    },
    null,
    2,
  );
}

function buildDetail(row: ItemDom): void {
  const runs = row.item.runs ?? [];
  row.detailCell.textContent = "";
  row.reports = [];
  const box = h("div", "lb-runs");
  box.append(h("p", "lb-runs-title", `Runs (${runs.length})`));
  const table = h("table", "lb-runs-table");
  table.setAttribute("aria-label", "runs table");
  const head = h("tr");
  for (const label of ["Start", "End", "Mode", "Passed", "Score", "Debug Info", "Report"]) head.append(h("th", "lb-runs-th", label));
  const thead = h("thead");
  thead.append(head);
  const tbody = h("tbody");
  for (const run of runs) {
    const tr = h("tr");
    const passed = h("td", "lb-runs-cell");
    passed.append(run.passed ? icon("checkCircleFilled", "icon-20 lb-icon-success") : icon("cancel", "icon-20 lb-icon-error"));
    const debug = h("td", "lb-runs-cell");
    const info = debugInfo(run);
    if (info === "") {
      debug.textContent = "—";
    } else {
      const details = h("span", "lb-runs-details", "details");
      details.title = info;
      details.tabIndex = 0;
      debug.append(details);
    }
    const reportCell = h("td", "lb-runs-cell");
    const rawLog = run.report?.["log"];
    if (typeof rawLog === "string" && rawLog !== "") {
      const button = h("button", "button button-text button-small lb-runs-report", "click");
      button.type = "button";
      reportCell.append(button);
      row.reports.push({ button, report: rawLog });
    } else {
      reportCell.textContent = "—";
    }
    tr.append(
      h("td", "lb-runs-cell", fmt(run.start_time)),
      h("td", "lb-runs-cell", fmt(run.end_time)),
      h("td", "lb-runs-cell", run.mode),
      passed,
      h("td", "lb-runs-cell", run.score === null ? "N/A" : formatMicroseconds(run.score)),
      debug,
      reportCell,
    );
    tbody.append(tr);
  }
  if (runs.length === 0) {
    const tr = h("tr");
    const cell = h("td", "lb-runs-cell lb-runs-none", "No runs detected, please refresh the table if submission signal is not final. If this is a bug, please report it.");
    cell.colSpan = 7;
    tr.append(cell);
    tbody.append(tr);
  }
  table.append(thead, tbody);
  box.append(table);
  row.detailCell.append(box);
}

function itemDom(item: Submission, canOpen: boolean, stamp: number): ItemDom {
  const main = h("tr", "lb-history-row");
  const detail = h("tr");
  const detailCell = h("td", "lb-history-detail");
  detailCell.colSpan = 6;
  detail.append(detailCell);
  const row: ItemDom = { main, detail, detailCell, item, canOpen, file: null, toggle: null, toggleText: null, detailOpen: false, reports: [], stamp };
  buildMainRow(row);
  return row;
}

function placeBody(dom: HistoryDom, nodes: HTMLTableRowElement[]): void {
  const body = dom.body;
  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]!;
    const at = body.children[i] ?? null;
    if (at !== node) body.insertBefore(node, at);
  }
  while (body.children.length > nodes.length) body.lastElementChild!.remove();
}

function writeReport(dom: ReportDom, report: string | null, fx: Effects): void {
  if (report !== null) writeText(dom.text, report);
  const open = report !== null;
  if (dom.shownOpen !== open) {
    const dialog = dom.dialog;
    fx.run.push(() => (open ? dialog.showModal() : dialog.close()));
    dom.shownOpen = open;
  }
}

/**
 * The tab's content. `viewer` null: logged out (or /api/me still loading: blank). Data needs
 * were committed by loadHistory.
 */
export function renderHistory(
  st: State,
  page: LeaderboardPage,
  viewer: Viewer | null,
  meLoaded: boolean,
  loginHref: string,
  expired: boolean,
  canOpenCode: boolean,
  frame: Frame,
  fx: Effects,
): HTMLElement {
  const dom = historyDom();
  writeReport(dom.report, page.report, fx);
  dom.loginLink.setAttribute("href", loginHref);
  dom.login.style.display = meLoaded && viewer === null ? "block" : "none";
  dom.card.style.display = viewer === null ? "none" : "block";
  if (viewer === null) return dom.root;

  dom.deadlinePassed.style.display = expired ? "block" : "none";
  const slot = st.data.submissions;
  const loading = slot.type === "loading" || slot.type === "idle";
  const data = slot.type === "loaded" ? slot.data : null;
  const requestedAt = page.history.requestedAt ?? frame.wallNow;
  writeText(dom.refreshedAt, `Last refreshed at ${new Date(requestedAt).toLocaleTimeString()}`);
  const stale = frame.wallNow - requestedAt > STALE_AFTER_MS;
  dom.stale.style.display = stale ? "inline" : "none";
  if (!stale) fx.wakeAt = Math.min(fx.wakeAt, requestedAt + STALE_AFTER_MS + 1);
  dom.refresh.disabled = loading;

  dom.error.style.display = slot.type === "error" ? "flex" : "none";
  writeText(dom.errorText, slot.type === "error" ? `Failed to load submissions${slot.status > 0 ? ` (${slot.status})` : ""}: ${slot.message}` : "");
  const items = data === null ? [] : sortedItems(data.items);
  const isEmpty = data !== null && items.length === 0;
  dom.empty.style.display = isEmpty ? "block" : "none";
  dom.scroller.className = loading && data !== null ? "lb-history-scroller lb-history-refreshing" : "lb-history-scroller";

  const stamp = ++dom.stamp;
  const nodes: HTMLTableRowElement[] = [];
  if (loading) {
    for (const row of dom.skeletons) nodes.push(row);
  } else {
    for (const item of items) {
      let row = dom.items.get(item.submission_id);
      if (row === undefined) {
        row = itemDom(item, canOpenCode, stamp);
        dom.items.set(item.submission_id, row);
      } else if (row.item !== item || row.canOpen !== canOpenCode) {
        row.item = item;
        row.canOpen = canOpenCode;
        row.detailOpen = false;
        row.detailCell.textContent = "";
        buildMainRow(row);
      }
      row.stamp = stamp;
      const open = page.openRuns.includes(item.submission_id);
      const runs = item.runs ?? [];
      if (row.toggle !== null && row.toggleText !== null) {
        row.toggle.className = open ? "lb-report-toggle lb-report-toggle-open" : "lb-report-toggle lb-report-toggle-closed";
        writeText(row.toggleText, open ? "hide" : `open(${runs.length})`);
      }
      if (open && !row.detailOpen) buildDetail(row);
      if (!open && row.detailOpen) {
        row.detailCell.textContent = "";
        row.reports = [];
      }
      row.detailOpen = open;
      nodes.push(row.main, row.detail);
    }
    if (isEmpty) nodes.push(dom.noData);
  }
  placeBody(dom, nodes);
  for (const [id, row] of dom.items) {
    if (row.stamp === stamp) continue;
    dom.items.delete(id);
  }

  const total = data?.total ?? 0;
  const current = page.history.page;
  const start = (current - 1) * HISTORY_PAGE_SIZE + 1;
  const end = Math.min(current * HISTORY_PAGE_SIZE, total);
  writeText(dom.range, total === 0 ? "0" : `${start}-${end} / ${total}`);
  writeText(dom.pagerLabel, total === 0 ? "0–0 of 0" : `${start}–${end} of ${total}`);
  const pages = data === null ? 1 : totalPages(data);
  const pagerEnabled = !loading && total > HISTORY_PAGE_SIZE;
  dom.first.disabled = !pagerEnabled || current <= 1;
  dom.prev.disabled = !pagerEnabled || current <= 1;
  dom.next.disabled = !pagerEnabled || current >= pages;
  dom.last.disabled = !pagerEnabled || current >= pages;
  return dom.root;
}
