import type { LeaderboardSummary } from "../../api/api";

export interface CompetitionGroup {
  id: string;
  title: string;
  leaderboards: LeaderboardSummary[];
  latestDeadline: string;
}

interface CompetitionDefinition {
  id: string;
  title: string;
  leaderboardNames: string[];
}

// Exact membership comes from gpu-mode/reference-kernels/problems/*.yaml:
// https://github.com/gpu-mode/reference-kernels/tree/main/problems
// Update this registry when adding a competition; prefixes are not reliable
// (AMD has several competitions, and qr_v2 is not a PMPP problem).
const COMPETITIONS: CompetitionDefinition[] = [
  {
    id: "amd-2025",
    title: "AMD Developer Challenge 2025",
    leaderboardNames: [
      "amd-identity",
      "amd-fp8-mm",
      "amd-mixture-of-experts",
      "amd-mla-decode",
    ],
  },
  {
    id: "amd-february-2026",
    title: "AMD Developer Challenge February 2026",
    leaderboardNames: ["amd-mxfp4-mm", "amd-moe-mxfp4", "amd-mixed-mla"],
  },
  {
    id: "amd-distributed-2025",
    title: "AMD Developer Challenge 2025 - Distributed Edition",
    leaderboardNames: ["amd-all2all", "amd-gemm-rs", "amd-ag-gemm"],
  },
  {
    id: "pmpp",
    title: "PMPP Practice Problems",
    leaderboardNames: [
      "conv2d",
      "grayscale",
      "histogram",
      "matmul",
      "prefixsum",
      "sort",
      "vectoradd",
      "vectorsum",
    ],
  },
  {
    id: "pmpp-v2",
    title: "PMPP v2 Practice Problems",
    leaderboardNames: [
      "conv2d_v2",
      "grayscale_v2",
      "histogram_v2",
      "matmul_v2",
      "prefixsum_v2",
      "sort_v2",
      "vectoradd_v2",
      "vectorsum_v2",
    ],
  },
  {
    id: "pmpp-v3",
    title: "PMPP v3 Practice Problems",
    leaderboardNames: [
      "conv2d_v3",
      "grayscale_v3",
      "histogram_v3",
      "matmul_v3",
      "prefixsum_v3",
      "sort_v3",
      "vectoradd_v3",
      "vectorsum_v3",
    ],
  },
  {
    id: "bioml",
    title: "BioML Kernels",
    leaderboardNames: ["trimul"],
  },
  {
    id: "helion",
    title: "Helion Kernel Challenge",
    leaderboardNames: [
      "causal_conv1d",
      "fp8_quant",
      "gated_deltanet_chunk_fwd_h",
      "gated_deltanet_chunk_fwd_o",
      "gated_deltanet_recompute_w_u",
    ],
  },
  {
    id: "linear-algebra",
    title: "Linear Algebra",
    leaderboardNames: ["qr", "qr_v2", "eigh", "cholesky"],
  },
  {
    id: "nvidia-nvfp4",
    title: "NVIDIA Blackwell NVFP4 Kernel Hackathon",
    leaderboardNames: [
      "nvfp4_gemv",
      "nvfp4_gemm",
      "nvfp4_dual_gemm",
      "modal_nvfp4_dual_gemm",
      "nvfp4_group_gemm",
    ],
  },
  {
    id: "princeton-2026",
    title: "Princeton Problem Set",
    leaderboardNames: ["princeton_cross_entropy"],
  },
];

const competitionByLeaderboard = new Map(
  COMPETITIONS.flatMap((competition) =>
    competition.leaderboardNames.map((name) => [name, competition] as const),
  ),
);

function deadlineTime(deadline: string): number {
  const time = Date.parse(deadline);
  return Number.isNaN(time) ? Number.NEGATIVE_INFINITY : time;
}

// The caller supplies only ended leaderboards, including any ended members of
// a competition whose other leaderboards are still active.
export function groupCompletedLeaderboards(
  leaderboards: LeaderboardSummary[],
): CompetitionGroup[] {
  const groups = new Map<string, CompetitionGroup>();

  for (const leaderboard of leaderboards) {
    const competition = competitionByLeaderboard.get(leaderboard.name);
    const id = competition?.id ?? `leaderboard-${leaderboard.id}`;
    const group = groups.get(id);

    if (group) {
      group.leaderboards.push(leaderboard);
      if (
        deadlineTime(leaderboard.deadline) > deadlineTime(group.latestDeadline)
      ) {
        group.latestDeadline = leaderboard.deadline;
      }
    } else {
      groups.set(id, {
        id,
        title: competition?.title ?? leaderboard.name,
        leaderboards: [leaderboard],
        latestDeadline: leaderboard.deadline,
      });
    }
  }

  return [...groups.values()].sort((a, b) => {
    const aTime = deadlineTime(a.latestDeadline);
    const bTime = deadlineTime(b.latestDeadline);
    if (aTime !== bTime) return aTime > bTime ? -1 : 1;
    return a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  });
}
