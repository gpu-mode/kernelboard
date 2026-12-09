// The app: one state object, raw event listeners, and the one render(now) that runs every
// frame in phases: DOM reads -> inputs -> route -> commit -> DOM writes -> side effects.
// See ARCHITECTURE.md for how pages plug in.
import { getMe, logout } from "./api/api";
import { scheduleRender, setRender } from "./loop";
import {
  competitionsInput,
  competitionsPageState,
  initialCompetitionsPage,
  leaveCompetitions,
  renderCompetitions,
} from "./pages/competitions/competitions";
import { homeInput, homePageState, initialHomePage, leaveHome, renderHome } from "./pages/home/home";
// ---- rw-pages ----
import { initialLecturesPage, lecturesInput, lecturesPageState, renderLectures } from "./pages/lectures/lectures";
import { initialLivePage, liveInput, livePageState, renderLive } from "./pages/live/live";
import { initialLoginPage, loginInput, loginPageState, renderLogin } from "./pages/login/login";
import { initialNewsPage, newsInput, newsPageState, renderNews } from "./pages/news/news";
import { renderPrivacy } from "./pages/privacy/privacy";
import { renderWorkingGroups } from "./pages/workingGroups/workingGroups";
// ---- end rw-pages ----
import {
  initialLeaderboardPage,
  leaderboardInput,
  leaderboardPageState,
  leaveLeaderboard,
  readLeaderboard,
  renderLeaderboard,
} from "./pages/leaderboard/leaderboard";
import { renderErrorPage } from "./pages/static";
import { settle, settledRemote } from "./remote";
import { appLinkUrl, encode, parseHistoryState, parseUrl, sanitize, type Route } from "./route";
import { createShell, renderShell, shellInput, type ShellFocus } from "./shell";
import type { Effects, Frame, FrameEvents, Nav, PageState, State } from "./state";
import { loadThemeMode, nextThemeMode, saveThemeMode } from "./theme";

const NOTICE_MS = 4000;

function emptyEvents(): FrameEvents {
  return { boot: false, clicks: [], links: [], keydowns: [], inputs: [], dialogCloses: [], pointers: [], popstate: false, userScrolled: false, trendChart: [] };
}

/** The page's view state for `route`: kept while on the same page, fresh on entering one. */
function pageStateFor(route: Route, prev: PageState): PageState {
  switch (route.type) {
    case "home":
      return prev.type === "home" ? prev : initialHomePage();
    case "competitions":
      return prev.type === "competitions" ? prev : initialCompetitionsPage();
    // ---- rw-pages ----
    case "newsIndex":
    case "newsPost":
      return prev.type === "news" ? prev : initialNewsPage();
    case "lectures":
      return prev.type === "lectures" ? prev : initialLecturesPage();
    case "live":
      return prev.type === "live" ? prev : initialLivePage();
    case "login":
      return prev.type === "login" ? prev : initialLoginPage();
    // ---- end rw-pages ----
    case "leaderboard":
      return prev.type === "leaderboard" && prev.id === route.id ? prev : initialLeaderboardPage(route.id);
    default:
      return prev.type === "static" ? prev : { type: "static" };
  }
}

/** The page leaving the screen tears down browser state it owns (e.g. an open <dialog>). */
function leavePage(page: PageState): void {
  switch (page.type) {
    case "home":
      leaveHome();
      return;
    case "competitions":
      leaveCompetitions();
      return;
    case "leaderboard":
      leaveLeaderboard();
      return;
    // Nothing browser-owned to tear down.
    case "news":
    case "lectures":
    case "live":
    case "login":
    case "static":
      return;
  }
}

const sameScroll = (a: number, b: number) => Math.abs(a - b) < 1;

/** Starts the app on #root. Returns a stop function (tests; the page never stops). */
export function start(): () => void {
  const root = document.getElementById("root");
  if (root === null) throw new Error("index.html is missing #root");
  const main = createShell(root);
  const darkQuery = window.matchMedia("(prefers-color-scheme: dark)");
  // We restore scroll ourselves (render's side effects), once the page has its content.
  history.scrollRestoration = "manual";

  const initialRoute = parseUrl(new URL(location.href));
  const st: State = {
    route: initialRoute,
    page: pageStateFor(initialRoute, { type: "static" }),
    data: {
      me: { type: "idle" },
      logout: { type: "idle" },
      summaries: { type: "idle" },
      community: { type: "idle" },
      myBoards: { type: "idle" },
      // ---- rw-pages ----
      news: { type: "idle" },
      events: { type: "idle" },
      live: { boards: null, request: null },
      // ---- end rw-pages ----
      // ---- Leaderboard trend chart
      trendUser: { type: "idle" },
      trendCustom: { type: "idle" },
      trendFastest: { type: "idle" },
      trendSearch: { type: "idle" },
      // Leaderboard
      leaderboard: { type: "idle" },
      submissions: { type: "idle" },
      codes: new Map(),
    },
    theme: loadThemeMode(),
    userMenuOpen: false,
    notice: null,
    scrollRestore: null,
    events: { ...emptyEvents(), boot: true },
  };

  function render(now: number): number {
    const ev = st.events;

    // 1. DOM reads (browser-owned state), before any write.
    const url = new URL(location.href);
    const scrollY = window.scrollY;
    const activeElement = document.activeElement;
    const systemDark = darkQuery.matches;
    const entry = parseHistoryState(history.state);
    const wallNow = Date.now();
    const leaderboardReads = readLeaderboard(); // the code viewer's and tab strip's scroll, the viewport
    const fx: Effects = { focus: null, title: "GPU MODE", wakeAt: Infinity, run: [] };

    // 2. Inputs.
    let nav: Nav | null = null;
    if (ev.boot) nav = { route: parseUrl(url), history: "boot" };
    if (ev.popstate) nav = { route: parseUrl(url), history: "pop" };
    const shell = shellInput(st, ev);
    let pageNav: Nav | null = null;
    switch (st.route.type) {
      case "home":
        homeInput(homePageState(st.page), ev);
        break;
      case "competitions":
        pageNav = competitionsInput(st, competitionsPageState(st.page), st.route, ev);
        break;
      // ---- rw-pages ----
      case "newsIndex":
      case "newsPost":
        pageNav = newsInput(st, st.route, ev);
        break;
      case "lectures":
        lecturesInput(lecturesPageState(st.page), ev);
        break;
      case "live":
        pageNav = liveInput(st, livePageState(st.page), st.route, ev, wallNow);
        break;
      case "login":
        loginInput(loginPageState(st.page), ev, wallNow);
        break;
      // ---- end rw-pages ----
      case "leaderboard":
        pageNav = leaderboardInput(st, leaderboardPageState(st.page), st.route, ev, leaderboardReads);
        break;
      default:
        break;
    }
    if (pageNav !== null) nav = pageNav;
    for (const link of ev.links) nav = { route: parseUrl(link), history: "push" };

    // Shell state.
    const menuWasOpen = st.userMenuOpen;
    if (shell.toggleTheme) st.theme = nextThemeMode(st.theme);
    st.userMenuOpen = shell.menuOpen;
    if (shell.dismissNotice || (st.notice !== null && wallNow >= st.notice.until)) st.notice = null;
    const logoutSlot = st.data.logout;
    switch (logoutSlot.type) {
      case "loaded":
        st.notice = { severity: "success", title: "Success", message: "Successfully logged out", until: wallNow + NOTICE_MS };
        st.data.logout = { type: "idle" };
        st.data.me = { type: "idle" }; // refetch: the session is gone
        break;
      case "error":
        st.notice = { severity: "error", title: "Logout failed", message: logoutSlot.message, until: wallNow + NOTICE_MS };
        st.data.logout = { type: "idle" };
        break;
      case "idle":
        if (shell.logout) {
          st.data.logout = { type: "loading", key: "logout", since: wallNow };
          fx.run.push(() => {
            void settle(logout().then(() => null)).then((result) => {
              st.data.logout = settledRemote("logout", result);
              scheduleRender();
            });
          });
        }
        break;
      case "loading":
        break;
    }
    // Each /api/me request is its own key, so a reply from before a logout can't land after it.
    const meKey = `me ${wallNow}`;
    if (st.data.me.type === "idle") {
      st.data.me = { type: "loading", key: meKey, since: wallNow };
      fx.run.push(() => {
        void settle(getMe()).then((result) => {
          const slot = st.data.me;
          if (slot.type === "loading" && slot.key === meKey) st.data.me = settledRemote(meKey, result);
          scheduleRender();
        });
      });
    }
    if (st.notice !== null) fx.wakeAt = Math.min(fx.wakeAt, st.notice.until);

    // 3. Route. Redirects are synchronous: a signed-in visitor on /login goes to returnTo.
    let route = nav === null ? st.route : nav.route;
    const sane = sanitize(route, st.data.me);
    if (sane !== route) {
      route = sane;
      nav = { route, history: nav?.history === "push" ? "push" : "replace" };
    }

    // 4. Commit.
    const prevPage = st.page;
    st.route = route;
    st.page = pageStateFor(route, prevPage);
    const restore = st.scrollRestore;
    if (restore !== null && (ev.userScrolled || (restore.readBack !== null && !sameScroll(scrollY, restore.readBack)))) {
      st.scrollRestore = null; // the visitor (or the scrollbar) moved on
    }
    switch (nav?.history) {
      case "pop":
        // An entry without our state is a native #fragment navigation (in-page links stay the
        // browser's): it has already scrolled to the target, so there is nothing to restore.
        st.scrollRestore = entry === null ? null : { y: entry.scrollY, readBack: null };
        break;
      case "boot":
        // A reload keeps its entry's state; a fresh load has none.
        st.scrollRestore = entry === null ? null : { y: entry.scrollY, readBack: null };
        break;
      case "push":
        st.scrollRestore = null;
        break;
      case "replace":
      case undefined:
        break;
    }
    const dark = st.theme === "dark" || (st.theme === "system" && systemDark);
    const frame: Frame = { now, wallNow, url, scrollY, activeElement, dark, nav };

    // 5. DOM writes.
    document.documentElement.dataset["theme"] = dark ? "dark" : "light";
    const shellFocus: ShellFocus = shell.focusAvatar ? "avatar" : st.userMenuOpen && !menuWasOpen ? "menu" : null;
    const shellFocusNode = renderShell(st, dark, shellFocus);
    let pageRoot: HTMLElement;
    switch (route.type) {
      case "home":
        pageRoot = renderHome(st, homePageState(st.page), frame, fx);
        break;
      case "competitions":
        pageRoot = renderCompetitions(st, competitionsPageState(st.page), route, frame, fx);
        break;
      case "leaderboard":
        pageRoot = renderLeaderboard(st, leaderboardPageState(st.page), route, frame, fx, leaderboardReads);
        break;
      case "error":
        pageRoot = renderErrorPage(route.code);
        break;
      case "notFound":
        pageRoot = renderErrorPage(404);
        break;
      // ---- rw-pages ----
      case "newsIndex":
      case "newsPost":
        pageRoot = renderNews(st, newsPageState(st.page), route, frame, fx);
        break;
      case "workingGroups":
        pageRoot = renderWorkingGroups();
        break;
      case "lectures":
        pageRoot = renderLectures(st, lecturesPageState(st.page), frame, fx);
        break;
      case "live":
        pageRoot = renderLive(st, livePageState(st.page), route, frame, fx);
        break;
      case "login":
        pageRoot = renderLogin(loginPageState(st.page), route, frame, fx);
        break;
      case "privacy":
        pageRoot = renderPrivacy();
        break;
      // ---- end rw-pages ----
    }
    if (prevPage !== st.page) leavePage(prevPage);
    if (main.firstChild !== pageRoot) main.replaceChildren(pageRoot);

    // 6. Side effects, after every write.
    if (nav !== null) {
      const target = encode(route);
      const current = url.pathname + url.search + url.hash;
      if (nav.history === "push" && target !== current) {
        // Remember where we were on the entry we leave, for back.
        history.replaceState({ scrollY }, "");
        history.pushState({ scrollY: 0 }, "", target);
      } else if (target !== current) {
        history.replaceState({ scrollY: entry?.scrollY ?? scrollY }, "", target);
      }
      if (nav.history === "push") window.scrollTo(0, 0);
    }
    const scrollTarget = st.scrollRestore;
    if (scrollTarget !== null) {
      window.scrollTo(0, scrollTarget.y);
      // Read back what the browser did: it clamps to the page height, which can still grow
      // (data arriving), so keep trying on later frames until it lands.
      const readBack = window.scrollY;
      st.scrollRestore = sameScroll(readBack, scrollTarget.y) ? null : { y: scrollTarget.y, readBack };
    }
    const focus = shellFocusNode ?? fx.focus;
    if (focus !== null && focus !== activeElement) focus.focus();
    if (document.title !== fx.title) document.title = fx.title;
    if (shell.toggleTheme) saveThemeMode(st.theme);
    for (const effect of fx.run) effect();

    st.events = emptyEvents();
    return fx.wakeAt;
  }

  // Raw input only: store it, schedule a frame. render interprets everything.
  const ac = new AbortController();
  const opts = { signal: ac.signal };
  document.addEventListener(
    "click",
    (e) => {
      // Deciding whether to keep the browser's navigation has to happen now, in the event.
      const link = e.defaultPrevented ? null : appLinkUrl(e, new URL(location.href));
      if (link !== null) {
        e.preventDefault();
        st.events.links.push(link);
      }
      // ---- rw-pages ----
      // Exception to "events only store input", like pagehide: an in-page #link is the
      // browser's own navigation, which leaves this entry before any frame runs, so its scroll
      // position (for back) is written now.
      if (!e.defaultPrevented && e.target instanceof Element && e.target.closest("a")?.getAttribute("href")?.startsWith("#") === true) {
        history.replaceState({ scrollY: window.scrollY }, "");
      }
      // ---- end rw-pages ----
      st.events.clicks.push(e);
      scheduleRender();
    },
    opts,
  );
  document.addEventListener(
    "keydown",
    (e) => {
      st.events.keydowns.push(e);
      st.events.userScrolled = true;
      scheduleRender();
    },
    opts,
  );
  document.addEventListener(
    "input",
    (e) => {
      st.events.inputs.push(e);
      scheduleRender();
    },
    opts,
  );
  // A <dialog> closed itself (Escape is the browser's close request; Chrome won't let a page
  // veto it twice without a user gesture, so we follow it). 'close' doesn't bubble: capture.
  document.addEventListener(
    "close",
    (e) => {
      if (!(e.target instanceof HTMLDialogElement)) return;
      st.events.dialogCloses.push(e);
      scheduleRender();
    },
    { capture: true, signal: ac.signal },
  );
  window.addEventListener(
    "popstate",
    () => {
      st.events.popstate = true;
      scheduleRender();
    },
    opts,
  );
  const userScroll = () => {
    st.events.userScrolled = true;
  };
  window.addEventListener("wheel", userScroll, { passive: true, signal: ac.signal });
  window.addEventListener("touchmove", userScroll, { passive: true, signal: ac.signal });
  darkQuery.addEventListener("change", scheduleRender, opts);
  // Leaderboard: the code sidebar's resize handle, and inner scrollers (the virtualized code
  // viewer, the tab strip) whose scroll position decides what render shows. A move with no
  // button held can't drag anything, so it doesn't cost a frame.
  const pointer = (e: PointerEvent) => {
    if (e.type === "pointermove" && e.buttons === 0) return;
    st.events.pointers.push(e);
    scheduleRender();
  };
  for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"] as const) document.addEventListener(type, pointer, opts);
  document.addEventListener(
    "scroll",
    (e) => {
      if (e.target instanceof Element) scheduleRender();
    },
    { capture: true, passive: true, signal: ac.signal },
  );
  window.addEventListener("resize", scheduleRender, opts);
  // Exception to "events only store input": no frame runs after pagehide, so a reload's
  // scroll position must be written to the current history entry right here.
  window.addEventListener("pagehide", () => history.replaceState({ scrollY: window.scrollY }, ""), opts);

  setRender(render);
  scheduleRender();
  return () => {
    ac.abort();
    setRender(null);
  };
}

