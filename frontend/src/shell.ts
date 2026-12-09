// App shell: fixed nav (logo, links, theme toggle, login/avatar menu), the <main> mount,
// footer, and the logout notice. Permanent nodes built once in createShell; render projects
// state onto them every frame.
import { h, icon } from "./dom";
import type { User } from "./lib/types/user";
import type { Route } from "./route";
import type { FrameEvents, Notice, State, ThemeMode } from "./state";
import { themeModeIcon, themeModeLabel } from "./theme";

// Which top-level section a route belongs to. One exhaustive switch, so a new route has to
// pick its section (or none) instead of each link guessing with its own predicate.
type NavSection = "leaderboards" | "lectures" | "workingGroups" | "news";

function navSection(route: Route): NavSection | null {
  switch (route.type) {
    case "home":
    case "leaderboard":
    case "live":
      return "leaderboards";
    case "lectures":
      return "lectures";
    case "workingGroups":
      return "workingGroups";
    case "newsIndex":
    case "newsPost":
      return "news";
    case "login":
    case "privacy":
    case "error":
    case "notFound":
      return null;
  }
}

type NavLinkDom = { a: HTMLAnchorElement; section: NavSection };

type ShellDom = {
  logo: HTMLImageElement; // cache lifetime: app
  logoSrc: string; // last written logo.src (a same-value write refires load)
  links: NavLinkDom[]; // cache lifetime: app
  themeButton: HTMLButtonElement; // cache lifetime: app
  themeIconMode: ThemeMode | null; // mode whose icon is mounted in themeButton
  login: HTMLAnchorElement; // cache lifetime: app
  avatarButton: HTMLButtonElement; // cache lifetime: app
  avatarImg: HTMLImageElement; // cache lifetime: app
  avatarImgSrc: string; // last written avatarImg.src
  avatarIcon: SVGSVGElement; // cache lifetime: app (shown when the user has no avatar)
  menu: HTMLDivElement; // cache lifetime: app
  logoutItem: HTMLButtonElement; // cache lifetime: app
  main: HTMLElement; // cache lifetime: app; mount point of the page on screen
  notice: HTMLDivElement; // cache lifetime: app
  noticeShown: Notice | null; // notice whose content is built into `notice`
  noticeClose: HTMLButtonElement; // cache lifetime: same as noticeShown
};

let domCache: ShellDom | null = null;

function shellDom(): ShellDom {
  if (domCache === null) throw new Error("shell: createShell() has not run");
  return domCache;
}

// Ordered by what people come for: the competitions first, community last. Labels match the
// page titles they open (the old "Events"/"Projects" didn't).
const NAV_LINKS: { section: NavSection; label: string; href: string }[] = [
  { section: "leaderboards", label: "Leaderboards", href: "/" },
  { section: "lectures", label: "Lectures", href: "/lectures" },
  { section: "workingGroups", label: "Working Groups", href: "/working-groups" },
  { section: "news", label: "News", href: "/news" },
];

const DISCORD_URL = "https://discord.gg/gpumode";

const FOOTER_LINKS = [
  { label: "Discord", href: DISCORD_URL },
  { label: "X", href: "https://x.com/GPU_MODE" },
  { label: "YouTube", href: "https://www.youtube.com/@GPUMODE" },
  { label: "GitHub", href: "https://github.com/gpu-mode/" },
  { label: "Privacy", href: "/privacy" },
];

/** Builds the static shell into `root` and returns the <main> pages mount into. */
export function createShell(root: HTMLElement): HTMLElement {
  const header = h("header", "site-header");
  const bar = h("div", "container site-bar");
  header.append(bar);

  const home = h("a", "site-logo");
  home.href = "/";
  const logo = h("img");
  logo.alt = "GPU MODE";
  // Intrinsic size (the SVGs are 3141x1700) so the box is reserved before the file loads;
  // CSS sets the rendered height and the width follows the ratio.
  logo.width = 3141;
  logo.height = 1700;
  home.append(logo);

  const nav = h("nav", "site-nav");
  nav.setAttribute("aria-label", "Main");
  const links: NavLinkDom[] = [];
  for (const link of NAV_LINKS) {
    const a = h("a", "site-nav-link", link.label);
    a.href = link.href;
    nav.append(a);
    links.push({ a, section: link.section });
  }

  const tools = h("div", "site-tools");
  // The community lives on Discord; keep it one click away instead of buried in the footer.
  const discord = h("a", "button button-outlined button-small button-pill site-discord", "Discord");
  discord.href = DISCORD_URL;
  discord.target = "_blank";
  discord.rel = "noopener external";
  discord.append(icon("arrowOutward", "icon-18 button-end-icon"));

  const themeButton = h("button", "icon-button");
  themeButton.type = "button";

  const login = h("a", "button button-outlined button-small button-pill");
  login.href = "/login";
  login.dataset["testid"] = "login-btn";
  login.append(icon("login", "icon-18 button-start-icon"), "Login");

  const avatarButton = h("button", "icon-button avatar-button");
  avatarButton.type = "button";
  avatarButton.setAttribute("aria-haspopup", "true");
  avatarButton.setAttribute("aria-controls", "user-menu");
  avatarButton.dataset["testid"] = "profile-avatar";
  const avatarImg = h("img", "avatar");
  const avatarIcon = icon("account", "icon-24");
  avatarButton.append(avatarImg, avatarIcon);

  const menu = h("div", "menu");
  menu.id = "user-menu";
  menu.setAttribute("role", "menu");
  const logoutItem = h("button", "menu-item");
  logoutItem.type = "button";
  logoutItem.setAttribute("role", "menuitem");
  logoutItem.dataset["testid"] = "logout-btn";
  const logoutIcon = h("span", "menu-item-icon");
  logoutIcon.append(icon("logout", "icon-20"));
  logoutItem.append(logoutIcon, "Logout");
  menu.append(logoutItem);

  tools.append(discord, themeButton, login, avatarButton, menu);
  bar.append(home, nav, tools);

  const main = h("main", "site-main");

  const footer = h("footer", "site-footer");
  const footerBar = h("div", "container site-footer-bar");
  const community = h("nav", "site-footer-links");
  community.setAttribute("aria-label", "Community");
  community.append(h("span", "site-footer-copy", "© 2025 GPU MODE"));
  for (const link of FOOTER_LINKS) {
    const a = h("a", "link-quiet", link.label);
    a.href = link.href;
    community.append(a);
  }
  const thanks = h("p", "site-footer-thanks", "Thank you to Modal, Core Automation, and Northflank for supporting us. To sponsor GPU MODE, please ");
  const reach = h("a", "link-strong", "reach out");
  reach.href = "mailto:mark@gpumode.com";
  thanks.append(reach, ".");
  footerBar.append(community, thanks);
  footer.append(footerBar);

  const notice = h("div", "notice");
  notice.setAttribute("role", "status");

  root.append(header, main, footer, notice);
  domCache = {
    logo,
    logoSrc: "",
    links,
    themeButton,
    themeIconMode: null,
    login,
    avatarButton,
    avatarImg,
    avatarImgSrc: "",
    avatarIcon,
    menu,
    logoutItem,
    main,
    notice,
    noticeShown: null,
    noticeClose: h("button"),
  };
  return main;
}

export type ShellIntent = {
  toggleTheme: boolean;
  menuOpen: boolean; // the menu's next open state
  logout: boolean;
  dismissNotice: boolean;
  focusAvatar: boolean; // Escape closed the menu: return focus to its button
};

/** Interprets this frame's raw events against the shell's own nodes. */
export function shellInput(st: State, ev: FrameEvents): ShellIntent {
  const dom = shellDom();
  const intent: ShellIntent = { toggleTheme: false, menuOpen: st.userMenuOpen, logout: false, dismissNotice: false, focusAvatar: false };
  for (const click of ev.clicks) {
    const target = click.target instanceof Element ? click.target : null;
    if (target === null) continue;
    if (dom.themeButton.contains(target)) intent.toggleTheme = true;
    // Like MUI's Snackbar: the close button, or any click away from the notice.
    if (st.notice !== null && (dom.noticeClose.contains(target) || !dom.notice.contains(target))) intent.dismissNotice = true;
    if (dom.avatarButton.contains(target)) {
      intent.menuOpen = !intent.menuOpen;
    } else if (dom.logoutItem.contains(target)) {
      intent.menuOpen = false;
      intent.logout = true;
    } else if (!dom.menu.contains(target)) {
      intent.menuOpen = false;
    }
  }
  for (const key of ev.keydowns) {
    if (key.key === "Escape" && intent.menuOpen) {
      intent.menuOpen = false;
      intent.focusAvatar = true;
    }
  }
  return intent;
}

function signedInUser(me: State["data"]["me"]): User["user"] | null {
  return me.type === "loaded" && me.data.authenticated ? me.data.user : null;
}

function buildNotice(dom: ShellDom, notice: Notice): void {
  const node = dom.notice;
  node.textContent = "";
  node.className = `notice notice-${notice.severity}`;
  const alert = h("div", "alert");
  const glyph = h("span", "alert-icon");
  glyph.append(icon(notice.severity === "success" ? "checkCircle" : "errorOutline", "icon-22"));
  const body = h("div", "alert-body");
  body.append(h("div", "alert-title", notice.title), h("div", "alert-message", notice.message));
  const close = h("button", "icon-button alert-close");
  close.type = "button";
  close.setAttribute("aria-label", "Close");
  close.title = "Close";
  close.append(icon("close", "icon-20"));
  alert.append(glyph, body, close);
  node.append(alert);
  dom.noticeClose = close;
  dom.noticeShown = notice;
}

export type ShellFocus = "avatar" | "menu" | null;

/** DOM writes for the shell. Returns the node to focus, if the shell wants focus. */
export function renderShell(st: State, dark: boolean, focus: ShellFocus): HTMLElement | null {
  const dom = shellDom();

  const logoSrc = dark ? "/gpu-mode-logo/white-cropped.svg" : "/gpu-mode-logo/black-cropped.svg";
  if (dom.logoSrc !== logoSrc) {
    dom.logo.src = logoSrc;
    dom.logoSrc = logoSrc;
  }

  const section = navSection(st.route);
  for (const link of dom.links) {
    if (link.section === section) link.a.setAttribute("aria-current", "page");
    else link.a.removeAttribute("aria-current");
  }

  const label = themeModeLabel(st.theme);
  dom.themeButton.title = label;
  dom.themeButton.setAttribute("aria-label", label);
  if (dom.themeIconMode !== st.theme) {
    dom.themeButton.replaceChildren(icon(themeModeIcon(st.theme), "icon-20"));
    dom.themeIconMode = st.theme;
  }

  // While /api/me is in flight the slot stays empty, like the React nav did.
  const me = st.data.me;
  const user = signedInUser(me);
  const showLogin = user === null && (me.type === "loaded" || me.type === "error");
  dom.login.style.display = showLogin ? "inline-flex" : "none";
  dom.avatarButton.style.display = user !== null ? "inline-flex" : "none";
  const menuOpen = user !== null && st.userMenuOpen;
  dom.avatarButton.setAttribute("aria-expanded", menuOpen ? "true" : "false");
  dom.menu.style.display = menuOpen ? "block" : "none";
  const name = user?.display_name ?? "unknown";
  const avatarUrl = user?.avatar_url ?? null;
  dom.avatarButton.title = name;
  dom.avatarImg.alt = name;
  dom.avatarImg.style.display = avatarUrl === null ? "none" : "block";
  dom.avatarIcon.style.display = avatarUrl === null ? "block" : "none";
  if (avatarUrl !== null && dom.avatarImgSrc !== avatarUrl) {
    dom.avatarImg.src = avatarUrl;
    dom.avatarImgSrc = avatarUrl;
  }

  const notice = st.notice;
  if (notice !== null && dom.noticeShown !== notice) buildNotice(dom, notice);
  dom.notice.style.display = notice === null ? "none" : "flex";

  switch (focus) {
    case "avatar":
      return dom.avatarButton;
    case "menu":
      return dom.logoutItem;
    case null:
      return null;
  }
}
