// View chunks every page shows the same way. Each returns a fresh node: callers cache it in
// their domCache keyed by what it was built from (see StatusDom in pages/competitions/competitions.ts).
import { h, icon, textSlot, type TextSlot } from "./dom";
import { gpuJoke } from "./lib/gpuJokes";

/**
 * A section's heading line: the title, a muted count (written by the caller, through
 * `count`), an optional one-line description, and actions that sit to the right on wide
 * screens and below on phones.
 */
export function sectionHeader(title: string, description: string | null, actions: HTMLElement[]): { root: HTMLDivElement; count: TextSlot } {
  const root = h("div", "section-header");
  const text = h("div", "section-header-text");
  const line = h("div", "section-header-line");
  const count = h("span", "section-count");
  line.append(h("h2", "section-title", title), count);
  text.append(line);
  if (description !== null) text.append(h("p", "section-description", description));
  root.append(text);
  if (actions.length > 0) {
    const bar = h("div", "section-actions");
    bar.append(...actions);
    root.append(bar);
  }
  return { root, count: textSlot(count) };
}

/** A link that opens outside the app, in a new tab. */
export function externalLink(className: string, text: string, href: string): HTMLAnchorElement {
  const a = h("a", className, text);
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  return a;
}

/** A small outlined button-link to another site, with the ↗ glyph. */
export function externalButton(label: string, href: string): HTMLAnchorElement {
  const a = externalLink("button button-outlined button-small", label, href);
  a.append(icon("arrowOutward", "icon-18 button-end-icon"));
  return a;
}

/** The spinner + GPU joke shown once a load outlives its grace period. */
export function loadingNode(seed: number): HTMLElement {
  const root = h("div", "loading");
  const spinner = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  spinner.setAttribute("class", "spinner");
  spinner.setAttribute("viewBox", "22 22 44 44");
  spinner.setAttribute("role", "progressbar");
  spinner.setAttribute("aria-label", "Loading");
  const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  circle.setAttribute("cx", "44");
  circle.setAttribute("cy", "44");
  circle.setAttribute("r", "20.2");
  circle.setAttribute("fill", "none");
  circle.setAttribute("stroke-width", "3.6");
  spinner.append(circle);
  const row = h("div", "loading-row");
  row.append(icon("rabbit", "icon-40 loading-rabbit"), h("p", "loading-joke", gpuJoke(seed)), icon("bolt", "icon-36 loading-bolt"));
  root.append(spinner, row);
  return root;
}

/** A failed request: "Error (status)" and the message. status 0: no HTTP status. */
export function errorAlertNode(status: number, message: string): HTMLElement {
  const alert = h("div", "alert alert-error");
  alert.setAttribute("role", "alert");
  const glyph = h("span", "alert-icon");
  glyph.append(icon("errorOutline", "icon-22"));
  const body = h("div", "alert-body");
  body.append(h("div", "alert-title", status > 0 ? `Error (${status})` : "Error"), h("div", "alert-message", message));
  alert.append(glyph, body);
  return alert;
}
