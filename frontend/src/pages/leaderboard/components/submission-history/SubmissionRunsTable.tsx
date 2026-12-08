import {
  Box,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from "@mui/material";
import CheckCircleIcon from "@mui/icons-material/CheckCircle";
import CancelIcon from "@mui/icons-material/Cancel";
import { fmt } from "../../../../lib/utils/date";
import { formatMicroseconds } from "../../../../lib/utils/ranking";
import { getExitCodeMessage } from "../../../../lib/types/exit_code";
import { ReportCell } from "./ReportCell";
import type { UserSubmissionsResponse } from "../../../../api/api";

export type SubmissionRun = NonNullable<
  UserSubmissionsResponse["items"][number]["runs"]
>[number];

// --- Child table for runs (rendered inside Collapse) ---
export function SubmissionRunsTable({ runs }: { runs: SubmissionRun[] }) {
  return (
    <Table size="small" aria-label="runs table">
      <TableHead>
        <TableRow>
          <TableCell>Start</TableCell>
          <TableCell>End</TableCell>
          <TableCell>Mode</TableCell>
          <TableCell>Passed</TableCell>
          <TableCell>Score</TableCell>
          <TableCell>Debug Info</TableCell>
          <TableCell>Report</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {runs.map((r, idx) => {
          const exitCode = r.meta?.["exit_code"];
          const debug_info = {
            stderr: r.meta?.["stderr"],
            success: r.meta?.["success"],
            exit_code: exitCode,
            exit_code_info:
              typeof exitCode === "number" ? getExitCodeMessage(exitCode) : null,
            duration: r.meta?.["duration"],
          };

          const rawLog = r.report?.["log"];
          const report =
            typeof rawLog === "string" && rawLog !== "" ? rawLog : null;

          return (
            <TableRow key={`${r.start_time}-${idx}`}>
              <TableCell>{fmt(r.start_time)}</TableCell>
              <TableCell>{fmt(r.end_time)}</TableCell>
              <TableCell>{r.mode}</TableCell>
              <TableCell>
                {" "}
                {r.passed ? (
                  <CheckCircleIcon color="success" fontSize="small" />
                ) : (
                  <CancelIcon color="error" fontSize="small" />
                )}
              </TableCell>
              <TableCell>
                {r.score != null ? formatMicroseconds(r.score) : "N/A"}
              </TableCell>
              <TableCell>
                {r.meta ? (
                  <Tooltip
                    title={
                      <Box
                        component="pre"
                        sx={{
                          m: 0,
                          p: 1,
                          fontSize: 12,
                          maxWidth: 480,
                          whiteSpace: "pre-wrap",
                        }}
                      >
                        <span>{JSON.stringify(debug_info, null, 2)}</span>
                      </Box>
                    }
                  >
                    <Typography variant="body2" sx={{ cursor: "pointer" }}>
                      details
                    </Typography>
                  </Tooltip>
                ) : (
                  "—"
                )}
              </TableCell>
              <ReportCell report={report} />
            </TableRow>
          );
        })}
        {runs.length === 0 && (
          <TableRow>
            <TableCell colSpan={7} align="center" sx={{ opacity: 0.7 }}>
              No runs detected, please refresh the table if submission signal
              is not final. If this is a bug, please report it.
            </TableCell>
          </TableRow>
        )}
      </TableBody>
    </Table>
  );
}
