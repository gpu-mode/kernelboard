import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchAllNews, fetchCodes } from "./api";

function envelope(data: unknown): Response {
  return new Response(JSON.stringify({ data, message: "", code: 200 }), { status: 200 });
}

afterEach(() => {
  delete window.__kbPrefetch;
  vi.unstubAllGlobals();
});

describe("boot prefetch adoption", () => {
  it("adopts the prefetched response once, then fetches fresh", async () => {
    window.__kbPrefetch = new Map([["/api/news", Promise.resolve(envelope(["prefetched"]))]]);
    const fetchMock = vi.fn(() => Promise.resolve(envelope(["fresh"])));
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchAllNews()).toEqual(["prefetched"]);
    expect(fetchMock).not.toHaveBeenCalled();

    expect(await fetchAllNews()).toEqual(["fresh"]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("never adopts for requests with an init (method, headers, body)", async () => {
    const prefetched = Promise.resolve(envelope({ results: [] }));
    window.__kbPrefetch = new Map([["/api/codes", prefetched]]);
    const fetchMock = vi.fn(() => Promise.resolve(envelope({ results: ["posted"] })));
    vi.stubGlobal("fetch", fetchMock);

    expect(await fetchCodes(1, [2])).toEqual({ results: ["posted"] });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(window.__kbPrefetch.get("/api/codes")).toBe(prefetched);
  });

  it("surfaces a prefetched error status like a normal fetch", async () => {
    window.__kbPrefetch = new Map([
      ["/api/news", Promise.resolve(new Response(JSON.stringify({ message: "boom" }), { status: 500 }))],
    ]);
    vi.stubGlobal("fetch", vi.fn());

    await expect(fetchAllNews()).rejects.toMatchObject({ status: 500, message: "Failed to fetch news contents: boom" });
  });
});
