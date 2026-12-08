import { useEffect, useRef } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import {
  Box,
  Button,
  InputAdornment,
  TextField,
  Typography,
} from "@mui/material";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import SearchIcon from "@mui/icons-material/Search";
import type { LeaderboardSummary } from "../../../api/api";
import { ColoredSquare } from "../../../components/common/ColoredSquare";
import { monoFontFamily } from "../../../components/common/styles/theme";
import { groupCompletedLeaderboards, type CompetitionGroup } from "../competitions";
import LeaderboardTile from "./LeaderboardTile";
import { SectionHeader } from "./SectionHeader";
import { tileGridStyle } from "./homeStyles";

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
          variant="text"
          size="small"
          sx={{ mb: 2, ml: -1 }}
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
            <Box sx={tileGridStyle}>
              {selected.leaderboards.map((leaderboard) => (
                <LeaderboardTile
                  key={leaderboard.id}
                  leaderboard={leaderboard}
                  expired
                  now={now}
                />
              ))}
            </Box>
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
      <SectionHeader
        title="Completed Competitions"
        count={competitions.length}
        description="Browse past competitions and their leaderboard results."
        actions={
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
            sx={{ width: { xs: "100%", sm: 320 } }}
          />
        }
      />
      {matches.length === 0 ? (
        <Typography color="text.secondary" role="status">
          No completed competitions match your search.
        </Typography>
      ) : (
        <Box
          component="ul"
          sx={{
            listStyle: "none",
            m: 0,
            p: 0,
            border: 1,
            borderColor: "divider",
            borderRadius: "10px",
            bgcolor: "background.paper",
            overflow: "hidden",
          }}
        >
          {matches.map((competition) => (
            <Box
              component="li"
              key={competition.id}
              sx={{ "& + &": { borderTop: 1, borderColor: "divider" } }}
            >
              <CompetitionRow
                competition={competition}
                to={competitionUrl(competition.id)}
              />
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
}

// One archive row: the competition, its members, how many there are, and when it ended.
function CompetitionRow({
  competition,
  to,
}: {
  competition: CompetitionGroup;
  to: string;
}) {
  // A fallback group is titled after its only board; don't repeat the name.
  const memberNames = competition.leaderboards
    .map((leaderboard) => leaderboard.name)
    .filter((name) => name !== competition.title);
  return (
    <Box
      component={Link}
      to={to}
      sx={{
        display: "grid",
        gridTemplateColumns: {
          xs: "auto minmax(0, 1fr) auto",
          sm: "minmax(0, 1fr) 9rem 7rem auto",
        },
        gridTemplateAreas: {
          xs: '"title title arrow" "count ended arrow"',
          sm: '"title count ended arrow"',
        },
        alignItems: "center",
        columnGap: { xs: 1.5, sm: 2 },
        rowGap: 0.5,
        px: 2,
        py: 1.5,
        color: "inherit",
        textDecoration: "none",
        transition: "background-color 120ms",
        "&:hover": { bgcolor: "action.hover" },
        "&:focus-visible": {
          outline: "2px solid",
          outlineColor: "primary.main",
          outlineOffset: -2,
        },
      }}
    >
      <Box sx={{ gridArea: "title", minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
          <ColoredSquare name={competition.id} />
          <Typography component="h3" sx={{ fontWeight: 600, overflowWrap: "anywhere" }}>
            {competition.title}
          </Typography>
        </Box>
        {memberNames.length > 0 && (
          <Typography
            noWrap
            color="text.secondary"
            sx={{ fontFamily: monoFontFamily, fontSize: "0.75rem", mt: 0.25, pl: 2.25 }}
          >
            {memberNames.join("  ")}
          </Typography>
        )}
      </Box>
      <Typography
        variant="body2"
        color="text.secondary"
        sx={{ gridArea: "count", pl: { xs: 2.25, sm: 0 }, fontVariantNumeric: "tabular-nums" }}
      >
        {leaderboardCount(competition.leaderboards.length)}
      </Typography>
      <Typography
        variant="body2"
        color="text.secondary"
        sx={{ gridArea: "ended", fontVariantNumeric: "tabular-nums" }}
      >
        {endedLabel(competition.latestDeadline)}
      </Typography>
      <ChevronRightIcon fontSize="small" sx={{ gridArea: "arrow", color: "text.secondary" }} />
    </Box>
  );
}

function endedLabel(deadline: string) {
  return Number.isFinite(Date.parse(deadline))
    ? `Ended ${endedDate.format(new Date(deadline))}`
    : "Completed";
}
