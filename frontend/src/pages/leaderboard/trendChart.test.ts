// The trend chart through the real app (on the DEV-ONLY /leaderboard/:id harness until the
// leaderboard page lands): selection -> fetch -> series, stale answers, chart events.
// ECharts itself is faked: the pure option/zoom logic is tested against it in
// trendSeriesChart.test.ts; here we check what the app feeds it and how it reads its events.
import type { DataZoomComponentOption, EChartsOption } from "echarts";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaderboardDetail } from "../../api/api";
import { bootApp, click, link, type, visible, type App } from "../../tests/harness";

const fake = vi.hoisted(() => {
  class FakeChart {
    host: HTMLDivElement;
    sizes: Array<{ width: number; height: number }>;
    options: Array<{ option: EChartsOption; opts: unknown }> = [];
    handlers = new Map<string, (payload: unknown) => void>();
    disposed = false;
    constructor(host: HTMLDivElement, width: number, height: number) {
      this.host = host;
      this.sizes = [{ width, height }];
    }
    setOption(option: EChartsOption, opts: unknown): void {
      this.options.push({ option, opts });
    }
    on(name: string, handler: (payload: unknown) => void): void {
      this.handlers.set(name, handler);
    }
    resize(size: { width: number; height: number }): void {
      this.sizes.push(size);
    }
    dispose(): void {
      this.disposed = true;
    }
    /** What ECharts does on a gesture: call the handler with its payload. */
    fire(name: string, payload: unknown): void {
      const handler = this.handlers.get(name);
      if (handler === undefined) throw new Error(`no ${name} handler`);
      handler(payload);
    }
  }
  return { FakeChart, charts: [] as FakeChart[] };
});

vi.mock("./trendEcharts", () => ({
  initTrendChart: (host: HTMLDivElement, width: number, height: number) => {
    const chart = new fake.FakeChart(host, width, height);
    fake.charts.push(chart);
    return chart;
  },
}));

// ---- Fixtures: leaderboard 7, six ranked users on H100 ----

const USERS = [
  ["u1", "Alice"],
  ["u2", "Bob"],
  ["u3", "Carol"],
  ["u4", "Dave"],
  ["u5", "Eve"],
  ["u6", "Frank"],
] as const;
const PAST = "2024-06-01T00:00:00Z";
const FUTURE = "2100-01-01T00:00:00Z";
const FASTEST = "⚡ Fastest (All Users)";

function detail(deadline: string, ranked: readonly (readonly [string, string])[]): LeaderboardDetail {
  // The H100 table always exists (the page only shows the chart for a board with rankings);
  // `ranked: []` is a board whose H100 table has no entries yet.
  const rankings: LeaderboardDetail["rankings"] = {};
  {
    rankings["H100"] = ranked.map(([user_id, user_name], i) => ({
      user_id,
      user_name,
      file_name: "sub.py",
      prev_score: null,
      rank: i + 1,
      score: 0.001 * (i + 1),
      submission_id: 500 + i,
      submission_time: "2025-01-03T00:00:00Z",
      submission_count: 1,
    }));
  }
  return { deadline, description: "", name: "grayscale", reference: "", starter: "", benchmarks: [], gpu_types: ["H100"], rankings };
}

// Each user has two H100 submissions; Alice also has one on A100.
function point(userIndex: number, day: number, gpu: string, name: string) {
  return {
    score: String(0.001 * (userIndex + 1) * (day === 1 ? 2 : 1)),
    submission_id: 1000 + userIndex * 10 + day,
    submission_time: `2025-01-0${day}T12:00:00Z`,
    gpu_type: gpu,
    user_name: name,
  };
}

function userTrendReply(url: string) {
  const ids = (new URL(url, "http://x").searchParams.get("user_id") ?? "").split(",");
  const h100: Record<string, ReturnType<typeof point>[]> = {};
  const a100: Record<string, ReturnType<typeof point>[]> = {};
  for (const id of ids) {
    const index = USERS.findIndex(([userId]) => userId === id);
    const name = USERS[index]?.[1] ?? id;
    h100[id] = [point(index, 1, "H100", name), point(index, 2, "H100", name)];
    if (id === "u1") a100[id] = [point(index, 1, "A100", name)];
  }
  return { data: { leaderboard_id: 7, user_ids: ids, time_series: { H100: h100, A100: a100 } } };
}

const fastest = {
  leaderboard_id: 7,
  time_series: {
    H100: { fastest: [{ score: 0.0005, submission_id: 900, submission_time: "2025-01-01T06:00:00Z", gpu_type: "H100", user_id: "u1", user_name: "Alice" }] },
    // A GPU only the fastest trend has: the picker still lists it.
    L4: { fastest: [{ score: 0.004, submission_id: 901, submission_time: "2025-01-01T06:00:00Z", gpu_type: "L4", user_id: "u2", user_name: "Bob" }] },
  },
};

function searchReply(url: string) {
  const q = (new URL(url, "http://x").searchParams.get("q") ?? "").toLowerCase();
  const users = USERS.filter(([, name]) => name.toLowerCase().includes(q)).map(([user_id, username]) => ({ user_id, username }));
  return { data: { leaderboard_id: 7, users } };
}

const me = { authenticated: false, user: { id: null, provider: null, identity: null, display_name: null, avatar_url: null, is_admin: false } };

type Overrides = { deadline?: string; ranked?: readonly (readonly [string, string])[]; userTrend?: (url: string) => ReturnType<typeof userTrendReply> | Promise<ReturnType<typeof userTrendReply>> | { status: number; message: string }; fastest?: unknown };

let app: App | null = null;

async function boot(overrides: Overrides = {}): Promise<App> {
  app = await bootApp("/leaderboard/7", {
    "/api/me": { data: me },
    "/api/leaderboard/7": { data: detail(overrides.deadline ?? PAST, overrides.ranked ?? USERS) },
    "/api/leaderboard/7/user_trend": overrides.userTrend ?? userTrendReply,
    "/api/leaderboard/7/custom_trend": { data: { leaderboard_id: 7, time_series: {} } },
    "/api/leaderboard/7/fastest_trend": { data: overrides.fastest ?? fastest },
    "/api/leaderboard/7/users": searchReply,
    "/api/codes": { data: { results: [] } },
  });
  return app;
}

// ---- Reading the screen and the fake chart ----

function chart() {
  const last = fake.charts[fake.charts.length - 1];
  if (last === undefined) throw new Error("no chart");
  return last;
}

function lastOption(): { option: EChartsOption; opts: unknown } {
  const last = chart().options[chart().options.length - 1];
  if (last === undefined) throw new Error("no setOption yet");
  return last;
}

function seriesNames(option: EChartsOption): string[] {
  const series = option.series;
  const list = Array.isArray(series) ? series : series === undefined ? [] : [series];
  return list.map((s) => String(s.name));
}

function dataZoom(option: EChartsOption, id: string): DataZoomComponentOption {
  const list = Array.isArray(option.dataZoom) ? option.dataZoom : [];
  const found = list.find((entry) => entry.id === id);
  if (found === undefined) throw new Error(`no dataZoom ${id}`);
  return found;
}

function chips(): string[] {
  return visible(".trend-chip").map((chip) => chip.textContent.trim());
}

function options(): string[] {
  return visible('[role="option"]').map((option) => option.textContent.trim());
}

function input(selector: string): HTMLInputElement {
  const node = document.querySelector(selector);
  if (!(node instanceof HTMLInputElement)) throw new Error(`no input ${selector}`);
  return node;
}

function key(node: Element, name: string): void {
  node.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
}

function button(name: string): HTMLButtonElement {
  const found = visible("button").find((b) => b.textContent.trim() === name || b.getAttribute("aria-label") === name);
  if (!(found instanceof HTMLButtonElement)) throw new Error(`no button ${name}`);
  return found;
}

// What the click opened, read from the real page: the code sidebar's title and the
// submission whose code it asked the server for. "" while nothing is open.
function opened(): string {
  const title = visible(".lb-sidebar-title")[0]?.textContent ?? "";
  if (title === "") return "";
  const codeRequests = (app?.requests ?? []).filter((r) => r.path === "/api/codes");
  const last = codeRequests[codeRequests.length - 1];
  const body: unknown = last === undefined ? null : JSON.parse(last.body ?? "null");
  const ids = typeof body === "object" && body !== null && "submission_ids" in body ? String(body.submission_ids) : "";
  return `${title} ${ids}`;
}

const userTrendFetches = () => (app?.fetched ?? []).filter((url) => url.includes("/user_trend"));
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

// jsdom has no layout: give the chart's root a width so the chart mounts.
const clientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
beforeAll(() => {
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains("trend") ? 900 : 0;
    },
  });
});
afterAll(() => {
  if (clientWidth !== undefined) Object.defineProperty(HTMLElement.prototype, "clientWidth", clientWidth);
});

beforeEach(() => {
  fake.charts.length = 0;
});

afterEach(() => {
  app?.stop();
  app = null;
  vi.unstubAllGlobals();
});

describe("trend chart", () => {
  it("seeds the default GPU's top five, fetches their trend and draws their lines and the fastest", async () => {
    await boot();
    expect(chips()).toEqual(["Alice", "Bob", "Carol", "Dave", "Eve"]);
    expect(userTrendFetches()).toEqual(["/api/leaderboard/7/user_trend?user_id=u1,u2,u3,u4,u5"]);
    expect(fake.charts).toHaveLength(1);
    expect(chart().sizes).toEqual([{ width: 900, height: 500 }]);
    const { option, opts } = lastOption();
    expect(seriesNames(option)).toEqual(["Alice", "Bob", "Carol", "Dave", "Eve", FASTEST]);
    // Series are replaced, never merged by index (no ghost lines).
    expect(opts).toEqual({ replaceMerge: ["series"] });
    // The GPU picker lists every source's GPUs, the fastest-only L4 included.
    const gpu = document.querySelector<HTMLSelectElement>("#trend-gpu")!;
    expect([...gpu.options].map((o) => o.value)).toEqual(["H100", "A100", "L4"]);
    expect(gpu.value).toBe("H100");
  });

  it("debounces the search, picks a contestant from the keyboard, then refetches and redraws", async () => {
    const { settle, fetched } = await boot();
    const search = input("#trend-search");
    search.focus();
    click(search);
    await settle();
    expect(options()).toEqual(["Frank"]); // the unfiltered list, minus the selection

    type(search, "fr");
    await settle();
    expect(fetched).not.toContain("/api/leaderboard/7/users?q=fr");
    await sleep(350); // the 300 ms debounce, woken by fx.wakeAt
    await settle();
    expect(fetched).toContain("/api/leaderboard/7/users?q=fr");
    expect(options()).toEqual(["Frank"]);

    key(search, "ArrowDown");
    await settle();
    expect(search).toHaveAttribute("aria-activedescendant", "trend-option-0");
    expect(visible('[role="option"]')[0]).toHaveAttribute("aria-selected", "true");
    key(search, "Enter");
    await settle();
    expect(chips()).toEqual(["Alice", "Bob", "Carol", "Dave", "Eve", "Frank"]);
    expect(search.value).toBe("");
    expect(search).toHaveAttribute("aria-expanded", "false");
    expect(userTrendFetches()).toContain("/api/leaderboard/7/user_trend?user_id=u1,u2,u3,u4,u5,u6");
    expect(seriesNames(lastOption().option)).toEqual(["Alice", "Bob", "Carol", "Dave", "Eve", "Frank", FASTEST]);

    // Backspace on an empty input drops the last chip; a chip's delete button drops that one.
    key(search, "Backspace");
    await settle();
    click(button("Remove Bob"));
    await settle();
    expect(chips()).toEqual(["Alice", "Carol", "Dave", "Eve"]);
    expect(seriesNames(lastOption().option)).toEqual(["Alice", "Carol", "Dave", "Eve", FASTEST]);
  });

  it("drops a user trend answer that arrives after the selection changed", async () => {
    let releaseFirst: () => void = () => {};
    let calls = 0;
    const { settle } = await boot({
      userTrend: (url) => {
        calls++;
        if (calls > 1) return userTrendReply(url);
        return new Promise((resolve) => {
          releaseFirst = () => resolve(userTrendReply(url));
        });
      },
    });
    expect(button("Loading...")).toBeDisabled();
    expect(fake.charts).toHaveLength(0); // still loading: the spinner, no chart

    click(button("Remove Eve"));
    await settle();
    expect(userTrendFetches()).toEqual([
      "/api/leaderboard/7/user_trend?user_id=u1,u2,u3,u4,u5",
      "/api/leaderboard/7/user_trend?user_id=u1,u2,u3,u4",
    ]);
    expect(seriesNames(lastOption().option)).toEqual(["Alice", "Bob", "Carol", "Dave", FASTEST]);
    const draws = chart().options.length;

    releaseFirst(); // the answer for the old selection, with Eve
    await settle();
    expect(chart().options).toHaveLength(draws);
    expect(seriesNames(lastOption().option)).not.toContain("Eve");
  });

  it("turns a zoom event into the axis inputs, and Apply pins the typed ends", async () => {
    const { settle } = await boot();
    const start = Date.UTC(2025, 0, 1, 12);
    const end = Date.UTC(2025, 0, 2, 0);
    chart().fire("datazoom", { type: "datazoom", dataZoomId: "x-inside", startValue: start, endValue: end });
    await settle();
    expect(input("#trend-x-start").value).toBe("2025-01-01");
    expect(input("#trend-x-end").value).toBe("2025-01-02");
    // The axis the gesture didn't touch is pinned at its full extent (y crosses zero).
    expect(input("#trend-y-min").value).toBe("0");
    expect(input("#trend-y-max").value).toBe("10000"); // Eve's 0.01 s day-1 score, in μs
    expect(dataZoom(lastOption().option, "x-inside")).toMatchObject({ startValue: start, endValue: end });

    type(input("#trend-y-max"), "2500");
    await settle();
    expect(input("#trend-y-max").value).toBe("2500"); // the draft shows until Apply
    click(button("Apply"));
    await settle();
    expect(dataZoom(lastOption().option, "y-inside")).toMatchObject({ startValue: 0, endValue: 0.0025 });
    expect(input("#trend-y-max").value).toBe("2500");

    // The toolbox's Reset All clears the zoom.
    chart().fire("restore", {});
    await settle();
    expect(input("#trend-x-start").value).toBe("");
    expect(dataZoom(lastOption().option, "x-inside")).toMatchObject({ start: 0, end: 100 });
  });

  it("opens a clicked point's submission when the contest is closed", async () => {
    const { settle } = await boot({ deadline: PAST });
    chart().fire("click", { componentType: "series", seriesIndex: 1, dataIndex: 0 });
    await settle();
    // Bob's first submission is open; the sidebar batches code for every point it can step
    // through with prev/next (Bob's two submissions), clicked one first.
    expect(opened()).toBe("Bob 1011,1012");
  });

  it("doesn't open code from a click while the contest is open", async () => {
    const { settle } = await boot({ deadline: FUTURE });
    chart().fire("click", { componentType: "series", seriesIndex: 1, dataIndex: 0 });
    await settle();
    expect(opened()).toBe("");
  });

  it("redraws only the new GPU's lines when the GPU changes, and keeps legend toggles", async () => {
    const { settle } = await boot();
    chart().fire("legendselectchanged", { name: "Bob", selected: { Bob: false } });
    await settle();
    expect(lastOption().option.legend).toMatchObject({ selected: { Bob: false } });
    const gpu = document.querySelector<HTMLSelectElement>("#trend-gpu")!;
    gpu.value = "A100";
    gpu.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(seriesNames(lastOption().option)).toEqual(["Alice"]);
    expect(lastOption().opts).toEqual({ replaceMerge: ["series"] });
    expect(lastOption().option.title).toMatchObject({ text: "Performance Trend (A100)" });
  });

  it("switches to raw submissions", async () => {
    const { settle } = await boot();
    const best = lastOption().option;
    const raw = input('input[value="all"]');
    raw.checked = true;
    raw.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(lastOption().option).not.toBe(best);
    const series = lastOption().option.series;
    const first = Array.isArray(series) ? series[0] : undefined;
    // Raw: Alice's two submissions at their times (best-over-time samples whole days).
    expect(first?.data).toEqual([
      [Date.UTC(2025, 0, 1, 12), 0.002],
      [Date.UTC(2025, 0, 2, 12), 0.001],
    ]);
  });

  it("asks for a selection when nobody is ranked and there's no fastest trend", async () => {
    await boot({ ranked: [], fastest: { leaderboard_id: 7, time_series: {} } });
    expect(visible(".trend-message")[0]).toHaveTextContent("Select users to view their performance trends");
    expect(fake.charts).toHaveLength(0);
  });

  it("shows a failed user trend as an error", async () => {
    await boot({ userTrend: () => ({ status: 500, message: "boom" }) });
    expect(visible(".trend-message")[0]).toHaveTextContent("Failed to fetch user trend: boom");
  });

  it("disposes the chart when the page is left", async () => {
    const { settle } = await boot();
    expect(chart().disposed).toBe(false);
    click(link("News"));
    await settle();
    expect(chart().disposed).toBe(true);
  });
});
