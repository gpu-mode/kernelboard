import { describe, expect, it } from "vitest";
import type { LeaderboardSummary, RecordedLecture } from "../../api/api";
import { groupLeaderboards } from "../competitions/groups";
import type { Hackathon } from "../lectures/lectures";
import { recentItems, recentKey } from "./recently";

const NOW = Date.UTC(2026, 11, 9, 12);
const DAY = 24 * 60 * 60 * 1000;

const board = (id: number, name: string, deadline: number): LeaderboardSummary => ({
  id,
  name,
  deadline: new Date(deadline).toISOString(),
  visibility: "public",
  gpu_types: ["B200"],
  priority_gpu_type: "B200",
  top_users: null,
});

const lecture = (number: number, published: number): RecordedLecture => ({ number, title: `Talk ${number}`, url: `https://youtu.be/${number}`, published });

const event = (title: string, lastDay: Date | null, competition: string | null = null): Hackathon => ({
  title,
  firstDay: new Date(2026, 0, 1),
  lastDay,
  location: "Online",
  url: "https://example.com",
  description: null,
  onLabel: "Ongoing",
  competition,
});

describe("recentItems", () => {
  it("merges every source newest first and keeps the newest few", () => {
    const groups = groupLeaderboards([board(1, "histogram_v2", NOW - 3 * DAY), board(2, "sort_v2", NOW - 9 * DAY), board(3, "trimul", NOW - 40 * DAY)]);
    const items = recentItems([lecture(125, NOW - DAY), lecture(124, NOW - 8 * DAY)], groups, [event("Hack", new Date(2026, 9, 1))], NOW, 4);
    expect(items.map(recentKey)).toEqual(["lecture 125", "competition pmpp-v2", "lecture 124", "competition bioml"]);
    // A competition closes with its last board.
    expect(items[1]!.at).toBe(NOW - 3 * DAY);
  });

  it("leaves out what hasn't happened yet", () => {
    const groups = groupLeaderboards([board(1, "histogram_v2", NOW - 3 * DAY), board(2, "sort_v2", NOW + DAY), board(3, "trimul", NOW + DAY)]);
    const items = recentItems([lecture(126, NOW + DAY)], groups, [event("Tomorrow", new Date(2026, 11, 10)), event("Open-ended", null)], NOW, 5);
    expect(items).toEqual([]);
  });

  it("lists a hackathon tied to leaderboards once, as those leaderboards closing", () => {
    const groups = groupLeaderboards([board(1, "qr", NOW - 10 * DAY)]);
    const ended = new Date(2026, 10, 20);
    const items = recentItems([], groups, [event("Linear Algebra Hackathon", ended, "linear-algebra"), event("NVFP4 Hackathon", ended, "nvidia-nvfp4")], NOW, 5);
    // No nvidia-nvfp4 boards are listed, so that hackathon still speaks for itself.
    expect(items.map(recentKey)).toEqual(["competition linear-algebra", "event NVFP4 Hackathon"]);
  });

  it("ends an event at the close of its last local day", () => {
    const lastDay = new Date(2026, 11, 8);
    const endOfDay = new Date(2026, 11, 9).getTime();
    expect(recentItems([], [], [event("Yesterday", lastDay)], endOfDay - 1, 5)).toEqual([]);
    expect(recentItems([], [], [event("Yesterday", lastDay)], endOfDay, 5).map((item) => item.at)).toEqual([endOfDay]);
  });
});
