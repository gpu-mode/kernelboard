import { Box } from "@mui/material";
import type { ReactNode } from "react";
import NavBar from "./NavBar";
import Footer from "./Footer";
import { NAV_HEIGHT } from "./styles";

interface Props {
  children: ReactNode;
}

export default function AppLayout({ children }: Props) {
  return (
    <Box display="flex" flexDirection="column" minHeight="100vh">
      <NavBar />
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          // The fixed navbar is out of the document flow, so the content
          // starts below it plus the regular page gap.
          pt: { xs: `${NAV_HEIGHT + 24}px`, md: `${NAV_HEIGHT + 36}px` },
          pb: 6,
        }}
      >
        {children}
      </Box>
      <Footer />
    </Box>
  );
}
