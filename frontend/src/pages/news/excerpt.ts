// A news post's markdown -> the plain prose a list row previews. Only prose paragraphs and list
// items count: headings, images, code, HTML, tables, quotes, math blocks and footnote
// definitions are skipped wherever they are. Before the first prose, a post may open with
// lead-ins that say nothing about it ("Authors: …", "*by …*", "Click here to see the full
// submission."); those are skipped too.

const EXCERPT_LENGTH = 280;

/** Inline markdown -> text. Images go before links: `![alt](src)` contains `[alt](src)`. */
function inlineText(markdown: string): string {
  return markdown
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // images
    .replace(/\[\^[^\]]+\]/g, "") // footnote references
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // links
    .replace(/<(https?:\/\/[^>]+)>/g, "$1") // autolinks
    .replace(/<\/?[a-zA-Z][^>]*>/g, "") // inline HTML tags
    .replace(/`+([^`]*)`+/g, "$1") // inline code keeps its text
    .replace(/\*+/g, "") // bold / italic
    .replace(/(^|[\s(])_+(?=\S)|(?<=\S)_+(?=[\s.,;:!?)]|$)/g, "$1") // _emphasis_, not snake_case
    .replace(/~~/g, "") // strikethrough
    .replace(/\s+/g, " ")
    .trim();
}

// One short line naming who wrote the post: "Authors: A, B", "by A", "*By A and B*". A
// sentence that merely starts with "By" ("By the end of …") ends in punctuation, so it stays.
function isByline(text: string): boolean {
  return text.length <= 120 && /^(authors?\s*:|written by\s|by\s)/i.test(text) && !/[.!?]$/.test(text);
}

function isClickHere(text: string): boolean {
  return /^click here\b/i.test(text);
}

// A block's first line decides what it is. (A line of only images cleans up to "".)
function isProse(block: string): boolean {
  return !/^(#{1,6}\s|>|<|\||\$\$|\[\^[^\]]+\]:)/.test(block);
}

/** Paragraph-sized chunks of the markdown, fenced code dropped (it may hold blank lines). */
function blocks(markdown: string): string[] {
  const out: string[] = [];
  let current: string[] = [];
  const flush = () => {
    if (current.length > 0) out.push(current.join("\n"));
    current = [];
  };
  let fence: string | null = null; // the open fence's marker
  for (const line of markdown.split("\n")) {
    const trimmed = line.trim();
    const marker = /^(`{3,}|~{3,})/.exec(trimmed)?.[1] ?? null;
    if (fence !== null) {
      if (marker !== null && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
    } else if (marker !== null) {
      flush();
      fence = marker;
    } else if (trimmed === "") {
      flush();
    } else {
      current.push(trimmed);
    }
  }
  flush();
  return out;
}

export function newsExcerpt(markdown: string): string {
  let text = "";
  for (const block of blocks(markdown)) {
    if (!isProse(block)) continue;
    // List markers go; each item reads as a sentence fragment.
    const prose = inlineText(block.replace(/^(\s*)([-*+]|\d+[.)])\s+/gm, "$1"));
    if (prose === "") continue; // e.g. a line of images
    if (text === "" && (isByline(prose) || isClickHere(prose))) continue;
    text = text === "" ? prose : `${text} ${prose}`;
    if (text.length >= EXCERPT_LENGTH) break;
  }
  if (text.length <= EXCERPT_LENGTH) return text;
  // Cut at a word boundary; the row clamps to two lines anyway.
  const cut = text.slice(0, EXCERPT_LENGTH);
  const space = cut.lastIndexOf(" ");
  return `${(space > EXCERPT_LENGTH / 2 ? cut.slice(0, space) : cut).replace(/[\s,;:.–-]+$/u, "")}…`;
}
