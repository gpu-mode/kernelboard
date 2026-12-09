import { describe, expect, it } from "vitest";
import { newsExcerpt } from "./excerpt";

describe("newsExcerpt", () => {
  it("turns inline markdown into plain text", () => {
    expect(newsExcerpt("This is **markdown** with a [link](https://x.y), `cuda.compute` and _emphasis_.")).toBe(
      "This is markdown with a link, cuda.compute and emphasis.",
    );
  });

  it("keeps underscores inside identifiers", () => {
    expect(newsExcerpt("Try matmul_v2 and the __init__ hook.")).toBe("Try matmul_v2 and the init hook.");
    expect(newsExcerpt("Submit to `vectoradd_v2` today.")).toBe("Submit to vectoradd_v2 today.");
  });

  it("drops an 'Authors:' line before the first paragraph", () => {
    const markdown = "Authors: Mark Saroufim, Sai Surya Duvvuri\n\nWe're happy to announce a new kernel competition.";
    expect(newsExcerpt(markdown)).toBe("We're happy to announce a new kernel competition.");
  });

  it("drops emphasized 'by' bylines and a 'Click here' lead-in", () => {
    const markdown = [
      "*by Natalia Kokoromyti*",
      "",
      "Click [here](https://drive.google.com/file/d/1/view) to see the full submission.",
      "",
      "## Anatomy of a Reward Hack",
      "",
      "My kernel-writing AI agent was pushing hard.",
    ].join("\n");
    expect(newsExcerpt(markdown)).toBe("My kernel-writing AI agent was pushing hard.");
    expect(newsExcerpt("*By Nader Al Awar and Daniel Rodriguez*\n\nNVIDIA Engineers submitted solutions.")).toBe("NVIDIA Engineers submitted solutions.");
  });

  it("keeps a first sentence that merely starts with 'By' or mentions clicking", () => {
    expect(newsExcerpt("By the end of June we had 30K submissions.")).toBe("By the end of June we had 30K submissions.");
    expect(newsExcerpt("Intro.\n\nClick here to register.")).toBe("Intro. Click here to register.");
    expect(newsExcerpt("Intro.\n\nby the way, this stays.")).toBe("Intro. by the way, this stays.");
  });

  it("skips a leading quote with its attribution, images, headings and HTML", () => {
    const markdown = [
      "> *These teams achieved up to 1.5x AMDs internal performance baseline.*",
      " [*-Quote from AMD AI Dev Day*](https://www.amd.com/x)",
      "",
      "![blackwell.png](/static/images/blackwell.png)",
      "",
      "### 2025 retrospective",
      "",
      '<figure><img src="a.png"></figure>',
      "",
      "Following our first AMD kernel competition, GPU Mode has organized another.",
    ].join("\n");
    expect(newsExcerpt(markdown)).toBe("Following our first AMD kernel competition, GPU Mode has organized another.");
  });

  it("ignores fenced code, even with blank lines inside, and footnotes", () => {
    const markdown = ["Before[^1].", "", "```python", "x = 1", "", "Not prose.", "```", "", "After.", "", "[^1]: A note."].join("\n");
    expect(newsExcerpt(markdown)).toBe("Before. After.");
  });

  it("reads list items without their markers", () => {
    expect(newsExcerpt("Winners:\n\n- **QR:** alice\n- **eigh:** bob\n1. third")).toBe("Winners: QR: alice eigh: bob third");
  });

  it("cuts a long excerpt at a word boundary with an ellipsis", () => {
    const excerpt = newsExcerpt(`${"word ".repeat(100)}end.`);
    expect(excerpt.endsWith("word…")).toBe(true);
    expect(excerpt.length).toBeLessThanOrEqual(281);
  });

  it("is empty for a post with no prose", () => {
    expect(newsExcerpt("# Title\n\n![img](a.png)")).toBe("");
  });
});
