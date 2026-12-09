// The home page's "Recently": the newest things that happened, from every source we have, newest
// first. Pure: render passes the sources and the frame's wall clock, and decides the wording.
// No news posts: they're months apart and would make the list look stale ("All news" links them).
import type { RecordedLecture } from "../../api/api";
import { competitionClosed, type CompetitionGroup } from "../competitions/groups";
import { dayAfter, type Hackathon } from "../lectures/lectures";

export type RecentItem =
  // A lecture recording went up on YouTube.
  | { type: "lecture"; at: number; lecture: RecordedLecture }
  // A competition's last leaderboard closed (at: that deadline).
  | { type: "competitionClosed"; at: number; group: CompetitionGroup }
  // A hand-listed hackathon or online competition ended (at: the end of its last day).
  | { type: "eventEnded"; at: number; event: Hackathon; lastDay: Date };

/**
 * `competitions`: every public board, grouped (groupLeaderboards), so a competition counts as
 * closed only once all its boards are. A hackathon tied to listed leaderboards (its
 * `competition`) isn't listed itself: its leaderboards closing says the same thing. Leaderboards
 * have no creation time, so nothing here is an "opened" event.
 */
export function recentItems(
  lectures: RecordedLecture[],
  competitions: CompetitionGroup[],
  events: Hackathon[],
  now: number,
  limit: number,
): RecentItem[] {
  const items: RecentItem[] = [];
  for (const lecture of lectures) {
    if (lecture.published <= now) items.push({ type: "lecture", at: lecture.published, lecture });
  }
  for (const group of competitions) {
    const at = Date.parse(group.latestDeadline);
    if (competitionClosed(group, now) && !Number.isNaN(at)) items.push({ type: "competitionClosed", at, group });
  }
  for (const event of events) {
    const lastDay = event.lastDay;
    if (lastDay === null) continue; // open-ended: never ends
    const tied = event.competition;
    if (tied !== null && competitions.some((group) => group.id === tied)) continue;
    const at = dayAfter(lastDay);
    if (at <= now) items.push({ type: "eventEnded", at, event, lastDay });
  }
  items.sort((a, b) => b.at - a.at);
  return items.slice(0, limit);
}

/** The row's identity across frames (its DOM row is keyed by it). */
export function recentKey(item: RecentItem): string {
  switch (item.type) {
    case "lecture":
      return `lecture ${item.lecture.number}`;
    case "competitionClosed":
      return `competition ${item.group.id}`;
    case "eventEnded":
      return `event ${item.event.title}`;
  }
}
