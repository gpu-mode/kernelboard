import { elementAt } from "./array";

function lowbias32(n: number): number {
  n = Math.imul((n >>> 16) ^ n, 0x21f0aaad);
  n = Math.imul((n >>> 15) ^ n, 0xd35a2d97);
  return (n >>> 15) ^ n;
}

export function hashString(str: string): number {
  let n = 0;
  for (let i = 0; i < str.length; i++) {
    n = lowbias32(n ^ str.charCodeAt(i));
  }
  return n >>> 0;
}

const colors = [
  "#FF6B6B", // coral
  "#4ECDC4", // turquoise
  "#45B7D1", // sky blue
  "#96CEB4", // gray aquamarine
  "#FFEEAD", // pale yellow
  "#D4A5A5", // dusky rose
  "#9B5DE5", // purple
  "#F15BB5", // medium pink
  "#00BBF9", // bright blue
  "#00F5D4", // aquamarine
] as const;

export function toColor(name: string): string {
  // `%` keeps the index in range; the fallback only satisfies the checker.
  return elementAt(colors, hashString(name) % colors.length) ?? colors[0];
}
