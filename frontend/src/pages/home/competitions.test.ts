import { describe, expect, it } from "vitest";
import type { LeaderboardSummary } from "../../api/api";
import { groupCompletedLeaderboards } from "./competitions";

function board(
  id: number,
  name: string,
  deadline = "2026-01-01T00:00:00Z",
): LeaderboardSummary {
  return {
    id,
    name,
    deadline,
    visibility: "public",
    gpu_types: ["A100"],
    priority_gpu_type: "A100",
    top_users: null,
  };
}

describe("groupCompletedLeaderboards", () => {
  it("uses exact manifest membership across AMD competitions, NVIDIA variants, and linear algebra", () => {
    const groups = groupCompletedLeaderboards([
      board(399, "amd-fp8-mm"),
      board(563, "amd-all2all"),
      board(763, "amd-mxfp4-mm"),
      board(697, "modal_nvfp4_dual_gemm"),
      board(730, "nvfp4_group_gemm"),
      board(774, "qr_v2"),
    ]);

    expect(
      Object.fromEntries(
        groups.map((group) => [
          group.id,
          group.leaderboards.map((lb) => lb.id),
        ]),
      ),
    ).toEqual({
      "amd-2025": [399],
      "amd-distributed-2025": [563],
      "amd-february-2026": [763],
      "nvidia-nvfp4": [697, 730],
      "linear-algebra": [774],
    });
  });

  it("keeps original PMPP, v2, and future ended v3 leaderboards separate", () => {
    const groups = groupCompletedLeaderboards([
      board(340, "grayscale"),
      board(538, "grayscale_v2"),
      board(778, "grayscale_v3"),
      board(543, "vectoradd_v2"),
    ]);

    expect(
      groups.map(({ id, title, leaderboards }) => ({
        id,
        title,
        members: leaderboards.map((lb) => lb.id),
      })),
    ).toEqual([
      { id: "pmpp", title: "PMPP Practice Problems", members: [340] },
      {
        id: "pmpp-v2",
        title: "PMPP v2 Practice Problems",
        members: [538, 543],
      },
      { id: "pmpp-v3", title: "PMPP v3 Practice Problems", members: [778] },
    ]);
  });

  it("keeps each unknown board reachable with a stable ID instead of guessing from its name", () => {
    const unknown = [
      board(900, "amd-new-challenge"),
      board(901, "matmul_v4"),
      board(902, "qr_v3"),
    ];
    const groups = groupCompletedLeaderboards(unknown);

    expect(
      groups.map(({ id, title, leaderboards }) => ({
        id,
        title,
        members: leaderboards.map((lb) => lb.id),
      })),
    ).toEqual([
      { id: "leaderboard-900", title: "amd-new-challenge", members: [900] },
      { id: "leaderboard-901", title: "matmul_v4", members: [901] },
      { id: "leaderboard-902", title: "qr_v3", members: [902] },
    ]);
    expect(groupCompletedLeaderboards([...unknown].reverse())).toEqual(groups);
    expect(
      groupCompletedLeaderboards([board(900, "renamed-challenge")]).map(
        (group) => group.id,
      ),
    ).toEqual(["leaderboard-900"]);
  });

  it("sorts by the latest deadline chronologically and preserves member order and input data", () => {
    const older = board(538, "grayscale_v2", "2026-04-01T00:00:00Z");
    const latest = board(539, "histogram_v2", "2026-04-03T08:00:00Z");
    const algebra = board(774, "qr_v2", "2026-04-03T03:00:00-07:00");
    const input = [older, algebra, latest];
    const groups = groupCompletedLeaderboards(input);

    expect(groups).toMatchObject([
      { id: "linear-algebra", leaderboards: [algebra] },
      {
        id: "pmpp-v2",
        latestDeadline: latest.deadline,
        leaderboards: [older, latest],
      },
    ]);
    // Members are the input objects themselves (indexOf compares by identity).
    expect(
      groups.map((group) => [
        group.leaderboards.indexOf(older),
        group.leaderboards.indexOf(latest),
      ]),
    ).toEqual([
      [-1, -1],
      [0, 1],
    ]);
    expect(input).toEqual([older, algebra, latest]);
  });

  it("breaks equal deadline ties by title and keeps same-name unknown boards distinct", () => {
    const groups = groupCompletedLeaderboards([
      board(902, "same-name"),
      board(900, "z-last"),
      board(901, "same-name"),
      board(903, "a-first"),
    ]);
    expect(groups.map((group) => group.id)).toEqual([
      "leaderboard-903",
      "leaderboard-901",
      "leaderboard-902",
      "leaderboard-900",
    ]);
  });

  it("includes only supplied members and preserves private-board metadata", () => {
    const helion = { ...board(766, "causal_conv1d"), visibility: "closed" };
    const groups = groupCompletedLeaderboards([
      helion,
      board(496, "trimul"),
      board(771, "princeton_cross_entropy"),
    ]);

    expect(
      groups.map((group) => [group.id, group.leaderboards.length]),
    ).toEqual([
      ["bioml", 1],
      ["helion", 1],
      ["princeton-2026", 1],
    ]);
    expect(groups.find((group) => group.id === "helion")?.leaderboards[0]).toBe(
      helion,
    );
  });

  it("keeps invalid-deadline boards visible after dated groups", () => {
    const groups = groupCompletedLeaderboards([
      board(900, "unknown", "invalid"),
      board(538, "grayscale_v2", "invalid"),
      board(539, "histogram_v2", "2026-01-01T00:00:00Z"),
    ]);

    expect(
      groups.map((group) => ({
        id: group.id,
        latestDeadline: group.latestDeadline,
        size: group.leaderboards.length,
      })),
    ).toEqual([
      { id: "pmpp-v2", latestDeadline: "2026-01-01T00:00:00Z", size: 2 },
      { id: "leaderboard-900", latestDeadline: "invalid", size: 1 },
    ]);
  });

  it("returns no groups for an empty archive", () => {
    expect(groupCompletedLeaderboards([])).toEqual([]);
  });
});
