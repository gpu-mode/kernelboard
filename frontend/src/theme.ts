// Theme mode: persisted choice (system/light/dark) resolved against the OS preference each
// frame. CSS reads html[data-theme]; before the first frame, styles.css falls back to
// prefers-color-scheme, so only a stored override of the OS choice can show one off frame.
import type { IconName } from "./dom";
import type { ThemeMode } from "./state";

const STORAGE_KEY = "theme-mode";

export function loadThemeMode(): ThemeMode {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    switch (saved) {
      case "light":
      case "dark":
      case "system":
        return saved;
      default:
        return "system";
    }
  } catch {
    // Storage can be disabled (privacy modes); the default applies.
    return "system";
  }
}

export function saveThemeMode(mode: ThemeMode): void {
  try {
    localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Not persisted; the choice still holds for this session.
  }
}

export function nextThemeMode(mode: ThemeMode): ThemeMode {
  switch (mode) {
    case "light":
      return "dark";
    case "dark":
      return "system";
    case "system":
      return "light";
  }
}

export function themeModeLabel(mode: ThemeMode): string {
  switch (mode) {
    case "light":
      return "Switch to dark mode";
    case "dark":
      return "Switch to system preference";
    case "system":
      return "Switch to light mode";
  }
}

export function themeModeIcon(mode: ThemeMode): IconName {
  switch (mode) {
    case "light":
      return "lightMode";
    case "dark":
      return "darkMode";
    case "system":
      return "systemMode";
  }
}
