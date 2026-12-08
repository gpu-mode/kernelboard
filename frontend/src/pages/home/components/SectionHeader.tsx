import { Box, Typography } from "@mui/material";
import type { ReactNode } from "react";
import { monoFontFamily } from "../../../components/common/styles/theme";


/** A home-page section heading: title, item count, optional blurb and actions. */
export function SectionHeader({
  title,
  count,
  description,
  actions,
}: {
  title: string;
  count: number;
  description?: string | undefined;
  actions?: ReactNode;
}) {
  return (
    <Box
      sx={{
        display: "flex",
        flexDirection: { xs: "column", sm: "row" },
        alignItems: { xs: "flex-start", sm: "flex-end" },
        justifyContent: "space-between",
        gap: 1.5,
        mb: 2,
      }}
    >
      <Box sx={{ minWidth: 0 }}>
        <Box sx={{ display: "flex", alignItems: "baseline", gap: 1 }}>
          <Typography variant="h5" component="h2">
            {title}
          </Typography>
          <Typography
            component="span"
            color="text.secondary"
            sx={{ fontFamily: monoFontFamily, fontSize: "0.8125rem" }}
          >
            {count}
          </Typography>
        </Box>
        {description !== undefined && (
          <Typography variant="body2" color="text.secondary" sx={{ mt: 0.25 }}>
            {description}
          </Typography>
        )}
      </Box>
      {actions !== undefined && (
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            gap: 1,
            flexWrap: "wrap",
            width: { xs: "100%", sm: "auto" },
          }}
        >
          {actions}
        </Box>
      )}
    </Box>
  );
}
