import { formatMicroseconds } from "../../../lib/utils/ranking";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case '"':
        return "&quot;";
      default:
        return "&#39;";
    }
  });
}

export type TrendTooltip = {
  userName: string;
  gpuType: string;
  time: number; // chart x: the submission time, or the day for best-over-time points
  score: number;
};

export function formatTrendTooltip(tooltip: TrendTooltip): string {
  // ECharts inserts formatter strings as HTML, unlike React text children.
  const name = escapeHtml(tooltip.userName);
  const gpu = escapeHtml(tooltip.gpuType === "" ? "Unknown" : tooltip.gpuType);
  const date = escapeHtml(new Date(tooltip.time).toLocaleString());
  return `<strong>${name}</strong><br/>GPU Type: ${gpu}<br/>Time: ${date}<br/>Score: ${formatMicroseconds(tooltip.score)}`;
}
