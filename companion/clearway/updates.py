"""(1.6.0) "New version available": asks GitHub once per start for Clearway's latest release.

Only a line in Settings with a link: nothing is downloaded and nothing pops up. The request says nothing about you
(User-Agent "Clearway", no CID, no token). Without internet, or when GitHub refuses, nothing is shown.
"""
from __future__ import annotations

import json
import logging
import os
import re
import threading
import urllib.request

from . import __version__

log = logging.getLogger("clearway.updates")

# by number, so it keeps working when the repository is renamed
URL = os.environ.get("CLEARWAY_UPDATE_URL", "https://api.github.com/repositories/1455573388/releases/latest")


def version_key(text: str) -> tuple[int, ...]:
    """'v1.5.35' -> (1, 5, 35). Compared part by part: 1.6 is newer than 1.5.35, and 1.6.0 is the same as 1.6."""
    m = re.search(r"\d+(?:\.\d+)*", str(text or ""))
    parts = [int(p) for p in m.group(0).split(".")] if m else []
    while parts and parts[-1] == 0:
        parts.pop()
    return tuple(parts)


def check(current: str = __version__) -> dict | None:
    """{"version": "1.7.0", "url": "https://github.com/..."} when there's a newer release, else None."""
    if not URL:
        return None
    req = urllib.request.Request(URL, headers={"User-Agent": "Clearway", "Accept": "application/vnd.github+json"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8", "replace"))
    tag, page = str(data.get("tag_name") or ""), str(data.get("html_url") or "")
    if data.get("draft") or data.get("prerelease") or not page.startswith("https://github.com/"):
        return None
    if version_key(tag) <= version_key(current):
        return None
    return {"version": tag.lstrip("vV"), "url": page}


def start(session) -> None:
    """In the background, so it never delays the start."""
    def run():
        try:
            found = check() if session.cfg.get("update_check") else None
        except Exception as exc:
            log.info("Update check: %s", exc)
            return
        with session.lock:
            session.update_info = found
            session._bump()
    threading.Thread(target=run, daemon=True, name="update-check").start()
