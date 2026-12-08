import { Box } from "@mui/material";
import { toColor } from "../../lib/utils/color";

/**
 * A small square whose color is derived from `name`, so the same name always
 * gets the same color. Used as a quiet identity mark next to names.
 */
export function ColoredSquare({
  name,
  size = 10,
}: {
  name: string;
  /** Side length in pixels. */
  size?: number;
}) {
  return (
    <Box
      component="span"
      aria-hidden
      sx={{
        width: size,
        height: size,
        borderRadius: "3px",
        display: "inline-block",
        backgroundColor: toColor(name),
        flexShrink: 0,
      }}
    />
  );
}
