// `timestamp` is where the item sits in its source (chart x position, or the
// submission time for rankings); `originalTimestamp` is when it was actually
// submitted, absent when unknown.
export type NavigationItem = {
  submissionId: number;
  userName: string;
  fileName: string;
  timestamp: number;
  // Absent when the submission has no score (a history entry without a scored leaderboard run).
  score?: number;
  originalTimestamp?: number;
  // Set when fastest-ness belongs to the item (rank 1 of a ranking list).
  // Absent when it belongs to the whole list (the chart's fastest series); then
  // navigating keeps the flag of the submission that was opened.
  isFastest?: boolean;
};

export type SelectedSubmission = {
  submissionId: number;
  userName: string;
  fileName: string;
  isFastest?: boolean;
  timestamp?: number;
  score?: number;
  originalTimestamp?: number;
};
