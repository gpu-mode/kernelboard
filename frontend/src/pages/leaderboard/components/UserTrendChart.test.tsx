import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import type { EChartsOption } from "echarts";
import type { FastestTrendResponse, UserTrendResponse } from "../../../api/api";
import UserTrendChart from "./UserTrendChart";

type ChartProps = { option: EChartsOption; onEvents: Record<string, (event: unknown) => void> };

const { api, chart, openSubmission } = vi.hoisted(() => {
  const chart: { props: ChartProps | null } = { props: null }; // latest props the stub chart got
  return {
    chart,
    api: {
      fetchUserTrend: vi.fn<(leaderboardId: string, userIds: string[]) => Promise<UserTrendResponse>>(),
      fetchCustomTrend: vi.fn(() => Promise.resolve({ leaderboard_id: 1, time_series: {} })),
      fetchFastestTrend: vi.fn<() => Promise<FastestTrendResponse>>(),
      searchUsers: vi.fn(() => Promise.resolve({ leaderboard_id: 1, users: [] })),
    },
    openSubmission: vi.fn(),
  };
});

vi.mock("../../../api/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../api/api")>()),
  ...api,
}));
vi.mock("./SubmissionSidebarContext", () => ({
  useSubmissionSidebarActions: () => ({ openSubmission }),
}));
vi.mock("echarts-for-react/lib/core", () => ({
  default: (props: ChartProps) => {
    chart.props = props;
    return <div data-testid="chart" />;
  },
}));

const DAY = 24 * 60 * 60 * 1000;
const T0 = Date.UTC(2025, 0, 10);

beforeEach(() => {
  chart.props = null;
  openSubmission.mockReset();
  api.fetchUserTrend.mockResolvedValue({
    leaderboard_id: 1,
    user_ids: ["u1"],
    time_series: {
      H100: {
        u1: [
          { score: "0.003", submission_id: 11, submission_time: new Date(T0).toISOString(), gpu_type: "H100", user_name: "alice" },
          { score: "0.002", submission_id: 12, submission_time: new Date(T0 + DAY).toISOString(), gpu_type: "H100", user_name: "alice" },
        ],
      },
    },
  });
  api.fetchFastestTrend.mockResolvedValue({
    leaderboard_id: 1,
    time_series: {
      H100: {
        fastest: [{ score: 0.001, submission_id: 99, submission_time: new Date(T0).toISOString(), gpu_type: "H100", user_id: null, user_name: "bob" }],
      },
    },
  });
});

function latestChart(): ChartProps {
  if (chart.props === null) throw new Error("chart not rendered");
  return chart.props;
}

function seriesNames(): unknown[] {
  const series = latestChart().option.series;
  return Array.isArray(series) ? series.map((s) => s.name) : [];
}

function renderChart(deadline: string) {
  render(
    <UserTrendChart
      leaderboardId="1"
      defaultUsers={[{ userId: "u1", username: "alice" }]}
      defaultGpuType="H100"
      rankings={{ H100: [{ user_id: "u1", user_name: "alice" }] }}
      deadline={deadline}
    />,
  );
}

test("loads default users, plots them with the fastest line, and opens submissions once closed", async () => {
  renderChart("2000-01-01T00:00:00Z");
  await waitFor(() => expect(seriesNames()).toEqual(["alice", "⚡ Fastest (All Users)"]));
  expect(api.fetchUserTrend).toHaveBeenCalledWith("1", ["u1"]);
  expect(latestChart().option.title).toMatchObject({ text: "Performance Trend (H100)" });

  act(() => latestChart().onEvents["click"]?.({ componentType: "series", seriesIndex: 0, dataIndex: 1 }));
  expect(openSubmission).toHaveBeenCalledTimes(1);
  expect(openSubmission.mock.calls[0]).toEqual([
    expect.objectContaining({ submissionId: 12, userName: "alice", isFastest: false, timestamp: T0 + DAY }),
    [expect.objectContaining({ submissionId: 11 }), expect.objectContaining({ submissionId: 12 })],
    1,
    "1",
  ]);
});

test("no click-to-open while the contest is open", async () => {
  renderChart("2999-01-01T00:00:00Z");
  await waitFor(() => expect(seriesNames()).toHaveLength(2));
  expect(latestChart().onEvents["click"]).toBeUndefined();
});

test("a zoom event becomes owned zoom state: fed to the option and shown in the axis inputs", async () => {
  renderChart("2999-01-01T00:00:00Z");
  await waitFor(() => expect(seriesNames()).toHaveLength(2));
  act(() =>
    latestChart().onEvents["datazoom"]?.({
      batch: [
        { dataZoomId: "x-inside", startValue: T0, endValue: T0 + DAY },
        { dataZoomId: "y-inside", startValue: 0.001, endValue: 0.0025 },
      ],
    }),
  );
  const dataZoom = latestChart().option.dataZoom;
  expect(Array.isArray(dataZoom) ? dataZoom[0] : null).toMatchObject({ startValue: T0, endValue: T0 + DAY });
  expect(screen.getByLabelText("Start")).toHaveValue("2025-01-10");
  expect(screen.getByLabelText("End")).toHaveValue("2025-01-11");
  expect(screen.getByLabelText("Min")).toHaveValue(1000);
  expect(screen.getByLabelText("Max")).toHaveValue(2500);
});
