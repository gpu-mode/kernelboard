// Live through the real app: the picker drives ?ids=, boards render side by side with medals,
// and refresh happens on the 30 s wake (no setInterval).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaderboardDetail, LeaderboardSummary } from "../../api/api";
import { bootApp, click, link, type, visible, type App } from "../../tests/harness";

const me = { authenticated: false, user: { id: null, provider: null, identity: null, display_name: null, avatar_url: null, is_admin: false } };
const NOW = new Date("2025-06-01T12:00:00Z");

function summary(id: number, name: string, deadline = "2025-07-01T00:00:00Z"): LeaderboardSummary {
  return { id, name, deadline, visibility: "public", gpu_types: ["H100"], priority_gpu_type: "H100", top_users: null };
}

function entry(rank: number, user_name: string, score: number) {
  return { user_id: user_name, file_name: "s.py", prev_score: null, rank, score, user_name, submission_id: rank * 100, submission_time: "", submission_count: 1 };
}

function detail(name: string, rankings: LeaderboardDetail["rankings"]): LeaderboardDetail {
  return { deadline: "", description: "", name, reference: "", starter: "", benchmarks: [], gpu_types: Object.keys(rankings), rankings };
}

let app: App | null = null;
let polls = 0;

async function boot(url: string) {
  polls = 0;
  app = await bootApp(url, {
    "/api/me": { data: me },
    "/api/leaderboard-summaries": { data: { leaderboards: [summary(1, "matmul"), summary(2, "prefixsum"), summary(3, "old", "2025-01-01T00:00:00Z")], now: NOW.toISOString() } },
    "/api/leaderboard/1": () => {
      polls++;
      return { data: detail("matmul", { H100: [entry(1, "alice", 0.0001), entry(2, "bob", 0.0002), entry(3, "carol", 0.0003), entry(4, "dave", 0.0004)], T4: [] }) };
    },
    "/api/leaderboard/2": { data: detail("prefixsum", { A100: [entry(1, "erin", 0.001)] }) },
  });
  return app;
}

const input = () => visible("input")[0] as HTMLInputElement;
const options = () => visible('[role="option"]');
const ids = () => new URL(location.href).searchParams.get("ids");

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

describe("live", () => {
  it("picks active problems into ?ids= and shows their boards side by side", async () => {
    const app = await boot("/live");
    expect(visible("p").some((p) => p.textContent === "Select problems above to display live rankings side by side.")).toBe(true);
    click(input());
    await app.settle();
    expect(options().map((o) => o.textContent)).toEqual(["matmul", "prefixsum"]); // expired ones aren't offered
    click(options()[0]!);
    await app.settle();
    expect(ids()).toBe("1");
    expect(options()).toHaveLength(0); // choosing closes the popup
    expect(document.activeElement).toBe(input());

    type(input(), "PREFIX");
    await app.settle();
    expect(options().map((o) => o.textContent)).toEqual(["prefixsum"]);
    document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }));
    input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
    await app.settle();
    expect(ids()).toBe("1,2");
    expect(input().value).toBe("");

    expect(link("matmul")).toHaveAttribute("href", "/leaderboard/1");
    expect(link("prefixsum")).toHaveAttribute("href", "/leaderboard/2");
    const column = link("matmul").closest(".live-column")!;
    const ranks = [...column.querySelectorAll(".live-rank")].map((r) => r.textContent);
    expect(ranks).toEqual(["🥇", "🥈", "🥉", "4"]);
    expect(column).toHaveTextContent("100.000μs");
    expect(column).toHaveTextContent("No submissions"); // the empty T4 board
    expect(column.querySelectorAll(".live-gpu-name")).toHaveLength(2); // GPU labels only with 2+ GPUs
    expect(link("prefixsum").closest(".live-column")!.querySelectorAll(".live-gpu-name")).toHaveLength(0);
    expect(visible(".live-updated")[0]).toHaveTextContent(/^Updated /);
  });

  it("removes a chip, clears all, and drops the last chip on Backspace", async () => {
    const app = await boot("/live?ids=1,2");
    const chips = () => visible(".combo-chip").map((c) => c.textContent);
    expect(chips()).toEqual(["matmul", "prefixsum"]);
    click(visible(".combo-chip")[0]!.querySelector("svg")!);
    await app.settle();
    expect(ids()).toBe("2");
    input().dispatchEvent(new KeyboardEvent("keydown", { key: "Backspace", bubbles: true }));
    await app.settle();
    expect(ids()).toBeNull();
    expect(visible(".live-column")).toHaveLength(0);

    history.replaceState(null, "", "/live?ids=1,2");
    window.dispatchEvent(new PopStateEvent("popstate"));
    await app.settle();
    click(visible("button").find((b) => b.getAttribute("aria-label") === "Clear")!);
    await app.settle();
    expect(ids()).toBeNull();
  });

  it("refreshes on the 30 s wake and on demand, keeping the boards up meanwhile", async () => {
    const app = await boot("/live?ids=1");
    expect(polls).toBe(1);
    vi.setSystemTime(NOW.getTime() + 29_000);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift" })); // any frame
    await app.settle();
    expect(polls).toBe(1);
    vi.setSystemTime(NOW.getTime() + 30_000);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift" }));
    await app.settle();
    expect(polls).toBe(2);
    expect(link("matmul")).toBeTruthy();

    click(visible("button").find((b) => b.getAttribute("aria-label") === "Refresh now")!);
    await app.settle();
    expect(polls).toBe(3);
  });
});
