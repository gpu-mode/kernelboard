import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { vi, expect, it, describe, beforeEach, afterEach } from "vitest";
import Leaderboard from "./Leaderboard";
import { LeaderboardEditorRedirect } from "../../App";
import { fetchUserSubmissions } from "../../api/api";
import * as apiHook from "../../lib/hooks/useApi";
import { renderWithRouter } from "../../tests/test-utils";

// --- Mocks ---
vi.mock("../../lib/hooks/useApi", () => ({
  fetcherApiCallback: vi.fn(),
}));

vi.mock("./components/UserTrendChart", () => ({
  default: () => <div data-testid="user-trend-chart" />,
}));

// Mutable auth state for mocking useAuthStore per test
type AuthState = {
  me: null | { authenticated: boolean; user?: { identity?: string } };
};
let currentAuth: AuthState = { me: null };

vi.mock("../../lib/store/authStore", () => {
  return {
    // Simulate Zustand's selector pattern
    useAuthStore: (selector: (state: { me: AuthState["me"] }) => unknown) =>
      selector({
        me: currentAuth.me,
      }),
  };
});

// --- Shared fixtures ---
const mockDeadline = "2025-06-29T17:00:00-07:00";
const mockExpiredDeadline = "2024-01-29T12:00:00-02:00";
const mockDescription = "Implement a 2D the given specifications";
const mockReference = "import torch";
const mockStarter = "def custom_kernel(data):\n    return data";
const mockName = "test-game";

function RouteLocation() {
  const location = useLocation();
  return <output data-testid="route-location">{location.pathname}{location.search}</output>;
}

function renderLeaderboard(route = "/leaderboard/42") {
  return render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route path="/leaderboard/:id" element={<Leaderboard />} />
        <Route path="/leaderboard/:id/editor" element={<LeaderboardEditorRedirect />} />
      </Routes>
      <RouteLocation />
    </MemoryRouter>,
  );
}

describe("Leaderboard", () => {
  const mockCall = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2025-01-01T00:00:00Z")); // freeze "now"
    currentAuth = { me: null }; // default: not authed
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // -------------------- Basic rendering --------------------

  it("renders name, description, gpu types; rankings visible on Rankings tab; starter code visible after switching to Starter Code tab", () => {
    const mockData = {
      deadline: mockDeadline,
      description: mockDescription,
      name: mockName,
      reference: mockReference,
      starter: mockStarter,
      gpu_types: ["T1", "T2"],
      rankings: {
        T1: [
          {
            file_name: "test.py",
            prev_score: 0.1,
            rank: 1,
            score: 3.25,
            user_name: "user1",
          },
        ],
        T2: [
          {
            file_name: "test2.py",
            prev_score: 0.1,
            rank: 1,
            score: 3.25,
            user_name: "user2",
          },
        ],
      },
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderWithRouter(<Leaderboard />);

    // Header + description are outside tabs
    expect(screen.getByText(mockName)).toBeInTheDocument();
    expect(screen.getByText(/Description/i)).toBeInTheDocument();
    expect(screen.getByText(mockDescription)).toBeInTheDocument();

    // Tabs exist
    const rankingsTab = screen.getByRole("tab", { name: /Rankings/i });
    const referenceTab = screen.getByRole("tab", { name: /Starter Code/i });
    const submissionTab = screen.getByRole("tab", { name: "Submission History" });
    expect(rankingsTab).toBeInTheDocument();
    expect(referenceTab).toBeInTheDocument();
    expect(submissionTab).toBeInTheDocument();

    // Default is Rankings tab -> rankings content visible
    expect(screen.getByText(/user1/)).toBeInTheDocument();
    expect(screen.getByText(/user2/)).toBeInTheDocument();

    // Switch to Starter Code tab before asserting its content
    fireEvent.click(referenceTab);
    expect(screen.getByText(/Starter Submission/i)).toBeInTheDocument();
    expect(screen.getByText(/custom_kernel/)).toBeInTheDocument();
  });

  it("does not show application validation status in rankings", () => {
    const mockData = {
      deadline: mockDeadline,
      description: mockDescription,
      name: mockName,
      reference: mockReference,
      starter: mockStarter,
      gpu_types: ["B200"],
      rankings: {
        B200: [
          {
            file_name: "fast.py",
            prev_score: 0,
            rank: 1,
            score: 3.25,
            user_name: "stable-user",
            submission_id: 101,
            validation_status: "completed",
            validation_shapes_passed: 8,
            validation_shapes_total: 8,
            validation_fully_validated: true,
            validation_geomean_speedup: 1.4,
            validation_contract_version: "v1",
          },
          {
            file_name: "partial.py",
            prev_score: 0.1,
            rank: 2,
            score: 3.5,
            user_name: "partial-user",
            submission_id: 102,
            validation_status: "completed",
            validation_shapes_passed: 6,
            validation_shapes_total: 8,
            validation_fully_validated: false,
            validation_geomean_speedup: 1.1,
            validation_contract_version: "v1",
          },
        ],
      },
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderWithRouter(<Leaderboard />);

    expect(screen.getByText(/stable-user/)).toBeInTheDocument();
    expect(screen.getByText(/partial-user/)).toBeInTheDocument();
    expect(screen.queryByText("VALIDATED")).not.toBeInTheDocument();
    expect(screen.queryByText("6/8 VALIDATED")).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("validation-badge-101"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId("validation-badge-102"),
    ).not.toBeInTheDocument();
  });

  it("shows loading state", () => {
    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: null,
      loading: true,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderWithRouter(<Leaderboard />);
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  it("shows error message", () => {
    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: null,
      loading: false,
      error: "Something went wrong",
      errorStatus: 500,
      call: mockCall,
    });

    renderWithRouter(<Leaderboard />);
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
  });

  // -------------------- Rankings empty state --------------------

  it("shows no submission message when no rankings are present", () => {
    const mockData = {
      name: "test-empty",
      description: "",
      deadline: mockDeadline,
      gpu_types: ["T1"],
      rankings: {},
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderWithRouter(<Leaderboard />);
    expect(screen.getByText("test-empty")).toBeInTheDocument();
    // Matches component's current copy
    expect(screen.getByText(/No Submission Yet/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Be the first to submit a solution/i),
    ).toBeInTheDocument();
  });

  // -------------------- Rankings expand/hide toggle --------------------

  it("does not show expand button if ranking has less than 4 items", () => {
    const mockData = {
      name: "test-small",
      description: "",
      deadline: "",
      gpu_types: ["T1"],
      rankings: {
        T1: [
          {
            file_name: "f.py",
            prev_score: 0,
            rank: 1,
            score: 1,
            user_name: "u1",
          },
          {
            file_name: "f.py",
            prev_score: 0,
            rank: 2,
            score: 1,
            user_name: "u2",
          },
          {
            file_name: "f.py",
            prev_score: 0,
            rank: 3,
            score: 1,
            user_name: "u3",
          },
        ],
      },
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderWithRouter(<Leaderboard />);
    expect(
      screen.queryByTestId("ranking-show-all-button-0"),
    ).not.toBeInTheDocument();
  });

  it("shows expand button if ranking has ≥ 4 items and toggles rows", () => {
    const mockData = {
      name: "test-large",
      description: "",
      deadline: "",
      gpu_types: ["T1"],
      rankings: {
        T1: [
          {
            file_name: "f.py",
            prev_score: 0,
            rank: 1,
            score: 1,
            user_name: "u1",
          },
          {
            file_name: "f.py",
            prev_score: 0,
            rank: 2,
            score: 1,
            user_name: "u2",
          },
          {
            file_name: "f.py",
            prev_score: 0,
            rank: 3,
            score: 1,
            user_name: "u3",
          },
          {
            file_name: "f.py",
            prev_score: 0,
            rank: 4,
            score: 1,
            user_name: "u4",
          },
        ],
      },
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderWithRouter(<Leaderboard />);

    const btn = screen.queryByTestId("ranking-show-all-button-0");
    expect(btn).toBeInTheDocument();

    // Rankings start expanded.
    expect(screen.queryAllByTestId("ranking-0-row")).toHaveLength(4);
    expect(within(btn!).getByText(/Hide/i)).toBeInTheDocument();

    // Hide the rows after the top three.
    fireEvent.click(btn!);
    expect(screen.queryAllByTestId("ranking-0-row")).toHaveLength(3);
    expect(within(btn!).getByText(/Show all/i)).toBeInTheDocument();

    // Expand again.
    fireEvent.click(btn!);
    expect(screen.queryAllByTestId("ranking-0-row")).toHaveLength(4);
  });

  // -------------------- Starter codeblock --------------------

  it("shows starter codeblock (after switching to Starter Code tab)", () => {
    const mockData = {
      name: "test-code",
      description: "",
      deadline: "",
      gpu_types: ["T1"],
      reference: mockReference,
      starter: mockStarter,
      rankings: { T1: [] },
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderWithRouter(<Leaderboard />);

    // Must switch to Starter Code tab first
    fireEvent.click(screen.getByRole("tab", { name: /Starter Code/i }));

    // Starter codeblock should be visible
    expect(screen.getByText(/Starter Submission/i)).toBeInTheDocument();
    expect(screen.getByText(/custom_kernel/)).toBeInTheDocument();
  });

  // -------------------- Tabs behavior (switching) --------------------

  it("starts on Rankings tab by default and can switch to Starter Code and back", () => {
    const mockData = {
      deadline: mockDeadline,
      description: mockDescription,
      name: mockName,
      reference: mockReference,
      starter: mockStarter,
      gpu_types: ["T1"],
      rankings: {
        T1: [
          {
            file_name: "test.py",
            prev_score: 0.1,
            rank: 1,
            score: 3.25,
            user_name: "user1",
          },
        ],
      },
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderWithRouter(<Leaderboard />);

    // Default selected tab should be Rankings (content visible)
    expect(screen.getByText(/user1/)).toBeInTheDocument();

    // Switch to Starter Code tab
    fireEvent.click(screen.getByRole("tab", { name: /Starter Code/i }));
    expect(screen.getByText(/Starter Submission/i)).toBeInTheDocument();
    expect(screen.getByText(/custom_kernel/)).toBeInTheDocument();

    // Switch back to Rankings tab
    fireEvent.click(screen.getByRole("tab", { name: /Rankings/i }));
    expect(screen.getByText(/user1/)).toBeInTheDocument();
  });

  it("can switch from Rankings to Submission History when not authed", () => {
    const mockData = {
      deadline: mockDeadline,
      description: mockDescription,
      name: mockName,
      reference: mockReference,
      starter: mockStarter,
      gpu_types: ["T1"],
      rankings: { T1: [] },
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderWithRouter(<Leaderboard />);

    fireEvent.click(screen.getByRole("tab", { name: "Submission History" }));
    expect(screen.getByText("Log in to view your submission history.")).toBeInTheDocument();
    expect(screen.queryByText(/login to submit/i)).not.toBeInTheDocument();
  });

  // -------------------- Submission tab: authed vs not authed --------------------

  it("bookmarked submission history asks anonymous users to log in to view it", () => {
    const mockData = {
      name: "lb-noauth",
      description: "",
      deadline: mockDeadline,
      gpu_types: ["T1"],
      reference: mockReference,
      starter: mockStarter,
      rankings: { T1: [] },
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderLeaderboard("/leaderboard/42?tab=submission");
    expect(screen.getByRole("tab", { name: "Submission History" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Log in to view your submission history.")).toBeInTheDocument();
    expect(screen.queryByTestId("submission-history-section")).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it("logged-in users can view and refresh existing history without an upload form", () => {
    currentAuth = { me: { authenticated: true, user: { identity: "u-1" } } };

    const mockData = {
      name: "lb-auth",
      description: "",
      deadline: mockDeadline,
      gpu_types: ["T1"],
      reference: mockReference,
      starter: mockStarter,
      rankings: { T1: [] },
    };

    const fetchHistory = vi.fn();
    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockImplementation((fetcher: unknown) => ({
      data: fetcher === fetchUserSubmissions ? {
        total: 1,
        limit: 10,
        items: [{
          submission_id: 901,
          file_name: "existing-kernel.py",
          submitted_at: "2024-12-31T12:00:00Z",
          submission_done: true,
          status: "success",
          runs: [],
        }],
      } : mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: fetcher === fetchUserSubmissions ? fetchHistory : mockCall,
    }));

    renderLeaderboard("/leaderboard/42?tab=submission");

    expect(screen.queryByText(/Log in to view/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("submission-history-section")).toBeInTheDocument();
    expect(screen.getByText("existing-kernel.py")).toBeInTheDocument();
    expect(fetchHistory).toHaveBeenCalledWith("42", "u-1", 1, 10);
    fetchHistory.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(fetchHistory).toHaveBeenCalledWith("42", "u-1", 1, 10);
    expect(screen.queryByTestId("leaderboard-submit-btn")).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByRole("button", { name: /^Submit$/i })).not.toBeInTheDocument();
  });

  it("opens the shared CLI guide from the active leaderboard header without exposing the old editor", () => {
    currentAuth = { me: { authenticated: true, user: { identity: "u-1" } } };

    const mockData = {
      name: "lb-auth",
      description: "",
      deadline: mockDeadline,
      gpu_types: ["T1"],
      reference: mockReference,
      starter: mockStarter,
      rankings: { T1: [] },
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderLeaderboard("/leaderboard/42?editor");

    // Switch to the Submission tab explicitly
    fireEvent.click(screen.getByRole("tab", { name: /Submission/i }));

    expect(screen.queryByTestId("leaderboard-submit-btn")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Code Editor/i })).not.toBeInTheDocument();
    const guide = screen.getByRole("button", { name: "Make your first submission" });
    expect(guide).toBeEnabled();

    expect(
      screen.queryByTestId("deadline-passed-text"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByTestId("submission-history-section"),
    ).toBeInTheDocument();
    fireEvent.click(guide);
    expect(screen.getByRole("dialog", { name: "Make your first submission" })).toBeInTheDocument();
  });

  it("shows expired message when deadline is in the past", () => {
    currentAuth = { me: { authenticated: true, user: { identity: "u-1" } } };

    const mockData = {
      name: "lb-auth",
      description: "",
      deadline: mockExpiredDeadline,
      gpu_types: ["T1"],
      reference: mockReference,
      starter: mockStarter,
      rankings: { T1: [] },
    };

    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: mockData,
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });

    renderWithRouter(<Leaderboard />);

    // Switch to the Submission tab explicitly
    fireEvent.click(screen.getByRole("tab", { name: /Submission/i }));

    expect(
      screen.queryByTestId("leaderboard-submit-btn"),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make your first submission" })).not.toBeInTheDocument();

    const deadline_txt = screen.getByTestId("deadline-passed-text");
    expect(
      within(deadline_txt).getByText(/deadline has passed/i),
    ).toBeInTheDocument();
    expect(
      screen.getByTestId("submission-history-section"),
    ).toBeInTheDocument();
  });

  it("opens the same CLI guide from the empty rankings state", () => {
    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: { name: mockName, description: "", deadline: mockDeadline, rankings: {}, gpu_types: ["B200"] },
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });
    renderLeaderboard();
    const buttons = screen.getAllByRole("button", { name: "Make your first submission" });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[1]);
    expect(screen.getByRole("dialog", { name: "Make your first submission" })).toBeInTheDocument();
  });

  it("does not invite new submissions on an expired empty leaderboard", () => {
    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: { name: mockName, description: "", deadline: mockExpiredDeadline, rankings: {}, gpu_types: ["B200"] },
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });
    renderLeaderboard();
    expect(screen.getByText("This competition has ended without submissions.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make your first submission" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Be the first to submit/i)).not.toBeInTheDocument();
  });

  it("redirects old editor URLs to the same leaderboard starter code and preserves other parameters", () => {
    (apiHook.fetcherApiCallback as ReturnType<typeof vi.fn>).mockReturnValue({
      data: { name: mockName, description: "", deadline: mockDeadline, starter: mockStarter, rankings: {}, gpu_types: ["B200"] },
      loading: false,
      error: null,
      errorStatus: null,
      call: mockCall,
    });
    renderLeaderboard("/leaderboard/543/editor?gpu=B200&tab=submission&editor");
    const location = new URL(screen.getByTestId("route-location").textContent!, "https://www.gpumode.com");
    expect(location.pathname).toBe("/leaderboard/543");
    expect(location.searchParams.get("tab")).toBe("reference");
    expect(location.searchParams.get("gpu")).toBe("B200");
    expect(location.searchParams.has("editor")).toBe(false);
    expect(screen.getByRole("tab", { name: "Starter Code" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/custom_kernel/)).toBeInTheDocument();
    expect(mockCall).toHaveBeenCalledWith("543");
  });
});
