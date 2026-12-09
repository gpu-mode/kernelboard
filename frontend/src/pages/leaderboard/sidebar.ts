// The code sidebar: one submission's code, with prev/next over the list it was opened from
// (a ranking table, the history page, or the trend chart). Desktop: a fixed panel on the right
// whose width the visitor drags, with the page narrowed beside it. Narrow screens: full width
// over the page. Which submission is open is st.page.sidebar; its code is st.data.codes.
import { h, icon, textSlot, writeText, type TextSlot } from "../../dom";
import { formatMicroseconds } from "../../lib/utils/ranking";
import type { CodeSidebar, Effects, FrameEvents, PageState, State } from "../../state";
import { errorAlertNode } from "../../ui";
import { codeView, renderCodeView, type CodeViewDom } from "./codeView";
import type { SelectedSubmission } from "./submissionTypes";

type LeaderboardPage = Extract<PageState, { type: "leaderboard" }>;

export const SIDEBAR_DEFAULT_PX = 600;
const SIDEBAR_MIN_PX = 300;
const SIDEBAR_MAX_SHARE = 0.8; // of the viewport width

// What the body shows; rebuilt (except the code view, which persists) when it changes.
type Body =
  | { type: "loading" }
  | { type: "code" }
  | { type: "login" }
  | { type: "missing" } // logged in, but the server sent no code
  | { type: "error"; status: number; message: string };

type SidebarDom = {
  root: HTMLElement; // cache lifetime: app (built on first use)
  handle: HTMLDivElement;
  close: HTMLButtonElement;
  title: TextSlot;
  stepper: HTMLDivElement;
  prev: HTMLButtonElement;
  next: HTMLButtonElement;
  position: TextSlot;
  meta: HTMLDivElement;
  metaShown: SelectedSubmission | null; // the submission `meta` was built for
  body: HTMLDivElement;
  bodyShown: Body | null;
  login: HTMLAnchorElement;
  code: CodeViewDom;
  captured: number | null; // the pointer we last asked to capture
};

let domCache: SidebarDom | null = null;

function iconButton(name: "close" | "chevronLeft" | "chevronRight", label: string): HTMLButtonElement {
  const button = h("button", "icon-button lb-sidebar-icon-button");
  button.type = "button";
  button.title = label;
  button.setAttribute("aria-label", label);
  button.append(icon(name, "icon-24"));
  return button;
}

function sidebarDom(): SidebarDom {
  if (domCache !== null) return domCache;
  const root = h("aside", "lb-sidebar lb-sidebar-closed");
  root.setAttribute("aria-label", "Submission code");
  const handle = h("div", "lb-sidebar-handle");
  handle.setAttribute("aria-hidden", "true");
  const main = h("div", "lb-sidebar-main");
  const header = h("div", "lb-sidebar-header");
  const left = h("div", "lb-sidebar-heading");
  const close = iconButton("close", "Close");
  const title = h("h2", "lb-sidebar-title");
  left.append(close, title);
  const stepper = h("div", "lb-sidebar-stepper");
  const prev = iconButton("chevronLeft", "Previous submission");
  const next = iconButton("chevronRight", "Next submission");
  const position = h("span", "lb-sidebar-position");
  stepper.append(prev, position, next);
  header.append(left, stepper);
  const meta = h("div", "lb-sidebar-meta");
  const body = h("div", "lb-sidebar-body");
  main.append(header, meta, body);
  root.append(handle, main);
  const login = h("a", "button button-contained", "Log in");
  domCache = {
    root,
    handle,
    close,
    title: textSlot(title),
    stepper,
    prev,
    next,
    position: textSlot(position),
    meta,
    metaShown: null,
    body,
    bodyShown: null,
    login,
    code: codeView("scroller"),
    captured: null,
  };
  return domCache;
}

/** Frame start: the code scroller's scrollTop (browser state the line window follows). */
export function sidebarCodeScrollTop(): number {
  return domCache === null ? 0 : domCache.code.scroller.scrollTop;
}

function stepped(sidebar: CodeSidebar, delta: 1 | -1): CodeSidebar {
  const count = sidebar.list.length;
  const index = (sidebar.index + delta + count) % count;
  const item = sidebar.list[index];
  if (item === undefined) throw new Error(`sidebar: index ${index} outside ${count} items`);
  // Fastest-ness belongs to the item when it says so (rank 1 of a ranking); otherwise to the
  // list it was opened from (the chart's fastest series), so it carries over from the opened one.
  return { list: sidebar.list, index, submission: { ...item, isFastest: item.isFastest ?? sidebar.submission.isFastest ?? false } };
}

function clampWidth(width: number, viewportWidth: number): number {
  return Math.min(Math.max(width, SIDEBAR_MIN_PX), viewportWidth * SIDEBAR_MAX_SHARE);
}

/** Close, prev/next, copy, and dragging the edge. `dialogOpen`: Escape belongs to the dialog. */
export function sidebarInput(page: LeaderboardPage, ev: FrameEvents, viewportWidth: number, dialogOpen: boolean): void {
  const dom = sidebarDom();
  for (const click of ev.clicks) {
    const target = click.target instanceof Node ? click.target : null;
    if (target === null || page.sidebar === null) continue;
    if (dom.close.contains(target)) page.sidebar = null;
    else if (dom.prev.contains(target)) page.sidebar = stepped(page.sidebar, -1);
    else if (dom.next.contains(target)) page.sidebar = stepped(page.sidebar, 1);
    else if (dom.code.copy.contains(target)) page.copyRequest = "sidebar";
  }
  for (const key of ev.keydowns) {
    if (key.key === "Escape" && !dialogOpen) page.sidebar = null;
  }
  for (const e of ev.pointers) {
    switch (e.type) {
      case "pointerdown":
        if (e.button === 0 && e.target === dom.handle) page.resizing = e.pointerId;
        break;
      case "pointermove":
        if (page.resizing === e.pointerId) page.sidebarWidth = clampWidth(viewportWidth - e.clientX, viewportWidth);
        break;
      case "pointerup":
      case "pointercancel":
        if (page.resizing === e.pointerId) page.resizing = null;
        break;
      default:
        break;
    }
  }
  if (page.sidebar === null) page.resizing = null;
}

function sameBody(a: Body, b: Body): boolean {
  switch (a.type) {
    case "error":
      return b.type === "error" && a.status === b.status && a.message === b.message;
    case "loading":
    case "code":
    case "login":
    case "missing":
      return a.type === b.type;
  }
}

function spinner(): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", "spinner");
  svg.setAttribute("viewBox", "22 22 44 44");
  svg.setAttribute("role", "progressbar");
  svg.setAttribute("aria-label", "Loading");
  const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  circle.setAttribute("cx", "44");
  circle.setAttribute("cy", "44");
  circle.setAttribute("r", "20.2");
  circle.setAttribute("fill", "none");
  circle.setAttribute("stroke-width", "3.6");
  svg.append(circle);
  return svg;
}

function buildBody(dom: SidebarDom, body: Body): void {
  dom.body.textContent = "";
  switch (body.type) {
    case "code":
      dom.body.append(dom.code.root);
      return;
    case "loading": {
      const box = h("div", "lb-sidebar-message");
      box.append(spinner(), h("p", "lb-sidebar-message-text", "Loading code..."));
      dom.body.append(box);
      return;
    }
    case "login": {
      const box = h("div", "lb-sidebar-message");
      box.append(h("p", "lb-sidebar-login-text", "Please log in to view submission code"), dom.login);
      dom.body.append(box);
      return;
    }
    case "missing": {
      const box = h("div", "lb-sidebar-message");
      box.append(h("p", "lb-sidebar-login-text", "No code is available for this submission."));
      dom.body.append(box);
      return;
    }
    case "error": {
      const box = h("div", "lb-sidebar-error");
      box.append(errorAlertNode(body.status, body.message));
      dom.body.append(box);
      return;
    }
  }
}

function metaField(label: string, value: string, mono: boolean): HTMLDivElement {
  const field = h("div");
  field.append(h("span", "lb-sidebar-meta-label", label), h("p", mono ? "lb-sidebar-meta-value lb-sidebar-meta-mono" : "lb-sidebar-meta-value", value));
  return field;
}

function buildMeta(dom: SidebarDom, submission: SelectedSubmission): void {
  const { timestamp, originalTimestamp, score, fileName } = submission;
  // The chart may place a submission on a different day than it was made.
  const chartDate = timestamp !== undefined && originalTimestamp !== undefined && timestamp !== originalTimestamp ? timestamp : null;
  dom.meta.textContent = "";
  const fields = h("div", "lb-sidebar-meta-fields");
  if (chartDate !== null) fields.append(metaField("Chart Date", new Date(chartDate).toLocaleDateString(undefined, { timeZone: "UTC" }), false));
  if (originalTimestamp !== undefined) {
    fields.append(metaField("Submission Date", `${new Date(originalTimestamp).toLocaleString(undefined, { timeZone: "UTC" })} UTC`, false));
  }
  if (score !== undefined) fields.append(metaField("Speed", formatMicroseconds(score), true));
  dom.meta.append(fields);
  if (fileName !== "") dom.meta.append(h("span", "lb-sidebar-meta-file", fileName));
}

function hasMeta(submission: SelectedSubmission): boolean {
  // A chart date needs originalTimestamp too, so it never shows alone.
  return submission.originalTimestamp !== undefined || submission.score !== undefined || submission.fileName !== "";
}

function bodyFor(st: State, submissionId: number): Body {
  const slot = st.data.codes.get(submissionId);
  if (slot === undefined) return { type: "loading" };
  switch (slot.type) {
    case "idle":
    case "loading":
      return { type: "loading" };
    case "error":
      return { type: "error", status: slot.status, message: slot.message };
    case "loaded": {
      if (slot.data !== null) return { type: "code" };
      // The server sends code only to a logged-in viewer; ask to log in only when that's why.
      const me = st.data.me;
      return me.type === "loaded" && !me.data.authenticated ? { type: "login" } : { type: "missing" };
    }
  }
}

/** The sidebar node; the page mounts it. Writes only, plus pointer capture through fx. */
export function renderSidebar(
  st: State,
  page: LeaderboardPage,
  loginHref: string,
  copied: boolean,
  scrollTop: number,
  viewportHeight: number,
  fx: Effects,
): HTMLElement {
  const dom = sidebarDom();
  const sidebar = page.sidebar;
  dom.root.className = sidebar === null ? "lb-sidebar lb-sidebar-closed" : "lb-sidebar lb-sidebar-open";
  // Closed, it slides out of view: keep it out of the tab order and the accessibility tree.
  dom.root.inert = sidebar === null;
  dom.login.setAttribute("href", loginHref);

  const resizing = page.resizing;
  if (dom.captured !== resizing) {
    if (resizing !== null) {
      const handle = dom.handle;
      fx.run.push(() => {
        // Throws if the pointer is already gone (released between the event and this frame).
        try {
          handle.setPointerCapture(resizing);
        } catch {
          // The pointerup that ended it is in the next frame's events.
        }
      });
    }
    dom.captured = resizing;
  }

  if (sidebar === null) return dom.root; // closed: keep the last content for the slide-out
  const submission = sidebar.submission;
  writeText(dom.title, `${submission.isFastest === true ? "⚡ " : ""}${submission.userName}`);
  dom.stepper.style.display = sidebar.list.length > 1 ? "flex" : "none";
  writeText(dom.position, `${sidebar.index + 1} / ${sidebar.list.length}`);
  if (dom.metaShown !== submission) {
    buildMeta(dom, submission);
    dom.metaShown = submission;
  }
  dom.meta.style.display = hasMeta(submission) ? "block" : "none";

  const body = bodyFor(st, submission.submissionId);
  if (dom.bodyShown === null || !sameBody(dom.bodyShown, body)) {
    buildBody(dom, body);
    dom.bodyShown = body;
  }
  const slot = st.data.codes.get(submission.submissionId);
  if (slot?.type === "loaded" && slot.data !== null) renderCodeView(dom.code, slot.data, copied, scrollTop, viewportHeight, fx);
  return dom.root;
}

/** The code on screen, for the copy button (null when none is). */
export function sidebarCode(st: State, page: LeaderboardPage): string | null {
  if (page.sidebar === null) return null;
  const slot = st.data.codes.get(page.sidebar.submission.submissionId);
  return slot?.type === "loaded" ? slot.data : null;
}
