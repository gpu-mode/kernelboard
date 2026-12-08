import { Suspense } from "react";
import { act, render, screen, type RenderResult } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import MarkdownRenderer from "./MarkdownRenderer";

// Under act, React queues the Suspense retry instead of scheduling it, so wait for the
// on-demand chunks inside the act scope; exiting it flushes the retry.
async function renderMarkdown(content: string): Promise<RenderResult> {
  let result: RenderResult | undefined;
  await act(async () => {
    result = render(
      <Suspense fallback={<p>loading plugins</p>}>
        <MarkdownRenderer content={content} />
      </Suspense>,
    );
    await Promise.all([import("./math"), import("./raw"), import("../codeblock/syntax")]);
  });
  if (result === undefined) throw new Error("render did not run inside act");
  return result;
}

describe("MarkdownRenderer on-demand plugins", () => {
  it("renders plain markdown without math or raw HTML plugins", async () => {
    const { container } = await renderMarkdown("# Title\n\nSome *text*.");
    expect(screen.getByRole("heading", { name: "Title" })).toHaveAttribute("id", "title");
    expect(container.querySelector(".katex")).toBeNull();
  });

  it("loads KaTeX for $ math and renders it", async () => {
    const { container } = await renderMarkdown("Area is $x^2$.");
    expect(container.querySelector(".katex")).not.toBeNull();
    expect(container.textContent).toContain("Area is");
  });

  it("loads KaTeX for ```math fences", async () => {
    const { container } = await renderMarkdown("```math\nx^2\n```");
    expect(container.querySelector(".katex-display")).not.toBeNull();
  });

  it("loads rehype-raw for inline HTML and renders the elements", async () => {
    const { container } = await renderMarkdown('<figure><figcaption>Caption</figcaption></figure>');
    expect(screen.getByText("Caption")).toBeInTheDocument();
    expect(container.querySelector("figure figcaption")).not.toBeNull();
  });

  it("highlights fenced code once Prism loads", async () => {
    const { container } = await renderMarkdown("```python\nprint(1)\n```");
    expect(container.querySelector(".token")).not.toBeNull();
    expect(container.textContent).toContain("print(1)");
  });
});
