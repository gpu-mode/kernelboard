import { AppBar, Toolbar, Link, Box, IconButton } from "@mui/material";
import LightModeIcon from "@mui/icons-material/LightMode";
import DarkModeIcon from "@mui/icons-material/DarkMode";
import SettingsBrightnessIcon from "@mui/icons-material/SettingsBrightness";
import { useTheme } from "@mui/material/styles";
import { Link as RouterLink, NavLink } from "react-router-dom";
import { appBarStyle, NAV_HEIGHT, navLinkStyle } from "./styles";
import { ConstrainedContainer } from "./ConstrainedContainer";
import NavUserProfile from "./NavUserProfile";
import { useThemeStore } from "../../lib/store/themeStore";

// In-app routes only; they navigate through the router without a reload.
const links: { label: string; href: string }[] = [
  { label: "News", href: "/news" },
  { label: "Events", href: "/events" },
  { label: "Projects", href: "/working-groups" },
];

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
      <LightModeIcon fontSize="small" />
    ) : mode === "dark" ? (
      <DarkModeIcon fontSize="small" />
    ) : (
      <SettingsBrightnessIcon fontSize="small" />
    );

  const modeLabel =
    mode === "light"
      ? "Switch to dark mode"
      : mode === "dark"
        ? "Switch to system preference"
        : "Switch to light mode";

  return (
    <AppBar position="fixed" sx={appBarStyle}>
      <ConstrainedContainer>
        <Toolbar
          variant="dense"
          disableGutters
          sx={{ minHeight: NAV_HEIGHT, gap: { xs: 1, sm: 2 } }}
        >
          <Link
            component={RouterLink}
            to="/"
            underline="none"
            color="inherit"
            sx={{
              display: "flex",
              alignItems: "center",
              flexShrink: 0,
              mr: { xs: 0.5, sm: 2 },
            }}
          >
            <Box
              component="img"
              src={logoSrc}
              alt="GPU MODE"
              sx={{ height: { xs: 24, sm: 28 }, display: "block" }}
            />
          </Link>

          <Box
            component="nav"
            aria-label="Main"
            sx={{
              display: "flex",
              alignItems: "center",
              minWidth: 0,
              overflowX: "auto",
            }}
          >
            {links.map(({ label, href }) => (
              <Link
                key={label}
                component={NavLink}
                to={href}
                underline="none"
                sx={navLinkStyle}
              >
                {label}
              </Link>
            ))}
          </Box>

          <Box
            sx={{
              ml: "auto",
              flexShrink: 0,
              display: "flex",
              alignItems: "center",
              gap: 0.5,
            }}
          >
            <IconButton
              onClick={cycleMode}
              title={modeLabel}
              size="small"
              aria-label={modeLabel}
              sx={{
                color: "text.secondary",
                "&:hover": { color: "text.primary" },
              }}
            >
              {modeIcon}
            </IconButton>
            <NavUserProfile />
          </Box>
        </Toolbar>
      </ConstrainedContainer>
    </AppBar>
  );
}
