// The competitions grid (/competitions, formerly /home) through the real app: route, data,
// render loop and DOM.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaderboardSummary } from "../../api/api";
import { bootApp, click, heading, link, type, visible, type App } from "../../tests/harness";

const NOW = new Date("2025-01-01T00:00:00Z");
const ENDED = "2024-01-01T00:00:00Z";
const ACTIVE = "2025-01-03T05:00:00Z"; // 2 days 5 hours out
const FAR = "2100-12-31T23:59:59Z"; // > 1 year: always open

function board(id: number, name: string, overrides: Partial<LeaderboardSummary> = {}): LeaderboardSummary {
  return { id, name, deadline: ENDED, visibility: "public", gpu_types: ["B200"], priority_gpu_type: "B200", top_users: null, ...overrides };
}

const me = { authenticated: false, user: { id: null, provider: null, identity: null, display_name: null, avatar_url: null, is_admin: false } };

let app: App | null = null;

async function boot(url: string, leaderboards: LeaderboardSummary[]) {
  app = await bootApp(url, {
    "/api/me": { data: me },
    "/api/leaderboard-summaries": { data: { leaderboards, now: NOW.toISOString() } },
  });
  return app;
}

const url = () => new URL(location.href);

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

// The CLI guide highlights code through a lazily imported chunk; import it up front so a cold
// runner can't outlast vi.waitFor's 1 s default (see leaderboard.test.ts).
beforeAll(async () => {
  await import("../../markdown/markdown");
});

describe("competitions", () => {
  it("redirects the old /home to /competitions and shows active cards with countdown, GPUs and the top three", async () => {
    await boot("/home", [
      board(1, "test-leaderboard", {
        deadline: ACTIVE,
        gpu_types: ["T4", "L4"],
        priority_gpu_type: "T4",
        top_users: [
          { rank: 1, score: 0.000123, user_name: "alice" },
          { rank: 2, score: 0.0002, user_name: "bob" },
          { rank: 3, score: 0.0003, user_name: "" },
        ],
      }),
    ]);
    expect(url().pathname).toBe("/competitions");
    expect(heading("Competitions")).not.toBeNull();
    const card = link(/test-leaderboard/);
    expect(card).toHaveAttribute("href", "/leaderboard/1");
    expect(card).toHaveTextContent("Live");
    expect(card).toHaveTextContent("L4, T4"); // api.ts orders GPUs
    expect(card).toHaveTextContent("2 days 5 hours remaining");
    expect(card).toHaveTextContent(/· ends/);
    expect(card).toHaveTextContent("alice");
    expect(card).toHaveTextContent("123.000μs");
    expect(card.querySelector('[title="Gold medal"]')).toHaveTextContent("1");
    expect(card.querySelector('[title="Bronze medal"]')).toHaveTextContent("3");
  });

  it("keeps an old /home link's query, replacing the entry rather than adding one", async () => {
    const length = history.length;
    await boot("/home?use_beta&competition=pmpp-v2&archive_search=sort", [board(539, "histogram_v2"), board(542, "sort_v2")]);
    expect(url().pathname).toBe("/competitions");
    expect(url().searchParams.get("competition")).toBe("pmpp-v2");
    expect(url().searchParams.get("archive_search")).toBe("sort");
    expect(url().searchParams.has("use_beta")).toBe(true);
    expect(history.length).toBe(length);
    expect(heading("PMPP v2 Practice Problems")).not.toBeNull();
  });

  it("ticks the countdown on the wall clock without rebuilding the card", async () => {
    const { settle } = await boot("/competitions", [board(1, "ticking", { deadline: "2025-01-01T00:30:45Z" })]);
    const card = link(/ticking/);
    expect(card).toHaveTextContent("30 minutes 45 seconds remaining");
    vi.setSystemTime(new Date(NOW.getTime() + 5000));
    await new Promise((resolve) => setTimeout(resolve, 1100)); // the 1s wake timer
    await settle();
    expect(link(/ticking/)).toBe(card);
    expect(card).toHaveTextContent("30 minutes 40 seconds remaining");
  });

  it("splits active, beginner, private and completed sections in order", async () => {
    await boot("/competitions", [
      board(1, "competition_problem", { deadline: ACTIVE }),
      board(2, "grayscale_v3", { deadline: FAR }),
      board(3, "private-competition", { deadline: ACTIVE, visibility: "closed" }),
      board(539, "histogram_v2"),
    ]);
    const order = ["Active Competitions", "Getting Started", "Private Competitions", "Completed Competitions"].map((name) => heading(name));
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1]!.compareDocumentPosition(order[i]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    }
    // Always-open practice boards say "Open" and hide the countdown.
    const beginner = link(/grayscale_v3/);
    expect(beginner).toHaveTextContent("Open");
    expect(visible(".tile-time").filter((t) => beginner.contains(t))).toHaveLength(0);
    expect(link(/PMPP.*v2/)).toHaveAttribute("href", "/competitions?competition=pmpp-v2");
    expect(visible("a").some((a) => /^histogram_v2/.test(a.textContent))).toBe(false);
  });

  it("says so when there are no leaderboards", async () => {
    await boot("/competitions", []);
    expect(visible("p").some((p) => p.textContent === "No active leaderboards found.")).toBe(true);
    expect(heading("Completed Competitions")).toBeNull();
  });

  it("shows an alert for a failed load, and sends server errors to the error page", async () => {
    app = await bootApp("/competitions", { "/api/me": { data: me }, "/api/leaderboard-summaries": { status: 503, message: "Something went wrong" } });
    expect(visible('[role="alert"]')[0]).toHaveTextContent("Error (503)");
    expect(visible('[role="alert"]')[0]).toHaveTextContent("Something went wrong");
    app.stop();
    app = await bootApp("/competitions", { "/api/me": { data: me }, "/api/leaderboard-summaries": { status: 500, message: "boom" } });
    expect(url().pathname).toBe("/500");
    expect(heading("500. Internal Server Error")).not.toBeNull();
  });

  it("opens a competition, supports back/forward, and returns to the archive keeping flags", async () => {
    const { settle } = await boot("/competitions?use_beta&force_refresh", [
      board(539, "histogram_v2", { gpu_types: ["A100", "B200"], top_users: [{ rank: 1, score: 0.001, user_name: "archive winner" }] }),
      board(542, "sort_v2"),
      board(603, "vectoradd_v3"),
    ]);
    const group = link(/PMPP.*v2/);
    expect(group).toHaveTextContent("2 leaderboards");
    click(group);
    await settle();
    expect(url().searchParams.get("competition")).toBe("pmpp-v2");
    expect(url().searchParams.has("use_beta")).toBe(true);
    expect(heading("PMPP v2 Practice Problems")).toBe(document.activeElement);
    const histogram = link(/histogram_v2/);
    expect(histogram).toHaveAttribute("href", "/leaderboard/539");
    expect(histogram).toHaveTextContent("Ended");
    expect(histogram).toHaveTextContent("B200, A100");
    expect(histogram).toHaveTextContent("archive winner");
    expect(visible("a").some((a) => /vectoradd_v3/.test(a.textContent))).toBe(false);

    history.back();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await settle();
    expect(url().searchParams.has("competition")).toBe(false);
    expect(heading("Completed Competitions")).not.toBeNull();
    history.forward();
    await new Promise((resolve) => setTimeout(resolve, 20));
    await settle();
    expect(link(/histogram_v2/)).toBeTruthy();

    const back = link("All completed competitions");
    const backUrl = new URL(back.getAttribute("href")!, location.origin);
    expect(backUrl.searchParams.has("competition")).toBe(false);
    expect(backUrl.searchParams.has("force_refresh")).toBe(true);
    expect(backUrl.hash).toBe("#completed-competitions");
    click(back);
    await settle();
    expect(heading("Completed Competitions")).not.toBeNull();
    expect(document.activeElement?.id).toBe("completed-competitions");
  });

  it("searches titles and problem names into the URL, and keeps the search across a competition", async () => {
    const { settle } = await boot("/competitions?use_beta", [board(539, "histogram_v2"), board(542, "sort_v2"), board(603, "vectoradd_v3")]);
    const search = visible("input")[0] as HTMLInputElement;
    expect(search).toHaveAccessibleName("Search completed competitions");
    type(search, "PMPP v2");
    await settle();
    expect(url().searchParams.get("archive_search")).toBe("PMPP v2");
    expect(link(/PMPP.*v2/)).toBeTruthy();
    expect(visible("a").some((a) => /PMPP v3/.test(a.textContent))).toBe(false);

    type(search, "SORT_V2");
    await settle();
    const group = link(/PMPP.*v2/);
    expect(new URL(group.href).searchParams.get("archive_search")).toBe("SORT_V2");

    type(search, "no-such-competition");
    await settle();
    expect(visible('[role="status"]').some((n) => n.textContent === "No completed competitions match your search.")).toBe(true);
    type(search, "sort_v2");
    await settle();
    click(link(/PMPP.*v2/));
    await settle();
    click(link("All completed competitions"));
    await settle();
    expect(url().searchParams.get("archive_search")).toBe("sort_v2");
    expect((visible("input")[0] as HTMLInputElement).value).toBe("sort_v2");
    expect(visible("a").some((a) => /PMPP v3/.test(a.textContent))).toBe(false);
  });

  it("counts only ended members while active ones keep their sections", async () => {
    const { settle } = await boot("/competitions", [
      board(539, "histogram_v2"),
      board(538, "grayscale_v2", { deadline: FAR }),
      board(700, "active-private", { deadline: ACTIVE, visibility: "closed" }),
    ]);
    expect(link(/grayscale_v2/)).toHaveAttribute("href", "/leaderboard/538");
    const group = link(/PMPP.*v2/);
    expect(group).toHaveTextContent("1 leaderboard");
    click(group);
    await settle();
    expect(link(/histogram_v2/)).toBeTruthy();
    expect(visible("a").some((a) => /grayscale_v2/.test(a.textContent))).toBe(false);
    expect(heading("Active Competitions")).toBeNull();
  });

  it("keeps an unmapped completed board reachable through a fallback group", async () => {
    const { settle } = await boot("/competitions", [board(789, "unmapped-lab-challenge")]);
    const fallback = link(/unmapped-lab-challenge/);
    expect(fallback).toHaveTextContent("1 leaderboard");
    click(fallback);
    await settle();
    expect(link(/unmapped-lab-challenge/)).toHaveAttribute("href", "/leaderboard/789");
  });

  it("shows a return path for an unknown competition, but not before the data is in", async () => {
    const { settle } = await boot("/competitions?competition=unknown&use_beta", [board(539, "histogram_v2")]);
    expect(heading("Competition not found")).not.toBeNull();
    click(link("All completed competitions"));
    await settle();
    expect(url().searchParams.has("use_beta")).toBe(true);
    expect(link(/PMPP.*v2/)).toBeTruthy();

    app?.stop();
    app = await bootApp("/competitions?competition=unknown", { "/api/me": { data: me }, "/api/leaderboard-summaries": { status: 503, message: "Archive unavailable" } });
    expect(heading("Competition not found")).toBeNull();
    expect(visible('[role="alert"]')[0]).toHaveTextContent("Archive unavailable");
  });

  it("opens the CLI guide without leaving /competitions, and closes it from the button and Escape", async () => {
    const { settle } = await boot("/competitions", [board(778, "grayscale_v3", { deadline: FAR })]);
    const open = visible("button").filter((b) => b.textContent === "Make your first submission");
    expect(open).toHaveLength(1);
    click(open[0]!);
    await settle();
    const dialog = document.querySelector("dialog")!;
    expect(dialog.open).toBe(true);
    expect(dialog).toHaveAccessibleName("Make your first submission");
    // The markdown chunk loads on first open.
    await vi.waitFor(async () => {
      await settle();
      expect(dialog.querySelector("h2:not(.dialog-title)")).not.toBeNull();
    });
    expect([...dialog.querySelectorAll("h2")].map((h) => h.textContent)).toContain("3) Download a starter kernel");
    expect(dialog).toHaveTextContent("popcorn-cli submit --gpu A100 --leaderboard grayscale_v3 --mode leaderboard submission.py");
    expect(dialog.querySelector(".code-block .token")).not.toBeNull(); // highlighted
    expect(url().pathname).toBe("/competitions");

    click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Close")!);
    await settle();
    expect(dialog.open).toBe(false);

    click(open[0]!);
    await settle();
    expect(dialog.open).toBe(true);
    dialog.open = false; // Escape: the browser closes the dialog, then fires 'close'
    dialog.dispatchEvent(new Event("close"));
    await settle();
    expect(dialog.open).toBe(false);
    click(open[0]!); // reopens: the page followed the browser's close
    await settle();
    expect(dialog.open).toBe(true);
  });
});
