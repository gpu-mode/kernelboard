// The leaderboard's Performance Trend chart: the contestant combobox, the GPU / display mode /
// clip controls, the ECharts line chart (its chunk loads when the chart first mounts) and the
// axis range inputs. The leaderboard page owns a TrendState in its page state (fresh per
// leaderboard) and calls trendInput, then renderTrendChart, every frame it shows the chart.
import { fetchCustomTrend, fetchFastestTrend, fetchUserTrend, searchUsers, type LeaderboardDetail } from "../../api/api";
import { h, icon, textSlot, writeText, type TextSlot } from "../../dom";
import { elementAt } from "../../lib/utils/array";
import { compareGpuTypes } from "../../lib/utils/gpu";
import { formatMicrosecondsNum } from "../../lib/utils/ranking";
import { scheduleRender } from "../../loop";
import { needsLoad, settle, settledRemote } from "../../remote";
import type { Effects, Frame, FrameEvents, Remote, State, TrendChartEvent } from "../../state";
import type { NavigationItem, SelectedSubmission } from "./submissionTypes";
import type { TrendEChart, initTrendChart } from "./trendEcharts";
import {
  NO_ZOOM,
  applyZoomEvent,
  buildSeries,
  gpuWithMostUsers,
  linesForGpu,
  parseCustomTrend,
  parseFastestTrend,
  parseUserTrend,
  submissionNavigation,
  type ChartSeries,
  type DisplayMode,
  type GpuTrends,
  type LegendSelection,
  type TrendLine,
  type Zoom,
} from "./trendSeries";
import { buildTrendChartOption, parseClickEvent, parseDataZoomEvent, parseLegendSelectEvent } from "./trendSeriesChart";

export type TrendInputs = {
  leaderboardId: string;
  closed: boolean; // the contest ended: clicking a point opens its code
  rankings: LeaderboardDetail["rankings"];
  defaultGpuType: string | null; // seeds the GPU and the selection (its top five)
};

type TrendOption =
  | { kind: "user"; userId: string; label: string }
  | { kind: "custom"; model: string; label: string };

type AxisInputs = { xStart: string; xEnd: string; yMin: string; yMax: string };
type AxisField = keyof AxisInputs;
const AXIS_FIELDS: AxisField[] = ["xStart", "xEnd", "yMin", "yMax"];

/** View state. Lifetime: one leaderboard on screen (the page drops it on leave). */
export type TrendState = {
  selected: TrendOption[]; // in the order picked
  // The GPU picked: the default, the visitor's choice, or refit when a user trend arrives.
  // Shown only if some trend source has it (else the first GPU one has).
  gpu: string | null;
  gpuFitFor: string | null; // the trendUser key whose arrival last refit `gpu`
  mode: DisplayMode;
  clip: boolean;
  zoom: Zoom;
  legend: LegendSelection;
  drafts: Partial<AxisInputs>; // axis fields typed into since the last zoom; the rest show the zoom
  searchText: string; // the combobox's text
  // Wall clock of the last edit to searchText (debounce). null: edited since the last frame;
  // render stamps it with that frame's clock.
  searchEditedAt: number | null;
  listDismissed: boolean; // Escape, a pick or the toggle closed the list while the input kept focus
  activeOption: number; // highlighted index in the shown option list; -1: none
  focusSearch: boolean; // a click in the combobox wants focus in its input
};

const SEARCH_DEBOUNCE_MS = 300;
const CHART_HEIGHT = 500;

function optionKey(option: TrendOption): string {
  switch (option.kind) {
    case "user":
      return `user:${option.userId}`;
    case "custom":
      return `custom:${option.model}`;
  }
}

function topFive(rankings: LeaderboardDetail["rankings"], gpu: string | null): TrendOption[] {
  const top: TrendOption[] = [];
  if (gpu === null) return top;
  for (const entry of (rankings[gpu] ?? []).slice(0, 5)) {
    if (entry.user_id !== "" && entry.user_name !== "") top.push({ kind: "user", userId: entry.user_id, label: entry.user_name });
  }
  return top;
}

export function initialTrendState(inputs: TrendInputs): TrendState {
  return {
    selected: topFive(inputs.rankings, inputs.defaultGpuType),
    gpu: inputs.defaultGpuType,
    gpuFitFor: null,
    mode: "best",
    clip: false,
    zoom: NO_ZOOM,
    legend: {},
    drafts: {},
    searchText: "",
    searchEditedAt: -Infinity, // the unfiltered list loads at once
    listDismissed: false,
    activeOption: -1,
    focusSearch: false,
  };
}

function setSearchText(trend: TrendState, text: string): void {
  trend.searchText = text;
  trend.searchEditedAt = null;
  trend.activeOption = -1;
}

function pick(trend: TrendState, option: TrendOption): void {
  trend.selected = [...trend.selected, option];
  setSearchText(trend, "");
  trend.listDismissed = true;
  trend.focusSearch = true;
}

// ---- Axis inputs ----

function zoomInputs(zoom: Zoom): AxisInputs {
  const day = (time: number | null) => (time === null ? "" : new Date(time).toISOString().slice(0, 10));
  const micros = (score: number | null) => (score === null ? "" : formatMicrosecondsNum(score).toString());
  return { xStart: day(zoom.x.start), xEnd: day(zoom.x.end), yMin: micros(zoom.y.start), yMax: micros(zoom.y.end) };
}

function parseDateInput(text: string): number | null {
  const time = text === "" ? NaN : new Date(text).getTime();
  return Number.isNaN(time) ? null : time;
}

function parseMicrosInput(text: string): number | null {
  const score = parseFloat(text) / 1_000_000;
  return Number.isNaN(score) ? null : score;
}

// Apply pins each end the visitor entered a valid value for; the others stay where they are.
function applyAxisInputs(zoom: Zoom, inputs: AxisInputs): Zoom {
  return {
    x: { start: parseDateInput(inputs.xStart) ?? zoom.x.start, end: parseDateInput(inputs.xEnd) ?? zoom.x.end },
    y: { start: parseMicrosInput(inputs.yMin) ?? zoom.y.start, end: parseMicrosInput(inputs.yMax) ?? zoom.y.end },
  };
}

// ---------------------------------------------------------------------------------------------
// The ECharts chunk. Code, not data, so it lives here rather than in `st`. Lifetime: the app.
// ---------------------------------------------------------------------------------------------

type LazyECharts =
  | { type: "idle" }
  | { type: "loading" }
  | { type: "loaded"; init: typeof initTrendChart }
  | { type: "error"; message: string };

let echarts: LazyECharts = { type: "idle" };

/** Side-effects phase: start the import once; a render follows when it settles. */
function loadECharts(): void {
  if (echarts.type !== "idle") return;
  echarts = { type: "loading" };
  import("./trendEcharts").then(
    ({ initTrendChart }) => {
      echarts = { type: "loaded", init: initTrendChart };
      scheduleRender();
    },
    (error: unknown) => {
      // E.g. the chunk vanished after a deploy.
      echarts = { type: "error", message: error instanceof Error ? error.message : String(error) };
      scheduleRender();
    },
  );
}

// ---------------------------------------------------------------------------------------------
// domCache
// ---------------------------------------------------------------------------------------------

type ChipDom = { root: HTMLSpanElement; remove: HTMLButtonElement; option: TrendOption; stamp: number };
type OptionDom = { li: HTMLLIElement; option: TrendOption; stamp: number };

// What the chart area shows instead of (or as) the chart.
type Body =
  | { type: "chart"; gpu: string }
  | { type: "blank" } // nothing to plot on any GPU yet
  | { type: "hint"; text: string }
  | { type: "loading" }
  | { type: "error"; text: string };

type BodyDom = { root: HTMLDivElement; shown: Body }; // rebuilt when what it shows changes

// Everything the chart's option is built from. Lines and the zoom/legend records compare by
// identity: they're replaced, never mutated, when they change.
type ChartInputs = { lines: TrendLine[]; mode: DisplayMode; gpu: string; zoom: Zoom; legend: LegendSelection; clip: boolean; dark: boolean };

type ChartDom = {
  chart: TrendEChart; // cache lifetime: from the first draw until leaveTrendChart
  width: number; // the width last given to ECharts
  // The last setOption's inputs and the series it drew: a click's indices and a zoom's
  // percents refer to these. null until the first draw.
  drawn: { inputs: ChartInputs; series: ChartSeries[] } | null;
};

// What the last frame put on screen, to interpret this frame's input against (the n-th
// option, the top five of the GPU shown, whether a click may open code).
type Shown = { options: TrendOption[]; topFive: TrendOption[]; listOpen: boolean; closed: boolean };

type AxisDom = { field: HTMLDivElement; className: string; input: HTMLInputElement; restsWhenEmpty: boolean };

type TrendDom = {
  root: HTMLDivElement; // cache lifetime: app (built on the first chart frame), like every node here
  combo: HTMLDivElement;
  box: HTMLDivElement;
  input: HTMLInputElement;
  searchSpinner: SVGSVGElement;
  clear: HTMLButtonElement;
  toggle: HTMLButtonElement;
  listbox: HTMLUListElement;
  listNote: HTMLLIElement;
  listNoteText: TextSlot;
  chips: Map<string, ChipDom>; // cache lifetime: while selected
  options: Map<string, OptionDom>; // cache lifetime: while listed
  stamp: number; // frame counter for the two maps' eviction
  gpuField: HTMLDivElement;
  gpuSelect: HTMLSelectElement;
  gpuTypes: string[]; // the <option>s gpuSelect was built with
  topFive: HTMLButtonElement;
  topFiveText: TextSlot;
  modeBest: HTMLInputElement;
  modeAll: HTMLInputElement;
  clip: HTMLInputElement;
  body: BodyDom;
  host: HTMLDivElement; // ECharts' container
  axes: HTMLDivElement;
  axis: Record<AxisField, AxisDom>;
  apply: HTMLButtonElement;
  // The root's width, read in trendInput (before any DOM write of the frame). The observer
  // only wakes a frame when the root's size changes (a window resize, a sidebar opening).
  width: number;
  observer: ResizeObserver; // cache lifetime: app, like root
  shown: Shown;
  chart: ChartDom | null;
};

let domCache: TrendDom | null = null;

const SVG_NS = "http://www.w3.org/2000/svg";

// MUI glyphs dom.ts's icon set doesn't have: Cancel (chip delete), ArrowDropDown, the radio's.
function glyph(d: string, className: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", `icon ${className}`);
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("d", d);
  svg.append(path);
  return svg;
}
const CANCEL_D = "M12 2C6.47 2 2 6.47 2 12s4.47 10 10 10 10-4.47 10-10S17.53 2 12 2m5 13.59L15.59 17 12 13.41 8.41 17 7 15.59 10.59 12 7 8.41 8.41 7 12 10.59 15.59 7 17 8.41 13.41 12z";
const ARROW_DROP_DOWN_D = "M7 10l5 5 5-5z";
const RADIO_RING_D = "M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.42 0-8-3.58-8-8s3.58-8 8-8 8 3.58 8 8-3.58 8-8 8z";
const RADIO_DOT_D = "M8.465 8.465C9.37 7.56 10.62 7 12 7C14.76 7 17 9.24 17 12C17 13.38 16.44 14.63 15.535 15.535C14.63 16.44 13.38 17 12 17C9.24 17 7 14.76 7 12C7 10.62 7.56 9.37 8.465 8.465Z";

function spinner(className: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("class", `spinner ${className}`);
  svg.setAttribute("viewBox", "22 22 44 44");
  svg.setAttribute("role", "progressbar");
  svg.setAttribute("aria-label", "Loading");
  const circle = document.createElementNS(SVG_NS, "circle");
  circle.setAttribute("cx", "44");
  circle.setAttribute("cy", "44");
  circle.setAttribute("r", "20.2");
  circle.setAttribute("fill", "none");
  circle.setAttribute("stroke-width", "3.6");
  svg.append(circle);
  return svg;
}

// An outlined field: its label rests in the border notch (MUI's shrunk label), or inside the
// box while the field is empty and unfocused (`trend-field-empty`, set per frame).
function outlined(field: HTMLElement, label: string, forId: string): void {
  const text = h("label", "trend-label", label);
  text.htmlFor = forId;
  field.append(h("span", "trend-outline"), text);
}

function axisField(id: string, label: string, type: "date" | "number"): AxisDom {
  const className = type === "date" ? "trend-field trend-field-date" : "trend-field trend-field-number";
  const field = h("div", className);
  const input = h("input", "trend-field-input");
  input.id = id;
  input.type = type;
  field.append(input);
  outlined(field, label, id);
  // A date input always shows its mm/dd/yyyy mask, so its label never rests inside.
  return { field, className, input, restsWhenEmpty: type === "number" };
}

function checkLabel(control: HTMLElement, text: string): HTMLLabelElement {
  const label = h("label", "trend-check-label");
  label.append(control, h("span", "trend-check-text", text));
  return label;
}

// A native radio (focus, arrow keys, form semantics) under MUI's ring-and-dot glyphs.
function radio(value: DisplayMode): { root: HTMLSpanElement; input: HTMLInputElement } {
  const root = h("span", "trend-radio");
  const input = h("input", "trend-radio-input");
  input.type = "radio";
  input.name = "trend-mode";
  input.value = value;
  root.append(input, glyph(RADIO_RING_D, "icon-20 trend-radio-glyph"), glyph(RADIO_DOT_D, "icon-20 trend-radio-glyph trend-radio-dot"));
  return { root, input };
}

function buildTrendDom(): TrendDom {
  const root = h("div", "trend");
  const controls = h("div", "trend-controls");

  // The contestant combobox (WAI-ARIA combobox + listbox popup), the selection as chips.
  const combo = h("div", "trend-combo");
  const box = h("div", "trend-field trend-combo-box");
  const input = h("input", "trend-combo-input");
  input.id = "trend-search";
  input.type = "text";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = "Type to search for contestants";
  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-controls", "trend-listbox");
  const end = h("span", "trend-combo-end");
  const searchSpinner = spinner("trend-spinner-search");
  const clear = h("button", "trend-icon-button trend-clear");
  clear.type = "button";
  clear.tabIndex = -1;
  clear.title = "Clear";
  clear.setAttribute("aria-label", "Clear");
  clear.append(icon("close", "icon-20"));
  const toggle = h("button", "trend-icon-button trend-toggle");
  toggle.type = "button";
  toggle.tabIndex = -1;
  toggle.append(glyph(ARROW_DROP_DOWN_D, "icon-24"));
  end.append(searchSpinner, clear, toggle);
  box.append(input, end);
  outlined(box, "Contestant Search", input.id);
  const listbox = h("ul", "trend-listbox");
  listbox.id = "trend-listbox";
  listbox.setAttribute("role", "listbox");
  listbox.setAttribute("aria-label", "Contestants");
  const listNote = h("li", "trend-list-note");
  listNote.setAttribute("role", "presentation");
  listbox.append(listNote);
  combo.append(box, listbox);

  const gpuField = h("div", "trend-field trend-gpu");
  const gpuSelect = h("select", "trend-field-input trend-select");
  gpuSelect.id = "trend-gpu";
  gpuField.append(gpuSelect, glyph(ARROW_DROP_DOWN_D, "icon-24 trend-select-icon"));
  outlined(gpuField, "GPU Type", gpuSelect.id);

  const topFiveButton = h("button", "button button-outlined button-small trend-tall-button");
  topFiveButton.type = "button";

  const modes = h("div", "trend-radios");
  modes.setAttribute("role", "radiogroup");
  modes.setAttribute("aria-label", "Display mode");
  const modeBest = radio("best");
  const modeAll = radio("all");
  modes.append(checkLabel(modeBest.root, "Best Over Time"), checkLabel(modeAll.root, "Raw Submissions"));

  const clipBox = h("div", "trend-clip");
  const switchRoot = h("span", "trend-switch");
  const clip = h("input", "trend-switch-input");
  clip.type = "checkbox";
  clip.setAttribute("role", "switch");
  switchRoot.append(clip, h("span", "trend-switch-track"), h("span", "trend-switch-thumb"));
  clipBox.append(checkLabel(switchRoot, "Clip offscreen"));

  controls.append(combo, gpuField, topFiveButton, modes, clipBox);

  const body: BodyDom = { root: h("div", "trend-message"), shown: { type: "blank" } };
  const host = h("div", "trend-chart");

  const axes = h("div", "trend-axes");
  const axis: Record<AxisField, AxisDom> = {
    xStart: axisField("trend-x-start", "Start", "date"),
    xEnd: axisField("trend-x-end", "End", "date"),
    yMin: axisField("trend-y-min", "Min", "number"),
    yMax: axisField("trend-y-max", "Max", "number"),
  };
  const apply = h("button", "button button-contained button-small trend-tall-button", "Apply");
  apply.type = "button";
  axes.append(
    h("p", "trend-axis-label", "X-Axis (Date):"),
    axis.xStart.field,
    axis.xEnd.field,
    h("p", "trend-axis-label", "Y-Axis (μs):"),
    axis.yMin.field,
    axis.yMax.field,
    apply,
  );

  root.append(controls, body.root, host, axes);
  // Only a wake-up: the width itself is read in trendInput, before the frame writes anything.
  const observer = new ResizeObserver(function wakeOnChartResize() {
    scheduleRender();
  });
  observer.observe(root);
  return {
    root,
    combo,
    box,
    input,
    searchSpinner,
    clear,
    toggle,
    listbox,
    listNote,
    listNoteText: textSlot(listNote),
    chips: new Map(),
    options: new Map(),
    stamp: 0,
    gpuField,
    gpuSelect,
    gpuTypes: [],
    topFive: topFiveButton,
    topFiveText: textSlot(topFiveButton),
    modeBest: modeBest.input,
    modeAll: modeAll.input,
    clip,
    body,
    host,
    axes,
    axis,
    apply,
    width: 0,
    observer,
    shown: { options: [], topFive: [], listOpen: false, closed: false },
    chart: null,
  };
}

function trendDom(): TrendDom {
  domCache ??= buildTrendDom();
  return domCache;
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------

function clickInput(trend: TrendState, dom: TrendDom, target: Node): void {
  const shown = dom.shown;
  if (dom.box.contains(target)) {
    // Any click in the box keeps (or brings) focus in the input, as MUI's Autocomplete does.
    trend.focusSearch = true;
    if (dom.clear.contains(target)) {
      trend.selected = [];
      setSearchText(trend, "");
      return;
    }
    if (dom.toggle.contains(target)) {
      trend.listDismissed = shown.listOpen;
      trend.activeOption = -1;
      return;
    }
    for (const chip of dom.chips.values()) {
      if (!chip.remove.contains(target)) continue;
      const key = optionKey(chip.option);
      trend.selected = trend.selected.filter((option) => optionKey(option) !== key);
      return;
    }
    // Clicking the input toggles the list, unless its text is being refined.
    if (target === dom.input && (!shown.listOpen || trend.searchText === "")) trend.listDismissed = shown.listOpen;
    return;
  }
  if (dom.listbox.contains(target)) {
    trend.focusSearch = true; // the press moved focus off the input; the list stays its popup
    for (const row of dom.options.values()) if (row.li.contains(target)) pick(trend, row.option);
    return;
  }
  if (dom.topFive.contains(target)) {
    if (shown.topFive.length > 0) trend.selected = shown.topFive;
    return;
  }
  if (dom.apply.contains(target)) {
    trend.zoom = applyAxisInputs(trend.zoom, { ...zoomInputs(trend.zoom), ...trend.drafts });
    trend.drafts = {};
  }
}

function keyInput(trend: TrendState, dom: TrendDom, key: KeyboardEvent): void {
  const options = dom.shown.options;
  const last = options.length - 1;
  const open = !trend.listDismissed; // a key on the input: it has focus
  switch (key.key) {
    case "ArrowDown":
      trend.listDismissed = false;
      trend.activeOption = last < 0 ? -1 : trend.activeOption >= last ? 0 : trend.activeOption + 1;
      return;
    case "ArrowUp":
      trend.listDismissed = false;
      trend.activeOption = last < 0 ? -1 : trend.activeOption <= 0 ? last : trend.activeOption - 1;
      return;
    case "Home":
    case "End":
      if (open && last >= 0) trend.activeOption = key.key === "Home" ? 0 : last;
      return;
    case "Enter": {
      const option = open ? elementAt(options, trend.activeOption) : undefined;
      if (option !== undefined) pick(trend, option);
      return;
    }
    case "Escape":
      trend.listDismissed = true;
      trend.activeOption = -1;
      return;
    case "Backspace":
      // The keydown comes before its input event: the text is still what it was.
      if (trend.searchText === "") trend.selected = trend.selected.slice(0, -1);
      return;
    default:
      return;
  }
}

function changeInput(trend: TrendState, dom: TrendDom, target: EventTarget): void {
  if (target === dom.input) {
    setSearchText(trend, dom.input.value);
    trend.listDismissed = false;
  } else if (target === dom.gpuSelect) {
    trend.gpu = dom.gpuSelect.value;
  } else if (target === dom.modeBest || target === dom.modeAll) {
    trend.mode = dom.modeAll.checked ? "all" : "best";
  } else if (target === dom.clip) {
    trend.clip = dom.clip.checked;
  } else {
    for (const field of AXIS_FIELDS) {
      const input = dom.axis[field].input;
      if (target === input) trend.drafts = { ...trend.drafts, [field]: input.value };
    }
  }
}

type Open = (submission: SelectedSubmission, list: NavigationItem[], index: number) => void;

function chartInput(trend: TrendState, dom: TrendDom, event: TrendChartEvent, open: Open): void {
  const drawn = dom.chart?.drawn ?? null;
  switch (event.type) {
    case "datazoom":
      if (drawn === null) return;
      trend.zoom = applyZoomEvent(trend.zoom, parseDataZoomEvent(event.payload), drawn.series, trend.legend, trend.clip);
      trend.drafts = {};
      return;
    case "legendselectchanged": {
      const legend = parseLegendSelectEvent(event.payload);
      if (legend !== null) trend.legend = legend;
      return;
    }
    case "restore":
      trend.zoom = NO_ZOOM;
      trend.legend = {};
      trend.drafts = {};
      return;
    case "click": {
      // Code viewing is allowed once the contest is closed (the backend still enforces its
      // blocked-leaderboard list).
      if (!dom.shown.closed || drawn === null) return;
      const click = parseClickEvent(event.payload);
      const series = click === null ? undefined : elementAt(drawn.series, click.seriesIndex);
      const navigation = click === null || series === undefined ? null : submissionNavigation(series, click.dataIndex);
      if (navigation !== null) open(navigation.submission, navigation.navItems, navigation.index);
      return;
    }
  }
}

/**
 * Interprets this frame's raw input. Call it every frame the page shows the chart, before any
 * DOM write of the frame: it also reads the chart's width (the frame's DOM-read phase).
 */
export function trendInput(_st: State, trend: TrendState, ev: FrameEvents, open: Open): void {
  const dom = trendDom();
  dom.width = dom.root.clientWidth;
  for (const click of ev.clicks) {
    const target = click.target instanceof Node ? click.target : null;
    if (target !== null && dom.root.contains(target)) clickInput(trend, dom, target);
  }
  // Keys first: a Backspace's keydown must see the text from before its own input event.
  for (const key of ev.keydowns) if (key.target === dom.input) keyInput(trend, dom, key);
  for (const input of ev.inputs) if (input.target !== null) changeInput(trend, dom, input.target);
  for (const event of ev.trendChart) chartInput(trend, dom, event, open);
}

/** The page is leaving the screen: dispose of the ECharts instance (and its canvas). */
export function leaveTrendChart(): void {
  const chart = domCache?.chart ?? null;
  if (domCache === null || chart === null) return;
  chart.chart.dispose();
  domCache.chart = null;
}

// ---------------------------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------------------------

type TrendSlot = "trendUser" | "trendCustom" | "trendFastest";

function loadTrend(st: State, slotName: TrendSlot, key: string, request: () => Promise<GpuTrends>, frame: Frame, fx: Effects): void {
  if (!needsLoad(st.data[slotName], key)) return;
  st.data[slotName] = { type: "loading", key, since: frame.wallNow };
  fx.run.push(() => {
    void settle(request()).then((result) => {
      // A response for an older key (the selection changed meanwhile) is dropped.
      const slot = st.data[slotName];
      if (slot.type === "loading" && slot.key === key) st.data[slotName] = settledRemote(key, result);
      scheduleRender();
    });
  });
}

function loadSearch(st: State, leaderboardId: string, query: string, frame: Frame, fx: Effects): void {
  const key = `${leaderboardId} ${query}`;
  if (!needsLoad(st.data.trendSearch, key)) return;
  st.data.trendSearch = { type: "loading", key, since: frame.wallNow };
  fx.run.push(() => {
    void settle(searchUsers(leaderboardId, query)).then((result) => {
      const slot = st.data.trendSearch;
      if (slot.type === "loading" && slot.key === key) st.data.trendSearch = settledRemote(key, result);
      scheduleRender();
    });
  });
}

function loadedFor(slot: Remote<GpuTrends>, key: string): GpuTrends | null {
  return slot.type === "loaded" && slot.key === key ? slot.data : null;
}

type UserTrend = { type: "idle" } | { type: "loading" } | { type: "error"; message: string } | { type: "loaded"; key: string; trends: GpuTrends };

// The user trend for the current selection; an answer for another selection is still loading.
function userTrend(slot: Remote<GpuTrends>, key: string | null): UserTrend {
  if (key === null) return { type: "idle" };
  switch (slot.type) {
    case "idle":
    case "loading":
      return { type: "loading" };
    case "error":
      return slot.key === key ? { type: "error", message: slot.message } : { type: "loading" };
    case "loaded":
      return slot.key === key ? { type: "loaded", key, trends: slot.data } : { type: "loading" };
  }
}

// The listbox: found users and this GPU's custom entries, minus the selection, matching the
// typed text (MUI's default filter), by label.
function listOptions(st: State, trend: TrendState, leaderboardId: string, customLines: TrendLine[]): TrendOption[] {
  const candidates: TrendOption[] = [];
  const search = st.data.trendSearch;
  // Until the next answer lands, this leaderboard's last one stays listed (filtered by the text).
  if (search.type === "loaded" && String(search.data.leaderboard_id) === leaderboardId) {
    for (const user of search.data.users) candidates.push({ kind: "user", userId: user.user_id, label: user.username });
  }
  for (const line of customLines) {
    if (line.source.kind === "custom") candidates.push({ kind: "custom", model: line.source.model, label: line.name });
  }
  const selected = trend.selected.map(optionKey);
  const query = trend.searchText.toLowerCase();
  const options: TrendOption[] = [];
  for (const option of candidates) {
    if (!selected.includes(optionKey(option)) && option.label.toLowerCase().includes(query)) options.push(option);
  }
  options.sort((a, b) => a.label.localeCompare(b.label));
  return options;
}

function sameBody(a: Body, b: Body): boolean {
  switch (a.type) {
    case "chart":
      return b.type === "chart" && b.gpu === a.gpu;
    case "hint":
      return b.type === "hint" && b.text === a.text;
    case "error":
      return b.type === "error" && b.text === a.text;
    case "blank":
    case "loading":
      return b.type === a.type;
  }
}

function writeBody(dom: BodyDom, body: Body): void {
  if (!sameBody(dom.shown, body)) {
    dom.root.textContent = "";
    switch (body.type) {
      case "hint":
        dom.root.append(h("p", "text-secondary", body.text));
        break;
      case "error":
        dom.root.append(h("p", "trend-error", body.text));
        break;
      case "loading":
        dom.root.append(spinner("trend-spinner-body"));
        break;
      case "chart":
      case "blank":
        break;
    }
    dom.shown = body;
  }
  dom.root.style.display = body.type === "chart" ? "none" : "flex";
}

function placeChips(dom: TrendDom, selected: TrendOption[]): void {
  for (let i = 0; i < selected.length; i++) {
    const option = selected[i]!;
    const key = optionKey(option);
    let chip = dom.chips.get(key);
    if (chip === undefined) {
      const root = h("span", "trend-chip");
      const remove = h("button", "trend-chip-remove");
      remove.type = "button";
      remove.tabIndex = -1; // from the keyboard, Backspace removes the last chip
      remove.setAttribute("aria-label", `Remove ${option.label}`);
      remove.append(glyph(CANCEL_D, "trend-chip-icon"));
      root.append(h("span", "trend-chip-label", option.label), remove);
      chip = { root, remove, option, stamp: 0 };
      dom.chips.set(key, chip);
    }
    chip.stamp = dom.stamp;
    // Chips sit before the input, in selection order. Only move what is out of place.
    if (dom.box.children[i] !== chip.root) dom.box.insertBefore(chip.root, dom.box.children[i] ?? dom.input);
  }
  for (const [key, chip] of dom.chips) {
    if (chip.stamp === dom.stamp) continue;
    chip.root.remove();
    dom.chips.delete(key);
  }
}

function placeOptions(dom: TrendDom, options: TrendOption[], active: number): void {
  for (let i = 0; i < options.length; i++) {
    const option = options[i]!;
    const key = optionKey(option);
    let row = dom.options.get(key);
    if (row === undefined) {
      const li = h("li", "trend-option");
      li.setAttribute("role", "option");
      li.append(h("span", "trend-option-label", option.label));
      row = { li, option, stamp: 0 };
      dom.options.set(key, row);
    }
    row.stamp = dom.stamp;
    row.li.id = `trend-option-${i}`;
    row.li.className = i === active ? "trend-option trend-option-active" : "trend-option";
    row.li.setAttribute("aria-selected", i === active ? "true" : "false");
    // Options sit before the note, in list order.
    if (dom.listbox.children[i] !== row.li) dom.listbox.insertBefore(row.li, dom.listbox.children[i] ?? dom.listNote);
  }
  for (const [key, row] of dom.options) {
    if (row.stamp === dom.stamp) continue;
    row.li.remove();
    dom.options.delete(key);
  }
}

function writeGpuSelect(dom: TrendDom, gpuTypes: string[], gpu: string | null): void {
  const same = dom.gpuTypes.length === gpuTypes.length && dom.gpuTypes.every((gpuType, i) => gpuType === gpuTypes[i]);
  if (!same) {
    // The <select> can hold focus: keep it, rebuild its options.
    dom.gpuSelect.textContent = "";
    for (const gpuType of gpuTypes) {
      const option = h("option", "", gpuType);
      option.value = gpuType;
      dom.gpuSelect.append(option);
    }
    dom.gpuTypes = gpuTypes;
  }
  dom.gpuField.style.display = gpu === null ? "none" : "flex";
  if (gpu !== null && dom.gpuSelect.value !== gpu) dom.gpuSelect.value = gpu;
}

function sameChartInputs(a: ChartInputs, b: ChartInputs): boolean {
  if (a.mode !== b.mode || a.gpu !== b.gpu || a.zoom !== b.zoom || a.legend !== b.legend || a.clip !== b.clip || a.dark !== b.dark) return false;
  if (a.lines.length !== b.lines.length) return false;
  for (let i = 0; i < a.lines.length; i++) if (a.lines[i] !== b.lines[i]) return false;
  return true;
}

function bindChartEvents(st: State, chart: TrendEChart): void {
  // Raw payloads only; the next frame's trendInput parses them.
  const push = (event: TrendChartEvent) => {
    st.events.trendChart.push(event);
    scheduleRender();
  };
  chart.on("datazoom", (payload: unknown) => push({ type: "datazoom", payload }));
  chart.on("legendselectchanged", (payload: unknown) => push({ type: "legendselectchanged", payload }));
  chart.on("click", (payload: unknown) => push({ type: "click", payload }));
  chart.on("restore", () => push({ type: "restore" }));
}

function drawChart(st: State, dom: TrendDom, init: typeof initTrendChart, inputs: ChartInputs): void {
  // Not laid out at frame start (the root was detached): the observer wakes the next frame.
  if (dom.width === 0) return;
  let chart = dom.chart;
  if (chart === null) {
    const instance = init(dom.host, dom.width, CHART_HEIGHT);
    bindChartEvents(st, instance);
    chart = { chart: instance, width: dom.width, drawn: null };
    dom.chart = chart;
  } else if (chart.width !== dom.width) {
    chart.chart.resize({ width: dom.width, height: CHART_HEIGHT });
    chart.width = dom.width;
  }
  // setOption is the expensive stateful setter: only when what it shows changed.
  if (chart.drawn !== null && sameChartInputs(chart.drawn.inputs, inputs)) return;
  const series = buildSeries(inputs.lines, inputs.mode);
  const option = buildTrendChartOption(series, { gpuType: inputs.gpu, zoom: inputs.zoom, legend: inputs.legend, clip: inputs.clip, isDark: inputs.dark });
  // Series are replaced, not merged by index: otherwise removing a line (or switching to a GPU
  // with fewer lines) leaves the old line drawn.
  chart.chart.setOption(option, { replaceMerge: ["series"] });
  chart.drawn = { inputs, series };
}

/** Commits the chart's data needs and projects it. Returns its root, for the page to place. */
export function renderTrendChart(st: State, trend: TrendState, inputs: TrendInputs, frame: Frame, fx: Effects): HTMLElement {
  const dom = trendDom();
  const id = inputs.leaderboardId;

  // Commit: focus. Leaving the input clears its text and its dismissal (MUI's clearOnBlur).
  const inputFocused = frame.activeElement === dom.input || trend.focusSearch;
  if (!inputFocused) {
    trend.listDismissed = false;
    if (trend.searchText !== "") setSearchText(trend, "");
    trend.activeOption = -1;
  }
  if (trend.focusSearch) {
    fx.focus = dom.input;
    trend.focusSearch = false;
  }

  // Commit: data. The search waits until the text has rested for the debounce.
  loadTrend(st, "trendCustom", id, () => fetchCustomTrend(id).then(parseCustomTrend), frame, fx);
  loadTrend(st, "trendFastest", id, () => fetchFastestTrend(id).then(parseFastestTrend), frame, fx);
  const userIds: string[] = [];
  for (const option of trend.selected) if (option.kind === "user") userIds.push(option.userId);
  const userKey = userIds.length === 0 ? null : `${id} ${userIds.join(",")}`;
  if (userKey !== null) loadTrend(st, "trendUser", userKey, () => fetchUserTrend(id, userIds).then(parseUserTrend), frame, fx);
  trend.searchEditedAt ??= frame.wallNow;
  const searchDue = trend.searchEditedAt + SEARCH_DEBOUNCE_MS;
  if (frame.wallNow >= searchDue) loadSearch(st, id, trend.searchText, frame, fx);
  else fx.wakeAt = Math.min(fx.wakeAt, searchDue);

  // Commit: a user trend that just arrived keeps the GPU if these users have data on it, else
  // moves to the GPU covering the most of them.
  const user = userTrend(st.data.trendUser, userKey);
  if (user.type === "loaded" && trend.gpuFitFor !== user.key) {
    const userGpus = user.trends.map((entry) => entry.gpuType).sort(compareGpuTypes);
    const current = trend.gpu;
    trend.gpu = current !== null && userGpus.includes(current) ? current : (gpuWithMostUsers(user.trends, userGpus) ?? current);
    trend.gpuFitFor = user.key;
  }

  // Derive what to show. The GPU picker lists every GPU any source has data on.
  const userTrends = user.type === "loaded" ? user.trends : null;
  const customTrends = loadedFor(st.data.trendCustom, id);
  const fastestTrends = loadedFor(st.data.trendFastest, id);
  const gpuTypes: string[] = [];
  for (const trends of [userTrends, customTrends, fastestTrends]) {
    for (const entry of trends ?? []) if (!gpuTypes.includes(entry.gpuType)) gpuTypes.push(entry.gpuType);
  }
  gpuTypes.sort(compareGpuTypes);
  const gpu = trend.gpu !== null && gpuTypes.includes(trend.gpu) ? trend.gpu : (elementAt(gpuTypes, 0) ?? null);
  const userLines = linesForGpu(userTrends, gpu);
  const customLines = linesForGpu(customTrends, gpu);
  const lines: TrendLine[] = [...userLines];
  let hasCustomSelection = false;
  for (const option of trend.selected) {
    if (option.kind !== "custom") continue;
    hasCustomSelection = true;
    const line = customLines.find((l) => l.source.kind === "custom" && l.source.model === option.model);
    if (line !== undefined) lines.push(line);
  }
  const fastestLines = linesForGpu(fastestTrends, gpu);
  lines.push(...fastestLines);
  const options = listOptions(st, trend, id, customLines);
  if (trend.activeOption >= options.length) trend.activeOption = -1;
  const noReference = !hasCustomSelection && fastestTrends === null;
  let body: Body;
  // Nothing selected and no fastest line to show (not loaded, failed, or empty): ask.
  if (trend.selected.length === 0 && fastestLines.length === 0) body = { type: "hint", text: "Select users to view their performance trends" };
  else if (user.type === "loading") body = { type: "loading" };
  else if (user.type === "error") body = { type: "error", text: user.message };
  else if (noReference && (userTrends === null || userTrends.length === 0)) body = { type: "hint", text: "No data available for selected users" };
  else if (noReference && userLines.length === 0) body = { type: "hint", text: `No ${gpu} data available for selected users` };
  else if (gpu === null) body = { type: "blank" };
  else if (echarts.type === "error") body = { type: "error", text: `Failed to load the chart: ${echarts.message}` };
  else body = { type: "chart", gpu };

  // DOM writes: the combobox.
  dom.stamp++;
  const listOpen = inputFocused && !trend.listDismissed;
  const searching = st.data.trendSearch.type === "loading";
  const empty = trend.selected.length === 0 && trend.searchText === "";
  dom.box.className = empty ? "trend-field trend-combo-box trend-field-empty" : "trend-field trend-combo-box";
  placeChips(dom, trend.selected);
  if (dom.input.value !== trend.searchText) dom.input.value = trend.searchText;
  dom.input.setAttribute("aria-expanded", listOpen ? "true" : "false");
  if (listOpen && trend.activeOption >= 0) dom.input.setAttribute("aria-activedescendant", `trend-option-${trend.activeOption}`);
  else dom.input.removeAttribute("aria-activedescendant");
  dom.searchSpinner.style.display = searching ? "block" : "none";
  dom.toggle.title = listOpen ? "Close" : "Open";
  dom.toggle.setAttribute("aria-label", listOpen ? "Close" : "Open");
  dom.toggle.style.transform = listOpen ? "rotate(180deg)" : "none";
  dom.listbox.style.display = listOpen ? "block" : "none";
  placeOptions(dom, options, trend.activeOption);
  dom.listNote.style.display = options.length === 0 ? "block" : "none";
  writeText(dom.listNoteText, searching ? "Loading…" : "No contestants found");

  // The other controls.
  writeGpuSelect(dom, gpuTypes, gpu);
  dom.topFive.style.display = gpu === null ? "none" : "inline-flex";
  dom.topFive.disabled = user.type === "loading";
  writeText(dom.topFiveText, user.type === "loading" ? "Loading..." : " Load Top 5 ");
  dom.modeBest.checked = trend.mode === "best";
  dom.modeAll.checked = trend.mode === "all";
  dom.clip.checked = trend.clip;

  // The chart area and the axis inputs.
  writeBody(dom.body, body);
  dom.host.style.display = body.type === "chart" ? "block" : "none";
  dom.axes.style.display = body.type === "chart" ? "flex" : "none";
  const axisValues: AxisInputs = { ...zoomInputs(trend.zoom), ...trend.drafts };
  for (const field of AXIS_FIELDS) {
    const axis = dom.axis[field];
    const value = axisValues[field];
    // Compare first: rewriting a date input mid-edit would drop its partially typed segments.
    if (axis.input.value !== value) axis.input.value = value;
    axis.field.className = axis.restsWhenEmpty && value === "" ? `${axis.className} trend-field-empty` : axis.className;
  }
  if (body.type === "chart") {
    switch (echarts.type) {
      case "idle":
        fx.run.push(loadECharts);
        break;
      case "loaded":
        drawChart(st, dom, echarts.init, { lines, mode: trend.mode, gpu: body.gpu, zoom: trend.zoom, legend: trend.legend, clip: trend.clip, dark: frame.dark });
        break;
      case "loading":
      case "error":
        break;
    }
  }

  dom.shown = { options, topFive: topFive(inputs.rankings, gpu), listOpen, closed: inputs.closed };
  return dom.root;
}
