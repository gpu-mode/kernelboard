import { useEffect, useRef } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  InputAdornment,
  TextField,
  Typography,
} from "@mui/material";
import Grid from "@mui/material/Grid";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import SearchIcon from "@mui/icons-material/Search";
import type { LeaderboardSummary } from "../../../api/api";
import { ColoredSquare } from "../../../components/common/ColoredSquare";
import { groupCompletedLeaderboards } from "../competitions";
import LeaderboardTile from "./LeaderboardTile";

type Props = {
  leaderboards: LeaderboardSummary[];
  now: Date;
};

const endedDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  year: "numeric",
});

function leaderboardCount(count: number) {
  return `${count} leaderboard${count === 1 ? "" : "s"}`;
}

export default function CompletedCompetitions({ leaderboards, now }: Props) {
  const [searchParams, setSearchParams] = useSearchParams();
  const { hash } = useLocation();
  const selectedId = searchParams.get("competition");
  // A missing param and an empty one both mean "no search".
  const search = searchParams.get("archive_search") ?? "";
  const headingRef = useRef<HTMLHeadingElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const competitions = groupCompletedLeaderboards(leaderboards);
  const selected = competitions.find(
    (competition) => competition.id === selectedId,
  );

  useEffect(() => {
    if (selectedId !== null) headingRef.current?.focus();
    else if (hash === "#completed-competitions") sectionRef.current?.focus();
  }, [selectedId, hash]);

  // null: the archive list itself.
  const competitionUrl = (id: string | null) => {
    const params = new URLSearchParams(searchParams);
    if (id === null) params.delete("competition");
    else params.set("competition", id);
    const query = params.toString();
    return `/home${query === "" ? "" : `?${query}`}${id === null ? "#completed-competitions" : ""}`;
  };

  if (selectedId !== null) {
    return (
      <Box>
        <Button
          component={Link}
          to={competitionUrl(null)}
          startIcon={<ArrowBackIcon />}
          sx={{ mb: 2, textTransform: "none" }}
        >
          All completed competitions
        </Button>
        <Typography
          variant="h1"
          component="h1"
          ref={headingRef}
          tabIndex={-1}
          sx={{ mb: 1, outline: "none", overflowWrap: "anywhere" }}
        >
          {selected === undefined ? "Competition not found" : selected.title}
        </Typography>
        {selected ? (
          <>
            <Typography color="text.secondary" sx={{ mb: 3 }}>
              {leaderboardCount(selected.leaderboards.length)} · Completed
              results
            </Typography>
            <Grid container spacing={3}>
              {selected.leaderboards.map((leaderboard) => (
                <Grid
                  size={{ xs: 12, sm: 6, md: 4, lg: 4 }}
                  key={leaderboard.id}
                >
                  <LeaderboardTile
                    leaderboard={leaderboard}
                    expired
                    now={now}
                  />
                </Grid>
              ))}
            </Grid>
          </>
        ) : (
          <Typography color="text.secondary">
            This competition has no completed leaderboards available. Browse all
            completed competitions to find results.
          </Typography>
        )}
      </Box>
    );
  }

  const query = search.trim().toLowerCase();
  const matches = competitions.filter(
    (competition) =>
      competition.title.toLowerCase().includes(query) ||
      competition.leaderboards.some((leaderboard) =>
        leaderboard.name.toLowerCase().includes(query),
      ),
  );

  return (
    <Box
      component="section"
      id="completed-competitions"
      ref={sectionRef}
      tabIndex={-1}
      sx={{ outline: "none" }}
    >
      <Box
        sx={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: { xs: "stretch", sm: "center" },
          flexDirection: { xs: "column", sm: "row" },
          gap: 2,
          mb: 3,
        }}
      >
        <Box>
          <Typography variant="h5" component="h2" sx={{ mb: 0.5 }}>
            Completed Competitions
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Browse past competitions and their leaderboard results.
          </Typography>
        </Box>
        <TextField
          label="Search completed competitions"
          placeholder="Competition or leaderboard name"
          size="small"
          value={search}
          onChange={(event) => {
            const params = new URLSearchParams(searchParams);
            if (event.target.value !== "")
              params.set("archive_search", event.target.value);
            else params.delete("archive_search");
            setSearchParams(params, { replace: true });
          }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" />
                </InputAdornment>
              ),
            },
          }}
          sx={{ width: { xs: "100%", sm: 320 }, flexShrink: 0 }}
        />
      </Box>
      {matches.length === 0 ? (
        <Typography color="text.secondary" role="status">
          No completed competitions match your search.
        </Typography>
      ) : (
        <Grid container spacing={3}>
          {matches.map((competition) => (
            <Grid size={{ xs: 12, sm: 6, md: 4, lg: 4 }} key={competition.id}>
              <Card
                component={Link}
                to={competitionUrl(competition.id)}
                sx={{
                  display: "flex",
                  height: "100%",
                  textDecoration: "none",
                  color: "inherit",
                  transition: "border-color 0.2s, transform 0.2s",
                  "&:hover": {
                    borderColor: "primary.main",
                    transform: "translateY(-2px)",
                  },
                  "&:focus-visible": {
                    outline: "2px solid",
                    outlineColor: "primary.main",
                    outlineOffset: 3,
                  },
                }}
              >
                <CardContent
                  sx={{
                    display: "flex",
                    flexDirection: "column",
                    width: "100%",
                    minHeight: 205,
                    p: 3,
                  }}
                >
                  <Box
                    sx={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 1,
                      mb: 2,
                    }}
                  >
                    <ColoredSquare name={competition.id} size={20} />
                    <Chip
                      label={leaderboardCount(competition.leaderboards.length)}
                      size="small"
                      sx={{ bgcolor: "action.hover", color: "text.secondary" }}
                    />
                  </Box>
                  <Typography
                    component="h3"
                    variant="h6"
                    sx={{ mb: 2, lineHeight: 1.4, overflowWrap: "anywhere" }}
                  >
                    {competition.title}
                  </Typography>
                  <Box
                    sx={{
                      mt: "auto",
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      gap: 1,
                    }}
                  >
                    <Typography variant="body2" color="text.secondary">
                      {Number.isFinite(Date.parse(competition.latestDeadline))
                        ? `Ended ${endedDate.format(new Date(competition.latestDeadline))}`
                        : "Completed"}
                    </Typography>
                    <ArrowForwardIcon
                      fontSize="small"
                      sx={{ color: "text.secondary" }}
                    />
                  </Box>
                </CardContent>
              </Card>
            </Grid>
          ))}
        </Grid>
      )}
    </Box>
  );
}
