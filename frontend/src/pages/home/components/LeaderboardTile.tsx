import { Box, Card, CardContent, Chip, type Theme, Typography } from "@mui/material";
import { Link } from "react-router-dom";
import { getMedalIcon } from "../../../components/common/medal.tsx";
import { getTimeLeft, shouldHideTimeRemaining } from "../../../lib/date/utils.ts";
import { formatMicroseconds } from "../../../lib/utils/ranking.ts";
import { ColoredSquare } from "../../../components/common/ColoredSquare.tsx";

const styles = {
  leaderboardCard: {
    textDecoration: "none",
    color: "inherit",
    height: "100%",
    display: "flex",
    flexDirection: "column",
    transition:
      "transform 0.2s ease-in-out, box-shadow 0.2s ease-in-out, border-color 0.2s ease-in-out",
    "&:hover": {
      transform: "translateY(-2px)",
      boxShadow: "0 4px 12px rgba(0,0,0,0.15)",
      borderColor: (theme: Theme) => theme.palette.custom.secondary,
    },
    padding: 1,
    "& .MuiCardContent-root:last-child": {
      paddingBottom: 1,
    },
  },
  priorityGpuType: {
    backgroundColor: "action.hover",
    color: "text.secondary",
    fontSize: "0.9rem",
  },
  topUsersList: {
    display: "flex",
    justifyContent: "space-between",
    alignItems: "center",
    py: 0.25,
  },
  userScore: {
    fontFamily: "monospace",
    fontSize: "0.9rem",
    color: "text.secondary",
  },
  userName: {
    fontSize: "0.9rem",
    color: "text.secondary",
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
  const hideTimeRemaining = shouldHideTimeRemaining(leaderboard.deadline, now);

  return (
    <Card
      component={Link}
      to={`/leaderboard/${leaderboard.id}`}
      sx={styles.leaderboardCard}
    >
      <CardContent
        sx={{ flexGrow: 1, display: "flex", flexDirection: "column" }}
      >
        {/* Leaderboard Name */}
        <Box sx={{ mb: 1, display: "flex", alignItems: "center", gap: 1 }}>
          <Typography
            variant="h6"
            component="h3"
            sx={{ fontFamily: "monospace" }}
          >
            <ColoredSquare name={leaderboard.name} />
            {leaderboard.name}
          </Typography>
          {expired && (
            <Chip
              label="Ended"
              size="small"
              sx={{
                fontSize: "0.7rem",
                height: 22,
                bgcolor: "action.disabledBackground",
                color: "text.secondary",
              }}
            />
          )}
        </Box>

        {/* Time Left */}
        {!expired && !hideTimeRemaining && (
          <Typography variant="body1" sx={{ color: "text.secondary" }}>
            {timeLeft}
          </Typography>
        )}

        {/* GPU Types */}
        <Typography
          variant="body2"
          sx={{ mb: 2, color: "text.secondary", fontSize: "0.875rem" }}
        >
          {leaderboard.gpu_types.join(", ")}
        </Typography>

        {/* Top Users Section */}
        {leaderboard.top_users && leaderboard.top_users.length > 0 && (
          <Box sx={{ mt: "auto" }}>
            {/* Priority GPU Type Chip */}
            <Box
              sx={{ display: "flex", justifyContent: "center", mt: 1, mb: 1 }}
            >
              <Chip
                label={leaderboard.priority_gpu_type}
                size="small"
                sx={styles.priorityGpuType}
              />
            </Box>

            {/* Top Users List */}
            <Box>
              {leaderboard.top_users.map((user) => (
                <Box key={user.rank} sx={{ ...styles.topUsersList }}>
                  <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                    <Typography variant="body2" sx={styles.userName}>
                      {/* Keep the row's height when the name is empty. */}
                      {user.user_name === "" ? " " : user.user_name}
                    </Typography>
                    {user.rank <= 3 && (
                      <Typography
                        component="span"
                        sx={{ fontSize: "0.875rem" }}
                      >
                        {getMedalIcon(user.rank)}
                      </Typography>
                    )}
                  </Box>
                  <Typography variant="body2" sx={styles.userScore}>
                    {formatMicroseconds(user.score)}
                  </Typography>
                </Box>
              ))}
            </Box>
          </Box>
        )}
      </CardContent>
    </Card>
  );
}
