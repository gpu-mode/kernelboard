import { render, screen } from "@testing-library/react";
import { ThemeProvider } from "@mui/material";
import { describe, it, expect } from "vitest";
import { appTheme } from "./styles/theme";
import { RankBadge } from "./medal";
import { getMedal, getMedalIcon } from "./medals";

describe("getMedal", () => {
  it("names the podium medals", () => {
    expect(getMedal(1)?.label).toBe("Gold medal");
    expect(getMedal(2)?.label).toBe("Silver medal");
    expect(getMedal(3)?.label).toBe("Bronze medal");
  });

  it("returns null outside the podium", () => {
    for (const rank of [0, 4, 10, -1, 1000, 1.5, 2.9, 3.1]) {
      expect(getMedal(rank)).toBeNull();
    }
  });
});

describe("getMedalIcon", () => {
  it("returns the podium emoji", () => {
    expect(getMedalIcon(1)).toBe("🥇");
    expect(getMedalIcon(2)).toBe("🥈");
    expect(getMedalIcon(3)).toBe("🥉");
  });

  it("returns null outside the podium", () => {
    for (const rank of [0, 4, 10, -1, 1000, 1.5, 2.9, 3.1, 4.5]) {
      expect(getMedalIcon(rank)).toBeNull();
    }
  });
});

describe("RankBadge", () => {
  const renderBadge = (rank: number) =>
    render(
      <ThemeProvider theme={appTheme}>
        <RankBadge rank={rank} />
      </ThemeProvider>,
    );

  it("shows the rank and labels podium medals", () => {
    renderBadge(1);
    expect(screen.getByTitle("Gold medal")).toHaveTextContent("1");
  });

  it("shows a plain rank below the podium", () => {
    const { container } = renderBadge(7);
    expect(container).toHaveTextContent("7");
    expect(container.querySelector("[title]")).toBeNull();
  });
});
