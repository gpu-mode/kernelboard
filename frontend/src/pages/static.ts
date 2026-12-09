// Pages without data or view state: the error pages.
// Tiny and stateless, so each is rebuilt whenever what it shows changes.
import { h } from "../dom";

type StaticDom = { root: HTMLDivElement; shown: string }; // shown: what root was built for

let errorDom: StaticDom | null = null; // cache lifetime: app (built on first use)

function describeError(code: 401 | 404 | 500): { title: string; description: string } {
  switch (code) {
    case 401:
      return { title: "Unauthorized", description: "You don't have access to this page." };
    case 404:
      return { title: "Page Not Found", description: "The page you're looking for doesn't exist." };
    case 500:
      return { title: "Internal Server Error", description: "Something went wrong on our side." };
  }
}

export function renderErrorPage(code: 401 | 404 | 500): HTMLElement {
  errorDom ??= { root: h("div", "error-page"), shown: "" };
  const key = String(code);
  if (errorDom.shown !== key) {
    const { title, description } = describeError(code);
    const root = errorDom.root;
    root.textContent = "";
    const text = h("div", "error-page-text");
    text.append(h("h1", "error-page-title", `${code}. ${title}`), h("p", "error-page-description", description));
    const img = h("img", "error-page-image");
    img.src = "/static/images/kernelbot-sad.png";
    img.alt = "Sad Bunny";
    root.append(text, img);
    errorDom.shown = key;
  }
  return errorDom.root;
}
