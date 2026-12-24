/* Clearway Radar: a minimal online-traffic radar, hosted by the Clearway MSFS panel (Radar tab, or its own
   detached window). Plain ES5 + canvas 2D (no map library) so it runs in the sim's Coherent GT browser and in a
   normal browser. Data comes from the Clearway companion (/api/radar/...). The map only redraws when something
   changes, and nothing is polled or drawn while the radar is hidden.

   ClearwayRadar.mount({ api: "http://localhost:8787", capture: <element shown during drags>, onDetach: fn }) */
(function () {
  "use strict";

  function start(o) {
  var IN_SIM = window.location.protocol.indexOf("http") !== 0;
  var UI = 1;                  // UI scale (see resize)
  var qs = window.location.search || "";
  var API = (o.api || "") + "/api/radar";
  var POLL_MS = 15000;
  var MIN_Z = 2, MAX_Z = 15, TILE_MAX_Z = 16;
  var GROUND_MIN_Z = 10;       // planes on the ground only show at this zoom and closer

  var el = function (id) { return document.getElementById("rd-" + id); };   // all radar elements are rd-*
  // Two stacked canvases (double buffering, see moveFrame): `front` is the one on screen, `canvas`/`ctx` the one
  // being drawn. In MSFS 2024 a repainted canvas reaches the screen a few frames late, so a new frame is drawn on
  // the hidden one underneath and only brought to the front once the sim has had time to show it.
  var canvasA = el("map"), canvasB = el("map2");
  var box = canvasA.parentNode;
  var front = canvasA;
  var canvas = canvasA;
  var ctx = canvas.getContext("2d");
  function ctxOf(cv) { return cv.getContext("2d"); }

  // ------------------------------------------------------------ state
  var W = 0, H = 0, DPR = 1;
  var view = load("radar.view", { x: 0.5, y: 0.33, z: 4 });      // centre in normalised Web Mercator
  var opts = load("radar.opts", { labels: true, atc: true, ground: true, depLines: true, arrLines: true, track: false, size: "auto" });
  // display size: "auto" follows the screen height (1080p = 1x, 1440p = 1.33x, 4K = 2x); the others force a size
  var SIZES = { "1080p": 1, "1440p": 1.333, "4K": 2 }, SIZE_ORDER = ["auto", "1080p", "1440p", "4K"];
  var SIZE_LABEL = { "auto": "AUTO", "1080p": "1080p", "1440p": "1440p", "4K": "4K" };
  var pilots = [];        // {cs, mx, my, alt, gs, hdg, type, freq, dep, arr, sq, kind, vs}
  var altHist = {};       // callsign -> {alt, t, vs}: last altitude seen, for the vertical speed
  var atc = null;         // processed controller data
  var atcVer = "";
  var trafficAps = {};    // ICAO -> airport used by traffic {mx, my, name, nArr, nDep}
  var apHits = [];        // faint airport dots from the last draw
  var mineCs = null;      // your callsign on the network, when found
  var manualCs = ((/[?&]me=([^&]+)/.exec(qs) || [])[1] || "").toUpperCase() || null;   // browser testing
  var lastFeed = 0, feedOk = false, loadingMsg = "";
  var serverMe = null;    // { cs: your callsign, obs: observer } when the vPilot plugin is connected
  var selected = null;    // {kind: "pilot"|"sector"|"airport", key}
  var me = null;          // own aircraft from SimVars {mx, my, hdg}
  var follow = false;
  var dirty = true;
  var hits = [];          // aircraft screen positions from the last draw
  var badgeHits = [];     // airport badge rects from the last draw
  var perf = { on: /[?&]perf=1/.test(qs), last: 0, total: 0, n: 0, draws: [], planes: 0,
    rafs: [], frames: [], moves: [], fullMs: null, fastMs: null, snapMs: null, snapN: 0 };

  function load(key, fallback) {
    try {
      var v = (typeof GetStoredData === "function") ? GetStoredData(key) : window.localStorage.getItem(key);
      if (!v) return fallback;
      var o = JSON.parse(v), k;
      for (k in fallback) if (!(k in o)) o[k] = fallback[k];
      return o;
    } catch (e) { return fallback; }
  }
  function save(key, value) {
    try {
      var s = JSON.stringify(value);
      if (typeof SetStoredData === "function") SetStoredData(key, s); else window.localStorage.setItem(key, s);
    } catch (e) { /* ignore */ }
  }

  // ------------------------------------------------------------ projection
  function mercX(lon) { return (lon + 180) / 360; }
  function mercY(lat) {
    if (lat > 85) lat = 85; else if (lat < -85) lat = -85;
    var s = Math.sin(lat * Math.PI / 180);
    return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI);
  }
  // World size in layout pixels. Divided by the UI scale so a zoom level always shows the same area of map
  // whatever the display size (AUTO / 1080 / 1440 / 4K only make text and icons bigger), and tiles stay
  // at one tile pixel per screen pixel.
  function worldSize() { return 256 * Math.pow(2, view.z) / UI; }
  function wrapDx(dx) { return dx > 0.5 ? dx - 1 : (dx < -0.5 ? dx + 1 : dx); }

  // ------------------------------------------------------------ HTTP
  function getJSON(path, done) {
    var xhr = new XMLHttpRequest();
    xhr.open("GET", API + path, true);
    xhr.timeout = 10000;
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      if (xhr.status === 200) {
        var d = null;
        try { d = JSON.parse(xhr.responseText); } catch (e) { d = null; }
        done(d);
      } else done(null);
    };
    xhr.send();
  }

  // ------------------------------------------------------------ aircraft categories
  var HEAVY = /^(A30|A31|A33|A34|A35|A38|B74|B76|B77|B78|MD11|DC10|IL96|IL76|A124|A225|C5|C17|KC10|B52|L101|A400|BLCF)/;
  var HELI = /^(EC|H1|H2|H5|H6|H7|AS3|AS5|AS6|B06|B05|B407|B412|B429|B47G|S76|S92|R22|R44|R66|A109|A119|A129|A139|A149|A169|A189|AW|BK17|EH10|NH90|UH|CH|AH|MI8|MI24|K32|EXPL|GAZL|LYNX|PUMA|H47|H60|V22)/;
  var PROP = /^(C1|C2|C3|C4|PA|P28|P32|P46|DA2|DA4|DA5|DA6|DV2|SR2|BE|M20|DR4|TB|AT4|AT7|AT9|ATP|DH8|DHC|C208|PC6|PC7|PC9|PC12|PC21|TBM|SF34|J31|J32|J41|D228|D328|F27|F50|L410|AN2|AN24|AN26|SW4|E110|E120|SB20|Q4|GLID|AAT|ULAC|ZZZZ|PTS|P180|PA4|AC|SUBA|RV|DIMO|C17P|BN2|DHC6|DH2|EUPA|AQUI|CUB|J3|PA18|PA22|TOBA|TAMP|DG|ASK|LS)/;

  function kindOf(type) {
    if (!type) return "jet";
    if (HELI.test(type)) return "heli";
    if (HEAVY.test(type)) return "heavy";
    if (PROP.test(type)) return "prop";
    return "jet";
  }

  // shapes: nose points up (negative y); right half, mirrored when drawn
  var SHAPE_JET = [[0, -1], [0.11, -0.8], [0.11, -0.28], [0.95, 0.18], [0.95, 0.32], [0.11, 0.1], [0.09, 0.6], [0.38, 0.8], [0.38, 0.93], [0, 0.84]];
  var SHAPE_PROP = [[0, -1], [0.1, -0.82], [0.1, -0.42], [1, -0.36], [1, -0.16], [0.1, -0.12], [0.07, 0.58], [0.36, 0.66], [0.36, 0.82], [0, 0.8]];

  function addShape(pts) {
    var i;
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    for (i = pts.length - 1; i >= 0; i--) ctx.lineTo(-pts[i][0], pts[i][1]);
    ctx.closePath();
  }
  function addHeli() {
    ctx.moveTo(0.42, 0);
    ctx.arc(0, 0, 0.42, 0, Math.PI * 2);
    ctx.moveTo(0.06, 0.3); ctx.lineTo(0.06, 1); ctx.lineTo(-0.06, 1); ctx.lineTo(-0.06, 0.3); ctx.closePath();
  }

  // ------------------------------------------------------------ data
  function pollTraffic() {
    getJSON("/traffic", function (d) {
      if (d && d.loading) { loadingMsg = d.loading; updateStatus(); return; }    // companion still loading radar data
      loadingMsg = "";
      if (d && d.pilots) {
        serverMe = d.me || null;    // from the vPilot plugin: { cs, obs }
        // (1.5.0) the coloured map's palette ("" = the grey map): a new one reloads the tiles in its colours
        if (typeof d.pal === "string" && d.pal !== tilePal) {
          tilePal = d.pal; tiles = {}; tileOrder = []; queue.length = 0; dirty = true;
        }
        var out = [], i, p, now = Date.now(), hist = {};
        for (i = 0; i < d.pilots.length; i++) {
          p = d.pilots[i];
          // vertical speed from the altitude change between VATSIM updates (the data refreshes every ~15 s, so an
          // unchanged altitude only counts as level after 25 s)
          var h = altHist[p[0]], vs = null;
          if (!h) h = { alt: p[3], t: now, vs: null };
          else if (p[3] !== h.alt) { vs = (p[3] - h.alt) / Math.max(0.1, (now - h.t) / 60000); h = { alt: p[3], t: now, vs: vs }; }
          else vs = now - h.t > 25000 ? 0 : h.vs;
          hist[p[0]] = h;
          out.push({ cs: p[0], mx: mercX(p[2]), my: mercY(p[1]), lat: p[1], lon: p[2], alt: p[3], gs: p[4], hdg: p[5],
                     type: p[6], freq: p[7], dep: p[8], arr: p[9], sq: p[10], kind: kindOf(p[6]), vs: vs });
        }
        altHist = hist;
        pilots = out;
        // airports used as departure or destination, with counts
        var aps = {}, k, a;
        for (k in (d.aps || {})) {
          a = d.aps[k];
          aps[k] = { icao: k, lat: a[0], lon: a[1], name: a[2], mx: mercX(a[1]), my: mercY(a[0]), nArr: 0, nDep: 0 };
        }
        for (i = 0; i < out.length; i++) {
          if (aps[out[i].arr]) aps[out[i].arr].nArr++;
          if (aps[out[i].dep]) aps[out[i].dep].nDep++;
        }
        trafficAps = aps;
        findMine();
        trackNow();
        lastFeed = Date.now();
        feedOk = true;
        dirty = true;
        if (selected && (selected.kind === "pilot" || selected.kind === "airport")) showCard();
      } else feedOk = false;
      updateStatus();
    });
  }

  function pollAtc() {
    getJSON("/atc?v=" + atcVer, function (d) {
      if (!d || d.same || !d.sectors || !d.airports) return;    // an error reply (data still loading): next poll
      var i, j, s, poly, mp, k, bb;
      for (i = 0; i < d.sectors.length; i++) {
        s = d.sectors[i];
        s.polys = [];
        for (j = 0; j < s.p.length; j++) {
          poly = s.p[j];
          mp = [];
          bb = [9, 9, -9, -9];
          for (k = 0; k < poly.length; k += 2) {
            var x = mercX(poly[k + 1]), y = mercY(poly[k]);
            mp.push(x, y);
            if (x < bb[0]) bb[0] = x; if (y < bb[1]) bb[1] = y; if (x > bb[2]) bb[2] = x; if (y > bb[3]) bb[3] = y;
          }
          s.polys.push({ pts: mp, bb: bb });
        }
        s.p = null;
        s.lx = mercX(s.lab[1]); s.ly = mercY(s.lab[0]);
      }
      for (i = 0; i < d.airports.length; i++) {
        var a = d.airports[i];
        a.mx = mercX(a.lon); a.my = mercY(a.lat);
        a.types = {};
        for (j = 0; j < a.c.length; j++) a.types[a.c[j].t] = true;
      }
      for (i = 0; i < d.circles.length; i++) {
        var c = d.circles[i];
        d.circles[i] = { mx: mercX(c[1]), my: mercY(c[0]), lat: c[0], cs: c[2] };
      }
      atc = d;
      atcVer = String(d.v);
      dirty = true;
      updateStatus();
    });
  }

  function updateStatus() {
    var s = el("status"), d = el("data");
    if (loadingMsg) { s.textContent = loadingMsg; s.className = ""; d.className = "rdbtn"; return; }
    if (!feedOk && !pilots.length) { s.textContent = "no data from Clearway"; s.className = "err"; d.className = "rdbtn err"; return; }
    var age = lastFeed ? Math.round((Date.now() - lastFeed) / 1000) : 0;
    s.textContent = pilots.length + " pilots | " + (atc ? countAtc() : 0) + " ATC | " + (feedOk ? age + " s ago" : "offline");
    s.className = feedOk ? "" : "err";
    d.className = "rdbtn" + (feedOk ? "" : " err");                // the icon turns red when the data stops
  }

  // ------------------------------------------------------------ range rings (1.5.0)
  // Up to 5 rings around any airport, 1-1500 nm, kept by Clearway until it closes (shared by the panel, its window and the phone).
  // Drawn as true great circles: on the flat map a big ring is taller towards the pole, which is the correct shape
  var rings = [], ringMenuOpen = false, cardRingOpen = false, ringMsg = "";
  var ringFails = 0;             // (1.6.1) Clearway closed (3 polls without an answer): its rings are gone, here too
  function pollRings() { getJSON("/rings", function (d) { ringFails = d ? 0 : ringFails + 1; if (ringFails >= 3) d = { rings: [] }; if (d && d.rings) { var k = JSON.stringify(d.rings); if (k !== JSON.stringify(rings)) { rings = d.rings; dirty = true; ringUi(); } } }); }
  function setRings(list, done) {
    // "-" = no rings (an empty "set=" never reached Clearway: removing the last ring did nothing)
    var spec = list.map(function (r) { return r.icao + ":" + r.nm; }).join(",") || "-";
    getJSON("/rings?set=" + encodeURIComponent(spec), function (d) {
      if (!d || !d.rings) { ringMsg = (d && d.error) || "Couldn't save the rings"; ringUi(); return; }
      rings = d.rings; dirty = true;
      ringMsg = d.bad && d.bad.length ? "Unknown airport or radius: " + d.bad.join(", ") : "";
      ringUi();
      if (done) done(d);
    });
  }
  function ringPath(lat, lon, nm, ws) {
    var d = nm / 3440.065, p1 = lat * Math.PI / 180, l1 = lon * Math.PI / 180, pts = [], prev = null;
    for (var i = 0; i <= 128; i++) {
      var b = i / 128 * 2 * Math.PI;
      var p2 = Math.asin(Math.sin(p1) * Math.cos(d) + Math.cos(p1) * Math.sin(d) * Math.cos(b));
      var l2 = l1 + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(p1), Math.cos(d) - Math.sin(p1) * Math.sin(p2));
      var X = sx(mercX(((l2 * 180 / Math.PI + 540) % 360) - 180), ws);
      if (prev !== null) { while (X - prev > ws / 2) X -= ws; while (prev - X > ws / 2) X += ws; }   // across the 180th meridian
      prev = X;
      pts.push(X, sy(mercY(p2 * 180 / Math.PI), ws));
    }
    return pts;
  }
  function drawRings(ws) {
    if (!rings.length) return;
    ctx.font = wt(700) + "10px Selawik, 'Roboto-Regular', Roboto, 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "bottom";
    for (var i = 0; i < rings.length; i++) {
      var r = rings[i], pts = ringPath(r.lat, r.lon, r.nm, ws);
      ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
      for (var k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
      ctx.strokeStyle = "rgba(127, 224, 160, 0.55)"; ctx.lineWidth = 1.3; ctx.stroke();
      // the label at the ring's top (bearing 0 = the first point)
      ctx.fillStyle = "rgba(127, 224, 160, 0.85)";
      ctx.fillText(r.icao + " " + r.nm + " nm", pts[0], pts[1] - 3);
    }
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  }
  function wire(input, onEnter) {                     // the panel's keyboard capture when there is one (the sim)
    if (o.wireInput) o.wireInput(input, onEnter);
    else input.onkeydown = function (e) { if (e.key === "Enter" && onEnter) onEnter(); e.stopPropagation(); };
  }
  function ringUi() {
    el("ringbtn").className = "rdbtn" + (rings.length ? " on" : "") + (ringMenuOpen ? " open" : "");
    var m = el("ringmenu");
    if (!ringMenuOpen) { m.className = "hidden"; if (selected && selected.kind === "airport") showCard(); return; }
    m.className = "";
    // (1.5.1) just under the button, measured: the buttons follow the radar's Size setting, the menu's text doesn't
    var bb = el("ringbtn").getBoundingClientRect(), rr = el("radar").getBoundingClientRect();
    if (bb.height) m.style.top = Math.round((bb.bottom - rr.top) / (UI || 1) + 5) + "px";
    var h = "<div class='t'>Range rings <span>" + rings.length + " / 5</span></div>";
    for (var i = 0; i < rings.length; i++) {
      h += "<div class='r'><span class='dot'></span><span class='icao'>" + esc(rings[i].icao) + "</span>" +
        "<input class='nm' id='rd-rnm" + i + "' value='" + rings[i].nm + "'><span class='u'>nm</span>" +
        "<span class='x' data-ri='" + i + "' title='Remove'>&#215;</span></div>";
    }
    if (rings.length < 5) {
      h += "<div class='r add'><input class='icao' id='rd-ricao' placeholder='ICAO'><input class='nm' id='rd-rnew' placeholder='nm'>" +
        "<span class='go' id='rd-radd'>+ Add</span></div>";
    }
    h += "<div class='h'>" + (ringMsg ? "<b>" + esc(ringMsg) + "</b>" : "Any airport, 1 to 1500 nm. An airport's card can set its ring too.") + "</div>";
    m.innerHTML = h;
    var xs = m.querySelectorAll("[data-ri]");
    for (var j = 0; j < xs.length; j++) xs[j].onclick = function () {
      var i2 = +this.getAttribute("data-ri"), list = rings.slice(); list.splice(i2, 1); setRings(list);
    };
    for (var n = 0; n < rings.length; n++) (function (idx) {
      var inp = el("rnm" + idx);
      wire(inp, function () { var list = rings.slice(); list[idx] = { icao: rings[idx].icao, nm: parseInt(inp.value, 10) || rings[idx].nm }; setRings(list); });
    })(n);
    if (rings.length < 5) {
      var add = function () {
        var code = el("ricao").value.trim().toUpperCase(), nm = parseInt(el("rnew").value, 10);
        if (!code || !(nm >= 1 && nm <= 1500)) { ringMsg = "Type an airport and a radius of 1 to 1500 nm"; ringUi(); return; }
        setRings(rings.concat([{ icao: code, nm: nm }]));
      };
      wire(el("ricao"), function () { el("rnew").focus(); });
      wire(el("rnew"), add);
      el("radd").onclick = add;
    }
  }
  function countAtc() {
    var n = atc.sectors.length + atc.unplaced.length, i, j;   // ATIS not counted
    for (i = 0; i < atc.airports.length; i++)
      for (j = 0; j < atc.airports[i].c.length; j++) if (atc.airports[i].c[j].t !== "ATIS") n++;
    return n;
  }

  // ------------------------------------------------------------ tiles
  var tiles = {}, tileOrder = [], loading = 0, queue = [], tilePal = "";
  function tileImg(z, x, y, request) {
    var key = z + "/" + x + "/" + y, t = tiles[key];
    if (t && t.ok && !(t.img.width > 0 && t.img.height > 0)) {
      // the sim's browser can drop the pixels of images loaded a while ago (size becomes 0):
      // drawing one throws "IndexSizeError", so forget it and load it again
      delete tiles[key]; t = null;
    }
    if (t) return t.ok ? t.img : null;
    if (!request) return null;
    t = tiles[key] = { img: new Image(), ok: false, key: key };
    queue.push(t);
    tileOrder.push(key);
    if (tileOrder.length > 250) {               // keep the sim's image memory small
      var old = tileOrder.shift();
      if (tiles[old] && !tiles[old].ok) tileOrder.push(old); else delete tiles[old];
    }
    pump();
    return null;
  }
  function pump() {
    while (loading < 12 && queue.length) {      // 12 at a time (Clearway keeps its tile connections open)
      (function (t) {
        loading++;
        t.img.onload = function () {
          loading--;
          if (t.img.width > 0) { t.ok = true; dirty = true; } else delete tiles[t.key];   // empty image: retry later
          pump();
        };
        t.img.onerror = function () { loading--; delete tiles[t.key]; pump(); };
        t.img.src = API + "/tiles/" + t.key + ".png?s=esri" + (tilePal ? "&p=" + tilePal : "");
      })(queue.shift());
    }
  }

  function drawTiles(ws) {
    var tz = Math.max(1, Math.min(TILE_MAX_Z, Math.round(view.z)));
    var n = Math.pow(2, tz);
    var size = 256 * Math.pow(2, view.z - tz);
    var x0 = view.x - W / 2 / ws, y0 = view.y - H / 2 / ws;
    var tx0 = Math.floor(x0 * n), ty0 = Math.max(0, Math.floor(y0 * n));
    var tx1 = Math.floor((view.x + W / 2 / ws) * n), ty1 = Math.min(n - 1, Math.floor((view.y + H / 2 / ws) * n));
    var tx, ty;
    // only load what is on screen now: forget tiles still waiting from an older view
    for (var q = 0; q < queue.length; q++) delete tiles[queue[q].key];
    queue.length = 0;
    // Tiles are placed in device pixels, each edge rounded once and shared with the neighbour (left/top of one
    // tile = right/bottom of the previous). Rounding the size separately left 1 px gaps or overlaps between rows
    // and columns at in-between zoom levels: the seams seen while zooming.
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    var D = DPR * ws;
    for (ty = ty0; ty <= ty1; ty++) {
      var py0 = Math.round((ty / n - y0) * D), py1 = Math.round(((ty + 1) / n - y0) * D);
      for (tx = tx0; tx <= tx1; tx++) {
        var px0 = Math.round((tx / n - x0) * D), px1 = Math.round(((tx + 1) / n - x0) * D);
        var dw = px1 - px0, dh = py1 - py0;
        var wx = ((tx % n) + n) % n;
        var img = tileImg(tz, wx, ty, true);
        // one broken tile must not abort the whole frame (that blanked the map when zoomed out)
        if (img) { try { ctx.drawImage(img, px0, py0, dw, dh); continue; } catch (e) { delete tiles[tz + "/" + wx + "/" + ty]; } }
        // fall back to a lower zoom tile already loaded
        for (var up = 1; up <= 4 && tz - up >= 1; up++) {
          var f = Math.pow(2, up), pimg = tileImg(tz - up, Math.floor(wx / f), Math.floor(ty / f), false);
          if (pimg) {
            var sub = 256 / f;
            try { ctx.drawImage(pimg, (wx % f) * sub, (ty % f) * sub, sub, sub, px0, py0, dw, dh); } catch (e) { continue; }
            break;
          }
        }
      }
    }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    perf.tiles = tileOrder.length;
  }

  // During a drag or zoom ("move" mode draws nothing), ask early for the tiles of the view being moved to, so they
  // are often there when the full frame is drawn. Same tile range as drawTiles; nothing is drawn.
  var prefetchAt = 0;
  function prefetchTiles() {
    var t = Date.now();
    if (t - prefetchAt < 150) return;
    prefetchAt = t;
    var ws = worldSize(), tz = Math.max(1, Math.min(TILE_MAX_Z, Math.round(view.z))), n = Math.pow(2, tz);
    var x0 = view.x - W / 2 / ws, y0 = view.y - H / 2 / ws;
    var tx0 = Math.floor(x0 * n), ty0 = Math.max(0, Math.floor(y0 * n));
    var tx1 = Math.floor((view.x + W / 2 / ws) * n), ty1 = Math.min(n - 1, Math.floor((view.y + H / 2 / ws) * n));
    if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 80) return;          // zoomed far out mid-gesture: not worth it
    for (var ty = ty0; ty <= ty1; ty++) for (var tx = tx0; tx <= tx1; tx++) tileImg(tz, ((tx % n) + n) % n, ty, true);
    pump();
  }

  // ------------------------------------------------------------ drawing
  function hexA(hex, a) {
    var h = (hex || "#5aa0ff").replace("#", "");
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return "rgba(" + parseInt(h.substr(0, 2), 16) + "," + parseInt(h.substr(2, 2), 16) + "," + parseInt(h.substr(4, 2), 16) + "," + a + ")";
  }

  // simple label collision grid
  var grid = {};
  function gridFree(x, y, w, h) {
    var c0 = Math.floor(x / 80), c1 = Math.floor((x + w) / 80), r0 = Math.floor(y / 40), r1 = Math.floor((y + h) / 40), c, r, i, b;
    for (c = c0; c <= c1; c++) for (r = r0; r <= r1; r++) {
      b = grid[c + "," + r];
      if (b) for (i = 0; i < b.length; i++) {
        var q = b[i];
        if (x < q[0] + q[2] && x + w > q[0] && y < q[1] + q[3] && y + h > q[1]) return false;
      }
    }
    return true;
  }
  function gridAdd(x, y, w, h) {
    var c0 = Math.floor(x / 80), c1 = Math.floor((x + w) / 80), r0 = Math.floor(y / 40), r1 = Math.floor((y + h) / 40), c, r;
    for (c = c0; c <= c1; c++) for (r = r0; r <= r1; r++) (grid[c + "," + r] = grid[c + "," + r] || []).push([x, y, w, h]);
  }

  function draw() {
    var t0 = (window.performance && performance.now) ? performance.now() : Date.now();
    dirty = false;
    var ws = worldSize();
    grid = {};
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = "#0b0e13";
    ctx.fillRect(0, 0, W, H);
    // darker basemap: opaque tiles, then one 45 % layer of the background colour over everything (same look as
    // drawing the tiles at 55 % over the dark fill, but a tile edge can never show as a lighter or darker line)
    drawTiles(ws);
    ctx.fillStyle = "rgba(11, 14, 19, 0.45)";
    ctx.fillRect(0, 0, W, H);
    drawTrafficAirports(ws);
    if (opts.atc && atc) drawAtc(ws);
    if (selected && selected.kind === "airport") drawRoutes(ws, selected.key);
    drawRings(ws);
    drawArrLines(ws);
    drawPilots(ws);
    if (me && !mineCs) drawMe(ws);    // not connected: outline of your sim position only
    var t1 = (window.performance && performance.now) ? performance.now() : Date.now();
    perf.last = t1 - t0; perf.total += perf.last; perf.n++;
    var nowMs = Date.now();
    perf.draws.push(nowMs);
    while (perf.draws.length && perf.draws[0] < nowMs - 10000) perf.draws.shift();   // was a slow leak: only trimmed with the readout open
    if (perf.on) showPerf();
  }

  function sx(mx, ws) { return (wrapDx(mx - view.x)) * ws + W / 2; }
  function sy(my, ws) { return (my - view.y) * ws + H / 2; }

  function drawAtc(ws) {
    var x0 = view.x - W / 2 / ws, x1 = view.x + W / 2 / ws, y0 = view.y - H / 2 / ws, y1 = view.y + H / 2 / ws;
    var i, j, k, s, p, pts;
    var secs = atc.sectors;
    var minStep = view.z < 5 ? 3 : (view.z < 6.5 ? 2.5 : 1.5);   // coarser sector outlines when zoomed out (invisible difference)
    perf.sectorPts = 0;
    for (i = 0; i < secs.length; i++) {
      s = secs[i];
      var any = false;
      ctx.beginPath();
      for (j = 0; j < s.polys.length; j++) {
        p = s.polys[j];
        if (p.bb[2] < x0 || p.bb[0] > x1 || p.bb[3] < y0 || p.bb[1] > y1) continue;
        // skip polygons smaller than ~2 px and points closer than 1.5 px to the previous one
        if ((p.bb[2] - p.bb[0]) * ws < 2 && (p.bb[3] - p.bb[1]) * ws < 2) continue;
        pts = p.pts;
        any = true;
        var px = (pts[0] - view.x) * ws + W / 2, py = (pts[1] - view.y) * ws + H / 2, qx, qy;
        ctx.moveTo(px, py);
        perf.sectorPts++;
        for (k = 2; k < pts.length; k += 2) {
          qx = (pts[k] - view.x) * ws + W / 2; qy = (pts[k + 1] - view.y) * ws + H / 2;
          if (Math.abs(qx - px) + Math.abs(qy - py) < minStep) continue;
          ctx.lineTo(qx, qy); px = qx; py = qy;
          perf.sectorPts++;
        }
        ctx.closePath();
      }
      if (!any) continue;
      var sel = selected && selected.kind === "sector" && selected.key === s.k;
      ctx.fillStyle = hexA(s.c, sel ? 0.30 : 0.16);
      ctx.fill();
      ctx.lineWidth = sel ? 2 : 1;
      ctx.strokeStyle = hexA(s.c, sel ? 0.95 : 0.55);
      ctx.stroke();
    }
    // approach circles for approach controllers VATGlasses does not cover
    if (ctx.setLineDash) ctx.setLineDash([5, 4]);
    ctx.strokeStyle = "rgba(255,184,77,0.7)";
    ctx.lineWidth = 1.2;
    for (i = 0; i < atc.circles.length; i++) {
      var c = atc.circles[i];
      var r = (30 / 60) / 360 * ws / Math.cos(c.lat * Math.PI / 180);
      var cx = sx(c.mx, ws), cy = sy(c.my, ws);
      if (cx + r < 0 || cx - r > W || cy + r < 0 || cy - r > H) continue;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
    }
    if (ctx.setLineDash) ctx.setLineDash([]);
    drawAirports(ws);
    // sector labels (after the airport badges, so they avoid them)
    if (view.z >= 5) {
      ctx.font = wt(600) + "10px Selawik, 'Roboto-Regular', Roboto, 'Segoe UI', Arial, sans-serif";
      ctx.textBaseline = "middle";
      for (i = 0; i < secs.length; i++) {
        s = secs[i];
        var lx = sx(s.lx, ws), ly = sy(s.ly, ws);
        if (lx < -60 || lx > W + 60 || ly < -20 || ly > H + 20) continue;
        var t1 = s.cs, t2 = s.f;
        var w = Math.max(ctx.measureText(t1).width, ctx.measureText(t2).width) + 10, h = 26;
        var bx = Math.round(lx - w / 2), by = Math.round(ly - h / 2);
        if (!gridFree(bx, by, w, h)) continue;
        gridAdd(bx, by, w, h);
        ctx.fillStyle = "rgba(11,14,19,0.82)";
        ctx.fillRect(bx, by, w, h);
        ctx.strokeStyle = hexA(s.c, 0.9); ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, by + 0.5, w - 1, h - 1);
        ctx.fillStyle = "#e6edf5"; ctx.textAlign = "center";
        ctx.fillText(t1, lx, by + 8);
        ctx.fillStyle = "#7fe0a0";
        ctx.fillText(t2, lx, by + 19);
      }
      ctx.textAlign = "left";
    }
  }

  // (1.5.0) airport dots twice the size they were (2.5 px radius), easier to see and to click
  var AP_DOT = 5;

  // faint dot (and ICAO when zoomed in) for every airport with arriving traffic
  function drawTrafficAirports(ws) {
    apHits = [];
    var k, a, x, y, showText = view.z >= 6;
    ctx.fillStyle = "rgba(200,214,230,0.75)";
    ctx.beginPath();
    for (k in trafficAps) {
      a = trafficAps[k];
      if (!a.nArr) continue;
      x = sx(a.mx, ws); y = sy(a.my, ws);
      if (x < -30 || x > W + 30 || y < -20 || y > H + 20) continue;
      ctx.moveTo(x + AP_DOT, y);
      ctx.arc(x, y, AP_DOT, 0, Math.PI * 2);
      a.x = x; a.y = y;
      apHits.push(a);
    }
    ctx.fill();
    if (!showText) return;
    ctx.font = "9px Selawik, 'Roboto-Regular', Roboto, 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "bottom";
    ctx.fillStyle = "rgba(170,188,208,0.5)";
    for (var i = 0; i < apHits.length; i++) {
      a = apHits[i];
      if (opts.atc && atc && findAtcAirport(a.icao)) continue;   // drawn with its ATC badges
      ctx.fillText(a.icao, a.x, a.y - AP_DOT - 1);                 // the name above the dot
    }
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  }

  // great-circle points between two lat/lon positions, as screen coordinates kept continuous across the map edge
  function gcLine(lat1, lon1, lat2, lon2, ws) {
    var r = Math.PI / 180, p1 = lat1 * r, l1 = lon1 * r, p2 = lat2 * r, l2 = lon2 * r;
    var d = 2 * Math.asin(Math.sqrt(Math.pow(Math.sin((p2 - p1) / 2), 2) + Math.cos(p1) * Math.cos(p2) * Math.pow(Math.sin((l2 - l1) / 2), 2)));
    var n = d < 0.05 ? 1 : Math.min(48, Math.ceil(d / 0.02)), pts = [], i, px = null;
    for (i = 0; i <= n; i++) {
      var f = i / n, lat, lon;
      if (n === 1 || d === 0) { lat = lat1 + (lat2 - lat1) * f; lon = lon1 + (lon2 - lon1) * f; }
      else {
        var A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
        var x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
        var y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
        var z = A * Math.sin(p1) + B * Math.sin(p2);
        lat = Math.atan2(z, Math.sqrt(x * x + y * y)) / r; lon = Math.atan2(y, x) / r;
      }
      var X = sx(mercX(lon), ws);
      if (px !== null) { while (X - px > ws / 2) X -= ws; while (px - X > ws / 2) X += ws; }
      px = X;
      pts.push(X, sy(mercY(lat), ws));
    }
    return pts;
  }

  function strokeLines(list, colour) {
    if (!list.length) return;
    ctx.beginPath();
    for (var i = 0; i < list.length; i++) {
      var pts = list[i];
      ctx.moveTo(pts[0], pts[1]);
      for (var k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
    }
    ctx.strokeStyle = colour; ctx.lineWidth = 1.3;
    ctx.stroke();
  }

  // (1.5.0) a line from a clicked aircraft to its arrival airport: 2 at most (yours and another, or two others; a
  // third replaces the oldest). Click the aircraft again to remove it; it also goes when the pilot leaves
  var arrSel = [], apCache = {};
  function toggleArrLine(cs) {
    var i = arrSel.indexOf(cs);
    if (i >= 0) arrSel.splice(i, 1);
    else { arrSel.push(cs); if (arrSel.length > 2) arrSel.shift(); }
    dirty = true;
  }
  function arrAirport(icao) {                          // known from the traffic, else asked once from Clearway
    if (!icao) return null;
    var t = trafficAps[icao];
    if (t && typeof t.lat === "number") return t;
    var c = apCache[icao];
    if (c === undefined) {
      apCache[icao] = null;
      getJSON("/airport?icao=" + encodeURIComponent(icao), function (d) { apCache[icao] = d && typeof d.lat === "number" ? d : false; dirty = true; });
      return null;
    }
    return c || null;
  }
  function nmBetween(lat1, lon1, lat2, lon2) {
    var r = Math.PI / 180, p1 = lat1 * r, p2 = lat2 * r;
    var d = 2 * Math.asin(Math.sqrt(Math.pow(Math.sin((p2 - p1) / 2), 2) + Math.cos(p1) * Math.cos(p2) * Math.pow(Math.sin((lon2 - lon1) * r / 2), 2)));
    return d * 3440.065;
  }
  function drawArrLines(ws) {
    if (!arrSel.length) return;
    var keep = [];
    ctx.font = wt(700) + "10px Selawik, 'Roboto-Regular', Roboto, 'Segoe UI', Arial, sans-serif";
    ctx.textAlign = "center"; ctx.textBaseline = "bottom";
    for (var i = 0; i < arrSel.length; i++) {
      var cs = arrSel[i], p = null;
      for (var j = 0; j < pilots.length; j++) if (pilots[j].cs === cs) { p = pilots[j]; break; }
      if (!p) continue;                                // left the network: its line goes
      keep.push(cs);
      var isMine = cs === mineCs, lat = isMine && me ? me.lat : p.lat, lon = isMine && me ? me.lon : p.lon;
      var arr = p.arr || (isMine && o.myArrival ? o.myArrival() : "");
      var a = arrAirport(arr);
      if (!a) continue;
      var pts = gcLine(lat, lon, a.lat, a.lon, ws);
      ctx.beginPath(); ctx.moveTo(pts[0], pts[1]);
      for (var k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]);
      ctx.strokeStyle = isMine ? "rgba(120, 230, 255, 0.95)" : "rgba(79, 209, 255, 0.75)"; ctx.lineWidth = isMine ? 1.8 : 1.4; ctx.stroke();
      var ex = pts[pts.length - 2], ey = pts[pts.length - 1];
      // (1.5.35) on a dark rounded box: bare text was hard to read over the map and its lines (user test)
      var lt = arr + " " + Math.round(nmBetween(lat, lon, a.lat, a.lon)).toLocaleString("en-US") + " nm";
      var lw = ctx.measureText(lt).width + 10, lh = 15, lx = ex - lw / 2, ly = ey - 5 - 12;
      ctx.fillStyle = "rgba(6, 12, 20, 0.82)";
      ctx.beginPath();
      if (ctx.roundRect) ctx.roundRect(lx, ly, lw, lh, 4); else ctx.rect(lx, ly, lw, lh);
      ctx.fill();
      ctx.strokeStyle = "rgba(79, 209, 255, 0.45)"; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = "rgba(120, 230, 255, 0.95)";
      ctx.fillText(lt, ex, ey - 5);
    }
    if (keep.length !== arrSel.length) arrSel = keep;
    ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
  }

  // departures (red) and arrivals (green) of the selected airport
  function drawRoutes(ws, icao) {
    var a = trafficAps[icao];
    if (!a) return;
    var dep = [], arr = [], i, p;
    for (i = 0; i < pilots.length; i++) {
      p = pilots[i];
      if (opts.depLines && p.dep === icao) dep.push(gcLine(a.lat, a.lon, p.lat, p.lon, ws));
      else if (opts.arrLines && p.arr === icao) arr.push(gcLine(p.lat, p.lon, a.lat, a.lon, ws));
    }
    strokeLines(dep, "rgba(255,92,92,0.75)");
    strokeLines(arr, "rgba(86,226,128,0.75)");
  }

  // (1.5.0: Ramp gets its own purple R; it used to light Ground's G)
  var BADGES = [["DEL", "D", "#4fa3ff"], ["GND", "G", "#48c774"], ["RMP", "R", "#b07cff"], ["TWR", "T", "#ff6363"], ["APP", "A", "#ffb84d"], ["ATIS", "i", "#3cc6c6"]];
  function drawAirports(ws) {
    badgeHits = [];
    if (view.z < 3.5) return;
    var i, j, a, list, bx, by;
    ctx.font = wt(700) + "9px Selawik, 'Roboto-Regular', Roboto, 'Segoe UI', Arial, sans-serif";
    ctx.textBaseline = "middle";
    ctx.textAlign = "center";
    for (i = 0; i < atc.airports.length; i++) {
      a = atc.airports[i];
      var x = sx(a.mx, ws), y = sy(a.my, ws);
      if (x < -40 || x > W + 40 || y < -20 || y > H + 20) continue;
      list = [];
      for (j = 0; j < BADGES.length; j++) {
        var b = BADGES[j];
        if (a.types[b[0]] || (b[0] === "APP" && a.types.DEP)) list.push(b);
      }
      // the airport dot, its controller badges just under it and (zoomed in) its name above it
      var w = list.length * 12 + 2, named = view.z >= 6;
      bx = Math.round(x - w / 2); by = Math.round(y + AP_DOT + 2.5);
      ctx.fillStyle = "#c7d2df";
      ctx.beginPath(); ctx.arc(x, y, AP_DOT, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(11,14,19,0.9)";
      ctx.fillRect(bx - 1, by - 1, w + 2, 14);
      for (j = 0; j < list.length; j++) {
        ctx.fillStyle = list[j][2];
        ctx.fillRect(bx + 1 + j * 12, by + 1, 11, 10);
        ctx.fillStyle = "#0b0e13";
        ctx.fillText(list[j][1], bx + 6.5 + j * 12, by + 6.5);
      }
      if (named) {
        ctx.fillStyle = "#c7d2df";
        ctx.fillText(a.icao, x, y - AP_DOT - 6.5);
      }
      var top = named ? y - AP_DOT - 13.5 : y - AP_DOT - 1.5;
      gridAdd(bx - 1, top, w + 2, by + 13 - top);
      badgeHits.push([bx - 2, top, w + 4, by + 14 - top, a, { x: bx + w / 2, y: by + 6 }]);   // [5]: the badges' middle
    }
    ctx.textAlign = "left";
  }

  function iconSize() { return Math.max(5, Math.min(11, 5 + (view.z - 4) * 0.9)); }

  function drawPilots(ws) {
    hits = [];
    var size = iconSize();
    var groups = { air: [], gnd: [], sel: [], mine: [] };
    var i, p, x, y;
    for (i = 0; i < pilots.length; i++) {
      p = pilots[i];
      var isMine = p.cs === mineCs;
      var onGround = p.gs < 50;
      if (onGround && !isMine && (!opts.ground || view.z < GROUND_MIN_Z) &&
          !(selected && selected.kind === "pilot" && selected.key === p.cs)) continue;
      if (isMine && me) {        // in the sim: use the live sim position instead of the 15 s old feed one
        x = sx(me.mx, ws); y = sy(me.my, ws); p.hdgLive = me.hdg;
      } else { x = sx(p.mx, ws); y = sy(p.my, ws); p.hdgLive = null; }
      if (x < -20 || x > W + 20 || y < -20 || y > H + 20) continue;
      p.x = x; p.y = y;
      hits.push(p);
      if (isMine) groups.mine.push(p);
      else if (selected && selected.kind === "pilot" && selected.key === p.cs) groups.sel.push(p);
      else if (onGround) groups.gnd.push(p); else groups.air.push(p);
    }
    perf.planes = hits.length;
    fillPlanes(groups.gnd, size * 0.85, "#7d8a9a");
    fillPlanes(groups.air, size, "#ffcf4a");
    fillPlanes(groups.sel, size * 1.2, "#4fd1ff");
    var mineSel = selected && selected.kind === "pilot" && selected.key === mineCs;
    fillPlanes(groups.mine, size * 1.25, "#5dff9b");
    if (mineSel) groups.sel = groups.mine;     // your plane clicked: expanded label, still green
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    drawEmergencies(size);
    if (opts.labels) drawLabels(groups, size);
  }

  // (1.5.0) pilots squawking 7700: a red ring around the plane (its own symbol shows through). The squawk itself is a
  // bold red "7700" at the end of the label's second line, after the arrival (drawLabels; user: no second callsign).
  // With labels off, just that "7700" beside the ring, so an emergency never goes unseen
  function isEmergency(p) { return String(p.sq) === "7700"; }
  function drawEmergencies(size) {
    var r = Math.max(9, size * 1.8);
    ctx.font = "700 10px Selawik, 'Roboto-Regular', Roboto, 'Segoe UI', Arial, sans-serif";
    ctx.textBaseline = "middle"; ctx.textAlign = "left";
    for (var i = 0; i < hits.length; i++) {
      var p = hits[i];
      if (!isEmergency(p)) continue;
      ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255, 60, 60, 0.16)"; ctx.fill();
      ctx.lineWidth = 1.6; ctx.strokeStyle = "#ff4d4d"; ctx.stroke();
      if (!opts.labels) {
        ctx.lineWidth = 2.5; ctx.strokeStyle = "rgba(8,11,16,0.85)"; ctx.lineJoin = "round";
        ctx.strokeText("7700", p.x + r + 3, p.y);
        ctx.fillStyle = "#ff4d4d"; ctx.fillText("7700", p.x + r + 3, p.y);
      }
    }
    ctx.textBaseline = "alphabetic";
  }

  // Each icon (kind x colour x size) is drawn once into a small canvas with its outline,
  // then stamped rotated for every plane: much cheaper than filling and stroking a path per plane.
  var sprites = {};
  function sprite(kind, size, colour) {
    var key = kind + colour + size.toFixed(1) + DPR;
    var sp = sprites[key];
    if (sp) return sp;
    var s = size * (kind === "heavy" ? 1.3 : (kind === "jet" ? 1 : 0.85)) * DPR;
    var half = Math.ceil(s * 1.1) + 2;
    var cv = document.createElement("canvas");
    cv.width = cv.height = half * 2;
    var c2 = cv.getContext("2d");
    var save = ctx; ctx = c2;          // reuse the shape helpers on the sprite canvas
    c2.setTransform(s, 0, 0, s, half, half);
    c2.beginPath();
    if (kind === "heli") addHeli(); else addShape(kind === "prop" ? SHAPE_PROP : SHAPE_JET);
    ctx = save;
    c2.fillStyle = colour; c2.fill();
    c2.lineWidth = 0.9 / s * DPR; c2.strokeStyle = "rgba(0,0,0,0.7)"; c2.stroke();
    sp = sprites[key] = { cv: cv, half: half };
    return sp;
  }

  function fillPlanes(list, size, colour) {
    if (!list.length) return;
    size = Math.round(size * 2) / 2;
    var i;
    if (view.z < 5.5 && list.length > 40) {
      // zoomed out: hundreds of planes, each only a few pixels. Draw them as heading-pointing triangles,
      // batched a few dozen per fill: far fewer draw calls than one icon per plane. (One single path with
      // every plane made the sim's renderer draw long "spikes" between triangles in busy areas.)
      ctx.fillStyle = colour;
      ctx.beginPath();
      for (i = 0; i < list.length; i++) {
        var q = list[i], h = (q.hdgLive != null ? q.hdgLive : q.hdg) * Math.PI / 180;
        if (!isFinite(h) || !isFinite(q.x) || !isFinite(q.y)) continue;
        var cs = Math.cos(h), sn = Math.sin(h), L = size * 1.1, B = size * 0.7;
        ctx.moveTo(q.x + sn * L, q.y - cs * L);                              // nose
        ctx.lineTo(q.x - sn * L * 0.6 + cs * B, q.y + cs * L * 0.6 + sn * B);  // right tail
        ctx.lineTo(q.x - sn * L * 0.6 - cs * B, q.y + cs * L * 0.6 - sn * B);  // left tail
        ctx.closePath();
        if (i % 24 === 23) { ctx.fill(); ctx.beginPath(); }
      }
      ctx.fill();
      return;
    }
    for (i = 0; i < list.length; i++) {
      var p = list[i], sp = sprite(p.kind, size, colour);
      var a = (p.hdgLive != null ? p.hdgLive : p.hdg) * Math.PI / 180, c = Math.cos(a), n = Math.sin(a);
      ctx.setTransform(c, n, -n, c, DPR * p.x, DPR * p.y);
      ctx.drawImage(sp.cv, -sp.half, -sp.half);
    }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  }

  // VATSIM reports true altitude, which drifts a few hundred feet from the flight level with temperature (FL360
  // shows as 35800). Above 18000 ft a level aircraft (or one not yet seen moving) shows its round flight level;
  // climbing or descending ones (500 fpm or more) keep the exact value.
  function altText(p) {
    if (p.alt >= 18000) {
      var level = p.vs == null || Math.abs(p.vs) < 500;
      var fl = level ? Math.round(p.alt / 1000) * 10 : Math.round(p.alt / 100);
      return "FL" + (fl < 100 ? "0" : "") + fl;
    }
    return (Math.round(p.alt / 100) * 100) + "ft";
  }

  function drawLabels(groups, size) {
    // show labels when zoomed in, or when few aircraft are on screen
    // your own plane always gets a label, even when the others are hidden
    var top = groups.sel === groups.mine ? groups.sel : groups.sel.concat(groups.mine);
    // aircraft squawking 7700 are always labelled too, even when the crowd's labels are hidden
    for (var ei = 0; ei < hits.length; ei++) if (isEmergency(hits[ei]) && top.indexOf(hits[ei]) < 0) top = top.concat([hits[ei]]);
    // (1.5.0 fix) a 7700 is also in groups.air / gnd: drawn once only, or it got a second label in another spot
    var list = top.concat(groups.air.concat(groups.gnd).filter(function (q) { return top.indexOf(q) < 0; }));
    if (view.z < 5.5 && hits.length > 120) list = top;
    if (!list.length) return;
    ctx.textBaseline = "alphabetic";
    var lh = 11, i, p;
    var CSF = wt(700) + "10px Selawik, 'Roboto-Regular', Roboto, 'Segoe UI', Arial, sans-serif";   // callsigns; BOLD: 7700, always
    var BOLD = "700 10px Selawik, 'Roboto-Regular', Roboto, 'Segoe UI', Arial, sans-serif", REG = "10px Selawik, 'Roboto-Regular', Roboto, 'Segoe UI', Arial, sans-serif";
    for (i = 0; i < list.length; i++) {
      p = list[i];
      var isSel = groups.sel.length && p === groups.sel[0];
      // compact:  CALLSIGN (bold)  TYPE            / DESTINATION
      // expanded (clicked plane): CALLSIGN  TYPE  FREQUENCY / DESTINATION  ALTITUDE  SPEED
      var cs = p.cs, typ = p.type ? "  " + p.type : "";
      var fr = isSel && p.freq ? "  " + p.freq.split(" ")[0] : "";
      var l2 = isSel ? (p.arr ? p.arr + "  " : "") + altText(p) + "  " + p.gs + "kt" : (p.arr || "");
      var emg = isEmergency(p), sqT = emg ? (l2 ? "  7700" : "7700") : "";   // bold red, after the arrival
      ctx.font = CSF;
      var wCs = ctx.measureText(cs).width, wSq = sqT ? ctx.measureText(sqT).width : 0;
      ctx.font = REG;
      var wTyp = ctx.measureText(typ).width, wFr = ctx.measureText(fr).width, wL2 = l2 ? ctx.measureText(l2).width : 0;
      var two = !!(l2 || sqT);
      var w = Math.max(wCs + wTyp + wFr, wL2 + wSq) + 4, h = two ? lh * 2 + 3 : lh + 3;
      var off = size + 4, spots = [[off, -h / 2], [-off - w, -h / 2], [-w / 2, -off - h], [-w / 2, off]];
      for (var k = 0; k < spots.length; k++) {
        var bx = Math.round(p.x + spots[k][0]), by = Math.round(p.y + spots[k][1]);
        if (!isSel && !gridFree(bx, by, w, h)) continue;
        gridAdd(bx, by, w, h);
        if (isSel) {
          ctx.fillStyle = "rgba(10,30,42,0.55)";
          ctx.fillRect(bx, by, w, h);
        } else {
          // compact: no box, just a thin dark outline under the text so it stays readable on the map
          ctx.lineWidth = 2.5; ctx.strokeStyle = "rgba(8,11,16,0.85)"; ctx.lineJoin = "round";
          ctx.font = CSF; ctx.strokeText(cs, bx + 2, by + lh);
          ctx.font = REG; ctx.strokeText(typ, bx + 2 + wCs, by + lh);
          if (l2) ctx.strokeText(l2, bx + 2, by + lh * 2 + 1);
          if (sqT) { ctx.font = BOLD; ctx.strokeText(sqT, bx + 2 + wL2, by + lh * 2 + 1); }
        }
        ctx.font = CSF;
        ctx.fillStyle = p.cs === mineCs ? "#5dff9b" : (isSel ? "#4fd1ff" : "#ffffff");
        ctx.fillText(cs, bx + 2, by + lh);
        ctx.font = REG;
        ctx.fillStyle = "#c9d4e0";
        ctx.fillText(typ, bx + 2 + wCs, by + lh);
        if (fr) {
          ctx.fillStyle = "#7fe0a0";
          ctx.fillText(fr, bx + 2 + wCs + wTyp, by + lh);
        }
        ctx.fillStyle = "#a9b8c9";
        ctx.fillText(l2, bx + 2, by + lh * 2 + 1);
        if (sqT) { ctx.font = BOLD; ctx.fillStyle = "#ff5a5a"; ctx.fillText(sqT, bx + 2 + wL2, by + lh * 2 + 1); }
        break;
      }
    }
  }

  function drawMe(ws) {
    var x = sx(me.mx, ws), y = sy(me.my, ws), s = iconSize() * 1.5;
    var a = me.hdg * Math.PI / 180, c = Math.cos(a) * s, n = Math.sin(a) * s;
    ctx.beginPath();
    ctx.setTransform(DPR * c, DPR * n, -DPR * n, DPR * c, DPR * x, DPR * y);
    addShape(SHAPE_JET);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    // not on the network: hollow green outline (connected = solid green, drawn with the traffic)
    ctx.fillStyle = "rgba(93,255,155,0.12)"; ctx.fill();
    ctx.strokeStyle = "#5dff9b"; ctx.lineWidth = 1.4; ctx.stroke();
  }

  // ------------------------------------------------------------ info card
  // (1.6.0) Settings > Regular text: the map's labels too
  function wt(w) { var r = document.getElementById("cw-root"); return r && r.classList.contains("regular") ? "" : w + " "; }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }

  function showCard() {
    var c = el("card"), h = "";
    showTraffic();
    if (!selected) { c.className = "hidden"; return; }
    if (selected.kind === "pilot") {
      var p = null;
      for (var i = 0; i < pilots.length; i++) if (pilots[i].cs === selected.key) { p = pilots[i]; break; }
      if (!p) { h = "<div class='cs'>" + esc(selected.key) + "</div><div class='sub'>disconnected</div>"; }
      else {
        h = "<div class='cs'>" + esc(p.cs) + "</div>" +
          "<div class='sub'>" + esc(p.type || "no flight plan") + (p.dep ? " | " + esc(p.dep) + " > " + esc(p.arr) : "") + "</div>" +
          "<div class='row'><span>Altitude</span><b>" + esc(altText(p)) + " (" + p.alt + " ft)</b></div>" +
          "<div class='row'><span>Ground speed</span><b>" + p.gs + " kt</b></div>" +
          "<div class='row'><span>Heading</span><b>" + ("00" + p.hdg).slice(-3) + "&deg;</b></div>" +
          "<div class='row'><span>Squawk</span><b>" + esc(p.sq) + "</b></div>" +
          "<div class='row'><span>Tuned</span><span class='freq'>" + esc(p.freq || "-") + "</span></div>" +
          (arrSel.indexOf(p.cs) >= 0 && !p.arr && !(p.cs === mineCs && o.myArrival && o.myArrival()) ? "<div class='sub'>No arrival filed: no line to draw</div>" : "");
      }
    } else if (selected.kind === "sector") {
      var s = findSector(selected.key);
      if (!s) { selected = null; c.className = "hidden"; return; }
      h = ctlHtml({ cs: s.cs, f: s.f, n: s.n, atis: s.atis }, s.name);
    } else if (selected.kind === "airport") {
      var a = opts.atc ? findAtcAirport(selected.key) : null, t = trafficAps[selected.key];
      if (!a && !t) { selected = null; c.className = "hidden"; showTraffic(); return; }
      // the airport name sits on the ICAO line; departures/arrivals live in their own box (showTraffic)
      h = "<div class='cs'>" + esc(selected.key) + (t && t.name ? "<span class='nm'>" + esc(t.name) + "</span>" : "") + "</div>";
      // (1.5.0) its range rings: the range arcs button left of the X (lists them: "◎ 25 · 100 nm"); click to edit,
      // right click to remove them all
      var mine = rings.filter(function (r) { return r.icao === selected.key; });
      h += "<span class='rr" + (mine.length ? " on" : "") + "' id='rd-cardring' title='" + (mine.length ? "Range rings (right click to remove them)" : "Range ring") + "'>" +
        "<svg viewBox='0 0 24 24'><path d='M2.5 13a9.5 9.5 0 0 1 19 0M7 14.5a5 5 0 0 1 10 0'/><path class='c' d='M12 14.5l2.8 6.5h-5.6z'/></svg>" +
        (mine.length ? "<span class='v'>" + mine.map(function (r) { return r.nm; }).join(" · ") + " nm</span>" : "") + "</span>";
      if (cardRingOpen) {
        h += "<div class='rrow'>";
        for (var q = 0; q < mine.length; q++) h += "<span class='rchip'>" + mine[q].nm + " nm <i data-rnm='" + mine[q].nm + "'>&#215;</i></span>";
        if (rings.length < 5) h += "<input id='rd-cardnm' placeholder='nm'><span class='ok' id='rd-cardok'>&#10003;</span>";
        h += "</div><div class='rhint'>" + (ringMsg ? esc(ringMsg) : (rings.length < 5 ? "1 to 1500 nm" : "5 rings already: remove one first")) + "</div>";
      }
      if (a) for (var j = 0; j < a.c.length; j++) h += ctlHtml(a.c[j]);
    }
    c.innerHTML = "<span class='x' id='rd-cardx' title='Close'><i class='a'></i><i class='b'></i></span>" + h;
    // the first line keeps clear of the close button (the frequency used to cover it)
    for (var fi = 0; fi < c.children.length; fi++) if (c.children[fi].id !== "rd-cardx") { c.children[fi].className += " first"; break; }
    c.className = (selected.kind === "airport" ? "ap" : "") + (el("cardring") && el("cardring").className.indexOf(" on") > 0 ? " ringon" : "");
    el("cardx").onclick = function () { selected = null; cardRingOpen = false; showCard(); dirty = true; };
    var cr = el("cardring");
    if (cr) {
      var icao = selected.key;
      cr.onclick = function () { cardRingOpen = !cardRingOpen; ringMsg = ""; showCard(); if (cardRingOpen && el("cardnm")) el("cardnm").focus(); };
      cr.oncontextmenu = cr.onmousedown = function (e) {
        if (e.type === "mousedown" && e.button !== 2) return;
        e.preventDefault(); e.stopPropagation();
        setRings(rings.filter(function (r) { return r.icao !== icao; }), function () { showCard(); });
      };
      var addAp = function () {
        var nm = parseInt((el("cardnm") || {}).value, 10);
        if (!(nm >= 1 && nm <= 1500)) { ringMsg = "1 to 1500 nm"; showCard(); return; }
        setRings(rings.concat([{ icao: icao, nm: nm }]), function () { showCard(); });
      };
      if (el("cardnm")) { wire(el("cardnm"), addAp); el("cardok").onclick = addAp; }
      var dels = c.querySelectorAll("[data-rnm]");
      for (var dI = 0; dI < dels.length; dI++) dels[dI].onclick = function () {
        var nm = +this.getAttribute("data-rnm");
        setRings(rings.filter(function (r) { return !(r.icao === icao && r.nm === nm); }), function () { showCard(); });
      };
    }
    // an ATIS is folded to two lines: its link shows all of it (and it stays open across refreshes)
    var ats = c.getElementsByClassName("atis-more");
    for (var m = 0; m < ats.length; m++) ats[m].onclick = function () {
      var k = this.getAttribute("data-k");
      if (openAtis[k]) delete openAtis[k]; else openAtis[k] = 1;
      showCard();
    };
    // a controller's (or ATIS's) callsign line folds its details away / brings them back; kept across refreshes
    var folds = c.getElementsByClassName("foldable");
    for (var n = 0; n < folds.length; n++) folds[n].onclick = function () {
      var k = this.getAttribute("data-f");
      if (foldedCtl[k]) delete foldedCtl[k]; else foldedCtl[k] = 1;
      showCard();
    };
  }
  var openAtis = {}, foldedCtl = {};
  // departures / arrivals: a small box at the bottom right, only while an airport is selected.
  // Two circles with the counts (red = departures, green = arrivals); filled = its lines are drawn.
  function showTraffic() {
    var b = el("traf"), t = selected && selected.kind === "airport" ? trafficAps[selected.key] : null;
    if (!t) { b.className = "hidden"; return; }
    b.className = "";
    el("tDep").className = "tc dep" + (opts.depLines ? " on" : "");
    el("tArr").className = "tc arr" + (opts.arrLines ? " on" : "");
    el("tDepN").textContent = t.nDep;
    el("tArrN").textContent = t.nArr;
  }
  function ctlHtml(k, voice) {
    // a controller's information lines are shown in full, one per line (as they set them on VATSIM). An ATIS can be
    // long: it's folded to two lines, with a link to show all of it
    var atis = "";
    if (k.atis && k.atis.length) {
      var isAtis = /_ATIS$/i.test(k.cs || ""), open = !isAtis || openAtis[k.cs], lines = [];
      for (var i = 0; i < k.atis.length; i++) lines.push(esc(k.atis[i]));
      atis = "<div class='atis" + (open ? " open" : "") + "'>" + lines.join("<br>") + "</div>" +
        (isAtis ? "<div class='atis-more' data-k='" + esc(k.cs) + "'>" + (open ? "Show less" : "Show full ATIS") + "</div>" : "");
    }
    // the callsign line folds the details (station name, controller's name, information / ATIS) away: an arrow
    // pointing down when open, right when folded. Only when there are details to fold
    var details = (voice ? "<div class='sub'>" + esc(voice) + "</div>" : "") +
      (k.n ? "<div class='sub'>" + esc(k.n) + "</div>" : "") + atis;
    var folded = !!foldedCtl[k.cs];
    var head = details
      ? "<div class='row foldable' data-f='" + esc(k.cs) + "' title='" + (folded ? "Show details" : "Hide details") + "'>" +
        "<span class='cs'><i class='fold" + (folded ? " shut" : "") + "'></i><b>" + esc(k.cs) + "</b></span><span class='freq'>" + esc(k.f) + "</span></div>"
      : "<div class='row'><b>" + esc(k.cs) + "</b><span class='freq'>" + esc(k.f) + "</span></div>";
    return "<div class='ctl'>" + head + (folded ? "" : details) + "</div>";
  }
  function findSector(k) { if (!atc) return null; for (var i = 0; i < atc.sectors.length; i++) if (atc.sectors[i].k === k) return atc.sectors[i]; return null; }
  function findAtcAirport(k) { if (!atc) return null; for (var i = 0; i < atc.airports.length; i++) if (atc.airports[i].icao === k) return atc.airports[i]; return null; }

  // ------------------------------------------------------------ hit testing
  function pickAt(x, y) {
    var best = null, bd = 144, i;
    for (i = 0; i < hits.length; i++) {
      var dx = hits[i].x - x, dy = hits[i].y - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = hits[i]; }
    }
    // airports compete with planes: a click on an ATC badge or close to an airport dot picks the airport
    // unless a plane is right under the cursor
    var ab = null, ad = 81;
    if (opts.atc && atc) {
      for (i = 0; i < badgeHits.length; i++) {
        var b = badgeHits[i];
        if (x >= b[0] && x <= b[0] + b[2] && y >= b[1] && y <= b[1] + b[3]) { ab = b[4]; ad = 0; break; }
      }
    }
    if (!ab) for (i = 0; i < apHits.length; i++) {
      var ex = apHits[i].x - x, ey = apHits[i].y - y, e2 = ex * ex + ey * ey;
      if (e2 < ad) { ad = e2; ab = apHits[i]; }
    }
    if (best && (!ab || bd < Math.max(ad, 9))) return { kind: "pilot", key: best.cs };
    if (ab) return { kind: "airport", key: ab.icao };
    // (1.5.35) inside an approach circle (the dashed 30 nm ring of an approach controller with no sector shape):
    // that airport's card. It did nothing (user test); the nearest centre wins when circles overlap
    if (opts.atc && atc && atc.circles.length) {
      var ws0 = worldSize(), bestC = null, bcd = 1e9;
      for (i = 0; i < atc.circles.length; i++) {
        var cc = atc.circles[i], rr = (30 / 60) / 360 * ws0 / Math.cos(cc.lat * Math.PI / 180);
        var dx0 = sx(cc.mx, ws0) - x, dy0 = sy(cc.my, ws0) - y, d0 = Math.sqrt(dx0 * dx0 + dy0 * dy0);
        if (d0 <= rr && d0 < bcd) { bcd = d0; bestC = cc; }
      }
      if (bestC) {
        for (i = 0; i < atc.airports.length; i++) {
          var apx = atc.airports[i];
          if ((apx.c || []).some(function (k) { return k.cs === bestC.cs; })) return { kind: "airport", key: apx.icao };
        }
      }
    }
    if (opts.atc && atc) {
      var ws = worldSize(), mx = view.x + (x - W / 2) / ws, my = view.y + (y - H / 2) / ws, found = null, fa = 1e9;
      for (i = 0; i < atc.sectors.length; i++) {
        var s = atc.sectors[i];
        for (var j = 0; j < s.polys.length; j++) {
          var p = s.polys[j];
          if (mx < p.bb[0] || mx > p.bb[2] || my < p.bb[1] || my > p.bb[3]) continue;
          if (inPoly(p.pts, mx, my)) {
            var area = (p.bb[2] - p.bb[0]) * (p.bb[3] - p.bb[1]);
            if (area < fa) { fa = area; found = s; }
          }
        }
      }
      if (found) return { kind: "sector", key: found.k };
    }
    return null;
  }
  function inPoly(pts, x, y) {
    var inside = false, n = pts.length, i, j;
    for (i = 0, j = n - 2; i < n; j = i, i += 2) {
      var xi = pts[i], yi = pts[i + 1], xj = pts[j], yj = pts[j + 1];
      if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  }

  // ------------------------------------------------------------ input
  // pointer position in map units (the sim panel is drawn at UI scale)
  // measured on the canvas's box (its parent): the canvas itself may be shifted by a pan in progress
  function px(e) { var r = box.getBoundingClientRect(); return { x: (e.clientX - r.left) / UI, y: (e.clientY - r.top) / UI }; }
  function setCursor(c) { canvasA.className = c; canvasB.className = c; }
  // both canvases take the mouse (whichever is in front at the time)
  function onCanvas(type, fn) { canvasA.addEventListener(type, fn); canvasB.addEventListener(type, fn); }
  var drag = null;
  // Clearway's panel only receives the mouse over its own boxes: while dragging, its full-screen capture
  // layer is switched on so the drag keeps going when the pointer leaves the radar
  function capture(on) { if (o.capture) o.capture.classList.toggle("on", on); }
  function endDrag() { drag = null; setCursor(""); capture(false); }
  onCanvas("mousedown", function (e) {
    if (e.button !== 0) return;
    drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
    capture(true);
  });
  // the mouse button released outside the panel sends no mouseup in the sim: end the drag then
  if (typeof Coherent !== "undefined" && Coherent.on) Coherent.on("mousePressOutsideView", function () { if (drag) endDrag(); });
  window.addEventListener("mousemove", function (e) {
    if (!drag) return;
    if (typeof e.buttons === "number" && e.buttons === 0 && drag.moved) { endDrag(); save("radar.view", view); return; }
    drag.lastMove = Date.now();
    stamp(perf.moves);
    var dx = (e.clientX - drag.x) / UI, dy = (e.clientY - drag.y) / UI;
    if (!drag.moved && dx * dx + dy * dy < 16) return;
    if (!drag.moved) { drag.moved = true; setCursor("drag"); if (follow) setFollow(false); if (trkMode) { trkMode = 0; showTrk(); } }
    var ws = worldSize();
    view.x = drag.vx - dx / ws;
    view.y = Math.max(0, Math.min(1, drag.vy - dy / ws));
    if (view.x < 0) view.x += 1; else if (view.x > 1) view.x -= 1;
    dirty = true;
  });
  window.addEventListener("mouseup", function (e) {
    if (!drag) return;
    var d = drag; endDrag();
    if (d.moved) { save("radar.view", view); return; }
    var q = px(e);
    var prevSel = selected, pick = pickAt(q.x, q.y);
    var same = !!(pick && prevSel && pick.kind === prevSel.kind && pick.key === prevSel.key);
    selected = pick;
    if (!same) cardRingOpen = false;
    // arrival lines (1.5.0, user's rule): click an aircraft = its details + its line; click elsewhere = details close,
    // the line stays; click that aircraft again (not selected) = its line goes and nothing is selected
    if (pick && pick.kind === "pilot" && !same) {
      if (arrSel.indexOf(pick.key) >= 0) { toggleArrLine(pick.key); selected = null; }
      else toggleArrLine(pick.key);
    }
    // (1.5.3) a click on empty map with nothing selected (the first one closed the details) clears every arrival line
    if (!pick && !prevSel && arrSel.length) arrSel = [];
    // a newly opened airport card shows its controllers folded (callsign + frequency); click one to open it
    if (pick && pick.kind === "airport" && !same) {
      var apc = findAtcAirport(pick.key);
      for (var fi = 0; apc && fi < apc.c.length; fi++) foldedCtl[apc.c[fi].cs] = 1;
    }
    // (1.5.1) a sector's card too (it opened with the controller's full information, user test)
    if (pick && pick.kind === "sector" && !same) {
      var sec = findSector(pick.key);
      if (sec) foldedCtl[sec.cs] = 1;
    }
    showCard();
    dirty = true;
  });
  onCanvas("wheel", function (e) {
    e.preventDefault();
    wheelAt = Date.now();
    var q = px(e);
    zoomAt((e.deltaY < 0 ? 0.5 : -0.5), q.x, q.y);
  });
  onCanvas("dblclick", function (e) {
    var q = px(e);
    zoomAt(1, q.x, q.y);
  });

  function zoomAt(dz, x, y) {
    if (follow) { x = W / 2; y = H / 2; }        // tracking: zoom around your aircraft
    var nz = Math.max(MIN_Z, Math.min(MAX_Z, view.z + dz));
    if (nz === view.z) return;
    var ws = worldSize(), mx = view.x + (x - W / 2) / ws, my = view.y + (y - H / 2) / ws;
    view.z = nz;
    var ws2 = worldSize();
    view.x = mx - (x - W / 2) / ws2;
    view.y = Math.max(0, Math.min(1, my - (y - H / 2) / ws2));
    save("radar.view", view);
    dirty = true;
  }

  el("zin").onclick = function () { zoomAt(1, W / 2, H / 2); };
  el("zout").onclick = function () { zoomAt(-1, W / 2, H / 2); };
  el("tDep").onclick = function () { opts.depLines = !opts.depLines; save("radar.opts", opts); showTraffic(); dirty = true; };
  el("tArr").onclick = function () { opts.arrLines = !opts.arrLines; save("radar.opts", opts); showTraffic(); dirty = true; };
  // Track button: keeps your aircraft in the centre until you turn it off or drag the map
  function myPos() {
    if (me) return me;
    for (var i = 0; mineCs && i < pilots.length; i++) if (pilots[i].cs === mineCs) return pilots[i];
    return null;
  }
  // Target button, two modes: 1 = centred on your aircraft once, 2 = centred and tracking it.
  // Click: off -> 1 -> 2 -> off. Dragging the map turns it off.
  var trkMode = 0;
  function showTrk() {
    var b = el("me");
    b.className = "btn tog target" + (trkMode === 1 ? " half" : "") + (trkMode === 2 ? " on" : "");
    b.title = trkMode === 0 ? "Centre on my aircraft (click again to keep tracking it)"
      : trkMode === 1 ? "Centred on my aircraft: click again to keep tracking it" : "Tracking my aircraft: click to stop";
  }
  function setFollow(on) {
    follow = on;
    trkMode = on ? 2 : (trkMode === 2 ? 0 : trkMode);
    opts.track = on; save("radar.opts", opts);
    showTrk();
    if (on) trackNow();
  }
  function centreOnce() {
    var p = myPos();
    if (!p) { el("status").textContent = "waiting for your aircraft..."; return; }
    view.x = p.mx; view.y = p.my; dirty = true; save("radar.view", view);
  }
  function trackNow() {
    var p = myPos();
    if (!follow || !p) return;
    if (Math.abs(view.x - p.mx) > 1e-9 || Math.abs(view.y - p.my) > 1e-9) {
      view.x = p.mx; view.y = p.my; dirty = true;
    }
  }
  el("me").onclick = function () {
    if (trkMode === 0) { trkMode = 1; showTrk(); centreOnce(); }
    else if (trkMode === 1) { setFollow(true); if (!myPos()) el("status").textContent = "tracking: waiting for your aircraft..."; }
    else { trkMode = 0; setFollow(false); }
  };
  follow = !!opts.track;
  trkMode = follow ? 2 : 0;
  showTrk();

  // Which network callsign is you: in the sim, the pilot in the feed closest to your sim position
  // (within ~4 nm and 1500 ft, since the feed is up to 15 s old). Once found it sticks while it stays near.
  function findMine() {
    var prev = mineCs, i, p;
    if (manualCs) mineCs = manualCs;
    else if (serverMe && serverMe.obs) mineCs = null;          // vPilot says: observer, so not in the pilot list
    else if (serverMe && serverMe.cs) mineCs = serverMe.cs;    // vPilot says exactly who you are
    else if (!me) mineCs = null;
    else {
      // Observer mode in vPilot (or not connected) means you are not in the pilot list, so nothing should
      // match. Strict limits keep a real pilot near you from being taken for you:
      //   on the ground: within ~0.3 nm and 200 ft;  flying: within ~4 nm, 1500 ft and 40 deg of heading.
      var ground = me.gs < 50;
      var lim = ground ? 0.005 : 0.07, altLim = ground ? 200 : 1500;
      var best = null, bd = lim * lim, cosl = Math.cos(me.lat * Math.PI / 180);
      for (i = 0; i < pilots.length; i++) {
        p = pilots[i];
        var dy = p.lat - me.lat, dx = (p.lon - me.lon) * cosl, d = dx * dx + dy * dy;
        var dh = Math.abs(((p.hdg - me.hdg) % 360 + 540) % 360 - 180);
        var fits = Math.abs(p.alt - me.alt) < altLim && (ground || dh < 40);
        if (p.cs === prev && fits && d < 4 * bd) { best = p; break; }      // keep the current match
        if (fits && d < bd) { bd = d; best = p; }
      }
      mineCs = best ? best.cs : null;
    }
    var found = false;
    for (i = 0; mineCs && i < pilots.length; i++) if (pilots[i].cs === mineCs) { found = true; break; }
    if (!found) mineCs = null;
    if (mineCs !== prev) dirty = true;
  }
  function bindToggle(id, key) {
    var b = el(id);
    b.className = "btn tog ico" + (opts[key] ? " on" : "");
    b.onclick = function () { opts[key] = !opts[key]; b.className = "btn tog ico" + (opts[key] ? " on" : ""); save("radar.opts", opts); dirty = true; };
  }
  bindToggle("tLabels", "labels");
  bindToggle("tAtc", "atc");
  opts.ground = true;          // no GND button any more: planes on the ground show from airport zoom (GROUND_MIN_Z)
  // (1.5.0) the button shows a symbol: the current size is in its tooltip
  function showSize() { el("tSize").title = "Display size: " + (SIZE_LABEL[opts.size] || "AUTO") + " (click to change)"; }
  if (el("tSize")) {
    showSize();
    el("tSize").onclick = function () {
      var i = SIZE_ORDER.indexOf(opts.size);
      opts.size = SIZE_ORDER[(i + 1) % SIZE_ORDER.length];
      save("radar.opts", opts); showSize(); resize();
    };
  }
  el("status").onclick = function () { perf.on = !perf.on; el("perf").className = perf.on ? "" : "hidden"; if (perf.on) showPerf(); };
  if (perf.on) el("perf").className = "";
  // clicking the readout cycles the pan / zoom method: auto -> quick -> full (to compare them in the sim)
  el("perf").onclick = function () {
    quickMode = MODES[(MODES.indexOf(quickMode) + 1) % MODES.length];
    // back to a single canvas on screen, unshifted (the other modes draw straight on the front one)
    var other = front === canvasA ? canvasB : canvasA;
    swap = null; moved = false;
    front.style.transform = ""; front.style.visibility = "visible"; front.style.zIndex = 1;
    other.style.transform = ""; other.style.visibility = "hidden"; other.style.zIndex = 0;
    canvas = front; ctx = ctxOf(front);
    quickOff = false; perf.snapN = 0; perf.snapMs = null; perf.fastMs = null;
    snap.ok = false; dirty = true; showPerf();
  };
  // the readout refreshes on its own while open (fps and mouse rates change without a full redraw)
  setInterval(function () { if (perf.on && !paused) showPerf(); }, 500);

  // benchmark: redraw n times while panning, return average ms per frame (used for the perf test)
  window.radarBench = function (n, z) {
    if (z) view.z = z;
    var t0 = performance.now(), x = view.x;
    for (var i = 0; i < n; i++) { view.x = x + i * 0.0005; draw(); }
    view.x = x; dirty = true;
    return { ms: +((performance.now() - t0) / n).toFixed(2), planes: perf.planes, sectorPts: perf.sectorPts };
  };

  // frame benchmark including the browser's own rendering: n full redraws, one per animation frame,
  // at zoom z centred on lat/lon; result (ms per frame) in window.radarBenchResult. View restored after.
  window.radarBenchFrames = function (n, z, lat, lon) {
    var saved = { x: view.x, y: view.y, z: view.z }, i = 0, t0 = 0;
    view.z = z; if (lat != null) { view.x = mercX(lon); view.y = mercY(lat); }
    window.radarBenchResult = null;
    function step(ts) {
      if (i === 0) t0 = ts;
      if (i < n) { view.x += 0.0002; draw(); i++; window.requestAnimationFrame(step); return; }
      window.radarBenchResult = { msPerFrame: +((ts - t0) / n).toFixed(1), planes: perf.planes, sectorPts: perf.sectorPts, lastDrawJs: +perf.last.toFixed(1) };
      view.x = saved.x; view.y = saved.y; view.z = saved.z; snap.ok = false; dirty = true;
    }
    window.requestAnimationFrame(step);
  };

  function showPerf() {
    var now = Date.now();
    while (perf.draws.length && perf.draws[0] < now - 10000) perf.draws.shift();
    var mem = (window.performance && performance.memory) ? Math.round(performance.memory.usedJSHeapSize / 1048576) + " MB" : "n/a";
    var ms = function (v) { return v === null ? "-" : v.toFixed(1) + " ms"; };
    var per2s = function (list) { while (list.length && list[0] < now - 2000) list.shift(); return (list.length / 2).toFixed(0); };
    var mode = quickMode === "auto" ? "auto (" + (useQuick() ? "quick" : "full") + ")" : quickMode;
    el("perf").textContent =
      "draw   " + perf.last.toFixed(1) + " ms (avg " + (perf.total / Math.max(1, perf.n)).toFixed(1) + ")\n" +
      "draws  " + perf.draws.length + " in last 10 s\n" +
      "fps    " + per2s(perf.frames) + " drawn / " + per2s(perf.rafs) + " ticks\n" +
      "mouse  " + per2s(perf.moves) + " moves/s\n" +
      "copy   " + ms(perf.snapMs) + "  quick " + ms(perf.fastMs) + "\n" +
      "mode   " + mode + "  (click to change)\n" +
      "planes " + perf.planes + " on screen / " + pilots.length + "\n" +
      "sector pts " + (perf.sectorPts || 0) + "\n" +
      "tiles  " + (perf.tiles || 0) + " cached\n" +
      "JS heap " + mem;
  }

  // ------------------------------------------------------------ own aircraft (in the sim)
  function readSim() {
    if (typeof SimVar === "undefined") return;
    try {
      var lat = SimVar.GetSimVarValue("PLANE LATITUDE", "degree latitude");
      var lon = SimVar.GetSimVarValue("PLANE LONGITUDE", "degree longitude");
      var hdg = SimVar.GetSimVarValue("PLANE HEADING DEGREES TRUE", "degree");
      var alt = SimVar.GetSimVarValue("PLANE ALTITUDE", "feet");
      var gs = SimVar.GetSimVarValue("GROUND VELOCITY", "knots");
      if (typeof lat !== "number" || (lat === 0 && lon === 0)) return;
      var n = { mx: mercX(lon), my: mercY(lat), hdg: hdg, lat: lat, lon: lon, alt: alt, gs: gs || 0 };
      var ws = worldSize();
      if (!me || Math.abs(n.mx - me.mx) * ws > 1 || Math.abs(n.my - me.my) * ws > 1 || Math.abs(n.hdg - me.hdg) > 2) {
        me = n;
        if (!mineCs && pilots.length) findMine();
        trackNow();
        dirty = true;
      }
    } catch (e) { /* not in the sim */ }
  }

  // ------------------------------------------------------------ loop
  // In the sim, everything is scaled with the screen height (1.0 at 1080p, 1.33 at 1440p) so text stays readable.
  function resize() {
    var r = box.getBoundingClientRect();
    var forced = parseFloat((/[?&]ui=([\d.]+)/.exec(qs) || [])[1]);           // ?ui=1.33 to test in a browser
    // (1.6.3) o.scale: the VR window gives its own scale (its text follows the window, not the screen)
    var auto = o.scale ? Math.max(0.7, o.scale()) : IN_SIM ? Math.max(1, (window.innerHeight || 1080) / 1080) : 1;
    UI = forced || (opts.size === "auto" ? auto : SIZES[opts.size]) || auto;
    DPR = (window.devicePixelRatio || 1) * UI;
    W = Math.max(1, Math.round(r.width / UI)); H = Math.max(1, Math.round(r.height / UI));
    var cw = Math.round(r.width * (window.devicePixelRatio || 1)), chh = Math.round(r.height * (window.devicePixelRatio || 1));
    canvasA.width = cw; canvasA.height = chh; canvasB.width = cw; canvasB.height = chh;
    swap = null; canvas = front; ctx = ctxOf(front);      // a resize clears both: the next frame redraws the front one
    if (moved) { front.style.transform = ""; moved = false; }
    sprites = {};
    snap.ok = false;                                   // the last frame no longer matches the canvas
    // all panel sizes are in em (radar.css); shrink them if the button column would not fit the window
    var font = Math.round(12 * UI);                    // (1.6.2) whole pixels: sharper text
    el("radar").style.fontSize = font + "px";
    // the buttons (left column, status and detach) keep one size whatever the display size: the 1440p one
    var btnFont = o.scale ? Math.round(12 * auto) : 12 * SIZES["1440p"];
    el("tools").style.fontSize = btnFont + "px";
    el("topright").style.fontSize = btnFont + "px";
    // the map credits too (12 px, the 1440p size); on a narrow (compact) radar a shorter line, in smaller text
    var narrowRadar = r.width < btnFont * 46;
    el("radar").classList.toggle("narrow", narrowRadar);
    el("credit").style.fontSize = Math.round(btnFont * (narrowRadar ? 0.62 : 0.75)) + "px";
    var need = el("tools").offsetTop + el("tools").offsetHeight, avail = r.height - 4;
    if (need > avail && avail > 40) {                    // a small window: shrink the button column to fit
      btnFont = Math.max(6, Math.floor(btnFont * avail / need));
      el("tools").style.fontSize = btnFont + "px";
      el("topright").style.fontSize = btnFont + "px";
    }
    // departures / arrivals: the same size (and height) as the pilot count box (0.92 of the button size)
    el("traf").style.fontSize = Math.round(btnFont * 0.92) + "px";
    // the info window starts just right of the button column (its text is smaller than the buttons')
    el("card").style.left = (el("tools").offsetLeft + el("tools").offsetWidth + Math.round(btnFont * 0.6)) + "px";
    lastSize = r.width + "x" + r.height;
    dirty = true;
  }
  var lastSize = "";
  window.addEventListener("resize", resize);
  var snap = { cv: null, x: 0, y: 0, z: 0, ok: false, fast: false, view: false };
  resize();
  // the sim does not always send a resize event when the panel window is resized: check the size ourselves
  setInterval(function () {
    if (paused) return;
    var r = box.getBoundingClientRect();
    if (r.width > 0 && r.height > 0 && r.width + "x" + r.height !== lastSize) resize();
  }, 300);

  // ------------------------------------------------------------ pause while closed / hidden
  // Nothing is polled, read or drawn while the panel is closed (MSFS panelInactive), the browser tab is
  // hidden, or the panel has no size. The companion stops downloading too once nobody asks for data.
  var paused = false, panelActive = true, rafOn = false;
  var ui = document.querySelector("ingame-ui");
  // Detach / dock button: Clearway moves the radar between its card and a separate window
  if (o.onDetach) {
    el("detach").className = "";
    el("detach").onclick = function () { o.onDetach(); };
  }
  // read only, for the scripted demo (tools/demo_anim): where each staffed airport's controller badges are on screen
  // right now, so a click can land on them exactly
  window.ClearwayRadar.badgeTargets = function () {
    var r = box.getBoundingClientRect(), out = [];
    for (var i = 0; i < badgeHits.length; i++) {
      var b = badgeHits[i], m = b[5];
      if (m) out.push({ icao: b[4].icao, n: (b[4].c || []).length, x: r.left + m.x * UI, y: r.top + m.y * UI });
    }
    return out;
  };
  // the same for the aircraft on screen (airborne ones), with their altitude
  window.ClearwayRadar.planeTargets = function () {
    var r = box.getBoundingClientRect(), out = [];
    for (var i = 0; i < hits.length; i++) {
      var p = hits[i];
      if (p.gs >= 50) out.push({ cs: p.cs, alt: p.alt, x: r.left + p.x * UI, y: r.top + p.y * UI });
    }
    return out;
  };
  // Expand button: Clearway switches the radar between its compact size and the big one (card or window)
  if (o.onExpand) {
    el("expand").className = "";
    el("expand").onclick = function () { o.onExpand(); };
  }
  if (ui) {
    ui.addEventListener("panelActive", function () { panelActive = true; checkVisible(); });
    ui.addEventListener("panelInactive", function () { panelActive = false; checkVisible(); });
  }
  document.addEventListener("visibilitychange", function () { checkVisible(); });
  function isVisible() {
    if (!panelActive || document.hidden) return false;
    var r = box.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function checkVisible() {
    var v = isVisible();
    if (v === !paused) return;
    paused = !v;
    if (paused) getJSON("/bye", function () {});     // tell the companion to stop downloading now
    if (!paused) {
      resize();
      pollTraffic(); pollAtc();
      setTimeout(pollTraffic, 3000);      // the companion may have been idle: fresh data follows shortly
      readSim();
      startFrames();
    }
  }
  function startFrames() { if (!rafOn) { rafOn = true; window.requestAnimationFrame(frame); } }
  function nowMs() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function ema(prev, v) { return prev === null ? v : prev * 0.8 + v * 0.2; }
  function stamp(list) { var t = Date.now(); list.push(t); while (list.length && list[0] < t - 2000) list.shift(); }
  function frame() {
    if (paused) { rafOn = false; return; }
    // schedule the next frame first: an error while drawing must never stop the loop
    // (that is what froze the map after a resize: the loop died and nothing redrew any more)
    window.requestAnimationFrame(frame);
    stamp(perf.rafs);
    try {
      if (swap && --swap.ticks <= 0) doSwap();
      var t0 = nowMs();
      if (dirty) {
        if (interacting() && quickMode === "move" && snap.view) { movePan(); perf.fastMs = ema(perf.fastMs, nowMs() - t0); }
        else if (interacting() && quickMode !== "move" && snap.ok && useQuick()) { drawFast(); perf.fastMs = ema(perf.fastMs, nowMs() - t0); }
        else fullFrame();
        stamp(perf.frames);
      } else if (snap.fast && !interacting()) {
        fullFrame();                        // interaction over: one full redraw at the final position
        stamp(perf.frames);
      }
    } catch (e) {
      snap.ok = false; dirty = true;
      if (window.console) console.error("radar draw failed", e);
    }
  }
  // A full redraw, then (in quick mode) a copy of it for fast panning. In MSFS 2024 that canvas-to-canvas copy
  // can cost far more than the redraw itself, so it is timed too and only made while the quick mode pays off.
  function fullFrame() {
    if (quickMode === "move") return moveFrame();
    canvas = front; ctx = ctxOf(front);                         // the other modes draw straight on screen
    draw();
    perf.fullMs = ema(perf.fullMs, perf.last);
    if (moved) { front.style.transform = ""; moved = false; }   // same frame as the redraw: no flash
    snap.x = view.x; snap.y = view.y; snap.z = view.z; snap.view = true;
    if (quickMode === "full" || (quickMode === "auto" && quickOff)) { snap.ok = false; snap.fast = false; return; }
    var t = nowMs();
    takeSnapshot();
    perf.snapMs = ema(perf.snapMs, nowMs() - t);
    perf.snapN++;
    // auto: after a few samples, drop the quick mode when the copy + quick frame cost more than a full redraw
    if (quickMode === "auto" && perf.snapN >= 3 && perf.snapMs > perf.fullMs + 2) quickOff = true;
  }
  // How a drag / zoom is shown until the full redraw when it stops:
  //  "move" (default): the canvas element itself is shifted and scaled with a CSS transform, nothing is repainted.
  //     In MSFS 2024 repainting the canvas every frame lags behind the mouse even though the drawing is fast,
  //     while moving an element is as smooth as dragging Clearway's icon.
  //  "auto": quick canvas copy unless measured slower; "quick" / "full": forced. Click the readout to cycle.
  var quickMode = "move", quickOff = false, moved = false;
  var MODES = ["move", "auto", "quick", "full"];
  function movePan() {
    dirty = false;
    var ws = worldSize(), s = Math.pow(2, view.z - snap.z);
    var dx = wrapDx(snap.x - view.x) * ws + W / 2 - (W / 2) * s;
    var dy = (snap.y - view.y) * ws + H / 2 - (H / 2) * s;
    front.style.transformOrigin = "0 0";
    front.style.transform = "translate(" + (dx * UI).toFixed(1) + "px," + (dy * UI).toFixed(1) + "px) scale(" + s.toFixed(4) + ")";
    moved = true;
    snap.fast = true;
    prefetchTiles();
  }

  // Double buffering for "move": the new frame is drawn on the hidden canvas underneath, at the current view and
  // without any transform. SWAP_TICKS frames later (time for the sim to put it on screen) it becomes the front one
  // and the old one, still shifted, goes behind. Bringing in a canvas the sim has already shown is instant, so the
  // map never jumps back to where the drag started while the new picture is on its way.
  var SWAP_TICKS = IN_SIM ? 3 : 1;
  var swap = null;
  function moveFrame() {
    if (swap) { dirty = true; return; }               // one redraw on its way: the next one waits for the swap
    var back = front === canvasA ? canvasB : canvasA;
    back.style.transform = "";
    back.style.visibility = "visible";
    canvas = back; ctx = ctxOf(back);
    draw();
    canvas = front; ctx = ctxOf(front);
    perf.fullMs = ema(perf.fullMs, perf.last);
    swap = { ticks: SWAP_TICKS, cv: back, x: view.x, y: view.y, z: view.z };
    snap.fast = false; snap.ok = false;
  }
  function doSwap() {
    var old = front, s = swap;
    swap = null;
    s.cv.style.zIndex = 1; old.style.zIndex = 0;
    front = s.cv;
    snap.x = s.x; snap.y = s.y; snap.z = s.z; snap.view = true;
    old.style.transform = ""; old.style.visibility = "hidden";
    moved = false;
    canvas = front; ctx = ctxOf(front);
    // the view moved on while the frame was on its way: shift the new front to match right away
    if (s.x !== view.x || s.y !== view.y || s.z !== view.z) { movePan(); dirty = true; }
  }
  function useQuick() {
    if (quickMode === "full") return false;
    if (quickMode === "quick") return true;
    return !quickOff && !(perf.fastMs !== null && perf.fullMs !== null && perf.fastMs > perf.fullMs);
  }

  // ------------------------------------------------------------ fast pan / zoom
  // While you drag or scroll, the last full frame is moved / scaled (one draw call) instead of
  // redrawing every sector, plane and label; the full redraw happens when you stop.
  var wheelAt = 0;
  // a drag counts as "in progress" only while the mouse keeps moving: a release the sim never reported
  // can no longer leave the map stuck in the fast mode
  // the wheel counts as zooming for 300 ms after each step in "move" mode (180 ms otherwise), so a slow scroll is
  // one smooth zoom instead of a redraw between every notch (that was the jitter in MSFS 2024)
  function interacting() { return (drag && drag.moved && Date.now() - drag.lastMove < 300) || Date.now() - wheelAt < (quickMode === "move" ? 300 : 180); }
  function takeSnapshot() {
    try {
      if (!canvas.width || !canvas.height) { snap.ok = false; return; }
      if (!snap.cv) snap.cv = document.createElement("canvas");
      if (snap.cv.width !== canvas.width || snap.cv.height !== canvas.height) {
        snap.cv.width = canvas.width; snap.cv.height = canvas.height;
      }
      var c2 = snap.cv.getContext("2d");
      c2.setTransform(1, 0, 0, 1, 0, 0);
      c2.drawImage(canvas, 0, 0);
      snap.x = view.x; snap.y = view.y; snap.z = view.z; snap.ok = true; snap.fast = false;
    } catch (e) { snap.ok = false; }
  }
  function drawFast() {
    dirty = false;
    var ws = worldSize(), s = Math.pow(2, view.z - snap.z);
    var dx = wrapDx(snap.x - view.x) * ws + W / 2 - (W / 2) * s;
    var dy = (snap.y - view.y) * ws + H / 2 - (H / 2) * s;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = "#0b0e13";
    ctx.fillRect(0, 0, W, H);
    ctx.drawImage(snap.cv, dx, dy, W * s, H * s);
    snap.fast = true;
  }

  el("ringbtn").onclick = function () { ringMenuOpen = !ringMenuOpen; ringMsg = ""; ringUi(); };
  paused = !isVisible();
  if (!paused) { pollTraffic(); pollAtc(); pollRings(); startFrames(); }
  setInterval(function () { if (!paused) { pollTraffic(); pollAtc(); pollRings(); } }, POLL_MS);
  setInterval(function () { if (!paused) updateStatus(); }, 5000);
  setInterval(function () { if (!paused) readSim(); }, 1000);
  setInterval(checkVisible, 1000);
  // heartbeat: the companion pauses its downloads 10 s after the last one (e.g. the sim closed the panel
  // without the panel getting a chance to say goodbye)
  setInterval(function () { if (!paused) getJSON("/ping", function () {}); }, 4000);
  }

  // The radar's markup (all ids rd-*). mount() builds it inside o.container; Clearway can later move the
  // #rd-radar element between its card and the detached window (listeners move with it).
  var MARKUP =
    '<canvas id="rd-map"></canvas><canvas id="rd-map2"></canvas>' +
    '<div id="rd-tools">' +
      // (1.5.0) small square buttons with symbols instead of text (zoom, my aircraft, labels, ATC, display size)
      '<div id="rd-zin" class="btn ico" title="Zoom in"><svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></div>' +
      '<div id="rd-zout" class="btn ico" title="Zoom out"><svg viewBox="0 0 24 24"><path d="M5 12h14"/></svg></div>' +
      // (1.5.3) a plane (the old crosshair looked too much like the range rings' circle): outlined, filled while tracking
      '<div id="rd-me" class="btn tog target" title="Centre on my aircraft (click again to keep tracking it)">' +
        '<svg viewBox="0 0 24 24"><path class="dot" d="M12 2.5c.8 0 1.4.9 1.4 2v5.2l7.1 4.2v2l-7.1-2.1v4.1l2.2 1.6v1.7L12 20.4l-3.6.8v-1.7l2.2-1.6v-4.1l-7.1 2.1v-2l7.1-4.2V4.5c0-1.1.6-2 1.4-2z"/></svg></div>' +
      '<span class="sep"></span>' +
      // labels: a tag with two text lines; ATC: a control tower; display size: a big and a small A
      '<div id="rd-tLabels" class="btn tog ico on" title="Aircraft labels"><svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2"/><path d="M7 10.5h10M7 14h6"/></svg></div>' +
      '<div id="rd-tAtc" class="btn tog ico on" title="Controllers and sectors"><svg viewBox="0 0 24 24"><path d="M8 8h8l-1.2 4H9.2zM10 12l-1.5 9M14 12l1.5 9M12 8V4.5M9.5 4.5h5"/></svg></div>' +
      '<span class="sep"></span>' +
      '<div id="rd-tSize" class="btn tog ico on" title="Display size"><svg viewBox="0 0 24 24"><path d="M3 20l5-14 5 14M5 15h6M14 20l3.5-9 3.5 9M15.3 17h4.4"/></svg></div>' +
    '</div>' +
    '<div id="rd-topright">' +
      // (1.5.0) the data readout (pilots | ATC | age) became a small icon: hover it to read it (click: perf readout)
      '<div id="rd-data" class="rdbtn"><svg viewBox="0 0 20 20"><path d="M4 16V10M10 16V4M16 16V8"/></svg>' +
        '<div id="rd-status">connecting...</div></div>' +
      // range rings: the menu (up to 5 rings, any airport, 1-1500 nm); green while rings are shown
      '<div id="rd-ringbtn" class="rdbtn" title="Range rings"><svg viewBox="0 0 24 24">' +      // (1.6.0) range arcs, like a navigation display (it was a circle)
        '<path d="M2.5 13a9.5 9.5 0 0 1 19 0M7 14.5a5 5 0 0 1 10 0"/><path class="c" d="M12 14.5l2.8 6.5h-5.6z"/></svg></div>' +
      '<div id="rd-expand" class="hidden" title="Bigger radar">' +
        '<svg class="ex" viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7"/></svg>' +     // arrows out
        '<svg class="sh" viewBox="0 0 24 24"><path d="M20 4l-6 6M14 4v6h6M4 20l6-6M10 20v-6H4"/></svg></div>' +   // arrows in
      '<div id="rd-detach" class="hidden" title="Open the radar in its own window"><i class="box"></i><i class="out"></i></div>' +
    '</div>' +
    '<div id="rd-ringmenu" class="hidden"></div>' +
    '<div id="rd-card" class="hidden"></div>' +
    '<div id="rd-traf" class="hidden">' +
      '<div id="rd-tDep" class="tc dep" title="Departures: show their routes"><span id="rd-tDepN">0</span><i>DEP</i></div>' +
      '<div id="rd-tArr" class="tc arr" title="Arrivals: show their routes"><span id="rd-tArrN">0</span><i>ARR</i></div>' +
    '</div>' +
    '<div id="rd-perf" class="hidden"></div>' +
    '<div id="rd-credit"><span class="full">Map (c) Esri, HERE, Garmin, (c) OpenStreetMap contributors | VATGlasses CC BY-NC-SA | VATSpy CC BY-SA</span>' +
      '<span class="short">(c) Esri, HERE, Garmin, OpenStreetMap | VATGlasses | VATSpy</span></div>';

  // Clearway mounts the radar once its panel is ready; the browser test page calls mount() itself.
  var started = false;
  window.ClearwayRadar = {
    badgeTargets: function () { return []; },   // replaced once the radar runs (start)
    planeTargets: function () { return []; },
    mount: function (o) {
      if (started) return;
      started = true;
      o = o || {};
      var root = document.createElement("div");
      root.id = "rd-radar";
      root.innerHTML = MARKUP;
      (o.container || document.body).appendChild(root);
      start(o);
    }
  };
})();
