import { alpha, createTheme, type PaletteMode } from "@mui/material/styles";

const colorPalette = {
  primary: "#5865F2", // Blurple, Discord's brand color
  secondary: "#38bdf8", // sky[400]
  accent: "#a855f7", // purple[500]
  neutral: "#cbd5e1", // slate[300]
  dark: "#1e293b", // slate[800]
  discord: "#5865F2", // Same color as primary
  discordDarker: "#4F5AD9", // Like blurple but darker
  toastDefault: "#1e40af", // blue[800]
  toastError: "#991b1b", // red[800]
};

// Extend the Material-UI theme interface to include custom colors
declare module "@mui/material/styles" {
  interface Palette {
    custom: typeof colorPalette;
  }

  interface PaletteOptions {
    custom?: typeof colorPalette;
  }
}

// Scores, ranks, file names and other machine-ish values read in mono.
export const monoFontFamily =
  'ui-monospace, "SF Mono", SFMono-Regular, "JetBrains Mono", Menlo, Consolas, "Liberation Mono", monospace';

const sansFontFamily =
  'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Segoe UI Symbol", "Noto Color Emoji"';

// Every mode-dependent color lives here; the rest of the theme reads from it.
// Text colors keep >= 7:1 (primary) and >= 4.5:1 (secondary) on both surfaces.
const tones = {
  dark: {
    background: "#0c0e13",
    paper: "#13161d",
    divider: "rgba(148, 163, 184, 0.16)",
    textPrimary: "#e7e9ee",
    textSecondary: "#9ba3b4",
    // Light blurple so links stay legible on near-black; filled buttons pair it with dark text.
    primary: "#7c86ff",
    primaryContrast: "#0c0e13",
    success: "#3fb950",
  },
  light: {
    background: "#f6f7f9",
    paper: "#ffffff",
    divider: "#e2e5ea",
    textPrimary: "#0f1419",
    textSecondary: "#4b5563",
    primary: colorPalette.discordDarker,
    primaryContrast: "#ffffff",
    success: "#1a7f37",
  },
} satisfies Record<PaletteMode, Record<string, string>>;

export function createAppTheme(mode: PaletteMode) {
  const tone = tones[mode];
  const focusRing = {
    outline: `2px solid ${tone.primary}`,
    outlineOffset: 2,
  };

  return createTheme({
    palette: {
      mode,
      primary: { main: tone.primary, contrastText: tone.primaryContrast },
      secondary: { main: colorPalette.secondary },
      success: { main: tone.success },
      custom: colorPalette,
      background: { default: tone.background, paper: tone.paper },
      divider: tone.divider,
      text: { primary: tone.textPrimary, secondary: tone.textSecondary },
    },
    shape: { borderRadius: 8 },
    typography: {
      fontFamily: sansFontFamily,
      fontSize: 14,
      h1: {
        fontSize: "1.75rem",
        lineHeight: 1.2,
        fontWeight: 700,
        letterSpacing: "-0.02em",
      },
      h2: {
        fontSize: "1.5rem",
        lineHeight: 1.25,
        fontWeight: 700,
        letterSpacing: "-0.015em",
      },
      h3: {
        fontSize: "1.25rem",
        lineHeight: 1.3,
        fontWeight: 700,
        letterSpacing: "-0.01em",
      },
      h4: {
        fontSize: "1.5rem",
        lineHeight: 1.25,
        fontWeight: 700,
        letterSpacing: "-0.015em",
      },
      h5: {
        fontSize: "1.125rem",
        lineHeight: 1.4,
        fontWeight: 650,
        letterSpacing: "-0.01em",
      },
      h6: { fontSize: "1rem", lineHeight: 1.4, fontWeight: 600 },
      overline: {
        fontSize: "0.6875rem",
        lineHeight: 1.6,
        fontWeight: 600,
        letterSpacing: "0.08em",
      },
      button: { textTransform: "none", fontWeight: 500 },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          html: { colorScheme: mode },
          body: { textRendering: "optimizeLegibility" },
          "code, kbd, samp, pre": { fontFamily: monoFontFamily },
          "::selection": { backgroundColor: alpha(tone.primary, 0.35) },
          ":focus-visible": focusRing,
        },
      },
      MuiButtonBase: {
        defaultProps: { disableRipple: true },
        styleOverrides: { root: { "&.Mui-focusVisible": focusRing } },
      },
      MuiCard: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          root: {
            border: `1px solid ${tone.divider}`,
            borderRadius: 10,
            padding: 16,
          },
        },
      },
      MuiPaper: {
        styleOverrides: { root: { backgroundImage: "none" } },
      },
      // Default to the quiet bordered button; `contained` is reserved for the
      // one primary action on a screen.
      MuiButton: {
        defaultProps: { variant: "outlined", disableElevation: true },
        styleOverrides: {
          root: {
            borderRadius: 8,
            fontSize: "0.875rem",
            lineHeight: 1.5,
            whiteSpace: "nowrap",
            transition: "background-color 120ms, border-color 120ms, color 120ms",
          },
          sizeSmall: { padding: "3px 10px", fontSize: "0.8125rem" },
          sizeMedium: { padding: "6px 14px" },
          outlined: {
            color: tone.textPrimary,
            borderColor: tone.divider,
            backgroundColor: alpha(tone.textPrimary, 0.03),
            "&:hover": {
              borderColor: alpha(tone.textPrimary, 0.3),
              backgroundColor: alpha(tone.textPrimary, 0.06),
            },
          },
          contained: {
            fontWeight: 600,
            "&:hover": { backgroundColor: alpha(tone.primary, 0.88) },
          },
          text: {
            "&:hover": { backgroundColor: alpha(tone.primary, 0.08) },
          },
        },
      },
      MuiTabs: {
        styleOverrides: {
          root: { minHeight: 44 },
          indicator: { height: 2 },
        },
      },
      MuiTab: {
        styleOverrides: {
          root: {
            minHeight: 44,
            minWidth: 0,
            paddingLeft: 4,
            paddingRight: 4,
            marginRight: 20,
            textTransform: "none",
            fontSize: "0.9375rem",
            fontWeight: 500,
            color: tone.textSecondary,
            "&:hover": { color: tone.textPrimary },
            "&.Mui-selected": { color: tone.textPrimary, fontWeight: 600 },
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: { borderRadius: 6, fontWeight: 500 },
          sizeSmall: { height: 22, fontSize: "0.75rem" },
        },
      },
      MuiLink: {
        defaultProps: { underline: "hover" },
      },
      MuiTooltip: {
        styleOverrides: {
          tooltip: { fontSize: "0.75rem", fontWeight: 500 },
        },
      },
    },
  });
}

export const appTheme = createAppTheme("light");
