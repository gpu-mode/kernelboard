// The ECharts chunk: trendChart.ts imports this module lazily, when the chart first mounts.
// Only the chart features the trend chart uses are registered, not the full ECharts bundle.
import { LineChart } from "echarts/charts";
import {
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  TitleComponent,
  ToolboxComponent,
  TooltipComponent,
} from "echarts/components";
import { init, use, type ECharts } from "echarts/core";
import { CanvasRenderer } from "echarts/renderers";

use([LineChart, DataZoomComponent, GridComponent, LegendComponent, TitleComponent, ToolboxComponent, TooltipComponent, CanvasRenderer]);

export type TrendEChart = ECharts;

/** A chart on `host` with an explicit size, so ECharts never measures the DOM itself. */
export function initTrendChart(host: HTMLDivElement, width: number, height: number): TrendEChart {
  return init(host, null, { width, height });
}
