# Home page highlights

Short announcements shown at the very top of gpumode.com, above "Now running", in the same
plain style: a bold linked title, with an optional line of text under it. They're for things
worth seeing first: a launch, a new program, a partnership. Up to 2 show at once, newest first.

## Where they live (and why not in the repo)

They're set in the `HOMEPAGE_HIGHLIGHTS` environment variable on the Northflank services, not
in code. The repo is public: anything committed ahead of time can be read on GitHub before it's
announced. The server only sends highlights whose `start` has passed (`/api/community`), so a
scheduled one stays private until then. Invalid entries are skipped and logged by index, never
with their text.

**Never write the content of an unannounced highlight in the repo, a PR, a commit message,
an issue, or a log.** Keep the JSON file outside the repo (e.g. `~/highlights.json`).

## Format

A JSON list. Parsed by `kernelboard/lib/highlights.py`.

```json
[
  {
    "title": "A short headline",
    "href": "/news/the-post",
    "text": "One optional sentence.",
    "start": "2027-01-15T17:00:00Z",
    "end": "2027-02-15T00:00:00Z"
  }
]
```

| Field   | Required | Rules |
|---------|----------|-------|
| `title` | yes | 1–120 characters. The link text. |
| `href`  | yes | A site path (`/news/<slug>`, opens in place) or an `https://` URL (new tab). Nothing else. |
| `text`  | no  | Up to 240 characters, shown muted under the title. |
| `start` | yes | ISO 8601 **with a zone** (`Z` or `-08:00`). Hidden before it. |
| `end`   | no  | After `start`. Hidden from it on. No `end`: shown until removed. |

Usually the highlight points at a news post. A post is public once merged, so merge it at
announcement time (or link the highlight to an external page that goes live then).

## Setting it

Use the script; it validates every entry first and changes nothing if one is invalid:

```sh
python scripts/set_highlights.py board-staging ~/highlights.json   # staging first
python scripts/set_highlights.py board ~/highlights.json           # then prod
python scripts/set_highlights.py board --clear                     # remove them all
```

It needs the Northflank CLI, logged in (`npm i -g @northflank/cli`, `northflank login`;
team `kernelbot`, project `deploy`). Northflank restarts the service to apply the change.

**Why a script and not a raw CLI call:** `northflank update service runtime-environment`
replaces the service's whole own environment. Sending only `HOMEPAGE_HIGHLIGHTS` would delete
every other variable set on the service (e.g. `YOUTUBE_API_KEY`). The script reads the
service's own variables (not the ones inherited from the `secrets` group), changes only this
one, and writes them back.

In the Northflank UI instead: the service → Environment → edit `HOMEPAGE_HIGHLIGHTS` (one line
of JSON). Validate it first:

```sh
python -c "import sys; from kernelboard.lib.highlights import parse_highlights; print(len(parse_highlights(open(sys.argv[1]).read())))" ~/highlights.json
```

The count printed must equal the number of entries.

## Scheduling

Set it any time before the announcement with the right `start`; it appears on its own when
that moment passes (the server checks on each request; a visitor's open tab picks it up on
reload). Set an `end` for anything time-bound, so the top doesn't go stale.

## Checking

1. On staging (`https://site--board-staging--dxfjds728w5v.code.run`), once it's restarted:
   `curl -s <staging>/api/community | python -m json.tool` shows `highlights` with only the
   live entries (empty before `start`).
2. Open `/` and check the line reads well at phone width.
3. Then set it on `board` and check https://www.gpumode.com the same way.

To test the layout without exposing anything, use a placeholder title on staging with
`start` in the past, look, then `--clear` it.
