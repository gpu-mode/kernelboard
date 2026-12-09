// KaTeX (~260 kB min + 29 kB CSS), loaded only for content that has math syntax (needsMath in
// lazyMarkdown.ts). Its fonts are files, not data: URIs (see assetsInlineLimit in vite.config.ts).
import "katex/dist/katex.min.css";
import katex from "katex";
import type { Tex } from "./markdown";

export const renderTex: Tex = (tex, display) => katex.renderToString(tex, { displayMode: display, throwOnError: false });
