import { Box } from "@mui/material";
import { alpha } from "@mui/material/styles";
import { monoFontFamily } from "./styles/theme";
import { getMedal } from "./medals";


/**
 * A rank number in a fixed-width slot. Podium ranks get a medal-tinted badge
 * (named via `title` for hover and assistive tech); other ranks stay plain so
 * the top three stand out.
 */
export function RankBadge({ rank }: { rank: number }) {
  const medal = getMedal(rank);
  return (
    <Box
      component="span"
      title={medal?.label}
      sx={(theme) => ({
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
        minWidth: 24,
        height: 22,
        px: 0.5,
        borderRadius: "6px",
        fontFamily: monoFontFamily,
        fontVariantNumeric: "tabular-nums",
        fontSize: "0.75rem",
        fontWeight: 700,
        lineHeight: 1,
        ...(medal === null
          ? { color: theme.palette.text.secondary }
          : {
              color: medal.text[theme.palette.mode],
              backgroundColor: alpha(medal.base, theme.palette.mode === "dark" ? 0.16 : 0.18),
              boxShadow: `inset 0 0 0 1px ${alpha(medal.base, 0.45)}`,
            }),
      })}
    >
      {rank}
    </Box>
  );
}
