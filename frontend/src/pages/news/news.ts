// News: the index (/news, a row per post) and a post (/news/:slug, its markdown), both from
// /api/news. Post headings are deep-linkable: clicking one puts its #anchor in the URL, and
// arriving at a post with an anchor scrolls there once the markdown is in.
import { fetchAllNews, type NewsPost } from "../../api/api";
import { h, icon, textSlot, writeText, type TextSlot } from "../../dom";
import { formatDate, parseDay } from "../../lib/date/format";
import { scheduleRender } from "../../loop";
import { loadMarkdownFor, markdownFor, type MarkdownFor } from "../../markdown/lazyMarkdown";
import { needsLoad, settle, settledRemote } from "../../remote";
import type { Route } from "../../route";
import type { Effects, Frame, FrameEvents, Nav, PageState, State } from "../../state";
import { errorAlertNode, loadingNode } from "../../ui";
import { newsExcerpt } from "./excerpt";

export type NewsRoute = Extract<Route, { type: "newsIndex" | "newsPost" }>;
type NewsPage = Extract<PageState, { type: "news" }>;

/** Invariant: on a news route, st.page is the news page's state (pageStateFor in app.ts). */
export function newsPageState(page: PageState): NewsPage {
  if (page.type !== "news") throw new Error(`news: page state is ${page.type}`);
  return page;
}

export function initialNewsPage(): NewsPage {
  return { type: "news", scrollPending: false };
}

// As on home: the spinner only shows if the posts take longer than this.
const LOADING_GRACE_MS = 200;
const NEWS_KEY = "all";

/** A post's day as people read it; the raw text if the server sent something else. */
function postDate(post: NewsPost): string {
  const day = parseDay(post.date);
  return day === null ? post.date : formatDate(day);
}

/** "General" is every post's default category: only a real one is worth a label. */
function postCategory(post: NewsPost): string | null {
  return post.category === "" || post.category === "General" ? null : post.category;
}

// ---------------------------------------------------------------------------------------------
// What the page shows, derived each frame from the news slot, the route and the clock.
// ---------------------------------------------------------------------------------------------

type Status =
  | { type: "blank" } // not requested yet, or still inside the grace period
  | { type: "loading"; seed: number }
  | { type: "error"; status: number; message: string }
  | { type: "loaded"; posts: NewsPost[] };

function newsStatus(st: State, wallNow: number): Status {
  const slot = st.data.news;
  switch (slot.type) {
    case "idle":
      return { type: "blank" };
    case "loading":
      return wallNow - slot.since < LOADING_GRACE_MS ? { type: "blank" } : { type: "loading", seed: slot.since };
    case "error":
      return { type: "error", status: slot.status, message: slot.message };
    case "loaded":
      return { type: "loaded", posts: slot.data };
  }
}

// The page body: one of these replaces the whole content area.
type View =
  | { type: "status"; status: Status } // loading or a failed load
  | { type: "index"; posts: NewsPost[] }
  | { type: "post"; post: NewsPost }
  | { type: "notFound" };

function viewFor(status: Status, route: NewsRoute): View {
  if (status.type !== "loaded") return { type: "status", status };
  switch (route.type) {
    case "newsIndex":
      return { type: "index", posts: status.posts };
    case "newsPost": {
      const post = status.posts.find((p) => p.id === route.slug);
      return post === undefined ? { type: "notFound" } : { type: "post", post };
    }
  }
}

// ---------------------------------------------------------------------------------------------
// domCache
// ---------------------------------------------------------------------------------------------

// An index row. The <a> survives refreshes (it can hold focus); its contents are rebuilt when
// the post changes.
type RowDom = { li: HTMLLIElement; a: HTMLAnchorElement; post: NewsPost; stamp: number };

// The markdown body: rebuilt when the post or the renderer's readiness changes.
type BodyShown = { post: NewsPost; content: MarkdownFor["type"] } | null;

type NewsDom = {
  root: HTMLDivElement; // cache lifetime: app (built on the first news frame)
  status: HTMLDivElement;
  statusShown: Chunk; // what `status` holds
  index: HTMLDivElement;
  list: HTMLUListElement;
  rows: Map<string, RowDom>; // cache lifetime: while listed on the index each frame
  stamp: number;
  post: HTMLElement;
  title: TextSlot;
  date: HTMLTimeElement;
  dateText: TextSlot;
  category: HTMLSpanElement;
  categoryText: TextSlot;
  body: HTMLDivElement;
  bodyShown: BodyShown;
};

let domCache: NewsDom | null = null;

function buildNewsDom(): NewsDom {
  const root = h("div", "container");
  const status = h("div");

  const index = h("div");
  const header = h("div", "page-header");
  header.append(h("h1", "page-title", "News"), h("p", "page-lede", "Announcements, competition results and write-ups from the GPU MODE community."));
  // The page title already says what this is; the list sits right under it.
  const list = h("ul", "list");
  const section = h("section", "page-section");
  section.append(list);
  index.append(header, section);

  // The post: a reading column, its title on the page title's scale.
  const post = h("article", "post");
  const back = h("a", "back-link");
  back.href = "/news";
  back.append(icon("arrowBack", "icon-16"), "All news");
  const postHeader = h("header", "post-header");
  const title = h("h1", "page-title post-title");
  const meta = h("p", "post-meta");
  const date = h("time");
  const category = h("span");
  meta.append(date, category);
  postHeader.append(title, meta);
  const body = h("div", "markdown news-body");
  post.append(back, postHeader, body);

  root.append(status, index, post);
  return {
    root,
    status,
    statusShown: { type: "none" },
    index,
    list,
    rows: new Map(),
    stamp: 0,
    post,
    title: textSlot(title),
    date,
    dateText: textSlot(date),
    category,
    categoryText: textSlot(category),
    body,
    bodyShown: null,
  };
}

function newsDom(): NewsDom {
  domCache ??= buildNewsDom();
  return domCache;
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------

// A failed load with one of these statuses shows the matching error page, as the React page
// did (useApi's redirect map). Other statuses stay here and show the alert.
function errorPageFor(status: number): Route | null {
  switch (status) {
    case 401:
      return { type: "error", code: 401 };
    case 404:
      return { type: "notFound", path: "/404" };
    case 0:
    case 500:
      return { type: "error", code: 500 };
    default:
      return null;
  }
}

const HEADINGS = "h1, h2, h3, h4, h5, h6";

/** A heading click puts its anchor in the URL; a failed load goes to its error page. */
export function newsInput(st: State, route: NewsRoute, ev: FrameEvents): Nav | null {
  const dom = newsDom();
  let nav: Nav | null = null;
  if (route.type === "newsPost") {
    for (const click of ev.clicks) {
      if (!(click.target instanceof Element) || !dom.body.contains(click.target)) continue;
      // The markdown's nodes come from innerHTML: the click target is the only way in.
      const heading = click.target.closest(HEADINGS);
      if (heading === null || heading.id === "" || !dom.body.contains(heading)) continue;
      nav = { route: { ...route, anchor: heading.id }, history: "replace" };
    }
  }
  const slot = st.data.news;
  const errorPage = slot.type === "error" ? errorPageFor(slot.status) : null;
  if (errorPage !== null) {
    // Coming back should try again rather than bounce to the error page.
    st.data.news = { type: "idle" };
    nav = { route: errorPage, history: "push" };
  }
  return nav;
}

// ---------------------------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------------------------

function loadNews(st: State, frame: Frame, fx: Effects): void {
  if (!needsLoad(st.data.news, NEWS_KEY)) return;
  st.data.news = { type: "loading", key: NEWS_KEY, since: frame.wallNow };
  fx.run.push(() => {
    void settle(fetchAllNews()).then((result) => {
      const slot = st.data.news;
      if (slot.type === "loading" && slot.key === NEWS_KEY) st.data.news = settledRemote(NEWS_KEY, result);
      scheduleRender();
    });
  });
}

// The loading/error chunk above the content: tiny, rebuilt whenever what it shows changes.
type Chunk = { type: "none" } | { type: "loading"; seed: number } | { type: "error"; status: number; message: string };

function chunkFor(view: View): Chunk {
  switch (view.type) {
    case "index":
    case "post":
      return { type: "none" };
    case "notFound":
      return { type: "error", status: 404, message: "Post not found" };
    case "status": {
      const status = view.status;
      switch (status.type) {
        case "blank":
        case "loaded":
          return { type: "none" };
        case "loading":
          return { type: "loading", seed: status.seed };
        case "error":
          return { type: "error", status: status.status, message: status.message };
      }
    }
  }
}

function sameChunk(a: Chunk, b: Chunk): boolean {
  switch (b.type) {
    case "none":
      return a.type === "none";
    case "loading":
      return a.type === "loading" && a.seed === b.seed;
    case "error":
      return a.type === "error" && a.status === b.status && a.message === b.message;
  }
}

function writeStatus(dom: NewsDom, chunk: Chunk): void {
  if (!sameChunk(dom.statusShown, chunk)) {
    dom.status.textContent = "";
    switch (chunk.type) {
      case "none":
        break;
      case "loading":
        dom.status.append(loadingNode(chunk.seed));
        break;
      case "error":
        dom.status.append(errorAlertNode(chunk.status, chunk.message));
        break;
    }
    dom.statusShown = chunk;
  }
  dom.status.style.display = chunk.type === "none" ? "none" : "block";
}

function buildRowContents(row: RowDom): void {
  const { a, post } = row;
  a.textContent = "";
  const date = h("time", "news-row-date", postDate(post));
  date.dateTime = post.date;
  const main = h("div", "news-row-main");
  const line = h("div", "news-row-line");
  line.append(h("h3", "list-row-title", post.title));
  const category = postCategory(post);
  if (category !== null) line.append(h("span", "tag", category));
  main.append(line);
  const excerpt = newsExcerpt(post.markdown);
  if (excerpt !== "") main.append(h("p", "news-row-excerpt", excerpt));
  a.append(date, main, icon("chevronRight", "icon-20 list-row-arrow"));
}

function placeRows(dom: NewsDom, posts: NewsPost[]): void {
  dom.stamp++;
  const list = dom.list;
  for (let i = 0; i < posts.length; i++) {
    const post = posts[i]!;
    let row = dom.rows.get(post.id);
    if (row === undefined) {
      const li = h("li", "list-item");
      const a = h("a", "list-row news-row");
      a.href = `/news/${encodeURIComponent(post.id)}`;
      li.append(a);
      row = { li, a, post, stamp: 0 };
      buildRowContents(row);
      dom.rows.set(post.id, row);
    } else if (row.post !== post) {
      row.post = post;
      buildRowContents(row);
    }
    row.stamp = dom.stamp;
    // Re-appending a focused node drops focus, so only move what is out of place.
    if (list.children[i] !== row.li) list.insertBefore(row.li, list.children[i] ?? null);
  }
  for (const [id, row] of dom.rows) {
    if (row.stamp === dom.stamp) continue;
    row.li.remove();
    dom.rows.delete(id);
  }
}

function writeBody(dom: NewsDom, post: NewsPost, markdown: MarkdownFor): void {
  const shown = dom.bodyShown;
  if (shown !== null && shown.post === post && shown.content === markdown.type) return;
  const body = dom.body;
  body.textContent = "";
  switch (markdown.type) {
    case "loading":
      // The React page's Suspense fallback.
      body.append(h("p", "text-secondary", "Loading…"));
      break;
    case "error":
      body.append(errorAlertNode(0, markdown.message));
      break;
    case "ready":
      body.innerHTML = markdown.render();
      break;
  }
  dom.bodyShown = { post, content: markdown.type };
}

/** Commits page data needs and projects the page. Returns the page root to mount in <main>. */
export function renderNews(st: State, page: NewsPage, route: NewsRoute, frame: Frame, fx: Effects): HTMLElement {
  loadNews(st, frame, fx);
  // A link or a fresh load to a post's anchor scrolls there once; back/forward restores the
  // entry's scroll instead, and a heading click (replace) is already where it points.
  const history = frame.nav?.history ?? null;
  if (history === "push" || history === "boot") page.scrollPending = route.type === "newsPost" && route.anchor !== null;

  const dom = newsDom();
  const status = newsStatus(st, frame.wallNow);
  const slot = st.data.news;
  if (slot.type === "loading") fx.wakeAt = Math.min(fx.wakeAt, slot.since + LOADING_GRACE_MS);
  const view = viewFor(status, route);

  writeStatus(dom, chunkFor(view));
  dom.index.style.display = view.type === "index" ? "block" : "none";
  dom.post.style.display = view.type === "post" ? "block" : "none";
  const posts = view.type === "index" ? view.posts : [];
  placeRows(dom, posts);

  if (view.type === "post") {
    const post = view.post;
    writeText(dom.title, post.title);
    dom.date.dateTime = post.date;
    writeText(dom.dateText, postDate(post));
    const category = postCategory(post);
    dom.category.style.display = category === null ? "none" : "inline";
    writeText(dom.categoryText, category === null ? "" : `· ${category}`);
    fx.run.push(() => loadMarkdownFor(post.markdown));
    const markdown = markdownFor(post.markdown);
    writeBody(dom, post, markdown);
    fx.title = `${post.title} | GPU MODE`;
    // A reload restoring its scroll position wins over the anchor.
    if (page.scrollPending && markdown.type !== "loading" && st.scrollRestore === null && route.type === "newsPost" && route.anchor !== null) {
      const anchor = route.anchor;
      const body = dom.body;
      // One lookup once the content exists, no polling: an anchor that isn't in the post
      // has nothing to wait for.
      fx.run.push(() => {
        const target = document.getElementById(anchor);
        if (target !== null && body.contains(target)) target.scrollIntoView({ behavior: "smooth" });
      });
    }
    if (markdown.type !== "loading") page.scrollPending = false;
  }
  return dom.root;
}
