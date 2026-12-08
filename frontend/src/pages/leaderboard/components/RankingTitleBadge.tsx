import { Box, Typography } from "@mui/material";
import MemoryIcon from "@mui/icons-material/Memory";
import { monoFontFamily } from "../../../components/common/styles/theme";

/** The heading of one GPU's ranking table: a chip glyph and the GPU name. */
export default function RankingTitleBadge({ name }: { name: string }) {
  return (
    <Box sx={{ display: "inline-flex", alignItems: "center", gap: 1, minWidth: 0 }}>
      <MemoryIcon aria-hidden sx={{ fontSize: 18, color: "text.secondary" }} />
      <Typography
        component="h2"
        sx={{
          fontFamily: monoFontFamily,
          fontSize: "0.9375rem",
          fontWeight: 700,
          letterSpacing: "0.01em",
          overflowWrap: "anywhere",
        }}
      >
        {name}
      </Typography>
    </Box>
  );
}
