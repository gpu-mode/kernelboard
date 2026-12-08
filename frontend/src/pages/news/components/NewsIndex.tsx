import {
  Box,
  Typography,
  Card,
  CardActionArea,
  CardContent,
} from "@mui/material";
import { Link as RouterLink } from "react-router-dom";
import type { NewsPost } from "../../../api/api";

const styles = {
  container: {
    maxWidth: "800px",
    margin: "0 auto",
    px: 3,
    py: 2,
  },
  card: {
    mb: 2,
    "&:hover": {
      boxShadow: 3,
    },
  },
};

const EXCERPT_LENGTH = 150;

function getExcerpt(markdown: string): string {
  // Strip markdown syntax down to plain prose. Images go before links, since
  // an image `![alt](src)` also contains a link-shaped `[alt](src)`.
  const plainText = markdown
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "") // images
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1") // links
    .replace(/`{1,3}[^`]*`{1,3}/g, "") // code
    .replace(/#{1,6}\s+/g, "") // headers
    .replace(/\*\*|__/g, "") // bold
    .replace(/\*|_/g, "") // italic
    .replace(/\n+/g, " ") // newlines
    .trim();

  if (plainText.length <= EXCERPT_LENGTH) return plainText;
  return plainText.slice(0, EXCERPT_LENGTH).trim() + "...";
}

export function NewsIndex({ data }: { data: NewsPost[] }) {
  return (
    <Box sx={styles.container}>
      <Typography variant="h4" gutterBottom>
        News and Announcements
      </Typography>
      {data.map((item) => (
        <Card key={item.id} sx={styles.card} variant="outlined">
          <CardActionArea component={RouterLink} to={`/news/${item.id}`}>
            <CardContent>
              <Typography variant="h6" component="h2">
                {item.title}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
                {item.date}
              </Typography>
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ mt: 1.5 }}
              >
                {getExcerpt(item.markdown)}
              </Typography>
            </CardContent>
          </CardActionArea>
        </Card>
      ))}
    </Box>
  );
}
