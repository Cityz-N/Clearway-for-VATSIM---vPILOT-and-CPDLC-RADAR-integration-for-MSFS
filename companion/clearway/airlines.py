"""(1.6.1) Airline logos for the MSFS panel: the square logo next to your callsign, and its symbol for the icon.

The logos are the airlines' own, so none come with Clearway: the one for your callsign is downloaded once from
pics.avs.io (only the airline's two-character code is sent) and kept in data/logos. They are a symbol on a flat
background, so the symbol can be cut out and traced into an SVG shape, which the panel fills with the icon's colour
exactly like Clearway's speech bubble. web/logos holds the ones Clearway draws itself
(tools/make_logos.py): airlines that aren't on that site, or whose logo is only a line of text.
"""
from __future__ import annotations

import json
import logging
import math
import os
import re
import threading
import time
import urllib.error
import urllib.request
import zlib
from io import BytesIO

log = logging.getLogger("clearway.airlines")

LOGO_URL = os.environ.get("CLEARWAY_LOGO_URL", "https://pics.avs.io/al_square/200/200/{}.png")
# no square logo there, but a wide one (checked by eye: for other codes the wide one can be another airline's)
WIDE_URL = os.environ.get("CLEARWAY_LOGO_URL", "https://pics.avs.io/200/200/{}.png")
WIDE = {"5K", "5Y", "ES", "FX", "NC", "OO", "W8"}
UA = "Clearway-CPDLC/1.0"
SIZE = 200                  # pixels traced
BOX = 24.0                  # the shape's view box, like the speech bubble's
SHAPE_VERSION = 1           # raise it when the tracing changes: kept shapes are then made again
RETRY_S = 60                # after a network failure
MAX_BYTES = 400_000

_lock = threading.Lock()
_missing: set[str] = set()          # no logo on the site (asked once per Clearway start)
_failed: dict[str, float] = {}      # network failures: when


def logo_iata(iata: str) -> str | None:
    """A code from Clearway's own airline list, nothing else (it becomes part of an address and a file name)."""
    from .airline_list import AIRLINES
    iata = str(iata or "").upper()
    if re.fullmatch(r"[A-Z0-9]{2}", iata) and any(a[0] == iata for a in AIRLINES.values()):
        return iata
    return None


def _dir():
    from .config import data_dir
    d = data_dir() / "logos"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _write(path, data: bytes) -> None:
    tmp = path.with_name(path.name + ".tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


def logo_png(iata: str) -> bytes | None:
    """The square logo, or None (no logo, or not reachable now)."""
    from .server import web_root
    code = logo_iata(iata)
    if not code:
        return None
    own = web_root() / "logos" / f"{code}.png"
    if own.is_file():
        return own.read_bytes()
    with _lock:                                # one download at a time: both requests of a new callsign share it
        path = _dir() / f"{code}.png"
        if path.is_file():
            return path.read_bytes()
        if code in _missing or time.time() - _failed.get(code, 0) < RETRY_S:
            return None
        try:
            req = urllib.request.Request((WIDE_URL if code in WIDE else LOGO_URL).format(code), headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=10) as resp:
                data = resp.read(MAX_BYTES + 1)
            if len(data) > MAX_BYTES or data[:8] != b"\x89PNG\r\n\x1a\n":
                raise ValueError("not a logo")
        except urllib.error.HTTPError as exc:
            if exc.code in (403, 404, 410):
                _missing.add(code)
            else:
                _failed[code] = time.time()
            return None
        except Exception as exc:                # offline...
            _failed[code] = time.time()
            log.debug("logo %s: %s", code, exc)
            return None
        try:
            _write(path, data)
        except OSError as exc:
            log.warning("Couldn't keep the logo: %s", exc)
        return data


def logo_chip(iata: str) -> bytes | None:
    """The logo for next to the callsign: the wide ones without their empty top and bottom."""
    png = logo_png(iata)
    if not png or str(iata).upper() not in WIDE:
        return png
    try:
        from PIL import Image
        im = Image.open(BytesIO(png)).convert("RGBA")
        buf = BytesIO()
        im.crop(im.getchannel("A").getbbox()).save(buf, "PNG")
        return buf.getvalue()
    except Exception as exc:
        log.warning("logo %s not cropped: %s", iata, exc)
        return png


def logo_shape(iata: str) -> dict:
    """{"path": SVG path in a 24 x 24 box} or {"path": ""}; "retry": the site couldn't be reached, ask again later."""
    code = logo_iata(iata)
    if not code:
        return {"path": ""}
    from .server import web_root
    own = web_root() / "logos" / f"{code}-symbol.png"       # the real logo is only a line of text: Clearway's own symbol
    png = own.read_bytes() if own.is_file() else logo_png(code)
    if not png:
        return {"path": "", "retry": code in _failed and code not in _missing}
    path = _dir() / f"{code}.json"
    key = f"{SHAPE_VERSION}-{zlib.crc32(png)}"
    try:
        kept = json.loads(path.read_text(encoding="utf-8"))
        if kept.get("key") == key:
            return {"path": kept["path"]}
    except (OSError, ValueError, KeyError, AttributeError):
        pass
    try:
        shape = trace(png)
    except Exception as exc:                    # an odd picture: the icon keeps Clearway's bubble
        log.warning("logo %s not traced: %s", code, exc)
        shape = ""
    try:
        _write(path, json.dumps({"key": key, "path": shape}).encode())
    except OSError:
        pass
    return {"path": shape}


# ------------------------------------------------------------ picture -> shape
def _cover(png: bytes) -> list[float] | None:
    """How much each pixel belongs to the symbol, 0-1: how far its colour is from the background (the corner)."""
    from PIL import Image
    n = SIZE
    im = Image.open(BytesIO(png)).convert("RGBA").resize((n, n), Image.LANCZOS)
    px = list(im.getdata())
    r0, g0, b0, a0 = px[6 * n + 6]
    if a0 < 128:                                # no background: the picture's own transparency
        e = [p[3] / 255 for p in px]
    else:
        e = [math.dist(p[:3], (r0, g0, b0)) if p[3] > 200 else 0.0 for p in px]
        if max(e) < 40:                         # one colour with the symbol left transparent in it (United)
            e = [255.0 - p[3] for p in px]
    for i in range(n):                          # a clean border, so every outline closes
        for k in (0, 1, 2, n - 3, n - 2, n - 1):
            e[k * n + i] = e[i * n + k] = 0.0
    top = max(e)
    if a0 >= 128 and top < 40:                  # a plain square
        return None
    v = [min(1.0, max(0.0, (x / top - 0.08) / 0.42)) for x in e]
    return _inner(v, px)


def _inner(v: list[float], px: list) -> list[float]:
    """A solid badge (a disc, a seal) says nothing in one colour: what's drawn on it is cut out of it."""
    n = SIZE
    on = [i for i, x in enumerate(v) if x >= 0.5]
    if not on:
        return v
    xs, ys = [i % n for i in on], [i // n for i in on]
    if len(on) < 0.7 * (max(xs) - min(xs) + 1) * (max(ys) - min(ys) + 1):
        return v
    count: dict = {}
    for i in on:
        k = tuple(c >> 5 for c in px[i][:3])
        count[k] = count.get(k, 0) + 1
    k = max(count, key=count.get)               # the badge's own colour: the most common one
    same = [px[i] for i in on if tuple(c >> 5 for c in px[i][:3]) == k]
    own = [sum(p[c] for p in same) / len(same) for c in range(3)]
    off = {i: math.dist(px[i][:3], own) for i in on}
    cut = [i for i in on if off[i] > 90]
    if not 0.06 * len(on) < len(cut) < 0.6 * len(on):
        return v
    left = [i for i in on if off[i] <= 90]      # only details inside it: a part of the outline (TAP's P) stays
    lx, ly = [i % n for i in left], [i // n for i in left]
    if min(lx) - min(xs) > 3 or max(xs) - max(lx) > 3 or min(ly) - min(ys) > 3 or max(ys) - max(ly) > 3:
        return v
    return [x * (1 - min(1.0, max(0.0, (off.get(i, 0) - 50) / 80))) for i, x in enumerate(v)]


def _outlines(v: list[float], n: int) -> list[list[tuple[float, float]]]:
    """Marching squares at 0.5, with the crossing points interpolated (smooth edges from the anti-aliasing)."""
    nxt: dict = {}
    pts: dict = {}

    def cross(x0, y0, x1, y1):
        key = (x0, y0, x1, y1) if (x0, y0) < (x1, y1) else (x1, y1, x0, y0)
        if key not in pts:
            a, b = v[key[1] * n + key[0]], v[key[3] * n + key[2]]
            t = (0.5 - a) / (b - a)
            pts[key] = (key[0] + (key[2] - key[0]) * t, key[1] + (key[3] - key[1]) * t)
        return key

    for y in range(n - 1):
        row, below = v[y * n:(y + 1) * n], v[(y + 1) * n:(y + 2) * n]
        for x in range(n - 1):
            c = ((row[x] >= .5) << 3) | ((row[x + 1] >= .5) << 2) | ((below[x + 1] >= .5) << 1) | (below[x] >= .5)
            if c in (0, 15):
                continue
            top, right = (x, y, x + 1, y), (x + 1, y, x + 1, y + 1)
            bottom, left = (x, y + 1, x + 1, y + 1), (x, y, x, y + 1)
            # each segment keeps the symbol on the same side, so the pieces chain head to tail
            for a, b in {1: [(bottom, left)], 2: [(right, bottom)], 3: [(right, left)], 4: [(top, right)],
                         5: [(top, left), (bottom, right)], 6: [(top, bottom)], 7: [(top, left)], 8: [(left, top)],
                         9: [(bottom, top)], 10: [(left, bottom), (right, top)], 11: [(right, top)], 12: [(left, right)],
                         13: [(bottom, right)], 14: [(left, bottom)]}[c]:
                nxt[cross(*a)] = cross(*b)
    loops = []
    while nxt:
        start = key = next(iter(nxt))
        loop = []
        while key in nxt:
            loop.append(pts[key])
            key = nxt.pop(key)
        if key == start and len(loop) > 2:
            loops.append(loop)
    return loops


def _simplify(p: list, tol: float) -> list:
    """Douglas-Peucker: drops the points that don't change the outline by more than tol."""
    keep = {0, len(p) - 1}
    stack = [(0, len(p) - 1)]
    while stack:
        i, j = stack.pop()
        (ax, ay), (bx, by) = p[i], p[j]
        dx, dy = bx - ax, by - ay
        length = math.hypot(dx, dy)
        worst, at = tol, 0
        for k in range(i + 1, j):
            x, y = p[k]
            d = abs(dx * (y - ay) - dy * (x - ax)) / length if length else math.hypot(x - ax, y - ay)
            if d > worst:
                worst, at = d, k
        if at:
            keep.add(at)
            stack += [(i, at), (at, j)]
    return [p[k] for k in sorted(keep)]


def _area(p: list) -> float:
    return sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(len(p))) / 2


def trace(png: bytes) -> str:
    """The symbol as one SVG path (fill-rule evenodd), centred and as big as it fits in the box; "" when there's none."""
    v = _cover(png)
    if not v:
        return ""
    loops = [p for p in _outlines(v, SIZE) if abs(_area(p)) >= 5]        # without specks
    if not loops:
        return ""
    xs, ys = [x for p in loops for x, _ in p], [y for p in loops for _, y in p]
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    filled = abs(sum(_area(p) for p in loops)) / (w * h)
    if max(w, h) < SIZE * 0.15 or filled > 0.94:    # a dot, or a plain rectangle
        return ""
    if min(w, h) < max(w, h) * 0.16:            # a line of small text: unreadable on the icon
        return ""
    k = BOX / max(w, h)
    ox, oy = (BOX - w * k) / 2 - min(xs) * k, (BOX - h * k) / 2 - min(ys) * k
    out = []
    for p in loops:
        half = len(p) // 2                      # closed: simplified as two halves
        q = _simplify(p[:half + 1], 0.22)[:-1] + _simplify(p[half:] + p[:1], 0.22)[:-1]
        if len(q) > 2:
            out.append("M" + "L".join(f"{x * k + ox:.2f} {y * k + oy:.2f}" for x, y in q) + "Z")
    return "".join(out)
