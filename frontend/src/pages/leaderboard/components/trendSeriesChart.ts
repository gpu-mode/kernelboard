import type {
  DataZoomComponentOption,
  EChartsOption,
  LineSeriesOption,
  TooltipComponentFormatterCallbackParams,
} from "echarts";
import { formatMicrosecondsNum } from "../../../lib/utils/ranking";
import { hashString } from "../../../lib/utils/color";
import { elementAt } from "../../../lib/utils/array";
import { formatTrendTooltip } from "./formatTrendTooltip";
import {
  pointRecord,
  pointTime,
  type AxisRange,
  type ChartSeries,
  type LegendSelection,
  type Zoom,
  type ZoomEventItem,
} from "./trendSeries";

// ECharts boundary: option building and event payload parsing for the trend chart.

export const X_INSIDE_ZOOM_ID = "x-inside";
export const Y_INSIDE_ZOOM_ID = "y-inside";
export const X_SLIDER_ZOOM_ID = "x-slider";
export const Y_SLIDER_ZOOM_ID = "y-slider";

const FASTEST_COLOR = "#FFD700";

function hashStringToColor(str: string): string {
  const hash = hashString(str);
  const hue = hash % 360;
  const saturation = 65 + ((hash >>> 8) % 20);
  const lightness = 45 + ((hash >>> 16) % 15);
  return `hsl(${hue}, ${saturation}%, ${lightness}%)`;
}

function seriesOption(series: ChartSeries): LineSeriesOption {
  const data = series.points.map((point): [number, number] => [pointTime(point), pointRecord(point).score]);
  const source = series.line.source;
  switch (source.kind) {
    case "user":
    case "custom": {
      // Custom colors hash the legacy "custom_<model>" id so existing colors don't shift.
      const color = hashStringToColor(source.kind === "user" ? source.userId : `custom_${source.model}`);
      return {
        name: series.line.name,
        type: "line",
        data,
        smooth: true,
        symbol: "circle",
        symbolSize: 8,
        lineStyle: { width: 2, color },
        itemStyle: { color },
      };
    }
    case "fastest":
      return {
        name: series.line.name,
        type: "line",
        data,
        smooth: true,
        symbol: "diamond",
        symbolSize: 10,
        lineStyle: { width: 3, color: FASTEST_COLOR, type: "solid" },
        itemStyle: { color: FASTEST_COLOR },
        z: 10, // drawn on top
      };
  }
}

// Feed one owned range to every dataZoom on that axis. An unpinned end is the full extent.
function zoomRangeOption(range: AxisRange) {
  return {
    ...(range.start === null ? { start: 0 } : { startValue: range.start }),
    ...(range.end === null ? { end: 100 } : { endValue: range.end }),
  };
}

export type TrendChartView = {
  gpuType: string;
  zoom: Zoom;
  legend: LegendSelection;
  clip: boolean;
  isDark: boolean;
};

export function buildTrendChartOption(series: ChartSeries[], view: TrendChartView): EChartsOption {
  const { isDark } = view;
  const textColor = isDark ? "#e0e0e0" : "#333";
  const filterMode = view.clip ? "filter" : "none";
  const sliderStyle = {
    filterMode,
    showDataShadow: false,
    borderColor: isDark ? "#555" : "#ccc",
    backgroundColor: isDark ? "#333" : "#f5f5f5",
    fillerColor: isDark ? "rgba(100,100,100,0.3)" : "rgba(200,200,200,0.3)",
    handleStyle: { color: isDark ? "#888" : "#aaa" },
    textStyle: { color: textColor },
  } as const;
  const dataZoom: DataZoomComponentOption[] = [
    { id: X_INSIDE_ZOOM_ID, type: "inside", xAxisIndex: 0, filterMode, ...zoomRangeOption(view.zoom.x) },
    { id: Y_INSIDE_ZOOM_ID, type: "inside", yAxisIndex: 0, filterMode, ...zoomRangeOption(view.zoom.y) },
    {
      id: X_SLIDER_ZOOM_ID,
      type: "slider",
      xAxisIndex: 0,
      bottom: 40,
      height: 20,
      ...sliderStyle,
      ...zoomRangeOption(view.zoom.x),
    },
    {
      id: Y_SLIDER_ZOOM_ID,
      type: "slider",
      yAxisIndex: 0,
      right: 10,
      width: 20,
      ...sliderStyle,
      ...zoomRangeOption(view.zoom.y),
    },
  ];
  const legendShowsSelection = Object.keys(view.legend).length > 0;

  return {
    title: {
      text: `Performance Trend (${view.gpuType})`,
      left: "center",
      textStyle: { fontSize: 16, fontWeight: "bold", color: textColor },
    },
    toolbox: {
      feature: {
        dataZoom: { yAxisIndex: 0, title: { zoom: "Box Zoom", back: "Reset Zoom" } },
        restore: { title: "Reset All" },
        saveAsImage: { title: "Save as Image" },
      },
      right: 80,
      top: 10,
      iconStyle: { borderColor: textColor },
      emphasis: { iconStyle: { borderColor: isDark ? "#fff" : "#000" } },
    },
    tooltip: {
      trigger: "item",
      // Read the hovered point from our own series rather than ECharts' copy of the data.
      formatter: (params: TooltipComponentFormatterCallbackParams) => {
        // trigger "item" always passes a single point
        if (Array.isArray(params)) return "";
        const hovered = params.seriesIndex === undefined ? undefined : elementAt(series, params.seriesIndex);
        const point = hovered === undefined ? undefined : elementAt(hovered.points, params.dataIndex);
        if (point === undefined) return "";
        const record = pointRecord(point);
        return formatTrendTooltip({
          userName: record.userName,
          gpuType: record.gpuType,
          time: pointTime(point),
          score: record.score,
        });
      },
    },
    legend: {
      data: series.map((s) => s.line.name),
      bottom: 0,
      textStyle: { color: textColor },
      ...(legendShowsSelection && { selected: view.legend }),
    },
    grid: { left: "5%", right: 60, bottom: 100, top: "15%", containLabel: true },
    xAxis: {
      type: "time",
      name: "Submission Time",
      nameLocation: "middle",
      nameGap: 30,
      nameTextStyle: { color: textColor },
      axisLabel: {
        color: textColor,
        formatter: (value: number) => {
          const date = new Date(value);
          return `${date.getMonth() + 1}/${date.getDate()}`;
        },
      },
      axisLine: { lineStyle: { color: textColor } },
    },
    yAxis: {
      type: "value",
      name: "Score (lower is better)",
      nameLocation: "middle",
      nameGap: 90,
      nameTextStyle: { color: textColor },
      axisLabel: {
        color: textColor,
        formatter: (value: number) => `${formatMicrosecondsNum(value)}μs`,
      },
      axisLine: { lineStyle: { color: textColor } },
      splitLine: { lineStyle: { color: isDark ? "#444" : "#ccc" } },
    },
    dataZoom,
    series: series.map(seriesOption),
  };
}

// The `datazoom` event carries the dispatched dataZoom action payload, untyped by ECharts.
// Inside and slider zooms report percents (`start`/`end`); toolbox box zoom and its "back"
// report values (`startValue`/`endValue`). Several components can arrive together in `batch`.
function isObject(value: unknown): value is object {
  return typeof value === "object" && value !== null;
}

function readNumber(part: object, key: "start" | "end" | "startValue" | "endValue"): number | null {
  const value: unknown = Reflect.get(part, key);
  return typeof value === "number" ? value : null;
}

function zoomAxis(dataZoomId: string): "x" | "y" | null {
  switch (dataZoomId) {
    case X_INSIDE_ZOOM_ID:
    case X_SLIDER_ZOOM_ID:
      return "x";
    case Y_INSIDE_ZOOM_ID:
    case Y_SLIDER_ZOOM_ID:
      return "y";
    default:
      // Toolbox box zoom injects internal dataZoom components whose ids end in the axis.
      if (dataZoomId.endsWith("xAxis0")) return "x";
      if (dataZoomId.endsWith("yAxis0")) return "y";
      return null;
  }
}

export function parseDataZoomEvent(event: unknown): ZoomEventItem[] {
  if (!isObject(event)) return [];
  const batch: unknown = Reflect.get(event, "batch");
  const parts: unknown[] = Array.isArray(batch) ? batch : [event];
  const items: ZoomEventItem[] = [];
  for (const part of parts) {
    if (!isObject(part)) continue;
    const dataZoomId: unknown = Reflect.get(part, "dataZoomId");
    const axis = typeof dataZoomId === "string" ? zoomAxis(dataZoomId) : null;
    if (axis === null) continue;
    const startValue = readNumber(part, "startValue");
    const endValue = readNumber(part, "endValue");
    const start = readNumber(part, "start");
    const end = readNumber(part, "end");
    if (startValue !== null && endValue !== null) {
      items.push({ axis, range: { kind: "value", start: startValue, end: endValue } });
    } else if (start !== null && end !== null) {
      items.push({ axis, range: { kind: "percent", start, end } });
    }
  }
  return items;
}
