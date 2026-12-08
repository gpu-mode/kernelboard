import { Alert, AlertTitle, Stack, type AlertColor } from "@mui/material";

export default function BasicAlert({
  severity = "info",
  title,
  message,
  onClose,
}: {
  severity?: AlertColor; // "success" | "info" | "warning" | "error"
  title?: string | undefined;
  message: string;
  onClose?: () => void;
}) {
  return (
    <Stack sx={{ width: "100%" }}>
      {/* MUI shows the close button iff `onClose` is present, so omit the key rather than pass undefined. */}
      <Alert severity={severity} {...(onClose === undefined ? {} : { onClose })}>
        {title !== undefined && <AlertTitle>{title}</AlertTitle>}
        {message}
      </Alert>
    </Stack>
  );
}
