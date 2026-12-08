import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import Login from "./login";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AlertBarNotice } from "../../components/alert/AlertBar";
import { useAuthStore } from "../../lib/store/authStore";

vi.mock("../../components/alert/AlertBar", () => ({
  default: ({
    notice,
    onClose,
  }: {
    notice: AlertBarNotice;
    onClose: () => void;
  }) => (
    <div
      data-testid="alert"
      data-open={String(notice.open)}
      data-title={notice.title ?? ""}
      data-message={notice.message}
      data-status={notice.status ?? ""}
    >
      <button onClick={onClose}>close alert</button>
    </div>
  ),
}));

const initialState = useAuthStore.getState();

function CurrentLocation() {
  const { pathname, search } = useLocation();
  return (
    <output data-testid="current-location">
      {pathname}
      {search}
    </output>
  );
}

function renderLogin(initialUrl = "/login") {
  return render(
    <MemoryRouter initialEntries={[initialUrl]}>
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="*" element={<CurrentLocation />} />
      </Routes>
    </MemoryRouter>,
  );
}

/** The `next` query param the backend will read from a provider button. */
function nextOf(label: RegExp): string | null {
  const link = screen.getByRole("link", { name: label });
  if (!(link instanceof HTMLAnchorElement)) {
    throw new Error("provider buttons should render as <a href>");
  }
  return new URL(link.href).searchParams.get("next");
}

beforeEach(() => {
  useAuthStore.setState(initialState, true);
});

describe("<Login />", () => {
  it("links every provider to its OAuth endpoint, returning home by default", () => {
    renderLogin();
    for (const { label, provider } of [
      { label: /continue with discord/i, provider: "discord" },
      { label: /continue with google/i, provider: "google" },
      { label: /continue with github/i, provider: "github" },
    ]) {
      // returnTo is URL-encoded since #257bcd4 so paths with ?/& survive.
      expect(screen.getByRole("link", { name: label })).toHaveAttribute(
        "href",
        `/api/auth/${provider}?next=%2F`,
      );
    }
    expect(nextOf(/continue with discord/i)).toBe("/");
  });

  it("forwards returnTo as next, query string intact", () => {
    const returnTo = "/leaderboard/42?tab=submit&gpu=H100";
    renderLogin(`/login?returnTo=${encodeURIComponent(returnTo)}`);
    expect(nextOf(/continue with discord/i)).toBe(returnTo);
    expect(nextOf(/continue with github/i)).toBe(returnTo);
  });

  it("ignores off-site returnTo values", () => {
    for (const returnTo of ["https://evil.com", "//evil.com/x", "evil", "/\\evil.com", "/\\/evil.com", "/\t/evil.com"]) {
      const { unmount } = renderLogin(
        `/login?returnTo=${encodeURIComponent(returnTo)}`,
      );
      expect(nextOf(/continue with google/i)).toBe("/");
      unmount();
    }
  });

  it("redirects an already-signed-in user to returnTo", () => {
    useAuthStore.setState({
      me: {
        authenticated: true,
        user: {
          id: "1",
          provider: "discord",
          identity: "1",
          display_name: "sara",
          avatar_url: null,
          is_admin: false,
        },
      },
    });
    renderLogin(`/login?returnTo=${encodeURIComponent("/leaderboard/42?tab=x")}`);
    expect(screen.getByTestId("current-location")).toHaveTextContent(
      "/leaderboard/42?tab=x",
    );
  });

  it("shows error when URL has error and message, until closed", () => {
    renderLogin("/login?error=BadAuth&message=nope");
    const alert = screen.getByTestId("alert");
    expect(alert).toHaveAttribute("data-open", "true");
    expect(alert).toHaveAttribute("data-title", "Failed to login");
    expect(alert).toHaveAttribute("data-message", "BadAuth: nope");
    expect(alert).toHaveAttribute("data-status", "401");

    fireEvent.click(screen.getByRole("button", { name: "close alert" }));
    expect(alert).toHaveAttribute("data-open", "false");
  });

  it("shows the bare error code when there's no message", () => {
    renderLogin("/login?error=BadAuth");
    expect(screen.getByTestId("alert")).toHaveAttribute(
      "data-message",
      "BadAuth",
    );
  });

  it("stays closed when no error param", () => {
    renderLogin();
    expect(screen.getByTestId("alert")).toHaveAttribute("data-open", "false");
  });
});
