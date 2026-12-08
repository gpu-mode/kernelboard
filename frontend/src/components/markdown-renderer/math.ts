// Loaded only for content that contains math syntax (see needsMath in MarkdownRenderer).
// KaTeX is ~260 kB min + 29 kB CSS; most leaderboard descriptions never use it.
import "katex/dist/katex.min.css";

export { default as remarkMath } from "remark-math";
export { default as rehypeKatex } from "rehype-katex";
