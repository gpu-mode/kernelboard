import { Fragment, useEffect, useState } from "react";
import {
  Box,
  Typography,
  IconButton,
  Alert,
  Tooltip,
  TableContainer,
  Table,
  TableHead,
  TableRow,
  TableCell,
  TableBody,
  TablePagination,
  Collapse,
  Paper,
  Skeleton,
  Button,
} from "@mui/material";
import RefreshIcon from "@mui/icons-material/Refresh";
import {
  fetchUserSubmissions,
  type UserSubmissionsResponse,
} from "../../../../api/api";
import { fetcherApiCallback } from "../../../../lib/hooks/useApi";
import SubmissionStatusChip from "./SubmissionStatusChip";
import SubmissionDoneCell from "./SubmissionDoneCell";
import { fmt } from "../../../../lib/utils/date";
import { SubmissionRunsTable } from "./SubmissionRunsTable";

type Submission = UserSubmissionsResponse["items"][number];

// Callers key this component by user, so a different session user starts fresh.
type Props = {
  leaderboardId: string;
  pageSize?: number;
};

// The one thing the fetch effect follows. Paging and refreshing both replace it,
// so each produces exactly one fetch, and `requestedAt` is the last refresh time.
type HistoryRequest = { page: number; requestedAt: Date };

const STALE_AFTER_MS = 10 * 60 * 1000;

function fileLabel(s: Submission): string {
  const name = s.file_name ?? "";
  return name === "" ? `Submission #${s.submission_id}` : name;
}

// No status and an empty status both mean "nothing recorded".
function parseStatus(raw: string | null | undefined): string | null {
  const status = raw ?? "";
  return status === "" ? null : status;
}

const styles = {
  reportButton: {
    textTransform: "none",
    borderRadius: 2,
    bgcolor: "#F472B6",
    color: "#fff",
    "&:hover": { bgcolor: "#EC4899" },
  },
  reportButtonOpen: {
    textTransform: "none",
    borderRadius: 2,
    bgcolor: "#A78BFA",
    color: "#fff",
    "&:hover": { bgcolor: "#8B5CF6" },
  },
  refreshSection: {
    display: "flex",
    alignItems: "center",
  },
  root: {
    width: "100%",
    p: 2,
    display: "flex",
    flexDirection: "column",
    height: "100%",
  },
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    mb: 1,
  },
  listWrapper: {
    flex: 1,
    overflowY: "auto",
    mt: 1,
  },
  footer: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    mt: 1,
  },
} as const;

export default function SubmissionHistorySection({
  leaderboardId,
  pageSize = 10,
}: Props) {
  const [request, setRequest] = useState<HistoryRequest>(() => ({
    page: 1,
    requestedAt: new Date(),
  }));
  const requestPage = (page: number) => {
    setRequest({ page, requestedAt: new Date() });
  };

  // track which rows are expanded (by submission_id)
  const [openMap, setOpenMap] = useState<Record<number, boolean>>({});
  const [now, setNow] = useState(Date.now());

  const { data, loading, error, errorStatus, call } =
    fetcherApiCallback(fetchUserSubmissions);

  useEffect(() => {
    void call(leaderboardId, request.page, pageSize);
  }, [leaderboardId, pageSize, call, request]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, []);

  const totalPages =
    data !== null && data.limit > 0
      ? Math.max(1, Math.ceil(data.total / data.limit))
      : 1;
  const items: Submission[] = data?.items ?? [];
  const total = data?.total ?? 0;

  // clamp page if server says there are fewer pages now
  useEffect(() => {
    if (request.page > totalPages) {
      setRequest({ page: totalPages, requestedAt: new Date() });
    }
  }, [totalPages, request.page]);

  const tooOld = now - request.requestedAt.getTime() > STALE_AFTER_MS;
  const start = (request.page - 1) * pageSize + 1;
  const end = Math.min(request.page * pageSize, total);
  const showingRange = total === 0 ? "0" : `${start}-${end} / ${total}`;
  const errorText =
    error === null
      ? null
      : `Failed to load submissions${errorStatus !== null && errorStatus > 0 ? ` (${errorStatus})` : ""}: ${error}`;

  // toggle handler
  const toggleRow = (id: number) => {
    setOpenMap((m) => ({ ...m, [id]: m[id] !== true }));
  };

  const sortedItems = [...items].sort(
    (a, b) => Date.parse(b.submitted_at) - Date.parse(a.submitted_at),
  );

  const SKELETON_ROWS = 8;
  const hasData = items.length > 0;
  const isRefreshing = loading && hasData;
  const isEmpty = !loading && errorText === null && items.length === 0;

  return (
    <Box sx={styles.root} data-testid="submission-history-section">
      {/* Header */}
      <Box sx={styles.header}>
        <Typography variant="h6">Your submission history</Typography>
        <Box sx={styles.refreshSection}>
          <Typography variant="body2">
            Last refreshed at {request.requestedAt.toLocaleTimeString()}{" "}
            {tooOld && <span>(&gt; 10 mins ago)</span>}
          </Typography>
          <Tooltip title="Refresh">
            <IconButton
              onClick={() => requestPage(request.page)}
              size="small"
              sx={{ mr: 1 }}
              disabled={loading}
            >
              <RefreshIcon />
            </IconButton>
          </Tooltip>
        </Box>
      </Box>

      {/* Loading / Error */}
      {!loading && errorText !== null && (
        <Alert severity="error" sx={{ my: 2 }}>
          {errorText}
        </Alert>
      )}

      {/* Table */}
      <Box sx={styles.listWrapper}>
        {isEmpty && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            No submissions.
          </Typography>
        )}
        <TableContainer
          component={Paper}
          variant="outlined"
          sx={{
            height: 500,
            overflowY: "scroll",
            transition: "opacity .2s",
            opacity: isRefreshing ? 0.7 : 1,
          }}
        >
          <Table
            stickyHeader
            size="small"
            aria-label="submission table"
            sx={{
              tableLayout: "fixed",
              width: "100%",
              minWidth: 500,
            }}
          >
            <TableHead>
              <TableRow>
                <TableCell width="10%">Id</TableCell>
                <TableCell width="15%">File</TableCell>
                <TableCell width="15%">Submitted At</TableCell>
                <TableCell width="10%">Submission Signal</TableCell>
                <TableCell width="10%" align="center">
                  Finished
                </TableCell>
                <TableCell width="10%">Run Reports</TableCell>
              </TableRow>
            </TableHead>
            <TableBody>
              {/* loading to keep the same skeleton to make sure ui does not jump*/}
              {loading && (
                <>
                  {Array.from({
                    length: Math.max(SKELETON_ROWS, hasData ? items.length : 0),
                  }).map((_, i) => (
                    <TableRow key={`sk-${i}`} sx={{ height: 44 }}>
                      <TableCell colSpan={5}>
                        <Box
                          sx={{ display: "flex", gap: 1, alignItems: "center" }}
                        >
                          <Skeleton variant="circular" width={20} height={20} />
                          <Skeleton variant="text" sx={{ flex: 1 }} />
                        </Box>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!hasData &&
                    Array.from({ length: SKELETON_ROWS }).map((_, i) => (
                      <TableRow key={`sk2-${i}`} sx={{ height: 44 }}>
                        <TableCell colSpan={5}>
                          <Skeleton variant="rectangular" height={24} />
                        </TableCell>
                      </TableRow>
                    ))}
                </>
              )}
              {/* render item as normal */}
              {!loading &&
                errorText === null &&
                sortedItems.map((s) => {
                  const runs = s.runs ?? [];
                  const hasRuns = runs.length > 0;
                  const open = openMap[s.submission_id] === true;
                  const status = parseStatus(s.status);
                  return (
                    <Fragment key={s.submission_id}>
                      <TableRow hover sx={{ height: 44 }}>
                        <TableCell>{s.submission_id}</TableCell>
                        <TableCell>
                          {fileLabel(s)}
                        </TableCell>
                        <TableCell>{fmt(s.submitted_at)}</TableCell>
                        <TableCell>
                          <SubmissionStatusChip status={status} />
                        </TableCell>
                        <TableCell align="center">
                          <SubmissionDoneCell
                            done={s.submission_done}
                            status={status}
                          />
                        </TableCell>
                        <TableCell>
                          {hasRuns ? (
                            <Button
                              size="small"
                              onClick={() => toggleRow(s.submission_id)}
                              sx={
                                open
                                  ? styles.reportButtonOpen
                                  : styles.reportButton
                              }
                            >
                              <Typography variant="body2">
                                {open ? "hide" : `open(${runs.length})`}
                              </Typography>
                            </Button>
                          ) : (
                            "N/A"
                          )}
                        </TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell colSpan={5} sx={{ p: 0 }}>
                          <Collapse in={open} timeout="auto" unmountOnExit>
                            <Box sx={{ p: 2, pt: 1 }}>
                              <Typography variant="subtitle2" sx={{ mb: 1.5 }}>
                                Runs ({runs.length})
                              </Typography>
                              <SubmissionRunsTable runs={runs} />
                            </Box>
                          </Collapse>
                        </TableCell>
                      </TableRow>
                    </Fragment>
                  );
                })}

              {/* non loading but still keep this for skeleton */}
              {isEmpty && (
                <TableRow sx={{ height: 44 }}>
                  <TableCell colSpan={5}>
                    <Typography variant="body2" color="text.secondary">
                      No data.
                    </Typography>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </TableContainer>
      </Box>

      {/* Footer: pagination + range */}
      <Box sx={styles.footer}>
        <Typography variant="caption" color="text.secondary">
          {showingRange}
        </Typography>
        <TablePagination
          component="div"
          count={total}
          page={request.page - 1} // TablePagination is 0-based
          onPageChange={(_, p0) => {
            if (!loading) requestPage(p0 + 1);
          }}
          rowsPerPage={pageSize}
          onRowsPerPageChange={() => {}}
          rowsPerPageOptions={[pageSize]}
          showFirstButton
          showLastButton
          disabled={loading || total <= pageSize}
        />
      </Box>
    </Box>
  );
}
