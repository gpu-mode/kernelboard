import {
  Box,
  Button,
  Card,
  CardContent,
  CardHeader,
  Stack,
  Typography,
} from "@mui/material";
import { ConstrainedContainer } from "../../components/app-layout/ConstrainedContainer";
import { Navigate, useSearchParams } from "react-router-dom";
import { useState } from "react";
import { useAuthStore } from "../../lib/store/authStore";
import { DiscordIcon } from "../../components/common/DiscordDefaultIcon";
import { GoogleIcon } from "../../components/common/GoogleIcon";
import { GitHubIcon } from "../../components/common/GitHubIcon";
import AlertBar from "../../components/alert/AlertBar";

const providers = [
  { id: "discord", label: "Continue with Discord", icon: <DiscordIcon /> },
  { id: "google", label: "Continue with Google", icon: <GoogleIcon /> },
  { id: "github", label: "Continue with GitHub", icon: <GitHubIcon /> },
];

/**
 * `?returnTo=` is user-controlled and ends up as the post-OAuth redirect, so
 * only same-origin app paths are honored ("/x", not "//evil.com" or
 * "https://evil.com"). Anything else returns home.
 */
// Same-origin only. Let the URL parser decide instead of matching prefixes: browsers
// treat "/\\evil.com", "/\tevil.com" etc. as protocol-relative, which prefix checks miss.
function parseReturnTo(raw: string | null): string {
  if (raw === null || !raw.startsWith("/")) return "/";
  let url: URL;
  try {
    url = new URL(raw, window.location.origin);
  } catch {
    return "/";
  }
  if (url.origin !== window.location.origin) return "/";
  return url.pathname + url.search + url.hash;
}

/** OAuth callbacks redirect back here with `?error=<code>&message=<detail>`. */
function parseLoginError(params: URLSearchParams): string | null {
  const error = params.get("error");
  if (error === null) return null;
  const message = params.get("message");
  return message === null ? error : `${error}: ${message}`;
}

export default function Login() {
  const me = useAuthStore((s) => s.me);
  const [params] = useSearchParams();
  const returnTo = parseReturnTo(params.get("returnTo"));
  const loginError = parseLoginError(params);
  // Store which error the user closed rather than an "open" flag, so a
  // different error arriving in the URL shows up again.
  const [dismissedError, setDismissedError] = useState<string | null>(null);

  if (me?.authenticated) {
    return <Navigate to={returnTo} replace />;
  }

  const next = encodeURIComponent(returnTo);
  return (
    <ConstrainedContainer>
      <Box
        sx={{
          minHeight: "100dvh",
          display: "grid",
          placeItems: "center",
          bgcolor: (t) => (t.palette.mode === "dark" ? "#0b0d12" : "#f6f7fb"),
          p: 2,
        }}
      >
        <Card elevation={8} sx={{ width: 420, maxWidth: "92vw", borderRadius: 3 }}>
          <CardHeader
            title={
              <Typography
                component="h1"
                variant="h5"
                fontWeight={700}
                textAlign="center"
              >
                Welcome
              </Typography>
            }
            subheader={
              <Typography
                variant="body2"
                color="text.secondary"
                textAlign="center"
              >
                Sign in to continue
              </Typography>
            }
          />
          <CardContent>
            <Stack spacing={2.5}>
              {providers.map((provider) => (
                <Button
                  key={provider.id}
                  variant="outlined"
                  href={`/api/auth/${provider.id}?next=${next}`}
                  size="small"
                  sx={{ borderRadius: 999 }}
                  startIcon={provider.icon}
                >
                  {provider.label}
                </Button>
              ))}
            </Stack>
          </CardContent>
        </Card>
      </Box>
      <AlertBar
        notice={{
          open: loginError !== null && loginError !== dismissedError,
          message: loginError ?? "",
          title: "Failed to login",
          severity: "error",
          status: 401,
        }}
        onClose={() => {
          setDismissedError(loginError);
        }}
      />
    </ConstrainedContainer>
  );
}
