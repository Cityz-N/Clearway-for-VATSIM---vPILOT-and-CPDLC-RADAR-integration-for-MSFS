"""Draw Clearway's own airline symbols (companion/web/logos), for airlines whose logo isn't on the logo site or is only a
line of text. Simple drawings related to the brand (Kalitta: a winged K, Compass: a compass...), not the airlines' logos.

    python tools/make_logos.py            needs Pillow and Microsoft Edge

XX.png         the logo next to the callsign AND the icon's symbol (nothing on the logo site)
XX-symbol.png  only the icon's symbol (the real logo is downloaded for next to the callsign)
5X.png (UPS) was drawn separately.
"""
import math
import subprocess
import sys
import tempfile
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "companion" / "web" / "logos"
EDGE = next(p for p in (Path(r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"),
                        Path(r"C:\Program Files\Microsoft\Edge\Application\msedge.exe")) if p.exists())


def poly(*p):
    return '<polygon points="%s"/>' % " ".join(f"{x:.2f},{y:.2f}" for x, y in p)


def star(cx, cy, r, n=5, inner=0.4, rot=-90):
    return poly(*[(cx + (r if k % 2 == 0 else r * inner) * math.cos(math.radians(rot + k * 180 / n)),
                   cy + (r if k % 2 == 0 else r * inner) * math.sin(math.radians(rot + k * 180 / n))) for k in range(2 * n)])


def line(d, w=8, cap="butt"):
    return f'<path d="{d}" fill="none" stroke="currentColor" stroke-width="{w}" stroke-linecap="{cap}" stroke-linejoin="round"/>'


def text(t, size, y, x=50, extra=""):
    return f'<text x="{x}" y="{y}" font-size="{size}" text-anchor="middle" font-family="Segoe UI Black, Arial Black" font-weight="900" {extra}>{t}</text>'


def path(d):
    return f'<path fill-rule="evenodd" d="{d}"/>'


def cut(s):                                   # drawn in the background colour: a gap
    return f'<g class="cut">{s}</g>'


def plane(x, y, s, rot=0):                    # seen from above, nose up, about 2 x 2 at s = 1
    return (f'<g transform="translate({x} {y}) rotate({rot}) scale({s})"><path d="M0-1C.13-1 .16-.8 .16-.62V-.3L1 .25V.45L.16 .2V.62L.42 .84V1'
            'L0 .88-.42 1V.84L-.16 .62V.2L-1 .45V.25L-.16-.3V-.62C-.16-.8-.13-1 0-1z"/></g>')


WING = "".join(path(f"M{12 + k * 9} {30 + k * 16}C{40 + k * 5} {34 + k * 15} {68} {26 + k * 15} {90 - k * 3} {16 + k * 17}C{82 - k * 2} {36 + k * 15} {52} {50 + k * 13} {12 + k * 9} {30 + k * 16}z") for k in range(3))
FULL = {
    "GB": ("#c8202f", poly((14, 82), (34, 82), (88, 18), (66, 18)) + poly((22, 22), (43, 22), (52, 36), (41, 49)) + poly((59, 51), (78, 82), (56, 82), (48, 64))),     # ABX: an X with a swept wing
    "KJ": ("#3d4fb5", poly((18, 20), (84, 20), (70, 40), (18, 40)) + poly((72, 43), (84, 26), (84, 42), (30, 58), (16, 76), (16, 62)) + poly((30, 60), (82, 60), (82, 80), (16, 80))),   # AirZeta (Air Incheon): a folded Z
    "M6": ("#0b4f7d", star(62, 44, 32) + line("M8 64H40M14 76H34M8 52H30", 6)),                                                                                # Amerijet: a star at speed
    "8C": ("#c8202f", f'<circle cx="56" cy="50" r="33"/>' + cut(line("M56 17V83M23 50H89M30 33H82M30 67H82", 4) + '<ellipse cx="56" cy="50" rx="16" ry="33" fill="none" stroke="currentColor" stroke-width="4"/>') + poly((4, 86), (20, 60), (30, 78), (40, 86))),   # ATI: a globe
    "CH": ("#14285a", plane(64, 34, 25, 45) + line("M14 86C26 84 38 70 48 52", 8, "round")),                                                                   # Bemidji: a climbing aircraft
    "UZ": ("#0f7a6c", WING),                                                                                                                                  # Buraq: the wing
    "CP": ("#b5202c", line("M72 22A36 36 0 1 0 84 62", 8) + poly((78, 14), (59, 59), (41, 41)) + poly((22, 78), (41, 41), (59, 59))),                           # Compass
    "O3": ("#1c1c1c", line("M36 16A37 37 0 0 0 36 84M64 16A37 37 0 0 1 64 84", 8) + text("SF", 42, 65, extra='font-style="italic"')),                         # SF Airlines
    "4D": ("#1f6fd0", path("M50 92C44 72 42 62 10 20C34 30 46 42 50 56C54 42 66 30 90 20C58 62 56 72 50 92z") + '<circle cx="50" cy="22" r="10"/>'),           # FLYYO: a Y with wings
    "EA": ("#0a3d7c", path("M8 70C34 70 46 34 92 16C80 44 60 78 26 84C40 76 50 66 56 56C44 68 28 74 8 70z")),                                                 # Eastern: a swoop
    "E3": ("#1672b8", path("M30 46C30 34 42 30 54 32C68 34 76 42 92 44V50L70 54C66 66 40 68 32 60C28 56 28 50 30 46z") + line("M14 22H88M52 22V34", 6) + line("M26 78H72M40 64V78M60 64V78", 5) + line("M90 32V58", 6)),   # East Asia Airlines / Sky Shuttle: a helicopter
    "EJ": ("#0b7a3b", line("M50 52C56 44 66 52 60 62C50 76 30 64 34 46C40 24 72 22 82 46C88 66 74 86 52 88", 10, "round")),                                  # ECAir: the tail's swirl
    "FE": ("#c8202f", path("M46 12V70H16C32 56 42 36 46 12z") + path("M54 22C72 36 80 54 82 70H54z") + path("M10 76H90C84 86 76 90 64 90H34C24 90 16 86 10 76z")),   # FAT: a junk
    "TE": ("#14181f", path("M18 84L52 16H84L78 84z") + cut("".join(f'<rect x="{46 + (c * 11)}" y="{34 + r * 11}" width="11" height="11"/>' for r in range(3) for c in range(3) if (r + c) % 2 == 0))),   # SkyTaxi: a checkered tail
    "I7": ("#e8641b", path("M66 10C42 20 20 34 8 50C20 66 42 80 66 90C50 76 42 62 42 50C42 38 50 24 66 10z") + path("M92 22C76 28 60 38 52 50C60 62 76 72 92 78C82 68 77 60 77 50C77 40 82 32 92 22z")),   # IndiaOne: two crescents
    "3Q": ("#17468f", text("KC", 58, 70)),
    "GG": ("#17468f", poly((50, 10), (84, 28), (50, 46), (16, 28)) + poly((12, 35), (46, 53), (46, 90), (12, 72)) + poly((88, 35), (54, 53), (54, 90), (88, 72))),   # Sky Lease Cargo: a box
    "GO": ("#c8202f", text("ULS", 40, 62, extra='font-style="italic"') + line("M14 76H86", 7)),
    "BN": ("#1b2c50", path("M8 34C40 40 68 32 94 12C90 34 72 48 46 50C66 52 78 48 86 42C80 60 62 68 42 66C56 70 66 68 74 64C62 88 24 78 8 34z")),              # Luxwing: a wing
    "M7": ("#0e6b55", "".join(f'<g transform="rotate({a} 50 50)"><path d="M50 46C32 34 36 14 50 6C64 14 68 34 50 46z"/></g>' for a in (0, 90, 180, 270))),    # MasAir: "mas" is plus
    "M4": ("#0a6cb5", line("M10 78C12 44 34 20 70 18M28 80C30 54 48 34 80 32M48 80C50 64 62 50 88 46", 10)),                                                  # Mistral: the wind
    "O9": ("#123f7a", star(50, 50, 42, 8, 0.42)),                                                                                                             # Nova: a nova
    "N5": ("#1f3f77", star(50, 50, 44, 4, 0.2) + line("M62 20A32 32 0 0 1 80 38M80 62A32 32 0 0 1 62 80M38 80A32 32 0 0 1 20 62M20 38A32 32 0 0 1 38 20", 5)),   # Nolinor: the north star
    "R7": ("#b3202a", path("M6 40C28 22 44 34 50 52C56 34 72 22 94 40C76 38 62 50 52 78H48C38 50 24 38 6 40z")),                                              # Aserca: a bird
    "PP": ("#0d2238", path("M12 84L38 16H50L26 84z") + path("M50 16H62C66 50 76 70 92 84H76C60 70 52 48 50 16z")),                                            # Jet Aviation: a peak
    "7N": ("#1c1c1c", line("M80 28A38 38 0 1 0 86 62", 7) + text("P", 52, 69, 46) + line("M66 46H92", 6)),
    "6G": ("#d6166f", text("2", 78, 70) + path("M16 90C40 88 70 82 92 68C76 88 44 98 16 90z")),                                                              # Go2Sky: the 2
    "TH": ("#12294a", poly((50, 8), (86, 29), (86, 46), (50, 28), (14, 46), (14, 29)) + poly((14, 56), (50, 74), (86, 56), (86, 71), (50, 92), (14, 71))),     # Raya: a hexagon
    "YX": ("#1c3a5c", "".join(star(50 + 36 * math.cos(math.radians(a)), 52 + 36 * math.sin(math.radians(a)), 9) for a in range(150, 391, 40)) + text("R", 46, 70)),   # Republic: stars
    "9T": ("#c8202f", text("ACT", 40, 64)),
    "7S": ("#17468f", path("M4 82L36 34L50 54L62 40L96 82z") + '<circle cx="70" cy="24" r="11"/>'),                                                          # Ryan Air (Alaska): mountains
    "YR": ("#b5501c", '<circle cx="50" cy="24" r="13"/>' + path("M6 44H34V54H40V64H46V74H54V64H60V54H66V44H94V88H6z")),                                        # Grand Canyon
    "S5": ("#d22027", star(50, 52, 44) + cut(line("M50 52L50 4M50 52L96 38M50 52L78 92M50 52L22 92M50 52L4 38", 3))),                                        # Star Air
    "ZY": ("#111111", text("Sky", 50, 64)),
    "P8": ("#d22027", "".join(path(f"M{8 + k * 27} 22H{24 + k * 27}L{42 + k * 27} 50L{24 + k * 27} 78H{8 + k * 27}L{26 + k * 27} 50z") for k in range(2)) + path("M62 22H70L92 50L70 78H62L80 50z")),   # SprintAir: forward
    "VI": ("#0b4a94", path("M50 8L62 46H38z") + line("M8 60C22 48 36 48 50 60S78 72 92 60M8 80C22 68 36 68 50 80S78 92 92 80", 9)),                            # Volga-Dnepr: two rivers
    # (1.6.3) the logo site still has their old logos
    "4Z": ("#d9472b", '<circle cx="24" cy="22" r="15"/>'
           + path("M30 72C38 60 52 54 64 56C69 57 72 59 74 62C68 67 58 71 47 73C39 74 34 74 30 72z") + '<circle cx="73" cy="57" r="7.5"/>'
           + path("M79 55C87 55 93 60 97 68C91 63 86 61 80 61z") + path("M44 62C40 44 48 28 66 14C66 32 62 48 58 60z")
           + path("M33 71C24 77 15 85 6 96C15 90 24 84 36 76z") + path("M38 73C33 81 29 88 26 97C32 90 37 84 43 76z")),   # Airlink: the sunbird and the sun
    "RX": ("#8a5cc0", path("M50 6C70 6 80 12 81 26L77 78C76 88 64 94 50 94C36 94 24 88 23 78L19 26C20 12 30 6 50 6z")
           + cut(line("M40 76V30C40 24 46 21 53 21C66 21 70 35 60 43C56 46 48 47 42 47M51 47C57 56 63 66 67 76", 7, "round"))),   # Riyadh Air: an R in a tapered window
}
SYMBOL = {
    "WX": "".join(f'<rect x="{x}" y="{y}" width="13" height="{86 - y}"/>' for x, y in ((8, 62), (25, 46), (42, 56), (59, 70), (76, 60))) + plane(68, 28, 20, 60),    # CityJet: a city and a jet
    "K4": text("K", 56, 70) + "".join(poly((32 - k * 3, 34 + k * 12), (32 - k * 3, 42 + k * 12), (12 + k * 4, 42 + k * 12), (4 + k * 4, 34 + k * 12)) + poly((68 + k * 3, 34 + k * 12), (68 + k * 3, 42 + k * 12), (88 - k * 4, 42 + k * 12), (96 - k * 4, 34 + k * 12)) for k in range(3)),   # Kalitta: a winged K
    "F9": path("M34 14H92L86 32H52L48 44H78L72 61H42L33 88H10z") + cut(line("M0 34H44M0 47H38M0 60H34", 4)),                                                 # Frontier: the striped F
    "LL": '<rect x="12" y="14" width="76" height="30" rx="8"/><rect x="12" y="56" width="76" height="30" rx="8"/>',                                           # Level: two levels
    "N8": poly((6, 84), (28, 16), (48, 16), (60, 54), (72, 16), (94, 16), (72, 84), (52, 84), (40, 46), (28, 84)),                                            # National: the slanted N
    "F2": path("M6 40C10 24 30 14 50 14S90 24 94 40C80 34 70 40 60 36C52 42 44 36 38 38C28 40 18 34 6 40z") + path("M46 38L52 60L48 90H60L57 60L70 38L62 40L55 52L52 38z"),   # Safarilink: an acacia
    "ZW": "".join(poly((8 + k * 21, 80), (24 + k * 21 - 8, 80), (40 + k * 18, 22), (24 + k * 18, 22)) for k in range(4)),                                     # Air Wisconsin: four bars
    "II": text("IBC", 42, 58) + "".join(f'<rect x="{10 + k * 28}" y="68" width="24" height="12"/>' for k in range(3)),
    "7C": '<circle cx="50" cy="60" r="32"/>' + path("M50 26C52 10 68 4 86 8C82 24 68 30 50 26z") + cut(line("M30 60A20 20 0 0 1 42 42", 5, "round")),           # Jeju: a tangerine
    "J9": text("J", 74, 68, 44) + poly((76, 60), (90, 74), (76, 88), (62, 74)),                                                                             # Jazeera: J and its diamond
    "QG": path("M20 88C16 60 20 34 34 10C40 38 36 64 20 88z") + path("M34 88C38 60 54 34 80 20C74 50 58 74 34 88z") + path("M50 90C60 72 74 62 94 58C84 76 70 86 50 90z"),   # Citilink: green blades
    "BT": plane(50, 30, 24, 60) + line("M8 66C22 54 36 54 50 66S78 78 92 66M8 84C22 72 36 72 50 84S78 96 92 84", 8),                                           # airBaltic: over the Baltic
    "NQ": path("M18 54A32 32 0 0 1 82 54z") + line("M6 64H94M18 76H82M32 88H68", 7),                                                                         # Air Japan: sunrise
    "OO": path("M16 60A34 34 0 0 1 84 60z") + path("M4 70C34 78 66 74 96 56C82 84 40 98 4 70z"),                                                             # SkyWest: a sunset and a wing
    "JA": path("M54 10H76L64 62C58 88 22 92 14 70L32 64C36 74 44 70 46 60z") + path("M60 34C72 34 84 28 94 18C92 38 78 48 57 46z"),                           # JetSmart: a J with a wing
    "VJ": path("M8 24H28L50 68L72 24H92L58 88H42z") + star(50, 26, 17),                                                                                      # Vietjet: V and Vietnam's star
    "AU": star(50, 16, 12) + star(50, 84, 14) + star(20, 46, 12) + star(80, 38, 12) + star(64, 60, 7),                                                       # Austral: the Southern Cross
}
SYMBOL["VZ"] = SYMBOL["VJ"]
# their wide logo is too thin to read next to the callsign: the drawn symbol there too
for _c, _bg in (("K4", "#1c1c1c"), ("ZW", "#c8661e"), ("II", "#17468f"), ("N8", "#0a5ca8")):
    FULL[_c] = (_bg, SYMBOL.pop(_c))


def main():
    from PIL import Image
    tiles = [(c, bg, s) for c, (bg, s) in FULL.items()] + [(c + "-symbol", "#17324f", s) for c, s in SYMBOL.items()]
    cols = 10
    html = "".join(f'<svg viewBox="0 0 100 100" style="left:{i % cols * 200}px;top:{i // cols * 200}px;background:{bg};--bg:{bg}"><g transform="translate(13 13) scale(.74)">{s}</g></svg>'
                   for i, (_, bg, s) in enumerate(tiles))
    rows = (len(tiles) + cols - 1) // cols
    with tempfile.TemporaryDirectory() as tmp:
        page, shot = Path(tmp) / "logos.html", Path(tmp) / "logos.png"
        page.write_text(f"<meta charset=utf-8><style>body{{margin:0}}svg{{position:absolute;width:200px;height:200px;color:#fff;fill:#fff}}.cut{{color:var(--bg);fill:var(--bg)}}</style>{html}", encoding="utf-8")
        subprocess.run([str(EDGE), "--headless=new", "--disable-gpu", "--hide-scrollbars", "--force-device-scale-factor=1",
                        f"--window-size={cols * 200},{rows * 200 + 100}", f"--screenshot={shot}", page.as_uri()], check=True, capture_output=True)
        im = Image.open(shot).convert("RGB")
    OUT.mkdir(exist_ok=True)
    only = {a.upper() for a in sys.argv[1:]}              # python tools/make_logos.py 4Z RX: save only these
    for i, (name, _, _) in enumerate(tiles):
        if only and name.split("-")[0].upper() not in only:
            continue
        x, y = i % cols * 200, i // cols * 200
        im.crop((x, y, x + 200, y + 200)).quantize(64).save(OUT / f"{name}.png", optimize=True)
    print(len(tiles), "symbols,", sum(f.stat().st_size for f in OUT.glob("*.png")) // 1024, "KB")


if __name__ == "__main__":
    main()
