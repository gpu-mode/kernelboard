// --- Helpers ---
export function fmt(ts: string | null) {
  if (ts === null) return "—";
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleString();
}
