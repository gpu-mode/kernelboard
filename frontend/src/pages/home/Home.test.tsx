import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
import { ThemeProvider } from "@mui/material";
import { appTheme } from "../../components/common/styles/theme";
import Home from "./Home";
import * as apiHook from "../../lib/hooks/useApi";
import * as dateUtils from "../../lib/date/utils";
import { vi, expect, it, describe, beforeEach } from "vitest";

// Mock the API hook
vi.mock("../../lib/hooks/useApi");

// Mock react-syntax-highlighter to avoid ESM issues
vi.mock("react-syntax-highlighter", () => ({
  default: ({ children }: { children: string }) => <pre>{children}</pre>,
  Prism: ({ children }: { children: string }) => <pre>{children}</pre>,
}));

vi.mock("react-syntax-highlighter/dist/esm/styles/prism", () => ({
  vscDarkPlus: {},
}));

// Mock utility functions
vi.mock("../../lib/date/utils", () => ({
  getTimeLeft: vi.fn(() => "2 days 5 hours remaining"),
  isExpired: vi.fn(() => false),
  shouldHideTimeRemaining: vi.fn(() => false),
}));

vi.mock("../../lib/utils/ranking", () => ({
  formatMicroseconds: vi.fn(() => "123.000μs"),
}));

vi.mock("../../components/common/medal", () => ({
  getMedalIcon: vi.fn(() => null),
}));

const mockCall = vi.fn();

function RouterState({ historyControls }: { historyControls: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <>
      <output data-testid="current-location">
        {location.pathname}{location.search}
      </output>
      {historyControls && (
        <>
          <button onClick={() => navigate(-1)}>Test browser back</button>
          <button onClick={() => navigate(1)}>Test browser forward</button>
        </>
      )}
    </>
  );
}

const renderWithProviders = (
  component: React.ReactElement,
  route = "/home",
  historyControls = false,
) => {
  return render(
    <ThemeProvider theme={appTheme}>
      <MemoryRouter initialEntries={[route]}>
        {component}
        <RouterState historyControls={historyControls} />
      </MemoryRouter>
    </ThemeProvider>,
  );
};

describe("Home", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(dateUtils.isExpired).mockReset().mockReturnValue(false);
    vi.mocked(dateUtils.getTimeLeft)
      .mockReset()
      .mockReturnValue("2 days 5 hours remaining");
    vi.mocked(dateUtils.shouldHideTimeRemaining).mockReset().mockReturnValue(false);
  });

  it.each(["grayscale_v3", "competition_problem"])(
    "opens the CLI guide from %s without a browser submission picker",
    async (name) => {
      vi.mocked(apiHook.fetcherApiCallback).mockReturnValue({
        data: {
          leaderboards: [{
            id: 778,
            name,
            deadline: "2099-01-01",
            gpu_types: ["A100"],
            rankings: {},
          }],
        },
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      });
      const user = userEvent.setup();
      renderWithProviders(<Home />);

      expect(screen.queryByRole("button", { name: /submit via browser/i })).not.toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Make your first submission" }));
      const dialog = await screen.findByRole("dialog", { name: "Make your first submission" });
      expect(await within(dialog).findByRole("heading", { name: "3) Download a starter kernel" })).toBeInTheDocument();
      expect(dialog).toHaveTextContent("popcorn-cli submit --gpu A100 --leaderboard grayscale_v3 --mode leaderboard submission.py");
      expect(screen.queryByText("Select an active leaderboard")).not.toBeInTheDocument();
      expect(screen.getByTestId("current-location")).toHaveTextContent("/home");
      await user.click(within(dialog).getByRole("button", { name: "Close" }));
      expect(await screen.findByRole("button", { name: "Make your first submission" })).toBeVisible();
    },
  );

  it("shows loading state initially", () => {
    const mockHookReturn = {
      data: null,
      loading: true,
      hasLoaded: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
      mockHookReturn,
    );

    renderWithProviders(<Home />);

    // Page structure is visible during loading
    expect(screen.getByText("Leaderboards")).toBeInTheDocument();
    // Loading indicator is present
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  it("shows error message", () => {
    const mockHookReturn = {
      data: null,
      loading: false,
      hasLoaded: true,
      error: "Something went wrong",
      errorStatus: 500,
      call: mockCall,
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
      mockHookReturn,
    );

    renderWithProviders(<Home />);

    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
    expect(screen.getByText("Error (500)")).toBeInTheDocument();
  });

  it("shows error message without status", () => {
    const mockHookReturn = {
      data: null,
      loading: false,
      hasLoaded: true,
      error: "Network error",
      errorStatus: null,
      call: mockCall,
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
      mockHookReturn,
    );

    renderWithProviders(<Home />);

    expect(screen.getByText("Network error")).toBeInTheDocument();
    expect(screen.getByText("Error")).toBeInTheDocument();
  });

  it("shows leaderboards when data is loaded", () => {
    const mockData = {
      leaderboards: [
        {
          id: 1,
          name: "test-leaderboard",
          deadline: "2025-12-31T23:59:59Z",
          gpu_types: ["T4", "L4"],
          priority_gpu_type: "L4",
          top_users: [
            {
              rank: 1,
              score: 0.123,
              user_name: "alice",
            },
          ],
        },
      ],
      now: "2025-01-01T00:00:00Z",
    };

    const mockHookReturn = {
      data: mockData,
      loading: false,
      hasLoaded: true,
      error: null,
      errorStatus: null,
      call: mockCall,
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
      mockHookReturn,
    );

    renderWithProviders(<Home />);

    expect(screen.getByText("Leaderboards")).toBeInTheDocument();
    expect(screen.getByText("test-leaderboard")).toBeInTheDocument();
    expect(screen.getByText("T4, L4")).toBeInTheDocument();
    expect(screen.getByText("alice")).toBeInTheDocument();
  });

  it("shows no leaderboards message when empty", () => {
    const mockData = {
      leaderboards: [],
      now: "2025-01-01T00:00:00Z",
    };

    const mockHookReturn = {
      data: mockData,
      loading: false,
      hasLoaded: true,
      error: null,
      errorStatus: null,
      call: mockCall,
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
      mockHookReturn,
    );

    renderWithProviders(<Home />);

    expect(
      screen.getByText("No active leaderboards found."),
    ).toBeInTheDocument();
  });

  it("renders multiple leaderboards correctly", () => {
    const mockData = {
      leaderboards: [
        {
          id: 1,
          name: "first-leaderboard",
          deadline: "2025-12-31T23:59:59Z",
          gpu_types: ["T4"],
          priority_gpu_type: "T4",
          top_users: [
            {
              rank: 1,
              score: 0.123,
              user_name: "alice",
            },
          ],
        },
        {
          id: 2,
          name: "second-leaderboard",
          deadline: "2025-11-30T23:59:59Z",
          gpu_types: ["L4", "A100"],
          priority_gpu_type: "A100",
          top_users: [
            {
              rank: 1,
              score: 0.456,
              user_name: "bob",
            },
            {
              rank: 2,
              score: 0.789,
              user_name: "charlie",
            },
          ],
        },
      ],
      now: "2025-01-01T00:00:00Z",
    };

    const mockHookReturn = {
      data: mockData,
      loading: false,
      hasLoaded: true,
      error: null,
      errorStatus: null,
      call: mockCall,
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
      mockHookReturn,
    );

    renderWithProviders(<Home />);

    expect(screen.getByText("first-leaderboard")).toBeInTheDocument();
    expect(screen.getByText("second-leaderboard")).toBeInTheDocument();
    expect(screen.getAllByText("T4")).toHaveLength(2); // GPU types and chip
    expect(screen.getByText("L4, A100")).toBeInTheDocument();
    expect(screen.getByText("alice")).toBeInTheDocument();
    expect(screen.getByText("bob")).toBeInTheDocument();
    expect(screen.getByText("charlie")).toBeInTheDocument();
  });

  it("handles leaderboard with null top_users", () => {
    const mockData = {
      leaderboards: [
        {
          id: 1,
          name: "empty-leaderboard",
          deadline: "2025-12-31T23:59:59Z",
          gpu_types: ["T4"],
          priority_gpu_type: "T4",
          top_users: null,
        },
      ],
      now: "2025-01-01T00:00:00Z",
    };

    const mockHookReturn = {
      data: mockData,
      loading: false,
      hasLoaded: true,
      error: null,
      errorStatus: null,
      call: mockCall,
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
      mockHookReturn,
    );

    renderWithProviders(<Home />);

    expect(screen.getByText("empty-leaderboard")).toBeInTheDocument();
    expect(screen.getByText("T4")).toBeInTheDocument();
  });

  it("handles leaderboard with empty top_users array", () => {
    const mockData = {
      leaderboards: [
        {
          id: 1,
          name: "no-users-leaderboard",
          deadline: "2025-12-31T23:59:59Z",
          gpu_types: ["L4"],
          priority_gpu_type: "L4",
          top_users: [],
        },
      ],
      now: "2025-01-01T00:00:00Z",
    };

    const mockHookReturn = {
      data: mockData,
      loading: false,
      hasLoaded: true,
      error: null,
      errorStatus: null,
      call: mockCall,
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
      mockHookReturn,
    );

    renderWithProviders(<Home />);

    expect(screen.getByText("no-users-leaderboard")).toBeInTheDocument();
    expect(screen.getByText("L4")).toBeInTheDocument();
  });

  it("shows active private competitions in their own section before completed competitions", () => {
    vi.mocked(dateUtils.isExpired).mockImplementation((deadline: string | Date) => {
      if (deadline instanceof Date) return deadline.getTime() < Date.now();
      return deadline === "2024-01-01T00:00:00Z";
    });

    const mockData = {
      leaderboards: [
        {
          id: 1,
          name: "public-competition",
          visibility: "public",
          deadline: "2025-12-31T23:59:59Z",
          gpu_types: ["T4"],
          priority_gpu_type: "T4",
          top_users: null,
        },
        {
          id: 2,
          name: "private-competition",
          visibility: "closed",
          deadline: "2025-12-31T23:59:59Z",
          gpu_types: ["A100"],
          priority_gpu_type: "A100",
          top_users: null,
        },
        {
          id: 3,
          name: "expired-public-competition",
          visibility: "public",
          deadline: "2024-01-01T00:00:00Z",
          gpu_types: ["L4"],
          priority_gpu_type: "L4",
          top_users: null,
        },
      ],
      now: "2025-01-01T00:00:00Z",
    };

    const mockHookReturn = {
      data: mockData,
      loading: false,
      hasLoaded: true,
      error: null,
      errorStatus: null,
      call: mockCall,
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
      mockHookReturn,
    );

    renderWithProviders(<Home />);

    expect(screen.getByText("Active Competitions")).toBeInTheDocument();
    expect(screen.getByText("Private Competitions")).toBeInTheDocument();
    expect(screen.getByText("Completed Competitions")).toBeInTheDocument();
    expect(screen.getByText("private-competition")).toBeInTheDocument();

    const privateHeading = screen.getByText("Private Competitions");
    const closedHeading = screen.getByText("Completed Competitions");
    expect(
      Boolean(
        privateHeading.compareDocumentPosition(closedHeading) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
  });

  it("keeps expired private competitions reachable through completed groups", async () => {
    const user = userEvent.setup();
    vi.mocked(dateUtils.isExpired).mockImplementation((deadline: string | Date) => {
      if (deadline instanceof Date) return deadline.getTime() < Date.now();
      return deadline === "2024-01-01T00:00:00Z";
    });

    const mockData = {
      leaderboards: [
        {
          id: 1,
          name: "expired-private-competition",
          visibility: "closed",
          deadline: "2024-01-01T00:00:00Z",
          gpu_types: ["H100"],
          priority_gpu_type: "H100",
          top_users: null,
        },
      ],
      now: "2025-01-01T00:00:00Z",
    };

    const mockHookReturn = {
      data: mockData,
      loading: false,
      hasLoaded: true,
      error: null,
      errorStatus: null,
      call: mockCall,
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
      mockHookReturn,
    );

    renderWithProviders(<Home />);

    expect(screen.queryByText("Private Competitions")).not.toBeInTheDocument();
    expect(screen.getByText("Completed Competitions")).toBeInTheDocument();
    const groupLink = screen.getByRole("link");
    expect(groupLink.getAttribute("href")).toContain("competition=");
    await user.click(groupLink);
    expect(screen.getByRole("link", { name: /expired-private-competition/ }))
      .toHaveAttribute("href", "/leaderboard/1");
  });

  it.each(["v2", "v3"])("groups PMPP %s beginners and keeps expired v2 boards readable", async (version) => {
    const user = userEvent.setup();
    vi.mocked(dateUtils.isExpired).mockImplementation((deadline: string | Date) =>
      deadline === "2024-01-01T00:00:00Z",
    );

    const mockData = {
      leaderboards: [
        {
          id: 1,
          name: `grayscale_${version}`,
          deadline: "2027-12-31T23:59:59Z",
          gpu_types: ["T4"],
          priority_gpu_type: "T4",
          top_users: null,
        },
        {
          id: 2,
          name: `qr_${version}`,
          deadline: "2027-12-31T23:59:59Z",
          gpu_types: ["B200"],
          priority_gpu_type: "B200",
          top_users: null,
        },
        {
          id: 539,
          name: "histogram_v2",
          visibility: "public",
          deadline: "2024-01-01T00:00:00Z",
          gpu_types: ["A100"],
          priority_gpu_type: "A100",
          top_users: null,
        },
      ],
      now: "2025-01-01T00:00:00Z",
    };

    const mockHookReturn = {
      data: mockData,
      loading: false,
      hasLoaded: true,
      error: null,
      errorStatus: null,
      call: mockCall,
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
      mockHookReturn,
    );

    renderWithProviders(<Home />);

    const activeHeading = screen.getByText("Active Competitions");
    const gettingStartedHeading = screen.getByText("Getting Started");
    const qrTile = screen.getByText(`qr_${version}`);
    const grayscaleTile = screen.getByText(`grayscale_${version}`);
    const closedHeading = screen.getByText("Completed Competitions");
    const archiveGroup = screen.getByRole("link", { name: /PMPP.*v2/i });

    expect(
      Boolean(
        activeHeading.compareDocumentPosition(qrTile) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(
      Boolean(
        qrTile.compareDocumentPosition(gettingStartedHeading) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(
      Boolean(
        gettingStartedHeading.compareDocumentPosition(grayscaleTile) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(
      Boolean(
        grayscaleTile.compareDocumentPosition(closedHeading) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(
      Boolean(
        closedHeading.compareDocumentPosition(archiveGroup) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    ).toBe(true);
    expect(archiveGroup.getAttribute("href")).toContain("competition=pmpp-v2");
    expect(screen.queryByRole("link", { name: /^histogram_v2/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Private Competitions")).not.toBeInTheDocument();
    await user.click(archiveGroup);
    const archivedTile = screen.getByRole("link", { name: /histogram_v2/ });
    expect(archivedTile).toHaveAttribute("href", "/leaderboard/539");
    expect(archivedTile).toHaveTextContent("Ended");
  });

  describe("completed competition groups", () => {
    const endedDeadline = "2024-01-01T00:00:00Z";
    const activeDeadline = "2100-12-31T23:59:59Z";
    const board = (
      id: number,
      name: string,
      overrides: Partial<{
        deadline: string;
        visibility: string;
        gpu_types: string[];
        priority_gpu_type: string;
        top_users: { rank: number; score: number; user_name: string }[] | null;
      }> = {},
    ) => ({
      id,
      name,
      deadline: endedDeadline,
      visibility: "public",
      gpu_types: ["B200"],
      priority_gpu_type: "B200",
      top_users: null,
      ...overrides,
    });

    const showBoards = (leaderboards: ReturnType<typeof board>[]) => {
      vi.mocked(dateUtils.isExpired).mockImplementation(
        (deadline) => deadline === endedDeadline,
      );
      vi.mocked(apiHook.fetcherApiCallback).mockReturnValue({
        data: { leaderboards, now: "2025-01-01T00:00:00Z" },
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      });
    };

    const currentUrl = () => {
      // RouterState renders an <output>, whose `value` is its text as a plain
      // string (unlike `textContent`, typed nullable on some DOM lib versions).
      const output = screen.getByTestId("current-location");
      if (!(output instanceof HTMLOutputElement)) {
        throw new Error("current-location should be an <output>");
      }
      return new URL(output.value, "https://www.gpumode.com");
    };

    it("buckets completed boards by competition instead of showing individual cards", () => {
      showBoards([
        board(539, "histogram_v2"),
        board(542, "sort_v2"),
        board(603, "vectoradd_v3"),
      ]);
      renderWithProviders(<Home />);

      expect(screen.getByRole("heading", { name: "Completed Competitions" }))
        .toBeInTheDocument();
      const v2 = screen.getByRole("link", { name: /PMPP.*v2/i });
      const v3 = screen.getByRole("link", { name: /PMPP.*v3/i });
      expect(v2).toHaveTextContent(/2 leaderboards/i);
      expect(v3).toHaveTextContent(/1 leaderboard/i);
      expect(v2.getAttribute("href")).toContain("competition=pmpp-v2");
      expect(v3.getAttribute("href")).toContain("competition=pmpp-v3");
      expect(screen.getAllByRole("link")).toHaveLength(2);
      expect(screen.queryByRole("link", { name: /^histogram_v2/ })).not.toBeInTheDocument();
    });

    it("opens usual cards and supports browser history and explicit back while preserving query flags", async () => {
      const user = userEvent.setup();
      showBoards([
        board(539, "histogram_v2", {
          gpu_types: ["A100", "B200"],
          top_users: [{ rank: 1, score: 0.001, user_name: "archive winner" }],
        }),
        board(542, "sort_v2"),
        board(603, "vectoradd_v3"),
      ]);
      renderWithProviders(<Home />, "/home?use_beta&force_refresh", true);

      const group = screen.getByRole("link", { name: /PMPP.*v2/i });
      const target = new URL(group.getAttribute("href")!, "https://www.gpumode.com");
      expect(target.searchParams.get("competition")).toBe("pmpp-v2");
      expect(target.searchParams.has("use_beta")).toBe(true);
      expect(target.searchParams.has("force_refresh")).toBe(true);
      await user.click(group);

      expect(currentUrl().searchParams.get("competition")).toBe("pmpp-v2");
      expect(screen.getByRole("heading", { name: "PMPP v2 Practice Problems" }))
        .toBeInTheDocument();
      expect(screen.getByText(/2 leaderboards/i)).toBeInTheDocument();
      const histogram = screen.getByRole("link", { name: /histogram_v2/ });
      expect(histogram).toHaveAttribute("href", "/leaderboard/539");
      expect(histogram).toHaveTextContent("Ended");
      expect(within(histogram).getByText("A100, B200")).toBeInTheDocument();
      expect(within(histogram).getByText("archive winner")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /sort_v2/ })).toHaveAttribute("href", "/leaderboard/542");
      expect(screen.queryByRole("link", { name: /vectoradd_v3/ })).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Test browser back" }));
      expect(currentUrl().searchParams.has("competition")).toBe(false);
      expect(screen.getByRole("heading", { name: "Completed Competitions" })).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Test browser forward" }));
      expect(screen.getByRole("link", { name: /histogram_v2/ })).toBeInTheDocument();

      const back = screen.getByRole("link", { name: "All completed competitions" });
      const backUrl = new URL(back.getAttribute("href")!, "https://www.gpumode.com");
      expect(backUrl.pathname).toBe("/home");
      expect(backUrl.searchParams.has("competition")).toBe(false);
      expect(backUrl.searchParams.has("use_beta")).toBe(true);
      expect(backUrl.searchParams.has("force_refresh")).toBe(true);
      expect(backUrl.hash).toBe("#completed-competitions");
      await user.click(back);
      expect(screen.getByRole("heading", { name: "Completed Competitions" })).toBeInTheDocument();
    });

    it("opens a bookmarked competition with every card even when a search term is retained", async () => {
      const user = userEvent.setup();
      showBoards([board(539, "histogram_v2"), board(542, "sort_v2"), board(603, "vectoradd_v3")]);
      renderWithProviders(<Home />, "/home?competition=pmpp-v2&archive_search=sort_v2&use_beta");

      expect(screen.getByRole("heading", { name: "PMPP v2 Practice Problems" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /histogram_v2/ })).toHaveAttribute("href", "/leaderboard/539");
      expect(screen.getByRole("link", { name: /sort_v2/ })).toHaveAttribute("href", "/leaderboard/542");
      await user.click(screen.getByRole("link", { name: "All completed competitions" }));
      expect(currentUrl().searchParams.get("archive_search")).toBe("sort_v2");
      expect(currentUrl().searchParams.has("use_beta")).toBe(true);
      expect(screen.getByRole("textbox", { name: "Search completed competitions" })).toHaveValue("sort_v2");
      expect(screen.queryByRole("link", { name: /PMPP.*v3/i })).not.toBeInTheDocument();
    });

    it("searches competition titles and problem names, preserves search links, and shows empty results", async () => {
      const user = userEvent.setup();
      showBoards([board(539, "histogram_v2"), board(542, "sort_v2"), board(603, "vectoradd_v3")]);
      renderWithProviders(<Home />, "/home?use_beta");
      const search = screen.getByRole("textbox", { name: "Search completed competitions" });

      await user.type(search, "PMPP v2");
      expect(screen.getByRole("link", { name: /PMPP.*v2/i })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /PMPP.*v3/i })).not.toBeInTheDocument();
      expect(currentUrl().searchParams.get("archive_search")).toBe("PMPP v2");
      expect(currentUrl().searchParams.has("use_beta")).toBe(true);

      await user.clear(search);
      await user.type(search, "SORT_V2");
      const group = screen.getByRole("link", { name: /PMPP.*v2/i });
      expect(group).toHaveTextContent(/2 leaderboards/i);
      expect(screen.queryByRole("link", { name: /PMPP.*v3/i })).not.toBeInTheDocument();
      expect(new URL(group.getAttribute("href")!, "https://www.gpumode.com").searchParams.get("archive_search"))
        .toBe("SORT_V2");

      await user.clear(search);
      await user.type(search, "no-such-competition");
      expect(screen.getByText("No completed competitions match your search.")).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /PMPP/i })).not.toBeInTheDocument();
      await user.clear(search);
      expect(screen.getByRole("link", { name: /PMPP.*v2/i })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /PMPP.*v3/i })).toBeInTheDocument();
    });

    it("counts only ended members while active beginners and private boards keep their sections", async () => {
      const user = userEvent.setup();
      showBoards([
        board(539, "histogram_v2"),
        board(538, "grayscale_v2", { deadline: activeDeadline }),
        board(603, "vectoradd_v3", { deadline: activeDeadline }),
        board(700, "active-public", { deadline: activeDeadline }),
        board(701, "active-private", { deadline: activeDeadline, visibility: "closed" }),
      ]);
      renderWithProviders(<Home />);

      for (const heading of ["Active Competitions", "Getting Started", "Private Competitions", "Completed Competitions"]) {
        expect(screen.getByRole("heading", { name: heading })).toBeInTheDocument();
      }
      expect(screen.getByRole("link", { name: /grayscale_v2/ })).toHaveAttribute("href", "/leaderboard/538");
      expect(screen.getByRole("link", { name: /vectoradd_v3/ })).toHaveAttribute("href", "/leaderboard/603");
      const group = screen.getByRole("link", { name: /PMPP.*v2/i });
      expect(group).toHaveTextContent(/1 leaderboard/i);
      expect(screen.queryByRole("link", { name: /PMPP.*v3/i })).not.toBeInTheDocument();
      await user.click(group);
      expect(screen.getByRole("link", { name: /histogram_v2/ })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /grayscale_v2/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /vectoradd_v3/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Active Competitions" })).not.toBeInTheDocument();
    });

    it("keeps an unmapped completed board reachable through a fallback group", async () => {
      const user = userEvent.setup();
      showBoards([board(789, "unmapped-lab-challenge")]);
      renderWithProviders(<Home />);

      const fallback = screen.getByRole("link");
      expect(fallback).toHaveTextContent(/1 leaderboard/i);
      expect(fallback.getAttribute("href")).toContain("competition=");
      await user.click(fallback);
      expect(screen.getByRole("link", { name: /unmapped-lab-challenge/ }))
        .toHaveAttribute("href", "/leaderboard/789");
    });

    it("shows a return path for an unknown competition instead of unrelated boards", async () => {
      const user = userEvent.setup();
      showBoards([board(539, "histogram_v2")]);
      renderWithProviders(<Home />, "/home?competition=unknown&use_beta");

      expect(screen.getByRole("heading", { name: "Competition not found" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /histogram_v2/ })).not.toBeInTheDocument();
      await user.click(screen.getByRole("link", { name: "All completed competitions" }));
      expect(currentUrl().searchParams.has("competition")).toBe(false);
      expect(currentUrl().searchParams.has("use_beta")).toBe(true);
      expect(screen.getByRole("link", { name: /PMPP.*v2/i })).toBeInTheDocument();
    });

    it.each(["loading", "error"])("does not report unknown competition while summaries are %s", (state) => {
      vi.mocked(apiHook.fetcherApiCallback).mockReturnValue({
        data: null,
        loading: state === "loading",
        hasLoaded: state !== "loading",
        error: state === "error" ? "Archive unavailable" : null,
        errorStatus: state === "error" ? 503 : null,
        call: mockCall,
      });
      renderWithProviders(<Home />, "/home?competition=unknown");

      expect(screen.queryByText("Competition not found")).not.toBeInTheDocument();
      if (state === "loading") {
        expect(screen.getByRole("progressbar")).toBeInTheDocument();
      } else {
        expect(screen.getByText("Archive unavailable")).toBeInTheDocument();
      }
    });

    it("omits completed groups when every leaderboard is still active", () => {
      showBoards([board(603, "vectoradd_v3", { deadline: activeDeadline })]);
      renderWithProviders(<Home />);
      expect(screen.getByRole("heading", { name: "Getting Started" })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Completed Competitions" })).not.toBeInTheDocument();
      expect(screen.queryByRole("textbox", { name: "Search completed competitions" })).not.toBeInTheDocument();
    });
  });

  describe("LeaderboardTile functionality", () => {
    it("displays time left correctly", () => {
      const mockData = {
        leaderboards: [
          {
            id: 1,
            name: "test-leaderboard",
            deadline: "2025-12-31T23:59:59Z",
            gpu_types: ["T4"],
            priority_gpu_type: "T4",
            top_users: [
              {
                rank: 1,
                score: 0.123,
                user_name: "alice",
              },
            ],
          },
        ],
        now: "2025-01-01T00:00:00Z",
      };

      const mockHookReturn = {
        data: mockData,
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      };

      (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
        mockHookReturn,
      );

      renderWithProviders(<Home />);

      expect(screen.getByText("2 days 5 hours remaining")).toBeInTheDocument();
    });

    it("hides time left for effectively always-open leaderboards", () => {
      vi.mocked(dateUtils.shouldHideTimeRemaining).mockReturnValue(true);

      const mockData = {
        leaderboards: [
          {
            id: 1,
            name: "grayscale_v2",
            deadline: "2027-12-31T23:59:59Z",
            gpu_types: ["T4"],
            priority_gpu_type: "T4",
            top_users: [
              {
                rank: 1,
                score: 0.123,
                user_name: "alice",
              },
            ],
          },
        ],
        now: "2025-01-01T00:00:00Z",
      };

      const mockHookReturn = {
        data: mockData,
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      };

      (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
        mockHookReturn,
      );

      renderWithProviders(<Home />);

      expect(
        screen.queryByText("2 days 5 hours remaining"),
      ).not.toBeInTheDocument();
    });

    it("formats scores correctly", () => {
      const mockData = {
        leaderboards: [
          {
            id: 1,
            name: "test-leaderboard",
            deadline: "2025-12-31T23:59:59Z",
            gpu_types: ["T4"],
            priority_gpu_type: "T4",
            top_users: [
              {
                rank: 1,
                score: 0.123,
                user_name: "alice",
              },
            ],
          },
        ],
        now: "2025-01-01T00:00:00Z",
      };

      const mockHookReturn = {
        data: mockData,
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      };

      (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
        mockHookReturn,
      );

      renderWithProviders(<Home />);

      expect(screen.getByText("123.000μs")).toBeInTheDocument();
    });

    it("displays multiple users correctly", () => {
      const mockData = {
        leaderboards: [
          {
            id: 1,
            name: "test-leaderboard",
            deadline: "2025-12-31T23:59:59Z",
            gpu_types: ["T4"],
            priority_gpu_type: "T4",
            top_users: [
              {
                rank: 1,
                score: 0.123,
                user_name: "alice",
              },
              {
                rank: 2,
                score: 0.456,
                user_name: "bob",
              },
              {
                rank: 3,
                score: 0.789,
                user_name: "charlie",
              },
            ],
          },
        ],
        now: "2025-01-01T00:00:00Z",
      };

      const mockHookReturn = {
        data: mockData,
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      };

      (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
        mockHookReturn,
      );

      renderWithProviders(<Home />);

      expect(screen.getByText("alice")).toBeInTheDocument();
      expect(screen.getByText("bob")).toBeInTheDocument();
      expect(screen.getByText("charlie")).toBeInTheDocument();
    });

    it("creates correct navigation links", () => {
      const mockData = {
        leaderboards: [
          {
            id: 42,
            name: "test-leaderboard",
            deadline: "2025-12-31T23:59:59Z",
            gpu_types: ["T4"],
            priority_gpu_type: "T4",
            top_users: [
              {
                rank: 1,
                score: 0.123,
                user_name: "alice",
              },
            ],
          },
        ],
        now: "2025-01-01T00:00:00Z",
      };

      const mockHookReturn = {
        data: mockData,
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      };

      (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
        mockHookReturn,
      );

      renderWithProviders(<Home />);

      const link = screen.getByRole("link", { name: /test-leaderboard/i });
      expect(link).toHaveAttribute("href", "/leaderboard/42");
    });

    it("displays priority GPU type chip when top users exist", () => {
      const mockData = {
        leaderboards: [
          {
            id: 1,
            name: "test-leaderboard",
            deadline: "2025-12-31T23:59:59Z",
            gpu_types: ["T4", "L4"],
            priority_gpu_type: "L4",
            top_users: [
              {
                rank: 1,
                score: 0.123,
                user_name: "alice",
              },
            ],
          },
        ],
        now: "2025-01-01T00:00:00Z",
      };

      const mockHookReturn = {
        data: mockData,
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      };

      (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
        mockHookReturn,
      );

      renderWithProviders(<Home />);

      // Should show both GPU types list and priority GPU type chip
      expect(screen.getByText("T4, L4")).toBeInTheDocument();
      expect(screen.getAllByText("L4")).toHaveLength(1); // Only in GPU types list
    });

    it("handles user names with special characters", () => {
      const mockData = {
        leaderboards: [
          {
            id: 1,
            name: "test-leaderboard",
            deadline: "2025-12-31T23:59:59Z",
            gpu_types: ["T4"],
            priority_gpu_type: "T4",
            top_users: [
              {
                rank: 1,
                score: 0.123,
                user_name: "user@example.com",
              },
              {
                rank: 2,
                score: 0.456,
                user_name: "user-with-dashes",
              },
              {
                rank: 3,
                score: 0.789,
                user_name: "user_with_underscores",
              },
            ],
          },
        ],
        now: "2025-01-01T00:00:00Z",
      };

      const mockHookReturn = {
        data: mockData,
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      };

      (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
        mockHookReturn,
      );

      renderWithProviders(<Home />);

      expect(screen.getByText("user@example.com")).toBeInTheDocument();
      expect(screen.getByText("user-with-dashes")).toBeInTheDocument();
      expect(screen.getByText("user_with_underscores")).toBeInTheDocument();
    });

    it("handles empty user name gracefully", () => {
      const mockData = {
        leaderboards: [
          {
            id: 1,
            name: "test-leaderboard",
            deadline: "2025-12-31T23:59:59Z",
            gpu_types: ["T4"],
            priority_gpu_type: "T4",
            top_users: [
              {
                rank: 1,
                score: 0.123,
                user_name: "",
              },
            ],
          },
        ],
        now: "2025-01-01T00:00:00Z",
      };

      const mockHookReturn = {
        data: mockData,
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      };

      (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
        mockHookReturn,
      );

      renderWithProviders(<Home />);

      // Should render the leaderboard even with empty user name
      expect(screen.getByText("test-leaderboard")).toBeInTheDocument();
      expect(screen.getAllByText("T4")).toHaveLength(2); // GPU types and chip
      // Verify that the user score appears even though the username is empty
      expect(screen.getByText("123.000μs")).toBeInTheDocument();
    });

    it("handles single GPU type correctly", () => {
      const mockData = {
        leaderboards: [
          {
            id: 1,
            name: "single-gpu-leaderboard",
            deadline: "2025-12-31T23:59:59Z",
            gpu_types: ["A100"],
            priority_gpu_type: "A100",
            top_users: [
              {
                rank: 1,
                score: 0.123,
                user_name: "alice",
              },
            ],
          },
        ],
        now: "2025-01-01T00:00:00Z",
      };

      const mockHookReturn = {
        data: mockData,
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      };

      (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
        mockHookReturn,
      );

      renderWithProviders(<Home />);

      expect(screen.getByText("single-gpu-leaderboard")).toBeInTheDocument();
      expect(screen.getAllByText("A100")).toHaveLength(2); // One in GPU types, one in chip
    });

    it("handles multiple GPU types correctly", () => {
      const mockData = {
        leaderboards: [
          {
            id: 1,
            name: "multi-gpu-leaderboard",
            deadline: "2025-12-31T23:59:59Z",
            gpu_types: ["T4", "L4", "A100", "H100"],
            priority_gpu_type: "H100",
            top_users: [
              {
                rank: 1,
                score: 0.123,
                user_name: "alice",
              },
            ],
          },
        ],
        now: "2025-01-01T00:00:00Z",
      };

      const mockHookReturn = {
        data: mockData,
        loading: false,
        hasLoaded: true,
        error: null,
        errorStatus: null,
        call: mockCall,
      };

      (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue(
        mockHookReturn,
      );

      renderWithProviders(<Home />);

      expect(screen.getByText("multi-gpu-leaderboard")).toBeInTheDocument();
      expect(screen.getByText("T4, L4, A100, H100")).toBeInTheDocument();
      expect(screen.getByText("H100")).toBeInTheDocument(); // Priority GPU chip
    });
  });
});
