// Boots the real app (fresh modules, fresh `st` and domCaches) against a stubbed fetch, and
// runs frames on demand. Network: a map from URL path to the envelope's `data` or an error
// status, or to a function returning one (for a backend whose answers change). The function
// gets the full URL (query included) and may return a promise, to hold an answer back.
import { vi } from "vitest";

type Reply = { data: unknown } | { status: number; message: string };

export type App = {
  stop: () => void;
  /** Runs frames and lets fetches/imports settle until the app is idle. */
  settle: () => Promise<void>;
  /** Runs the scheduled frame now, without letting fetches settle (to see loading states). */
  flush: () => void;
  fetched: string[];
  requests: { path: string; body: string | null }[]; // every fetch, with its POST body
};

// A function reply sees the request: its full URL (query included) and init (e.g. a POST
// body). It can answer differently each time, or later (a promise keeps the request in flight).
export async function bootApp(url: string, replies: Record<string, Reply | ((url: string, init: RequestInit | undefined) => Reply | Promise<Reply>)>): Promise<App> {
  document.body.innerHTML = '<div id="root"></div>';
  document.documentElement.removeAttribute("data-theme");
  history.replaceState(null, "", url);
  const fetched: string[] = [];
  const requests: App["requests"] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const path = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      fetched.push(path);
      requests.push({ path, body: typeof init?.body === "string" ? init.body : null });
      const entry = replies[path.split("?")[0] ?? path];
      if (entry === undefined) return Promise.resolve(new Response("{}", { status: 404 }));
      return Promise.resolve(typeof entry === "function" ? entry(path, init) : entry).then((reply) =>
        "data" in reply
          ? new Response(JSON.stringify({ data: reply.data, message: "", code: 200 }), { status: 200 })
          : new Response(JSON.stringify({ data: null, message: reply.message, code: reply.status }), { status: reply.status }),
      );
    }),
  );
  vi.resetModules();
  const { start } = await import("../app");
  const { flushRender } = await import("../loop");
  const stop = start();
  const settle = async () => {
    for (let i = 0; i < 6; i++) {
      flushRender();
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    flushRender();
  };
  await settle();
  return { stop, settle, flush: flushRender, fetched, requests };
}

export function click(node: Element): void {
  node.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, button: 0 }));
}

export function type(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

/** Elements matching `selector` whose text matches, among those the app currently shows. */
export function visible(selector: string): HTMLElement[] {
  const out: HTMLElement[] = [];
  for (const node of document.querySelectorAll<HTMLElement>(selector)) {
    let shown = node.isConnected;
    for (let el: HTMLElement | null = node; el !== null && shown; el = el.parentElement) {
      if (el.style.display === "none") shown = false;
    }
    if (shown) out.push(node);
  }
  return out;
}

export function link(name: RegExp | string): HTMLAnchorElement {
  const matches = visible("a").filter((a) => (typeof name === "string" ? a.textContent.trim() === name : name.test(a.textContent)));
  if (matches.length !== 1) throw new Error(`expected one link ${String(name)}, found ${matches.length}`);
  return matches[0] as HTMLAnchorElement;
}

export function heading(name: string): HTMLElement | null {
  return visible("h1, h2, h3").find((h) => h.textContent.trim() === name) ?? null;
}
