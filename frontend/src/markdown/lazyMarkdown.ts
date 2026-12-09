// The markdown chunk (marked + Prism, ~25 kB gzip) loads on first use, and KaTeX (math.ts) only
// for content with math syntax. Code, not data, so it lives here rather than in `st`. Lifetime:
// the app.
import { scheduleRender } from "../loop";
import type { Tex } from "./markdown";

type Markdown = Pick<typeof import("./markdown"), "renderMarkdown" | "highlightCode" | "highlightLines">;

type Lazy =
  | { type: "idle" }
  | { type: "loading" }
  | { type: "loaded"; markdown: Markdown }
  | { type: "error"; message: string };

let lazy: Lazy = { type: "idle" };

/** Read in render's DOM-write phase. */
export function markdownModule(): Lazy {
  return lazy;
}

/** Side-effects phase: start the import once; a render follows when it settles. */
export function loadMarkdown(): void {
  if (lazy.type !== "idle") return;
  lazy = { type: "loading" };
  import("./markdown").then(
    ({ renderMarkdown, highlightCode, highlightLines }) => {
      lazy = { type: "loaded", markdown: { renderMarkdown, highlightCode, highlightLines } };
      scheduleRender();
    },
    (error: unknown) => {
      // E.g. the chunk vanished after a deploy.
      lazy = { type: "error", message: error instanceof Error ? error.message : String(error) };
      scheduleRender();
    },
  );
}

// ---- Math -------------------------------------------------------------------------------------

type LazyMath = { type: "idle" } | { type: "loading" } | { type: "loaded"; tex: Tex } | { type: "error" };

let lazyMath: LazyMath = { type: "idle" };

// A cheap superset of what the renderer treats as math ("$10k prize" loads KaTeX for nothing,
// and renders as text either way), as the React renderer gated remark-math.
function needsMath(source: string): boolean {
  return source.includes("$") || /(?:```|~~~)[ \t]*math/.test(source);
}

function loadMath(): void {
  if (lazyMath.type !== "idle") return;
  lazyMath = { type: "loading" };
  import("./math").then(
    ({ renderTex }) => {
      lazyMath = { type: "loaded", tex: renderTex };
      scheduleRender();
    },
    () => {
      // Without KaTeX the post still reads: its math stays TeX source.
      lazyMath = { type: "error" };
      scheduleRender();
    },
  );
}

/** Side-effects phase: start what rendering `source` needs (markdown, and KaTeX for math). */
export function loadMarkdownFor(source: string): void {
  loadMarkdown();
  if (needsMath(source)) loadMath();
}

export type MarkdownFor =
  | { type: "loading" }
  | { type: "error"; message: string }
  // render: the HTML, computed on call (callers cache the DOM they build from it).
  | { type: "ready"; render: () => string };

/** Read in render's DOM-write phase: whether `source` can render yet. */
export function markdownFor(source: string): MarkdownFor {
  const md = lazy;
  switch (md.type) {
    case "idle":
    case "loading":
      return { type: "loading" };
    case "error":
      return { type: "error", message: md.message };
    case "loaded":
      break;
  }
  if (!needsMath(source)) return { type: "ready", render: () => md.markdown.renderMarkdown(source) };
  switch (lazyMath.type) {
    case "idle":
    case "loading":
      return { type: "loading" };
    case "error":
      return { type: "ready", render: () => md.markdown.renderMarkdown(source) };
    case "loaded": {
      const tex = lazyMath.tex;
      return { type: "ready", render: () => md.markdown.renderMarkdown(source, tex) };
    }
  }
}
