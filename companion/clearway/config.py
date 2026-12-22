"""Settings storage for the Clearway companion.

Settings live in %APPDATA%\\Clearway\\config.json (or ~/.clearway on other systems)
so they survive updates of the executable.
"""
from __future__ import annotations

import json
import os
import secrets
import string
import threading
from pathlib import Path

APP_NAME = "Clearway"


def data_dir() -> Path:
    override = os.environ.get("CLEARWAY_DATA_DIR")   # handy for development/testing
    base = os.environ.get("APPDATA")
    if override:
        path = Path(override)
    else:
        path = Path(base) / APP_NAME if base else Path.home() / ".clearway"
    path.mkdir(parents=True, exist_ok=True)
    return path


def _random_token(n: int) -> str:
    alphabet = string.ascii_lowercase + string.digits
    return "".join(secrets.choice(alphabet) for _ in range(n))


DEFAULTS = {
    # Hoppie / network
    "hoppie_logon": "",
    "vatsim_cid": "",
    "callsign_override": "",          # leave empty to read callsign from VATSIM
    "hoppie_url": "http://www.hoppie.nl/acars/system/connect.html",
    # (1.5.2) phone notifications (ntfy) removed at VATSIM's request: their settings are no longer read, so an old
    # config.json drops them the next time it's saved
    "panel_animations": True,         # icon animations and the sliding peek
    "panel_airline": True,            # (1.6.1) the airline's symbol on the MSFS icon instead of the bubble (airlines.py)
    "panel_size": 100,                # (1.6.2) size of the MSFS panel in % (70-150)
    "panel_regular": False,           # (1.6.0) regular text in the MSFS panel instead of bold
    "update_check": True,             # (1.6.0) look for a newer release on GitHub at start (updates.py)
    "panel_glass": False,             # (1.5.3) the MSFS panel's "Glass" look (shine, rim, glass pills on the active tab/chat)
    # Behaviour
    "adsc_enabled": True,
    "open_browser_on_start": False,   # Clearway lives in the tray; double-click to open
    "theme": "dark",                  # "dark" (navy), "black", "light" or "custom" (1.5.0)
    # (1.5.0) edited colours per theme: {"dark": {"bg": "#rrggbb", ...}, ..., "custom": {...}}; missing = the default
    "theme_colors": {},
    "map_colored": False,             # radar map in the theme's sea / land colours (off: the grey map)
    "radar_rings": [],                # radar range rings [{icao, nm, lat, lon}] (radar.py)
    # vPilot plugin
    "vpilot_auto_connect": True,      # connect to Hoppie as soon as vPilot connects to VATSIM
    "vpilot_all_frequency": False,    # alert for all frequency text, not only messages that mention you
    "vpilot_callsign": "",            # last details used to connect vPilot (filled automatically)
    "vpilot_type": "",
    "vpilot_selcal": "",
    "vpilot_selcal_now": "",          # (1.6.1) "CALLSIGN AB-CD": the SELCAL this VATSIM connection was made with ("" = none)
    "vpilot_observer": False,         # last "connect as observer" choice
    "quit_with_vpilot": True,         # quit Clearway when vPilot closes (only if vPilot ran during this session)
    "quit_with_sim": False,           # (1.6.2) quit Clearway when MSFS closes (only if MSFS ran during this session)
    "discord_presence": False,        # (1.6.3) your flight on your Discord profile while MSFS runs (shown to your friends)
    # MSFS panel: while a panel text field has the cursor, Clearway holds back key presses from
    # MSFS and other programs (ChasePlane...) and types them into the panel itself
    "panel_capture_keys": True,
    "simbrief_user": "",              # SimBrief username or pilot ID (SELCAL tab: latest flight plan)
    "vdgs_tsat": True,               # read your TSAT from the vIFF / CDM network (VDGS) for the panel clock
    "config_version": 2,
    # Local web server
    "port": 8787,
    "pair_key": "",                   # generated on first start, protects the API on your LAN
}


THEMES = ("dark", "black", "light", "custom")
COLOR_KEYS = ("bg", "bg2", "box", "accent", "text", "icon_bg", "icon_fg", "sea", "land")


# numbers in a theme: (lowest, highest, decimals). (1.6.0) the icon's own transparency, normal and with nothing waiting,
# and the two-colour background: its direction in degrees and how wide the blend is, in %
NUMBER_KEYS = {"alpha": (0.01, 1.0, 2), "box_alpha": (0.01, 1.0, 2), "icon_alpha": (0.01, 1.0, 2), "icon_idle": (0.01, 1.0, 2),
               "grad_dir": (0, 360, 0), "grad_size": (0, 100, 0)}


def _hex(v) -> str | None:
    v = str(v or "").strip().lower()
    if len(v) == 7 and v[0] == "#" and all(c in "0123456789abcdef" for c in v[1:]):
        return v
    return None


def _merge_theme_colors(current: dict, update: dict) -> dict:
    """update: {"dark": {"bg": "#112233", "alpha": 0.6, ...}} changes those values; {"dark": null} resets the theme."""
    out = {t: dict(current.get(t) or {}) for t in THEMES if isinstance(current.get(t), dict)}
    for theme, vals in update.items():
        if theme not in THEMES:
            continue
        if vals is None:
            out.pop(theme, None)
            continue
        if not isinstance(vals, dict):
            continue
        cur = out.setdefault(theme, {})
        for k, v in vals.items():
            if k in COLOR_KEYS and _hex(v):
                cur[k] = _hex(v)
            elif k == "grad":                    # (1.6.0) two-colour background on / off
                cur[k] = bool(v)
            elif k in NUMBER_KEYS:
                lo, hi, dec = NUMBER_KEYS[k]
                try:
                    n = float(v)
                except (TypeError, ValueError):
                    continue
                if n == n:                       # not NaN
                    n = max(lo, min(hi, n))
                    cur[k] = round(n, dec) if dec else int(round(n))
    return out


class Config:
    def __init__(self, path: Path | None = None):
        self.path = path or data_dir() / "config.json"
        self._lock = threading.Lock()
        self.values = dict(DEFAULTS)
        self.load()
        changed = False
        if int(self.values.get("config_version") or 1) < 2:
            # v0.1 opened the browser on every start; the tray icon replaces that.
            self.values["open_browser_on_start"] = False
            self.values["config_version"] = 2
            changed = True
        if not self.values.get("pair_key"):
            self.values["pair_key"] = _random_token(24)
            changed = True
        if changed:
            self.save()

    def load(self) -> None:
        if self.path.exists():
            try:
                data = json.loads(self.path.read_text(encoding="utf-8"))
                for key in DEFAULTS:
                    if key in data:
                        self.values[key] = data[key]
                # files written before versioning existed count as version 1
                self.values["config_version"] = data.get("config_version", 1)
            except (OSError, ValueError):
                pass

    def save(self) -> None:
        with self._lock:
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.values, indent=2), encoding="utf-8")
            tmp.replace(self.path)

    def get(self, key: str):
        return self.values.get(key, DEFAULTS.get(key))

    def update(self, data: dict) -> None:
        """Update editable settings from the UI. Unknown keys are ignored."""
        editable = {
            "hoppie_logon": str, "vatsim_cid": str, "callsign_override": str,
            "adsc_enabled": bool, "open_browser_on_start": bool, "theme": str, "panel_glass": bool,
            "panel_animations": bool, "panel_airline": bool, "panel_regular": bool, "update_check": bool,
            "vpilot_auto_connect": bool, "vpilot_all_frequency": bool,
            "vpilot_callsign": str, "vpilot_type": str, "vpilot_selcal": str, "vpilot_selcal_now": str, "vpilot_observer": bool,
            "panel_capture_keys": bool, "simbrief_user": str, "vdgs_tsat": bool, "quit_with_vpilot": bool, "quit_with_sim": bool,
            "discord_presence": bool,
        }
        if isinstance(data.get("radar_rings"), list):        # (1.5.0) radar range rings, validated by radar.py
            self.values["radar_rings"] = data["radar_rings"][:5]
        if isinstance(data.get("theme_colors"), dict):       # (1.5.0) theme editor: one theme's colours, or reset
            self.values["theme_colors"] = _merge_theme_colors(self.values.get("theme_colors") or {}, data["theme_colors"])
        if "panel_size" in data:
            try:
                self.values["panel_size"] = max(70, min(150, int(data["panel_size"])))
            except (TypeError, ValueError, OverflowError):
                pass
        if "map_colored" in data:
            self.values["map_colored"] = bool(data["map_colored"])
        for key, kind in editable.items():
            if key in data:
                value = data[key]
                if kind is bool:
                    value = bool(value)
                else:
                    value = str(value).strip()
                    if key == "callsign_override":
                        value = value.upper()
                    if key == "theme" and value not in ("dark", "black", "light", "custom"):
                        continue
                self.values[key] = value
        self.save()

    def public(self) -> dict:
        """Settings safe to show in the UI (logon code is masked)."""
        logon = self.values.get("hoppie_logon", "")
        return {
            "hoppie_logon_set": bool(logon),
            "hoppie_logon_hint": (logon[:2] + "•" * max(0, len(logon) - 4) + logon[-2:]) if len(logon) > 4 else ("•" * len(logon)),
            "vatsim_cid": self.values.get("vatsim_cid", ""),
            "callsign_override": self.values.get("callsign_override", ""),
            "adsc_enabled": self.values.get("adsc_enabled", True),
            "open_browser_on_start": self.values.get("open_browser_on_start", False),
            "theme": self.values.get("theme", "dark"),
            "theme_colors": self.values.get("theme_colors") or {},
            "map_colored": bool(self.values.get("map_colored", False)),
            "panel_glass": bool(self.values.get("panel_glass", False)),
            "panel_animations": bool(self.values.get("panel_animations", True)),
            "panel_airline": bool(self.values.get("panel_airline", True)),
            "panel_size": self.values.get("panel_size", 100),
            "panel_regular": bool(self.values.get("panel_regular", False)),
            "update_check": bool(self.values.get("update_check", True)),
            "vpilot_auto_connect": self.values.get("vpilot_auto_connect", True),
            "vpilot_all_frequency": self.values.get("vpilot_all_frequency", False),
            "vdgs_tsat": self.values.get("vdgs_tsat", True),
            "quit_with_vpilot": self.values.get("quit_with_vpilot", True),
            "quit_with_sim": bool(self.values.get("quit_with_sim", False)),
            "discord_presence": bool(self.values.get("discord_presence", False)),
            "panel_capture_keys": self.values.get("panel_capture_keys", True),
            "port": self.values.get("port"),
        }
