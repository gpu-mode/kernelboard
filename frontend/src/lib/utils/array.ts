/**
 * `items[index]`, typed as possibly missing regardless of
 * `noUncheckedIndexedAccess`. Stand-in for `Array.prototype.at`, which our
 * ES2020 lib target doesn't declare; unlike `.at`, negative indices miss.
 */
export function elementAt<T>(items: readonly T[], index: number): T | undefined {
  return items[index];
}
