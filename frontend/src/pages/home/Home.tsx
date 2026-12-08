import { Box, Button, Typography } from "@mui/material";
import TerminalIcon from "@mui/icons-material/Terminal";
import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { fetchLeaderboardSummaries, type LeaderboardSummary } from "../../api/api";
import { fetcherApiCallback } from "../../lib/hooks/useApi";
import { ErrorAlert } from "../../components/alert/ErrorAlert";
import LeaderboardTile from "./components/LeaderboardTile";
import Loading from "../../components/common/loading";
import { ConstrainedContainer } from "../../components/app-layout/ConstrainedContainer";
import FirstSubmissionDialog from "../../components/submission/FirstSubmissionDialog";
import { isExpired } from "../../lib/date/utils";
import ArrowOutwardIcon from "@mui/icons-material/ArrowOutward";
import CompletedCompetitions from "./components/CompletedCompetitions";
import { SectionHeader } from "./components/SectionHeader";
import { tileGridStyle } from "./components/homeStyles";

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
    fetcherApiCallback(fetchLeaderboardSummaries, undefined, {
      loadingGracePeriodMs: 200,
    });

  useEffect(() => {
    // call() reports failures through `error`/`errorStatus`; it never rejects.
    void call(useBeta, forceRefresh);
  }, [call, useBeta, forceRefresh]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const leaderboards = data?.leaderboards ?? [];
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
        {error !== null ? (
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
        <Box sx={{ mb: 4 }}>
          <Typography variant="h1" component="h1">
            Leaderboards
          </Typography>
          <Typography color="text.secondary" sx={{ mt: 1, maxWidth: 640 }}>
            GPU kernel competitions. Submit a kernel, get benchmarked on real
            hardware, and climb the rankings.
          </Typography>
        </Box>
        <FirstSubmissionDialog
          open={isQuickStartOpen}
          onClose={() => setIsQuickStartOpen(false)}
        />

        {error !== null ? (
          <ErrorAlert status={errorStatus} message={error} />
        ) : !hasLoaded && !loading ? (
          null
        ) : loading ? (
          <Loading />
        ) : leaderboards.length > 0 ? (
          <Box>
            {activeCompetitions.length > 0 && (
              <CompetitionSection
                title="Active Competitions"
                leaderboards={activeCompetitions}
                now={now}
                actions={
                  <Button size="small" onClick={() => setIsQuickStartOpen(true)}>
                    Make your first submission
                  </Button>
                }
              />
            )}

            {beginnerProblems.length > 0 && (
              <CompetitionSection
                title="Getting Started"
                description="New to GPU programming? Start here."
                leaderboards={beginnerProblems}
                now={now}
                actions={
                  <>
                    <Button
                      size="small"
                      href="https://github.com/gpu-mode/resource-stream"
                      target="_blank"
                      rel="noopener"
                      endIcon={<ArrowOutwardIcon sx={{ fontSize: 16 }} />}
                    >
                      Resources
                    </Button>
                    <Button
                      size="small"
                      href="https://www.youtube.com/@GPUMODE/videos"
                      target="_blank"
                      rel="noopener"
                      endIcon={<ArrowOutwardIcon sx={{ fontSize: 16 }} />}
                    >
                      Lectures
                    </Button>
                    <Button
                      variant="contained"
                      size="small"
                      startIcon={<TerminalIcon />}
                      onClick={() => setIsQuickStartOpen(true)}
                    >
                      Make your first submission
                    </Button>
                  </>
                }
              />
            )}

            {privateCompetitions.length > 0 && (
              <CompetitionSection
                title="Private Competitions"
                description="Invite-only competitions with dedicated leaderboard pages."
                leaderboards={privateCompetitions}
                now={now}
              />
            )}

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

function CompetitionSection({
  title,
  description,
  leaderboards,
  now,
  actions,
}: {
  title: string;
  description?: string;
  leaderboards: LeaderboardSummary[];
  now: Date;
  actions?: ReactNode;
}) {
  return (
    <Box component="section" sx={{ mb: 6 }}>
      <SectionHeader
        title={title}
        count={leaderboards.length}
        description={description}
        actions={actions}
      />
      <Box sx={tileGridStyle}>
        {leaderboards.map((leaderboard) => (
          <LeaderboardTile key={leaderboard.id} leaderboard={leaderboard} now={now} />
        ))}
      </Box>
    </Box>
  );
}
