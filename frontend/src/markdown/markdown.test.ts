// The markdown pipeline: what the React renderer's plugins (remark-gfm, remark-math + KaTeX,
// rehype-raw, rehype-slug) did, through marked.
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./markdown";
import { renderTex } from "./math";

function render(source: string, math = true): HTMLDivElement {
  const root = document.createElement("div");
  root.innerHTML = renderMarkdown(source, math ? renderTex : null);
  return root;
}

describe("renderMarkdown", () => {
  it("renders plain markdown with rehype-slug heading ids and no math", () => {
    const root = render("# Title\n\nSome *text*.\n\n## Héllo, World!\n\n## Héllo, World!\n\n### Foo `bar` [baz](x)");
    expect([...root.querySelectorAll("h1, h2, h3")].map((h) => h.id)).toEqual(["title", "héllo-world", "héllo-world-1", "foo-bar-baz"]);
    expect(root.querySelector(".katex")).toBeNull();
  });

  it("renders $ math and $$ blocks with KaTeX", () => {
    const root = render("Area is $x^2$.\n\n$$\n\\sum_i i\n$$");
    expect(root.querySelector("p .katex")).not.toBeNull();
    expect(root.querySelector(".katex-display")).not.toBeNull();
    expect(root.textContent).toContain("Area is");
  });

  it("renders ```math fences as display math", () => {
    expect(render("```math\nx^2\n```").querySelector(".katex-display")).not.toBeNull();
  });

  it("keeps dollar amounts as text (remark-math rendered '$100k ... $28k' as math)", () => {
    const root = render("2 $100k kernel competitions and $28k worth of prizes; costs $5 and $10, or \\$x\\$.");
    expect(root.querySelector(".katex")).toBeNull();
    expect(root.textContent.trim()).toBe("2 $100k kernel competitions and $28k worth of prizes; costs $5 and $10, or $x$.");
  });

  it("leaves math as text without a TeX renderer", () => {
    expect(render("Area is $x^2$.", false).textContent.trim()).toBe("Area is $x^2$.");
  });

  it("passes raw HTML through, and an image stays inline in its paragraph", () => {
    const root = render('<figure>\n  <img src="a.png" alt="A" />\n  <figcaption>Caption</figcaption>\n</figure>\n\n![chart](c.png)');
    expect(root.querySelector("figure figcaption")?.textContent).toBe("Caption");
    const img = root.querySelector('img[alt="chart"]')!;
    expect(img.parentElement!.tagName).toBe("P");
    expect(root.querySelector("p div")).toBeNull();
  });

  it("highlights fenced code", () => {
    const root = render("```python\nprint(1)\n```");
    expect(root.querySelector(".code-block .token")).not.toBeNull();
    expect(root.textContent).toContain("print(1)");
  });

  it("renders GFM footnotes with remark-gfm's ids, numbered by first reference", () => {
    const root = render("One[^b] two[^a] again[^b] none[^zzz].\n\n[^a]: Note A.\n[^b]: Note B\n    continued.\n[^unused]: Dropped.");
    const refs = [...root.querySelectorAll("sup a")];
    expect(refs.map((a) => [a.textContent, a.getAttribute("href"), a.id])).toEqual([
      ["1", "#user-content-fn-b", "user-content-fnref-b"],
      ["2", "#user-content-fn-a", "user-content-fnref-a"],
      ["1", "#user-content-fn-b", "user-content-fnref-b-2"],
    ]);
    expect(root.textContent).toContain("none[^zzz].");
    const items = [...root.querySelectorAll("section.footnotes li")];
    expect(items.map((li) => li.id)).toEqual(["user-content-fn-b", "user-content-fn-a"]);
    expect(items[0]!.textContent).toContain("Note B\ncontinued.");
    expect([...items[0]!.querySelectorAll("a[data-footnote-backref]")].map((a) => a.getAttribute("href"))).toEqual([
      "#user-content-fnref-b",
      "#user-content-fnref-b-2",
    ]);
    expect(root.querySelector("#footnote-label")?.textContent).toBe("Footnotes");
    expect(root.textContent).not.toContain("Dropped");
  });
});
