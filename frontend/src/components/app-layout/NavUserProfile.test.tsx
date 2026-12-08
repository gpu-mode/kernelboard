import { beforeEach, describe, expect, it, vi } from "vitest";
import { useAuthStore } from "../../lib/store/authStore";
import { renderWithProviders } from "../../tests/test-utils";
import { fireEvent, screen, within } from "@testing-library/react";
import NavUserProfile from "./NavUserProfile";
import type { User } from "../../lib/types/user";

const initialState = useAuthStore.getState();
type LogoutAndRefresh = typeof initialState.logoutAndRefresh;

const signedOut: User = {
  authenticated: false,
  user: {
    id: null,
    provider: null,
    identity: null,
    display_name: null,
    avatar_url: null,
    is_admin: false,
  },
};

const sara: User = {
  authenticated: true,
  user: {
    id: "test-id-1",
    provider: "discord",
    identity: "123",
    display_name: "sara",
    avatar_url: "fake.com",
    is_admin: false,
  },
};

beforeEach(() => {
  useAuthStore.setState(initialState, true);
});

describe("NavUserProfile", () => {
  it("shows Login when unauthenticated", () => {
    useAuthStore.setState({ loading: false, me: signedOut });
    renderWithProviders(<NavUserProfile />);
    expect(screen.getByTestId("login-btn")).toHaveAttribute("href", "/login");
    expect(screen.queryByTestId("profile-avatar")).not.toBeInTheDocument();
  });

  it("shows the avatar and a logout-only menu when authenticated", () => {
    useAuthStore.setState({ loading: false, me: sara });
    renderWithProviders(<NavUserProfile />);

    const avatar = screen.getByTestId("profile-avatar");
    const img = within(avatar).getByRole("img", { name: /sara/i });
    expect(img).toHaveAttribute("src", "fake.com");
    expect(screen.queryByTestId("login-btn")).not.toBeInTheDocument();

    fireEvent.click(avatar);

    // The "(Coming soon)" profile item was removed on purpose (#201).
    const menu = screen.getByRole("menu");
    expect(within(menu).getAllByRole("menuitem")).toHaveLength(1);
    expect(within(menu).getByTestId("logout-btn")).toHaveTextContent("Logout");
  });

  it("falls back to an icon when the user has no avatar", () => {
    useAuthStore.setState({
      loading: false,
      me: { ...sara, user: { ...sara.user, avatar_url: null } },
    });
    renderWithProviders(<NavUserProfile />);
    expect(
      within(screen.getByTestId("profile-avatar")).queryByRole("img"),
    ).not.toBeInTheDocument();
  });

  it("logs out and reports success", async () => {
    const logoutAndRefresh = vi.fn<LogoutAndRefresh>(() =>
      Promise.resolve({ ok: true }),
    );
    useAuthStore.setState({ loading: false, me: sara, logoutAndRefresh });
    renderWithProviders(<NavUserProfile />);

    fireEvent.click(screen.getByTestId("profile-avatar"));
    fireEvent.click(screen.getByTestId("logout-btn"));

    expect(await screen.findByText("Successfully logged out")).toBeInTheDocument();
    expect(logoutAndRefresh).toHaveBeenCalledTimes(1);
  });

  it("reports a failed logout", async () => {
    useAuthStore.setState({
      loading: false,
      me: sara,
      logoutAndRefresh: vi.fn<LogoutAndRefresh>(() =>
        Promise.resolve({ ok: false, error: "server down" }),
      ),
    });
    renderWithProviders(<NavUserProfile />);

    fireEvent.click(screen.getByTestId("profile-avatar"));
    fireEvent.click(screen.getByTestId("logout-btn"));

    expect(await screen.findByText("Logout failed")).toBeInTheDocument();
    expect(screen.getByText("server down")).toBeInTheDocument();
  });
});
