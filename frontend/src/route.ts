// The URL is state: parsed once into a Route, encoded back when we write history.
// Every Route is fully encoded in its URL (no modal owners or other context the URL can't
// hold), so history.state only carries the scroll position (see HistoryEntry). If a route
// ever gains such context, add it to HistoryEntry with a validator: history.state survives
// refreshes and deploys, so it can hold what an older build wrote.

import type { User } from "./lib/types/user";
import type { Remote } from "./state";

export type LeaderboardTab = "rankings" | "reference" | "submission";

export type LoginError = { code: string; message: string | null };

export type Route =
  | { type: "home" }
  // The competitions grid. Its old URL, /home, parses here too, so old links (and their
  // query) keep working: boot replaces them with the canonical /competitions.
  | {
      type: "competitions";
      useBeta: boolean;
      forceRefresh: boolean;
      // null: the overview. Otherwise one completed competition's cards.
      competition: string | null;
      // '' is "no search"; kept while a competition is open so "back" restores it.
      archiveSearch: string;
      // The "All completed competitions" link lands on the archive section.
      anchor: "completed-competitions" | null;
    }
  | { type: "leaderboard"; id: string; tab: LeaderboardTab }
  | { type: "newsIndex" }
  | { type: "newsPost"; slug: string; anchor: string | null }
  | { type: "workingGroups" }
  // Two URLs, one page; `alias` keeps whichever the visitor used.
  | { type: "lectures"; alias: "events" | "lectures" }
  | { type: "live"; ids: number[] }
  | { type: "login"; returnTo: Route; error: LoginError | null }
  | { type: "privacy" }
  | { type: "error"; code: 401 | 500 }
  | { type: "notFound"; path: string };

export const HOME: Route = { type: "home" };

function parseTab(raw: string | null): LeaderboardTab {
  switch (raw?.toLowerCase()) {
    case "reference":
      return "reference";
    case "submission":
      return "submission";
    default:
      return "rankings";
  }
}

// "1,2,x,3" -> [1, 2, 3]
function parseIds(raw: string | null): number[] {
  const ids: number[] = [];
  if (raw === null) return ids;
  for (const part of raw.split(",")) {
    if (part === "") continue;
    const id = Number(part);
    if (Number.isInteger(id)) ids.push(id);
  }
  return ids;
}

// `?returnTo=` is user-controlled and becomes the post-OAuth redirect, so only same-origin
// app paths are honored. Let the URL parser decide: browsers treat "/\\evil.com" and
// "/\tevil.com" as protocol-relative, which prefix checks miss.
function parseReturnTo(raw: string | null, origin: string): Route {
  if (raw === null || !raw.startsWith("/")) return HOME;
  let url: URL;
  try {
    url = new URL(raw, origin);
  } catch {
    return HOME;
  }
  if (url.origin !== origin) return HOME;
  const route = parseUrl(url);
  // Returning to the login page would loop.
  return route.type === "login" ? HOME : route;
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function parseUrl(url: URL): Route {
  const path = url.pathname.split("/").filter((s) => s !== "");
  const params = url.searchParams;
  const hash = decodeSegment(url.hash.slice(1));
  const notFound: Route = { type: "notFound", path: url.pathname };
  switch (path[0]) {
    case undefined:
      return { type: "home" };
    case "home":
    case "competitions":
      if (path.length > 1) return notFound;
      return {
        type: "competitions",
        useBeta: params.has("use_beta"),
        forceRefresh: params.has("force_refresh"),
        competition: params.get("competition"),
        archiveSearch: params.get("archive_search") ?? "",
        anchor: hash === "completed-competitions" ? "completed-competitions" : null,
      };
    case "leaderboard": {
      const id = path[1];
      if (id === undefined || path.length > 3) return notFound;
      // The old in-browser editor moved to the Starter Code tab.
      if (path[2] === "editor") return { type: "leaderboard", id: decodeSegment(id), tab: "reference" };
      if (path[2] !== undefined) return notFound;
      return { type: "leaderboard", id: decodeSegment(id), tab: parseTab(params.get("tab")) };
    }
    case "news": {
      const slug = path[1];
      if (path.length > 2) return notFound;
      if (slug === undefined) return { type: "newsIndex" };
      return { type: "newsPost", slug: decodeSegment(slug), anchor: hash === "" ? null : hash };
    }
    case "working-groups":
      return path.length === 1 ? { type: "workingGroups" } : notFound;
    case "events":
    case "lectures":
      return path.length === 1 ? { type: "lectures", alias: path[0] } : notFound;
    case "live":
      return path.length === 1 ? { type: "live", ids: parseIds(params.get("ids")) } : notFound;
    case "login": {
      if (path.length > 1) return notFound;
      // OAuth callbacks redirect back here with `?error=<code>&message=<detail>`.
      const code = params.get("error");
      return {
        type: "login",
        returnTo: parseReturnTo(params.get("returnTo"), url.origin),
        error: code === null ? null : { code, message: params.get("message") },
      };
    }
    case "privacy":
      return path.length === 1 ? { type: "privacy" } : notFound;
    case "401":
      return path.length === 1 ? { type: "error", code: 401 } : notFound;
    case "500":
      return path.length === 1 ? { type: "error", code: 500 } : notFound;
    default:
      return notFound;
  }
}

function withQuery(path: string, params: URLSearchParams): string {
  const query = params.toString();
  return query === "" ? path : `${path}?${query}`;
}

/** Route -> path + query + hash. The canonical URL: boot replaces a non-canonical one. */
export function encode(route: Route): string {
  switch (route.type) {
    case "home":
      return "/";
    case "competitions": {
      const params = new URLSearchParams();
      if (route.useBeta) params.set("use_beta", "");
      if (route.forceRefresh) params.set("force_refresh", "");
      if (route.competition !== null) params.set("competition", route.competition);
      if (route.archiveSearch !== "") params.set("archive_search", route.archiveSearch);
      return withQuery("/competitions", params) + (route.anchor === null ? "" : `#${route.anchor}`);
    }
    case "leaderboard":
      return `/leaderboard/${encodeURIComponent(route.id)}?tab=${route.tab}`;
    case "newsIndex":
      return "/news";
    case "newsPost":
      return `/news/${encodeURIComponent(route.slug)}${route.anchor === null ? "" : `#${encodeURIComponent(route.anchor)}`}`;
    case "workingGroups":
      return "/working-groups";
    case "lectures":
      return `/${route.alias}`;
    case "live":
      return route.ids.length === 0 ? "/live" : `/live?ids=${route.ids.join(",")}`;
    case "login": {
      const params = new URLSearchParams();
      const returnTo = encode(route.returnTo);
      if (returnTo !== "/") params.set("returnTo", returnTo);
      if (route.error !== null) {
        params.set("error", route.error.code);
        if (route.error.message !== null) params.set("message", route.error.message);
      }
      return withQuery("/login", params);
    }
    case "privacy":
      return "/privacy";
    case "error":
      return `/${route.code}`;
    case "notFound":
      return route.path;
  }
}

/**
 * Synchronous redirects that depend on state rather than the URL. Returns `route` itself when
 * nothing changes. A signed-in visitor on /login goes where they were headed.
 */
export function sanitize(route: Route, me: Remote<User>): Route {
  switch (route.type) {
    case "login":
      return me.type === "loaded" && me.data.authenticated ? route.returnTo : route;
    default:
      return route;
  }
}

/**
 * A same-origin link the app routes itself: plain left click, no modifiers, no target or
 * download, and not a server path (/api, /static). Hash-only changes on the current page
 * stay native. Used by the click listener (to preventDefault) and by render (to navigate),
 * so both agree.
 */
export function appLinkUrl(e: MouseEvent, current: URL): URL | null {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return null;
  if (!(e.target instanceof Element)) return null;
  const a = e.target.closest("a");
  if (a === null || a.hasAttribute("download") || a.rel.split(" ").includes("external")) return null;
  if (a.target !== "" && a.target !== "_self") return null;
  const href = a.getAttribute("href");
  if (href === null) return null;
  const url = new URL(href, current);
  if (url.origin !== current.origin) return null;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/static/")) return null;
  if (url.pathname === current.pathname && url.search === current.search && url.hash !== "") return null;
  return url;
}

// What we keep in history.state. Validated on read: it can come from an older build.
export type HistoryEntry = { scrollY: number };

export function parseHistoryState(state: unknown): HistoryEntry | null {
  if (typeof state !== "object" || state === null || !("scrollY" in state)) return null;
  const { scrollY } = state;
  return typeof scrollY === "number" && Number.isFinite(scrollY) ? { scrollY } : null;
}
