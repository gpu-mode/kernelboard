import { Box, Typography, Button } from "@mui/material";
import { lazy, Suspense, useEffect } from "react";
import { Link as RouterLink, useLocation } from "react-router-dom";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import type { NewsPost } from "../../../api/api";

const MarkdownRenderer = lazy(
  () => import("../../../components/markdown-renderer/MarkdownRenderer"),
);

const styles = {
  container: {
    maxWidth: "800px",
    margin: "0 auto",
    px: 3,
    py: 2,
  },
  backButton: {
    mb: 3,
  },
  meta: {
    mb: 3,
  },
};

/** `location.hash` -> element id. `""` and `"#"` mean no target. */
function parseHashTarget(hash: string): string | null {
  const raw = hash.slice(1);
  if (raw.length === 0) return null;
  // Non-ASCII heading slugs arrive percent-encoded; a malformed escape is user
  // input, so fall back to the raw text instead of throwing.
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/**
 * Rendered as a sibling of the lazy markdown inside the same Suspense
 * boundary, so React commits it (and runs this effect) only once the markdown
 * DOM, including rehype-slug heading ids, exists. One lookup, no polling: if
 * the anchor isn't in the post, there's nothing to wait for.
 */
function ScrollToHashTarget({ targetId }: { targetId: string | null }) {
  useEffect(() => {
    if (targetId === null) return;
    document.getElementById(targetId)?.scrollIntoView({ behavior: "smooth" });
  }, [targetId]);
  return null;
}

export function NewsSinglePost({ post }: { post: NewsPost }) {
  const { hash } = useLocation();

  return (
    <Box sx={styles.container}>
      <Button
        component={RouterLink}
        to="/news"
        startIcon={<ArrowBackIcon />}
        sx={styles.backButton}
      >
        Back to all posts
      </Button>
      <Typography variant="h4" component="h1" gutterBottom>
        {post.title}
      </Typography>
      <Typography variant="body2" color="text.secondary" sx={styles.meta}>
        {post.date}
      </Typography>
      <Suspense fallback={<div>Loading content...</div>}>
        <MarkdownRenderer
          content={post.markdown}
          imageProps={{
            maxWidth: "800px",
            width: "100%",
            minWidth: "200px",
            height: "auto",
            align: "center",
          }}
        />
        <ScrollToHashTarget targetId={parseHashTarget(hash)} />
      </Suspense>
    </Box>
  );
}
