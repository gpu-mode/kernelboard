// Live (/live?ids=1,2): pick active problems and watch their rankings side by side, refreshed
// every 30 s. The selection is the URL (`route.ids`); the picker's typing, popup and highlight
// are page state; the boards on screen are st.data.live (they stay while a refresh runs).
import { fetchLeaderBoard, fetchLeaderboardSummaries, type LeaderboardDetail, type LeaderboardSummary } from "../../api/api";
import { h, textSlot, writeText, type TextSlot } from "../../dom";
import { isExpired } from "../../lib/date/utils";
import { getMedalIcon } from "../../lib/medals";
import { formatMicroseconds } from "../../lib/utils/ranking";
import { scheduleRender } from "../../loop";
import { needsLoad, settle, settledRemote } from "../../remote";
import type { Route } from "../../route";
import type { Effects, Frame, FrameEvents, LiveBoards, Nav, PageState, State } from "../../state";

export type LiveRoute = Extract<Route, { type: "live" }>;
type LivePage = Extract<PageState, { type: "live" }>;

/** Invariant: on the live route, st.page is this page's state (pageStateFor in app.ts). */
export function livePageState(page: PageState): LivePage {
  if (page.type !== "live") throw new Error(`live: page state is ${page.type}`);
  return page;
}

export function initialLivePage(): LivePage {
  return { type: "live", query: "", open: false, active: -1, refreshRequested: false, focusPending: false };
}

const REFRESH_INTERVAL_MS = 30_000;
// Home's default summaries request: the two pages share the response.
const SUMMARIES_KEY = "use_beta=false force_refresh=false";

// Material icons used only here (24x24).
const REFRESH_PATH = "M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4z";
const DROPDOWN_PATH = "M7 10l5 5 5-5z";
const CLEAR_PATH = "M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z";
const CHIP_DELETE_PATH = "M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2m5 13.59L15.59 17 12 13.41 8.41 17 7 15.59 10.59 12 7 8.41 8.41 7 12 10.59 15.59 7 17 8.41 13.41 12z";

function svgIcon(d: string, className: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", `icon ${className}`);
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}

function spinner(className: string): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", `spinner ${className}`);
  svg.setAttribute("viewBox", "22 22 44 44");
  svg.setAttribute("role", "progressbar");
  svg.setAttribute("aria-label", "Loading");
  const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  circle.setAttribute("cx", "44");
  circle.setAttribute("cy", "44");
  circle.setAttribute("r", "20.2");
  circle.setAttribute("fill", "none");
  circle.setAttribute("stroke-width", "3.6");
  svg.append(circle);
  return svg;
}

// ---------------------------------------------------------------------------------------------
// What the page shows, derived each frame.
// ---------------------------------------------------------------------------------------------

/** Active problems, in summaries order. null: the summaries are still loading. */
function pickerOptions(st: State, now: number): LeaderboardSummary[] | null {
  const slot = st.data.summaries;
  switch (slot.type) {
    case "idle":
    case "loading":
      return null;
    case "error":
      return []; // the React page logged it and showed an empty picker
    case "loaded": {
      const options: LeaderboardSummary[] = [];
      for (const lb of slot.data.leaderboards) if (!isExpired(lb.deadline, now)) options.push(lb);
      return options;
    }
  }
}

function selectedOf(options: LeaderboardSummary[], ids: number[]): LeaderboardSummary[] {
  const selected: LeaderboardSummary[] = [];
  for (const option of options) if (ids.includes(option.id)) selected.push(option);
  return selected;
}

function filterOptions(options: LeaderboardSummary[], query: string): LeaderboardSummary[] {
  const needle = query.trim().toLowerCase();
  if (needle === "") return options;
  const out: LeaderboardSummary[] = [];
  for (const option of options) if (option.name.toLowerCase().includes(needle)) out.push(option);
  return out;
}

const boardsKey = (ids: number[]) => ids.join(",");

// ---------------------------------------------------------------------------------------------
// domCache
// ---------------------------------------------------------------------------------------------

type ChipDom = { root: HTMLDivElement; remove: SVGSVGElement; id: number; stamp: number };
type OptionDom = { li: HTMLLIElement; id: number; stamp: number };
// A board column: the root and its name link survive refreshes (the link can hold focus); the
// rankings are rebuilt whenever a refresh brings a new detail.
type ColumnDom = {
  root: HTMLDivElement;
  title: HTMLParagraphElement;
  linkText: TextSlot;
  body: HTMLDivElement;
  detail: LeaderboardDetail | null; // what `body` was built from
  stamp: number;
};

type LiveDom = {
  root: HTMLDivElement; // cache lifetime: app (built on the first live frame)
  updated: HTMLSpanElement;
  updatedText: TextSlot;
  refresh: HTMLButtonElement;
  autoChip: HTMLDivElement;
  pickerSpinner: SVGSVGElement;
  picker: HTMLDivElement;
  combo: HTMLDivElement;
  chips: HTMLDivElement; // the chips and the input share one flex row
  input: HTMLInputElement;
  clear: HTMLButtonElement;
  toggle: HTMLButtonElement;
  popup: HTMLDivElement;
  listbox: HTMLUListElement;
  noOptions: HTMLDivElement;
  chipNodes: Map<number, ChipDom>; // cache lifetime: while selected and shown each frame
  optionNodes: Map<number, OptionDom>; // cache lifetime: while listed in the open popup each frame
  boardsSpinner: HTMLDivElement;
  grid: HTMLDivElement;
  columns: Map<number, ColumnDom>; // cache lifetime: while a board on screen each frame
  empty: HTMLParagraphElement;
  stamp: number;
};

let domCache: LiveDom | null = null;

function buildLiveDom(): LiveDom {
  const root = h("div", "live");

  const header = h("div", "live-header");
  const updated = h("span", "live-updated");
  const refresh = h("button", "icon-button live-refresh");
  refresh.type = "button";
  refresh.title = "Refresh now";
  refresh.setAttribute("aria-label", "Refresh now");
  refresh.append(svgIcon(REFRESH_PATH, "icon-20"));
  const autoChip = h("div", "chip chip-outlined-success");
  autoChip.append(h("span", "chip-label", `Auto-refresh ${REFRESH_INTERVAL_MS / 1000}s`));
  header.append(h("h1", "live-title", "Live Leaderboards"), updated, refresh, autoChip);

  const pickerSpinner = spinner("spinner-24");
  const picker = h("div", "live-picker");
  const combo = h("div", "combo");
  const chips = h("div", "combo-row");
  const input = h("input", "combo-input");
  input.type = "text";
  input.placeholder = "Search problems...";
  input.autocomplete = "off";
  input.id = "live-picker-input";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", "live-picker-listbox");
  chips.append(input);
  const label = h("label", "combo-label", "Select problems");
  label.htmlFor = input.id;
  const end = h("div", "combo-end");
  const clear = h("button", "icon-button combo-clear");
  clear.type = "button";
  clear.title = "Clear";
  clear.setAttribute("aria-label", "Clear");
  clear.tabIndex = -1;
  clear.append(svgIcon(CLEAR_PATH, "icon-20"));
  const toggle = h("button", "icon-button combo-toggle");
  toggle.type = "button";
  toggle.tabIndex = -1;
  toggle.append(svgIcon(DROPDOWN_PATH, "icon-24"));
  end.append(clear, toggle);
  const outline = h("span", "combo-outline");
  combo.append(chips, end, outline, label);
  const popup = h("div", "combo-popup");
  const listbox = h("ul", "combo-listbox");
  listbox.id = "live-picker-listbox";
  listbox.setAttribute("role", "listbox");
  listbox.setAttribute("aria-multiselectable", "true");
  const noOptions = h("div", "combo-empty", "No options");
  popup.append(listbox, noOptions);
  picker.append(combo, popup);

  const boardsSpinner = h("div", "live-spinner");
  boardsSpinner.append(spinner("spinner-40"));
  const grid = h("div", "live-grid");
  const empty = h("p", "live-empty", "Select problems above to display live rankings side by side.");

  root.append(header, pickerSpinner, picker, boardsSpinner, grid, empty);
  return {
    root,
    updated,
    updatedText: textSlot(updated),
    refresh,
    autoChip,
    pickerSpinner,
    picker,
    combo,
    chips,
    input,
    clear,
    toggle,
    popup,
    listbox,
    noOptions,
    chipNodes: new Map(),
    optionNodes: new Map(),
    boardsSpinner,
    grid,
    columns: new Map(),
    empty,
    stamp: 0,
  };
}

function liveDom(): LiveDom {
  domCache ??= buildLiveDom();
  return domCache;
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------

function withIds(route: LiveRoute, selected: LeaderboardSummary[], toggled: number): Nav {
  const ids: number[] = [];
  let had = false;
  for (const option of selected) {
    if (option.id === toggled) had = true;
    else ids.push(option.id);
  }
  if (!had) ids.push(toggled);
  return { route: { ...route, ids }, history: "replace" };
}

/** The picker's clicks, typing and keys; selection changes are replace navs, as the React page did. */
export function liveInput(st: State, page: LivePage, route: LiveRoute, ev: FrameEvents, now: number): Nav | null {
  const dom = liveDom();
  const options = pickerOptions(st, now) ?? [];
  const selected = selectedOf(options, route.ids);
  let nav: Nav | null = null;
  const filtered = () => filterOptions(options, page.query);

  for (const click of ev.clicks) {
    const target = click.target instanceof Element ? click.target : null;
    if (target === null) continue;
    if (dom.refresh.contains(target)) page.refreshRequested = true;
    if (!dom.picker.contains(target)) {
      // Clicking away closes the popup and drops the unfinished search (MUI's clearOnBlur).
      page.open = false;
      page.query = "";
      continue;
    }
    // Every picker action leaves the caret in the field, as MUI's Autocomplete does.
    page.focusPending = true;
    if (dom.clear.contains(target)) {
      page.query = "";
      nav = { route: { ...route, ids: [] }, history: "replace" };
      continue;
    }
    if (dom.toggle.contains(target)) {
      page.open = !page.open;
      continue;
    }
    let handled = false;
    for (const chip of dom.chipNodes.values()) {
      if (chip.remove.contains(target)) {
        nav = withIds(route, selected, chip.id);
        handled = true;
      }
    }
    for (const option of dom.optionNodes.values()) {
      if (option.li.contains(target)) {
        nav = withIds(route, selected, option.id);
        page.open = false;
        page.query = "";
        handled = true;
      }
    }
    if (!handled && dom.combo.contains(target)) {
      // A click in the field opens the popup; on an empty field it toggles it.
      page.open = page.query === "" ? !page.open : true;
      if (page.open) page.active = filtered().findIndex((option) => route.ids.includes(option.id));
    }
  }

  for (const input of ev.inputs) {
    if (input.target !== dom.input) continue;
    page.query = dom.input.value;
    page.open = true;
    page.active = -1;
  }

  for (const key of ev.keydowns) {
    if (key.target !== dom.input) continue;
    const list = filtered();
    switch (key.key) {
      case "ArrowDown":
      case "ArrowUp": {
        key.preventDefault();
        if (!page.open) {
          page.open = true;
          break;
        }
        if (list.length === 0) break;
        const step = key.key === "ArrowDown" ? 1 : -1;
        page.active = page.active === -1 ? (step === 1 ? 0 : list.length - 1) : (page.active + step + list.length) % list.length;
        break;
      }
      case "Enter": {
        const option = page.open ? list[page.active] : undefined;
        if (option === undefined) break;
        key.preventDefault();
        nav = withIds(route, selected, option.id);
        page.open = false;
        page.query = "";
        break;
      }
      case "Escape":
        page.open = false;
        break;
      case "Backspace": {
        const last = selected[selected.length - 1];
        if (page.query === "" && last !== undefined) nav = withIds(route, selected, last.id);
        break;
      }
      case "Tab":
        page.open = false;
        page.query = "";
        break;
      default:
        break;
    }
  }
  return nav;
}

// ---------------------------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------------------------

function loadSummaries(st: State, frame: Frame, fx: Effects): void {
  if (!needsLoad(st.data.summaries, SUMMARIES_KEY)) return;
  st.data.summaries = { type: "loading", key: SUMMARIES_KEY, since: frame.wallNow };
  fx.run.push(() => {
    void settle(fetchLeaderboardSummaries()).then((result) => {
      const slot = st.data.summaries;
      if (slot.type === "loading" && slot.key === SUMMARIES_KEY) st.data.summaries = settledRemote(SUMMARIES_KEY, result);
      if (!result.ok) console.error("Failed to fetch leaderboard summaries:", result.message);
      scheduleRender();
    });
  });
}

/** Starts a boards request for `ids` on a new selection, every 30 s, or on "refresh now". */
function loadBoards(st: State, page: LivePage, ids: number[], frame: Frame, fx: Effects): void {
  const live = st.data.live;
  const key = boardsKey(ids);
  const request = live.request;
  const due =
    request === null ||
    request.key !== key ||
    (request.settled && (page.refreshRequested || frame.wallNow >= request.since + REFRESH_INTERVAL_MS));
  page.refreshRequested = false;
  if (ids.length === 0 || !due) return;
  const started = { key, since: frame.wallNow, settled: false };
  live.request = started;
  fx.run.push(() => {
    void settle(Promise.all(ids.map(async (id) => ({ id, detail: await fetchLeaderBoard(String(id)) })))).then((result) => {
      started.settled = true;
      // Only the latest request lands: an older selection's reply can't replace a newer one.
      if (live.request === started) {
        if (result.ok) live.boards = { key, boards: result.data, fetchedAt: Date.now() } satisfies LiveBoards;
        else console.error("Failed to fetch leaderboards:", result.message);
      }
      scheduleRender();
    });
  });
}

function placeChips(dom: LiveDom, selected: LeaderboardSummary[]): void {
  const row = dom.chips;
  for (let i = 0; i < selected.length; i++) {
    const option = selected[i]!;
    let chip = dom.chipNodes.get(option.id);
    if (chip === undefined) {
      const root = h("div", "combo-chip");
      const remove = svgIcon(CHIP_DELETE_PATH, "combo-chip-delete");
      root.append(h("span", "combo-chip-label", option.name), remove);
      chip = { root, remove, id: option.id, stamp: 0 };
      dom.chipNodes.set(option.id, chip);
    }
    chip.stamp = dom.stamp;
    if (row.children[i] !== chip.root) row.insertBefore(chip.root, row.children[i] ?? null);
  }
  for (const [id, chip] of dom.chipNodes) {
    if (chip.stamp === dom.stamp) continue;
    chip.root.remove();
    dom.chipNodes.delete(id);
  }
}

function placeOptions(dom: LiveDom, options: LeaderboardSummary[], ids: number[], active: number): void {
  const list = dom.listbox;
  for (let i = 0; i < options.length; i++) {
    const option = options[i]!;
    let node = dom.optionNodes.get(option.id);
    if (node === undefined) {
      const li = h("li", "combo-option", option.name);
      li.id = `live-picker-option-${option.id}`;
      li.setAttribute("role", "option");
      node = { li, id: option.id, stamp: 0 };
      dom.optionNodes.set(option.id, node);
    }
    node.stamp = dom.stamp;
    const selected = ids.includes(option.id);
    node.li.setAttribute("aria-selected", selected ? "true" : "false");
    node.li.className = i === active ? "combo-option combo-option-active" : "combo-option";
    if (list.children[i] !== node.li) list.insertBefore(node.li, list.children[i] ?? null);
  }
  for (const [id, node] of dom.optionNodes) {
    if (node.stamp === dom.stamp) continue;
    node.li.remove();
    dom.optionNodes.delete(id);
  }
}

function buildColumnBody(body: HTMLDivElement, detail: LeaderboardDetail): void {
  body.textContent = "";
  // fetchLeaderBoard orders rankings by GPU display order.
  const rankings = Object.entries(detail.rankings);
  for (const [gpu, items] of rankings) {
    const group = h("div", "live-gpu");
    if (rankings.length > 1) group.append(h("span", "live-gpu-name", gpu));
    const head = h("div", "live-row live-row-head");
    head.append(h("span", "", "#"), h("span", "", "Name"), h("span", "live-cell-time", "Time"));
    group.append(head);
    if (items.length === 0) {
      group.append(h("span", "live-none", "No submissions"));
    }
    for (const item of items) {
      const row = h("div", "live-row live-row-entry");
      const name = h("p", item.rank <= 3 ? "live-name live-name-podium" : "live-name", item.user_name);
      name.title = item.user_name;
      row.append(h("p", "live-rank", getMedalIcon(item.rank) ?? String(item.rank)), name, h("p", "live-time", formatMicroseconds(item.score)));
      group.append(row);
    }
    body.append(group);
  }
}

function placeColumns(dom: LiveDom, boards: { id: number; detail: LeaderboardDetail }[]): void {
  const grid = dom.grid;
  for (let i = 0; i < boards.length; i++) {
    const { id, detail } = boards[i]!;
    let column = dom.columns.get(id);
    if (column === undefined) {
      const root = h("div", "live-column");
      const title = h("p", "live-board-name");
      const link = h("a", "live-board-link");
      link.href = `/leaderboard/${id}`;
      title.append(link);
      const body = h("div");
      root.append(title, body);
      column = { root, title, linkText: textSlot(link), body, detail: null, stamp: 0 };
      dom.columns.set(id, column);
    }
    column.stamp = dom.stamp;
    writeText(column.linkText, detail.name);
    column.title.title = detail.name;
    if (column.detail !== detail) {
      buildColumnBody(column.body, detail);
      column.detail = detail;
    }
    if (grid.children[i] !== column.root) grid.insertBefore(column.root, grid.children[i] ?? null);
  }
  for (const [id, column] of dom.columns) {
    if (column.stamp === dom.stamp) continue;
    column.root.remove();
    dom.columns.delete(id);
  }
}

export function renderLive(st: State, page: LivePage, route: LiveRoute, frame: Frame, fx: Effects): HTMLElement {
  loadSummaries(st, frame, fx);
  loadBoards(st, page, route.ids, frame, fx);

  const dom = liveDom();
  dom.stamp++;
  const now = frame.wallNow;
  const live = st.data.live;
  const request = live.request;
  const loading = request !== null && !request.settled;
  const selecting = route.ids.length > 0;
  // As the React page: the last loaded boards stay up until the next load lands; none once
  // nothing is selected.
  const boards = selecting && live.boards !== null ? live.boards.boards : [];

  dom.updated.style.display = live.boards !== null ? "inline" : "none";
  writeText(dom.updatedText, live.boards === null ? "" : `Updated ${new Date(live.boards.fetchedAt).toLocaleTimeString()}`);
  dom.refresh.style.display = selecting ? "inline-flex" : "none";
  dom.refresh.disabled = loading;
  dom.autoChip.style.display = selecting ? "inline-flex" : "none";

  const options = pickerOptions(st, now);
  dom.pickerSpinner.style.display = options === null ? "block" : "none";
  dom.picker.style.display = options === null ? "none" : "block";
  const all = options ?? [];
  const selected = selectedOf(all, route.ids);
  const filtered = filterOptions(all, page.query);
  if (page.active >= filtered.length) page.active = filtered.length - 1;
  placeChips(dom, selected);
  dom.input.value = page.query;
  dom.combo.dataset["filled"] = selected.length > 0 || page.query !== "" ? "true" : "false";
  dom.combo.dataset["open"] = page.open ? "true" : "false";
  dom.input.setAttribute("aria-expanded", page.open ? "true" : "false");
  const activeOption = filtered[page.active];
  if (page.open && activeOption !== undefined) dom.input.setAttribute("aria-activedescendant", `live-picker-option-${activeOption.id}`);
  else dom.input.removeAttribute("aria-activedescendant");
  dom.clear.style.display = selected.length > 0 || page.query !== "" ? "inline-flex" : "none";
  dom.toggle.title = page.open ? "Close" : "Open";
  dom.toggle.setAttribute("aria-label", page.open ? "Close" : "Open");
  dom.popup.style.display = page.open ? "block" : "none";
  placeOptions(dom, page.open ? filtered : [], route.ids, page.active);
  dom.listbox.style.display = filtered.length > 0 ? "block" : "none";
  dom.noOptions.style.display = filtered.length === 0 ? "block" : "none";

  dom.boardsSpinner.style.display = loading && boards.length === 0 ? "flex" : "none";
  dom.grid.style.display = boards.length > 0 ? "grid" : "none";
  dom.grid.style.gridTemplateColumns = `repeat(${boards.length}, 1fr)`;
  placeColumns(dom, boards);
  dom.empty.style.display = !selecting && options !== null ? "block" : "none";

  // The next auto-refresh.
  if (selecting && request !== null && request.settled) fx.wakeAt = Math.min(fx.wakeAt, request.since + REFRESH_INTERVAL_MS);
  if (page.focusPending) {
    fx.focus = dom.input;
    page.focusPending = false;
  }
  return dom.root;
}
