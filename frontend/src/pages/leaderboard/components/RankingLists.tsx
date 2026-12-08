import { useState } from "react";
import {
  Box,
  Button,
  ButtonBase,
  type SxProps,
  type Theme,
  Typography,
} from "@mui/material";
import CodeIcon from "@mui/icons-material/Code";
import RankingTitleBadge from "./RankingTitleBadge";

import type { LeaderboardDetail } from "../../../api/api.ts";
import { formatMicroseconds } from "../../../lib/utils/ranking.ts";
import { RankBadge } from "../../../components/common/medal.tsx";
import { monoFontFamily } from "../../../components/common/styles/theme.tsx";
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

// A one-line row needs this much width to show rank, user, score, gap and a full file name.
// Narrower tables (phones, a table next to the open code sidebar) switch to two-line rows.
const ONE_LINE_ROW_PX = 640;
const TWO_UP_GAP_PX = 24;
const WIDE_TABLE = `@container ranking-table (min-width: ${ONE_LINE_ROW_PX}px)`;
// Go side by side only when BOTH halves still fit one-line rows; otherwise file names truncate.
const TWO_UP = `@container ranking-list (min-width: ${2 * ONE_LINE_ROW_PX + TWO_UP_GAP_PX}px)`;

// Every row (and the header) is its own grid with fixed tracks, so columns
// line up without measuring content. Narrow:  rank user  score
//                                             rank file  gap
const wideRowGrid = {
  gridTemplateColumns: "2.25rem minmax(0, 1fr) 6.75rem 5.75rem minmax(0, 1.25fr)",
  gridTemplateAreas: '"rank user score gap file"',
  columnGap: 2,
};
const rowGrid = {
  display: "grid",
  gridTemplateColumns: "2.25rem minmax(0, 1fr) auto",
  gridTemplateAreas: '"rank user score" "rank file gap"',
  columnGap: 1.5,
  rowGap: 0.25,
  alignItems: "center",
  px: 2,
  [WIDE_TABLE]: wideRowGrid,
};

const styles = {
  list: {
    containerType: "inline-size",
    containerName: "ranking-list",
    mt: 3,
  },
  grid: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr)",
    gap: `${TWO_UP_GAP_PX}px`,
    alignItems: "start",
  },
  section: {
    containerType: "inline-size",
    containerName: "ranking-table",
    border: 1,
    borderColor: "divider",
    borderRadius: "10px",
    bgcolor: "background.paper",
    overflow: "hidden",
  },
  sectionHeader: {
    display: "flex",
    alignItems: "center",
    gap: 1.5,
    minHeight: 48,
    px: 2,
    borderBottom: 1,
    borderColor: "divider",
  },
  entryCount: {
    fontSize: "0.8125rem",
    color: "text.secondary",
    fontVariantNumeric: "tabular-nums",
  },
  headerRow: {
    ...rowGrid,
    display: "none",
    [WIDE_TABLE]: { ...wideRowGrid, display: "grid" },
    py: 0.75,
    borderBottom: 1,
    borderColor: "divider",
    bgcolor: "action.hover",
    "& > *": {
      fontSize: "0.6875rem",
      fontWeight: 600,
      letterSpacing: "0.06em",
      textTransform: "uppercase",
      color: "text.secondary",
    },
  },
  row: {
    ...rowGrid,
    py: 1,
    "& + &": { borderTop: 1, borderColor: "divider" },
    "&:hover": { bgcolor: "action.hover" },
  },
  // Narrow rows are two lines tall; the badge pins to the first.
  rank: {
    gridArea: "rank",
    alignSelf: "start",
    display: "flex",
    [WIDE_TABLE]: { alignSelf: "center" },
  },
  user: {
    gridArea: "user",
    minWidth: 0,
    fontSize: "0.875rem",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  number: {
    fontFamily: monoFontFamily,
    fontVariantNumeric: "tabular-nums",
    fontSize: "0.8125rem",
    textAlign: "right",
    whiteSpace: "nowrap",
  },
  file: {
    gridArea: "file",
    minWidth: 0,
    display: "flex",
    alignItems: "center",
    gap: 1.5,
  },
  fileName: {
    minWidth: 0,
    fontFamily: monoFontFamily,
    fontSize: "0.8125rem",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  },
  fileButton: {
    minWidth: 0,
    maxWidth: "100%",
    justifyContent: "flex-start",
    gap: 0.75,
    px: 0.75,
    mx: -0.75,
    py: 0.25,
    borderRadius: "6px",
    color: "primary.main",
    "&:hover": { bgcolor: "action.hover" },
    "&:hover .file-name": { textDecoration: "underline", textUnderlineOffset: "3px" },
  },
  fileMeta: {
    ml: "auto",
    flexShrink: 0,
    fontFamily: monoFontFamily,
    fontVariantNumeric: "tabular-nums",
    fontSize: "0.75rem",
    color: "text.secondary",
    whiteSpace: "nowrap",
  },
} satisfies Record<string, SxProps<Theme>>;

function fileMeta(row: RankingRow, showLineCount: boolean, isAdmin: boolean): string {
  const parts: string[] = [];
  if (showLineCount && row.lineCount !== null) parts.push(`${row.lineCount.toLocaleString()} LOC`);
  if (isAdmin) parts.push(`${row.submissionCount ?? "?"} subs`, `#${row.submissionId}`);
  return parts.join(" · ");
}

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
  // Submissions open once the deadline has passed; admins can always open them.
  const canOpenCode = expired || isAdmin;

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
    <Box sx={styles.list}>
      <Box
        sx={{
          ...styles.grid,
          ...(sections.length > 1 && {
            [TWO_UP]: { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" },
          }),
        }}
      >
        {sections.map(({ field, rows }, ridx) => {
          const isExpanded = expanded[field] ?? true;
          // A prefix, so a visible row's index is also its index in `rows`.
          const visibleRows = isExpanded ? rows : rows.slice(0, 3);
          const showLineCount =
            expired && rows.some((row) => row.lineCount !== null);
          return (
            <Box component="section" key={field} sx={styles.section}>
              <Box sx={styles.sectionHeader}>
                <RankingTitleBadge name={field} />
                <Typography component="span" sx={styles.entryCount}>
                  {rows.length === 0
                    ? "no submissions"
                    : `${rows.length} ${rows.length === 1 ? "entry" : "entries"}`}
                </Typography>
                {rows.length > 3 && (
                  <Button
                    data-testid={`ranking-show-all-button-${ridx}`}
                    onClick={() => toggleExpanded(field)}
                    size="small"
                    variant="text"
                    aria-expanded={isExpanded}
                    sx={{ ml: "auto", mr: -1, color: "text.secondary" }}
                  >
                    {isExpanded ? "Hide" : `Show all (${rows.length})`}
                  </Button>
                )}
              </Box>
              {rows.length > 0 && (
                <Box role="table" aria-label={`${field} rankings`}>
                  <Box role="row" sx={styles.headerRow}>
                    <Box role="columnheader" sx={{ gridArea: "rank" }}>
                      #
                    </Box>
                    <Box role="columnheader" sx={{ gridArea: "user" }}>
                      User
                    </Box>
                    <Box role="columnheader" sx={{ gridArea: "score", textAlign: "right" }}>
                      Score
                    </Box>
                    <Box
                      role="columnheader"
                      sx={{ gridArea: "gap", textAlign: "right" }}
                      title="Gap to the next-faster entry"
                    >
                      Gap
                    </Box>
                    <Box role="columnheader" sx={{ gridArea: "file" }}>
                      Submission
                    </Box>
                  </Box>
                  {visibleRows.map((row, idx) => {
                    const meta = fileMeta(row, showLineCount, isAdmin);
                    const podium = row.rank <= 3;
                    return (
                      <Box
                        role="row"
                        key={row.submissionId}
                        sx={styles.row}
                        data-testid={`ranking-${ridx}-row`}
                      >
                        <Box role="cell" sx={styles.rank}>
                          <RankBadge rank={row.rank} />
                        </Box>
                        <Box
                          role="cell"
                          sx={{ ...styles.user, fontWeight: podium ? 600 : 400 }}
                          title={row.userName}
                        >
                          {row.userName}
                        </Box>
                        <Box
                          role="cell"
                          sx={{ ...styles.number, gridArea: "score", fontWeight: row.rank === 1 ? 700 : 500 }}
                        >
                          {formatMicroseconds(row.score)}
                        </Box>
                        <Box
                          role="cell"
                          sx={{ ...styles.number, gridArea: "gap", color: "text.secondary", fontSize: "0.75rem" }}
                        >
                          {row.delta !== null && `+${formatMicroseconds(row.delta)}`}
                        </Box>
                        <Box role="cell" sx={styles.file}>
                          {canOpenCode ? (
                            <ButtonBase
                              onClick={() => handleOpenSubmission(rows, row, idx)}
                              title="View submission code"
                              sx={styles.fileButton}
                            >
                              <CodeIcon aria-hidden sx={{ fontSize: 16, flexShrink: 0 }} />
                              <Box component="span" className="file-name" sx={styles.fileName}>
                                {row.fileName}
                              </Box>
                            </ButtonBase>
                          ) : (
                            <Box
                              component="span"
                              sx={{ ...styles.fileName, color: "text.secondary" }}
                              title="Code is published after the deadline"
                            >
                              {row.fileName}
                            </Box>
                          )}
                          {meta !== "" && (
                            <Box component="span" sx={styles.fileMeta}>
                              {meta}
                            </Box>
                          )}
                        </Box>
                      </Box>
                    );
                  })}
                </Box>
              )}
            </Box>
          );
        })}
      </Box>
    </Box>
  );
}
