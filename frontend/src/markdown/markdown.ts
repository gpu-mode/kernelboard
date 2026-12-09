// Markdown -> HTML for trusted, first-party content (our .md files, news posts from the repo).
// Raw HTML in the source (news posts' <figure>/<figcaption>, tables) passes through, like the
// React renderer's rehype-raw: never feed it user-submitted text. marked tokenizes raw HTML
// natively, so unlike rehype-raw (parse5) there is nothing extra to load for it; markdown-made
// and raw <img>/<figure> share their look through `.markdown` CSS instead of wrapper elements.
// Loaded lazily through lazyMarkdown.ts; KaTeX comes in separately (math.ts) as a `Tex`.
import "./prismManual";
import GithubSlugger from "github-slugger";
import { Marked, type TokenizerAndRendererExtension, type Tokens } from "marked";
import Prism from "prismjs";
import "prismjs/components/prism-bash";
import "prismjs/components/prism-c";
import "prismjs/components/prism-cpp";
import "prismjs/components/prism-json";
import "prismjs/components/prism-python";

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function grammarFor(language: string): Prism.Grammar | undefined {
  switch (language) {
    case "cuda":
    case "cu":
      return Prism.languages["cpp"];
    default:
      return Prism.languages[language];
  }
}

/** A highlighted code block; unknown languages render as plain text. Shared by markdown and code views. */
export function highlightCode(code: string, language: string): string {
  const grammar = grammarFor(language);
  return grammar === undefined ? escapeHtml(code) : Prism.highlight(code, grammar, language);
}

// ---- Leaderboard: code viewer ----

function tokenClass(token: Prism.Token): string {
  // @types/prismjs says always set; Prism leaves it undefined when a grammar rule has none.
  const alias: unknown = token.alias;
  const aliases = typeof alias === "string" ? ` ${alias}` : Array.isArray(alias) ? ` ${alias.join(" ")}` : "";
  return `token ${token.type}${aliases}`;
}

/**
 * The same highlighting as highlightCode, one HTML string per source line, so a viewer can
 * show any window of lines. A token that spans lines (a docstring) is closed at each line end
 * and reopened on the next, so every line is well-formed on its own.
 */
export function highlightLines(code: string, language: string): string[] {
  const grammar = grammarFor(language);
  const lines: string[] = [];
  if (grammar === undefined) {
    for (const line of code.split("\n")) lines.push(escapeHtml(line));
    return lines;
  }
  const open: string[] = []; // class attributes of the spans open at this point
  let line = "";
  const text = (chunk: string) => {
    let start = 0;
    for (let end = chunk.indexOf("\n"); end !== -1; end = chunk.indexOf("\n", start)) {
      line += escapeHtml(chunk.slice(start, end)) + "</span>".repeat(open.length);
      lines.push(line);
      line = "";
      for (const cls of open) line += `<span class="${cls}">`;
      start = end + 1;
    }
    line += escapeHtml(chunk.slice(start));
  };
  const walk = (stream: Prism.TokenStream) => {
    if (typeof stream === "string") {
      text(stream);
    } else if (stream instanceof Prism.Token) {
      const cls = tokenClass(stream);
      line += `<span class="${cls}">`;
      open.push(cls);
      walk(stream.content);
      open.pop();
      line += "</span>";
    } else {
      for (const part of stream) walk(part);
    }
  };
  walk(Prism.tokenize(code, grammar));
  lines.push(line);
  return lines;
}

/** TeX -> HTML (KaTeX's renderToString). Display math is a block, inline math a span. */
export type Tex = (tex: string, display: boolean) => string;

// Math, as remark-math reads it, minus its currency trap: "2 $100k prizes and $28k" is prose.
// Inline `$x$` follows Pandoc: no space just inside either `$`, and no digit right after the
// closing one. `$$x$$` inside a paragraph is inline too; `$$` fences on their own lines, and
// ```math fences, are display math.
const INLINE_MATH = /^(\$\$?)(?![\s$])((?:\\[\s\S]|(?!\1)[^\\])+?)(?<!\s)\1(?![\d$])/;
const BLOCK_MATH = /^ {0,3}\$\$[ \t]*\n([\s\S]+?)\n {0,3}\$\$[ \t]*(?:\n+|$)/;

function mathExtensions(tex: Tex): TokenizerAndRendererExtension[] {
  return [
    {
      name: "blockMath",
      level: "block",
      start: (src) => src.match(/^ {0,3}\$\$/m)?.index,
      tokenizer(src) {
        const match = BLOCK_MATH.exec(src);
        return match === null ? undefined : { type: "blockMath", raw: match[0], text: match[1] ?? "" };
      },
      renderer: (token) => `${tex(String(token["text"]), true)}\n`,
    },
    {
      name: "inlineMath",
      level: "inline",
      start: (src) => {
        const index = src.indexOf("$");
        return index === -1 ? undefined : index;
      },
      tokenizer(src) {
        const match = INLINE_MATH.exec(src);
        return match === null ? undefined : { type: "inlineMath", raw: match[0], text: match[2] ?? "" };
      },
      renderer: (token) => tex(String(token["text"]), false),
    },
  ];
}

// GFM footnotes with remark-gfm's markup and ids (`#user-content-fn-1`), so deep links into
// them keep working. Numbered by first reference; unreferenced definitions are dropped and a
// reference to an undefined label stays literal text, as GitHub does.
type Footnote = { label: string; id: string; tokens: Tokens.Generic[]; refs: number };

const FOOTNOTE_DEF = /^ {0,3}\[\^([^\]\s]+)\]:[ \t]?/;

function footnoteId(label: string): string {
  return encodeURIComponent(label.toLowerCase());
}

// A definition runs on until a blank line that isn't followed by an indented continuation.
function footnoteDefinitionEnd(src: string): number {
  let end = src.indexOf("\n");
  if (end === -1) return src.length;
  for (;;) {
    const next = src.indexOf("\n", end + 1);
    const line = src.slice(end + 1, next === -1 ? src.length : next);
    const blank = line.trim() === "";
    if (!blank && FOOTNOTE_DEF.test(line)) return end + 1;
    if (blank) {
      // Look past the blank run: only an indented line continues the definition.
      let after = next;
      while (after !== -1) {
        const following = src.indexOf("\n", after + 1);
        const text = src.slice(after + 1, following === -1 ? src.length : following);
        if (text.trim() !== "") {
          if (!/^(?: {4}|\t)/.test(text)) return end + 1;
          break;
        }
        after = following;
      }
      if (after === -1) return src.length;
    }
    if (next === -1) return src.length;
    end = next;
  }
}

function footnoteExtensions(defined: Map<string, Footnote>, order: Footnote[]): TokenizerAndRendererExtension[] {
  return [
    {
      name: "footnoteDefinition",
      level: "block",
      start: (src) => src.match(/^ {0,3}\[\^[^\]\s]+\]:/m)?.index,
      tokenizer(src) {
        const match = FOOTNOTE_DEF.exec(src);
        if (match === null) return undefined;
        const label = match[1] ?? "";
        const raw = src.slice(0, footnoteDefinitionEnd(src));
        const body = raw.slice(match[0].length).replace(/^(?: {4}|\t)/gm, "");
        const tokens = this.lexer.blockTokens(body, []);
        // The first definition of a label wins, as in remark.
        if (!defined.has(label.toLowerCase())) defined.set(label.toLowerCase(), { label, id: footnoteId(label), tokens, refs: 0 });
        return { type: "footnoteDefinition", raw, tokens: [] };
      },
      renderer: () => "",
    },
    {
      name: "footnoteReference",
      level: "inline",
      start: (src) => {
        const index = src.indexOf("[^");
        return index === -1 ? undefined : index;
      },
      tokenizer(src) {
        const match = /^\[\^([^\]\s]+)\]/.exec(src);
        // Inline lexing runs after all block tokens, so every definition is known by now.
        if (match === null || !defined.has((match[1] ?? "").toLowerCase())) return undefined;
        return { type: "footnoteReference", raw: match[0], label: (match[1] ?? "").toLowerCase() };
      },
      renderer(token) {
        const note = defined.get(String(token["label"]));
        if (note === undefined) throw new Error("footnote reference tokenized without a definition");
        if (note.refs === 0) order.push(note);
        note.refs++;
        const suffix = note.refs === 1 ? "" : `-${note.refs}`;
        return `<sup><a href="#user-content-fn-${note.id}" id="user-content-fnref-${note.id}${suffix}" data-footnote-ref="" aria-describedby="footnote-label">${order.indexOf(note) + 1}</a></sup>`;
      },
    },
  ];
}

function escapeAttribute(text: string): string {
  return escapeHtml(text).replace(/'/g, "&#39;");
}

/**
 * Renders `source`. Headings get rehype-slug's ids (github-slugger over the heading text), so
 * links to `#some-heading` from the React days still land. With `tex`, `$…$`, `$$` blocks and
 * ```math fences render as KaTeX; without it they stay text.
 */
export function renderMarkdown(source: string, tex: Tex | null = null): string {
  // Per render: slug de-duplication and footnote numbering are document-scoped.
  const slugger = new GithubSlugger();
  const footnotes = new Map<string, Footnote>();
  const order: Footnote[] = [];
  const marked = new Marked({
    gfm: true,
    renderer: {
      code({ text, lang }) {
        const language = (lang ?? "").split(/\s/)[0] ?? "";
        if (language === "math" && tex !== null) return `${tex(text, true)}\n`;
        return `<pre class="code-block"><code>${highlightCode(text.replace(/\n$/, ""), language)}</code></pre>\n`;
      },
      heading({ tokens, depth }) {
        const id = slugger.slug(this.parser.parseInline(tokens, this.parser.textRenderer));
        return `<h${depth} id="${escapeAttribute(id)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
      },
    },
    extensions: [...footnoteExtensions(footnotes, order), ...(tex === null ? [] : mathExtensions(tex))],
  });
  const tokens = marked.lexer(source);
  // Without async extensions, the parser returns a string synchronously.
  let html = marked.parser(tokens);
  if (order.length === 0) return html;
  html += '<section data-footnotes="" class="footnotes"><h2 class="sr-only" id="footnote-label">Footnotes</h2>\n<ol>\n';
  // Rendering a note can reference a later one; `order` grows while we walk it.
  for (let i = 0; i < order.length; i++) {
    const note = order[i]!;
    let backrefs = "";
    for (let r = 1; r <= note.refs; r++) {
      const suffix = r === 1 ? "" : `-${r}`;
      const label = r === 1 ? `${i + 1}` : `${i + 1}-${r}`;
      backrefs += ` <a href="#user-content-fnref-${note.id}${suffix}" data-footnote-backref="" aria-label="Back to reference ${label}" class="data-footnote-backref">↩${r === 1 ? "" : `<sup>${r}</sup>`}</a>`;
    }
    // The back links join the note's last paragraph, as remark-gfm puts them.
    const last = note.tokens[note.tokens.length - 1];
    const body =
      last?.type === "paragraph"
        ? marked.parser(note.tokens.slice(0, -1)) + `<p>${marked.Parser.parseInline((last as Tokens.Paragraph).tokens, marked.defaults)}${backrefs}</p>\n`
        : marked.parser(note.tokens) + `<p>${backrefs.trim()}</p>\n`;
    html += `<li id="user-content-fn-${note.id}">\n${body}</li>\n`;
  }
  return `${html}</ol>\n</section>\n`;
}
