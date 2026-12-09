// A block of submission code: a copy button, Prism highlighting (the lazy markdown chunk, plain
// text until it lands), and two layouts, as React's CodeBlock had:
// - "whole": every line in one <pre> (the Starter Code tab in page flow, and short files in the
//   sidebar). Find-in-page and selection work as usual.
// - "windowed": a long file in the sidebar's scroller, as JIT line rows. Lines never wrap and
//   each row is exactly LINE_PX tall, so the lower bound on a row's height is its height: line
//   i sits at PAD_PX + i * LINE_PX, and the window follows from scrollTop alone. The scroller
//   is at most the viewport's height (the sidebar is 100vh), so the window covers
//   viewportHeight: never a missed row, nothing measured. Rows are created when they enter the
//   window and evicted when they leave it.
import { h, icon } from "../../dom";
import { loadMarkdown, markdownModule } from "../../markdown/lazyMarkdown";
import type { Effects } from "../../state";

const LINE_PX = 20;
const PAD_PX = 12;
const OVERSCAN = 10; // rows past each edge, so a fast scroll doesn't show blank lines first
const WHOLE_LINES_MAX = 200; // React's virtualization threshold
// React highlighted every block as Python; kernels are Python (or CUDA inline in Python).
const LANGUAGE = "python";

// inline: in page flow, bordered (Starter Code). scroller: fills its parent and scrolls (sidebar).
export type CodeViewMode = "inline" | "scroller";

// What the view shows, rebuilt when the code or the highlighter changes.
type Shown = { code: string; highlighted: boolean; lines: string[]; windowed: boolean };

export type CodeViewDom = {
  mode: CodeViewMode;
  root: HTMLDivElement;
  copy: HTMLButtonElement;
  copiedShown: boolean | null; // the copy button's last written state
  scroller: HTMLDivElement;
  pre: HTMLPreElement; // the whole layout
  code: HTMLElement; // in `pre`
  lines: HTMLDivElement; // the windowed layout: positioned line rows
  shown: Shown | null; // cache lifetime: while this code is on screen
  rows: Map<number, HTMLDivElement>; // windowed, by line index. cache lifetime: while in the window
};

export function codeView(mode: CodeViewMode): CodeViewDom {
  const root = h("div", `code-view code-view-mode-${mode}`);
  const copy = h("button", "icon-button code-view-copy");
  copy.type = "button";
  const scroller = h("div", "code-view-scroller");
  const pre = h("pre", "code-view-pre");
  const code = h("code");
  pre.append(code);
  const lines = h("div", "code-view-lines");
  scroller.append(pre, lines);
  root.append(copy, scroller);
  return { mode, root, copy, copiedShown: null, scroller, pre, code, lines, shown: null, rows: new Map() };
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function plainLines(code: string): string[] {
  const lines: string[] = [];
  for (const line of code.split("\n")) lines.push(escapeHtml(line));
  return lines;
}

/** The lines [first, end) of `count` a scroller at `scrollTop` can show, plus overscan. */
export function lineWindow(count: number, scrollTop: number, viewportHeight: number): { first: number; end: number } {
  const first = Math.min(count, Math.max(0, Math.floor((scrollTop - PAD_PX) / LINE_PX) - OVERSCAN));
  const end = Math.max(first, Math.min(count, Math.ceil((scrollTop + viewportHeight - PAD_PX) / LINE_PX) + OVERSCAN));
  return { first, end };
}

function evictRows(view: CodeViewDom, first: number, end: number): void {
  for (const [i, row] of view.rows) {
    if (i >= first && i < end) continue;
    row.remove();
    view.rows.delete(i);
  }
}

function placeRows(view: CodeViewDom, lines: string[], scrollTop: number, viewportHeight: number): void {
  const { first, end } = lineWindow(lines.length, scrollTop, viewportHeight);
  // Evict first, so the rows left in the DOM are exactly the window's, in line order.
  evictRows(view, first, end);
  const container = view.lines;
  for (let i = first; i < end; i++) {
    let row = view.rows.get(i);
    if (row === undefined) {
      row = h("div", "code-view-line");
      row.style.top = `${PAD_PX + i * LINE_PX}px`;
      row.innerHTML = lines[i] ?? "";
      view.rows.set(i, row);
    }
    // DOM order follows line order, so a selection across rows reads in order.
    const at = container.children[i - first] ?? null;
    if (at !== row) container.insertBefore(row, at);
  }
}

/**
 * Projects `code` into the view. `scrollTop` is the scroller's, read at frame start (scroller
 * mode); `viewportHeight` bounds how much of it can be on screen.
 */
export function renderCodeView(view: CodeViewDom, code: string, copied: boolean, scrollTop: number, viewportHeight: number, fx: Effects): void {
  fx.run.push(loadMarkdown);
  const lazy = markdownModule();
  const highlighted = lazy.type === "loaded";
  let top = scrollTop;
  if (view.shown === null || view.shown.code !== code || view.shown.highlighted !== highlighted) {
    const lines = lazy.type === "loaded" ? lazy.markdown.highlightLines(code, LANGUAGE) : plainLines(code);
    const windowed = view.mode === "scroller" && lines.length > WHOLE_LINES_MAX;
    const newCode = view.shown?.code !== code;
    view.shown = { code, highlighted, lines, windowed };
    evictRows(view, 0, 0);
    view.code.innerHTML = windowed ? "" : lines.join("\n");
    view.lines.style.height = `${windowed ? 2 * PAD_PX + lines.length * LINE_PX : 0}px`;
    if (view.mode === "scroller" && newCode) {
      // Another file starts at its top, not at the previous file's scroll position.
      top = 0;
      const scroller = view.scroller;
      fx.run.push(() => {
        scroller.scrollTop = 0;
      });
    }
  }
  const { windowed, lines } = view.shown;
  view.pre.style.display = windowed ? "none" : "block";
  view.lines.style.display = windowed ? "block" : "none";
  if (windowed) placeRows(view, lines, top, viewportHeight);

  if (view.copiedShown !== copied) {
    view.copy.replaceChildren(icon(copied ? "check" : "contentCopy", "icon-20"));
    view.copy.title = copied ? "Copied!" : "Copy";
    view.copy.setAttribute("aria-label", copied ? "Copied" : "Copy code");
    view.copiedShown = copied;
  }
}

/** Side-effects phase: put `code` on the clipboard (a click a frame ago is still a gesture). */
export function copyToClipboard(code: string): void {
  navigator.clipboard.writeText(code).catch((error: unknown) => {
    console.error("Copy failed:", error);
  });
}
