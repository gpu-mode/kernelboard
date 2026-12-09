// The leaderboard page through the real app: route, data, render loop and DOM. Ports the
// meaningful assertions of the React Leaderboard.test.tsx (fetch counts, tab sync, the code
// sidebar's navigation and ⚡ flag) plus the bugs PR #275 fixed.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaderboardDetail, UserSubmissionsResponse } from "../../api/api";
import { bootApp, click, visible, type App } from "../../tests/harness";
import { lineWindow } from "./codeView";

const NOW = new Date("2025-01-01T00:00:00Z");
const LIVE = "2025-06-29T17:00:00-07:00";
const EXPIRED = "2024-01-29T12:00:00-02:00";

type Ranking = LeaderboardDetail["rankings"][string][number];

function ranking(entry: Pick<Ranking, "rank" | "user_name"> & Partial<Ranking>): Ranking {
  return {
    user_id: `id-${entry.user_name}`,
    file_name: "f.py",
    prev_score: 0,
    score: 1,
    submission_id: entry.rank,
    submission_time: "2025-06-01T00:00:00Z",
    submission_count: 1,
    ...entry,
  };
}

function leaderboard(overrides: Partial<LeaderboardDetail> = {}): LeaderboardDetail {
  return {
    name: "test-game",
    description: "",
    deadline: LIVE,
    reference: "import torch",
    starter: "def custom_kernel(data):\n    return data",
    benchmarks: [],
    gpu_types: ["T1"],
    rankings: {},
    ...overrides,
  };
}

const signedOut = { authenticated: false, user: { id: null, provider: null, identity: null, display_name: null, avatar_url: null, is_admin: false } };
const alice = { authenticated: true, user: { id: "discord:1", provider: "discord", identity: "u-1", display_name: "alice", avatar_url: null, is_admin: false } };

let app: App | null = null;

type Replies = Parameters<typeof bootApp>[1];

async function boot(url: string, board: LeaderboardDetail, extra: Replies = {}, me: unknown = signedOut): Promise<App> {
  app = await bootApp(url, { "/api/me": { data: me }, "/api/leaderboard/42": { data: board }, ...extra });
  return app;
}

const url = () => new URL(location.href);
const text = (selector: string) => visible(selector).map((node) => node.textContent.trim());

function tab(name: string): HTMLElement {
  const found = visible('[role="tab"]').find((t) => t.textContent.trim() === name);
  if (found === undefined) throw new Error(`no tab ${name}`);
  return found;
}

function buttons(name: string): HTMLButtonElement[] {
  return visible("button").filter((b): b is HTMLButtonElement => b instanceof HTMLButtonElement && b.textContent.trim() === name);
}

function button(name: string): HTMLButtonElement {
  const found = buttons(name);
  if (found.length !== 1) throw new Error(`expected one button ${name}, found ${found.length}`);
  return found[0]!;
}

function byTitle(title: string): HTMLElement {
  const found = visible(`[title="${title}"]`);
  if (found.length !== 1) throw new Error(`expected one [title=${title}], found ${found.length}`);
  return found[0]!;
}

const sidebar = () => document.querySelector("aside")!;
const sidebarOpen = () => sidebar().classList.contains("lb-sidebar-open");
const sidebarTitle = () => sidebar().querySelector("h2")!.textContent;
const codeRequests = () => app!.requests.filter((r) => r.path === "/api/codes");
const historyRequests = () => app!.fetched.filter((path) => path.startsWith("/api/submissions"));

// The code view highlights through a lazily imported chunk (marked + Prism). Import it up
// front so the app's dynamic import resolves from the module cache: on a cold CI runner the
// first import can outlast vi.waitFor's 1 s default and fail the test for no product reason.
beforeAll(async () => {
  await import("../../markdown/markdown");
});

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  app?.stop();
  app = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("leaderboard", () => {
  it("shows the header, description, GPUs and rankings; the Starter Code tab shows the starter", async () => {
    const { settle } = await boot(
      "/leaderboard/42",
      leaderboard({
        description: "Implement a 2D the given specifications",
        gpu_types: ["T1", "T2"],
        benchmarks: [{ size: 512, seed: 1 }],
        rankings: {
          T1: [ranking({ file_name: "test.py", prev_score: null, rank: 1, score: 3.25, user_name: "user1" })],
          T2: [ranking({ file_name: "test2.py", rank: 1, score: 3.25, user_name: "user2", submission_id: 2 })],
        },
      }),
    );
    expect(url().search).toBe("?tab=rankings"); // canonical
    expect(text("h1")).toEqual(["test-game"]);
    expect(text('ul[aria-label="GPUs"] li')).toEqual(["T1", "T2"]);
    expect(text("main .status-label")).toEqual(["Live"]);
    expect(document.querySelector("main")).toHaveTextContent(/^Live\s*Ends /);
    expect(text("summary")).toEqual(["Description", "Benchmark Shapes1"]);
    expect(text(".lb-benchmarks code")).toEqual(['{"size":512}']); // no seed
    await vi.waitFor(async () => {
      await settle();
      expect(document.querySelector(".lb-description p")).toHaveTextContent("Implement a 2D the given specifications");
    });
    expect(tab("Rankings")).toHaveAttribute("aria-selected", "true");
    expect(text('[role="table"]').length).toBe(2);
    expect(text(".lb-user")).toEqual(["user1", "user2"]);
    expect(text(".lb-score")).toEqual(["3250000.000μs", "3250000.000μs"]);
    expect(document.title).toBe("test-game | GPU MODE");

    const entries = history.length;
    click(tab("Starter Code"));
    await settle();
    expect(url().search).toBe("?tab=reference");
    expect(history.length).toBe(entries); // a replace, not a new entry
    expect(tab("Starter Code")).toHaveAttribute("aria-selected", "true");
    expect(text(".lb-card-title")).toContain("Starter Submission");
    expect(visible(".code-view-pre")[0]).toHaveTextContent("custom_kernel");
    expect(visible(".lb-user")).toHaveLength(0);

    click(tab("Rankings"));
    await settle();
    expect(url().search).toBe("?tab=rankings");
    expect(text(".lb-user")).toEqual(["user1", "user2"]);
    expect(history.length).toBe(entries);
  });

  it("doesn't show application validation status in rankings", async () => {
    await boot(
      "/leaderboard/42",
      leaderboard({
        rankings: {
          B200: [
            ranking({ rank: 1, user_name: "stable-user", submission_id: 101, validation_status: "completed", validation_shapes_passed: 8, validation_shapes_total: 8, validation_fully_validated: true }),
            ranking({ rank: 2, user_name: "partial-user", submission_id: 102, validation_status: "completed", validation_shapes_passed: 6, validation_shapes_total: 8 }),
          ],
        },
      }),
    );
    expect(text(".lb-user")).toEqual(["stable-user", "partial-user"]);
    expect(document.querySelector("main")).not.toHaveTextContent("VALIDATED");
  });

  it("shows the spinner once a slow load outlives the grace period", async () => {
    let reply: (value: { data: LeaderboardDetail }) => void = () => {};
    const pending = new Promise<{ data: LeaderboardDetail }>((resolve) => (reply = resolve));
    const { settle } = await boot("/leaderboard/42", leaderboard(), { "/api/leaderboard/42": () => pending });
    expect(visible('[role="progressbar"]')).toHaveLength(0); // inside the grace period
    vi.setSystemTime(new Date(NOW.getTime() + 300));
    await new Promise((resolve) => setTimeout(resolve, 250)); // the grace-period wake timer
    await settle();
    expect(visible('[role="progressbar"]')).toHaveLength(1);
    reply({ data: leaderboard() });
    await settle();
    expect(visible('[role="progressbar"]')).toHaveLength(0);
    expect(text("h1")).toEqual(["test-game"]);
  });

  it("shows a failed load's message, and sends a 500 to the error page", async () => {
    await boot("/leaderboard/42", leaderboard(), { "/api/leaderboard/42": { status: 403, message: "Something went wrong" } });
    expect(visible('[role="alert"]')[0]).toHaveTextContent("Error (403)Failed to fetch leaderboard: Something went wrong");
    app!.stop();
    await boot("/leaderboard/42", leaderboard(), { "/api/leaderboard/42": { status: 500, message: "boom" } });
    expect(url().pathname).toBe("/500");
  });

  it("shows the empty state and opens the same CLI guide from it", async () => {
    const { settle } = await boot("/leaderboard/42", leaderboard({ name: "test-empty", gpu_types: ["B200"] }));
    expect(text("h2")).toContain("No Submission Yet");
    expect(document.querySelector("main")).toHaveTextContent("Be the first to submit a solution for this challenge!");
    const guides = buttons("Make your first submission");
    expect(guides).toHaveLength(2);
    click(guides[1]!);
    await settle();
    const dialog = document.querySelector<HTMLDialogElement>("dialog.dialog:not(.lb-report-dialog)")!;
    expect(dialog.open).toBe(true);
    expect(dialog).toHaveAccessibleName("Make your first submission");
    expect(url().pathname).toBe("/leaderboard/42");
  });

  it("doesn't invite submissions to an expired empty leaderboard", async () => {
    await boot("/leaderboard/42", leaderboard({ deadline: EXPIRED, gpu_types: ["B200"] }));
    expect(text("main .status-label")).toEqual(["Ended"]);
    expect(document.querySelector("main")).toHaveTextContent("This competition has ended without submissions.");
    expect(buttons("Make your first submission")).toHaveLength(0);
  });

  it("opens the CLI guide from the header", async () => {
    const { settle } = await boot("/leaderboard/42", leaderboard({ rankings: { T1: [] } }));
    expect(text(".lb-ranking-count")).toEqual(["no submissions"]);
    click(button("Make your first submission"));
    await settle();
    expect(document.querySelector<HTMLDialogElement>("dialog.dialog:not(.lb-report-dialog)")!.open).toBe(true);
  });

  it("has no Show all button for three rows, and toggles rows past the top three", async () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => ranking({ rank: i + 1, user_name: `u${i + 1}` }));
    const { settle } = await boot("/leaderboard/42", leaderboard({ rankings: { T1: rows(3), T2: rows(4).map((r) => ({ ...r, submission_id: r.rank + 10 })) } }));
    expect(visible('[data-testid="ranking-show-all-button-0"]')).toHaveLength(0);
    const toggle = visible('[data-testid="ranking-show-all-button-1"]')[0]!;
    expect(visible('[data-testid="ranking-1-row"]')).toHaveLength(4); // rankings start expanded
    expect(toggle).toHaveTextContent("Hide");
    click(toggle);
    await settle();
    expect(visible('[data-testid="ranking-1-row"]')).toHaveLength(3);
    expect(toggle).toHaveTextContent("Show all (4)");
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    click(toggle);
    await settle();
    expect(visible('[data-testid="ranking-1-row"]')).toHaveLength(4);
  });

  it("mutes file names before the deadline and shows LOC after it", async () => {
    const entries = [ranking({ rank: 1, user_name: "a", file_name: "a.py", line_count: 1234 }), ranking({ rank: 2, user_name: "b", file_name: "b.py", prev_score: 0.5 })];
    await boot("/leaderboard/42", leaderboard({ rankings: { T1: entries } }));
    expect(visible('[title="Code is published after the deadline"]')).toHaveLength(2);
    expect(visible(".lb-file-button")).toHaveLength(0);
    expect(text(".lb-file-meta")).toEqual([]); // LOC only once the board ends
    expect(text(".lb-gap")).toEqual(["", "+500000.000μs"]);
    app!.stop();
    await boot("/leaderboard/42", leaderboard({ deadline: EXPIRED, rankings: { T1: entries } }));
    expect(text(".lb-file-button")).toEqual(["a.py", "b.py"]);
    expect(text(".lb-file-meta")).toEqual(["1,234 LOC"]);
    expect(byTitle("Gold medal")).toHaveTextContent("1");
  });

  it("lets an admin open code before the deadline, with submission counts and ids", async () => {
    const admin = { ...alice, user: { ...alice.user, is_admin: true } };
    await boot("/leaderboard/42", leaderboard({ rankings: { T1: [ranking({ rank: 1, user_name: "a", file_name: "a.py", submission_id: 11, submission_count: 7, line_count: 40 })] } }), {}, admin);
    expect(text(".lb-file-button")).toEqual(["a.py"]);
    expect(text(".lb-file-meta")).toEqual(["7 subs · #11"]); // LOC only after the deadline
  });

  it("asks a logged-out visitor to log in for the history, also when bookmarked", async () => {
    const { settle } = await boot("/leaderboard/42?tab=submission", leaderboard({ rankings: { T1: [] } }));
    expect(tab("Submission History")).toHaveAttribute("aria-selected", "true");
    expect(document.querySelector(".lb-history-login")).toHaveTextContent("Log in to view your submission history.");
    const login = visible(".lb-history-login a")[0]!;
    expect(login).toHaveAttribute("href", "/login?returnTo=%2Fleaderboard%2F42%3Ftab%3Dsubmission");
    expect(visible('[data-testid="submission-history-section"]')).toHaveLength(0);
    expect(historyRequests()).toHaveLength(0);
    click(tab("Rankings"));
    await settle();
    expect(visible(".lb-history-login")).toHaveLength(0);
  });

  it("fetches the history once per request: on show, refresh, and each page", async () => {
    const item = (id: number, name: string): UserSubmissionsResponse["items"][number] => ({
      submission_id: id,
      file_name: name,
      submitted_at: "2024-12-31T12:00:00Z",
      submission_done: true,
      status: "success",
      runs: [
        { start_time: "2024-12-31T12:00:00Z", end_time: "2024-12-31T12:01:00Z", mode: "leaderboard", passed: true, score: 0.001, meta: { exit_code: 112, stderr: "" }, report: { log: "all good" } },
      ],
    });
    const page = { total: 25, limit: 10, items: [item(901, "existing-kernel.py"), item(902, "other.py")] };
    const { settle } = await boot("/leaderboard/42?tab=submission", leaderboard({ rankings: { T1: [] } }), { "/api/submissions": { data: page } }, alice);
    expect(historyRequests()).toEqual(["/api/submissions?leaderboard_id=42&offset=0&limit=10"]);
    const section = visible('[data-testid="submission-history-section"]')[0]!;
    expect(section).toHaveTextContent("existing-kernel.py");
    expect(section).toHaveTextContent("finished");
    expect(section).toHaveTextContent("1-10 / 25");
    expect(visible('[data-testid="deadline-passed-text"]')).toHaveLength(0);
    expect(visible('input[type="file"]')).toHaveLength(0);

    click(byTitle("Refresh"));
    await settle();
    expect(historyRequests()).toHaveLength(2);
    expect(historyRequests()[1]).toBe("/api/submissions?leaderboard_id=42&offset=0&limit=10");

    click(byTitle("Go to next page"));
    await settle();
    expect(historyRequests()).toHaveLength(3);
    expect(historyRequests()[2]).toBe("/api/submissions?leaderboard_id=42&offset=10&limit=10");
    expect(section).toHaveTextContent("11-20 / 25");

    // Switching tabs and back shows what's loaded without refetching.
    click(tab("Rankings"));
    await settle();
    click(tab("Submission History"));
    await settle();
    expect(historyRequests()).toHaveLength(3);

    // The runs table, its exit-code info and the report dialog.
    click(buttons("open(1)")[0]!);
    await settle();
    expect(section).toHaveTextContent("Runs (1)");
    const details = visible(".lb-runs-details")[0]!;
    expect(details.title).toContain('"exit_code_info": "The run did not crash, but tests failed."');
    click(button("click"));
    await settle();
    const report = document.querySelector<HTMLDialogElement>(".lb-report-dialog")!;
    expect(report.open).toBe(true);
    expect(report).toHaveTextContent("all good");
    click(report); // the backdrop
    await settle();
    expect(report.open).toBe(false);
    click(button("hide"));
    await settle();
    expect(section).not.toHaveTextContent("Runs (1)");
  });

  it("says the deadline passed on an expired board's history", async () => {
    await boot("/leaderboard/42?tab=submission", leaderboard({ deadline: EXPIRED, rankings: { T1: [] } }), { "/api/submissions": { data: { total: 0, limit: 10, items: [] } } }, alice);
    expect(visible('[data-testid="deadline-passed-text"]')[0]).toHaveTextContent("The submission deadline has passed.");
    expect(buttons("Make your first submission")).toHaveLength(0);
    expect(document.querySelector(".lb-history")).toHaveTextContent("No submissions.");
  });

  it("opens ranking code in the sidebar; prev/next step the table and ⚡ marks only rank 1", async () => {
    const codes = { results: [{ submission_id: 11, code: "print('first')" }, { submission_id: 12, code: "print('second')" }] };
    const { settle, flush } = await boot(
      "/leaderboard/42",
      leaderboard({
        deadline: EXPIRED,
        rankings: {
          T1: [ranking({ rank: 1, user_name: "fast-user", file_name: "a.py", submission_id: 11 }), ranking({ rank: 2, user_name: "slow-user", file_name: "b.py", submission_id: 12 })],
        },
      }),
      { "/api/codes": { data: codes } },
      alice,
    );
    expect(sidebarOpen()).toBe(false);
    click(button("a.py"));
    flush();
    expect(sidebarOpen()).toBe(true);
    expect(sidebar()).toHaveTextContent("Loading code...");
    expect(codeRequests().map((r) => JSON.parse(r.body ?? "") as unknown)).toEqual([{ leaderboard_id: "42", submission_ids: [11, 12] }]);
    await settle();
    expect(sidebar()).toHaveTextContent("print('first')");
    expect(sidebarTitle()).toBe("⚡ fast-user");
    expect(sidebar()).toHaveTextContent("1 / 2");

    click(byTitle("Next submission"));
    await settle();
    expect(sidebarTitle()).toBe("slow-user"); // ⚡ doesn't stick
    expect(sidebar()).toHaveTextContent("print('second')");
    click(byTitle("Next submission")); // wraps around
    await settle();
    expect(sidebarTitle()).toBe("⚡ fast-user");
    click(byTitle("Previous submission"));
    await settle();
    expect(sidebarTitle()).toBe("slow-user");

    // Already loaded: reopening doesn't refetch.
    click(button("b.py"));
    await settle();
    expect(codeRequests()).toHaveLength(1);

    click(byTitle("Close"));
    await settle();
    expect(sidebarOpen()).toBe(false);
  });

  it("shows Loading, not a login prompt, when B opens before A's code arrives", async () => {
    let reply: (value: { data: unknown }) => void = () => {};
    const pending = new Promise<{ data: unknown }>((resolve) => (reply = resolve));
    const { settle, flush } = await boot(
      "/leaderboard/42",
      leaderboard({ deadline: EXPIRED, rankings: { T1: [ranking({ rank: 1, user_name: "a", file_name: "a.py", submission_id: 11 }), ranking({ rank: 2, user_name: "b", file_name: "b.py", submission_id: 12 })] } }),
      { "/api/codes": () => pending },
      alice,
    );
    click(button("a.py"));
    flush();
    click(button("b.py"));
    await settle();
    expect(sidebarTitle()).toBe("b");
    expect(sidebar()).toHaveTextContent("Loading code...");
    expect(sidebar()).not.toHaveTextContent("Please log in");
    expect(codeRequests()).toHaveLength(1);
    reply({ data: { results: [{ submission_id: 12, code: "print('b')" }] } });
    await settle();
    expect(sidebar()).toHaveTextContent("print('b')");
  });

  it("asks to log in for code only when logged out", async () => {
    const board = leaderboard({ deadline: EXPIRED, rankings: { T1: [ranking({ rank: 1, user_name: "a", file_name: "a.py", submission_id: 11 })] } });
    // The server answers a logged-out viewer with `data: {}`.
    const { settle } = await boot("/leaderboard/42", board, { "/api/codes": { data: {} } });
    click(button("a.py"));
    await settle();
    expect(sidebar()).toHaveTextContent("Please log in to view submission code");
    expect(sidebar().querySelector("a")).toHaveAttribute("href", "/login?returnTo=%2Fleaderboard%2F42%3Ftab%3Drankings");
    app!.stop();

    const again = await boot("/leaderboard/42", board, { "/api/codes": { data: { results: [] } } }, alice);
    click(button("a.py"));
    await again.settle();
    expect(sidebar()).not.toHaveTextContent("Please log in");
    expect(sidebar()).toHaveTextContent("No code is available for this submission.");
  });

  it("retries code that failed to load on the next open", async () => {
    let fail = true;
    const { settle } = await boot(
      "/leaderboard/42",
      leaderboard({ deadline: EXPIRED, rankings: { T1: [ranking({ rank: 1, user_name: "a", file_name: "a.py", submission_id: 11 })] } }),
      { "/api/codes": () => (fail ? { status: 502, message: "Bad gateway" } : { data: { results: [{ submission_id: 11, code: "ok()" }] } }) },
      alice,
    );
    click(button("a.py"));
    await settle();
    expect(sidebar().querySelector('[role="alert"]')).toHaveTextContent("Error (502)Failed to fetch codes: Bad gateway");
    await settle();
    expect(codeRequests()).toHaveLength(1); // no retry loop
    fail = false;
    click(button("a.py"));
    await settle();
    expect(codeRequests()).toHaveLength(2);
    expect(sidebar()).toHaveTextContent("ok()");
  });

  it("opens a history file in the sidebar, stepping through the history page", async () => {
    const items: UserSubmissionsResponse["items"] = [
      { submission_id: 7, file_name: "old.py", submitted_at: "2024-01-01T00:00:00Z", submission_done: true, status: null, runs: [] },
      { submission_id: 8, file_name: "new.py", submitted_at: "2024-01-02T00:00:00Z", submission_done: true, status: null, runs: [{ start_time: "2024-01-02T00:00:00Z", end_time: null, mode: "leaderboard", passed: true, score: 0.002, meta: null, report: null }] },
    ];
    const { settle } = await boot(
      "/leaderboard/42?tab=submission",
      leaderboard({ deadline: EXPIRED, rankings: { T1: [] } }),
      { "/api/submissions": { data: { total: 2, limit: 10, items } }, "/api/codes": { data: { results: [{ submission_id: 8, code: "new()" }, { submission_id: 7, code: "old()" }] } } },
      alice,
    );
    expect(text(".lb-history-file")).toEqual(["new.py", "old.py"]); // newest first
    expect(document.querySelector(".lb-history")).toHaveTextContent("via CLI/Discord bot");
    click(button("new.py"));
    await settle();
    expect(sidebarTitle()).toBe("alice");
    expect(sidebar()).toHaveTextContent("new()");
    expect(sidebar()).toHaveTextContent("2000.000μs");
    click(byTitle("Next submission"));
    await settle();
    expect(sidebar()).toHaveTextContent("old()");
    expect(sidebar()).not.toHaveTextContent("Speed"); // no scored run
  });

  it("redirects the old editor URL to the starter code", async () => {
    app = await bootApp("/leaderboard/543/editor?gpu=B200&tab=submission&editor", { "/api/me": { data: signedOut }, "/api/leaderboard/543": { data: leaderboard() } });
    expect(url().pathname).toBe("/leaderboard/543");
    expect(url().searchParams.get("tab")).toBe("reference");
    expect(tab("Starter Code")).toHaveAttribute("aria-selected", "true");
    expect(visible(".code-view-pre")[0]).toHaveTextContent("custom_kernel");
    expect(app.fetched).toContain("/api/leaderboard/543");
  });

  it("copies the starter code", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const { settle } = await boot("/leaderboard/42?tab=reference", leaderboard());
    click(byTitle("Copy"));
    await settle();
    expect(writeText).toHaveBeenCalledWith("def custom_kernel(data):\n    return data");
    expect(byTitle("Copied!")).toBeDefined();
  });

  it("windows a long file to the lines in view", () => {
    expect(lineWindow(37, 0, 800)).toEqual({ first: 0, end: 37 });
    // 20px lines after 12px of padding; 10 lines of overscan each way.
    expect(lineWindow(5000, 0, 800)).toEqual({ first: 0, end: 50 });
    expect(lineWindow(5000, 20_012, 800)).toEqual({ first: 990, end: 1050 });
    expect(lineWindow(5000, 1_000_000, 800)).toEqual({ first: 5000, end: 5000 });
  });

  it("virtualizes a long submission in the sidebar", async () => {
    const code = Array.from({ length: 1000 }, (_, i) => `x = ${i}  # line ${i + 1}`).join("\n");
    const { settle } = await boot(
      "/leaderboard/42",
      leaderboard({ deadline: EXPIRED, rankings: { T1: [ranking({ rank: 1, user_name: "a", file_name: "a.py", submission_id: 11 })] } }),
      { "/api/codes": { data: { results: [{ submission_id: 11, code }] } } },
      alice,
    );
    click(button("a.py"));
    await vi.waitFor(async () => {
      await settle();
      expect(sidebar().querySelector(".code-view-line .token")).not.toBeNull(); // highlighted
    });
    const lines = sidebar().querySelectorAll(".code-view-line");
    expect(lines.length).toBeLessThan(100);
    expect(lines[0]!.textContent).toBe("x = 0  # line 1");
    expect(visible("aside .code-view-pre")).toHaveLength(0);
  });

  it("shows a short submission whole", async () => {
    const { settle } = await boot(
      "/leaderboard/42",
      leaderboard({ deadline: EXPIRED, rankings: { T1: [ranking({ rank: 1, user_name: "a", file_name: "a.py", submission_id: 11 })] } }),
      { "/api/codes": { data: { results: [{ submission_id: 11, code: "a = 1\nb = 2" }] } } },
      alice,
    );
    click(button("a.py"));
    await settle();
    expect(visible("aside .code-view-pre")[0]!.textContent).toBe("a = 1\nb = 2");
    expect(sidebar().querySelectorAll(".code-view-line")).toHaveLength(0);
  });
});
