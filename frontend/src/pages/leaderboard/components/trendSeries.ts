import type { CustomTrendResponse, FastestTrendResponse, UserTrendResponse } from "../../../api/api";
import { elementAt } from "../../../lib/utils/array";
import type { NavigationItem, SelectedSubmission } from "./submissionTypes";

export const CUSTOM_ENTRY_PREFIX = "KernelAgent";
export const FASTEST_TREND_LABEL = "⚡ Fastest (All Users)";
const DAY_MS = 24 * 60 * 60 * 1000;

// ---------- Normalized trend data (parsed once, at fetch time) ----------

export type TrendPoint = {
  time: number; // ms since epoch
  score: number; // seconds
  submissionId: number;
  userName: string; // never empty: falls back to the line's name
  gpuType: string;
};

export type TrendSource =
  | { kind: "user"; userId: string }
  | { kind: "custom"; model: string }
  | { kind: "fastest" };

type NonEmpty<T> = [T, ...T[]];

export type TrendLine = {
  source: TrendSource;
  name: string;
  points: NonEmpty<TrendPoint>; // sorted by time
};

export type GpuTrends = Array<{ gpuType: string; lines: TrendLine[] }>;

type RawTrendPoint = {
  score: string | number;
  submission_id: number;
  submission_time: string;
  gpu_type: string;
  user_name?: string;
};

function lineName(source: TrendSource, firstUserName: string): string {
  switch (source.kind) {
    case "user":
      return firstUserName === "" ? source.userId : firstUserName;
    case "custom":
      return `${CUSTOM_ENTRY_PREFIX} - ${source.model}`;
    case "fastest":
      return FASTEST_TREND_LABEL;
  }
}

function isNonEmpty<T>(items: T[]): items is NonEmpty<T> {
  return items.length > 0;
}

export function parseTrendLine(source: TrendSource, raw: RawTrendPoint[]): TrendLine | null {
  const points: TrendPoint[] = [];
  for (const p of raw) {
    const time = Date.parse(p.submission_time);
    // Custom/user scores arrive as decimal strings, fastest scores as numbers.
    const score = typeof p.score === "number" ? p.score : parseFloat(p.score);
    // A point the chart can't place is dropped here rather than drawn as NaN.
    if (!Number.isFinite(time) || !Number.isFinite(score)) continue;
    points.push({
      time,
      score,
      submissionId: p.submission_id,
      userName: p.user_name ?? "",
      gpuType: p.gpu_type,
    });
  }
  if (!isNonEmpty(points)) return null;
  points.sort((a, b) => a.time - b.time);
  const name = lineName(source, points[0].userName);
  for (const p of points) {
    if (p.userName === "") p.userName = name;
  }
  return { source, name, points };
}

function parseTimeSeries(
  timeSeries: UserTrendResponse["time_series"], // same shape as CustomTrendResponse's
  sourceFor: (key: string) => TrendSource,
): GpuTrends {
  const result: GpuTrends = [];
  for (const [gpuType, byKey] of Object.entries(timeSeries)) {
    const lines: TrendLine[] = [];
    for (const [key, raw] of Object.entries(byKey)) {
      const line = parseTrendLine(sourceFor(key), raw);
      if (line !== null) lines.push(line);
    }
    result.push({ gpuType, lines });
  }
  return result;
}

export function parseUserTrend(response: UserTrendResponse): GpuTrends {
  return parseTimeSeries(response.time_series, (userId) => ({ kind: "user", userId }));
}

export function parseCustomTrend(response: CustomTrendResponse): GpuTrends {
  return parseTimeSeries(response.time_series, (model) => ({ kind: "custom", model }));
}

export function parseFastestTrend(response: FastestTrendResponse): GpuTrends {
  const result: GpuTrends = [];
  for (const [gpuType, { fastest }] of Object.entries(response.time_series)) {
    const line = parseTrendLine({ kind: "fastest" }, fastest);
    result.push({ gpuType, lines: line === null ? [] : [line] });
  }
  return result;
}

export function linesForGpu(trends: GpuTrends | null, gpuType: string | null): TrendLine[] {
  if (trends === null || gpuType === null) return [];
  for (const entry of trends) {
    if (entry.gpuType === gpuType) return entry.lines;
  }
  return [];
}

// The GPU whose data covers the most users; ties go to the first in `sortedGpuTypes`.
export function gpuWithMostUsers(trends: GpuTrends, sortedGpuTypes: string[]): string | null {
  let best: string | null = null;
  let bestCount = -1;
  for (const gpuType of sortedGpuTypes) {
    const count = linesForGpu(trends, gpuType).length;
    if (count > bestCount) {
      best = gpuType;
      bestCount = count;
    }
  }
  return best;
}

// ---------- Chart series ----------

export type DisplayMode = "best" | "all";

// What one plotted point stands for. A daily-best point is a UTC day sampled with the
// record that held on that day.
export type ChartPoint =
  | { kind: "submission"; submission: TrendPoint }
  | { kind: "dailyBest"; day: number; best: TrendPoint };

export type ChartSeries = { line: TrendLine; points: ChartPoint[] };

export function pointTime(point: ChartPoint): number {
  switch (point.kind) {
    case "submission":
      return point.submission.time;
    case "dailyBest":
      return point.day;
  }
}

export function pointRecord(point: ChartPoint): TrendPoint {
  switch (point.kind) {
    case "submission":
      return point.submission;
    case "dailyBest":
      return point.best;
  }
}

function utcMidnight(time: number): number {
  return Math.floor(time / DAY_MS) * DAY_MS;
}

// One point per UTC day from the first submission's day to the last one's, holding the
// best (lowest) score so far; ties keep the earlier record. If `globalEnd` falls on a
// later day, one more point extends the line flat to that day.
export function toDailyBestSeries(points: NonEmpty<TrendPoint>, globalEnd: number | null): ChartPoint[] {
  const result: ChartPoint[] = [];
  let best = points[0];
  let day = utcMidnight(best.time);
  for (const point of points) {
    // Loop invariant: every day before `day` has been emitted with the record as of its end.
    const pointDay = utcMidnight(point.time);
    for (; day < pointDay; day += DAY_MS) result.push({ kind: "dailyBest", day, best });
    if (point.score < best.score) best = point;
  }
  result.push({ kind: "dailyBest", day, best });
  if (globalEnd !== null) {
    const endDay = utcMidnight(globalEnd);
    if (endDay > day) result.push({ kind: "dailyBest", day: endDay, best });
  }
  return result;
}

export function buildSeries(lines: TrendLine[], mode: DisplayMode): ChartSeries[] {
  switch (mode) {
    case "all":
      return lines.map((line) => ({
        line,
        points: line.points.map((submission) => ({ kind: "submission", submission })),
      }));
    case "best": {
      // Contestant lines extend flat to the latest contestant submission. The fastest
      // line is a reference: it's extended too, but doesn't push the end out.
      let globalEnd: number | null = null;
      for (const line of lines) {
        if (line.source.kind === "fastest") continue;
        for (const point of line.points) {
          if (globalEnd === null || point.time > globalEnd) globalEnd = point.time;
        }
      }
      return lines.map((line) => ({ line, points: toDailyBestSeries(line.points, globalEnd) }));
    }
  }
}

// ---------- Click → submission sidebar ----------

function navigationItem(point: ChartPoint): NavigationItem {
  const record = pointRecord(point);
  const item: NavigationItem = {
    submissionId: record.submissionId,
    userName: record.userName,
    fileName: `submission_${record.submissionId}.py`,
    timestamp: pointTime(point),
    score: record.score,
  };
  switch (point.kind) {
    case "submission":
      return item;
    case "dailyBest":
      return { ...item, originalTimestamp: record.time };
  }
}

export type SubmissionNavigation = {
  submission: SelectedSubmission;
  navItems: NavigationItem[];
  index: number;
};

export function submissionNavigation(series: ChartSeries, dataIndex: number): SubmissionNavigation | null {
  const navItems = series.points.map(navigationItem);
  const item = elementAt(navItems, dataIndex);
  if (item === undefined) return null;
  return {
    submission: { ...item, isFastest: series.line.source.kind === "fastest" },
    navItems,
    index: dataIndex,
  };
}

// ---------- Zoom ----------

// Ends in axis units (x: ms, y: seconds). null = that end isn't pinned (full extent).
export type AxisRange = { start: number | null; end: number | null };
export type Zoom = { x: AxisRange; y: AxisRange };
export const NO_ZOOM: Zoom = { x: { start: null, end: null }, y: { start: null, end: null } };

export type LegendSelection = Record<string, boolean>;

// A raw range reported by one ECharts dataZoom event item.
export type ZoomRange =
  | { kind: "percent"; start: number; end: number }
  | { kind: "value"; start: number; end: number };
export type ZoomEventItem = { axis: "x" | "y"; range: ZoomRange };

type Extent = { min: number; max: number };

function isShown(series: ChartSeries, legend: LegendSelection): boolean {
  return legend[series.line.name] !== false;
}

// Mirrors ECharts' dataZoom AxisProxy: percents are relative to the data extent of the
// legend-visible series. x goes first; y's extent only counts points inside the x window
// when clipping (filterMode "filter"), and a value axis without `scale` crosses zero.
export function xExtent(series: ChartSeries[], legend: LegendSelection): Extent | null {
  let min = Infinity;
  let max = -Infinity;
  for (const s of series) {
    if (!isShown(s, legend)) continue;
    for (const point of s.points) {
      const time = pointTime(point);
      if (time < min) min = time;
      if (time > max) max = time;
    }
  }
  return min <= max ? { min, max } : null;
}

export function yExtent(series: ChartSeries[], legend: LegendSelection, xWindow: Extent | null): Extent | null {
  let min = Infinity;
  let max = -Infinity;
  for (const s of series) {
    if (!isShown(s, legend)) continue;
    for (const point of s.points) {
      const time = pointTime(point);
      if (xWindow !== null && (time < xWindow.min || time > xWindow.max)) continue;
      const score = pointRecord(point).score;
      if (score < min) min = score;
      if (score > max) max = score;
    }
  }
  if (min > max) return null;
  return { min: Math.min(min, 0), max: Math.max(max, 0) };
}

function resolveRange(range: ZoomRange | null, current: AxisRange, extent: Extent | null): AxisRange {
  if (range !== null) {
    switch (range.kind) {
      case "value":
        return { start: range.start, end: range.end };
      case "percent":
        if (extent === null) return current;
        return {
          start: extent.min + (range.start / 100) * (extent.max - extent.min),
          end: extent.min + (range.end / 100) * (extent.max - extent.min),
        };
    }
  }
  // An axis the event didn't touch gets pinned at its current window, so the zoom stays put
  // in value space when series are added or removed later.
  return {
    start: current.start ?? extent?.min ?? null,
    end: current.end ?? extent?.max ?? null,
  };
}

function lastRangeFor(items: ZoomEventItem[], axis: "x" | "y"): ZoomRange | null {
  let range: ZoomRange | null = null;
  for (const item of items) {
    if (item.axis === axis) range = item.range;
  }
  return range;
}

// The zoom after ECharts reports a dataZoom event, in value space.
export function applyZoomEvent(
  zoom: Zoom,
  items: ZoomEventItem[],
  series: ChartSeries[],
  legend: LegendSelection,
  clip: boolean,
): Zoom {
  const xExt = xExtent(series, legend);
  const x = resolveRange(lastRangeFor(items, "x"), zoom.x, xExt);
  const xWindow = clip && xExt !== null ? { min: x.start ?? xExt.min, max: x.end ?? xExt.max } : null;
  const y = resolveRange(lastRangeFor(items, "y"), zoom.y, yExtent(series, legend, xWindow));
  return { x, y };
}
