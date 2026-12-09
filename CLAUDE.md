# Kernelboard Development Notes

## CRITICAL: Submission Code Confidentiality

**NEVER expose, display, return, or leak submitted code (`leaderboard.code_files`) for open/active competitions to non-moderators.** This includes API responses, database queries, debug output, logs, and any other channel. Leaking competition submissions would compromise the integrity of the competition and is a catastrophic failure. Always verify that any code path touching submission data enforces proper access control and that only moderators can view other users' submitted code for open competitions.

## Hackathons Maintenance

The in-person events and kernel competitions (hackathons) displayed under "Hackathons & competitions" on the `/lectures` page (also served at `/events`) are defined in:
```
frontend/src/pages/lectures/hackathons.ts
```

It has two arrays: `inPersonEvents` (one-day events) and `kernelCompetitions` (multi-day). To add a hackathon, append an entry to the matching array:

```typescript
// kernelCompetitions: a multi-day competition
{
  title: "Hackathon Name",
  startDate: "2025-11-03",   // YYYY-MM-DD, a local day
  endDate: "2026-02-20",     // optional: omit for an open-ended one ("Open now")
  location: "Online",
  lumaUrl: "https://lu.ma/xxxxx",
  description: "Optional description",
},

// inPersonEvents: a one-day event
{
  title: "Event Name",
  date: "2026-03-14",        // YYYY-MM-DD, a local day
  location: "San Francisco, CA",
  lumaUrl: "https://lu.ma/xxxxx",
  description: "Optional description",
},
```

If a competition entry has leaderboards on the site, set `competition` to their competition's id in `frontend/src/pages/competitions/groups.ts` (e.g. `competition: "nvidia-nvfp4"`): the home page's "Recently" then lists it once, as its leaderboards closing.

**Past entries hide themselves.** An event stays listed through the end of its last local day (`date`, or `endDate` for a competition), so no cleanup is needed. In-person events show a "Today" chip on their day and "Upcoming" before it; competitions show "Ongoing" between `startDate` and `endDate`, "Upcoming" before. Both arrays render as one list sorted by start date; the order within the file doesn't matter. A `lumaUrl` that is a site path (e.g. `/news/<slug>`) opens in place, anything else in a new tab.

## Home Page Highlights

Announcements at the top of the home page come from the `HOMEPAGE_HIGHLIGHTS` env var on Northflank, never from the repo (it's public; the server hides each one until its start time). Set them with `scripts/set_highlights.py`. See `.llms/skills/homepage-highlights.md`. Never commit an unannounced highlight's content.

## Lectures

Upcoming lectures are pulled live from Discord's scheduled events API (5-minute cache). They stream on YouTube, never on Discord: the site links each one to the scheduled YouTube stream with the same title (from the uploads feed), else to the channel's streams page; the calendar feed links to `youtube.com/@GPUMODE/live`. Name the YouTube stream exactly like the Discord event.
Requires `DISCORD_BOT_TOKEN` and `DISCORD_GUILD_ID` environment variables.

## Database Access

The production PostgreSQL database is hosted on Heroku under the `discord-cluster-manager` app:
- **Heroku Dashboard:** https://dashboard.heroku.com/apps/discord-cluster-manager
- **Connection:** Use `heroku pg:psql -a discord-cluster-manager` to connect interactively
- **Credentials:** Use `heroku pg:credentials:url -a discord-cluster-manager` to get the connection string
- **Schema:** All tables live under the `leaderboard` schema (e.g., `leaderboard.runs`, `leaderboard.submission`, `leaderboard.leaderboard`, `leaderboard.user_info`, `leaderboard.code_files`, `leaderboard.gpu_type`, `leaderboard.submission_job_status`)

### Key Tables
- `leaderboard.leaderboard` - Competition definitions (name, deadline, task JSONB)
- `leaderboard.submission` - User submissions linked to code files
- `leaderboard.runs` - Individual run results with scores (lower is better), GPU type, pass/fail
- `leaderboard.user_info` - User accounts (Discord/Google/GitHub OAuth)
- `leaderboard.gpu_type` - GPU types supported per leaderboard
- `leaderboard.code_files` - Submitted code with SHA256 hash
- `leaderboard.submission_job_status` - Job tracking (pending/running/succeeded/failed/timed_out)

### Ranking Logic
Rankings are computed via SQL window functions:
1. Best run per user per GPU type (lowest score wins, must be `passed=true`, `secret=false`, `score IS NOT NULL`)
2. Global rank via `RANK() OVER (PARTITION BY leaderboard_id, runner ORDER BY score ASC)`
3. GPU priority order: B200 > H100 > MI300 > A100 > L4 > T4

## Linting

CI enforces linting for both Python and the frontend. PRs will fail if either linter reports errors.

**Python (Ruff):**
- Check: `ruff check kernelboard/ tests/`
- Auto-fix: `ruff check --fix kernelboard/ tests/`
- Config: `pyproject.toml` under `[tool.ruff]`

**Frontend (ESLint):**
- Check: `cd frontend && npm run lint`
- Auto-fix: `cd frontend && npm run lint -- --fix`

## Project Structure

- `kernelboard/` - Flask backend
- `frontend/` - framework-free TypeScript frontend (Vite); see `frontend/ARCHITECTURE.md`
- `kernelboard/api/events.py` - Discord events API integration
