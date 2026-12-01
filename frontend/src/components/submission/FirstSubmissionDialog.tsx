import { lazy, Suspense } from "react";
import { Button, Dialog, DialogActions, DialogContent, DialogTitle } from "@mui/material";
import Loading from "../common/loading";
import quickStartMarkdown from "../../pages/home/quick-start.md?raw";

const MarkdownRenderer = lazy(() => import("../markdown-renderer/MarkdownRenderer"));

export default function FirstSubmissionDialog({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="md" fullWidth aria-labelledby="first-submission-title">
      <DialogTitle id="first-submission-title">Make your first submission</DialogTitle>
      <DialogContent dividers>
        {open && (
          <Suspense fallback={<Loading />}>
            <MarkdownRenderer content={quickStartMarkdown} />
          </Suspense>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
      </DialogActions>
    </Dialog>
  );
}
