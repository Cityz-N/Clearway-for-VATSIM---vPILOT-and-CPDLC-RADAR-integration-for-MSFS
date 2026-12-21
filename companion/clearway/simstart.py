"""(1.6.0; 2024 since 1.6.2) "Start Clearway with MSFS 2020 / 2024": Clearway's entry in the sim's exe.xml.

MSFS starts the programs listed in exe.xml when it loads. Other add-ons use the same file, so it's edited as text:
only Clearway's own entry is added or removed, everything else stays byte for byte, a copy is kept next to it
(exe.xml.clearway-backup), and a file that can't be read is left alone. Each sim has its own list, and its own switch.
"""
from __future__ import annotations

import logging
import os
import re
import sys
import xml.etree.ElementTree as ET
from pathlib import Path
from xml.sax.saxutils import escape

from .config import data_dir

log = logging.getLogger("clearway.simstart")

NAME = "Clearway for VATSIM"
ENTRY = re.compile(rb"[ \t]*<Launch\.Addon>(?:(?!</Launch\.Addon>).)*?<Name>\s*" + NAME.encode() +
                   rb"\s*</Name>(?:(?!</Launch\.Addon>).)*?</Launch\.Addon>[ \t]*\r?\n?", re.S | re.I)
END = re.compile(rb"</SimBase\.Document>", re.I)
EMPTY = (b'<?xml version="1.0" encoding="utf-8"?>\r\n<SimBase.Document Type="Launch" version="1,0">\r\n'
         b'  <Descr>Launch</Descr>\r\n  <Filename>EXE.xml</Filename>\r\n</SimBase.Document>\r\n')


SIMS = {"2020": ("Microsoft.FlightSimulator_8wekyb3d8bbwe", "Microsoft Flight Simulator"),       # MS Store / Xbox app, Steam
        "2024": ("Microsoft.Limitless_8wekyb3d8bbwe", "Microsoft Flight Simulator 2024")}


def sim_dirs(sim: str) -> list[Path]:
    """The folders of this MSFS installed here (MS Store / Xbox app, Steam): where its exe.xml goes."""
    if "CLEARWAY_SIM_DIR" in os.environ:                    # tests never touch the real ones
        over = os.environ.get("CLEARWAY_SIM_DIR" + ("_2024" if sim == "2024" else ""))
        return [Path(over)] if over and Path(over).is_dir() else []
    store, steam = SIMS[sim]
    local, roaming = os.environ.get("LOCALAPPDATA", ""), os.environ.get("APPDATA", "")
    found = [Path(local) / "Packages" / store / "LocalCache",
             Path(roaming) / steam]
    return [d for d in found if (d / "UserCfg.opt").is_file()]


def our_exe() -> str:
    if getattr(sys, "frozen", False):
        return sys.executable
    try:                                                    # run from source: the installed Clearway.exe, if any
        path = (data_dir() / "app_path.txt").read_text(encoding="utf-8").strip()
        return path if Path(path).is_file() else ""
    except OSError:
        return ""


def _programs(raw: bytes) -> list[tuple[str, str]]:
    """(name, path) of every program listed. Raises when the file isn't valid."""
    root = ET.fromstring(raw)
    return [((a.findtext("Name") or "").strip(), (a.findtext("Path") or "").strip()) for a in root.iter("Launch.Addon")]


def _encoding(raw: bytes) -> str:
    m = re.match(rb"\s*(?:\xef\xbb\xbf)?<\?xml[^>]*encoding=[\"']([\w\-]+)", raw)
    return m.group(1).decode() if m else "utf-8"


def _entry(exe: str, raw: bytes) -> bytes:
    nl = "\r\n" if b"\r\n" in raw else "\n"
    lines = ["  <Launch.Addon>", "    <Disabled>False</Disabled>", "    <ManualLoad>False</ManualLoad>",
             f"    <Name>{NAME}</Name>", f"    <Path>{escape(exe)}</Path>", "    <CommandLine>--with-sim</CommandLine>",
             "    <NewConsole>False</NewConsole>", "  </Launch.Addon>", ""]
    return nl.join(lines).encode(_encoding(raw), "xmlcharrefreplace")


def _write(path: Path, old: bytes | None, new: bytes) -> None:
    if old is not None:
        path.with_name(path.name + ".clearway-backup").write_bytes(old)
    tmp = path.with_name(path.name + ".clearway-tmp")
    tmp.write_bytes(new)
    tmp.replace(path)


def _change(folder: Path, exe: str | None) -> None:
    """Add (or update) Clearway's entry with this exe, or remove it (None)."""
    path = folder / "exe.xml"
    old = path.read_bytes() if path.is_file() else None
    if old is None and exe is None:
        return
    base = old if old is not None else EMPTY
    try:
        others = [p for p in _programs(base) if p[0].lower() != NAME.lower()]
    except (ET.ParseError, LookupError, ValueError) as exc:
        raise ValueError("MSFS's exe.xml can't be read, so Clearway left it alone.") from exc
    new = ENTRY.sub(b"", base)
    if exe is not None:
        ends = list(END.finditer(new))
        if not ends:
            raise ValueError("MSFS's exe.xml has an unexpected layout, so Clearway left it alone.")
        at = ends[-1].start()
        new = new[:at] + _entry(exe, base) + new[at:]
    try:                                                    # the result has to be valid, with every other program kept
        after = _programs(new)
    except (ET.ParseError, LookupError, ValueError) as exc:
        raise ValueError("MSFS's exe.xml couldn't be changed safely, so Clearway left it alone.") from exc
    mine = [p for p in after if p[0].lower() == NAME.lower()]
    if [p for p in after if p[0].lower() != NAME.lower()] != others or len(mine) != (0 if exe is None else 1):
        raise ValueError("MSFS's exe.xml couldn't be changed safely, so Clearway left it alone.")
    if new != base or old is None:
        _write(path, old, new)
        log.info("exe.xml: Clearway %s (%s)", "removed" if exe is None else "added", path)


def status() -> dict:
    """{"2020": {"available": found here, "on": Clearway is in its exe.xml}, "2024": the same}"""
    return {sim: _status(sim) for sim in SIMS}


def _status(sim: str) -> dict:
    dirs, on = sim_dirs(sim), False
    for d in dirs:
        try:
            on = on or any(n.lower() == NAME.lower() for n, _ in _programs((d / "exe.xml").read_bytes()))
        except (OSError, ET.ParseError, LookupError, ValueError):
            pass
    return {"available": bool(dirs), "on": on}


def set_enabled(on: bool, sim: str = "2020") -> None:
    if sim not in SIMS:
        raise ValueError("Unknown simulator.")
    dirs = sim_dirs(sim)
    if not dirs:
        raise ValueError(f"MSFS {sim} wasn't found on this PC.")
    exe = our_exe() if on else None
    if on and not exe:
        raise ValueError("Start Clearway.exe once first, so it knows where it is.")
    try:
        for d in dirs:
            _change(d, exe)
    except OSError as exc:
        raise ValueError(f"MSFS's exe.xml couldn't be changed ({exc.strerror or exc}).") from exc


def refresh() -> None:
    """At start: Clearway was moved and the sim still points at a Clearway.exe that's gone: point it here."""
    exe = our_exe()
    if not exe or not getattr(sys, "frozen", False):
        return
    for d in [d for sim in SIMS for d in sim_dirs(sim)]:
        try:
            old = next((p for n, p in _programs((d / "exe.xml").read_bytes()) if n.lower() == NAME.lower()), None)
            if old and not Path(old).is_file():
                _change(d, exe)
        except (OSError, ET.ParseError, LookupError, ValueError) as exc:
            log.info("exe.xml not refreshed: %s", exc)
