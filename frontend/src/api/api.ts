import type { User } from "../lib/types/user";
import { compareGpuTypes } from "../lib/utils/gpu";

export class APIError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "APIError";
    this.status = status;
  }
}

// ---------------------------------------------------------------------------
// Network boundary. Every Flask route answers through
// kernelboard/lib/status_code.py::make_response as `{ data, message, code }`,
// for both success and error statuses. This is the only place that reads the
// envelope; everything below works with typed payloads.
// ---------------------------------------------------------------------------

// Error bodies are untrusted: a proxy 502 can be HTML, a Flask error has `message`.
async function readErrorMessage(res: Response): Promise<string> {
  let body: unknown;
  try {
    body = await res.json();
  } catch {
    return "Unknown error";
  }
  if (
    typeof body === "object" &&
    body !== null &&
    "message" in body &&
    typeof body.message === "string" &&
    body.message !== ""
  ) {
    return body.message;
  }
  return "Unknown error";
}

declare global {
  interface Window {
    // Set by the boot script in index.html: the landing route's GETs, keyed by URL.
    __kbPrefetch?: Map<string, Promise<Response>>;
  }
}

// index.html starts the landing route's GETs while the bundle downloads. The first plain GET
// of that URL adopts the in-flight response; a response body can be read once, so each entry
// is taken exactly once and every later call fetches fresh.
function takePrefetched(url: string): Promise<Response> | undefined {
  const prefetched = window.__kbPrefetch?.get(url);
  window.__kbPrefetch?.delete(url);
  return prefetched;
}

/** Fetches `url`, throws `APIError` on non-2xx, and returns the envelope's `data`. */
async function requestData<T>(
  action: string,
  url: string,
  init?: RequestInit,
): Promise<T> {
  const res = await ((init === undefined ? takePrefetched(url) : undefined) ?? fetch(url, init));
  if (!res.ok) {
    throw new APIError(
      `Failed to ${action}: ${await readErrorMessage(res)}`,
      res.status,
    );
  }
  // The one trusted cast: success payloads are typed by the backend contract
  // (kernelboard/api/*.py), which the types in this file mirror. We don't
  // runtime-validate them.
  const body = (await res.json()) as { data: T };
  return body.data;
}

// ---------------------------------------------------------------------------
// Payload types
// ---------------------------------------------------------------------------

export type LeaderboardDetail = {
  deadline: string;
  description: string;
  name: string;
  reference: string;
  starter: string;
  benchmarks: Record<string, unknown>[];
  gpu_types: string[];
  rankings: Record<
    string,
    Array<{
      user_id: string;
      file_name: string;
      // Gap to the previous rank; null for rank 1 (leaderboard.py sets None).
      prev_score: number | null;
      rank: number;
      score: number;
      user_name: string;
      submission_id: number;
      submission_time: string;
      submission_count: number;
      line_count?: number;
      validation_status?: "completed" | "failed" | null;
      validation_shapes_passed?: number | null;
      validation_shapes_total?: number | null;
      validation_fully_validated?: boolean | null;
      validation_geomean_speedup?: number | null;
      validation_contract_version?: string | null;
      validation_checked_at?: string | null;
    }>
  >;
};

export type CodesResponse = {
  results: Array<{
    submission_id: number;
    code: string;
  }>;
};

// Mirrors kernelboard/api/news.py::_to_api_news exactly.
export type NewsPost = {
  id: string;
  title: string;
  date: string;
  category: string;
  markdown: string;
};

export type LeaderboardSummary = {
  id: number;
  name: string;
  visibility?: string;
  deadline: string;
  gpu_types: string[];
  priority_gpu_type: string;
  top_users: Array<{ rank: number; score: number; user_name: string }> | null;
};

export type LeaderboardSummariesResponse = {
  leaderboards: LeaderboardSummary[];
  now: string;
};

export type UserSubmissionsResponse = {
  items: Array<{
    submission_id: number;
    file_name?: string | null;
    submitted_at: string;
    status?: string | null;
    submission_done: boolean;
    runs?: Array<{
      start_time: string;
      end_time: string | null;
      mode: string;
      passed: boolean;
      score: number | null;
      meta: Record<string, unknown> | null;
      report: Record<string, unknown> | null;
    }>;
  }>;
  total: number;
  limit: number;
};

export type DiscordEvent = {
  id: string;
  name: string;
  description: string;
  scheduled_start_time: string;
  scheduled_end_time?: string | null; // events.py passes Discord's null through
  event_url: string;
};

/** A Discord scheduled lecture, parsed from /api/events (times: epoch ms). */
export type Lecture = {
  id: string;
  name: string;
  description: string; // "" when the event has none
  start: number;
  end: number | null;
  url: string; // "" when Discord gave none
};

/** Discord events -> lectures. An event whose start isn't a time can't be scheduled: dropped. */
function parseLectures(events: DiscordEvent[]): Lecture[] {
  const lectures: Lecture[] = [];
  for (const event of events) {
    const start = Date.parse(event.scheduled_start_time);
    if (Number.isNaN(start)) continue;
    const end = event.scheduled_end_time === undefined || event.scheduled_end_time === null ? Number.NaN : Date.parse(event.scheduled_end_time);
    lectures.push({
      id: event.id,
      name: event.name,
      description: event.description,
      start,
      end: Number.isNaN(end) || end < start ? null : end,
      url: event.event_url,
    });
  }
  return lectures;
}

// Mirrors kernelboard/api/community.py.
type CommunityPayload = {
  discord_members: number | null;
  lectures: { count: number; recent: Array<{ number: number; title: string; url: string; published: string }> } | null;
  upcoming: DiscordEvent[];
  youtube_subscribers: number | null;
  highlights: Highlight[];
};

/** An announcement for the top of the home page; the server sends only live ones. text: "" for none. */
export type Highlight = { title: string; href: string; text: string };

/** A recorded lecture on YouTube. published: epoch ms. */
export type RecordedLecture = { number: number; title: string; url: string; published: number };

/** /api/community, parsed. null: that upstream has never answered the server. */
export type Community = {
  discordMembers: number | null;
  lectureCount: number | null; // the highest lecture number
  recentLectures: RecordedLecture[]; // newest first
  upcoming: Lecture[];
  youtubeSubscribers: number | null;
  highlights: Highlight[]; // newest first, already filtered to what's live
};

/** The session user's latest submission on a board, as /api/me/boards words its state. */
export type SubmissionStatus = "pending" | "running" | "timed_out" | "failed" | "passed";

// Mirrors kernelboard/api/me.py::list_my_boards.
type MyBoardPayload = {
  id: number;
  name: string;
  deadline: string;
  gpu_type: string | null;
  rank: number | null;
  ranked: number;
  score: number | null;
  next_score: number | null;
  latest_submission: { id: number; time: string; status: SubmissionStatus };
};

/**
 * One of your boards (times: epoch ms). standing is null while you have no ranked run on the
 * board's GPU; nextScore is null in first place.
 */
export type MyBoard = {
  id: number;
  name: string;
  deadline: number;
  gpuType: string | null;
  ranked: number;
  standing: { rank: number; score: number; nextScore: number | null } | null;
  latest: { id: number; time: number; status: SubmissionStatus };
};

type CustomTrendDataPoint = {
  score: string;
  submission_id: number;
  submission_time: string;
  gpu_type: string;
  user_id?: string;
  user_name?: string;
  model?: string;
};

// gpuType -> model -> points
type CustomTrendTimeSeries = Record<
  string,
  Record<string, CustomTrendDataPoint[]>
>;

export type CustomTrendResponse = {
  leaderboard_id: number;
  time_series: CustomTrendTimeSeries;
};

type FastestTrendDataPoint = {
  score: number;
  submission_id: number;
  submission_time: string;
  gpu_type: string;
  user_id: string | null;
  user_name: string;
};

// gpuType -> fastest-so-far points
type FastestTrendTimeSeries = Record<
  string,
  { fastest: FastestTrendDataPoint[] }
>;

export type FastestTrendResponse = {
  leaderboard_id: number;
  time_series: FastestTrendTimeSeries;
};

export type UserTrendResponse = {
  leaderboard_id: number;
  user_ids: string[];
  time_series: CustomTrendTimeSeries;
};

export type UserSearchResult = {
  user_id: string;
  username: string;
};

export type SearchUsersResponse = {
  leaderboard_id: number;
  users: UserSearchResult[];
};

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

export async function fetchLeaderBoard(id: string): Promise<LeaderboardDetail> {
  const data = await requestData<LeaderboardDetail>(
    "fetch leaderboard",
    `/api/leaderboard/${id}`,
  );
  return {
    ...data,
    gpu_types: [...data.gpu_types].sort(compareGpuTypes),
    // JSON object key order is not a GPU display order; normalize it for every page.
    rankings: Object.fromEntries(
      Object.entries(data.rankings).sort(([a], [b]) => compareGpuTypes(a, b)),
    ),
  };
}

export async function fetchCodes(
  leaderboardId: number | string,
  submissionIds: (number | string)[],
): Promise<CodesResponse> {
  // A logged-out (or, before the deadline, non-admin) viewer gets `data: {}`: no results.
  const data = await requestData<Partial<CodesResponse>>("fetch codes", "/api/codes", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      leaderboard_id: leaderboardId,
      submission_ids: submissionIds,
    }),
  });
  return { results: data.results ?? [] };
}

export function fetchAllNews(): Promise<NewsPost[]> {
  return requestData<NewsPost[]>("fetch news contents", "/api/news");
}

export async function fetchLeaderboardSummaries(
  useBeta: boolean = false,
  forceRefreshCache: boolean = false,
): Promise<LeaderboardSummariesResponse> {
  const params = new URLSearchParams();
  if (useBeta) params.append("use_beta", "");
  if (forceRefreshCache) params.append("force_refresh_cache", "");
  const queryString = params.toString();
  const url =
    queryString === ""
      ? "/api/leaderboard-summaries"
      : `/api/leaderboard-summaries?${queryString}`;

  const data = await requestData<LeaderboardSummariesResponse>(
    "fetch leaderboard summaries",
    url,
  );
  return {
    ...data,
    leaderboards: data.leaderboards.map((leaderboard) => ({
      ...leaderboard,
      gpu_types: [...leaderboard.gpu_types].sort(compareGpuTypes),
    })),
  };
}

export function getMe(): Promise<User> {
  return requestData<User>("fetch user", "/api/me");
}

export async function logout(): Promise<void> {
  await requestData<null>("log out", "/api/logout");
}

// The server scopes submissions to the session user; there is no user id parameter.
export function fetchUserSubmissions(
  leaderboardId: number | string,
  page: number = 1,
  pageSize: number = 10,
): Promise<UserSubmissionsResponse> {
  const offset = (page - 1) * pageSize;
  return requestData<UserSubmissionsResponse>(
    "fetch submissions",
    `/api/submissions?leaderboard_id=${leaderboardId}&offset=${offset}&limit=${pageSize}`,
  );
}

export async function fetchEvents(): Promise<Lecture[]> {
  return parseLectures(await requestData<DiscordEvent[]>("fetch events", "/api/events"));
}

export async function fetchCommunity(): Promise<Community> {
  const data = await requestData<CommunityPayload>("fetch community", "/api/community");
  const recentLectures: RecordedLecture[] = [];
  for (const lecture of data.lectures?.recent ?? []) {
    const published = Date.parse(lecture.published);
    if (!Number.isNaN(published)) recentLectures.push({ number: lecture.number, title: lecture.title, url: lecture.url, published });
  }
  return {
    discordMembers: data.discord_members,
    lectureCount: data.lectures === null ? null : data.lectures.count,
    recentLectures,
    upcoming: parseLectures(data.upcoming),
    youtubeSubscribers: data.youtube_subscribers,
    highlights: data.highlights,
  };
}

// The server answers only for the session user (401 signed out).
export async function fetchMyBoards(): Promise<MyBoard[]> {
  const data = await requestData<MyBoardPayload[]>("fetch your boards", "/api/me/boards");
  const boards: MyBoard[] = [];
  for (const board of data) {
    boards.push({
      id: board.id,
      name: board.name,
      deadline: Date.parse(board.deadline),
      gpuType: board.gpu_type,
      ranked: board.ranked,
      standing: board.rank === null || board.score === null ? null : { rank: board.rank, score: board.score, nextScore: board.next_score },
      latest: { id: board.latest_submission.id, time: Date.parse(board.latest_submission.time), status: board.latest_submission.status },
    });
  }
  return boards;
}

export function fetchCustomTrend(
  leaderboardId: string,
): Promise<CustomTrendResponse> {
  return requestData<CustomTrendResponse>(
    "fetch custom trend",
    `/api/leaderboard/${leaderboardId}/custom_trend`,
  );
}

export function fetchFastestTrend(
  leaderboardId: string,
): Promise<FastestTrendResponse> {
  return requestData<FastestTrendResponse>(
    "fetch fastest trend",
    `/api/leaderboard/${leaderboardId}/fastest_trend`,
  );
}

export async function fetchUserTrend(
  leaderboardId: string,
  userIds: string[],
): Promise<UserTrendResponse> {
  if (userIds.length === 0) {
    throw new Error("At least one user ID is required");
  }
  return requestData<UserTrendResponse>(
    "fetch user trend",
    `/api/leaderboard/${leaderboardId}/user_trend?user_id=${userIds.join(",")}`,
  );
}

export function searchUsers(
  leaderboardId: string,
  query: string = "",
  limit?: number,
): Promise<SearchUsersResponse> {
  const params = new URLSearchParams();
  // '' is the "no filter" state; the server lists all users then.
  if (query !== "") params.set("q", query);
  if (limit !== undefined) params.set("limit", limit.toString());
  return requestData<SearchUsersResponse>(
    "search users",
    `/api/leaderboard/${leaderboardId}/users?${params.toString()}`,
  );
}
