import { expect, test } from "vitest";
import { formatTrendTooltip } from "./formatTrendTooltip";

test("renders names and GPU types literally in HTML tooltips", () => {
  const name = "<img src=x onerror=\"alert(1)\"> & 'name'";
  const html = formatTrendTooltip({
    userName: name,
    gpuType: "<script>alert(2)</script>",
    time: 0,
    score: 0.001,
  });
  const document = new DOMParser().parseFromString(html, "text/html");
  expect(document.querySelector("strong")?.textContent).toBe(name);
  expect(document.querySelector("img, script")).toBeNull();
  expect(document.body.textContent).toContain("<script>alert(2)</script>");
  expect(document.body.textContent).toContain("Score: 1000.000μs");
});

test("labels a missing GPU type as Unknown", () => {
  const html = formatTrendTooltip({ userName: "a", gpuType: "", time: 0, score: 0 });
  expect(html).toContain("GPU Type: Unknown");
});
