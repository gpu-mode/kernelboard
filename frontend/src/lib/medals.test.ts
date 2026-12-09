import { describe, it, expect } from "vitest";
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
