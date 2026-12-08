import { Box } from "@mui/material";

export type CompetitionStatus = "live" | "open" | "ended";

function describe(status: CompetitionStatus) {
  switch (status) {
    case "live":
      return { label: "Live", active: true };
    case "open":
      return { label: "Open", active: true };
    case "ended":
      return { label: "Ended", active: false };
  }
}

/** A compact status marker: a dot plus a word, so it never relies on color alone. */
export function StatusLabel({ status }: { status: CompetitionStatus }) {
  const { label, active } = describe(status);
  return (
    <Box
      component="span"
      sx={{
        display: "inline-flex",
        alignItems: "center",
        gap: 0.75,
        px: 0.875,
        height: 22,
        borderRadius: "6px",
        border: 1,
        borderColor: "divider",
        fontSize: "0.75rem",
        fontWeight: 500,
        lineHeight: 1,
        color: active ? "text.primary" : "text.secondary",
        whiteSpace: "nowrap",
      }}
    >
      <Box
        component="span"
        aria-hidden
        sx={{
          width: 6,
          height: 6,
          borderRadius: "50%",
          bgcolor: active ? "success.main" : "text.disabled",
        }}
      />
      {label}
    </Box>
  );
}
