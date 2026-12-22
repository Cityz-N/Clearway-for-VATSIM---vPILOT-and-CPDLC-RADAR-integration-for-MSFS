"""A tiny fake Hoppie server for testing Clearway without the real network.

Usage:
    python tools/mock_hoppie.py            (listens on http://127.0.0.1:8790/connect.html)
Then set "hoppie_url": "http://127.0.0.1:8790/connect.html" in a test config
(use the CLEARWAY_DATA_DIR environment variable to point Clearway at a test folder).

Behaviour: answers REQUEST LOGON with LOGON ACCEPTED followed by a CLIMB clearance,
answers REQUEST FL... with UNABLE, ADS-C periodic request after logon, METAR on inforeq.
Queued messages are delivered on the next request of any kind.
"""
import re
import urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

queue: list[str] = []
counter = [100]
fp_status = ["none"]          # see GET /fp
CURRENT_UNIT_ONLY = {"BIRD"}  # stations that confirm a logon with CURRENT ATC UNIT only (like BIRD did live)
simbrief = {"callsign": "BAW117", "dep": "EGLL", "arr": "KJFK", "type": "B77W", "reg": "G-STBA", "selcal": ""}   # GET /simbrief


def nxt():
    counter[0] += 1
    return counter[0]


class H(BaseHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("Content-Length") or 0)).decode()
        q = {k: v[0] for k, v in urllib.parse.parse_qs(body, keep_blank_values=True).items()}
        kind, to, packet = q.get("type", ""), q.get("to", ""), q.get("packet", "")
        print(f"<- {q.get('from')} -> {to} [{kind}] {packet}")
        reply = "ok"
        if not q.get("logon"):
            reply = "error {illegal logon code}"
        elif kind == "inforeq":
            reply = "ok {server info {METAR " + packet.split()[-1] + " 121250Z 24012KT 9999 FEW030 12/06 Q1018}}"
        elif kind == "cpdlc":
            m = re.match(r"/data2/(\d+)/(\d*)/(\w+)/(.*)", packet)
            if m:
                mn, _, _, text = m.groups()
                if text == "REQUEST LOGON" and to in CURRENT_UNIT_ONLY:
                    # some controller clients answer a logon only with CURRENT ATC UNIT (no LOGON ACCEPTED, no MRN)
                    queue.append(f"{{{to} cpdlc {{/data2/{nxt()}//NE/CURRENT ATC UNIT@_@{to}@_@REYKJAVIK CONTROL}}}}")
                elif text == "REQUEST LOGON":
                    queue.append(f"{{{to} cpdlc {{/data2/{nxt()}/{mn}/NE/LOGON ACCEPTED}}}}")
                    queue.append(f"{{{to} cpdlc {{/data2/{nxt()}//WU/{q['from']} CLIMB TO AND MAINTAIN @FL370@ REPORT LEVEL @FL370@}}}}")
                    queue.append(f"{{{to} ads-c {{REQUEST PERIODIC 300}}}}")
                elif text.startswith("REQUEST FL"):
                    queue.append(f"{{{to} cpdlc {{/data2/{nxt()}/{mn}/NE/UNABLE DUE TO TRAFFIC}}}}")
                elif text.startswith("WHEN CAN WE"):
                    queue.append(f"{{{to} cpdlc {{/data2/{nxt()}/{mn}/AN/EXPECT HIGHER AT @1430@ CAN YOU ACCEPT @FL390@}}}}")
        elif kind == "telex":
            if "OCEANIC" in packet.upper():
                queue.append(f"{{{to} telex {{OCEANIC CLEARANCE {q['from']} CLEARED TO KJFK VIA DINIM 51N020W 52N030W 52N040W "
                             f"51N050W LOMSI FROM DINIM MAINTAIN FL370 M084 SQUAWK 2000}}}}")
            else:
                queue.append(f"{{{to} telex {{CLEARED {q['from']} AS FILED. SQUAWK 4621. NEXT FREQ 121.975}}}}")
        if reply == "ok" and queue:
            reply = "ok " + " ".join(queue)
            queue.clear()
        print(f"-> {reply}")
        data = reply.encode()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    # Test helpers (used by tools/dev_run.py and the demo recording):
    #   GET /simbrief?...           a fixed SimBrief flight plan (json=v2 shape), so no real account is needed
    #   GET /fp, /fp?set=filed|none the VATSIM flight plan status dev_run reports for your callsign
    #   GET /push?from=EGGX&text=…  a CPDLC message from ATC (WILCO / UNABLE answer) on the next poll
    def do_GET(self):
        url = urllib.parse.urlsplit(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(url.query).items()}
        if url.path == "/simbrief/set":     # change the fixed flight plan (how-to images): ?callsign=&dep=&arr=&type=&reg=&selcal=
            for k in ("callsign", "dep", "arr", "type", "reg", "selcal"):
                if k in q:
                    simbrief[k] = q[k]
            return self._json({"ok": True, **simbrief})
        if url.path == "/simbrief":
            s = simbrief
            # (1.5.0: alternates with distances, cruise, route and a navlog with SID/STAR fixes, like a real OFP)
            fix = lambda ident, typ="wpt", via="", stage="CRZ", sidstar="0": {"ident": ident, "type": typ, "via_airway": via,
                                                                             "stage": stage, "is_sid_star": sidstar}
            navlog = [fix("MAXIT", via="MAXIT1F", stage="CLB", sidstar="1"), fix("TOC", "ltlg", stage="CLB"),
                      fix("BUCFA", via="UN546"), fix("EVRIN", via="UN546"), fix("MALOT", via="DCT"), fix("54N020W", "ltlg", "NATB"),
                      fix("55N030W", "ltlg", "NATB"), fix("54N040W", "ltlg", "NATB"), fix("52N050W", "ltlg", "NATB"),
                      fix("LOMSI", via="NATB"), fix("TOD", "ltlg", stage="DSC"), fix("ROBUC", via="ROBUC3", stage="DSC", sidstar="1"),
                      fix(s["arr"], "apt", stage="DSC")]
            body = {"atc": {"callsign": s["callsign"]}, "general": {"icao_airline": s["callsign"][:3], "flight_number": s["callsign"][3:],
                                                                    "initial_altitude": "36000",
                                                                    "route": "MAXIT1F MAXIT DCT BUCFA UN546 EVRIN DCT MALOT NATB LOMSI DCT ROBUC"},
                    "origin": {"icao_code": s["dep"]}, "destination": {"icao_code": s["arr"]},
                    "alternate": [{"icao_code": "KBOS", "distance": "161"}, {"icao_code": "KEWR", "distance": "18"}],
                    "navlog": {"fix": navlog},
                    "aircraft": {"icaocode": s["type"], "reg": s["reg"], "selcal": s["selcal"]},
                    "params": {"time_generated": "2026-11-18T08:00:00Z"},
                    "weights": {"pax_count": "186"},                       # (1.6.3) Discord card
                    "times": {"sched_out": str(int(__import__("time").time()) + int(q.get("late", "-600")))}}
            return self._json(body)
        if url.path == "/fp":
            if q.get("set") in ("filed", "none", "prefiled"):
                fp_status[0] = q["set"]
            return self._json({"status": fp_status[0]})
        if url.path == "/push":
            # &ra=NE for text that needs no answer, &ra=Y for free text that needs one (default WU: WILCO / UNABLE)
            queue.append(f"{{{q.get('from', 'EGGX')} cpdlc {{/data2/{nxt()}//{q.get('ra', 'WU')}/{q.get('text', 'CLIMB TO AND MAINTAIN @FL390@')}}}}}")
            return self._json({"ok": True})
        self.send_response(404)
        self.end_headers()

    def _json(self, obj):
        import json
        data = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


if __name__ == "__main__":
    print("Mock Hoppie on http://127.0.0.1:8790/connect.html")
    ThreadingHTTPServer(("127.0.0.1", 8790), H).serve_forever()
