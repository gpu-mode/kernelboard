import BasicAlert from "./BasicAlert";

export function ErrorAlert({
  status,
  message,
}: {
  // null: no error yet; 0: failure without an HTTP status (network, parse).
  status: number | null;
  message: string;
}) {
  return (
    <BasicAlert
      severity="error"
      title={`Error${status !== null && status > 0 ? ` (${status})` : ""}`}
      message={message}
    />
  );
}
