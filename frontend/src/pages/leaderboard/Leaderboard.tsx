import {
  Box,
  Card,
  CardContent,
  Stack,
  styled,
  Tab,
  Tabs,
  Typography,
  Button,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import { lazy, memo, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { fetchLeaderBoard, type LeaderboardDetail } from "../../api/api";
import { fetcherApiCallback } from "../../lib/hooks/useApi";
import { isExpired, toDateLocal } from "../../lib/date/utils";
import RankingsList from "./components/RankingLists";
import CodeBlock from "../../components/codeblock/CodeBlock";
import MarkdownRenderer from "../../components/markdown-renderer/MarkdownRenderer";
import { ErrorAlert } from "../../components/alert/ErrorAlert";
import { useParams, useSearchParams } from "react-router-dom";
import Loading from "../../components/common/loading";
import { ConstrainedContainer } from "../../components/app-layout/ConstrainedContainer";
import { useAuthStore } from "../../lib/store/authStore";
import SubmissionHistorySection from "./components/submission-history/SubmissionHistorySection";
import {
  SubmissionSidebarActionsContext,
  useSubmissionSidebar,
} from "./components/SubmissionSidebarContext";
import SubmissionCodeSidebar from "./components/SubmissionCodeSidebar";
import TerminalIcon from "@mui/icons-material/Terminal";
import FirstSubmissionDialog from "../../components/submission/FirstSubmissionDialog";

const UserTrendChart = lazy(() => import("./components/UserTrendChart"));
const DEFAULT_SIDEBAR_WIDTH = 600;

export const CardTitle = styled(Typography)(() => ({
  fontSize: "1.5rem",
  fontWeight: "bold",
}));

type TabKey = "rankings" | "reference" | "submission";

function parseTab(raw: string | null): TabKey {
  switch (raw?.toLowerCase()) {
    case "reference":
      return "reference";
    case "submission":
      return "submission";
    default:
      return "rankings";
  }
}

// The trend chart starts on the GPU with the most ranked users, showing its top five.
function pickDefaultTrend(rankings: LeaderboardDetail["rankings"]) {
  let best: { gpuType: string; entries: LeaderboardDetail["rankings"][string] } | null = null;
  for (const [gpuType, entries] of Object.entries(rankings)) {
    if (best === null || entries.length > best.entries.length) best = { gpuType, entries };
  }
  if (best === null) return { defaultGpuType: null, defaultUsers: [] };
  return {
    defaultGpuType: best.gpuType,
    defaultUsers: best.entries
      .slice(0, 5)
      .filter((entry) => entry.user_id !== "" && entry.user_name !== "")
      .map((entry) => ({ userId: entry.user_id, username: entry.user_name })),
  };
}

// Tab accessibility props
function a11yProps(tabKey: TabKey) {
  return {
    id: `leaderboard-tab-${tabKey}`,
    "aria-controls": `leaderboard-tabpanel-${tabKey}`,
  };
}

// Panel wrapper for tab content
function TabPanel(props: {
  children?: React.ReactNode;
  value: string;
  tabKey: string;
}) {
  const { children, value, tabKey, ...other } = props;
  return (
    <div
      role="tabpanel"
      hidden={value !== tabKey}
      id={`leaderboard-tabpanel-${tabKey}`}
      aria-labelledby={`leaderboard-tab-${tabKey}`}
      {...other}
    >
      {value === tabKey && <Box sx={{ pt: 2 }}>{children}</Box>}
    </div>
  );
}

// Inner component
const LeaderboardContent = memo(function LeaderboardContent({
  leaderboardId,
}: {
  leaderboardId: string;
}) {
  const { data, loading, error, errorStatus, call } =
    fetcherApiCallback(fetchLeaderBoard);
  const me = useAuthStore((s) => s.me);
  const sessionUser = me !== null && me.authenticated ? me.user : null;

  // Sync tab state with query parameter
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<TabKey>(() => parseTab(searchParams.get("tab")));
  const [isQuickStartOpen, setIsQuickStartOpen] = useState(false);

  useEffect(() => {
    const current = searchParams.get("tab");
    if (current !== tab) {
      const next = new URLSearchParams(searchParams);
      next.set("tab", tab);
      setSearchParams(next, { replace: true });
    }
  }, [tab, searchParams, setSearchParams]);

  // Fetch leaderboard data
  useEffect(() => {
    void call(leaderboardId);
  }, [leaderboardId, call]);

  // The ranking response already identifies users. Avoid five username-search
  // requests (which can also pick the wrong account when names collide).
  // Memoized for identity: UserTrendChart re-applies defaults when they change.
  const rankings = data?.rankings;
  const { defaultUsers, defaultGpuType } = useMemo(
    () => pickDefaultTrend(rankings ?? {}),
    [rankings],
  );

  if (error !== null) return <ErrorAlert status={errorStatus} message={error} />;
  if (loading || data === null) return <Loading />;

  const expired = isExpired(data.deadline);

  const toDeadlineLocal = (raw: string) => {
    const verb = isExpired(raw) ? "Ended" : "Ends";
    return `${verb} ${toDateLocal(raw)}`;
  };

  return (
    <ConstrainedContainer>
      <Box>
        {/* Header with title, deadline, and CLI guide */}
        <Stack
          direction={{ xs: "column", sm: "row" }}
          justifyContent="space-between"
          alignItems={{ xs: "flex-start", sm: "center" }}
          gap={2}
          mb={2}
        >
          <Stack
            direction={{ xs: "column", md: "row" }}
            alignItems={{ xs: "flex-start", md: "baseline" }}
            gap={1}
            sx={{ minWidth: 0, maxWidth: "100%" }}
          >
            <h1 style={{ margin: 0, overflowWrap: "anywhere" }}>{data.name}</h1>
            <Typography variant="body2" color="text.secondary">
              {toDeadlineLocal(data.deadline)}
            </Typography>
          </Stack>
          {!expired && (
            <Button
              variant="outlined"
              startIcon={<TerminalIcon />}
              onClick={() => setIsQuickStartOpen(true)}
              sx={{
                borderRadius: 2,
                px: 2,
                py: 1,
                fontWeight: "bold",
                textTransform: "none",
                flexShrink: 0,
                maxWidth: "100%",
              }}
            >
              Make your first submission
            </Button>
          )}
        </Stack>

        <FirstSubmissionDialog
          open={isQuickStartOpen}
          onClose={() => setIsQuickStartOpen(false)}
        />
        <Grid marginBottom={2}>
          <Card>
            <CardContent>
              <details>
                <summary style={{ cursor: "pointer", fontWeight: "bold", fontSize: "1.5rem" }}>
                  Description
                </summary>
                <MarkdownRenderer content={data.description} />
                {data.benchmarks.length > 0 && (
                  <details>
                    <summary style={{ cursor: "pointer", fontWeight: "bold", marginTop: 16 }}>
                      Benchmark Shapes
                    </summary>
                    <ul>
                      {data.benchmarks.map((b, i) => (
                        <li key={i}>
                          <code>{JSON.stringify(Object.fromEntries(Object.entries(b).filter(([k]) => k !== "seed")))}</code>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </details>
            </CardContent>
          </Card>
        </Grid>

        {/* Tab navigation */}
        <Box sx={{ borderBottom: 1, borderColor: "divider" }}>
          <Tabs
            value={tab}
            onChange={(_, v: string) => setTab(parseTab(v))}
            aria-label="Leaderboard Tabs"
            variant="scrollable"
            scrollButtons
            allowScrollButtonsMobile
          >
            <Tab label="Rankings" value="rankings" {...a11yProps("rankings")} />
            <Tab label="Starter Code" value="reference" {...a11yProps("reference")} />
            <Tab label="Submission History" value="submission" {...a11yProps("submission")} />
          </Tabs>
        </Box>

        {/* Ranking Tab */}
        <TabPanel value={tab} tabKey="rankings">
          <Box>
            {Object.entries(data.rankings).length > 0 ? (
              <>
                <RankingsList
                  rankings={data.rankings}
                  leaderboardId={leaderboardId}
                  expired={expired}
                />
                <Box sx={{ my: 4, borderTop: 1, borderColor: "divider" }} />
                <Card>
                  <CardContent>
                    <CardTitle fontWeight="bold">Performance Trend</CardTitle>
                    <Suspense fallback={<Loading />}>
                      <UserTrendChart leaderboardId={leaderboardId} defaultUsers={defaultUsers} defaultGpuType={defaultGpuType} rankings={data.rankings} deadline={data.deadline} />
                    </Suspense>
                  </CardContent>
                </Card>
              </>
            ) : (
              <Box display="flex" flexDirection="column" alignItems="center" gap={2}>
                <Typography variant="h6" fontWeight="bold">
                  No Submission Yet
                </Typography>
                <Typography variant="body1">
                  {expired
                    ? "This competition has ended without submissions."
                    : "Be the first to submit a solution for this challenge!"}
                </Typography>
                {!expired && (
                  <Button
                    variant="outlined"
                    onClick={() => setIsQuickStartOpen(true)}
                    sx={{
                      borderRadius: 2,
                      textTransform: "none",
                    }}
                  >
                    Make your first submission
                  </Button>
                )}
              </Box>
            )}
          </Box>
        </TabPanel>

        {/* Starter Code Tab */}
        <TabPanel value={tab} tabKey="reference">
          <Card>
            <CardContent>
              <CardTitle fontWeight="bold">Starter Submission</CardTitle>
              <Box>
                {data.starter !== "" ? (
                  <CodeBlock code={data.starter} bordered />
                ) : (
                  <Typography variant="body2" color="text.secondary">
                    No starter submission is available for this problem.
                  </Typography>
                )}
              </Box>
            </CardContent>
          </Card>
        </TabPanel>

        {/* Submission History Tab */}
        <TabPanel value={tab} tabKey="submission">
          {sessionUser === null ? (
            <Typography>Log in to view your submission history.</Typography>
          ) : (
            <Card sx={{ mb: 2 }}>
              <CardContent>
                <CardTitle fontWeight="bold" sx={{ mb: 2 }}>Submission History</CardTitle>
                {/* Deadline Passed Message */}
                {expired && (
                  <Box mb={2} data-testid="deadline-passed-text">
                    <Typography variant="body1" color="text.secondary">
                      The submission deadline has passed. Your submission history is still available.
                    </Typography>
                  </Box>
                )}
                {/* History List */}
                {/* Keyed by user: the server scopes history to the session user. */}
                <SubmissionHistorySection
                  key={sessionUser.identity}
                  leaderboardId={leaderboardId}
                />
              </CardContent>
            </Card>
          )}
        </TabPanel>
      </Box>
    </ConstrainedContainer>
  );
});

export default function Leaderboard() {
  const { id } = useParams<{ id: string }>();
  if (id === undefined) {
    throw new Error("Leaderboard must be rendered under a route with an :id param");
  }
  // Everything below lives for one leaderboard: switching ids starts fresh
  // (data, tab, history page, open submission).
  return <LeaderboardPage key={id} leaderboardId={id} />;
}

// Owns the submission sidebar and lays it out next to the page content.
function LeaderboardPage({ leaderboardId }: { leaderboardId: string }) {
  const sidebar = useSubmissionSidebar();
  const [sidebarWidth, setSidebarWidth] = useState(DEFAULT_SIDEBAR_WIDTH);

  // Stable: the sidebar (re)binds window mouse listeners on its identity.
  const handleWidthChange = useCallback((newWidth: number) => {
    const maxWidth = window.innerWidth * 0.8;
    setSidebarWidth(Math.min(Math.max(newWidth, 300), maxWidth));
  }, []);

  return (
    <SubmissionSidebarActionsContext.Provider value={sidebar.actions}>
      <Box
        sx={{
          display: "flex",
          width: "100%",
        }}
      >
        <Box
          sx={{
            flex: 1,
            minWidth: 0,
            width: {
              xs: "100%",
              md:
                sidebar.selection === null
                  ? "100%"
                  : `calc(100% - ${sidebarWidth}px)`,
            },
            transition: "width 0.3s ease",
          }}
        >
          <LeaderboardContent leaderboardId={leaderboardId} />
        </Box>
        <SubmissionCodeSidebar
          selection={sidebar.selection}
          codes={sidebar.codes}
          onClose={sidebar.close}
          onStep={sidebar.step}
          width={sidebarWidth}
          onWidthChange={handleWidthChange}
        />
      </Box>
    </SubmissionSidebarActionsContext.Provider>
  );
}
