import {
  Box,
  Button,
  Typography,
} from "@mui/material";
import TerminalIcon from "@mui/icons-material/Terminal";
import Grid from "@mui/material/Grid";
import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { fetchLeaderboardSummaries, type LeaderboardSummary, type LeaderboardSummariesResponse } from "../../api/api";
import { fetcherApiCallback } from "../../lib/hooks/useApi";
import { ErrorAlert } from "../../components/alert/ErrorAlert";
import LeaderboardTile from "./components/LeaderboardTile";
import Loading from "../../components/common/loading";
import { ConstrainedContainer } from "../../components/app-layout/ConstrainedContainer";
import FirstSubmissionDialog from "../../components/submission/FirstSubmissionDialog";
import { isExpired } from "../../lib/date/utils";
import ArrowOutwardIcon from "@mui/icons-material/ArrowOutward";
import CompletedCompetitions from "./components/CompletedCompetitions";

const BEGINNER_PROBLEM_NAMES = new Set([
  "conv2d_v2",
  "grayscale_v2",
  "histogram_v2",
  "matmul_v2",
  "prefixsum_v2",
  "sort_v2",
  "vectoradd_v2",
  "vectorsum_v2",
  "conv2d_v3",
  "grayscale_v3",
  "histogram_v3",
  "matmul_v3",
  "prefixsum_v3",
  "sort_v3",
  "vectoradd_v3",
  "vectorsum_v3",
]);

function isBeginnerProblem(name: string): boolean {
  return BEGINNER_PROBLEM_NAMES.has(name.toLowerCase());
}

export default function Home() {
  const [searchParams] = useSearchParams();
  const [isQuickStartOpen, setIsQuickStartOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const useBeta = searchParams.has("use_beta");
  const forceRefresh = searchParams.has("force_refresh");

  const { data, loading, hasLoaded, error, errorStatus, call } =
    fetcherApiCallback<
      LeaderboardSummariesResponse,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      any[]
    >(fetchLeaderboardSummaries, undefined, {
      loadingGracePeriodMs: 200,
    });

  useEffect(() => {
    call(useBeta, forceRefresh);
  }, [call, useBeta, forceRefresh]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const leaderboards = data?.leaderboards || [];
  const isPrivateCompetition = (lb: LeaderboardSummary) =>
    lb.visibility === "closed";

  const activeCompetitions = leaderboards.filter(
    (lb) =>
      !isExpired(lb.deadline, now) &&
      !isBeginnerProblem(lb.name) &&
      !isPrivateCompetition(lb)
  );
  const beginnerProblems = leaderboards.filter(
    (lb) =>
      !isExpired(lb.deadline, now) &&
      isBeginnerProblem(lb.name) &&
      !isPrivateCompetition(lb)
  );
  const privateCompetitions = leaderboards.filter(
    (lb) => !isExpired(lb.deadline, now) && isPrivateCompetition(lb)
  );
  const closedCompetitions = leaderboards.filter((lb) =>
    isExpired(lb.deadline, now)
  );

  if (searchParams.has("competition")) {
    return (
      <ConstrainedContainer>
        {error ? (
          <ErrorAlert status={errorStatus} message={error} />
        ) : loading ? (
          <Loading />
        ) : hasLoaded ? (
          <CompletedCompetitions leaderboards={closedCompetitions} now={now} />
        ) : null}
      </ConstrainedContainer>
    );
  }

  return (
    <ConstrainedContainer>
      <Box>
        <Typography variant="h1" component="h1" sx={{ mb: 3 }}>
          Leaderboards
        </Typography>
        <FirstSubmissionDialog
          open={isQuickStartOpen}
          onClose={() => setIsQuickStartOpen(false)}
        />

        {error ? (
          <ErrorAlert status={errorStatus} message={error} />
        ) : !hasLoaded && !loading ? (
          null
        ) : loading ? (
          <Loading />
        ) : leaderboards.length > 0 ? (
          <Box>
            {/* Active Competitions */}
            {activeCompetitions.length > 0 && (
              <Box sx={{ mb: 5 }}>
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 2, flexWrap: "wrap", gap: 1 }}>
                  <Typography variant="h5" component="h2">
                    Active Competitions
                  </Typography>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={() => setIsQuickStartOpen(true)}
                    sx={{ textTransform: "none", fontWeight: 500 }}
                  >
                    Make your first submission
                  </Button>
                </Box>
                <Grid container spacing={3}>
                  {activeCompetitions.map((leaderboard) => (
                    <Grid size={{ xs: 12, sm: 6, md: 4, lg: 4 }} key={leaderboard.id}>
                      <LeaderboardTile leaderboard={leaderboard} now={now} />
                    </Grid>
                  ))}
                </Grid>
              </Box>
            )}

            {/* Getting Started */}
            {beginnerProblems.length > 0 && (
              <Box sx={{ mb: 5 }}>
                <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 0.5, flexWrap: "wrap", gap: 1 }}>
                  <Typography variant="h5" component="h2">
                    Getting Started
                  </Typography>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, flexWrap: "wrap" }}>
                    <Button
                      variant="outlined"
                      size="small"
                      href="https://github.com/gpu-mode/resource-stream"
                      target="_blank"
                      rel="noopener"
                      endIcon={<ArrowOutwardIcon sx={{ fontSize: 16 }} />}
                      sx={{ textTransform: "none", fontWeight: 500 }}
                    >
                      Resources
                    </Button>
                    <Button
                      variant="outlined"
                      size="small"
                      href="https://www.youtube.com/@GPUMODE/videos"
                      target="_blank"
                      rel="noopener"
                      endIcon={<ArrowOutwardIcon sx={{ fontSize: 16 }} />}
                      sx={{ textTransform: "none", fontWeight: 500 }}
                    >
                      Lectures
                    </Button>
                    <Button
                      variant="contained"
                      size="small"
                      startIcon={<TerminalIcon />}
                      onClick={() => setIsQuickStartOpen(true)}
                      sx={{ textTransform: "none", fontWeight: 500 }}
                    >
                      Make your first submission
                    </Button>
                  </Box>
                </Box>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  New to GPU programming? Start here.
                </Typography>
                <Grid container spacing={3}>
                  {beginnerProblems.map((leaderboard) => (
                    <Grid size={{ xs: 12, sm: 6, md: 4, lg: 4 }} key={leaderboard.id}>
                      <LeaderboardTile leaderboard={leaderboard} now={now} />
                    </Grid>
                  ))}
                </Grid>
              </Box>
            )}

            {/* Private Competitions */}
            {privateCompetitions.length > 0 && (
              <Box sx={{ mb: 5 }}>
                <Typography variant="h5" component="h2" sx={{ mb: 0.5 }}>
                  Private Competitions
                </Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                  Invite-only competitions with dedicated leaderboard pages.
                </Typography>
                <Grid container spacing={3}>
                  {privateCompetitions.map((leaderboard) => (
                    <Grid size={{ xs: 12, sm: 6, md: 4, lg: 4 }} key={leaderboard.id}>
                      <LeaderboardTile leaderboard={leaderboard} now={now} />
                    </Grid>
                  ))}
                </Grid>
              </Box>
            )}

            {/* Completed Competitions */}
            {closedCompetitions.length > 0 && (
              <CompletedCompetitions leaderboards={closedCompetitions} now={now} />
            )}
          </Box>
        ) : (
          <Typography variant="body1" color="text.secondary">
            No active leaderboards found.
          </Typography>
        )}
      </Box>
    </ConstrainedContainer>
  );
}
