// Lectures (/lectures, /events) through the real app: the upcoming lectures, the calendar feed,
// and the hand-maintained hackathons' date rules.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bootApp, click, heading, link, visible, type App } from "../../tests/harness";

// An upcoming lecture as /api/community sends it.
type UpcomingEvent = { id: string; name: string; description: string; scheduled_start_time: string; scheduled_end_time?: string | null; watch_url: string };

const me = { authenticated: false, user: { id: null, provider: null, identity: null, display_name: null, avatar_url: null, is_admin: false } };

let app: App | null = null;

async function boot(url: string, upcoming: UpcomingEvent[] | { status: number; message: string } = []) {
  const community = Array.isArray(upcoming)
    ? { data: { discord_members: null, lectures: null, upcoming, youtube_subscribers: null, highlights: [] } }
    : upcoming;
  app = await bootApp(url, { "/api/me": { data: me }, "/api/community": community });
  return app;
}

/** The visible event row titled `title`, or null. */
function row(title: string): HTMLElement | null {
  return visible(".event-row").find((r) => r.querySelector("h3")?.textContent === title) ?? null;
}

const chipOf = (title: string) => {
  const chip = row(title)?.querySelector<HTMLElement>(".status-label") ?? null;
  return chip === null || chip.style.display === "none" ? null : chip.textContent;
};
const metaOf = (title: string) => row(title)?.querySelector(".event-row-meta")?.textContent ?? null;

/** The rows of the list under the section heading `title`, as text. */
function listUnder(title: string): string[] {
  const section = heading(title)!.closest("section")!;
  return [...section.querySelector("ul")!.children].map((li) => li.querySelector("h3")?.textContent ?? li.textContent);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
});

afterEach(() => {
  app?.stop();
  app = null;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("lectures", () => {
  it("is titled Lectures on both paths", async () => {
    await boot("/events");
    expect(heading("Lectures")).not.toBeNull();
    expect(heading("Upcoming lectures")).not.toBeNull();
    expect(heading("Hackathons & competitions")).not.toBeNull();
  });

  it("keeps an in-person event through its last local day, with a Today chip on the day", async () => {
    vi.setSystemTime(new Date(2026, 2, 13, 12)); // Mar 13, local noon
    await boot("/events");
    expect(row("GPU MODE x Diffusion Meetup")).toBeNull(); // Mar 11: over
    expect(chipOf("PyTorch Helion Hackathon")).toBe("Upcoming"); // Mar 14
    app?.stop();

    vi.setSystemTime(new Date(2026, 2, 14, 23, 59)); // the event's last local minute
    await boot("/events");
    expect(chipOf("PyTorch Helion Hackathon")).toBe("Today");
    expect(metaOf("PyTorch Helion Hackathon")).toBe("Mar 14, 2026 · San Francisco, CA");
    app?.stop();

    vi.setSystemTime(new Date(2026, 2, 15, 0, 0)); // the next local day
    await boot("/events");
    expect(row("PyTorch Helion Hackathon")).toBeNull();
    expect(chipOf("SemiAnalysis x FluidStack Hackathon")).toBe("Today");
  });

  it("follows the clock: a day ending flips the chips without a reload", async () => {
    vi.setSystemTime(new Date(2026, 2, 14, 23, 59, 59, 900));
    const app = await boot("/events");
    expect(chipOf("PyTorch Helion Hackathon")).toBe("Today");
    vi.setSystemTime(new Date(2026, 2, 15, 0, 0, 0, 50));
    await new Promise((resolve) => setTimeout(resolve, 150)); // the wake timer for midnight
    await app.settle();
    expect(row("PyTorch Helion Hackathon")).toBeNull();
    expect(chipOf("SemiAnalysis x FluidStack Hackathon")).toBe("Today");
  });

  it("lists hackathons and competitions in date order through their last day, with Ongoing/Upcoming chips", async () => {
    vi.setSystemTime(new Date(2026, 2, 30, 18)); // the speedrun's last day
    await boot("/lectures");
    expect(listUnder("Hackathons & competitions")).toEqual([
      "The $1.1M AMD x GPU MODE - E2E Model Speedrun", // Mar 6 - 30
      "GPU MODE IRL Hackathon - PyTorch Conference Europe", // Apr 9
      "Linear Algebra Kernels For The Age Of Research", // Jun 12
      "One Layer Deeper", // Jul 16
    ]);
    expect(heading("Hackathons & competitions")!.parentElement).toHaveTextContent("Hackathons & competitions4");
    expect(chipOf("The $1.1M AMD x GPU MODE - E2E Model Speedrun")).toBe("Ongoing");
    expect(metaOf("The $1.1M AMD x GPU MODE - E2E Model Speedrun")).toMatch(/^Mar 6\s–\s30, 2026 · Online$/u);
    expect(chipOf("One Layer Deeper")).toBe("Upcoming");
    expect(row("Blackwell NVFP4 Kernel Hackathon")).toBeNull(); // ended Feb 20
    // Rows are links: other sites open in a new tab, a news post stays in the app.
    expect(row("One Layer Deeper")!.closest("a")).toHaveAttribute("target", "_blank");
    const post = row("Linear Algebra Kernels For The Age Of Research")!.closest("a")!;
    expect(post).toHaveAttribute("href", "/news/linear-algebra-kernels-age-of-research");
    expect(post).not.toHaveAttribute("target");
    app?.stop();

    vi.setSystemTime(new Date(2026, 8, 1));
    await boot("/events");
    expect(listUnder("Hackathons & competitions")).toEqual(["Nothing on the calendar right now. New events are announced on Discord."]);
  });

  it("shows upcoming lectures, hiding ones that have ended, with calendar and YouTube links", async () => {
    vi.setSystemTime(new Date("2026-05-01T12:00:00Z"));
    await boot("/lectures", [
        { id: "1", name: "Past lecture", description: "", scheduled_start_time: "2026-04-01T17:00:00Z", watch_url: "https://www.youtube.com/@GPUMODE/streams" },
        { id: "2", name: "Running lecture", description: "Live now", scheduled_start_time: "2026-05-01T11:00:00Z", scheduled_end_time: "2026-05-01T13:00:00Z", watch_url: "https://www.youtube.com/@GPUMODE/streams" },
        { id: "3", name: "Next lecture", description: "", scheduled_start_time: "2026-05-08T17:00:00Z", watch_url: "https://www.youtube.com/watch?v=next0000001" },
        { id: "4", name: "Broken lecture", description: "", scheduled_start_time: "soon", watch_url: "https://www.youtube.com/@GPUMODE/streams" },
    ]);
    expect(listUnder("Upcoming lectures")).toEqual(["Running lecture", "Next lecture"]);
    expect(row("Running lecture")).toHaveTextContent("Live now");
    expect(chipOf("Running lecture")).toBe("Live");
    expect(chipOf("Next lecture")).toBeNull();
    const next = new Date("2026-05-08T17:00:00Z");
    expect(metaOf("Next lecture")).toContain(`, ${next.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · `);
    const calendar = [...row("Next lecture")!.querySelectorAll("a")].find((a) => a.textContent === "Add to calendar")!;
    const params = new URL(calendar.href).searchParams;
    expect(params.get("text")).toBe("Next lecture");
    expect(params.get("dates")).toBe("20260508T170000Z/20260508T180000Z"); // no end: an hour
    expect(calendar).toHaveAttribute("target", "_blank");
    // Lectures stream on YouTube: the scheduled stream when there is one, else the channel's streams.
    expect(params.get("details")).toBe("Watch live on YouTube: https://www.youtube.com/watch?v=next0000001");
    expect(row("Next lecture")!.querySelector('a[href="https://www.youtube.com/watch?v=next0000001"]')).toHaveTextContent("Watch on YouTube");
    expect(row("Running lecture")!.querySelector('a[href="https://www.youtube.com/@GPUMODE/streams"]')).toHaveTextContent("Watch on YouTube");
    expect(document.querySelector('main a[href*="discord.com/events"]')).toBeNull();
  });

  it("says so in one line when there are no lectures, or they failed to load", async () => {
    await boot("/events");
    expect(listUnder("Upcoming lectures")).toEqual(["No lectures scheduled right now. New ones are announced on Discord."]);
    app?.stop();
    await boot("/events", { status: 503, message: "down" });
    expect(listUnder("Upcoming lectures")).toEqual(["Couldn't load the upcoming lectures. They're also listed on Discord."]);
  });

  it("copies the calendar feed URL, and says how to copy it by hand if that fails", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    const app = await boot("/events");
    expect(visible("code").some((c) => c.textContent === "https://www.gpumode.com/api/events/calendar.ics")).toBe(true);
    expect(link(/Google Calendar/)).toHaveAttribute("href", "https://calendar.google.com/calendar/r/settings/addbyurl");
    const copy = visible("button").find((b) => b.textContent === "Copy URL")!;
    click(copy);
    await app.settle();
    expect(writeText).toHaveBeenCalledWith("https://www.gpumode.com/api/events/calendar.ics");
    expect(copy).toHaveTextContent("Copied");

    writeText.mockImplementation(() => Promise.reject(new Error("denied")));
    click(copy);
    await app.settle();
    expect(visible("p").some((p) => p.textContent === "Couldn't copy automatically. Select the URL above and copy it.")).toBe(true);
    Reflect.deleteProperty(navigator, "clipboard");
  });

  it("links the YouTube lecture archive", async () => {
    await boot("/lectures");
    const archive = link(/Lecture archive/);
    expect(archive).toHaveAttribute("href", "https://www.youtube.com/@GPUMODE");
    expect(archive).toHaveAttribute("target", "_blank");
  });
});
