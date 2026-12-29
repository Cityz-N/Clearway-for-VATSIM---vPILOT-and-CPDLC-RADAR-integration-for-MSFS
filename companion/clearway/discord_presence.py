"""(1.6.3) Discord Rich Presence: your flight on your Discord profile, while MSFS 2020 or 2024 runs.

    Playing Clearway - MSFS 2020          (the Discord application's name: one application per sim)
    BAW117 | EGLL - KJFK                  (callsign, departure, arrival)
    VATSIM | Cruise | ETA 14:32z          (VATSIM or Offline, phase of flight, one item that depends on the phase)

Without a flight plan of today (1.6.4): "No flight plan | Offline" and "At LFPG | At gate | 2 POB" ("At ..." only
parked within 5 nm of an airport).

The picture is the airline's logo (uploaded to the Discord applications, see discord_logos.py; else its square logo from
the logo site), or Clearway's logo without an airline. Setting "discord_presence", off by default: your callsign and
route are shown to your Discord friends.

Talks only to the Discord app on this PC, through its local pipe (\\\\.\\pipe\\discord-ipc-0): a handshake with the
application's ID, then SET_ACTIVITY, at most every 15 s (Discord's limit). Nothing goes over the internet from here.
No sim running, the setting off or Discord closed: nothing is shown (closing the pipe clears the card).
"""
from __future__ import annotations

import json
import logging
import math
import os
import struct
import threading
import time
import uuid
from datetime import datetime, timezone

from .airlines import LOGO_URL
from .discord_logos import UPLOADED
from .procs import process_running
from .selcal import airline_for, normalize_callsign

log = logging.getLogger("clearway.discord")

APPS = {"2020": "1584733733771149344", "2024": "1584746381321437237"}   # public Application IDs, not secrets
SIM_EXES = os.environ.get("CLEARWAY_SIM_EXES", "FlightSimulator.exe;FlightSimulator2024.exe").split(";")   # 2020, 2024
PIPE = os.environ.get("CLEARWAY_DISCORD_PIPE", r"\\.\pipe\discord-ipc-")   # + 0..9 (tests: a fake Discord)
MIN_GAP = 15.0                   # seconds between two cards (Discord drops faster updates)
FRESH = 30.0                     # seconds a sim sample from the panel counts
TRANSITION_FT = 18000            # flight levels from here (the transition altitude isn't known)
ON_TIME_MIN = 5                  # "On time": off-block within 5 minutes of SimBrief's departure time
SIMBRIEF_EVERY = 15 * 60         # the SimBrief plan is read again after this (PAX, departure time)
PLAN_MAX_AGE = 24 * 3600         # (1.6.4) an older SimBrief plan isn't this flight's: "No flight plan"
AT_AIRPORT_NM = 5                # (1.6.4) no plan, on the ground this close to an airport: "At LFPG"

PHASES = ("At gate", "Taxi", "Lined up", "Take-off", "Climb", "Cruise", "Descent", "Approach", "Landed")


# ------------------------------------------------------------ the pipe
class Discord:
    """One connection to the Discord app, for one application (the "Playing ..." name)."""

    OP_HANDSHAKE, OP_FRAME, OP_CLOSE = 0, 1, 2

    def __init__(self, app_id: str):
        self.app_id = app_id
        self.f = None

    def connect(self) -> bool:
        for n in range(10):
            try:
                f = open(f"{PIPE}{n}", "r+b", buffering=0)
            except OSError:
                continue
            self.f = f
            try:
                self._send(self.OP_HANDSHAKE, {"v": 1, "client_id": self.app_id})
                op, data = self._recv()
                if op == self.OP_FRAME and data.get("evt") == "READY":
                    return True
                log.info("Discord refused the connection: %s", data.get("message") or data)
            except (OSError, ValueError, struct.error) as exc:
                log.debug("Discord pipe %d: %s", n, exc)
            self.close()
        return False

    def set_activity(self, activity: dict | None) -> None:
        self._send(self.OP_FRAME, {"cmd": "SET_ACTIVITY", "args": {"pid": os.getpid(), "activity": activity},
                                   "nonce": str(uuid.uuid4())})
        op, data = self._recv()
        if op == self.OP_CLOSE:
            raise OSError(f"Discord closed the connection: {data.get('message') or data}")
        if data.get("evt") == "ERROR":
            log.warning("Discord didn't take the card: %s", (data.get("data") or {}).get("message") or data)

    def close(self) -> None:
        if self.f:
            try:
                self.f.close()
            except OSError:
                pass
        self.f = None

    def _send(self, op: int, payload: dict) -> None:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        self.f.write(struct.pack("<II", op, len(body)) + body)

    def _read(self, n: int) -> bytes:
        out = b""
        while len(out) < n:
            chunk = self.f.read(n - len(out))
            if not chunk:
                raise OSError("Discord closed the pipe")
            out += chunk
        return out

    def _recv(self) -> tuple[int, dict]:
        op, size = struct.unpack("<II", self._read(8))
        return op, json.loads(self._read(size).decode("utf-8", "replace")) if size else {}


# ------------------------------------------------------------ phase of flight
def distance_nm(a: tuple[float, float], b: tuple[float, float]) -> float:
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 3440.065 * 2 * math.asin(min(1.0, math.sqrt(h)))


class Flight:
    """Follows one flight from samples of the plane (sim through the panel every 10 s, else VATSIM every 15 s):
    at gate, off-block, take-off and landing times, and the phase."""

    def __init__(self, key: tuple):
        self.key = key
        self.off_block = self.takeoff = self.landed = None      # Unix times
        self.takeoff_known = True
        self.phase: str | None = None
        self.last: dict | None = None
        self.gate_alt: float | None = None

    def update(self, s: dict, dist_arr: float | None) -> str:
        """s: {ts, lat, lon, alt, gs, vs, ground (True/False/None = unknown, VATSIM), agl (None = unknown)}."""
        prev = self.last
        if s.get("vs") is None:                                 # VATSIM: vertical speed from two samples
            s["vs"] = ((s["alt"] - prev["alt"]) / (s["ts"] - prev["ts"]) * 60
                       if prev and 5 < s["ts"] - prev["ts"] < 600 else 0.0)
        if s.get("ground") is None:                             # VATSIM: no on-ground flag
            s["ground"] = s["gs"] < 50 or (self.takeoff is None and self.gate_alt is not None
                                            and abs(s["alt"] - self.gate_alt) < 150 and abs(s["vs"]) < 300 and s["gs"] < 100)
        self.last = s
        now = s["ts"]
        if s["ground"]:
            if self.takeoff is not None and self.landed is None:
                self.landed = now
            if self.takeoff is None:
                if s.get("runway") and self.off_block is None:  # (1.6.41) started on the runway: never at a gate
                    self.off_block = now
                elif s["gs"] < 3 and self.off_block is None:
                    self.gate_alt = s["alt"]
                elif s["gs"] >= 3 and self.off_block is None:
                    self.off_block = now
        else:
            if self.takeoff is None:
                if prev is None:                                # first seen in the air: take-off time unknown
                    self.takeoff, self.takeoff_known = now - 3600, False
                else:
                    self.takeoff = now
                self.off_block = self.off_block or now
            self.landed = None                                  # a touch-and-go or go-around: flying again
        self.phase = self._phase(s, dist_arr)
        return self.phase

    def _phase(self, s: dict, dist_arr: float | None) -> str:
        if s["ground"]:
            if self.landed is not None:
                return "Landed"
            if s["gs"] >= 40:
                return "Take-off"
            if s.get("runway") and s["gs"] < 5:              # (1.6.41) stopped on a runway (sim only; crossing one: Taxi)
                return "Lined up"
            return "Taxi" if self.off_block is not None else "At gate"
        height = s["agl"] if s.get("agl") is not None else s["alt"]
        if s["ts"] - self.takeoff < 90 or (s.get("agl") is not None and s["agl"] < 1000 and s["vs"] > 300
                                            and (dist_arr is None or dist_arr > 15)):
            return "Take-off"
        if dist_arr is not None and dist_arr < 40 and height < 10000 and s["vs"] <= 300:
            return "Approach"
        if s["vs"] > 500:
            return "Climb"
        if s["vs"] < -500:
            return "Descent"
        if s["alt"] < 10000 and self.phase in ("Climb", "Descent", "Approach"):
            return self.phase                                   # a level-off on the way up or down
        return "Cruise"


def aircraft_state(s: dict) -> str:
    """(1.6.42) Offline at the gate: Cold & dark (no power on the main bus), Preparing (power, engines off), Engines running."""
    if s.get("engines"):
        return "Engines running"
    return "Preparing" if (s.get("volts") or 0) > 5 else "Cold & dark"


def fmt_alt(ft: float) -> str:
    if ft >= TRANSITION_FT:
        return f"FL{int(round(ft / 100)):03d}"
    return f"{int(round(max(0, ft) / 100) * 100):,} ft"


def utc_hhmm(ts: float) -> str:
    return datetime.fromtimestamp(ts, timezone.utc).strftime("%H:%Mz")


# ------------------------------------------------------------ the card
class Presence:
    def __init__(self, session, coord=None, sim=None, clock=time.time, where=None):
        self.s = session
        self.coord = coord or (lambda icao: None)               # ICAO -> (lat, lon) or None
        # (1.6.4) (lat, lon, radius nm) -> (closest airport's ICAO, nm) or None
        self.where = where or (lambda lat, lon, nm: None)
        self.sim = sim or running_sim
        self.clock = clock
        self.discord: Discord | None = None
        self.sent: dict | None = None
        self.sent_at = 0.0
        self.flight: Flight | None = None
        self._vatsim_ts = 0.0
        self._sb_tried = 0.0
        self.since = 0.0                                        # when this sim was first seen running (the timer)
        self.since_sim: str | None = None
        self.wake = threading.Event()

    # -- what we know about the flight
    def _connected(self) -> bool:
        s = self.s
        return bool(s.vpilot_connected and s.vpilot_active() and not s.vpilot_observer)

    def _feed_mine(self) -> dict | None:
        feed = getattr(self.s, "_feed", None)
        return dict(feed["mine"]) if feed and feed.get("mine") else None

    def flight_plan(self) -> dict:
        """{callsign, dep, arr, simbrief (when the SimBrief plan is this flight's)}: VATSIM first, then SimBrief.
        A SimBrief plan made more than 24 h ago is left out (1.6.4): it's an old flight, not this one."""
        s = self.s
        sb = s.simbrief or None
        if sb and sb.get("generated") and self.clock() - sb["generated"] / 1000 > PLAN_MAX_AGE:
            sb = None
        if self._connected():
            cs = normalize_callsign(s.vpilot_callsign)
            mine = self._feed_mine()
            fp = mine if mine and mine.get("callsign") == cs else None
            same_sb = sb if sb and sb.get("callsign") == cs else None
            dep = (fp or {}).get("departure") or (same_sb or {}).get("departure") or ""
            arr = (fp or {}).get("arrival") or (same_sb or {}).get("arrival") or ""
            return {"callsign": cs, "dep": dep, "arr": arr, "simbrief": same_sb}
        if sb and sb.get("callsign"):
            return {"callsign": sb["callsign"], "dep": sb.get("departure") or "", "arr": sb.get("arrival") or "", "simbrief": sb}
        return {"callsign": "", "dep": "", "arr": "", "simbrief": None}

    def sample(self) -> dict | None:
        """The plane now: from the panel (sim) if it sent in the last 30 s, else your VATSIM position when it's new."""
        m = getattr(self.s, "sim_motion", None)
        if m and self.clock() - m["ts"] < FRESH:
            return dict(m)
        if self._connected():
            feed = getattr(self.s, "_feed", None)
            mine = self._feed_mine()
            if mine and mine.get("lat") is not None and feed["ts"] != self._vatsim_ts:
                self._vatsim_ts = feed["ts"]
                return {"ts": feed["ts"], "lat": mine["lat"], "lon": mine["lon"], "alt": float(mine.get("alt") or 0),
                        "gs": float(mine.get("gs") or 0), "vs": None, "ground": None, "agl": None, "source": "vatsim"}
        return None

    def _refresh_inputs(self, fp_wanted: bool) -> None:
        s = self.s
        if self._connected():
            try:
                s._vatsim_feed(max_age=30)                      # your flight plan and position (shared, cached)
            except Exception as exc:
                log.debug("VATSIM data: %s", exc)
        sb = s.simbrief
        now = self.clock()
        if (fp_wanted and str(s.cfg.get("simbrief_user") or "").strip() and now - self._sb_tried > SIMBRIEF_EVERY
                and (not sb or now - sb.get("fetched", 0) / 1000 > SIMBRIEF_EVERY)):
            self._sb_tried = now
            try:
                s.simbrief_fetch()
            except Exception as exc:
                log.debug("SimBrief: %s", exc)

    # -- the card's three lines and picture
    def item(self, phase: str, s: dict | None, fp: dict, dist_arr: float | None) -> str:
        sb = fp.get("simbrief")
        f = self.flight
        if phase == "At gate":
            t = self.s.tsat
            if t and t.get("tsat") and not t.get("suggested"):
                return f"TSAT {t['tsat'][:2]}:{t['tsat'][2:]}z"
            if sb and sb.get("pax"):
                return f"{sb['pax']} PAX"
            if not self._connected() and s and s.get("engines") is not None:
                return aircraft_state(s)                        # (1.6.42, user) offline: instead of "2 POB"
            return "2 POB"
        if phase in ("Taxi", "Lined up"):
            sched = (sb or {}).get("sched_out") or 0
            if sched and f.off_block:
                late = round((f.off_block - sched / 1000) / 60)
                if late > ON_TIME_MIN:
                    return f"Delayed +{late} min"
            return "On time"
        if phase == "Take-off":
            return f"GS {round(s['gs'])} kt"
        if phase in ("Climb", "Approach"):
            return fmt_alt(s["alt"])
        if phase == "Cruise":
            if dist_arr is not None and s["gs"] > 60:
                return "ETA " + utc_hhmm(self.clock() + dist_arr / s["gs"] * 3600)
            return fmt_alt(s["alt"])
        if phase == "Descent":
            return f"{round(dist_arr)} nm to go" if dist_arr is not None else fmt_alt(s["alt"])
        if phase == "Landed" and f.takeoff and f.landed and f.takeoff_known:
            mins = round((f.landed - f.takeoff) / 60)
            return f"Flight time {mins // 60} h {mins % 60:02d}"
        return ""

    def activity(self) -> dict:
        fp = self.flight_plan()
        key = (fp["callsign"], fp["dep"], fp["arr"])
        s = self.sample()
        f = self.flight
        if f is None or (s and self._jumped(s)):
            self.flight = Flight(key)
        elif f.key != key:
            # the plan changed (VATSIM plan found after SimBrief's, a new plan after landing...): a new flight,
            # unless you're on your way (off-block, not landed yet), where it's the same flight with a better plan
            if f.off_block is not None and f.landed is None:
                f.key = key
            else:
                self.flight = Flight(key)
        dist_arr = None
        if s and fp["arr"]:
            c = self.coord(fp["arr"])
            if c:
                dist_arr = distance_nm((s["lat"], s["lon"]), c)
        if s:
            self.flight.update(s, dist_arr)
            s = self.flight.last
        else:
            s = self.flight.last if self.flight.last and self.clock() - self.flight.last["ts"] < 60 else None
        phase = self.flight.phase if s else None
        net = "VATSIM" if self._connected() else "Offline"
        has_plan = bool(fp["dep"] or fp["arr"])
        # (1.6.4, user) without a flight plan of today (none, or SimBrief's is older than 24 h), VATSIM/Offline moves
        # up to line 1 and line 2 starts with the airport you're at:
        #   No flight plan | Offline          AFR123 | LFPG - KJFK        (with a plan: as in 1.6.3)
        #   At LFPG | At gate | 2 POB         Offline | At gate | 180 PAX
        state = [net] if has_plan else ([f"At {self.airport_here(s)}"] if self.airport_here(s) else [])
        if phase:
            state.append(phase)
            it = self.item(phase, s, fp, dist_arr)
            if it:
                state.append(it)
        act: dict = {}
        if has_plan:
            route = f"{fp['dep']} - {fp['arr']}" if fp["dep"] and fp["arr"] else (fp["dep"] or fp["arr"])
            act["details"] = (fp["callsign"] + " | " + route) if fp["callsign"] else route
        else:
            act["details"] = "No flight plan | " + net
        if state:
            act["state"] = " | ".join(state)
        air = airline_for(fp["callsign"])
        if air and air["iata"]:
            code = air["iata"].lower()
            image = code if code in UPLOADED else (None if own_drawing(air["iata"]) else LOGO_URL.format(air["iata"]))
        else:
            image = None
        # no small Clearway picture in the corner (user, 2026-12-22: Discord draws it big, over the airline's logo)
        act["assets"] = {"large_image": image, "large_text": air["name"]} if image else {"large_image": "clearway", "large_text": "Clearway"}
        # Discord's timer: from take-off; before it (or take-off not seen), from when the sim started
        f = self.flight
        start = f.takeoff if f and f.takeoff and f.takeoff_known else self.since
        if start:
            act["timestamps"] = {"start": int(start)}
        return act

    def airport_here(self, s: dict | None) -> str:
        """(1.6.4) On the ground within 5 nm of an airport: its ICAO code; else ""."""
        if not s or not s.get("ground"):
            return ""
        near = self.where(s["lat"], s["lon"], AT_AIRPORT_NM)
        return near[0] if near else ""

    def _jumped(self, s: dict) -> bool:
        """A new flight loaded in the sim: the plane moved much further than it can fly between two samples."""
        last = self.flight.last if self.flight else None
        if not last:
            return False
        dt = max(1.0, s["ts"] - last["ts"])
        return distance_nm((s["lat"], s["lon"]), (last["lat"], last["lon"])) > max(5.0, 0.3 * dt)   # 0.3 nm/s = 1080 kt

    # -- the loop
    def step(self) -> None:
        on = bool(self.s.cfg.get("discord_presence"))
        sim = self.sim() if on else None
        if not sim:
            self.stop()
            self.since_sim = None                               # the sim closed: its timer starts again next time
            return
        app = APPS[sim]
        if self.discord and self.discord.app_id != app:
            self.stop()                                         # the other sim: its own "Playing ..." name
        if self.since_sim != sim:
            self.since, self.since_sim = self.clock(), sim
        if not self.discord:
            d = Discord(app)
            if not d.connect():
                return                                          # Discord not running: try again on the next step
            log.info("Discord: showing your flight (MSFS %s)", sim)
            self.discord, self.sent, self.sent_at = d, None, 0.0
        self._refresh_inputs(True)
        act = self.activity()
        if act != self.sent and self.clock() - self.sent_at >= MIN_GAP:
            try:
                self.discord.set_activity(act)
                self.sent, self.sent_at = act, self.clock()
            except (OSError, ValueError, struct.error) as exc:
                log.info("Discord: %s", exc)
                self.discord.close()
                self.discord = None

    def stop(self) -> None:
        if self.discord:
            try:
                self.discord.set_activity(None)
            except (OSError, ValueError, struct.error):
                pass
            self.discord.close()
            self.discord = None
            log.info("Discord: card cleared")
        self.sent = None
        self.flight = None

    def run(self) -> None:
        while True:
            try:
                self.step()
            except Exception:
                log.exception("Discord presence failed")
                self.stop()
            self.wake.wait(5)
            self.wake.clear()


def running_sim() -> str | None:
    for sim, exe in zip(("2020", "2024"), SIM_EXES):
        if exe and process_running(exe):
            return sim
    return None


def own_drawing(iata: str) -> bool:
    """Clearway draws its own logo for this airline (nothing usable on the logo site)."""
    from .server import web_root
    return (web_root() / "logos" / f"{iata}.png").exists()


def start(session) -> Presence:
    def coord(icao: str):
        from .server import Handler
        radar = getattr(Handler, "radar", None)
        if radar is None:
            return None
        radar._ensure_started()                                 # airport positions (loaded once, in the background)
        st = radar.state
        return st.st.airport_coord(icao) if st else None

    def where(lat: float, lon: float, nm: float):
        from .server import Handler
        radar = getattr(Handler, "radar", None)
        if radar is None:
            return None
        radar._ensure_started()
        st = radar.state
        return st.st.nearest_airport(lat, lon, nm) if st else None

    p = Presence(session, coord, where=where)
    session.discord = p
    threading.Thread(target=p.run, daemon=True, name="discord").start()
    return p
