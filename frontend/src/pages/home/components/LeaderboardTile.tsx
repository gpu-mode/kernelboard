import { Box, Card, Typography } from "@mui/material";
import { Link } from "react-router-dom";
import { RankBadge } from "../../../components/common/medal.tsx";
import { getTimeLeft, shouldHideTimeRemaining } from "../../../lib/date/utils.ts";
import { formatMicroseconds } from "../../../lib/utils/ranking.ts";
import { ColoredSquare } from "../../../components/common/ColoredSquare.tsx";
import { monoFontFamily } from "../../../components/common/styles/theme.tsx";
import { StatusLabel } from "../../../components/common/StatusLabel.tsx";

const shortDate = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

const styles = {
  card: {
    p: 0,
    textDecoration: "none",
    color: "inherit",
    height: "100%",
    display: "flex",
    flexDirection: "column",
    transition: "border-color 120ms, background-color 120ms",
    "&:hover": {
      borderColor: "text.secondary",
    },
    "&:focus-visible": {
      outline: "2px solid",
      outlineColor: "primary.main",
      outlineOffset: 2,
    },
  },
  head: {
    px: 2,
    pt: 1.75,
    pb: 1.5,
    display: "flex",
    flexDirection: "column",
    gap: 0.5,
  },
  meta: {
    fontFamily: monoFontFamily,
    fontSize: "0.75rem",
    color: "text.secondary",
  },
  podium: {
    mt: "auto",
    borderTop: 1,
    borderColor: "divider",
    px: 2,
    pt: 1,
    pb: 1.25,
  },
  podiumRow: {
    display: "flex",
    alignItems: "center",
    gap: 1,
    py: 0.375,
    minWidth: 0,
  },
  score: {
    ml: "auto",
    pl: 1,
    fontFamily: monoFontFamily,
    fontVariantNumeric: "tabular-nums",
    fontSize: "0.8125rem",
    whiteSpace: "nowrap",
  },
};

interface TopUser {
  rank: number;
  score: number;
  user_name: string;
}

interface LeaderboardData {
  id: number;
  name: string;
  deadline: string;
  gpu_types: string[];
  priority_gpu_type: string;
  top_users: TopUser[] | null;
}

interface LeaderboardTileProps {
  leaderboard: LeaderboardData;
  expired?: boolean;
  now?: Date;
}

export default function LeaderboardTile({ leaderboard, expired, now }: LeaderboardTileProps) {
  const timeLeft = getTimeLeft(leaderboard.deadline, now);
  // Deadlines over a year out are effectively always-open practice boards.
  const alwaysOpen = shouldHideTimeRemaining(leaderboard.deadline, now);
  const deadline = new Date(leaderboard.deadline);
  const deadlineText = Number.isNaN(deadline.getTime()) ? null : shortDate.format(deadline);
  const topUsers = leaderboard.top_users ?? [];

  return (
    <Card component={Link} to={`/leaderboard/${leaderboard.id}`} sx={styles.card}>
      <Box sx={styles.head}>
        <Box sx={{ display: "flex", alignItems: "center", gap: 1, minWidth: 0 }}>
          <ColoredSquare name={leaderboard.name} />
          <Typography
            component="h3"
            sx={{
              fontFamily: monoFontFamily,
              fontSize: "0.9375rem",
              fontWeight: 600,
              minWidth: 0,
              overflowWrap: "anywhere",
            }}
          >
            {leaderboard.name}
          </Typography>
          <Box sx={{ ml: "auto", flexShrink: 0 }}>
            <StatusLabel status={expired ? "ended" : alwaysOpen ? "open" : "live"} />
          </Box>
        </Box>
        <Typography sx={styles.meta}>{leaderboard.gpu_types.join(", ")}</Typography>
        {expired ? (
          deadlineText !== null && (
            <Typography variant="body2" color="text.secondary">
              {deadlineText}
            </Typography>
          )
        ) : alwaysOpen ? null : (
          <Box sx={{ display: "flex", flexWrap: "wrap", columnGap: 1, alignItems: "baseline" }}>
            <Typography variant="body2" sx={{ fontWeight: 500 }}>
              {timeLeft}
            </Typography>
            {deadlineText !== null && (
              <Typography variant="body2" color="text.secondary">
                · ends {deadlineText}
              </Typography>
            )}
          </Box>
        )}
      </Box>

      {topUsers.length > 0 && (
        <Box sx={styles.podium}>
          <Box sx={{ display: "flex", alignItems: "center", justifyContent: "space-between", mb: 0.5 }}>
            <Typography variant="overline" color="text.secondary" sx={{ textTransform: "uppercase" }}>
              Top
            </Typography>
            <Typography
              component="span"
              sx={{ ...styles.meta, px: 0.75, py: 0.125, borderRadius: "4px", bgcolor: "action.hover" }}
            >
              {leaderboard.priority_gpu_type}
            </Typography>
          </Box>
          {topUsers.map((user) => (
            <Box key={user.rank} sx={styles.podiumRow}>
              <RankBadge rank={user.rank} />
              <Typography
                variant="body2"
                noWrap
                sx={{ minWidth: 0, fontWeight: user.rank === 1 ? 600 : 400 }}
              >
                {/* Keep the row's height when the name is empty. */}
                {user.user_name === "" ? " " : user.user_name}
              </Typography>
              <Typography component="span" sx={styles.score}>
                {formatMicroseconds(user.score)}
              </Typography>
            </Box>
          ))}
        </Box>
      )}
    </Card>
  );
}
