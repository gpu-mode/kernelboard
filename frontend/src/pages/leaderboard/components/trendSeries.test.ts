import { describe, expect, test } from "vitest";
import { elementAt } from "../../../lib/utils/array";
import {
  FASTEST_TREND_LABEL,
  NO_ZOOM,
  applyZoomEvent,
  buildSeries,
  gpuWithMostUsers,
  parseCustomTrend,
  parseFastestTrend,
  parseTrendLine,
  parseUserTrend,
  pointRecord,
  pointTime,
  submissionNavigation,
  toDailyBestSeries,
  type ChartPoint,
  type TrendLine,
  type TrendPoint,
} from "./trendSeries";

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2025, 0, 10); // a UTC midnight

function point(time: number, score: number, submissionId = time): TrendPoint {
  return { time, score, submissionId, userName: "u", gpuType: "H100" };
}

function userLine(userId: string, points: [TrendPoint, ...TrendPoint[]]): TrendLine {
  return { source: { kind: "user", userId }, name: userId, points };
}

const plotted = (points: ChartPoint[]) => points.map((p) => [pointTime(p), pointRecord(p).score]);

describe("parsing", () => {
  test("user trend: sorts by time, parses string scores, names the line by its first user name", () => {
    const trends = parseUserTrend({
      leaderboard_id: 1,
      user_ids: ["42"],
      time_series: {
        H100: {
          "42": [
            { score: "0.002", submission_id: 2, submission_time: "2025-01-11T00:00:00Z", gpu_type: "H100", user_name: "later" },
            { score: "0.003", submission_id: 1, submission_time: "2025-01-10T00:00:00Z", gpu_type: "H100", user_name: "alice" },
          ],
        },
      },
    });
    expect(trends).toEqual([
      {
        gpuType: "H100",
        lines: [
          {
            source: { kind: "user", userId: "42" },
            name: "alice",
            points: [
              { time: T0, score: 0.003, submissionId: 1, userName: "alice", gpuType: "H100" },
              { time: T0 + DAY, score: 0.002, submissionId: 2, userName: "later", gpuType: "H100" },
            ],
          },
        ],
      },
    ]);
  });

  test("user line without names falls back to the user id; unplaceable points are dropped", () => {
    const line = parseTrendLine({ kind: "user", userId: "42" }, [
      { score: "0.002", submission_id: 1, submission_time: "2025-01-10T00:00:00Z", gpu_type: "H100" },
      { score: "oops", submission_id: 2, submission_time: "2025-01-10T00:00:00Z", gpu_type: "H100" },
      { score: "0.001", submission_id: 3, submission_time: "not a date", gpu_type: "H100" },
    ]);
    expect(line?.name).toBe("42");
    expect(line?.points.map((p) => [p.submissionId, p.userName])).toEqual([[1, "42"]]);
    expect(parseTrendLine({ kind: "user", userId: "42" }, [])).toBeNull();
  });

  test("custom and fastest lines get their display names", () => {
    const raw = { score: "0.001", submission_id: 1, submission_time: "2025-01-10T00:00:00Z", gpu_type: "H100" };
    const custom = parseCustomTrend({ leaderboard_id: 1, time_series: { H100: { gpt: [raw] } } });
    expect(custom[0]?.lines[0]?.source).toEqual({ kind: "custom", model: "gpt" });
    expect(custom[0]?.lines[0]?.name).toBe("KernelAgent - gpt");
    expect(custom[0]?.lines[0]?.points[0].userName).toBe("KernelAgent - gpt");

    const fastest = parseFastestTrend({
      leaderboard_id: 1,
      time_series: {
        H100: { fastest: [{ ...raw, score: 0.001, user_id: null, user_name: "bob" }] },
        A100: { fastest: [] },
      },
    });
    expect(fastest.map((g) => [g.gpuType, g.lines.map((l) => l.name)])).toEqual([
      ["H100", [FASTEST_TREND_LABEL]],
      ["A100", []],
    ]);
    expect(fastest[0]?.lines[0]?.points[0].userName).toBe("bob");
  });

  test("gpuWithMostUsers picks the most users, ties to the first in order", () => {
    const line = userLine("a", [point(T0, 1)]);
    const trends = [
      { gpuType: "A100", lines: [line] },
      { gpuType: "H100", lines: [line, line] },
      { gpuType: "B200", lines: [line, line] },
    ];
    expect(gpuWithMostUsers(trends, ["B200", "H100", "A100"])).toBe("B200");
    expect(gpuWithMostUsers([], [])).toBeNull();
  });
});

describe("toDailyBestSeries", () => {
  test("one point per UTC day with the best score so far, gaps filled", () => {
    const a = point(T0 + 5 * 3600_000, 3);
    const b = point(T0 + 9 * 3600_000, 2); // same day, better
    const c = point(T0 + 3 * DAY + 1, 4); // worse, three days later
    const d = point(T0 + 3 * DAY + 2, 1);
    const result = toDailyBestSeries([a, b, c, d], null);
    expect(plotted(result)).toEqual([
      [T0, 2],
      [T0 + DAY, 2],
      [T0 + 2 * DAY, 2],
      [T0 + 3 * DAY, 1],
    ]);
    expect(result.map((p) => pointRecord(p).submissionId)).toEqual([b, b, b, d].map((p) => p.submissionId));
  });

  test("ties keep the earlier record", () => {
    const first = point(T0, 1, 1);
    const tie = point(T0 + DAY, 1, 2);
    const result = toDailyBestSeries([first, tie], null);
    expect(result.map((p) => pointRecord(p).submissionId)).toEqual([1, 1]);
  });

  test("extends flat to a later global end day, but never backwards", () => {
    const only = point(T0 + 1000, 5);
    expect(plotted(toDailyBestSeries([only], T0 + 4 * DAY + 123))).toEqual([
      [T0, 5],
      [T0 + 4 * DAY, 5],
    ]);
    expect(plotted(toDailyBestSeries([only], T0 + 999))).toEqual([[T0, 5]]);
  });
});

describe("buildSeries", () => {
  const alice = userLine("alice", [point(T0, 3), point(T0 + DAY, 2)]);
  const bob = userLine("bob", [point(T0 + 2 * DAY, 4)]);
  const fastest: TrendLine = {
    source: { kind: "fastest" },
    name: FASTEST_TREND_LABEL,
    points: [point(T0, 2), point(T0 + 9 * DAY, 1)],
  };

  test("all mode plots every submission as-is", () => {
    const series = buildSeries([alice, fastest], "all");
    expect(series.map((s) => plotted(s.points))).toEqual([
      [[T0, 3], [T0 + DAY, 2]],
      [[T0, 2], [T0 + 9 * DAY, 1]],
    ]);
  });

  test("best mode extends every line to the latest contestant day; fastest doesn't count", () => {
    const series = buildSeries([alice, bob, fastest], "best");
    expect(series.map((s) => plotted(s.points))).toEqual([
      [[T0, 3], [T0 + DAY, 2], [T0 + 2 * DAY, 2]],
      [[T0 + 2 * DAY, 4]],
      [...Array.from({ length: 9 }, (_, i) => [T0 + i * DAY, 2]), [T0 + 9 * DAY, 1]],
    ]);
  });

  test("only the fastest line: no extension", () => {
    const series = buildSeries([{ ...fastest, points: [point(T0, 2)] }], "best");
    expect(series.map((s) => plotted(s.points))).toEqual([[[T0, 2]]]);
  });
});

describe("submissionNavigation", () => {
  test("best mode keeps the record's original submission time", () => {
    const series = elementAt(buildSeries([userLine("alice", [point(T0 + 1000, 3, 7), point(T0 + DAY + 5, 2, 8)])], "best"), 0);
    if (series === undefined) throw new Error("expected a series");
    const navigation = submissionNavigation(series, 1);
    expect(navigation).toEqual({
      submission: {
        submissionId: 8,
        userName: "u",
        fileName: "submission_8.py",
        timestamp: T0 + DAY,
        score: 2,
        originalTimestamp: T0 + DAY + 5,
        isFastest: false,
      },
      navItems: [
        { submissionId: 7, userName: "u", fileName: "submission_7.py", timestamp: T0, score: 3, originalTimestamp: T0 + 1000 },
        { submissionId: 8, userName: "u", fileName: "submission_8.py", timestamp: T0 + DAY, score: 2, originalTimestamp: T0 + DAY + 5 },
      ],
      index: 1,
    });
    expect(submissionNavigation(series, 2)).toBeNull();
  });

  test("all mode has no original timestamp; fastest is flagged", () => {
    const series = elementAt(buildSeries([{ source: { kind: "fastest" }, name: FASTEST_TREND_LABEL, points: [point(T0, 3, 7)] }], "all"), 0);
    if (series === undefined) throw new Error("expected a series");
    const navigation = submissionNavigation(series, 0);
    expect(navigation?.submission).toEqual({
      submissionId: 7,
      userName: "u",
      fileName: "submission_7.py",
      timestamp: T0,
      score: 3,
      isFastest: true,
    });
    expect(navigation?.navItems[0]).not.toHaveProperty("originalTimestamp");
  });
});

describe("applyZoomEvent", () => {
  const series = buildSeries(
    [userLine("a", [point(1000, 2), point(5000, 8)]), userLine("b", [point(3000, 10)])],
    "all",
  );

  test("percents map onto the visible data extent; y crosses zero; untouched axes get pinned", () => {
    const zoom = applyZoomEvent(NO_ZOOM, [{ axis: "x", range: { kind: "percent", start: 25, end: 75 } }], series, {}, false);
    expect(zoom).toEqual({ x: { start: 2000, end: 4000 }, y: { start: 0, end: 10 } });
  });

  test("legend-hidden series and the clipped x window shrink the y extent", () => {
    const zoom = applyZoomEvent(
      NO_ZOOM,
      [
        { axis: "x", range: { kind: "value", start: 4000, end: 5000 } },
        { axis: "y", range: { kind: "percent", start: 0, end: 50 } },
      ],
      series,
      { b: false },
      true,
    );
    expect(zoom).toEqual({ x: { start: 4000, end: 5000 }, y: { start: 0, end: 4 } });
  });
});
