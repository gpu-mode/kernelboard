// Nav, footer, theme toggle and the account menu through the real app.
import { afterEach, describe, expect, it, vi } from "vitest";
import { bootApp, click, link, visible, type App } from "./tests/harness";

const signedOut = { authenticated: false, user: { id: null, provider: null, identity: null, display_name: null, avatar_url: null, is_admin: false } };
const sara = { authenticated: true, user: { id: "test-id-1", provider: "discord", identity: "123", display_name: "sara", avatar_url: "https://cdn.discordapp.com/sara.png", is_admin: false } };
const summaries = { data: { leaderboards: [], now: "2025-01-01T00:00:00Z" } };
const community = { discord_members: null, lectures: null, upcoming: [], youtube_subscribers: null, highlights: [] };

let app: App | null = null;

afterEach(() => {
  app?.stop();
  app = null;
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("shell", () => {
  it("renders the sections in order, routes them in-app, and underlines the active one", async () => {
    app = await bootApp("/", {
      "/api/me": { data: signedOut },
      "/api/leaderboard-summaries": summaries,
      "/api/community": { data: community },
      "/api/news": { data: [] },
    });
    const nav = document.querySelector('nav[aria-label="Main"]')!;
    const sections = [...nav.querySelectorAll("a")].map((a) => [a.textContent, a.getAttribute("href")]);
    expect(sections).toEqual([
      ["Lectures", "/lectures"],
      ["Competitions", "/competitions"],
      ["Working groups", "/working-groups"],
      ["News", "/news"],
    ]);
    // The wordmark is the way home, and home is no section: nothing is underlined there.
    const wordmark = document.querySelector<HTMLAnchorElement>("header a.site-logo")!;
    expect(wordmark).toHaveAttribute("href", "/");
    expect(wordmark.querySelector("img")).toHaveAttribute("alt", "GPU MODE");
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
    click(link("News"));
    await app.settle();
    expect(location.pathname).toBe("/news");
    expect(link("News")).toHaveAttribute("aria-current", "page");
    expect(document.querySelector("main h1")).toHaveTextContent(/^News$/);
    click(link("Competitions"));
    await app.settle();
    expect(location.pathname).toBe("/competitions");
    expect(link("Competitions")).toHaveAttribute("aria-current", "page");
    expect(link("News")).not.toHaveAttribute("aria-current");
    click(wordmark);
    await app.settle();
    expect(location.pathname).toBe("/");
    expect(nav.querySelectorAll('[aria-current="page"]')).toHaveLength(0);
  });

  it("underlines Lectures for the old /events alias, and Competitions on a leaderboard, /live and the old /home", async () => {
    app = await bootApp("/events", { "/api/me": { data: signedOut } });
    expect(link("Lectures")).toHaveAttribute("aria-current", "page");
    app.stop();
    app = await bootApp("/leaderboard/339", { "/api/me": { data: signedOut }, "/api/leaderboard/339": { data: { deadline: "2025-01-01T00:00:00Z", description: "", name: "grayscale", reference: "", starter: "", benchmarks: [], gpu_types: [], rankings: {} } } });
    expect(link("Competitions")).toHaveAttribute("aria-current", "page");
    app.stop();
    app = await bootApp("/live", { "/api/me": { data: signedOut }, "/api/leaderboard-summaries": summaries });
    expect(link("Competitions")).toHaveAttribute("aria-current", "page");
    app.stop();
    app = await bootApp("/competitions", { "/api/me": { data: signedOut }, "/api/leaderboard-summaries": summaries });
    expect(location.pathname).toBe("/competitions");
    expect(link("Competitions")).toHaveAttribute("aria-current", "page");
  });

  it("keeps Discord one click away, opening in a new tab", async () => {
    app = await bootApp("/privacy", { "/api/me": { data: signedOut } });
    const discord = document.querySelector("header a.site-discord")!;
    expect(discord).toHaveAttribute("href", "https://discord.gg/gpumode");
    expect(discord).toHaveAttribute("target", "_blank");
    expect(discord.getAttribute("rel")).toContain("noopener");
  });

  it("shows the sponsor message and contact link in the footer", async () => {
    app = await bootApp("/privacy", { "/api/me": { data: signedOut } });
    const footer = document.querySelector("footer")!;
    expect(footer).toHaveTextContent(/Modal, Core Automation, and Northflank/);
    expect(link("reach out")).toHaveAttribute("href", "mailto:mark@gpumode.com");
  });

  it("cycles the theme light -> dark -> system and persists it", async () => {
    app = await bootApp("/competitions", { "/api/me": { data: signedOut }, "/api/leaderboard-summaries": summaries });
    const toggle = visible("button").find((b) => b.getAttribute("aria-label") === "Switch to light mode")!;
    expect(document.documentElement.dataset["theme"]).toBe("light"); // system, and the test OS is light
    click(toggle);
    await app.settle();
    expect(localStorage.getItem("theme-mode")).toBe("light");
    expect(toggle).toHaveAttribute("aria-label", "Switch to dark mode");
    click(toggle);
    await app.settle();
    expect(document.documentElement.dataset["theme"]).toBe("dark");
    expect(document.querySelector<HTMLImageElement>('img[alt="GPU MODE"]')!.getAttribute("src")).toBe("/gpu-mode-logo/white-cropped.svg");
    click(toggle);
    await app.settle();
    expect(localStorage.getItem("theme-mode")).toBe("system");
    expect(document.documentElement.dataset["theme"]).toBe("light");
  });

  it("shows Log in when signed out and nothing while /api/me is in flight", async () => {
    app = await bootApp("/competitions", { "/api/me": { data: signedOut }, "/api/leaderboard-summaries": summaries });
    expect(visible('[data-testid="login-btn"]')[0]).toHaveAttribute("href", "/login");
    expect(visible('[data-testid="login-btn"]')[0]).toHaveTextContent(/^Log in$/);
    expect(visible('[data-testid="profile-avatar"]')).toHaveLength(0);
  });

  it("shows the avatar and a logout-only menu, logs out, and reports it", async () => {
    let session: unknown = sara;
    app = await bootApp("/competitions", {
      "/api/me": () => ({ data: session }),
      "/api/logout": () => {
        session = signedOut;
        return { data: null };
      },
      "/api/leaderboard-summaries": summaries,
    });
    const avatar = visible('[data-testid="profile-avatar"]')[0]!;
    expect(avatar.querySelector("img")).toHaveAttribute("src", sara.user.avatar_url);
    expect(avatar.querySelector("img")).toHaveAttribute("alt", "sara");
    expect(visible('[data-testid="login-btn"]')).toHaveLength(0);
    click(avatar);
    await app.settle();
    const menu = visible('[role="menu"]')[0]!;
    expect(menu.querySelectorAll('[role="menuitem"]')).toHaveLength(1);
    expect(document.activeElement).toBe(menu.querySelector('[data-testid="logout-btn"]'));
    app.fetched.length = 0;
    click(menu.querySelector('[data-testid="logout-btn"]')!);
    await app.settle();
    expect(app.fetched).toEqual(["/api/logout", "/api/me"]);
    expect(visible(".notice")[0]).toHaveTextContent("Successfully logged out");
    expect(visible('[data-testid="login-btn"]')).toHaveLength(1);
    expect(visible('[role="menu"]')).toHaveLength(0);
  });

  it("closes the menu on Escape (focus back on the avatar) and on outside clicks", async () => {
    app = await bootApp("/competitions", { "/api/me": { data: sara }, "/api/leaderboard-summaries": summaries });
    const avatar = visible('[data-testid="profile-avatar"]')[0]!;
    click(avatar);
    await app.settle();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await app.settle();
    expect(visible('[role="menu"]')).toHaveLength(0);
    expect(document.activeElement).toBe(avatar);
    click(avatar);
    await app.settle();
    click(document.querySelector("main")!);
    await app.settle();
    expect(visible('[role="menu"]')).toHaveLength(0);
  });

  it("reports a failed logout", async () => {
    app = await bootApp("/competitions", { "/api/me": { data: sara }, "/api/leaderboard-summaries": summaries, "/api/logout": { status: 500, message: "server down" } });
    click(visible('[data-testid="profile-avatar"]')[0]!);
    await app.settle();
    click(visible('[data-testid="logout-btn"]')[0]!);
    await app.settle();
    const notice = visible(".notice")[0]!;
    expect(notice).toHaveTextContent("Logout failed");
    expect(notice).toHaveTextContent("server down");
  });

  it("shows the error pages and a 404 for unknown paths", async () => {
    app = await bootApp("/definitely/not/here", { "/api/me": { data: signedOut } });
    expect(document.querySelector("main")).toHaveTextContent("404. Page Not Found");
    click(link("Privacy"));
    await app.settle();
    expect(document.querySelector("main")).toHaveTextContent("Privacy");
  });
});
