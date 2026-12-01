import { formatMicroseconds } from "../../../lib/utils/ranking";

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return entities[character];
  });
}

export function formatTrendTooltip(params: {
  value: [number, number];
  data: { gpu_type?: string | null; user_name?: string | null };
  seriesName: string;
}): string {
  // ECharts inserts formatter strings as HTML, unlike React text children.
  const name = escapeHtml(params.data.user_name || params.seriesName);
  const gpu = escapeHtml(params.data.gpu_type || "Unknown");
  const date = escapeHtml(new Date(params.value[0]).toLocaleString());
  return `<strong>${name}</strong><br/>GPU Type: ${gpu}<br/>Time: ${date}<br/>Score: ${formatMicroseconds(params.value[1])}`;
}
