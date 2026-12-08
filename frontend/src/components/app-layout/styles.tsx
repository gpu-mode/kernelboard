import type { SxProps, Theme } from "@mui/material";
import { alpha } from "@mui/material/styles";

// The navbar is fixed, so the page content is offset by exactly this much.
export const NAV_HEIGHT = 56;

export const appBarStyle: SxProps<Theme> = {
  backgroundColor: (theme) => alpha(theme.palette.background.default, 0.82),
  backdropFilter: "saturate(180%) blur(12px)",
  color: "text.primary",
  boxShadow: "none",
  borderBottom: 1,
  borderColor: "divider",
  width: "100%",
  maxWidth: "100vw",
};

export const navLinkStyle: SxProps<Theme> = {
  position: "relative",
  display: "inline-flex",
  alignItems: "center",
  height: NAV_HEIGHT,
  px: { xs: 0.75, sm: 1.25 },
  fontSize: "0.875rem",
  fontWeight: 500,
  whiteSpace: "nowrap",
  color: "text.secondary",
  transition: "color 120ms",
  "&:hover": { color: "text.primary" },
  "&[aria-current='page']": {
    color: "text.primary",
    "&::after": {
      content: '""',
      position: "absolute",
      left: { xs: 6, sm: 10 },
      right: { xs: 6, sm: 10 },
      bottom: 0,
      height: 2,
      borderRadius: 1,
      backgroundColor: "primary.main",
    },
  },
};
