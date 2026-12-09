import { describe, expect, it } from "vitest";
import { appLinkUrl, encode, parseHistoryState, parseUrl, sanitize, type Route } from "./route";

const parse = (path: string) => parseUrl(new URL(path, "https://www.gpumode.com"));

describe("parseUrl", () => {
  it("parses every route App.tsx had", () => {
    expect(parse("/")).toEqual({ type: "home" });
    expect(parse("/competitions").type).toBe("competitions");
    expect(parse("/home").type).toBe("competitions"); // the grid's old URL
    expect(parse("/leaderboard/42")).toEqual({ type: "leaderboard", id: "42", tab: "rankings" });
    expect(parse("/leaderboard/42?tab=Reference")).toEqual({ type: "leaderboard", id: "42", tab: "reference" });
    expect(parse("/leaderboard/42/editor?tab=rankings")).toEqual({ type: "leaderboard", id: "42", tab: "reference" });
    expect(parse("/news")).toEqual({ type: "newsIndex" });
    expect(parse("/news/hello-world#setup")).toEqual({ type: "newsPost", slug: "hello-world", anchor: "setup" });
    expect(parse("/working-groups")).toEqual({ type: "workingGroups" });
    expect(parse("/events")).toEqual({ type: "lectures", alias: "events" });
    expect(parse("/lectures")).toEqual({ type: "lectures", alias: "lectures" });
    expect(parse("/live?ids=1,x,3")).toEqual({ type: "live", ids: [1, 3] });
    expect(parse("/privacy")).toEqual({ type: "privacy" });
    expect(parse("/401")).toEqual({ type: "error", code: 401 });
    expect(parse("/500")).toEqual({ type: "error", code: 500 });
    expect(parse("/nope/deeper")).toEqual({ type: "notFound", path: "/nope/deeper" });
    expect(parse("/home/extra").type).toBe("notFound");
    expect(parse("/competitions/extra").type).toBe("notFound");
  });

  it("parses the competitions flags, archive state and anchor, at the new URL and the old /home", () => {
    const expected = {
      type: "competitions",
      useBeta: true,
      forceRefresh: true,
      competition: "pmpp-v2",
      archiveSearch: "sort",
      anchor: "completed-competitions",
    };
    expect(parse("/competitions?use_beta&force_refresh&competition=pmpp-v2&archive_search=sort#completed-competitions")).toEqual(expected);
    expect(parse("/home?use_beta&force_refresh&competition=pmpp-v2&archive_search=sort#completed-competitions")).toEqual({
      type: "competitions",
      useBeta: true,
      forceRefresh: true,
      competition: "pmpp-v2",
      archiveSearch: "sort",
      anchor: "completed-competitions",
    });
  });

  it("only follows same-origin login returnTo paths", () => {
    const returnTo = (raw: string) => {
      const route = parse(`/login?returnTo=${encodeURIComponent(raw)}`);
      if (route.type !== "login") throw new Error("not login");
      return encode(route.returnTo);
    };
    expect(returnTo("/leaderboard/7?tab=submission")).toBe("/leaderboard/7?tab=submission");
    expect(returnTo("//evil.com")).toBe("/");
    expect(returnTo("/\\evil.com")).toBe("/");
    expect(returnTo("https://evil.com/x")).toBe("/");
    expect(returnTo("/login?returnTo=/news")).toBe("/");
    expect(parse("/login?error=access_denied&message=nope")).toMatchObject({ error: { code: "access_denied", message: "nope" } });
  });
});

describe("encode", () => {
  it("round-trips canonical URLs", () => {
    for (const url of [
      "/",
      "/competitions",
      "/competitions?use_beta=&competition=pmpp-v2&archive_search=a+b#completed-competitions",
      "/leaderboard/42?tab=submission",
      "/news",
      "/news/post#heading",
      "/working-groups",
      "/events",
      "/lectures",
      "/live?ids=1,2",
      "/login?returnTo=%2Fleaderboard%2F7%3Ftab%3Drankings",
      "/privacy",
      "/500",
      "/somewhere",
    ]) {
      expect(encode(parse(url))).toBe(url);
    }
  });

  it("canonicalizes the old /home (keeping its query) and the old editor URL", () => {
    expect(encode(parse("/home"))).toBe("/competitions");
    expect(encode(parse("/home?competition=pmpp-v2&archive_search=sort#completed-competitions"))).toBe(
      "/competitions?competition=pmpp-v2&archive_search=sort#completed-competitions",
    );
    expect(encode(parse("/leaderboard/9/editor"))).toBe("/leaderboard/9?tab=reference");
  });
});

describe("sanitize", () => {
  const login = parse("/login?returnTo=/news");
  it("sends a signed-in visitor on /login to returnTo", () => {
    const me = { type: "loaded", key: "me", data: { authenticated: true, user: { id: "1", provider: "discord", identity: "1", display_name: "a", avatar_url: null, is_admin: false } } } as const;
    expect(sanitize(login, me)).toEqual({ type: "newsIndex" });
  });
  it("leaves everything else alone, by identity", () => {
    const home: Route = parse("/competitions");
    expect(sanitize(home, { type: "idle" })).toBe(home);
    expect(sanitize(login, { type: "idle" })).toBe(login);
  });
});

describe("appLinkUrl", () => {
  const current = new URL("https://www.gpumode.com/competitions?competition=x");
  const clickOn = (href: string, init: MouseEventInit = {}, attrs: Record<string, string> = {}) => {
    const a = document.createElement("a");
    a.setAttribute("href", href);
    for (const [k, v] of Object.entries(attrs)) a.setAttribute(k, v);
    const span = document.createElement("span");
    a.append(span);
    document.body.append(a);
    const events: MouseEvent[] = [];
    a.addEventListener("click", (e) => {
      events.push(e);
      e.preventDefault();
    });
    span.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0, ...init }));
    a.remove();
    const event = events[0];
    if (event === undefined) throw new Error("no click");
    return appLinkUrl(event, current)?.href ?? null;
  };

  it("routes plain same-origin app links", () => {
    expect(clickOn("/leaderboard/1")).toBe("https://www.gpumode.com/leaderboard/1");
    expect(clickOn("/competitions#completed-competitions")).toBe("https://www.gpumode.com/competitions#completed-competitions");
  });

  it("leaves modified clicks, other targets, downloads, server paths and other origins to the browser", () => {
    expect(clickOn("/news", { metaKey: true })).toBeNull();
    expect(clickOn("/news", { ctrlKey: true })).toBeNull();
    expect(clickOn("/news", { shiftKey: true })).toBeNull();
    expect(clickOn("/news", { button: 1 })).toBeNull();
    expect(clickOn("/news", {}, { target: "_blank" })).toBeNull();
    expect(clickOn("/news", {}, { download: "" })).toBeNull();
    expect(clickOn("/api/logout")).toBeNull();
    expect(clickOn("/static/images/x.png")).toBeNull();
    expect(clickOn("https://github.com/gpu-mode")).toBeNull();
    expect(clickOn("/competitions?competition=x#top")).toBeNull(); // same page, hash only
  });
});

describe("parseHistoryState", () => {
  it("accepts only what this build writes", () => {
    expect(parseHistoryState({ scrollY: 120 })).toEqual({ scrollY: 120 });
    expect(parseHistoryState(null)).toBeNull();
    expect(parseHistoryState({ usr: {}, key: "abc" })).toBeNull(); // react-router's entries
    expect(parseHistoryState({ scrollY: "12" })).toBeNull();
  });
});
