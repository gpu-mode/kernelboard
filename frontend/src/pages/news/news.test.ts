// News through the real app: index rows, a post's lazy markdown, anchors, 404 and errors.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NewsPost } from "../../api/api";
import { bootApp, click, heading, link, visible, type App } from "../../tests/harness";

const me = { authenticated: false, user: { id: null, provider: null, identity: null, display_name: null, avatar_url: null, is_admin: false } };

const posts: NewsPost[] = [
  { id: "news-1", title: "Title One", date: "2025-07-10", category: "Category A", markdown: "This is **markdown** content one." },
  {
    id: "news-2",
    title: "Title Two",
    date: "2025-07-09",
    category: "Category B",
    markdown: ["Intro with a [link](https://example.com) and ![a chart](chart.png).", "", "## Second Section", "", "Details down here."].join("\n"),
  },
  { id: "math", title: "Math", date: "2025-07-08", category: "C", markdown: "Area is $x^2$, about $10 and $20." },
];

let app: App | null = null;

type NewsReply = { data: unknown } | { status: number; message: string };

async function boot(url: string, news: NewsReply | (() => Promise<NewsReply>) = { data: posts }) {
  app = await bootApp(url, { "/api/me": { data: me }, "/api/news": news });
  return app;
}

/** Lets the lazy chunks (markdown, KaTeX) load and the app render them. */
async function settleChunks(app: App, done: () => boolean) {
  await vi.waitFor(async () => {
    await app.settle();
    expect(done()).toBe(true);
  });
}

const h2 = (name: string) => visible("h2").find((h) => h.textContent === name) ?? null;

// jsdom doesn't scroll. Record which elements were scrolled to.
const scrollIntoView = vi.fn<(this: Element, arg?: boolean | ScrollIntoViewOptions) => void>();

beforeEach(() => {
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  app?.stop();
  app = null;
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("news", () => {
  it("shows the loading spinner until the posts arrive, without flashing 'Post not found'", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    const app = await boot("/news/news-1", () => held.then(() => ({ data: posts })));
    expect(visible('[role="progressbar"]')).toHaveLength(0); // inside the 200 ms grace period
    vi.setSystemTime(Date.now() + 250);
    await new Promise((resolve) => setTimeout(resolve, 250)); // the grace period's wake timer
    await app.settle();
    expect(visible('[role="progressbar"]')).toHaveLength(1);
    expect(document.body).not.toHaveTextContent(/post not found/i);
    release();
    await app.settle();
    expect(heading("Title One")).not.toBeNull();
    expect(visible('[role="progressbar"]')).toHaveLength(0);
  });

  it("shows the fetch error inline, and sends server errors to the error page", async () => {
    // 503 has no error page (useApi's map), so the page shows it inline.
    await boot("/news", { status: 503, message: "Something went wrong" });
    expect(visible('[role="alert"]')[0]).toHaveTextContent("Error (503)");
    expect(visible('[role="alert"]')[0]).toHaveTextContent("Something went wrong");
    app?.stop();
    await boot("/news", { status: 500, message: "boom" });
    expect(location.pathname).toBe("/500");
  });

  it("lists one row per post: readable date, title, category and a cleaned-up excerpt", async () => {
    await boot("/news");
    expect(heading("News")).not.toBeNull();
    expect(heading("All posts")).toBeNull(); // no redundant section header under the title
    const rows = visible("main li a");
    expect(rows).toHaveLength(3);
    const [first, second] = rows;
    expect(first).toHaveAttribute("href", "/news/news-1");
    expect(first!.querySelector("h3")).toHaveTextContent("Title One");
    const date = first!.querySelector("time")!;
    expect(date).toHaveTextContent("Jul 10, 2025");
    expect(date).toHaveAttribute("datetime", "2025-07-10");
    expect(first).toHaveTextContent("Category A");
    expect(first).toHaveTextContent("This is markdown content one.");
    expect(second).toHaveAttribute("href", "/news/news-2");
    // Link text kept; the image and the heading are not prose.
    expect(second).toHaveTextContent("Intro with a link and . Details down here.");
    expect(second).not.toHaveTextContent("Second Section");
    expect(document.title).toBe("GPU MODE");
  });

  it("drops bylines and 'Click here' lead-ins from excerpts, and the default category", async () => {
    await boot("/news", {
      data: [
        {
          id: "hack",
          title: "Anatomy of a Reward Hack",
          date: "2026-03-09",
          category: "General",
          markdown: "*by Natalia Kokoromyti*\n\nClick [here](https://example.com) to see the full submission.\n\nMy agent was pushing hard.",
        },
      ],
    });
    const row = link(/Anatomy of a Reward Hack/);
    expect(row).toHaveTextContent("Mar 9, 2026");
    expect(row.querySelector("p")).toHaveTextContent(/^My agent was pushing hard\.$/);
    expect(row).not.toHaveTextContent("General");
  });

  it("navigates from a row to the post and back to the index", async () => {
    const app = await boot("/news");
    click(link(/Title Two/));
    await app.settle();
    expect(location.pathname).toBe("/news/news-2");
    expect(heading("Title Two")).not.toBeNull();
    const meta = visible("article time")[0]!;
    expect(meta).toHaveTextContent("Jul 9, 2025");
    expect(meta.parentElement).toHaveTextContent("Jul 9, 2025· Category B");
    expect(document.title).toBe("Title Two | GPU MODE");
    // The lazy markdown chunk resolves and renders the body.
    await settleChunks(app, () => h2("Second Section") !== null);
    expect(heading("Title One")).toBeNull();
    // An image is a plain <p><img>, not a <div> inside a <p>.
    const img = document.querySelector<HTMLImageElement>(".news-body img")!;
    expect(img.parentElement!.tagName).toBe("P");
    expect(document.querySelector(".news-body p div")).toBeNull();

    click(link("All news"));
    await app.settle();
    expect(location.pathname).toBe("/news");
    expect(visible("main li a").filter((a) => /Title (One|Two)/.test(a.textContent))).toHaveLength(2);
  });

  it("shows a 404 for an unknown slug", async () => {
    await boot("/news/does-not-exist");
    const alert = visible('[role="alert"]')[0]!;
    expect(alert).toHaveTextContent(/post not found/i);
    expect(alert).toHaveTextContent("404");
  });

  it("scrolls to the hash target once the lazy markdown has rendered it", async () => {
    const app = await boot("/news/news-2#second-section");
    await settleChunks(app, () => h2("Second Section") !== null);
    const target = h2("Second Section")!;
    expect(target).toHaveAttribute("id", "second-section");
    await vi.waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    expect(scrollIntoView.mock.contexts[0]).toBe(target);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth" });
    await app.settle();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });

  it("does not keep looking for a hash target that is not in the post", async () => {
    const app = await boot("/news/news-2#late-anchor");
    await settleChunks(app, () => h2("Second Section") !== null);
    expect(scrollIntoView).not.toHaveBeenCalled();
    // The markdown has rendered, so the lookup is done: an element that shows up afterwards
    // must not be scrolled to.
    const late = document.createElement("div");
    late.id = "late-anchor";
    document.body.append(late);
    click(document.body);
    await app.settle();
    expect(scrollIntoView).not.toHaveBeenCalled();
    late.remove();
  });

  it("puts a clicked heading's anchor in the URL without a new history entry", async () => {
    const app = await boot("/news/news-2");
    await settleChunks(app, () => h2("Second Section") !== null);
    const length = history.length;
    click(h2("Second Section")!);
    await app.settle();
    expect(location.pathname + location.hash).toBe("/news/news-2#second-section");
    expect(history.length).toBe(length);
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("loads KaTeX only for a post with math, and keeps currency as text", async () => {
    const app = await boot("/news/news-1");
    await settleChunks(app, () => document.querySelector(".news-body strong") !== null);
    expect(document.querySelector(".katex")).toBeNull();

    click(link("All news"));
    await app.settle();
    click(link(/Math/));
    await settleChunks(app, () => document.querySelector(".news-body .katex") !== null);
    const body = document.querySelector(".news-body")!;
    expect(body.querySelectorAll(".katex")).toHaveLength(1);
    expect(body).toHaveTextContent("about $10 and $20.");
  });
});
