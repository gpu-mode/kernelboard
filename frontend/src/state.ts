// The one state object `st` and the per-frame records render passes to pages.
// `st` holds only data (serializable apart from the raw events, which live one frame).
// DOM nodes live in each module's `domCache`, never here.
import type {
  Community,
  LeaderboardDetail,
  Lecture,
  MyBoard,
  LeaderboardSummariesResponse,
  NewsPost,
  SearchUsersResponse,
  UserSubmissionsResponse,
} from "./api/api";
import type { User } from "./lib/types/user";
import type { NavigationItem, SelectedSubmission } from "./pages/leaderboard/submissionTypes";
import type { TrendState } from "./pages/leaderboard/trendChart";
import type { GpuTrends } from "./pages/leaderboard/trendSeries";
import type { LoginError, Route } from "./route";

/**
 * A remote resource slot. `key` is the request's identity (whatever distinguishes two requests
 * to this endpoint: an id, the query flags). A response is stored only if the slot is still
 * loading that key, so a stale response can never overwrite a newer request. `since` is the
 * wall-clock start, for loading grace periods.
 */
export type Remote<T> =
  | { type: "idle" }
  | { type: "loading"; key: string; since: number }
  | { type: "loaded"; key: string; data: T }
  // status 0: no HTTP status (network failure, bad JSON).
  | { type: "error"; key: string; status: number; message: string };

export type ThemeMode = "system" | "light" | "dark";

export type Notice = {
  severity: "success" | "error";
  title: string;
  message: string;
  until: number; // wall clock; the notice hides itself then
};

/**
 * View state of the page on screen. Lifetime: while the route stays on the same page
 * (pageStateFor in app.ts); entering a page starts it fresh, like a remount.
 */
export type PageState =
  // The index at /. firstSubmissionOpen: the "How to submit" guide (the grid's dialog).
  | { type: "home"; firstSubmissionOpen: boolean }
  // The competitions grid. focusPending: a navigation here moves focus once the content is in.
  | { type: "competitions"; firstSubmissionOpen: boolean; focusPending: boolean }
  // ---- News, Lectures, Live, Login (rw-pages) ----
  // scrollPending: a push/boot to a post's #anchor scrolls there once the markdown is in.
  | { type: "news"; scrollPending: boolean }
  // calendarCopy: requested by a click, started by render (copying), then its result.
  | { type: "lectures"; calendarCopy: "idle" | "requested" | "copying" | "copied" | "error" }
  // The problem picker: typed filter, popup open, highlighted option (index into the
  // filtered options; -1 none). refreshRequested/focusPending: set by input, consumed by render.
  | { type: "live"; query: string; open: boolean; active: number; refreshRequested: boolean; focusPending: boolean }
  // The OAuth error whose alert was raised, and when it hides (dismissing sets until to now).
  | { type: "login"; notice: { error: LoginError; until: number } | null }
  // ---- end rw-pages ----
  // ---- Leaderboard (pages/leaderboard/leaderboard.ts) ----
  | {
      type: "leaderboard";
      id: string; // the board this view state belongs to: another id starts fresh
      firstSubmissionOpen: boolean;
      collapsedGpus: string[]; // GPU tables the visitor cut back to the top three
      sidebar: CodeSidebar | null; // the submission open in the code sidebar
      sidebarWidth: number; // px (desktop); the visitor drags its edge
      resizing: number | null; // pointerId dragging the sidebar edge
      // The history request on screen. Paging and refreshing bump seq (the request's identity):
      // exactly one fetch each. requestedAt (for "Last refreshed"): null until it's made.
      history: { page: number; seq: number; requestedAt: number | null };
      openRuns: number[]; // submission ids whose runs table is expanded
      report: string | null; // the run report shown in the report dialog
      // Clicks whose effect needs the side-effects phase; render consumes them.
      copyRequest: "starter" | "sidebar" | null;
      tabScroll: -1 | 0 | 1; // a tab-strip scroll button was pressed
      copiedUntil: { starter: number; sidebar: number }; // wall clock: shows "Copied" until
      trend: TrendState | null; // the Performance Trend chart's state; null until the board loads
    }
  // Pages with no view state of their own (error pages).
  | { type: "static" };

// ---- Live (rw-pages) ----
export type LiveBoards = { key: string; boards: { id: number; detail: LeaderboardDetail }[]; fetchedAt: number };

/**
 * The live boards on screen stay while a refresh is in flight, so this isn't a Remote:
 * `boards` is the last successful load (for any selection), `request` the latest attempt.
 */
export type LiveData = {
  boards: LiveBoards | null;
  request: { key: string; since: number; settled: boolean } | null;
};
// ---- end rw-pages ----

// ---- Leaderboard ----
/** The submission open in the code sidebar, and the list prev/next steps through. */
export type CodeSidebar = { submission: SelectedSubmission; list: NavigationItem[]; index: number };

/** Remote data. Lifetime: the app; each slot keeps the latest response for its key. */
export type DataState = {
  me: Remote<User>;
  logout: Remote<null>;
  summaries: Remote<LeaderboardSummariesResponse>; // key: the request's flags (home: none)
  community: Remote<Community>; // key: "community"
  myBoards: Remote<MyBoard[]>; // key: the signed-in user's id
  // ---- rw-pages ----
  news: Remote<NewsPost[]>;
  events: Remote<Lecture[]>;
  live: LiveData;
  // ---- end rw-pages ----
  // ---- Leaderboard trend chart (pages/leaderboard/trendChart.ts) ----
  trendUser: Remote<GpuTrends>; // key: leaderboard id + the selected user ids, in order
  trendCustom: Remote<GpuTrends>; // key: leaderboard id
  trendFastest: Remote<GpuTrends>; // key: leaderboard id
  trendSearch: Remote<SearchUsersResponse>; // key: leaderboard id + the query
  // ---- Leaderboard (pages/leaderboard/) ----
  leaderboard: Remote<LeaderboardDetail>; // key: the leaderboard id
  submissions: Remote<UserSubmissionsResponse>; // key: board, viewer, page and refresh time
  // Submission code by submission id. key: the viewer it was fetched for (the server only
  // returns code to a logged-in viewer); loaded null: the server sent no code for that viewer.
  codes: Map<number, Remote<string | null>>;
};

// ---- Leaderboard trend chart (pages/leaderboard/trendChart.ts) ----
// A raw ECharts event: its handlers only store the payload; the next frame parses it.
export type TrendChartEvent =
  | { type: "datazoom"; payload: unknown }
  | { type: "legendselectchanged"; payload: unknown }
  | { type: "click"; payload: unknown }
  | { type: "restore" };

// Raw input since the last frame. Arrays where every occurrence counts. Reset by render.
export type FrameEvents = {
  boot: boolean; // the first frame
  clicks: MouseEvent[];
  links: URL[]; // app links whose default navigation the click listener prevented
  keydowns: KeyboardEvent[];
  inputs: Event[];
  dialogCloses: Event[]; // a <dialog> closed (Escape, or our own close())
  // Leaderboard: pointer down/up/cancel, and moves while a button is held (sidebar resize).
  pointers: PointerEvent[];
  popstate: boolean; // back/forward: re-read location
  userScrolled: boolean; // wheel, touch or a key: cancels a pending scroll restore
  trendChart: TrendChartEvent[]; // ---- Leaderboard trend chart: its ECharts events
};

export type State = {
  route: Route;
  page: PageState;
  data: DataState;
  theme: ThemeMode;
  userMenuOpen: boolean;
  notice: Notice | null;
  // Back/forward (or reload) target scrollY, retried until the page is tall enough to reach
  // it. readBack: the scrollY the browser gave us last time, to notice the visitor moving.
  scrollRestore: { y: number; readBack: number | null } | null;
  events: FrameEvents;
};

// push: a link; replace: a same-page refinement (search typing, a redirect);
// pop: back/forward; boot: the first frame (canonicalize the URL, restore a reload's scroll).
export type HistoryMode = "push" | "replace" | "pop" | "boot";

export type Nav = { route: Route; history: HistoryMode };

/** Read once at the top of render, before any DOM write. */
export type Frame = {
  now: number; // rAF timestamp: the animation clock
  wallNow: number; // Date.now(): deadlines, countdowns, grace periods
  url: URL; // location at frame start
  scrollY: number;
  activeElement: Element | null;
  dark: boolean; // resolved theme
  nav: Nav | null; // this frame's navigation, if any
};

/**
 * What a page asks of the side-effects phase. Pages never touch history, scroll, focus or
 * timers themselves; render runs these after all DOM writes.
 */
export type Effects = {
  focus: HTMLElement | null;
  title: string; // document.title
  wakeAt: number; // wall clock of the next frame this page needs; Infinity: none
  run: (() => void)[]; // e.g. starting a fetch whose loading state was committed this frame
};
