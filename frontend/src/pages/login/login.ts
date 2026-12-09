// Login (/login?returnTo=&error=&message=): one link per OAuth provider, each carrying the
// same-origin returnTo as `next` (route.ts parses returnTo; a signed-in visitor never gets here,
// sanitize redirects them to it). An OAuth error from the callback shows as a dismissible alert.
import { h, icon } from "../../dom";
import { encode, type LoginError, type Route } from "../../route";
import type { Effects, Frame, FrameEvents, PageState } from "../../state";

export type LoginRoute = Extract<Route, { type: "login" }>;
type LoginPage = Extract<PageState, { type: "login" }>;

/** Invariant: on the login route, st.page is this page's state (pageStateFor in app.ts). */
export function loginPageState(page: PageState): LoginPage {
  if (page.type !== "login") throw new Error(`login: page state is ${page.type}`);
  return page;
}

export function initialLoginPage(): LoginPage {
  return { type: "login", notice: null };
}

// As the React AlertBar (a Snackbar): it hides itself after this long.
const NOTICE_MS = 4000;

const PROVIDERS = [
  { id: "discord", label: "Continue with Discord", alt: "Discord", src: "https://cdn.jsdelivr.net/gh/simple-icons/simple-icons/icons/discord.svg" },
  { id: "google", label: "Continue with Google", alt: "Google", src: "https://cdn.jsdelivr.net/gh/simple-icons/simple-icons/icons/google.svg" },
  { id: "github", label: "Continue with GitHub", alt: "GitHub", src: "https://cdn.jsdelivr.net/gh/simple-icons/simple-icons/icons/github.svg" },
] as const;

function sameError(a: LoginError, b: LoginError): boolean {
  return a.code === b.code && a.message === b.message;
}

function errorText(error: LoginError): string {
  return error.message === null ? error.code : `${error.code}: ${error.message}`;
}

// ---------------------------------------------------------------------------------------------
// domCache
// ---------------------------------------------------------------------------------------------

type LoginDom = {
  root: HTMLDivElement; // cache lifetime: app (built on the first login frame)
  providers: { a: HTMLAnchorElement; id: string }[];
  notice: HTMLDivElement; // the error alert, rebuilt when the error it shows changes
  noticeShown: LoginError | null;
  noticeClose: HTMLButtonElement; // cache lifetime: same as noticeShown
};

let domCache: LoginDom | null = null;

function buildLoginDom(): LoginDom {
  const root = h("div", "container");
  const backdrop = h("div", "login");
  const card = h("div", "login-card");
  const header = h("div", "login-header");
  header.append(h("h1", "login-title", "Welcome"), h("p", "login-subtitle", "Sign in to continue"));
  const stack = h("div", "login-providers");
  const providers: LoginDom["providers"] = [];
  for (const provider of PROVIDERS) {
    const a = h("a", "button button-outlined button-small login-provider");
    const glyph = h("img", "login-provider-icon");
    glyph.src = provider.src;
    glyph.alt = provider.alt;
    glyph.width = 18;
    glyph.height = 18;
    a.append(glyph, provider.label);
    stack.append(a);
    providers.push({ a, id: provider.id });
  }
  card.append(header, stack);
  backdrop.append(card);
  const notice = h("div", "notice notice-error");
  notice.setAttribute("role", "status");
  root.append(backdrop, notice);
  return { root, providers, notice, noticeShown: null, noticeClose: h("button") };
}

function loginDom(): LoginDom {
  domCache ??= buildLoginDom();
  return domCache;
}

function buildNotice(dom: LoginDom, error: LoginError): void {
  const node = dom.notice;
  node.textContent = "";
  const alert = h("div", "alert");
  const glyph = h("span", "alert-icon");
  glyph.append(icon("errorOutline", "icon-22"));
  const body = h("div", "alert-body");
  body.append(h("div", "alert-title", "Failed to login"), h("div", "alert-message", errorText(error)));
  const close = h("button", "icon-button alert-close");
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  close.title = "Close";
  close.append(icon("close", "icon-20"));
  alert.append(glyph, body, close);
  node.append(alert);
  dom.noticeClose = close;
  dom.noticeShown = error;
}

// ---------------------------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------------------------

/** Like MUI's Snackbar: the close button, or any click away from the alert, dismisses it. */
export function loginInput(page: LoginPage, ev: FrameEvents, now: number): void {
  const dom = loginDom();
  const notice = page.notice;
  if (notice === null || now >= notice.until) return;
  for (const click of ev.clicks) {
    if (!(click.target instanceof Node)) continue;
    if (dom.noticeClose.contains(click.target) || !dom.notice.contains(click.target)) notice.until = now;
  }
}

// ---------------------------------------------------------------------------------------------
// Render
// ---------------------------------------------------------------------------------------------

export function renderLogin(page: LoginPage, route: LoginRoute, frame: Frame, fx: Effects): HTMLElement {
  const now = frame.wallNow;
  // Commit: an error we haven't raised yet (a different one arriving in the URL shows again).
  const error = route.error;
  if (error !== null && (page.notice === null || !sameError(page.notice.error, error))) {
    page.notice = { error, until: now + NOTICE_MS };
  }
  const notice = page.notice;
  const showNotice = error !== null && notice !== null && sameError(notice.error, error) && now < notice.until;

  const dom = loginDom();
  const next = encodeURIComponent(encode(route.returnTo));
  for (const provider of dom.providers) provider.a.setAttribute("href", `/api/auth/${provider.id}?next=${next}`);
  if (showNotice && (dom.noticeShown === null || !sameError(dom.noticeShown, error))) buildNotice(dom, error);
  dom.notice.style.display = showNotice ? "flex" : "none";
  if (showNotice) fx.wakeAt = Math.min(fx.wakeAt, notice.until);
  return dom.root;
}
