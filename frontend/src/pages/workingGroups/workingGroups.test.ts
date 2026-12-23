// Working Groups through the real app: every group as a tile under its section, links shown short.
import { afterEach, describe, expect, it } from "vitest";
import { bootApp, heading, link, visible, type App } from "../../tests/harness";
import { displayUrl } from "./workingGroups";

const me = { authenticated: false, user: { id: null, provider: null, identity: null, display_name: null, avatar_url: null, is_admin: false } };

let app: App | null = null;

afterEach(() => {
  app?.stop();
  app = null;
});

/** The tile names under the section heading `title`. */
function tilesUnder(title: string): string[] {
  const section = heading(title)!.closest("section")!;
  return [...section.querySelectorAll(".tile h3")].map((h) => h.textContent);
}

describe("displayUrl", () => {
  it("drops the scheme, www. and a trailing slash", () => {
    expect(displayUrl("https://github.com/pytorch/ao")).toBe("github.com/pytorch/ao");
    expect(displayUrl("https://gpu-mode.github.io/popcorn/")).toBe("gpu-mode.github.io/popcorn");
    expect(displayUrl("https://sitp.ai/")).toBe("sitp.ai");
    expect(displayUrl("http://www.example.com/a/b/?q=1")).toBe("example.com/a/b");
  });
});

describe("working groups", () => {
  it("omits active working groups when none exist and points to the microgrant program", async () => {
    app = await bootApp("/working-groups", { "/api/me": { data: me } });
    expect(heading("Working Groups")).not.toBeNull();
    expect(heading("Active working groups")).toBeNull();
    expect(tilesUnder("Customer support channels")).toEqual(["Reasoning-Gym", "torchao", "HQQ"]);
    expect(tilesUnder("Kernel DSL support channels")).toHaveLength(6);
    expect(tilesUnder("Past working groups")).toEqual([
      "Project Popcorn",
      "Robotics VLA",
      "Factorio Learning Environment",
      "PPC Course",
      "Teenygrad",
      "Triton Puzzles",
      "Triton-viz",
      "llm.c",
      "Liger",
      "Ring-Attention",
      "TCCL",
    ]);
    expect(heading("Past working groups")!.parentElement).toHaveTextContent("Past working groups11");
    expect(visible("aside")[0]).toHaveTextContent(/Start a new working group with the GPU MODE Microgrant Program/);
    expect(link("GPU MODE Microgrant Program")).toHaveAttribute("href", "/news/microgrants");
    expect(link("Apply here")).toHaveAttribute("href", "https://forms.gle/dQt16GnvxEzN21pG7");
    expect(link("Apply here")).toHaveAttribute("target", "_blank");
  });

  it("makes a tile with a link the link, labelled by its short host/path", async () => {
    app = await bootApp("/working-groups", { "/api/me": { data: me } });
    const torchao = link(/^torchao/);
    expect(torchao).toHaveAttribute("href", "https://github.com/pytorch/ao");
    expect(torchao).toHaveAttribute("target", "_blank");
    expect(torchao).toHaveTextContent(/github\.com\/pytorch\/ao$/);
    expect(torchao).not.toHaveTextContent("https://");
    // A group without a link is a plain tile.
    const robotics = heading("Robotics VLA")!.closest(".tile")!;
    expect(robotics.tagName).toBe("DIV");
  });
});
