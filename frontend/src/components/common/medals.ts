// Podium medal data, shared by RankBadge (medal.tsx) and plain-text callers.

export type Medal = {
  label: string;
  // Fill/border tint, plus a text color per mode that keeps >= 4.5:1 on the tint.
  base: string;
  text: { light: string; dark: string };
};

const MEDALS: [Medal, Medal, Medal] = [
  { label: "Gold medal", base: "#d4a72c", text: { light: "#7a5000", dark: "#f2cc60" } },
  { label: "Silver medal", base: "#8c959f", text: { light: "#424a53", dark: "#d0d7de" } },
  { label: "Bronze medal", base: "#c4743a", text: { light: "#8a3f0d", dark: "#f0a46c" } },
];

/** The medal for a podium rank (1-3), or null for every other rank. */
export function getMedal(rank: number): Medal | null {
  switch (rank) {
    case 1:
      return MEDALS[0];
    case 2:
      return MEDALS[1];
    case 3:
      return MEDALS[2];
    default:
      return null;
  }
}

/** The medal emoji for a podium rank (1-3), or null for every other rank. */
export function getMedalIcon(rank: number): string | null {
  switch (rank) {
    case 1:
      return "🥇";
    case 2:
      return "🥈";
    case 3:
      return "🥉";
    default:
      return null;
  }
}
