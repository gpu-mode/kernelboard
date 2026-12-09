import { afterEach, expect, test } from "vitest";
import * as echarts from "echarts/core";
import { LineChart } from "echarts/charts";
import {
  DataZoomComponent, GridComponent, LegendComponent, TitleComponent,
  ToolboxComponent, TooltipComponent,
} from "echarts/components";
import { SVGRenderer } from "echarts/renderers";
import { elementAt } from "../../lib/utils/array";
import {
  NO_ZOOM,
  applyZoomEvent,
  buildSeries,
  type ChartSeries,
  type DisplayMode,
  type LegendSelection,
  type TrendLine,
  type TrendPoint,
  type Zoom,
} from "./trendSeries";
import {
  X_INSIDE_ZOOM_ID,
  Y_INSIDE_ZOOM_ID,
  buildTrendChartOption,
  parseClickEvent,
  parseDataZoomEvent,
  parseLegendSelectEvent,
} from "./trendSeriesChart";

// ECharts is the oracle here: our percent→value zoom conversion must land exactly where
// ECharts puts the window, or feeding the owned zoom back would make the chart jump.

echarts.use([
  LineChart, DataZoomComponent, GridComponent, LegendComponent,
  TitleComponent, ToolboxComponent, TooltipComponent, SVGRenderer,
]);
// jsdom has no canvas to measure label text with; widths don't affect zoom math.
echarts.setPlatformAPI({ measureText: (text: string) => ({ width: text.length * 7 }) });

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2025, 0, 10);

function line(userId: string, samples: Array<[number, number]>): TrendLine {
  const points = samples.map(([day, score], i): TrendPoint => ({
    time: T0 + day * DAY + i * 3600_000,
    score,
    submissionId: i,
    userName: userId,
    gpuType: "H100",
  }));
  const first = elementAt(points, 0);
  if (first === undefined) throw new Error("empty line");
  return { source: { kind: "user", userId }, name: userId, points: [first, ...points.slice(1)] };
}

const LINES = [
  line("a", [[0, 0.004], [1, 0.003], [4, 0.0025], [8, 0.001]]),
  line("b", [[2, 0.009], [3, 0.006], [6, 0.005]]),
  line("c", [[5, 0.02], [7, 0.002]]),
];

const charts: echarts.ECharts[] = [];
afterEach(() => {
  for (const chart of charts.splice(0)) chart.dispose();
});

function windowOf(chart: echarts.ECharts, id: string): [number, number] {
  const dataZoom: unknown = chart.getOption()["dataZoom"];
  if (!Array.isArray(dataZoom)) throw new Error("no dataZoom");
  const entries: unknown[] = dataZoom;
  for (const entry of entries) {
    if (typeof entry !== "object" || entry === null) continue;
    if (!("id" in entry) || !("startValue" in entry) || !("endValue" in entry)) continue;
    const { startValue, endValue } = entry;
    if (entry.id === id && typeof startValue === "number" && typeof endValue === "number") {
      return [startValue, endValue];
    }
  }
  throw new Error(`no window for ${id}`);
}

function setup(mode: DisplayMode, legend: LegendSelection, clip: boolean) {
  const series: ChartSeries[] = buildSeries(LINES, mode);
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 800, height: 500 });
  charts.push(chart);
  let zoom: Zoom = NO_ZOOM;
  const render = () =>
    chart.setOption(buildTrendChartOption(series, { gpuType: "H100", zoom, legend, clip, isDark: false }), {
      replaceMerge: ["series"],
    });
  chart.on("datazoom", (event: unknown) => {
    zoom = applyZoomEvent(zoom, parseDataZoomEvent(event), series, legend, clip);
  });
  render();
  return { chart, render, zoom: () => zoom };
}

const zoomCases: Array<{ mode: DisplayMode; clip: boolean; legend: LegendSelection }> = [
  { mode: "all", clip: false, legend: {} },
  { mode: "all", clip: true, legend: {} },
  { mode: "best", clip: true, legend: { b: false } },
  { mode: "best", clip: false, legend: { c: false } },
];
test.each(zoomCases)(
  "owned zoom matches ECharts' window and survives re-render ($mode, clip=$clip)",
  ({ mode, clip, legend }) => {
    const { chart, render, zoom } = setup(mode, legend, clip);
    const gestures = [
      [{ dataZoomId: X_INSIDE_ZOOM_ID, start: 20, end: 70 }, { dataZoomId: Y_INSIDE_ZOOM_ID, start: 10, end: 90 }],
      [{ dataZoomId: Y_INSIDE_ZOOM_ID, start: 30, end: 60 }],
      [{ dataZoomId: X_INSIDE_ZOOM_ID, start: 5, end: 95 }],
      // c's 0.02 peak (day 5) falls outside this x window: when clipping, y's extent shrinks.
      [{ dataZoomId: X_INSIDE_ZOOM_ID, start: 0, end: 40 }, { dataZoomId: Y_INSIDE_ZOOM_ID, start: 20, end: 80 }],
    ];
    for (const batch of gestures) {
      chart.dispatchAction({ type: "dataZoom", batch });
      const expected = { x: windowOf(chart, X_INSIDE_ZOOM_ID), y: windowOf(chart, Y_INSIDE_ZOOM_ID) };
      const owned = zoom();
      expect(owned.x.start).toBeCloseTo(expected.x[0], 0);
      expect(owned.x.end).toBeCloseTo(expected.x[1], 0);
      expect(owned.y.start).toBeCloseTo(expected.y[0], 12);
      expect(owned.y.end).toBeCloseTo(expected.y[1], 12);
      render();
      expect(windowOf(chart, X_INSIDE_ZOOM_ID)).toEqual(expected.x);
      expect(windowOf(chart, Y_INSIDE_ZOOM_ID)[0]).toBeCloseTo(expected.y[0], 12);
      expect(windowOf(chart, Y_INSIDE_ZOOM_ID)[1]).toBeCloseTo(expected.y[1], 12);
    }
  },
);

test("removed series don't linger after re-render", () => {
  const chart = echarts.init(null, null, { renderer: "svg", ssr: true, width: 800, height: 500 });
  charts.push(chart);
  const view = { gpuType: "H100", zoom: NO_ZOOM, legend: {}, clip: false, isDark: false };
  chart.setOption(buildTrendChartOption(buildSeries(LINES, "all"), view), { replaceMerge: ["series"] });
  chart.setOption(buildTrendChartOption(buildSeries(LINES.slice(0, 1), "all"), view), { replaceMerge: ["series"] });
  const series: unknown = chart.getOption()["series"];
  expect(Array.isArray(series) ? series.length : -1).toBe(1);
});

test("parses single, batched and toolbox dataZoom payloads; ignores unknown components", () => {
  expect(parseDataZoomEvent({ type: "datazoom", dataZoomId: "x-slider", start: 10, end: 20 })).toEqual([
    { axis: "x", range: { kind: "percent", start: 10, end: 20 } },
  ]);
  expect(
    parseDataZoomEvent({
      type: "datazoom",
      batch: [
        { dataZoomId: "\u0000_ec_\u0000toolbox-dataZoom_xAxis0", startValue: 5, endValue: 9 },
        { dataZoomId: "\u0000_ec_\u0000toolbox-dataZoom_yAxis0", startValue: 0.1, endValue: 0.2 },
        { dataZoomId: "someone-else", start: 0, end: 50 },
        { dataZoomId: "y-inside", start: 0 },
      ],
    }),
  ).toEqual([
    { axis: "x", range: { kind: "value", start: 5, end: 9 } },
    { axis: "y", range: { kind: "value", start: 0.1, end: 0.2 } },
  ]);
  expect(parseDataZoomEvent(null)).toEqual([]);
});


test("lines drawn together never share a color, and fastest stays gold", () => {
  const many: TrendLine[] = [];
  for (const id of ["Alice", "Bob", "Charlie", "Dave", "Eve", "Frank", "Grace", "Heidi", "Ivan"]) {
    many.push(line(id, [[0, 0.004], [3, 0.002]]));
  }
  const fastestPoints = LINES[0]?.points;
  if (fastestPoints === undefined) throw new Error("fixture");
  many.splice(2, 0, { source: { kind: "fastest" }, name: "fastest", points: fastestPoints });
  const option = buildTrendChartOption(buildSeries(many, "all"), {
    gpuType: "H100", zoom: NO_ZOOM, legend: {}, clip: false, isDark: true,
  });
  const series = Array.isArray(option.series) ? option.series : [];
  const userColors: unknown[] = [];
  let fastestColor: unknown = null;
  for (const s of series) {
    const color = "lineStyle" in s ? s.lineStyle.color : undefined;
    if (s.name === "fastest") fastestColor = color;
    else userColors.push(color);
  }
  expect(userColors).toHaveLength(9);
  expect(new Set(userColors).size).toBe(9);
  expect(fastestColor).toBe("#FFD700");
});

test("parses legendselectchanged and series click payloads; ignores anything else", () => {
  expect(parseLegendSelectEvent({ name: "a", selected: { a: false, b: true, junk: 1 } })).toEqual({ a: false, b: true });
  expect(parseLegendSelectEvent({ name: "a" })).toBeNull();
  expect(parseLegendSelectEvent(undefined)).toBeNull();
  expect(parseClickEvent({ componentType: "series", seriesIndex: 2, dataIndex: 7 })).toEqual({ seriesIndex: 2, dataIndex: 7 });
  expect(parseClickEvent({ componentType: "legend", seriesIndex: 2, dataIndex: 7 })).toBeNull();
  expect(parseClickEvent({ componentType: "series", seriesIndex: 2 })).toBeNull();
  expect(parseClickEvent("click")).toBeNull();
});
