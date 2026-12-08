import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { NavigationItem, SelectedSubmission } from "./submissionTypes";
import { fetchCodes } from "../../../api/api";

type SubmissionSidebarActions = {
  openSubmission: (
    submission: SelectedSubmission,
    navItems: NavigationItem[],
    navIndex: number,
    leaderboardId: string | number,
  ) => void;
};

// No entry: never fetched, or the server didn't return it (not logged in /
// not allowed). Such ids are retried on the next open.
export type CodeEntry = { status: "loading" } | { status: "loaded"; code: string };

// The opened submission and the list it navigates within live and die together.
export type SubmissionSelection = {
  submission: SelectedSubmission;
  navItems: NavigationItem[];
  index: number;
};

export type SubmissionSidebar = {
  selection: SubmissionSelection | null;
  // Mutated in place; `codesVersion` bumps re-render the owner. Don't memoize on its identity.
  codes: ReadonlyMap<number, CodeEntry>;
  actions: SubmissionSidebarActions;
  step: (delta: 1 | -1) => void;
  close: () => void;
};

// Only the actions go through context: they're stable, so opening a submission
// from RankingsList / UserTrendChart doesn't re-render them on every navigation.
export const SubmissionSidebarActionsContext =
  createContext<SubmissionSidebarActions | null>(null);

function stepSelection(
  selection: SubmissionSelection,
  delta: 1 | -1,
): SubmissionSelection {
  const count = selection.navItems.length;
  const index = (selection.index + delta + count) % count;
  // `find` rather than `[index]`: its result is `| undefined` under both the app
  // tsconfig and the strict one (noUncheckedIndexedAccess), and ES2020 has no `.at`.
  const item = selection.navItems.find((_, i) => i === index);
  if (item === undefined) {
    throw new Error(`Submission navigation index ${index} outside ${count} items`);
  }
  return {
    navItems: selection.navItems,
    index,
    submission: {
      ...item,
      isFastest: item.isFastest ?? selection.submission.isFastest ?? false,
    },
  };
}

// Owns the sidebar state. The owner renders the sidebar from the returned state
// and provides `actions` through SubmissionSidebarActionsContext.
export function useSubmissionSidebar(): SubmissionSidebar {
  const [selection, setSelection] = useState<SubmissionSelection | null>(null);
  const [codes] = useState(() => new Map<number, CodeEntry>());
  const [, setCodesVersion] = useState(0);

  const openSubmission = useCallback(
    (
      submission: SelectedSubmission,
      navItems: NavigationItem[],
      navIndex: number,
      leaderboardId: string | number,
    ) => {
      setSelection({ submission, navItems, index: navIndex });

      // Marking ids as loading here also dedupes repeated ids within navItems
      // and ids already in flight from a previous open.
      const idsToFetch: number[] = [];
      for (const item of navItems) {
        if (codes.has(item.submissionId)) continue;
        codes.set(item.submissionId, { status: "loading" });
        idsToFetch.push(item.submissionId);
      }
      if (idsToFetch.length === 0) return;
      setCodesVersion((v) => v + 1);

      const settle = () => {
        for (const id of idsToFetch) {
          if (codes.get(id)?.status === "loading") codes.delete(id);
        }
        setCodesVersion((v) => v + 1);
      };
      fetchCodes(leaderboardId, idsToFetch).then(
        (response) => {
          for (const item of response.results) {
            codes.set(item.submission_id, { status: "loaded", code: item.code });
          }
          settle();
        },
        (err: unknown) => {
          console.warn("[SubmissionSidebar] Failed to fetch codes:", err);
          settle();
        },
      );
    },
    [codes],
  );

  // Context value identity must stay stable across sidebar state changes.
  const actions = useMemo(() => ({ openSubmission }), [openSubmission]);

  return {
    selection,
    codes,
    actions,
    step: (delta) => {
      setSelection((prev) => (prev === null ? null : stepSelection(prev, delta)));
    },
    close: () => {
      setSelection(null);
    },
  };
}

// For components that only need to open the sidebar (RankingsList, UserTrendChart)
export function useSubmissionSidebarActions(): SubmissionSidebarActions {
  const context = useContext(SubmissionSidebarActionsContext);
  if (context === null) {
    throw new Error(
      "useSubmissionSidebarActions must be used within SubmissionSidebarActionsContext",
    );
  }
  return context;
}
