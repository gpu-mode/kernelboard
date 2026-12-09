// The first-submission CLI guide: a native modal <dialog> showing quick-start.md.
// Open state is the page's (st.page.firstSubmissionOpen); the browser's dialog.open follows it
// in the side-effects phase. The Close button and backdrop clicks request a close; Escape is
// the browser closing it, which the page then follows.
import { h } from "../../dom";
import { loadMarkdown, markdownModule } from "../../markdown/lazyMarkdown";
import type { Effects, FrameEvents } from "../../state";
import { errorAlertNode, loadingNode } from "../../ui";
import quickStartMarkdown from "./quick-start.md?raw";

type Content = "empty" | "loading" | "markdown" | "error";

type DialogDom = {
  dialog: HTMLDialogElement; // cache lifetime: app (built on first use)
  content: HTMLDivElement;
  contentShown: Content; // what `content` holds; the markdown is built once
  close: HTMLButtonElement;
  shownOpen: boolean; // last open state written to the browser (showModal/close)
};

let domCache: DialogDom | null = null;

function dialogDom(): DialogDom {
  if (domCache === null) {
    const dialog = h("dialog", "dialog");
    dialog.setAttribute("aria-labelledby", "first-submission-title");
    const title = h("h2", "dialog-title", "Make your first submission");
    title.id = "first-submission-title";
    const content = h("div", "dialog-content markdown");
    const actions = h("div", "dialog-actions");
    const close = h("button", "button button-outlined", "Close");
    close.type = "button";
    actions.append(close);
    dialog.append(title, content, actions);
    domCache = { dialog, content, contentShown: "empty", close, shownOpen: false };
  }
  return domCache;
}

/** Close button, a click on the backdrop (which targets the <dialog> itself), or Escape. */
export function firstSubmissionCloseRequested(ev: FrameEvents): boolean {
  const dom = dialogDom();
  // A 'close' can trail our own close() by a task; only a dialog that is still closed counts.
  if (!dom.dialog.open && ev.dialogCloses.some((e) => e.target === dom.dialog)) {
    dom.shownOpen = false; // the browser closed it: the cache follows
    return true;
  }
  for (const click of ev.clicks) {
    const target = click.target instanceof Node ? click.target : null;
    if (target === dom.dialog || (target !== null && dom.close.contains(target))) return true;
  }
  return false;
}

/** DOM writes; returns the dialog node, which the page mounts. */
export function renderFirstSubmission(open: boolean, fx: Effects): HTMLDialogElement {
  const dom = dialogDom();
  if (open) {
    fx.run.push(loadMarkdown);
    const lazy = markdownModule();
    const content: Content = lazy.type === "loaded" ? "markdown" : lazy.type === "error" ? "error" : "loading";
    if (dom.contentShown !== content) {
      dom.content.textContent = "";
      switch (lazy.type) {
        case "loaded":
          dom.content.innerHTML = lazy.markdown.renderMarkdown(quickStartMarkdown);
          break;
        case "error":
          dom.content.append(errorAlertNode(0, lazy.message));
          break;
        case "idle":
        case "loading":
          dom.content.append(loadingNode(0));
          break;
      }
      dom.contentShown = content;
    }
  }
  if (dom.shownOpen !== open) {
    const { dialog } = dom;
    fx.run.push(() => (open ? dialog.showModal() : dialog.close()));
    dom.shownOpen = open;
  }
  return dom.dialog;
}

/**
 * Leaving the page: close before the page root detaches. A removed modal leaves the top layer
 * but keeps its `open` attribute, so it would come back as a non-modal dialog.
 */
export function closeFirstSubmission(): void {
  if (domCache === null || !domCache.shownOpen) return;
  domCache.dialog.close();
  domCache.shownOpen = false;
}
