import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import News from "./News";
import { APIError, fetchAllNews, type NewsPost } from "../../api/api";

vi.mock("../../api/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/api")>()),
  fetchAllNews: vi.fn(),
}));

const posts: NewsPost[] = [
  {
    id: "news-1",
    title: "Title One",
    date: "2025-07-10",
    category: "Category A",
    markdown: "This is **markdown** content one.",
  },
  {
    id: "news-2",
    title: "Title Two",
    date: "2025-07-09",
    category: "Category B",
    markdown: [
      "Intro with a [link](https://example.com) and ![a chart](chart.png).",
      "",
      "## Second Section",
      "",
      "Details down here.",
    ].join("\n"),
  },
];

function CurrentLocation() {
  const { pathname, hash } = useLocation();
  return (
    <output data-testid="current-location">
      {pathname}
      {hash}
    </output>
  );
}

function renderNews(url: string) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/news" element={<News />} />
        <Route path="/news/:slug" element={<News />} />
      </Routes>
      <CurrentLocation />
    </MemoryRouter>,
  );
}

const location = () => screen.getByTestId("current-location");

// jsdom doesn't implement scrolling. Record which elements were scrolled to.
const scrollIntoView = vi.fn<(this: Element, arg?: boolean | ScrollIntoViewOptions) => void>();

beforeEach(() => {
  vi.mocked(fetchAllNews).mockReset();
  scrollIntoView.mockClear();
  Element.prototype.scrollIntoView = scrollIntoView;
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("News", () => {
  it("shows the loading spinner until the posts arrive", async () => {
    let resolve: (value: NewsPost[]) => void = () => {};
    vi.mocked(fetchAllNews).mockReturnValue(
      new Promise((r) => {
        resolve = r;
      }),
    );
    renderNews("/news/news-1");

    expect(screen.getByRole("progressbar")).toBeInTheDocument();
    expect(screen.queryByText(/post not found/i)).not.toBeInTheDocument();

    resolve(posts);
    expect(
      await screen.findByRole("heading", { level: 1, name: "Title One" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("shows the fetch error", async () => {
    // 503 has no redirect in useApi's map, so the page shows the error inline.
    vi.mocked(fetchAllNews).mockRejectedValue(
      new APIError("Something went wrong", 503),
    );
    renderNews("/news");

    expect(await screen.findByText(/something went wrong/i)).toBeInTheDocument();
    expect(screen.getByText(/503/)).toBeInTheDocument();
  });

  it("renders one card per post with title, date and a plain-text excerpt", async () => {
    vi.mocked(fetchAllNews).mockResolvedValue(posts);
    renderNews("/news");

    expect(await screen.findByText("News and Announcements")).toBeInTheDocument();
    const cards = screen.getAllByRole("link");
    expect(cards).toHaveLength(2);

    const [first, second] = cards;
    expect(first).toHaveAttribute("href", "/news/news-1");
    expect(first).toHaveTextContent("Title One");
    expect(first).toHaveTextContent("2025-07-10");
    expect(first).toHaveTextContent("This is markdown content one.");

    expect(second).toHaveAttribute("href", "/news/news-2");
    // Link text kept, image dropped, heading markers stripped.
    expect(second).toHaveTextContent(
      "Intro with a link and . Second Section Details down here.",
    );
  });

  it("navigates from a card to the post and back to the index", async () => {
    const user = userEvent.setup();
    vi.mocked(fetchAllNews).mockResolvedValue(posts);
    renderNews("/news");

    await user.click(await screen.findByRole("link", { name: /Title Two/ }));

    expect(location()).toHaveTextContent("/news/news-2");
    expect(
      screen.getByRole("heading", { level: 1, name: "Title Two" }),
    ).toBeInTheDocument();
    expect(screen.getByText("2025-07-09")).toBeInTheDocument();
    // Lazy markdown renderer resolves and renders the body.
    expect(
      await screen.findByRole("heading", { level: 2, name: "Second Section" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Title One")).not.toBeInTheDocument();

    await user.click(screen.getByRole("link", { name: /back to all posts/i }));
    expect(location()).toHaveTextContent("/news");
    expect(screen.getAllByRole("link", { name: /Title/ })).toHaveLength(2);
  });

  it("shows a 404 for an unknown slug", async () => {
    vi.mocked(fetchAllNews).mockResolvedValue(posts);
    renderNews("/news/does-not-exist");

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(/post not found/i)).toBeInTheDocument();
    expect(within(alert).getByText(/404/)).toBeInTheDocument();
  });

  it("scrolls to the hash target once the lazy markdown has rendered it", async () => {
    vi.mocked(fetchAllNews).mockResolvedValue(posts);
    renderNews("/news/news-2#second-section");

    const heading = await screen.findByRole("heading", {
      level: 2,
      name: "Second Section",
    });
    expect(heading).toHaveAttribute("id", "second-section");
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
    expect(scrollIntoView.mock.contexts[0]).toBe(heading);
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: "smooth" });
  });

  it("does not keep polling for a hash target that is not in the post", async () => {
    vi.mocked(fetchAllNews).mockResolvedValue(posts);
    renderNews("/news/news-2#late-anchor");

    expect(
      await screen.findByRole("heading", { level: 2, name: "Second Section" }),
    ).toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();

    // The markdown has rendered, so the lookup is done. An element that shows
    // up afterwards must not be scrolled to: only a lingering poll would.
    const late = document.createElement("div");
    late.id = "late-anchor";
    document.body.append(late);
    await new Promise((r) => setTimeout(r, 250));
    expect(scrollIntoView).not.toHaveBeenCalled();
    late.remove();
  });
});
