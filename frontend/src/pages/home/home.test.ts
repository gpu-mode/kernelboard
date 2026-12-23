// The home page (/) through the real app, from fixture data and a fixed clock.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LeaderboardSummary } from "../../api/api";
import { bootApp, click, heading, link, visible, type App } from "../../tests/harness";

const NOW = new Date("2026-12-09T12:00:00Z");
const DAY = 24 * 60 * 60 * 1000;
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();
const FAR = "2100-12-31T23:59:59Z"; // > 1 year: an always-open practice board

function board(id: number, name: string, deadline: string, overrides: Partial<LeaderboardSummary> = {}): LeaderboardSummary {
  return { id, name, deadline, visibility: "public", gpu_types: ["B200", "H100"], priority_gpu_type: "B200", top_users: null, ...overrides };
}

// Practice problems open, two competitions fully closed, one private board, and one PMPP v3
// board closed while the rest of PMPP v3 stays open (so PMPP v3 isn't "closed").
const BOARDS: LeaderboardSummary[] = [
  board(601, "vectoradd_v3", FAR, { gpu_types: ["MI300", "B200"] }),
  board(602, "grayscale_v3", FAR),
  board(603, "sort_v3", ago(2 * DAY)),
  board(539, "histogram_v2", ago(21 * DAY)),
  board(540, "sort_v2", ago(30 * DAY)),
  board(700, "qr", "2026-07-30T23:00:00Z"),
  board(701, "eigh", "2026-07-25T23:00:00Z"),
  board(800, "secret-lab", ago(-10 * DAY), { visibility: "closed" }),
];

const AMD = board(900, "amd-mxfp4-mm", "2026-12-31T20:00:00Z", {
  gpu_types: ["MI355X"],
  priority_gpu_type: "MI355X",
  top_users: [
    { rank: 1, score: 0.00004439, user_name: "Eve" },
    { rank: 2, score: 0.00004866, user_name: "Frank" },
    { rank: 3, score: 0.00005701, user_name: "Bob" },
  ],
});

const COMMUNITY = {
  discord_members: 32053,
  lectures: {
    count: 125,
    recent: [
      { number: 125, title: "Formalizing PTX in lean", url: "https://www.youtube.com/watch?v=zeSDiyvGtyA", published: ago(5 * DAY) },
      { number: 124, title: "Helion", url: "https://www.youtube.com/watch?v=5WoxAhvhJuU", published: ago(12 * DAY) },
    ],
  },
  upcoming: [
    { id: "e0", name: "Yesterday's talk", description: "", scheduled_start_time: ago(DAY), scheduled_end_time: ago(DAY - 3600_000), watch_url: "https://www.youtube.com/@GPUMODE/streams" },
    { id: "e1", name: "The Ultimate MoE Training Handbook", description: "", scheduled_start_time: "2026-12-11T19:00:00Z", scheduled_end_time: null, watch_url: "https://www.youtube.com/watch?v=moe00000001" },
    { id: "e2", name: "Together Compiler", description: "", scheduled_start_time: "2026-12-15T19:00:00Z", scheduled_end_time: "2026-12-15T20:00:00Z", watch_url: "https://www.youtube.com/@GPUMODE/streams" },
  ],
  youtube_subscribers: 35400,
  highlights: [] as Array<{ title: string; href: string; text: string }>,
};

const signedOut = { authenticated: false, user: { id: null, provider: null, identity: null, display_name: null, avatar_url: null, is_admin: false } };
const alice = { authenticated: true, user: { id: "discord:123", provider: "discord", identity: "123", display_name: "alice", avatar_url: null, is_admin: false } };

const MY_BOARDS = [
  {
    id: 601,
    name: "vectoradd_v3",
    deadline: FAR,
    gpu_type: "B200",
    rank: 9,
    ranked: 140,
    score: 0.0001049,
    next_score: 0.0001032,
    latest_submission: { id: 5001, time: ago(2 * 3600_000), status: "passed" },
  },
  {
    id: 602,
    name: "grayscale_v3",
    deadline: FAR,
    gpu_type: "B200",
    rank: 1,
    ranked: 96,
    score: 0.000412,
    next_score: null,
    latest_submission: { id: 5002, time: ago(60_000), status: "running" },
  },
  {
    id: 539,
    name: "histogram_v2",
    deadline: ago(21 * DAY),
    gpu_type: "H100",
    rank: null,
    ranked: 30,
    score: null,
    next_score: null,
    latest_submission: { id: 5003, time: ago(40 * DAY), status: "failed" },
  },
];

let app: App | null = null;

type Replies = Parameters<typeof bootApp>[1];

async function boot(overrides: Replies = {}, boards: LeaderboardSummary[] = BOARDS) {
  app = await bootApp("/", {
    "/api/me": { data: signedOut },
    "/api/leaderboard-summaries": { data: { leaderboards: boards, now: NOW.toISOString() } },
    "/api/community": { data: COMMUNITY },
    ...overrides,
  });
  return app;
}

/** A section's content column, by its margin label. */
function sectionBody(label: string): HTMLElement {
  const h2 = visible("h2").find((node) => node.firstChild?.textContent === label);
  if (h2 === undefined) throw new Error(`no section ${label}`);
  return h2.nextElementSibling as HTMLElement;
}

// ICU puts thin spaces around a range's en dash; compare them as plain spaces.
const text = (node: Element) => node.textContent.replace(/\s/gu, " ");

function recentRows(): string[] {
  return [...sectionBody("Recently").querySelectorAll("li")].map(text);
}

function labels(): string[] {
  return visible("main h2.home-sec-label").map((h2) => h2.firstChild?.nodeValue ?? "");
}

/** The one link with this text inside `scope`. */
function linkIn(scope: Element, name: string): HTMLAnchorElement {
  const matches = [...scope.querySelectorAll("a")].filter((a) => a.textContent === name);
  if (matches.length !== 1) throw new Error(`expected one link ${name}, found ${matches.length}`);
  return matches[0]!;
}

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

describe("home", () => {
  it("is / itself, says what GPU MODE is, and lists Learn, Compete, Build and Recently in order", async () => {
    await boot();
    expect(location.pathname).toBe("/");
    expect(document.title).toBe("GPU MODE");
    const main = document.querySelector("main")!;
    expect(main).toHaveTextContent("GPU MODE is a community for ML systems developers.");
    expect(main).toHaveTextContent("Lectures for beginners, kernel competitions for intermediates, and working groups for the advanced. 32,053 of us on Discord.");
    expect(labels()).toEqual(["Learn", "Compete", "Build", "Recently"]);
    // No marketing chrome: no buttons but the guide's, no images, no icons.
    expect(main.querySelectorAll("img, svg")).toHaveLength(0);
  });

  it("lists the next lectures and counts the archive", async () => {
    await boot();
    const learn = sectionBody("Learn");
    const rows = [...learn.querySelectorAll("li")].map((li) => li.textContent);
    expect(rows).toEqual(["Fri Dec 11The Ultimate MoE Training Handbook", "Tue Dec 15Together Compiler"]);
    const talk = link("The Ultimate MoE Training Handbook");
    expect(talk).toHaveAttribute("href", "https://www.youtube.com/watch?v=moe00000001");
    expect(talk).toHaveAttribute("target", "_blank");
    expect(link("All 125 lectures")).toHaveAttribute("href", "/lectures");
  });

  it("counts YouTube subscribers when the server knows them, and leaves the count out when not", async () => {
    await boot();
    expect(sectionBody("Learn")).toHaveTextContent(/^Weekly talks, streamed live and archived on YouTube \(35,400 subscribers\)\./);
    app!.stop();

    await boot({ "/api/community": { data: { ...COMMUNITY, youtube_subscribers: null } } });
    expect(sectionBody("Learn")).toHaveTextContent(/^Weekly talks, streamed live and archived on YouTube\./);
  });

  it("puts the server's highlights at the top, above what's running, in the same block", async () => {
    const highlights = [
      { title: "Something new", href: "/news/something-new", text: "The details are in the post." },
      { title: "Elsewhere", href: "https://example.com/elsewhere", text: "" },
    ];
    await boot({ "/api/community": { data: { ...COMMUNITY, highlights } } }, [...BOARDS, AMD]);
    const tops = visible(".home-now");
    expect(tops).toHaveLength(1);
    const items = [...tops[0]!.querySelectorAll(".home-now-item")].map((p) => p.textContent);
    expect(items[0]).toBe("Something newThe details are in the post.");
    expect(items[1]).toBe("Elsewhere");
    expect(items[2]).toMatch(/^Now running: amd-mxfp4-mm/);
    // A site path routes in the app; anything else opens in a new tab.
    expect(link("Something new")).toHaveAttribute("href", "/news/something-new");
    expect(link("Something new")).not.toHaveAttribute("target");
    expect(link("Elsewhere")).toHaveAttribute("target", "_blank");
  });

  it("shows the top block for a highlight alone, and not at all with neither", async () => {
    await boot({ "/api/community": { data: { ...COMMUNITY, highlights: [{ title: "Only this", href: "/news/x", text: "" }] } } });
    expect(visible(".home-now").map((node) => node.textContent)).toEqual(["Only this"]);
    expect(document.querySelector("main")).not.toHaveTextContent("Now running");
    app!.stop();

    await boot();
    expect(visible(".home-now")).toHaveLength(0);
  });

  it("puts the open practice problems and past competitions inline, grouped, public boards only", async () => {
    await boot();
    const compete = sectionBody("Compete");
    expect(compete).toHaveTextContent("Write a kernel, get it benchmarked on B200, H100, and MI300, see where you rank.");
    expect(compete).toHaveTextContent("Open now, 2 practice problems: vectoradd_v3, grayscale_v3.");
    expect(link("vectoradd_v3")).toHaveAttribute("href", "/leaderboard/601");
    // PMPP v2's two boards are one competition; PMPP v3 still has open boards, so it isn't past.
    expect(compete).toHaveTextContent("Past: PMPP v2 Practice Problems, Linear Algebra.");
    expect(linkIn(compete, "PMPP v2 Practice Problems")).toHaveAttribute("href", "/competitions?competition=pmpp-v2");
    expect(compete).not.toHaveTextContent("secret-lab");
    expect(link("All 7 leaderboards")).toHaveAttribute("href", "/competitions");
    expect(heading("Now running")).toBeNull();
    expect(document.querySelector("main")).not.toHaveTextContent("Now running");
  });

  it("invites starting a new working group via the microgrant program when none are active", async () => {
    await boot();
    const build = sectionBody("Build");
    expect(build).toHaveTextContent(
      /^Open-source projects built in the open on our channels\. Bring a project, or join one\.Start a new working group with the GPU MODE Microgrant Program/,
    );
    expect(linkIn(build, "GPU MODE Microgrant Program")).toHaveAttribute("href", "/news/microgrants");
    expect(linkIn(build, "Apply here")).toHaveAttribute("href", "https://forms.gle/dQt16GnvxEzN21pG7");
    expect(link("All working groups")).toHaveAttribute("href", "/working-groups");
  });

  it("lists what happened recently, newest first, as times ago on the frame's clock", async () => {
    const { settle } = await boot();
    expect(recentRows()).toEqual([
      "5 days agoLecture 125: Formalizing PTX in lean",
      "1 week agoLecture 124: Helion",
      "3 weeks agoPMPP v2 Practice Problems closed · 2 leaderboards",
      "3 months agoOne Layer Deeper wrapped up · Online, Jul 16 – Aug 30, 2026",
      "4 months agoLinear Algebra closed · 2 leaderboards",
    ]);
    // The Linear Algebra hackathon is those leaderboards closing: listed once.
    expect(sectionBody("Recently")).not.toHaveTextContent("Linear Algebra Kernels For The Age Of Research");
    expect(link("All news")).toHaveAttribute("href", "/news");

    // Two days on, the labels follow the clock without rebuilding the rows.
    const first = sectionBody("Recently").querySelector("li")!;
    vi.setSystemTime(new Date(NOW.getTime() + 2 * DAY));
    click(document.body);
    await settle();
    expect(sectionBody("Recently").querySelector("li")).toBe(first);
    expect(recentRows().slice(0, 3)).toEqual([
      "1 week agoLecture 125: Formalizing PTX in lean",
      "2 weeks agoLecture 124: Helion",
      "3 weeks agoPMPP v2 Practice Problems closed · 2 leaderboards",
    ]);
  });

  it("shows one Now running block only while a non-practice competition is open", async () => {
    const { settle } = await boot({}, [...BOARDS, AMD]);
    const now = visible(".home-now")[0]!;
    expect(now.textContent).toBe("Now running: amd-mxfp4-mm · on MI355X · ends Dec 31, 2026Leading: Eve 44.390μs, Frank 48.660μs, Bob 57.010μs. Enter");
    expect(link("Enter")).toHaveAttribute("href", "/leaderboard/900");
    // It sits above the intro.
    expect(now.compareDocumentPosition(visible(".home-intro")[0]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Its deadline passes: the block goes, and the competition joins the past.
    vi.setSystemTime(new Date("2027-01-01T00:00:00Z"));
    click(document.body);
    await settle();
    expect(visible(".home-now")).toHaveLength(0);
    expect(sectionBody("Compete")).toHaveTextContent("Past: AMD Developer Challenge February 2026,");
  });

  it("lists each board of a running multi-board competition under its title", async () => {
    const moe = board(901, "amd-moe-mxfp4", "2026-12-30T20:00:00Z", { gpu_types: ["MI355X"], priority_gpu_type: "MI355X" });
    await boot({}, [...BOARDS, AMD, moe]);
    const now = visible(".home-now")[0]!;
    expect(now.textContent).toBe(
      "Now running: AMD Developer Challenge February 2026 · ends Dec 31, 2026" +
        "amd-mxfp4-mm on MI355X: Eve 44.390μs, Frank 48.660μs, Bob 57.010μs." +
        "amd-moe-mxfp4 on MI355X: No ranked submissions yet.",
    );
    expect(linkIn(now, "amd-moe-mxfp4")).toHaveAttribute("href", "/leaderboard/901");
  });

  it("never counts practice problems or invite-only boards as running", async () => {
    await boot({}, [board(601, "vectoradd_v3", ago(-20 * DAY)), board(800, "secret-lab", ago(-10 * DAY), { visibility: "closed" })]);
    expect(visible(".home-now")).toHaveLength(0);
    expect(document.querySelector("main")).not.toHaveTextContent("Now running");
  });

  it("shows Your boards in the intro's place only when signed in, and asks for them only then", async () => {
    await boot();
    expect(heading("Your boards")).toBeNull();
    expect(app!.fetched).not.toContain("/api/me/boards");
    app!.stop();

    await boot({ "/api/me": { data: alice }, "/api/me/boards": { data: MY_BOARDS } });
    expect(app!.fetched).toContain("/api/me/boards");
    expect(heading("Your boards")).not.toBeNull();
    expect(visible(".home-intro")).toHaveLength(0);
    const rows = visible(".home-table tbody tr").map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent));
    expect(rows).toEqual([
      ["vectoradd_v3 on B200", "9 of 140", "104.900μs", "−1.6%", "passed, 2 hours ago"],
      ["grayscale_v3 on B200", "1 of 96", "412.000μs", "first", "running"],
      ["histogram_v2 on H100", "—", "—", "—", "failed, 1 month ago"],
    ]);
    expect(link("passed, 2 hours ago")).toHaveAttribute("href", "/leaderboard/601?tab=submission");
    // Everything else is the same page.
    expect(labels()).toEqual(["Your boards", "Learn", "Compete", "Build", "Recently"]);
  });

  it("keeps the intro for a signed-in visitor with no boards yet", async () => {
    await boot({ "/api/me": { data: alice }, "/api/me/boards": { data: [] } });
    expect(heading("Your boards")).toBeNull();
    expect(visible(".home-intro")[0]).toHaveTextContent("GPU MODE is a community for ML systems developers.");
  });

  it("degrades source by source instead of failing the page", async () => {
    await boot({
      "/api/community": { status: 500, message: "boom" },
      "/api/leaderboard-summaries": { status: 503, message: "down" },
    });
    expect(location.pathname).toBe("/");
    expect(labels()).toEqual(["Learn", "Compete", "Build", "Recently"]);
    expect(sectionBody("Learn")).toHaveTextContent("Couldn't load the lecture schedule. It's also on Discord.");
    expect(sectionBody("Compete")).toHaveTextContent("Couldn't load the competitions right now.");
    expect(link("All lectures")).toHaveAttribute("href", "/lectures");
    expect(link("All leaderboards")).toHaveAttribute("href", "/competitions");
    // The hand-listed events are still there.
    expect(recentRows()[0]).toMatch(/^3 months agoOne Layer Deeper wrapped up/);
  });

  it("says so when the upstreams were never reached, and when nothing is scheduled", async () => {
    await boot({ "/api/community": { data: { discord_members: null, lectures: null, upcoming: [], youtube_subscribers: null, highlights: [] } } });
    expect(document.querySelector("main")).toHaveTextContent("working groups for the advanced. Find us on Discord.");
    expect(sectionBody("Learn")).toHaveTextContent("No lectures scheduled right now. New ones are announced on Discord.");
    expect(link("All lectures")).toBeTruthy();
  });

  it("opens the CLI guide from How to submit without leaving the page", async () => {
    const { settle } = await boot();
    click(visible("button").find((b) => b.textContent === "How to submit")!);
    await settle();
    const dialog = document.querySelector("dialog")!;
    expect(dialog.open).toBe(true);
    expect(dialog).toHaveAccessibleName("Make your first submission");
    expect(location.pathname).toBe("/");
    click([...dialog.querySelectorAll("button")].find((b) => b.textContent === "Close")!);
    await settle();
    expect(dialog.open).toBe(false);
  });

  it("routes Past competitions to the grid's competition view", async () => {
    const { settle } = await boot();
    click(linkIn(sectionBody("Compete"), "PMPP v2 Practice Problems"));
    await settle();
    expect(location.pathname + location.search).toBe("/competitions?competition=pmpp-v2");
    expect(heading("PMPP v2 Practice Problems")).not.toBeNull();
  });
});
