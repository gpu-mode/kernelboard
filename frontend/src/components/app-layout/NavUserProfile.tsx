import { useState } from "react";
import {
  Avatar,
  Button,
  IconButton,
  ListItemIcon,
  Menu,
  MenuItem,
  Tooltip,
  type AlertColor,
} from "@mui/material";
import AccountCircleIcon from "@mui/icons-material/AccountCircle";
import LogoutIcon from "@mui/icons-material/Logout";
import LoginIcon from "@mui/icons-material/Login";
import AlertBar from "../alert/AlertBar";
import { useAuthStore } from "../../lib/store/authStore";
import type { User } from "../../lib/types/user";

const styles = {
  loginButton: {
    borderRadius: 300,
    padding: "5px 10px", // top/bottom, left/right
  },
};

type Notification = {
  open: boolean;
  message: string;
  title: string;
  severity: AlertColor;
};

function UserMenu({
  user,
  onLogout,
}: {
  user: User["user"];
  onLogout: () => void;
}) {
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const menuOpen = anchorEl !== null;
  const name = user.display_name ?? "unknown";

  return (
    <>
      <Tooltip title={name}>
        <IconButton
          onClick={(e) => setAnchorEl(e.currentTarget)}
          size="small"
          sx={{ ml: 1 }}
          aria-controls={menuOpen ? "user-menu" : undefined}
          aria-haspopup="true"
          aria-expanded={menuOpen ? "true" : undefined}
          data-testid="profile-avatar"
        >
          {user.avatar_url === null ? (
            <AccountCircleIcon />
          ) : (
            <Avatar src={user.avatar_url} alt={name} sx={{ width: 32, height: 32 }}>
              {name.charAt(0)}
            </Avatar>
          )}
        </IconButton>
      </Tooltip>
      <Menu
        anchorEl={anchorEl}
        id="user-menu"
        open={menuOpen}
        onClose={() => setAnchorEl(null)}
        transformOrigin={{ horizontal: "right", vertical: "top" }}
        anchorOrigin={{ horizontal: "right", vertical: "bottom" }}
      >
        <MenuItem
          onClick={() => {
            setAnchorEl(null);
            onLogout();
          }}
          data-testid="logout-btn"
        >
          <ListItemIcon>
            <LogoutIcon fontSize="small" />
          </ListItemIcon>
          Logout
        </MenuItem>
      </Menu>
    </>
  );
}

export default function NavUserProfile() {
  const me = useAuthStore((s) => s.me);
  const loading = useAuthStore((s) => s.loading);
  const logoutAndRefresh = useAuthStore((s) => s.logoutAndRefresh);

  const [notification, setNotification] = useState<Notification>({
    open: false,
    message: "",
    title: "",
    severity: "info",
  });

  const onLogout = async () => {
    const result = await logoutAndRefresh();
    setNotification(
      result.ok
        ? {
            open: true,
            title: "Success",
            message: "Successfully logged out",
            severity: "success",
          }
        : {
            open: true,
            title: "Logout failed",
            message: result.error,
            severity: "error",
          },
    );
  };

  if (loading) return <div />;

  return (
    <>
      {me?.authenticated ? (
        <UserMenu
          user={me.user}
          // logoutAndRefresh reports failure as a result value; it never rejects.
          onLogout={() => void onLogout()}
        />
      ) : (
        <Tooltip title="Login">
          <Button
            variant="outlined"
            href="/login"
            size="small"
            sx={styles.loginButton}
            startIcon={<LoginIcon />}
            data-testid="login-btn"
          >
            Login
          </Button>
        </Tooltip>
      )}
      {/* Always render snackbar so it shows even after auth state changes */}
      <AlertBar
        notice={notification}
        onClose={() => setNotification({ ...notification, open: false })}
      />
    </>
  );
}
