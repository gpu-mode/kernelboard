// The Rankings tab's GPU tables: one section per GPU (newest GPU first, as api.ts orders
// them), the top three unless expanded, a real table whose rows go two-line when the table is
// narrow (CSS container queries on the table's own width), and two tables side by side only
// when both still fit one-line rows. Sections and rows are JIT nodes keyed by GPU and
// submission id.
import type { LeaderboardDetail } from "../../api/api";
import { h, icon, textSlot, writeText, type TextSlot } from "../../dom";
import { getMedal } from "../../lib/medals";
import { formatMicroseconds } from "../../lib/utils/ranking";
import type { FrameEvents, PageState } from "../../state";
import type { NavigationItem, SelectedSubmission } from "./submissionTypes";

type LeaderboardPage = Extract<PageState, { type: "leaderboard" }>;
type RankingEntry = LeaderboardDetail["rankings"][string][number];

// A one-line row needs this much width to show rank, user, score, gap and a full file name;
// narrower tables (phones, a table beside the open code sidebar) switch to two-line rows. Two
// tables go side by side only when both halves still get one-line rows (styles.css).
//   ONE_LINE_ROW_PX = 640, TWO_UP_GAP_PX = 24: two-up from 2 * 640 + 24 = 1304px.
const COLLAPSED_ROWS = 3;

// What a row shows, beyond its entry.
type RowLook = { canOpen: boolean; meta: string };

type RowDom = {
  row: HTMLDivElement; // the element persists; its cells are rebuilt when what it shows changes
  entry: RankingEntry; // built from
  look: RowLook;
  file: HTMLButtonElement | null; // the "open code" button, when the code can be opened
  stamp: number;
};

type SectionDom = {
  root: HTMLElement;
  title: TextSlot;
  count: TextSlot;
  toggle: HTMLButtonElement;
  toggleText: TextSlot;
  table: HTMLDivElement;
  rows: Map<number, RowDom>; // by submission id. cache lifetime: while the row is shown
  stamp: number;
};

export type RankingsDom = {
  root: HTMLDivElement; // cache lifetime: app (built on the first leaderboard frame)
  list: HTMLDivElement;
  grid: HTMLDivElement;
  sections: Map<string, SectionDom>; // by GPU. cache lifetime: while the board lists that GPU
  empty: HTMLDivElement;
  emptyText: TextSlot;
  emptyOpen: HTMLButtonElement; // "Make your first submission" in the empty state
  trendSlot: HTMLDivElement; // the trend chart's node mounts here, inside trendCard
  trendCard: HTMLDivElement; // the "Performance Trend" card the page owns (the chart is only its body)
  stamp: number;
};

export function rankingsDom(): RankingsDom {
  const root = h("div");
  const list = h("div", "lb-rankings");
  const grid = h("div", "lb-ranking-grid");
  list.append(grid);
  const empty = h("div", "lb-empty");
  const emptyText = h("p", "lb-empty-text");
  const emptyOpen = h("button", "button button-outlined lb-empty-open", "Make your first submission");
  emptyOpen.type = "button";
  empty.append(h("h2", "lb-empty-title", "No Submission Yet"), emptyText, emptyOpen);
  // The card and its title are static; renderTrendChart's node is the body that goes in the slot.
  const trendCard = h("div", "lb-card lb-card-padded lb-trend");
  const trendSlot = h("div", "lb-trend-slot");
  trendCard.append(h("p", "lb-card-title", "Performance Trend"), trendSlot);
  root.append(list, trendCard, empty);
  return { root, list, grid, sections: new Map(), empty, emptyText: textSlot(emptyText), emptyOpen, trendSlot, trendCard, stamp: 0 };
}

function parseTime(raw: string): number | null {
  const time = Date.parse(raw);
  return Number.isNaN(time) ? null : time;
}

function navigationItem(entry: RankingEntry): NavigationItem {
  const submittedAt = parseTime(entry.submission_time);
  const item: NavigationItem = {
    submissionId: entry.submission_id,
    userName: entry.user_name,
    fileName: entry.file_name,
    // Rankings have no chart position; the submission time stands in for it.
    timestamp: submittedAt ?? 0,
    score: entry.score,
    // Only the true fastest: rank 1 of its own table (prev/next must not carry it along).
    isFastest: entry.rank === 1,
  };
  if (submittedAt !== null) item.originalTimestamp = submittedAt;
  return item;
}

// Gap to the next-faster entry; the backend sends prev_score: null for rank 1.
function gapOf(entry: RankingEntry): number | null {
  return entry.prev_score !== null && entry.prev_score > 0 ? entry.prev_score : null;
}

function fileMeta(entry: RankingEntry, showLineCount: boolean, isAdmin: boolean): string {
  const parts: string[] = [];
  if (showLineCount && entry.line_count !== undefined) parts.push(`${entry.line_count.toLocaleString()} LOC`);
  if (isAdmin) parts.push(`${entry.submission_count} subs`, `#${entry.submission_id}`);
  return parts.join(" · ");
}

export type RankingsView = { canOpenCode: boolean; isAdmin: boolean; expired: boolean };

/** Show all / Hide, and opening a row's code. */
export function rankingsInput(
  dom: RankingsDom,
  page: LeaderboardPage,
  rankings: LeaderboardDetail["rankings"],
  ev: FrameEvents,
  open: (submission: SelectedSubmission, list: NavigationItem[], index: number) => void,
): void {
  for (const click of ev.clicks) {
    const target = click.target instanceof Node ? click.target : null;
    if (target === null || !dom.root.contains(target)) continue;
    if (dom.emptyOpen.contains(target)) page.firstSubmissionOpen = true;
    for (const [gpu, entries] of Object.entries(rankings)) {
      const section = dom.sections.get(gpu);
      if (section === undefined) continue;
      if (section.toggle.contains(target)) {
        const collapsed = page.collapsedGpus.includes(gpu);
        page.collapsedGpus = collapsed ? page.collapsedGpus.filter((g) => g !== gpu) : [...page.collapsedGpus, gpu];
      }
      for (let i = 0; i < entries.length; i++) {
        const entry = entries[i]!;
        const row = section.rows.get(entry.submission_id);
        if (row?.file?.contains(target) !== true) continue;
        // A visible row's index is its index in the whole table (the shown rows are a prefix).
        const list: NavigationItem[] = [];
        for (const e of entries) list.push(navigationItem(e));
        open(navigationItem(entry), list, i);
      }
    }
  }
}

function buildSection(gpu: string, index: number): SectionDom {
  const root = h("section", "lb-ranking");
  const head = h("div", "lb-ranking-head");
  const badge = h("div", "lb-ranking-badge");
  const title = h("h2", "lb-ranking-title");
  badge.append(icon("memory", "icon-18 lb-ranking-chip"), title);
  const count = h("span", "lb-ranking-count");
  const toggle = h("button", "button button-small lb-ranking-toggle");
  toggle.type = "button";
  toggle.dataset["testid"] = `ranking-show-all-button-${index}`;
  const toggleText = h("span");
  toggle.append(toggleText);
  head.append(badge, count, toggle);
  const table = h("div", "lb-ranking-table");
  table.setAttribute("role", "table");
  table.setAttribute("aria-label", `${gpu} rankings`);
  const header = h("div", "lb-row-head");
  header.setAttribute("role", "row");
  const columns: [string, string][] = [
    ["#", "lb-col-rank"],
    ["User", "lb-col-user"],
    ["Score", "lb-col-score"],
    ["Gap", "lb-col-gap"],
    ["Submission", "lb-col-file"],
  ];
  for (const [label, cls] of columns) {
    const cell = h("div", cls, label);
    cell.setAttribute("role", "columnheader");
    if (label === "Gap") cell.title = "Gap to the next-faster entry";
    header.append(cell);
  }
  table.append(header);
  root.append(head, table);
  return { root, title: textSlot(title), count: textSlot(count), toggle, toggleText: textSlot(toggleText), table, rows: new Map(), stamp: 0 };
}

function cell(className: string, text = ""): HTMLDivElement {
  const node = h("div", className, text);
  node.setAttribute("role", "cell");
  return node;
}

function buildRowCells(row: RowDom): void {
  const { entry, look } = row;
  row.row.textContent = "";
  const medal = getMedal(entry.rank);
  const rank = cell("lb-rank");
  const badge = h("span", `rank-badge rank-${entry.rank === 1 ? "gold" : entry.rank === 2 ? "silver" : entry.rank === 3 ? "bronze" : "plain"}`, String(entry.rank));
  if (medal !== null) badge.title = medal.label;
  rank.append(badge);
  const user = cell(entry.rank <= 3 ? "lb-user lb-user-podium" : "lb-user", entry.user_name);
  user.title = entry.user_name;
  const score = cell(entry.rank === 1 ? "lb-num lb-score lb-score-first" : "lb-num lb-score", formatMicroseconds(entry.score));
  const delta = gapOf(entry);
  const gap = cell("lb-num lb-gap", delta === null ? "" : `+${formatMicroseconds(delta)}`);
  const file = cell("lb-file");
  if (look.canOpen) {
    const button = h("button", "lb-file-button");
    button.type = "button";
    button.title = "View submission code";
    button.append(icon("code", "lb-file-icon"), h("span", "lb-file-name", entry.file_name));
    file.append(button);
    row.file = button;
  } else {
    const name = h("span", "lb-file-name lb-file-muted", entry.file_name);
    name.title = "Code is published after the deadline";
    file.append(name);
    row.file = null;
  }
  if (look.meta !== "") file.append(h("span", "lb-file-meta", look.meta));
  row.row.append(rank, user, score, gap, file);
}

function placeRows(section: SectionDom, entries: RankingEntry[], shown: number, view: RankingsView, showLineCount: boolean, index: number, stamp: number): void {
  const table = section.table;
  for (let i = 0; i < shown; i++) {
    const entry = entries[i]!;
    const look: RowLook = { canOpen: view.canOpenCode, meta: fileMeta(entry, showLineCount, view.isAdmin) };
    let row = section.rows.get(entry.submission_id);
    if (row === undefined) {
      const node = h("div", "lb-row");
      node.setAttribute("role", "row");
      row = { row: node, entry, look, file: null, stamp };
      buildRowCells(row);
      section.rows.set(entry.submission_id, row);
    } else if (row.entry !== entry || row.look.canOpen !== look.canOpen || row.look.meta !== look.meta) {
      row.entry = entry;
      row.look = look;
      buildRowCells(row);
    }
    row.stamp = stamp;
    row.row.dataset["testid"] = `ranking-${index}-row`;
    // +1: the header row comes first. Only move what's out of place (focus survives).
    const at = table.children[i + 1] ?? null;
    if (at !== row.row) table.insertBefore(row.row, at);
  }
  for (const [id, row] of section.rows) {
    if (row.stamp === stamp) continue;
    row.row.remove();
    section.rows.delete(id);
  }
}

/** Projects the GPU tables and the empty state; returns whether the board has rankings. */
export function renderRankings(dom: RankingsDom, page: LeaderboardPage, rankings: LeaderboardDetail["rankings"], view: RankingsView): boolean {
  const stamp = ++dom.stamp;
  const gpus = Object.keys(rankings);
  const hasRankings = gpus.length > 0;
  dom.list.style.display = hasRankings ? "block" : "none";
  dom.trendCard.style.display = hasRankings ? "block" : "none";
  dom.empty.style.display = hasRankings ? "none" : "flex";
  writeText(dom.emptyText, view.expired ? "This competition has ended without submissions." : "Be the first to submit a solution for this challenge!");
  dom.emptyOpen.style.display = view.expired ? "none" : "inline-flex";
  // Side by side only with more than one table (styles.css decides whether they fit).
  dom.grid.className = gpus.length > 1 ? "lb-ranking-grid lb-ranking-grid-multi" : "lb-ranking-grid";

  for (let index = 0; index < gpus.length; index++) {
    const gpu = gpus[index]!;
    const entries = rankings[gpu]!;
    let section = dom.sections.get(gpu);
    if (section === undefined) {
      section = buildSection(gpu, index);
      dom.sections.set(gpu, section);
    }
    section.stamp = stamp;
    writeText(section.title, gpu);
    writeText(section.count, entries.length === 0 ? "no submissions" : `${entries.length} ${entries.length === 1 ? "entry" : "entries"}`);
    const expanded = !page.collapsedGpus.includes(gpu);
    section.toggle.style.display = entries.length > COLLAPSED_ROWS ? "inline-flex" : "none";
    section.toggle.setAttribute("aria-expanded", String(expanded));
    section.toggle.dataset["testid"] = `ranking-show-all-button-${index}`;
    writeText(section.toggleText, expanded ? "Hide" : `Show all (${entries.length})`);
    section.table.style.display = entries.length > 0 ? "block" : "none";
    const showLineCount = view.expired && entries.some((e) => e.line_count !== undefined);
    placeRows(section, entries, expanded ? entries.length : Math.min(COLLAPSED_ROWS, entries.length), view, showLineCount, index, stamp);
    const at = dom.grid.children[index] ?? null;
    if (at !== section.root) dom.grid.insertBefore(section.root, at);
  }
  for (const [gpu, section] of dom.sections) {
    if (section.stamp === stamp) continue;
    section.root.remove();
    dom.sections.delete(gpu);
  }
  return hasRankings;
}
