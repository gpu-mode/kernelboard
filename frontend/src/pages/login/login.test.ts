// Login through the real app: provider links, returnTo, the signed-in redirect, OAuth errors.
import { afterEach, describe, expect, it, vi } from "vitest";
import { bootApp, click, link, visible, type App } from "../../tests/harness";

const signedOut = { authenticated: false, user: { id: null, provider: null, identity: null, display_name: null, avatar_url: null, is_admin: false } };
const sara = { authenticated: true, user: { id: "1", provider: "discord", identity: "1", display_name: "sara", avatar_url: null, is_admin: false } };

let app: App | null = null;

// /api/leaderboard/42: where the signed-in redirect test lands; the real page needs a board.
const board = { deadline: "2025-01-01T00:00:00Z", description: "", name: "grayscale", reference: "", starter: "", benchmarks: [], gpu_types: [], rankings: {} };

async function boot(url: string, me: unknown = signedOut) {
  app = await bootApp(url, { "/api/me": { data: me }, "/api/leaderboard/42": { data: board } });
  return app;
}

/** The `next` query param the backend will read from a provider link. */
function nextOf(name: RegExp): string | null {
  return new URL(link(name).href).searchParams.get("next");
}

const alerts = () => visible(".notice");

afterEach(() => {
  app?.stop();
  app = null;
  vi.unstubAllGlobals();
});

describe("login", () => {
  it("links every provider to its OAuth endpoint, returning home by default", async () => {
    await boot("/login");
    for (const provider of ["discord", "google", "github"]) {
      const a = link(new RegExp(`continue with ${provider}`, "i"));
      // returnTo is URL-encoded so paths with ?/& survive.
      expect(a).toHaveAttribute("href", `/api/auth/${provider}?next=%2Fhome`);
    }
    expect(nextOf(/continue with discord/i)).toBe("/home");
  });

  it("forwards returnTo as next, query string and hash intact", async () => {
    for (const returnTo of ["/leaderboard/42?tab=reference", "/news/post#some-heading", "/home?use_beta=&competition=pmpp-v2"]) {
      app?.stop();
      await boot(`/login?returnTo=${encodeURIComponent(returnTo)}`);
      expect(nextOf(/continue with discord/i)).toBe(returnTo);
      expect(nextOf(/continue with github/i)).toBe(returnTo);
    }
  });

  it("ignores off-site returnTo values, including parser-level bypasses", async () => {
    for (const returnTo of ["https://evil.com", "//evil.com/x", "evil", "/\\evil.com", "/\\/evil.com", "/\t/evil.com", "/\t\\evil.com", "/\n/evil.com"]) {
      app?.stop();
      await boot(`/login?returnTo=${encodeURIComponent(returnTo)}`);
      expect(nextOf(/continue with google/i)).toBe("/home");
    }
  });

  it("redirects an already-signed-in user to returnTo, replacing the login entry", async () => {
    const length = history.length;
    await boot(`/login?returnTo=${encodeURIComponent("/leaderboard/42?tab=reference")}`, sara);
    expect(location.pathname + location.search).toBe("/leaderboard/42?tab=reference");
    expect(history.length).toBe(length);
  });

  it("shows the OAuth error from the URL until closed", async () => {
    const app = await boot("/login?error=BadAuth&message=nope");
    expect(alerts()).toHaveLength(1);
    expect(alerts()[0]).toHaveTextContent("Failed to login");
    expect(alerts()[0]).toHaveTextContent("BadAuth: nope");
    click(visible("button").find((b) => b.getAttribute("aria-label") === "Close" && alerts()[0]!.contains(b))!);
    await app.settle();
    expect(alerts()).toHaveLength(0);
    // Dismissed stays dismissed while the URL keeps the error.
    click(document.body);
    await app.settle();
    expect(alerts()).toHaveLength(0);
  });

  it("shows the bare error code when there's no message, and hides it on a click away", async () => {
    const app = await boot("/login?error=BadAuth");
    expect(alerts()[0]).toHaveTextContent(/BadAuth$/);
    click(document.querySelector("main h1")!);
    await app.settle();
    expect(alerts()).toHaveLength(0);
  });

  it("hides the alert by itself after 4 s, as the Snackbar did", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    const app = await boot("/login?error=BadAuth");
    expect(alerts()).toHaveLength(1);
    vi.setSystemTime(Date.now() + 4100);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Shift" })); // any frame
    await app.settle();
    expect(alerts()).toHaveLength(0);
    vi.useRealTimers();
  });

  it("shows no alert without an error param", async () => {
    await boot("/login");
    expect(alerts()).toHaveLength(0);
  });
});
