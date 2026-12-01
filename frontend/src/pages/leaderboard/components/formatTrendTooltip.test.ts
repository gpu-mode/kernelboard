import { expect, test } from "vitest";
import { formatTrendTooltip } from "./formatTrendTooltip";

test.each([true, false])(
  "renders names literally in HTML tooltips (named=%s)",
  (named) => {
    const name = "<img src=x onerror=\"alert(1)\"> & 'name'";
    const html = formatTrendTooltip({
      value: [0, 0.001],
      data: {
        user_name: named ? name : null,
        gpu_type: "<script>alert(2)</script>",
      },
      seriesName: name,
    });
    const document = new DOMParser().parseFromString(html, "text/html");
    expect(document.querySelector("strong")?.textContent).toBe(name);
    expect(document.querySelector("img, script")).toBeNull();
    expect(document.body.textContent).toContain("<script>alert(2)</script>");
  },
);
