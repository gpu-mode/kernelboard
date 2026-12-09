"""
Set (or clear) the home page highlights on a Northflank service.

    python scripts/set_highlights.py board-staging highlights.json
    python scripts/set_highlights.py board highlights.json
    python scripts/set_highlights.py board --clear

highlights.json is the JSON list described in kernelboard/lib/highlights.py. Every
entry must be valid, or nothing is changed. Keep the file outside the repo: the repo is
public, and a highlight's text is private until its start time.

Northflank's update replaces the service's whole runtime environment, so this reads the
service's own variables (not the ones it inherits from the `secrets` group), changes only
HOMEPAGE_HIGHLIGHTS, and writes them all back. Values are never printed. Needs the
Northflank CLI, logged in (`npm i -g @northflank/cli`, `northflank login`).
"""

from __future__ import annotations

import json
import logging
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from kernelboard.lib.highlights import ENV_VAR, active_highlights, parse_highlights  # noqa: E402

SERVICES = ("board", "board-staging")
SCOPE = ["--teamId", "kernelbot", "--projectId", "deploy"]


def northflank(args: list[str]) -> str:
    result = subprocess.run(["northflank", *args, *SCOPE], capture_output=True, text=True, timeout=60)
    if result.returncode != 0:
        sys.exit(f"northflank {' '.join(args[:3])} failed:\n{result.stderr.strip()}")
    return result.stdout


def own_environment(service: str) -> dict[str, str]:
    """The service's own variables. Inherited ones are listed with `inheritedFrom`."""
    out = northflank(["get", "service", "runtime-environment-details", "--serviceId", service, "-o", "json"])
    # The CLI may print a deprecation notice before the JSON.
    details, _ = json.JSONDecoder().raw_decode(out[out.index("{") :])
    env = details["runtimeEnvironment"]
    return {name: var["value"] for name, var in env.items() if "inheritedFrom" not in var}


def main() -> None:
    if len(sys.argv) != 3 or sys.argv[1] not in SERVICES:
        sys.exit(__doc__)
    service, source = sys.argv[1], sys.argv[2]

    if source == "--clear":
        raw = None
    else:
        raw = Path(source).read_text()
        logging.basicConfig(format="  %(message)s")
        entries = json.loads(raw)
        valid = parse_highlights(raw)  # logs why each invalid entry is skipped
        if not isinstance(entries, list) or len(valid) != len(entries):
            sys.exit("Not changed: fix the entries above.")
        raw = json.dumps(entries, separators=(",", ":"))

    env = own_environment(service)
    before = sorted(env)
    if raw is None:
        env.pop(ENV_VAR, None)
    else:
        env[ENV_VAR] = raw

    fd, path = tempfile.mkstemp(suffix=".json")  # 0600; holds secrets for a moment
    try:
        with os.fdopen(fd, "w") as f:
            json.dump({"runtimeEnvironment": env}, f)
        northflank(["update", "service", "runtime-environment", "--serviceId", service, "--file", path])
    finally:
        os.unlink(path)

    after = sorted(own_environment(service))
    print(f"{service}: own variables {before} -> {after}")
    if raw is not None:
        live = active_highlights(raw, datetime.now(timezone.utc))
        titles = [h["title"] for h in live]
        print(f"Live now: {titles if titles else 'none yet (each shows from its start time)'}")
    print("Northflank restarts the service to apply it; check /api/community once it's up.")


if __name__ == "__main__":
    main()
