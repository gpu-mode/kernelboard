# Frontend architecture

Plain strict TypeScript, no framework. One state object `st`, one `render(now)` per frame,
event delegation on `document`, a hand-rolled router. The rules come from Cheng Lou's
Chenguini docs (`ui.md`, `router.md`, `engineering.md`); this file is the contract for porting
the remaining pages (Leaderboard, News, Lectures, Live, Login, Working Groups, Privacy). The
React version lives on `origin/chenguini-frontend-pass` (PR #275): port behavior and look from
there, not its structure.

## Files

| File | Owns |
| --- | --- |
| `src/main.ts` | Entry: imports `styles.css`, calls `start()`. |
| `src/app.ts` | `st`, listeners, `render(now)`, page dispatch, history/scroll/focus side effects. |
| `src/loop.ts` | `scheduleRender()` (rAF), wake timers, `flushRender()` for tests. |
| `src/state.ts` | `State`, `PageState`, `DataState`, `Remote<T>`, `Frame`, `Effects`, `FrameEvents`. |
| `src/route.ts` | `Route` union, `parseUrl`, `encode`, `sanitize`, `appLinkUrl`, history entry. |
| `src/remote.ts` | `settle` (promise -> data, never rejects), `settledRemote`, `needsLoad`. |
| `src/shell.ts` | Nav, account menu, footer, notice. |
| `src/dom.ts` | `h()`, `icon()`, `TextSlot`/`writeText`. |
| `src/ui.ts` | Shared chunks: `loadingNode(seed)`, `errorAlertNode(status, message)`. |
| `src/markdown/` | Lazy markdown (`marked` + Prism, heading ids, footnotes): `loadMarkdown()`, `markdownModule()`; with KaTeX (`math.ts`) for sources with math: `loadMarkdownFor(src)`, `markdownFor(src)`. |
| `src/pages/competitions/` | The competitions grid (`/competitions`; `/home` redirects here), its grouping (`groups.ts`) and the CLI guide dialog. The reference page. Copy its shape. |
| `src/pages/home/` | The home index at `/`: Learn, Compete, Build, Recently (`recently.ts`), "Now running" and "Your boards". |
| `src/pages/news/`, `lectures/`, `live/`, `login/`, `workingGroups/`, `privacy/` | The other ported pages; `lectures/hackathons.ts` is the hand-edited events list. |
| `src/pages/static.ts` | Error pages and the "not ported yet" placeholder (Leaderboard). |
| `src/styles.css` | The one stylesheet: theme tokens on `html[data-theme]`, all classes. |
| `src/api/api.ts` | Typed network boundary (unchanged from the React branch). |

Pure logic that already exists is kept with its tests: `pages/leaderboard/trendSeries*.ts`,
`formatTrendTooltip.ts`, `submissionTypes.ts`, `lib/` (dates, medals, colors, ranking, GPU
order). Deleted React-only helpers you may want back (`exit_code.ts`, `utils/date.ts`) are on
`origin/chenguini-frontend-pass`.

## The frame

`render(now)` in `app.ts` runs these phases in order. Nothing outside it writes the DOM.

1. **DOM reads**: location, `scrollY`, `activeElement`, `prefers-color-scheme`,
   `history.state`, `Date.now()` (as `frame.wallNow`). Read browser state here, once.
2. **Inputs**: `boot`/`popstate` -> nav; `shellInput()`; the current page's `xInput()`;
   app-link clicks -> push nav (a link wins over a page's replace). Then shell state and
   app-wide data (`/api/me`, logout).
3. **Route**: `sanitize(route, st.data.me)` (sync redirects, e.g. signed-in `/login`).
4. **Commit**: `st.route`, `st.page = pageStateFor(route, prev)`, scroll-restore bookkeeping.
5. **DOM writes**: `html[data-theme]`, `renderShell()`, the page's `renderX()`, mount the
   page root into `<main>` (calling the old page's `leaveX()` first).
6. **Side effects**: `pushState`/`replaceState`, `scrollTo`, `focus()`, `document.title`,
   `localStorage`, then `fx.run` (fetch starts, `showModal`).

It returns `fx.wakeAt` (wall clock): `loop.ts` sets a timer for the next frame a page needs
(countdowns, loading grace periods). Otherwise frames come only from events and settled
fetches. Events are reset at the end of every frame.

Event listeners (`app.ts`) only store raw input in `st.events` and call `scheduleRender()`.
Two decisions must be made inside the event and are: preventing the default navigation of
an app link (`appLinkUrl`, the same function render uses), and a `<dialog>`'s `cancel`.
`pagehide` writes the scroll position into the history entry (no frame runs after it).

## State

```ts
st.route  // Route: the URL, parsed. Single source of truth for anything in the URL.
st.page   // PageState: the on-screen page's view state. Lifetime: while on that page.
st.data   // DataState: Remote<T> slots. Lifetime: the app.
st.events // raw input since the last frame
```

- **URL state goes in the Route** (tabs, filters, search, selected ids, anchors). Typing
  that changes it returns `{ route, history: "replace" }`; clicks on links push.
- **View state goes in `st.page`** (a dialog's open flag, a pending focus). It is created by
  `pageStateFor` when you enter the page and dropped when you leave, like a remount.
- **Remote data goes in `st.data`** as `Remote<T>`: `idle | loading{key,since} |
  loaded{key,data} | error{key,status,message}`. `key` is the request's identity (an id, the
  query flags). Data stays when you leave a page, so back/forward shows it at once.
- Never store DOM nodes, derived values, or a copy of browser state (focus, scroll) in `st`.

## Router

`parseUrl(URL): Route` is the only URL parser; `encode(Route): string` the only URL builder
(`href`s too: `a.href = encode(route)`). Every route is fully encoded in its URL, so
`history.state` only holds `{ scrollY }` (validated by `parseHistoryState`, since it can come
from an older build). The first frame canonicalizes the URL (the old grid URL `/home` -> `/competitions`, query and
hash kept; the old
`/leaderboard/:id/editor` -> `?tab=reference`) with `replaceState`.

Same-origin `<a href>` clicks route in-app unless modified (meta/ctrl/shift/alt, non-left
button), `target` is set, `download` is set, `rel="external"`, the path is `/api/` or
`/static/`, or only the hash changes. Back/forward re-parse the URL and restore the entry's
scroll, retrying on later frames until the page is tall enough (cancelled by any wheel,
touch, key or scrollbar move). A push scrolls to the top; a page may instead set `fx.focus`.

## Adding a page

Every route already parses (`route.ts`) and shows a placeholder (`renderPlaceholder` in
`app.ts`). To port one, e.g. News:

1. **State.** If the page has view state, add a variant to `PageState` in `state.ts` and a
   case to `pageStateFor` (and `leavePage` if it owns browser state, like an open dialog).
   Add its remote slots to `DataState` (and their `{ type: "idle" }` in `start()`).
2. **Module** `src/pages/news/news.ts` exporting:
   - `newsInput(st, page, route, ev): Nav | null` (optional): interpret `ev.clicks`,
     `ev.inputs`, `ev.keydowns` by comparing targets to your own cached nodes
     (`node.contains(target)`), update `page`, return a nav for URL changes.
   - `renderNews(st, page, route, frame, fx): HTMLElement`: commit data needs (start loads),
     then write the DOM, and return the page root. No DOM reads, no history, no focus: ask
     through `fx` (`fx.focus`, `fx.title`, `fx.wakeAt`, `fx.run`).
   - `leaveNews()` (optional): tear down browser state before the root is detached.
3. **Wire** the cases into the two `switch (route.type)` in `app.ts` (input and render).
4. **Styles** go in `styles.css` under a section comment. Use the tokens (`--text`,
   `--text-2`, `--paper`, `--divider`, `--primary`, ...) and existing classes (`.button*`,
   `.alert`, `.markdown`, `.code-block`). Pages share one structure (styles.css "Page
   structure"): `.container` > `.page-header` (`.page-title` + `.page-lede`), then
   `.page-section`s, each a `sectionHeader()` (`ui.ts`) over one `.list` of `.list-item` rows
   (`.list-row`, `.list-row-title`, `.list-empty` for the one quiet "nothing here" line) or a
   `.tile-grid` of `.tile`s. Dates go through `lib/date/format.ts` ("Aug 17, 2026").
5. **Tests** next to the module (below).

```ts
// src/pages/news/news.ts (sketch)
type NewsDom = { root: HTMLDivElement; status: HTMLDivElement; list: HTMLUListElement; rows: Map<string, HTMLLIElement> };
let domCache: NewsDom | null = null; // cache lifetime: app (built on first visit)

export function renderNews(st: State, route: NewsIndexRoute, frame: Frame, fx: Effects): HTMLElement {
  // Commit: start the load if the slot doesn't hold this request yet.
  if (needsLoad(st.data.news, "all")) {
    st.data.news = { type: "loading", key: "all", since: frame.wallNow };
    fx.run.push(() => {
      void settle(fetchAllNews()).then((result) => {
        const slot = st.data.news;
        if (slot.type === "loading" && slot.key === "all") st.data.news = settledRemote("all", result);
        scheduleRender();
      });
    });
  }
  const dom = (domCache ??= buildNewsDom());
  const slot = st.data.news;
  dom.status.style.display = slot.type === "error" ? "block" : "none"; // every branch sets it
  // ... JIT rows keyed by post id (see placeRows in competitions.ts) ...
  fx.title = "News | GPU MODE";
  return dom.root;
}
```

### Per-page notes

- **Home** (`/`): a typographic index that never fails as a whole. Its slots are the shared
  `summaries` (the plain request, so it adopts the boot prefetch and the grid's data),
  `community` (`/api/community`: Discord member count, YouTube lectures and subscriber count,
  Discord scheduled events with their YouTube watch links, live highlights; the lectures page
  reads the same slot) and, signed in, `myBoards` (`/api/me/boards`, keyed by the user id). Each section
  reads its source as pending/error/loaded and leaves its lines out or says so in one quiet
  line. Recently is a pure merge (`recently.ts`) on the frame's wall clock; render wakes once a
  minute so the "N days ago" labels follow. "How to submit" opens the grid's CLI dialog.
  Highlights (server-scheduled announcements, see `.llms/skills/homepage-highlights.md`) and
  "Now running" share the one bordered block on top; it's hidden when both are empty.

- **Leaderboard**: `route.tab` is the tab (a tab click returns a replace nav, as the React
  page synced `?tab=`). The code sidebar and selected submission are `st.page` state; runs
  and rankings are JIT rows keyed by id; the trend chart reuses `trendSeries*.ts`. "Log in to
  view" links to `encode({ type: "login", returnTo: route, error: null })`.
  The Performance Trend chart is `pages/leaderboard/trendChart.ts`: keep its `TrendState`
  in the page state (fresh per leaderboard), call `trendInput` every frame before any DOM
  write (it reads the chart's width there) and `renderTrendChart` to place its root;
  `leaveTrendChart()` on leave disposes the ECharts instance. Its remote slots are
  `st.data.trend*`; ECharts events arrive raw in `ev.trendChart`.
- **News** (ported): after a push or boot whose post is rendered, one `scrollIntoView` effect
  to `anchor` (a pending reload restore wins); a heading click is a replace nav with the new
  anchor. In-page `#links` (footnotes, "skip ahead") stay the browser's: the click listener
  writes the entry's scroll first (like `pagehide`), and a pop to an entry without our state
  doesn't restore scroll (the browser already scrolled to the fragment).
- **Lectures** (ported): the hackathons live in `lectures/hackathons.ts` (see `../CLAUDE.md`);
  render wakes at the next day boundary so chips follow the clock.
- **Live** (ported): `route.ids`; `st.data.live` keeps the boards on screen while a refresh
  runs; render starts the next poll once `request.since + 30 s` passes (`fx.wakeAt`).
- **Login** (ported): provider links point at `/api/auth/...` (never routed in-app);
  `route.error` comes from the OAuth callback; which error was raised/dismissed is `st.page`
  state. A signed-in visitor is already redirected by `sanitize`.

## DOM rules

- **domCache lives in the page module**, outside `st`, one per module, and every field has a
  `// cache lifetime:` comment. A node has one owner; never `querySelector` for your own nodes.
- **Static props at creation, dynamic props every frame**, never both. Every branch writes the
  full set of a node's dynamic props (`style.display = cond ? "block" : "none"`). JS fully owns
  any property it touches; CSS never sets a default that JS overrides. Swap classes only
  between classes that set the same properties (`.rank-gold` / `.rank-plain`).
- **Pick a strategy per chunk** (competitions.ts has all three):
  - permanent nodes projected every frame (sections, headers, the search field);
  - wipe + rebuild for tiny stateless chunks, keyed by what they show (`StatusDom`);
  - JIT create + evict for lists, keyed by id, moved only when out of place (re-appending a
    focused node drops focus), evicted when not placed this frame (`placeCards`).
  A node that can hold focus keeps its element across data changes; rebuild its children.
- **Guard stateful setters**: per-frame text on selectable nodes goes through `writeText`
  (same-value `textContent` still collapses a selection); `img.src` and `dialog.showModal()`
  are written only when the last written value (kept in domCache) differs. `input.value`,
  `className` and `style.*` are harmless to rewrite.
- **Layout**: CSS does layout. Don't measure your own nodes (`getBoundingClientRect`,
  `ResizeObserver`). The trend chart is the one sanctioned exception: echarts owns its canvas;
  keep its instance in domCache and feed it options computed from `st`.
- Trusted HTML only through `innerHTML` (our markdown). Everything else is `textContent`.

## Data

`api.ts` is the boundary: typed payloads, `APIError(status)`, and adoption of the boot
prefetch (`window.__kbPrefetch`, started by index.html's boot script for `/api/me`,
summaries, `/api/leaderboard/:id`, `/api/news`). Wrap every call in `settle()` so a failure is
data, store it with the key check above, and call `scheduleRender()`. No promise chains
across modules. A `loading` slot's `since` drives grace periods: the grid shows the spinner
only after 200 ms (`fx.wakeAt = since + 200`). The grid sends 401/404/500/network failures to the error
pages (as `useApi` did); keep that per page, deliberately.

Heavy code loads lazily, like `markdown/lazyMarkdown.ts`: module-level `idle | loading |
loaded | error`, started from `fx.run`, `scheduleRender()` when it settles. Markdown that may
hold math (news, leaderboard descriptions) goes through `fx.run.push(() => loadMarkdownFor(src))`
and `markdownFor(src)`: KaTeX loads only when the source has `$` or a math fence, and
`renderMarkdown(src, tex)` gets it as a parameter (headings get rehype-slug ids either way).
For the Leaderboard chart: `import("echarts/core")` the same way.

If a page becomes its own lazy chunk (`import()` from `app.ts`), consider listing it in
`LANDING_PAGES` in `vite.config.ts` so the boot script modulepreloads it; measure first.

## Theme

`st.theme` is `system | light | dark` (persisted as `localStorage["theme-mode"]`); render
resolves it against `prefers-color-scheme` and writes `html[data-theme="light"|"dark"]`.
All mode-dependent colors are custom properties in `styles.css`; add new ones to both blocks.
Contrast: text >= 7:1, secondary text >= 4.5:1 on `--bg` and `--paper`.

## Tests

`vitest` + jsdom. Pure logic: plain unit tests. Pages: boot the real app with
`bootApp(url, replies)` from `src/tests/harness.ts` (fresh modules, stubbed fetch), drive it
with `click()`, `type()`, `history.back()`, then `await app.settle()` and assert on the DOM
(`link()`, `heading()`, `visible()`). See `pages/competitions/competitions.test.ts`, `pages/home/home.test.ts` and `shell.test.ts`.
Stop the app in `afterEach`. Fake only `Date` (`vi.useFakeTimers({ toFake: ["Date"] })`).

`npm run check` (strict tsc for app and config, type-aware oxlint, knip) must stay at 0
findings; `npm run lint` is the oxlint part; `npm run build` writes `../kernelboard/static/app`.
When you add the last caller of an `api.ts` endpoint, the knip exception for it can go.
