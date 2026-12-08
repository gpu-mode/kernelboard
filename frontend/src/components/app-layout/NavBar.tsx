// components/NavBar.tsx
import { AppBar, Toolbar, Link, Box, IconButton, Tooltip } from "@mui/material";
import LightModeIcon from "@mui/icons-material/LightMode";
import DarkModeIcon from "@mui/icons-material/DarkMode";
import SettingsBrightnessIcon from "@mui/icons-material/SettingsBrightness";
import { useTheme } from "@mui/material/styles";
import {
  flexRowCenter,
  flexRowCenterMediumGap,
  mediumText,
} from "../common/styles/shared_style";
import { appBarStyle, brandStyle } from "./styles";
import { ConstrainedContainer } from "./ConstrainedContainer";
import NavUserProfile from "./NavUserProfile";
import { useThemeStore } from "../../lib/store/themeStore";
import { Link as RouterLink } from "react-router-dom";

export default function NavBar() {
  const mode = useThemeStore((s) => s.mode);
  const setMode = useThemeStore((s) => s.setMode);
  const theme = useTheme();
  const isDark = theme.palette.mode === "dark";

  const logoSrc = isDark
    ? "/gpu-mode-logo/white-cropped.svg"
    : "/gpu-mode-logo/black-cropped.svg";

  const cycleMode = () => {
    const next =
      mode === "light" ? "dark" : mode === "dark" ? "system" : "light";
    setMode(next);
  };

  const modeIcon =
    mode === "light" ? (
      <LightModeIcon />
    ) : mode === "dark" ? (
      <DarkModeIcon />
    ) : (
      <SettingsBrightnessIcon />
    );

  const modeLabel =
    mode === "light"
      ? "Switch to dark mode"
      : mode === "dark"
        ? "Switch to system preference"
        : "Switch to light mode";

  // In-app routes only; they navigate through the router without a reload.
  const links: { label: string; href: string }[] = [
    { label: "News", href: "/news" },
    { label: "Events", href: "/events" },
    { label: "Projects", href: "/working-groups" },
  ];

  const Brand = () => (
    <Box sx={brandStyle}>
      <Link component={RouterLink} to="/" underline="none" color="inherit">
        <Box sx={{ ...flexRowCenter }}>
          <Box
            component="img"
            src={logoSrc}
            alt="GPU MODE"
            sx={{
              height: { xs: 24, sm: 32 },
              maxWidth: "100%",
            }}
          />
        </Box>
      </Link>
    </Box>
  );

  return (
    <AppBar position="fixed" sx={appBarStyle}>
      <ConstrainedContainer>
        <Toolbar sx={{ px: 0, gap: 2, overflowX: "auto" }}>
          {/* Left: Brand */}
          <Brand />

          {/* Middle: Links */}
          <Box sx={{ ...flexRowCenterMediumGap, ml: 3, flexShrink: 0 }}>
            {links.map(({ label, href }) => (
              <Link
                key={label}
                component={RouterLink}
                to={href}
                underline="none"
                color="inherit"
                sx={{ whiteSpace: "nowrap" }}
              >
                <Box sx={{ ...flexRowCenter, ...mediumText }}>{label}</Box>
              </Link>
            ))}
          </Box>

          <Box
            sx={{
              ml: "auto",
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              gap: 1,
            }}
          >
            <Tooltip title={modeLabel}>
              <IconButton onClick={cycleMode} color="inherit" size="small">
                {modeIcon}
              </IconButton>
            </Tooltip>
            <NavUserProfile />
          </Box>
        </Toolbar>
      </ConstrainedContainer>
    </AppBar>
  );
}
