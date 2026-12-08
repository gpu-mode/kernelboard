import { Box } from "@mui/material";
import { toColor } from "../../lib/utils/color";

/**
 * A small square whose color is derived from `name`, so the same name always
 * gets the same color.
 */
export function ColoredSquare({
  name,
  size = 16,
}: {
  name: string;
  /** Side length in pixels. */
  size?: number;
}) {
  return (
    <Box
      sx={{
        width: size,
        height: size,
        borderRadius: 1,
        display: "inline-block",
        marginRight: 1,
        backgroundColor: toColor(name),
        verticalAlign: "baseline",
        flexShrink: 0,
      }}
    />
  );
}
