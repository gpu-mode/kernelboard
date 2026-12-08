import { useEffect, useRef } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  Box,
  Button,
  CircularProgress,
  Drawer,
  IconButton,
  Typography,
  useMediaQuery,
  useTheme,
} from "@mui/material";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";
import CloseIcon from "@mui/icons-material/Close";
import CodeBlock from "../../../components/codeblock/CodeBlock";
import { formatMicroseconds } from "../../../lib/utils/ranking";
import type { SelectedSubmission } from "./submissionTypes";
import type { CodeEntry, SubmissionSelection } from "./SubmissionSidebarContext";

type SubmissionCodeSidebarProps = {
  selection: SubmissionSelection | null;
  codes: ReadonlyMap<number, CodeEntry>;
  onClose: () => void;
  onStep: (delta: 1 | -1) => void;
  width: number;
  onWidthChange: (newWidth: number) => void;
};

export default function SubmissionCodeSidebar({
  selection,
  codes,
  onClose,
  onStep,
  width,
  onWidthChange,
}: SubmissionCodeSidebarProps) {
  const theme = useTheme();
  const isMobile = useMediaQuery(theme.breakpoints.down("md"));
  const isDragging = useRef(false);

  useEffect(() => {
    const handleMouseMove = (e: MouseEvent) => {
      if (!isDragging.current) return;
      onWidthChange(window.innerWidth - e.clientX);
    };

    const handleMouseUp = () => {
      if (!isDragging.current) return;
      isDragging.current = false;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
    return () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
    };
  }, [onWidthChange]);

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    isDragging.current = true;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  const drawerWidth = isMobile ? "100vw" : width;

  return (
    <Drawer
      anchor="right"
      open={selection !== null}
      onClose={onClose}
      variant={isMobile ? "temporary" : "persistent"}
      sx={{
        width: selection === null ? 0 : drawerWidth,
        flexShrink: 0,
        "& .MuiDrawer-paper": {
          width: drawerWidth,
          boxSizing: "border-box",
          position: "fixed",
          right: 0,
          top: 0,
          height: "100vh",
          borderLeft: isMobile ? 0 : 1,
          borderColor: "divider",
        },
      }}
    >
      {selection !== null && (
        <Box
          sx={{
            height: "100%",
            display: "flex",
            flexDirection: "row",
          }}
        >
          {/* Drag Handle */}
          {!isMobile && (
            <Box
              onMouseDown={handleMouseDown}
              sx={{
                width: 4,
                flexShrink: 0,
                cursor: "col-resize",
                "&:hover": {
                  backgroundColor: "primary.main",
                },
                transition: "background-color 0.15s",
              }}
            />
          )}

          {/* Main content */}
          <Box
            sx={{
              flex: 1,
              minWidth: 0,
              display: "flex",
              flexDirection: "column",
              overflow: "hidden",
            }}
          >
            {/* Header */}
            <Box
              sx={{
                p: 2,
                borderBottom: 1,
                borderColor: "divider",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexShrink: 0,
              }}
            >
              <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
                <IconButton onClick={onClose} size="small" edge="start">
                  <CloseIcon />
                </IconButton>
                <Typography variant="h6" sx={{ fontWeight: 600 }}>
                  {selection.submission.isFastest === true ? "⚡ " : ""}
                  {selection.submission.userName}
                </Typography>
              </Box>
              {selection.navItems.length > 1 && (
                <Box sx={{ display: "flex", alignItems: "center", gap: 0.5 }}>
                  <IconButton
                    onClick={() => onStep(-1)}
                    size="small"
                    title="Previous submission"
                  >
                    <ChevronLeftIcon />
                  </IconButton>
                  <Typography variant="body2" color="text.secondary">
                    {selection.index + 1} / {selection.navItems.length}
                  </Typography>
                  <IconButton
                    onClick={() => onStep(1)}
                    size="small"
                    title="Next submission"
                  >
                    <ChevronRightIcon />
                  </IconButton>
                </Box>
              )}
            </Box>

            <SubmissionMetadata submission={selection.submission} />

            {/* Code Content */}
            <Box
              sx={{
                flex: 1,
                overflow: "hidden",
                p: 0,
                display: "flex",
                flexDirection: "column",
                minHeight: 0,
              }}
            >
              <SubmissionCode entry={codes.get(selection.submission.submissionId)} />
            </Box>
          </Box>
        </Box>
      )}
    </Drawer>
  );
}

function MetadataField({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <Box>
      <Typography variant="caption" color="text.secondary" display="block">
        {label}
      </Typography>
      {children}
    </Box>
  );
}

function SubmissionMetadata({ submission }: { submission: SelectedSubmission }) {
  const { timestamp, originalTimestamp, score, fileName } = submission;
  // The chart may place a submission on a different day than it was made.
  const chartDate =
    timestamp !== undefined &&
    originalTimestamp !== undefined &&
    timestamp !== originalTimestamp
      ? timestamp
      : null;
  if (
    chartDate === null &&
    originalTimestamp === undefined &&
    score === undefined &&
    fileName === ""
  ) {
    return null;
  }
  return (
    <Box
      sx={{
        px: 2,
        py: 1.5,
        borderBottom: 1,
        borderColor: "divider",
        backgroundColor: "action.hover",
        flexShrink: 0,
      }}
    >
      <Box sx={{ display: "flex", flexWrap: "wrap", gap: 2 }}>
        {chartDate !== null && (
          <MetadataField label="Chart Date">
            <Typography variant="body2">
              {new Date(chartDate).toLocaleDateString(undefined, { timeZone: "UTC" })}
            </Typography>
          </MetadataField>
        )}
        {originalTimestamp !== undefined && (
          <MetadataField label="Submission Date">
            <Typography variant="body2">
              {new Date(originalTimestamp).toLocaleString(undefined, {
                timeZone: "UTC",
              })}{" "}
              UTC
            </Typography>
          </MetadataField>
        )}
        {score !== undefined && (
          <MetadataField label="Speed">
            <Typography variant="body2" sx={{ fontFamily: "monospace" }}>
              {formatMicroseconds(score)}
            </Typography>
          </MetadataField>
        )}
      </Box>
      {fileName !== "" && (
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ mt: 1, display: "block" }}
        >
          {fileName}
        </Typography>
      )}
    </Box>
  );
}

function SubmissionCode({ entry }: { entry: CodeEntry | undefined }) {
  const location = useLocation();
  if (entry === undefined) {
    return (
      <Box
        display="flex"
        flexDirection="column"
        justifyContent="center"
        alignItems="center"
        minHeight={200}
        gap={2}
      >
        <Typography variant="body1" color="text.secondary">
          Please log in to view submission code
        </Typography>
        <Button
          component={Link}
          to={`/login?returnTo=${encodeURIComponent(location.pathname + location.search)}`}
          variant="contained"
        >
          Log in
        </Button>
      </Box>
    );
  }
  switch (entry.status) {
    case "loading":
      return (
        <Box
          display="flex"
          flexDirection="column"
          justifyContent="center"
          alignItems="center"
          minHeight={200}
          gap={2}
        >
          <CircularProgress />
          <Typography variant="body2" color="text.secondary">
            Loading code...
          </Typography>
        </Box>
      );
    case "loaded":
      return <CodeBlock code={entry.code} />;
  }
}
