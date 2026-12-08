import { useState } from "react";
import {
  Box,
  Button,
  Grid,
  Stack,
  type SxProps,
  type Theme,
  Typography,
} from "@mui/material";
import RankingTitleBadge from "./RankingTitleBadge";

import type { LeaderboardDetail } from "../../../api/api.ts";
import { formatMicroseconds } from "../../../lib/utils/ranking.ts";
import { getMedalIcon } from "../../../components/common/medal.tsx";
import type { NavigationItem } from "./submissionTypes";
import { useSubmissionSidebarActions } from "./SubmissionSidebarContext";
import { useAuthStore } from "../../../lib/store/authStore.ts";

type ApiRankingItem = LeaderboardDetail["rankings"][string][number];

// One ranking entry, parsed once for every reader below.
type RankingRow = {
  rank: number;
  userName: string;
  fileName: string;
  score: number;
  // Gap to the previous rank; null for rank 1 (the backend sends prev_score: null there).
  delta: number | null;
  submissionId: number;
  submissionCount: number | null;
  submittedAt: number | null; // epoch ms
  lineCount: number | null;
};

function parseTime(raw: string | undefined): number | null {
  if (raw === undefined) return null;
  const time = Date.parse(raw);
  return Number.isNaN(time) ? null : time;
}

function toRankingRow(item: ApiRankingItem): RankingRow {
  return {
    rank: item.rank,
    userName: item.user_name,
    fileName: item.file_name,
    score: item.score,
    // `> 0` also rejects the null the backend sends for rank 1 (api.ts types it as number).
    delta: item.prev_score !== null && item.prev_score > 0 ? item.prev_score : null,
    submissionId: item.submission_id,
    submissionCount: item.submission_count,
    submittedAt: parseTime(item.submission_time),
    lineCount: item.line_count ?? null,
  };
}

function toNavigationItem(row: RankingRow): NavigationItem {
  const item: NavigationItem = {
    submissionId: row.submissionId,
    userName: row.userName,
    fileName: row.fileName,
    // Rankings have no chart position; the submission time stands in for it.
    timestamp: row.submittedAt ?? 0,
    score: row.score,
    isFastest: row.rank === 1,
  };
  if (row.submittedAt !== null) item.originalTimestamp = row.submittedAt;
  return item;
}

type RankingsListProps = {
  rankings: Record<string, ApiRankingItem[]>;
  leaderboardId: string;
  expired: boolean;
};

const styles = {
  rankingListSection: {
    mt: 5,
  },
  rankingRow: {
    borderBottom: 1,
    borderColor: "divider",
    "& > .MuiGrid-root": {
      overflow: "hidden",
      textOverflow: "ellipsis",
      whiteSpace: "nowrap",
    },
  },
  header: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    mb: 1,
  },
  fieldLabel: {
    fontWeight: "bold",
    fontSize: "1.1rem",
    textTransform: "capitalize",
  },
  row: {
    display: "flex",
    gap: 2,
    fontSize: "0.95rem",
    alignItems: "center",
    flexWrap: "wrap",
  },
  rank: {
    fontFamily: "monospace",
    color: "text.secondary",
    minWidth: "2em",
    textAlign: "right",
  },
  name: {
    fontWeight: 800,
    minWidth: 0,
    whiteSpace: "normal",
    overflowWrap: "anywhere",
  },
  score: {
    fontFamily: "monospace",
    minWidth: "100px",
  },
  delta: {
    color: "text.secondary",
    minWidth: "90px",
  },
  submissionId: {
    fontFamily: "monospace",
    color: "text.secondary",
  },
  lineCount: {
    fontFamily: "monospace",
    color: "text.secondary",
  },
} satisfies Record<string, SxProps<Theme>>;

export default function RankingsList({
  rankings,
  leaderboardId,
  expired,
}: RankingsListProps) {
  const me = useAuthStore((s) => s.me);
  const isAdmin = me !== null && me.user.is_admin;
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const { openSubmission } = useSubmissionSidebarActions();

  const sections = Object.entries(rankings).map(([field, items]) => ({
    field,
    rows: items.map(toRankingRow),
  }));

  const toggleExpanded = (field: string) => {
    setExpanded((prev) => ({
      ...prev,
      [field]: !(prev[field] ?? true),
    }));
  };

  const handleOpenSubmission = (
    rows: RankingRow[],
    row: RankingRow,
    index: number,
  ) => {
    openSubmission(
      toNavigationItem(row),
      rows.map(toNavigationItem),
      index,
      leaderboardId,
    );
  };

  return (
    <Stack spacing={3} sx={styles.rankingListSection}>
      {sections.map(({ field, rows }, ridx) => {
        if (rows.length === 0) {
          return (
            <Box key={field}>
              <Box sx={styles.header}>
                {/* Seeded by the leaderboard so the badge color is stable across mounts. */}
                <RankingTitleBadge name={field} colorKey={leaderboardId} />
              </Box>
              <Stack spacing={0.5}>
                <span> no submissions</span>
              </Stack>
            </Box>
          );
        }
        const isExpanded = expanded[field] ?? true;
        // A prefix, so a visible row's index is also its index in `rows`.
        const visibleRows = isExpanded ? rows : rows.slice(0, 3);
        const showLineCount =
          expired && rows.some((row) => row.lineCount !== null);
        const scoreSize = isAdmin ? 2 : showLineCount ? 2 : 3;
        const deltaSize = isAdmin ? 1 : showLineCount ? 2 : 3;
        const fileSize = 3;
        const adminSubmissionCountSize = showLineCount ? 1 : 2;
        return (
          <Box key={field}>
            <Box sx={styles.header}>
              <RankingTitleBadge name={field} colorKey={leaderboardId} />
              {rows.length > 3 && (
                <Button
                  data-testid={`ranking-show-all-button-${ridx}`}
                  onClick={() => toggleExpanded(field)}
                  size="small"
                >
                  {isExpanded ? "Hide" : `Show all (${rows.length})`}
                </Button>
              )}
            </Box>
            <Stack spacing={0.5}>
              {visibleRows.map((row, idx) => (
                <Grid
                  container
                  spacing={2}
                  marginBottom={2}
                  key={row.submissionId}
                  sx={styles.rankingRow}
                  data-testid={`ranking-${ridx}-row`}
                >
                  <Grid size={{ xs: 12, sm: 3 }}>
                    <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
                      <Typography sx={styles.rank}>{row.rank}. </Typography>
                      <Typography sx={styles.name} title={row.userName}>
                        {row.userName} {getMedalIcon(row.rank)}
                      </Typography>
                    </Box>
                  </Grid>
                  <Grid size={{ xs: 4, sm: scoreSize }}>
                    <Typography sx={styles.score}>
                      {formatMicroseconds(row.score)}
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 4, sm: deltaSize }}>
                    <Typography sx={styles.delta}>
                      {row.delta !== null && `+${formatMicroseconds(row.delta)}`}
                    </Typography>
                  </Grid>
                  <Grid size={{ xs: 4, sm: isAdmin ? 2 : fileSize }}>
                    <Box
                      sx={{
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                        "& .MuiButton-root": {
                          maxWidth: "100%",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                        },
                      }}
                    >
                      {!expired && !isAdmin ? (
                        <Typography
                          variant="body2"
                          sx={{ fontSize: "0.8125rem" }}
                        >
                          {row.fileName}
                        </Typography>
                      ) : (
                        <Button
                          variant="text"
                          size="small"
                          onClick={() => handleOpenSubmission(rows, row, idx)}
                          sx={{ textTransform: "none" }}
                        >
                          {row.fileName}
                        </Button>
                      )}
                    </Box>
                  </Grid>
                  {showLineCount && (
                    <Grid size={isAdmin ? 1 : 2}>
                      <Typography sx={styles.lineCount}>
                        {row.lineCount !== null &&
                          `LOC: ${row.lineCount.toLocaleString()}`}
                      </Typography>
                    </Grid>
                  )}
                  {isAdmin && (
                    <Grid size={adminSubmissionCountSize}>
                      <Typography sx={styles.submissionId}>
                        Subs: {row.submissionCount}
                      </Typography>
                    </Grid>
                  )}
                  {isAdmin && (
                    <Grid size={2}>
                      <Typography sx={styles.submissionId}>
                        ID: {row.submissionId}
                      </Typography>
                    </Grid>
                  )}
                </Grid>
              ))}
            </Stack>
          </Box>
        );
      })}
    </Stack>
  );
}
