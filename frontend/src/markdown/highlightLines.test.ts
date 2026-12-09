// highlightLines: Prism's highlighting, cut into self-contained lines for the code viewer.
import { describe, expect, it } from "vitest";
import { highlightCode, highlightLines } from "./markdown";

function balanced(html: string): boolean {
  return (html.match(/<span/g) ?? []).length === (html.match(/<\/span>/g) ?? []).length;
}

describe("highlightLines", () => {
  it("closes a token spanning lines at each line end and reopens it on the next", () => {
    const code = 'def f():\n    """Doc\n    more"""\n    return 1 < 2';
    const lines = highlightLines(code, "python");
    expect(lines).toHaveLength(4);
    for (const line of lines) expect(balanced(line)).toBe(true);
    expect(lines[1]).toMatch(/<span class="token [^"]*string[^"]*">&quot;&quot;&quot;Doc<\/span>$/);
    expect(lines[2]).toMatch(/^<span class="token [^"]*string[^"]*">    more&quot;&quot;&quot;<\/span>$/); // the docstring continues
    expect(lines[3]).toContain("&lt;");
    // Joined back, it's the same text as the one-block highlighter shows.
    const strip = (html: string) => {
      const node = document.createElement("div");
      node.innerHTML = html;
      return node.textContent;
    };
    expect(strip(lines.join("\n"))).toBe(strip(highlightCode(code, "python")));
  });

  it("escapes unknown languages line by line", () => {
    expect(highlightLines("a<b\n&c", "brainfuck")).toEqual(["a&lt;b", "&amp;c"]);
  });
});
