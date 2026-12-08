import { Box, Link, Typography } from "@mui/material";
import { ConstrainedContainer } from "./ConstrainedContainer";

const links = [
  { label: "Discord", href: "https://discord.gg/gpumode" },
  { label: "X", href: "https://x.com/GPU_MODE" },
  { label: "YouTube", href: "https://www.youtube.com/@GPUMODE" },
  { label: "GitHub", href: "https://github.com/gpu-mode/" },
  { label: "Privacy", href: "/privacy" },
];

export default function Footer() {
  return (
    <Box
      component="footer"
      sx={{ borderTop: 1, borderColor: "divider", py: 3, fontSize: "0.8125rem" }}
    >
      <ConstrainedContainer>
        <Box
          sx={{
            display: "flex",
            flexDirection: { xs: "column", md: "row" },
            justifyContent: "space-between",
            alignItems: { xs: "flex-start", md: "center" },
            gap: { xs: 1.5, md: 3 },
          }}
        >
          <Box
            component="nav"
            aria-label="Community"
            sx={{ display: "flex", flexWrap: "wrap", alignItems: "center", columnGap: 2.5, rowGap: 1 }}
          >
            <Typography component="span" sx={{ fontSize: "inherit", fontWeight: 600 }}>
              © 2025 GPU MODE
            </Typography>
            {links.map(({ label, href }) => (
              <Link
                key={label}
                href={href}
                color="text.secondary"
                sx={{ "&:hover": { color: "text.primary" } }}
              >
                {label}
              </Link>
            ))}
          </Box>
          <Typography color="text.secondary" sx={{ fontSize: "inherit", maxWidth: 560 }}>
            Thank you to Modal, Core Automation, and Northflank for supporting us.
            To sponsor GPU MODE, please{" "}
            <Link href="mailto:mark@gpumode.com" fontWeight={600}>
              reach out
            </Link>
            .
          </Typography>
        </Box>
      </ConstrainedContainer>
    </Box>
  );
}
