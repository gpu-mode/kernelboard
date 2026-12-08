import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { vi, expect, it, describe, beforeEach, afterEach } from "vitest";
import Leaderboard from "./Leaderboard";
import { LeaderboardEditorRedirect } from "../../App";
import {
  fetchUserSubmissions,
  type LeaderboardDetail,
  type UserSubmissionsResponse,
} from "../../api/api";

// --- Mocks ---
const { fetcherApiCallback } = vi.hoisted(() => ({ fetcherApiCallback: vi.fn() }));
vi.mock("../../lib/hooks/useApi", () => ({ fetcherApiCallback }));

const { fetchCodes } = vi.hoisted(() => ({ fetchCodes: vi.fn() }));
vi.mock("../../api/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../api/api")>()),
  fetchCodes,
}));

vi.mock("./components/UserTrendChart", () => ({
  default: () => <div data-testid="user-trend-chart" />,
}));

// Mutable auth state for mocking useAuthStore per test
type AuthState = {
  me: null | { authenticated: boolean; user: { identity: string; is_admin: boolean } };
};
let currentAuth: AuthState = { me: null };
const authedUser: AuthState = {
  me: { authenticated: true, user: { identity: "u-1", is_admin: false } },
};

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

type Ranking = LeaderboardDetail["rankings"][string][number];

function ranking(entry: Pick<Ranking, "rank" | "user_name"> & Partial<Ranking>): Ranking {
  return {
    user_id: `id-${entry.user_name}`,
    file_name: "f.py",
    prev_score: 0,
    score: 1,
    submission_id: entry.rank,
    submission_time: "2025-06-01T00:00:00Z",
    submission_count: 1,
    ...entry,
  };
}

function leaderboard(overrides: Partial<LeaderboardDetail> = {}): LeaderboardDetail {
  return {
    name: mockName,
    description: "",
    deadline: mockDeadline,
    reference: mockReference,
    starter: mockStarter,
    benchmarks: [],
    gpu_types: ["T1"],
    rankings: {},
    ...overrides,
  };
}

const emptyHistory: UserSubmissionsResponse = { items: [], total: 0, limit: 10 };
const mockCall = vi.fn();

// Each fetcherApiCallback call site gets the state of its own fetcher.
function mockApi({
  data = null,
  loading = false,
  error = null,
  errorStatus = null,
  history = emptyHistory,
  historyCall = vi.fn(),
}: {
  data?: LeaderboardDetail | null;
  loading?: boolean;
  error?: string | null;
  errorStatus?: number | null;
  history?: UserSubmissionsResponse;
  historyCall?: () => void;
}) {
  fetcherApiCallback.mockImplementation((fetcher: unknown) =>
    fetcher === fetchUserSubmissions
      ? { data: history, loading: false, error: null, errorStatus: null, call: historyCall }
      : { data, loading, error, errorStatus, call: mockCall },
  );
}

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
    mockApi({
      data: leaderboard({
        description: mockDescription,
        gpu_types: ["T1", "T2"],
        rankings: {
          T1: [ranking({ file_name: "test.py", prev_score: 0.1, rank: 1, score: 3.25, user_name: "user1" })],
          T2: [ranking({ file_name: "test2.py", prev_score: 0.1, rank: 1, score: 3.25, user_name: "user2" })],
        },
      }),
    });

    renderLeaderboard();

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
    mockApi({
      data: leaderboard({
        description: mockDescription,
        gpu_types: ["B200"],
        rankings: {
          B200: [
            ranking({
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
            }),
            ranking({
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
            }),
          ],
        },
      }),
    });

    renderLeaderboard();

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
    mockApi({ loading: true });

    renderLeaderboard();
    expect(screen.getByRole("progressbar")).toBeInTheDocument();
  });

  it("shows error message", () => {
    mockApi({ error: "Something went wrong", errorStatus: 500 });

    renderLeaderboard();
    expect(screen.getByText("Something went wrong")).toBeInTheDocument();
  });

  // -------------------- Rankings empty state --------------------

  it("shows no submission message when no rankings are present", () => {
    mockApi({ data: leaderboard({ name: "test-empty" }) });

    renderLeaderboard();
    expect(screen.getByText("test-empty")).toBeInTheDocument();
    // Matches component's current copy
    expect(screen.getByText(/No Submission Yet/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Be the first to submit a solution/i),
    ).toBeInTheDocument();
  });

  // -------------------- Rankings expand/hide toggle --------------------

  it("does not show expand button if ranking has less than 4 items", () => {
    mockApi({
      data: leaderboard({
        name: "test-small",
        deadline: "",
        rankings: {
          T1: [
            ranking({ rank: 1, user_name: "u1" }),
            ranking({ rank: 2, user_name: "u2" }),
            ranking({ rank: 3, user_name: "u3" }),
          ],
        },
      }),
    });

    renderLeaderboard();
    expect(
      screen.queryByTestId("ranking-show-all-button-0"),
    ).not.toBeInTheDocument();
  });

  it("shows expand button if ranking has ≥ 4 items and toggles rows", () => {
    mockApi({
      data: leaderboard({
        name: "test-large",
        deadline: "",
        rankings: {
          T1: [
            ranking({ rank: 1, user_name: "u1" }),
            ranking({ rank: 2, user_name: "u2" }),
            ranking({ rank: 3, user_name: "u3" }),
            ranking({ rank: 4, user_name: "u4" }),
          ],
        },
      }),
    });

    renderLeaderboard();

    const btn = screen.getByTestId("ranking-show-all-button-0");

    // Rankings start expanded.
    expect(screen.queryAllByTestId("ranking-0-row")).toHaveLength(4);
    expect(within(btn).getByText(/Hide/i)).toBeInTheDocument();

    // Hide the rows after the top three.
    fireEvent.click(btn);
    expect(screen.queryAllByTestId("ranking-0-row")).toHaveLength(3);
    expect(within(btn).getByText(/Show all/i)).toBeInTheDocument();

    // Expand again.
    fireEvent.click(btn);
    expect(screen.queryAllByTestId("ranking-0-row")).toHaveLength(4);
  });

  // -------------------- Starter codeblock --------------------

  it("shows starter codeblock (after switching to Starter Code tab)", () => {
    mockApi({ data: leaderboard({ name: "test-code", deadline: "", rankings: { T1: [] } }) });

    renderLeaderboard();

    // Must switch to Starter Code tab first
    fireEvent.click(screen.getByRole("tab", { name: /Starter Code/i }));

    // Starter codeblock should be visible
    expect(screen.getByText(/Starter Submission/i)).toBeInTheDocument();
    expect(screen.getByText(/custom_kernel/)).toBeInTheDocument();
  });

  // -------------------- Tabs behavior (switching) --------------------

  it("starts on Rankings tab by default and can switch to Starter Code and back", () => {
    mockApi({
      data: leaderboard({
        description: mockDescription,
        rankings: {
          T1: [ranking({ file_name: "test.py", prev_score: 0.1, rank: 1, score: 3.25, user_name: "user1" })],
        },
      }),
    });

    renderLeaderboard();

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
    mockApi({ data: leaderboard({ description: mockDescription, rankings: { T1: [] } }) });

    renderLeaderboard();

    fireEvent.click(screen.getByRole("tab", { name: "Submission History" }));
    expect(screen.getByText("Log in to view your submission history.")).toBeInTheDocument();
    expect(screen.queryByText(/login to submit/i)).not.toBeInTheDocument();
  });

  // -------------------- Submission tab: authed vs not authed --------------------

  it("bookmarked submission history asks anonymous users to log in to view it", () => {
    mockApi({ data: leaderboard({ name: "lb-noauth", rankings: { T1: [] } }) });

    renderLeaderboard("/leaderboard/42?tab=submission");
    expect(screen.getByRole("tab", { name: "Submission History" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("Log in to view your submission history.")).toBeInTheDocument();
    expect(screen.queryByTestId("submission-history-section")).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
  });

  it("logged-in users can view and refresh existing history without an upload form", () => {
    currentAuth = authedUser;

    const fetchHistory = vi.fn();
    mockApi({
      data: leaderboard({ name: "lb-auth", rankings: { T1: [] } }),
      history: {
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
      },
      historyCall: fetchHistory,
    });

    renderLeaderboard("/leaderboard/42?tab=submission");

    expect(screen.queryByText(/Log in to view/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("submission-history-section")).toBeInTheDocument();
    expect(screen.getByText("existing-kernel.py")).toBeInTheDocument();
    // One fetch on mount (the refresh and page effects used to both fetch).
    expect(fetchHistory).toHaveBeenCalledTimes(1);
    expect(fetchHistory).toHaveBeenCalledWith("42", 1, 10);
    fetchHistory.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
    expect(fetchHistory).toHaveBeenCalledTimes(1);
    expect(fetchHistory).toHaveBeenCalledWith("42", 1, 10);
    expect(screen.queryByTestId("leaderboard-submit-btn")).not.toBeInTheDocument();
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(screen.queryByRole("button", { name: /^Submit$/i })).not.toBeInTheDocument();
  });

  it("opens the shared CLI guide from the active leaderboard header without exposing the old editor", () => {
    currentAuth = authedUser;
    mockApi({ data: leaderboard({ name: "lb-auth", rankings: { T1: [] } }) });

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
    currentAuth = authedUser;
    mockApi({
      data: leaderboard({ name: "lb-auth", deadline: mockExpiredDeadline, rankings: { T1: [] } }),
    });

    renderLeaderboard();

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
    mockApi({ data: leaderboard({ gpu_types: ["B200"] }) });
    renderLeaderboard();
    expect(screen.getAllByRole("button", { name: "Make your first submission" })).toHaveLength(2);
    const emptyState = screen.getByText(/Be the first to submit/i).closest("div");
    if (emptyState === null) throw new Error("empty rankings state not rendered");
    fireEvent.click(within(emptyState).getByRole("button", { name: "Make your first submission" }));
    expect(screen.getByRole("dialog", { name: "Make your first submission" })).toBeInTheDocument();
  });

  it("does not invite new submissions on an expired empty leaderboard", () => {
    mockApi({ data: leaderboard({ deadline: mockExpiredDeadline, gpu_types: ["B200"] }) });
    renderLeaderboard();
    expect(screen.getByText("This competition has ended without submissions.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Make your first submission" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Be the first to submit/i)).not.toBeInTheDocument();
  });

  it("opens ranking code in the sidebar; the fastest mark follows the shown entry", async () => {
    vi.useRealTimers(); // findBy* polls with real timers
    fetchCodes.mockResolvedValue({
      results: [
        { submission_id: 11, code: "print('first')" },
        { submission_id: 12, code: "print('second')" },
      ],
    });
    mockApi({
      data: leaderboard({
        deadline: mockExpiredDeadline,
        rankings: {
          T1: [
            ranking({ rank: 1, user_name: "fast-user", file_name: "a.py", submission_id: 11 }),
            ranking({ rank: 2, user_name: "slow-user", file_name: "b.py", submission_id: 12 }),
          ],
        },
      }),
    });
    renderLeaderboard();

    fireEvent.click(screen.getByRole("button", { name: "a.py" }));
    expect(fetchCodes).toHaveBeenCalledTimes(1);
    expect(fetchCodes).toHaveBeenCalledWith("42", [11, 12]);
    expect(screen.getByText("Loading code...")).toBeInTheDocument();
    expect(await screen.findByText(/print\('first'\)/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "⚡ fast-user" })).toBeInTheDocument();

    fireEvent.click(screen.getByTitle("Next submission"));
    expect(screen.getByRole("heading", { name: "slow-user" })).toBeInTheDocument();
    expect(screen.getByText(/print\('second'\)/)).toBeInTheDocument();

    // Already cached: reopening doesn't refetch.
    fireEvent.click(screen.getByRole("button", { name: "b.py" }));
    expect(fetchCodes).toHaveBeenCalledTimes(1);
  });

  it("redirects old editor URLs to the same leaderboard starter code and preserves other parameters", () => {
    mockApi({ data: leaderboard({ gpu_types: ["B200"] }) });
    renderLeaderboard("/leaderboard/543/editor?gpu=B200&tab=submission&editor");
    // <output>.value is its text, typed `string` under every DOM lib (textContent's nullability varies).
    const output = screen.getByTestId("route-location");
    if (!(output instanceof HTMLOutputElement)) throw new Error("route-location is not an <output>");
    const location = new URL(output.value, "https://www.gpumode.com");
    expect(location.pathname).toBe("/leaderboard/543");
    expect(location.searchParams.get("tab")).toBe("reference");
    expect(location.searchParams.get("gpu")).toBe("B200");
    expect(location.searchParams.has("editor")).toBe(false);
    expect(screen.getByRole("tab", { name: "Starter Code" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText(/custom_kernel/)).toBeInTheDocument();
    expect(mockCall).toHaveBeenCalledWith("543");
  });
});
