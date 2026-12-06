// Afterglow mission engine: an eight-mission chain (the last one by helicopter) that ends on the Hotel 04 rooftop finale.
// Self-contained: owns its HUD (src/hud.js), its NPC drivers and its step machine. main.js supplies a
// small `api` (see MISSIONS_INTEGRATION.md) and calls engine.update(dt) every frame.
//
// Coordinates: x east, z south→north is +z inland (water is z < -52). Car heading h means
// forward = (cos h, -sin h), matching vehiclePhysics.js. State shape: {x, z, heading, vx, vz}.

import { STORY, fillAll } from './story.js';
import { createHud } from './hud.js';

// ------------------------------------------------------------------------------------------------
// Map data (tweak here if the city layout changes)
// ------------------------------------------------------------------------------------------------
export const CORNICHE_Z = -44.4;
export const ROADS = { roadsX: [-110, -55, 0, 55, 110], roadsZ: [-30, 35, 100, 165], cornicheZ: CORNICHE_Z, edgeX: 180 };
const CZ = CORNICHE_Z;

export const PLACES = {
  start:        { x: -63.5, z: -45.9, heading: 0 },               // Christelle beside the Marina GT
  paloma:       { x: 27.5, z: -30, r: 7 },                         // Paloma Café kerb (block 27.5, 2.5)
  clockTower:   { x: 0, z: 30, r: 9 },                             // Clock Tower Square (x=0 / z=35 crossing)
  raceStart:    { x: -160, z: CZ, heading: 0, r: 9 },              // start line, west end of the Corniche
  maree:        { x: -27.5, z: -30, r: 7 },                        // Maison Marée bakery (block -27.5, 2.5)
  souk:         { x: -55, z: 70, r: 10 },                          // Souk al-Zahr (block -82.5, 67.5), x=-55 road
  hotelService: { x: 110, z: 2.5, r: 8 },                          // Hotel 04 service door (east side)
  lantern:      { x: 172, z: CZ, r: 9 },                           // Lantern Point, east end of the Corniche
  hotelFront:   { x: 82.5, z: -30, r: 8 },                         // Hotel 04 entrance (fallback finale trigger)
  marina:       { x: -80, z: CZ, r: 16 },                          // the marina, beside the pier (pierX -81)
  heliHover:    { x: 178, y: 10.5, z: -44.4 },   // hovers low over the open road just ahead of her: in view, no palms in the way                         // gold helicopter hovers over the water off Lantern Point
  roofPad:      { x: 82.5, z: 2.5, r: 10 },                        // Hotel 04 roof (landing is detected by heli.js)
};

// Road-grid polylines (every leg is axis-aligned and sits on a road; checked by the test).
export const PATHS = {
  race: [[-160, CZ], [110, CZ], [110, 165], [0, 165], [0, 30]],
  tail: [[12, -30], [0, -30], [0, CZ], [110, CZ], [110, 100], [-55, 100], [-55, 74]],   // starts ~40 m east of the bakery
  chase: [[-55, 100], [-110, 100], [-110, 165], [55, 165], [55, 35], [-55, 35]],   // loops
  marcoArrives: [[34, 35], [10, 35]],
};

const SOUK_CREW = [[-61, 62], [-49, 68], [-63, 76], [-48, 80], [-60, 86], [-66, 69]];
const RIVAL_DEF = { name: 'SATIN', kind: 'sport', model: 'car040', color: 0xc9ccd8, opts: { underglow: 0x8fa6ff } };

// ------------------------------------------------------------------------------------------------
// Helpers
// ------------------------------------------------------------------------------------------------
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const P = p => (Array.isArray(p) ? { x: p[0], z: p[1] } : { x: p.x, z: p.z });
export const headingTo = (dx, dz) => Math.atan2(-dz, dx);
const smooth = t => t * t * (3 - 2 * t);
const speedOf = st => Math.hypot(st.vx || 0, st.vz || 0);

// Road graph over the grid (intersections + Corniche), with shortest-path routing.
export function buildRoadGraph(roads = ROADS) {
  const nodes = new Map();
  const key = (x, z) => x + ',' + z;
  const node = (x, z) => { const k = key(x, z); if (!nodes.has(k)) nodes.set(k, { x, z, adj: new Set() }); return nodes.get(k); };
  const link = (a, b) => { a.adj.add(key(b.x, b.z)); b.adj.add(key(a.x, a.z)); };
  const xsLine = [-roads.edgeX, ...roads.roadsX, roads.edgeX];
  for (const z of [...roads.roadsZ, roads.cornicheZ]) for (let i = 1; i < xsLine.length; i++) link(node(xsLine[i - 1], z), node(xsLine[i], z));
  for (const x of roads.roadsX) { const zs = [roads.cornicheZ, ...roads.roadsZ]; for (let i = 1; i < zs.length; i++) link(node(x, zs[i - 1]), node(x, zs[i])); }
  function nearest(p) { let best = null, bd = Infinity; for (const n of nodes.values()) { const d = dist(n, p); if (d < bd) { bd = d; best = n; } } return best; }
  function path(from, to) {
    const a = nearest(from), b = nearest(to);
    const D = new Map([[key(a.x, a.z), 0]]), prev = new Map(), open = new Set([key(a.x, a.z)]);
    while (open.size) {
      let k = null, kd = Infinity; for (const o of open) if (D.get(o) < kd) { kd = D.get(o); k = o; }
      open.delete(k); if (k === key(b.x, b.z)) break;
      const n = nodes.get(k);
      for (const m of n.adj) { const nd = kd + dist(n, nodes.get(m)); if (nd < (D.get(m) ?? Infinity)) { D.set(m, nd); prev.set(m, k); open.add(m); } }
    }
    const out = []; let k = key(b.x, b.z);
    while (k) { const n = nodes.get(k); out.unshift([n.x, n.z]); k = prev.get(k); }
    return out;
  }
  return { nodes, nearest, path };
}

// Kinematic road-following driver for NPC cars. Mutates car.state (replaces the object each step).
export function createRoadDriver(car, points, o = {}) {
  // o.isBlocked(x, z, r) → bool (static world), o.avoid() → [{x, z}] (other cars to steer around / brake for)
  const opt = { speed: 16, accel: 7, brake: 16, turnRate: 2.4, reach: 4, cornerSpeed: 0.5, loop: false, delay: 0, ...o };
  const pts = points.map(P);
  const n = pts.length;
  const seg = i => dist(pts[(i - 1 + n) % n], pts[i]);
  const cum = [0]; for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + seg(i);
  const total = cum[n - 1] + (opt.loop ? dist(pts[n - 1], pts[0]) : 0);
  let idx = dist(car.state, pts[0]) > opt.reach ? 0 : Math.min(1, n - 1);
  let laps = 0, speed = speedOf(car.state);
  const d = {
    done: false, stopped: false, blocked: false, speedScale: 1, delay: opt.delay, opt, points: pts, total,
    get index() { return idx; },
    get speed() { return speed; },
    stop() { d.stopped = true; },
    progress() {
      const s = car.state;
      if (idx === 0 && laps === 0) return -dist(s, pts[0]);
      if (d.done) return total;
      const a = pts[(idx - 1 + n) % n], b = pts[idx];
      const L = dist(a, b) || 1;
      const t = ((s.x - a.x) * (b.x - a.x) + (s.z - a.z) * (b.z - a.z)) / L;
      const base = idx === 0 ? cum[n - 1] : cum[idx - 1];
      return laps * total + base + clamp(t, 0, L);
    },
    update(dt) {
      const s = car.state;
      if (d.delay > 0) { d.delay -= dt; return; }
      let target = null, next = null;
      if (!d.done && !d.stopped) {
        for (let g = 0; g < 4; g++) {
          const t = pts[idx];
          const pv = idx > 0 ? pts[idx - 1] : (opt.loop && laps > 0 ? pts[n - 1] : null);
          const passed = pv && ((t.x - pv.x) * (t.x - s.x) + (t.z - pv.z) * (t.z - s.z)) < 0;
          if (dist(s, t) < opt.reach || passed) {
            idx++;
            if (idx >= n) { if (opt.loop) { idx = 0; laps++; } else { d.done = true; break; } }
          } else break;
        }
        if (!d.done) { target = pts[idx]; next = idx + 1 < n ? pts[idx + 1] : (opt.loop ? pts[0] : null); }
      }
      let heading = s.heading, want = 0;
      let swerve = false;
      if (target) {
        // Obstacles: look ahead along the aim heading; if blocked, try swerving left/right, else brake.
        let aim = headingTo(target.x - s.x, target.z - s.z);
        if (opt.isBlocked || opt.avoid) {
          // look ahead at least the braking distance, but not far past the next waypoint (T-junctions)
          const look = Math.min(Math.max(5, speed * 0.4 + speed * speed / (2 * opt.brake)), dist(s, target) + 6), others = opt.avoid?.() || [];
          const blockedAt = h => {
            for (const k of [0.5, 1]) {
              const lx = s.x + Math.cos(h) * look * k, lz = s.z - Math.sin(h) * look * k;
              if (opt.isBlocked?.(lx, lz, 1.3)) return true;
              for (const o of others) if (Math.hypot(o.x - lx, o.z - lz) < 3.2) return true;
            }
            return false;
          };
          if (blockedAt(aim)) {
            const dh = [0.35, -0.35, 0.7, -0.7].find(x => !blockedAt(aim + x));
            if (dh === undefined) d.blocked = true; else { aim += dh; swerve = true; d.blocked = false; }
          } else d.blocked = false;
        } else d.blocked = false;
        const diff = wrap(aim - s.heading);
        const maxTurn = opt.turnRate * dt * Math.min(1.4, 0.45 + speed / 9);
        heading = s.heading + clamp(diff, -maxTurn, maxTurn);
        want = opt.speed * d.speedScale;
        const corner = opt.speed * opt.cornerSpeed;
        if (next) {
          const a1 = headingTo(target.x - s.x, target.z - s.z), a2 = headingTo(next.x - target.x, next.z - target.z);
          if (Math.abs(wrap(a2 - a1)) > 0.5) want = Math.min(want, corner + dist(s, target) * 0.55);
        }
        if (Math.abs(diff) > 0.6) want = Math.min(want, corner);
        if (swerve) want = Math.min(want, opt.speed * 0.65);
        if (d.blocked) want = 0;
      }
      speed += clamp(want - speed, -opt.brake * dt, opt.accel * dt);
      if (speed < 0.01 && want === 0) speed = 0;
      let vx = Math.cos(heading) * speed, vz = -Math.sin(heading) * speed;
      if (d.push) { vx += d.push.x; vz += d.push.z; const k = Math.exp(-3 * dt); d.push.x *= k; d.push.z *= k; if (Math.hypot(d.push.x, d.push.z) < 0.05) d.push = null; }
      let nx = s.x + vx * dt, nz = s.z + vz * dt;
      if (d.push && opt.isBlocked?.(nx, nz, 1.3)) { nx = s.x; nz = s.z; d.push = null; }
      car.state = { ...s, x: nx, z: nz, heading: heading + (d.spin || 0) * dt, vx, vz };
      if (d.spin) { d.spin *= Math.exp(-4 * dt); if (Math.abs(d.spin) < 0.02) d.spin = 0; }
    },
    /** Rammed: lose most speed, slide away along (px, pz) m/s, with a little spin. */
    knock(px, pz, keep = 0.35) { speed *= keep; d.push = { x: px, z: pz }; d.spin = (Math.random() - 0.5) * 2.4; },
  };
  return d;
}

// Sample a polyline every `step` metres (used for race checkpoints).
export function samplePath(points, step = 70) {
  const pts = points.map(P), out = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], L = dist(a, b), k = Math.max(1, Math.round(L / step));
    for (let j = 1; j <= k; j++) out.push({ x: a.x + (b.x - a.x) * j / k, z: a.z + (b.z - a.z) * j / k });
  }
  return out;
}

// ------------------------------------------------------------------------------------------------
// Rooftop finale director: plays STORY.finale's beats on the HUD. Call tick(ft) every frame of the
// finale (ft = seconds since the fade cleared). Returns what main.js should do with the 3D scene.
// ------------------------------------------------------------------------------------------------
export function createFinaleDirector(S, hud, opts = {}) {
  const F = S.finale;
  const inRoom = !!(F.inRoom && String(F.inRoom).trim());
  const subs = (inRoom ? F.subtitlesInRoom : F.subtitles) || [];
  const ph = F.phone || null;
  const initial = c => (c && c.trim() ? c.trim()[0].toUpperCase() : '?');
  let shown = -1, phoneState = 'none', lastSec = -1;
  return {
    inRoom, subtitles: subs, cardAt: F.cardAt, signAt: F.signAt, signDur: F.signDur, craneAt: F.craneAt,
    reset() { shown = -1; phoneState = 'none'; lastSec = -1; },
    // → { sign: 0..1 neon-sign progress, crane: bool (start wide shot B), card: bool (show the final card), inRoom }
    tick(ft) {
      if (ph) {
        if (phoneState === 'none' && ft >= ph.at) { phoneState = 'ringing'; hud.phone(ph.contact, 'ringing', '', '', initial(ph.contact)); opts.play?.('ring'); }
        if (phoneState === 'ringing' && ft >= ph.talkAt) { phoneState = 'talking'; hud.phone(ph.contact, 'talking', '', '', initial(ph.contact)); }
        if (phoneState === 'talking' && Math.floor(ft) !== lastSec) { lastSec = Math.floor(ft); hud.phone(ph.contact, 'talking', '', '', initial(ph.contact)); }   // tick the call timer
        if (phoneState === 'talking' && ft >= ph.hangUpAt) { phoneState = 'done'; hud.phone(ph.contact, 'hidden'); }
      }
      while (shown + 1 < subs.length && ft >= subs[shown + 1].t) {
        const l = subs[++shown];
        hud.subtitle(l.speaker || '', l.text, (l.hold ?? 3) * 1000, l.big ? 'big' : 'CALLER');
      }
      return { sign: clamp((ft - F.signAt) / (F.signDur || 1), 0, 1), crane: ft >= F.craneAt, card: ft >= F.cardAt, inRoom };
    },
  };
}

// ------------------------------------------------------------------------------------------------
// Engine
// ------------------------------------------------------------------------------------------------
export function createMissionEngine(api, options = {}) {
  const S = fillAll(STORY, api.values || options.values || {});
  const hud = api.hud || createHud();
  const M = S.missions;
  const nameOf = who => (S.cast[who]?.name || who);
  const play = n => api.play?.(n);
  const log = options.log || null;

  const state = {
    phase: 'idle',          // idle | run | failed | passed | done
    mission: -1, missionId: null, step: -1, stepType: null,
    objective: '', target: null, path: null,
    memories: [], retries: 0, lastFail: null, finished: false,
    rival: null, meters: {}, time: 0,
    clock: '6:40 PM',       // in-world time for the top bar: the mission's clock, advancing 1 min per 12 s of play
  };
  let steps = [], cur = null, snap = null, phaseT = 0, blipT = 0, skipReq = false, missionT = 0;
  const toMin = c => { const m = /(\d+):(\d+)\s*(AM|PM)/i.exec(c || ''); if (!m) return null; return (+m[1] % 12 + (/pm/i.test(m[3]) ? 12 : 0)) * 60 + +m[2]; };
  const fmt = n => { const h = Math.floor(n / 60) % 24, mm = n % 60; return ((h + 11) % 12 + 1) + ':' + String(mm).padStart(2, '0') + (h >= 12 ? ' PM' : ' AM'); };
  function clockNow() {
    if (state.finished) return S.finale.caption.time.replace(/^.*·\s*/, '');
    const m = M[Math.max(0, state.mission)], base = toMin(m?.clock), next = toMin(M[state.mission + 1]?.clock) ?? toMin(S.finale.caption.time);
    if (base == null) return state.clock;
    return fmt(Math.min(base + Math.floor(missionT / 12), (next ?? base + 30) - 1));
  }
  const drivers = new Set();
  let rival = null, encounter = null, unregisterTarget = null, heliLanded = false;
  let raceTries = 0;   // each lost race makes Le Habileh a little slower

  // ---------- voice: subtitles + phone lines, played in order ----------
  const voice = { q: [], cur: null, t: 0 };
  let phoneHeld = false;   // true while a call step owns the phone panel
  // phone: contact name to show the line in the phone panel; lines with `phone: true` use their speaker's name.
  function say(lines, phone = null) { for (const l of [].concat(lines || [])) voice.q.push({ ...l, phone: phone || (l.phone === true ? nameOf(l.who) : null) }); }
  // Barks never queue: they play only when nobody is talking (so bumps can't build a backlog).
  function bark(line) { if (line && !voiceBusy()) say([line]); }
  const voiceBusy = () => !!voice.cur || voice.q.length > 0;
  // Shuffle bag: every line plays once before any repeats, and never the same line twice in a row.
  function bag(lines) {
    let pool = [], last = null;
    return () => {
      if (!lines?.length) return null;
      if (!pool.length) { pool = lines.slice(); for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; } if (pool.length > 1 && pool[pool.length - 1] === last) pool.unshift(pool.pop()); }
      return (last = pool.pop());
    };
  }
  function updateVoice(dt) {
    if (voice.cur && (voice.t -= dt) <= 0) {
      const was = voice.cur; voice.cur = null;
      if (was.phone && !(voice.q[0]?.phone === was.phone) && !phoneHeld) hud.phone(was.phone, 'hidden');
    }
    if (!voice.cur && voice.q.length) {
      const l = voice.cur = voice.q.shift();
      voice.t = 1.5 + l.text.length * 0.052;
      if (l.phone) hud.phone(l.phone, 'talking', l.text, nameOf(l.who));
      else hud.subtitle(nameOf(l.who), l.text, voice.t * 1000, l.who);
      log?.push(['say', l.who, l.text]);
    }
  }
  function clearVoice() { if (voice.cur?.phone || voice.q.some(l => l.phone)) hud.phone('', 'hidden'); voice.q.length = 0; voice.cur = null; voice.t = 0; hud.subtitle('', ''); }

  // ---------- world helpers ----------
  const player = () => api.getPlayer();
  const car = () => api.getActiveCar();
  function setTarget(t, label) {
    state.target = t ? { x: t.x, z: t.z, r: t.r ?? 8, label } : null;
    api.setMarker?.(state.target ? { x: t.x, z: t.z, radius: t.r ?? 8, label } : null);
  }
  function objective(text) {
    state.objective = text || '';
    hud.objective(state.objectiveHtml = text ? text.replace(/(Le Habileh|Christelle|Paloma Café|Clock Tower Square|Maison Marée|Hotel 04[^.]*|Lantern Point|the Corniche|the Habileh Crew|the silver car)/g, '<b>$1</b>') : '');
    const m = M[state.mission];
    if (m) api.setMissionPanel?.({ kicker: m.kicker + ' OF ' + M.length, title: m.title, copy: text || '', count: 'MEMORIES ' + state.memories.length + ' / ' + M.length, progress: state.memories.length / M.length });
  }
  function spawnRival(x, z, heading) {
    if (rival) { rival.state = { x, z, heading, vx: 0, vz: 0 }; return rival; }
    rival = api.spawnCar({ ...RIVAL_DEF, x, z, heading });
    rival.state = { x, z, heading, vx: 0, vz: 0 };
    state.rival = rival; return rival;
  }
  function removeRival() { stopDrivers(); if (rival) api.removeCar?.(rival); rival = null; state.rival = null; }
  // NPC drivers brake/swerve for the world (api.isBlocked) and for every player car (incl. the one she drives).
  const carsToAvoid = self => () => (api.cars || []).filter(c => c !== self).map(c => c.state).concat(car() && car() !== self && !(api.cars || []).includes(car()) ? [car().state] : []);
  function drive(c, pts, o) { const d = createRoadDriver(c, pts, { isBlocked: api.isBlocked, avoid: carsToAvoid(c), ...o }); drivers.add(d); return d; }
  function stopDrivers() { drivers.clear(); }
  function freezePlayerCar() { const c = car(); if (c) c.state = { ...c.state, vx: 0, vz: 0 }; }
  function snapshot() {
    const p = player(), c = car();
    return { x: p.x, z: p.z, heading: p.heading, car: c, carState: c ? { ...c.state, vx: 0, vz: 0 } : null };
  }
  function restore(s) {
    if (!s) return;
    if (s.car) api.teleport(s.carState.x, s.carState.z, s.carState.heading, { car: s.car });
    else api.teleport(s.x, s.z, s.heading, {});
  }
  function disposeEncounter() { encounter?.dispose?.(); encounter = null; api.combat?.setArmed?.(false); }
  function untarget() { unregisterTarget?.(); unregisterTarget = null; }

  // ---------- camera ----------
  function cameraShots(shots) {
    let t = 0;
    const total = shots.reduce((a, s) => a + s.dur, 0);
    api.setCameraOverride?.(dt => {
      t = Math.min(total - 1e-3, t + dt);
      let acc = 0, sh = shots[shots.length - 1], k = 1;
      for (const s of shots) { if (t < acc + s.dur) { sh = s; k = (t - acc) / s.dur; break; } acc += s.dur; }
      k = smooth(clamp(k, 0, 1));
      let pos;
      if (sh.orbit) {
        const o = sh.orbit, a = o.a0 + (o.a1 - o.a0) * k;
        pos = [o.cx + Math.cos(a) * o.r, o.h, o.cz + Math.sin(a) * o.r];
      } else pos = sh.from.map((v, i) => v + ((sh.to || sh.from)[i] - v) * k);
      const look = sh.look.map((v, i) => v + ((sh.lookTo || sh.look)[i] - v) * k);
      api.camera?.position.set(...pos); api.camera?.lookAt(...look);
    });
  }
  const orbitAround = (p, r = 11, h = 3.2, a0 = 0.5, a1 = 1.3, dur = 8, lookH = 1.2) => ({ orbit: { cx: p.x, cz: p.z, r, h, a0, a1 }, look: [p.x, lookH, p.z], dur });

  // ---------- step factories ----------
  // Each step: { type, enter(), update(dt) → true when finished, exit() }. Call fail(reason) to retry.
  const step = {
    call: (lines, contact = S.cast.CALLER.name) => {
      let t = 0, talking = false;
      return {
        type: 'call',
        enter() { t = 0; talking = false; hud.phone(contact, 'ringing', '', '', contact === S.cast.CALLER.name ? '?' : undefined); play('ring'); },
        update(dt) {
          t += dt;
          // GTA-style: once answered, the call plays in the phone panel while the mission carries on
          // (she can drive; Enter answers early and advances lines). The panel hides after the last line.
          if (!talking && (t > 2.2 || skipReq)) { skipReq = false; talking = true; hud.phone(contact, 'talking'); say(lines, contact); }
          return talking;
        },
        exit() {},
      };
    },
    sayLines: (lines, minT = 0.5) => {
      let t = 0;
      return { type: 'say', enter() { t = 0; say(lines); }, update(dt) { t += dt; return t > minT && !voiceBusy(); } };
    },
    // A text message, held on its own for `hold` seconds before the flow moves on (reasons get ~5 s alone).
    text: (msg, hold = 5) => { let t = 0; return { type: 'text', enter() { t = 0; if (msg) { api.message?.(msg.text, msg.title); play('chime'); } }, update(dt) { return !msg || (t += dt) >= hold; } }; },
    act: (fn) => ({ type: 'act', enter: fn, update() { return true; } }),
    wait: (sec) => { let t = 0; return { type: 'wait', enter() { t = 0; }, update(dt) { return (t += dt) >= sec; } }; },
    enterCar: (text) => ({
      type: 'enterCar',
      enter() { objective(text); const c = api.cars?.[0]; setTarget(c ? { x: c.state.x, z: c.state.z, r: 3 } : null, 'CAR'); },
      update() { const c = api.cars?.[0]; if (c && state.target) { state.target.x = c.state.x; state.target.z = c.state.z; } return !!car(); },
      exit() { setTarget(null); },
    }),
    exitCar: (text) => ({ type: 'exitCar', enter() { objective(text); }, update() { return !car(); } }),
    goto: ({ place, text, label, stop = true, banter = null, gap = 3.5, first = 4 }) => {
      let t = 0, bi = 0, idle = 0;
      return {
        type: 'goto',
        enter() { t = 0; bi = 0; idle = 0; objective(text); setTarget(place, label); },
        update(dt) {
          t += dt;
          if (banter && bi < banter.length) { if (voiceBusy()) idle = 0; else idle += dt; if (t > first && idle > gap) { say([banter[bi++]]); idle = 0; } }
          const p = player(), c = car();
          const inside = dist(p, place) < (place.r ?? 8);
          if (!inside) { hud.objective(state.objectiveHtml); return false; }
          if (stop && c && speedOf(c.state) > 3) { hud.objective(S.ui.stopHint); return false; }
          return true;
        },
        exit() { setTarget(null); },
      };
    },
    cutscene: ({ lines, shots, minT = 2, events = [], onEnter }) => {
      let t = 0, fired = 0;
      return {
        type: 'cutscene',
        enter() {
          t = 0; fired = 0; freezePlayerCar(); onEnter?.();
          api.setInputLocked?.(true); api.setCinematic?.(true); hud.letterbox(true); hud.objective('');
          cameraShots(typeof shots === 'function' ? shots() : shots);
          say(typeof lines === 'function' ? lines() : lines);
        },
        update(dt) {
          t += dt; freezePlayerCar();
          while (fired < events.length && t >= events[fired].t) events[fired++].fn();
          if (skipReq) { skipReq = false; clearVoice(); while (fired < events.length) events[fired++].fn(); return true; }
          return t > minT && !voiceBusy();
        },
        exit() { api.setCameraOverride?.(null); api.setInputLocked?.(false); api.setCinematic?.(false); hud.letterbox(false); },
      };
    },

    race: (m) => {
      const cps = samplePath(PATHS.race, 70);
      const cum = []; { let a = 0, prev = P(PATHS.race[0]); for (const c of cps) { a += dist(prev, c); cum.push(a); prev = c; } }
      let t, idx, d, barkT, won, stunT, dmg, hitCool; const next = bag(m.barks);
      return {
        type: 'race',
        enter() {
          t = 0; idx = 0; barkT = 0; won = false; stunT = 0; dmg = 0; hitCool = 0; state.path = cps;
          const s = PLACES.raceStart, c = car();
          if (c) api.teleport(s.x, CZ - 2.6, 0, { car: c });
          spawnRival(s.x, CZ + 2.6, 0);
          // slower than before (was 24 m/s) and slower still after each lost attempt
          const top = Math.max(15, 20 - raceTries * 1.5);
          stopDrivers(); d = drive(rival, PATHS.race, { speed: top, accel: 7, turnRate: 2.2, cornerSpeed: 0.3, delay: 3.2 });
          // shooting his car during the race also counts as a hit
          untarget(); unregisterTarget = api.combat?.registerTarget?.({ getPos: () => rival.state, radius: 2.6, onHit: () => { if (hitCool <= 0) { hitCool = 0.6; stunT = Math.max(stunT, 1.2); dmg = Math.min(6, dmg + 0.5); d?.knock?.(0, 0, 0.7); } } }) || null;
          api.setInputLocked?.(true); objective(m.objectives.race);
          setTarget({ ...cps[0], r: 12 }, 'CHECKPOINT 1 / ' + cps.length);
        },
        update(dt) {
          t += dt;
          const cd = m.countdown;
          for (let i = 0; i < cd.length; i++) if (t - dt < i * 0.8 + 0.4 && t >= i * 0.8 + 0.4) { hud.countdown(cd[i], i === cd.length - 1 ? 700 : 750); play(i === cd.length - 1 ? 'go' : 'beep'); }
          if (t < 3.2) { freezePlayerCar(); return false; }
          if (t - dt < 3.2) api.setInputLocked?.(false);
          if (won) return !voiceBusy();
          const p = player();
          if (dist(p, cps[idx]) < 18) {   // generous: cutting a corner still counts
            idx++; play('checkpoint');
            if (idx >= cps.length) { won = true; d.stop(); setTarget(null); hud.meter('race', null); say(m.win); return false; }
            setTarget({ ...cps[idx], r: 12 }, 'CHECKPOINT ' + (idx + 1) + ' / ' + cps.length);
          }
          if (d.done) { raceTries++; fail(m.lose); return false; }
          // ramming Le Habileh: his car takes the hit, gets shoved, and limps for a few seconds; damage keeps him slower
          hitCool -= dt; stunT = Math.max(0, stunT - dt);
          const c = car();
          if (c && rival && hitCool <= 0 && dist(c.state, rival.state) < 5.6) {
            const rel = Math.hypot(c.state.vx - rival.state.vx, c.state.vz - rival.state.vz);
            if (rel > 2.5 || speedOf(c.state) > 7) {
              hitCool = 0.8; dmg = Math.min(6, dmg + 1); stunT = 2.6;
              const dx = rival.state.x - c.state.x, dz = rival.state.z - c.state.z, l = Math.hypot(dx, dz) || 1, k = Math.min(9, 2 + rel * 0.6);
              d.knock(dx / l * k, dz / l * k);
              play('thud'); if (dmg === 1 || dmg === 3 || dmg === 6) api.toast?.(dmg >= 6 ? "Le Habileh's car is smoking!" : dmg >= 3 ? 'Le Habileh is losing speed!' : 'Hit! Le Habileh swerves.');
            }
          }
          const myProg = cum[idx] - dist(p, cps[idx]), gap = d.progress() - myProg;
          // forgiving rubber band: he eases off hard when ahead, barely catches up when behind
          d.speedScale = clamp(1 - gap / 120, 0.55, 1.0) * (1 - dmg * 0.05) * (stunT > 0 ? 0.35 : 1);
          hud.meter('race', { label: 'CHECKPOINTS', text: idx + ' / ' + cps.length + '  ·  ' + (gap > 0 ? '2ND' : '1ST'), value: idx / cps.length });
          if ((barkT += dt) > 9) { barkT = 0; bark(next()); }
          return false;
        },
        exit() { hud.meter('race', null); setTarget(null); api.setInputLocked?.(false); state.path = null; untarget(); },
      };
    },

    tail: (m) => {
      const near = 12, far = 66, max = 90;
      let d, closeT, farT, warned, barkT, t = 0; const next = bag(m.barks);
      const GRACE = 6;   // no spotted/lost checks until the silver car is rolling and she's had time to react
      return {
        type: 'tail',
        enter() {
          closeT = 0; farT = 0; warned = ''; barkT = 0; t = 0;
          spawnRival(PATHS.tail[0][0], PATHS.tail[0][1], Math.PI);
          stopDrivers(); d = drive(rival, PATHS.tail, { speed: 12.5, accel: 4, delay: 2 });
          objective(m.objectives.tail); setTarget(null); state.path = PATHS.tail.map(P);
        },
        update(dt) {
          if (d.done) return true;
          const gap = dist(player(), rival.state);
          if ((t += dt) < GRACE) { hud.meter('tail', { label: m.meter, text: Math.round(gap) + ' m', value: 0, band: [near / max, far / max], mark: gap / max }); return false; }
          closeT = gap < near ? closeT + dt : Math.max(0, closeT - dt * 0.5);
          farT = gap > far ? farT + dt : Math.max(0, farT - dt * 0.5);
          if (gap < near && warned !== 'c') { warned = 'c'; api.toast?.(m.warnClose); play('warn'); }
          else if (gap > far && warned !== 'f') { warned = 'f'; api.toast?.(m.warnFar); play('warn'); }
          else if (gap >= near && gap <= far) warned = '';
          hud.meter('tail', { label: m.meter, text: Math.round(gap) + ' m', value: 0, band: [near / max, far / max], mark: gap / max, warn: gap < near || gap > far });
          if (closeT > 2.5) fail(m.failClose);
          else if (farT > 6) fail(m.failFar);
          if ((barkT += dt) > 9) { barkT = 0; bark(next()); }
          return false;
        },
        exit() { hud.meter('tail', null); state.path = null; },
      };
    },

    combat: (m) => {
      let started, fallback, barkT; const next = bag(m.barks);
      return {
        type: 'combat',
        enter() {
          started = false; fallback = null; barkT = 0; disposeEncounter();
          objective(car() ? m.objectives.exit : m.objectives.fight);
          setTarget(PLACES.souk, 'SOUK AL-ZAHR');
        },
        update(dt) {
          if (car()) { objective(m.objectives.exit); return false; }
          if (!started) {
            started = true; objective(m.objectives.fight); setTarget(null);
            const enemies = SOUK_CREW.map(([x, z], i) => ({ x, z, name: 'CREW ' + (i + 1) }));
            if (api.combat?.spawnEncounter) { encounter = api.combat.spawnEncounter({ x: PLACES.souk.x - 6, z: PLACES.souk.z + 4, enemies }); api.combat.setArmed?.(true); }
            else fallback = enemies.map(e => ({ ...e, down: false }));
            if (fallback) encounter = { remaining: () => fallback.filter(e => !e.down).length, enemies: () => fallback.filter(e => !e.down), dispose() {} };
          }
          if (fallback) { const p = player(); for (const e of fallback) if (!e.down && dist(p, e) < 2.6) { e.down = true; play('hit'); } }
          const left = encounter.remaining();
          state.meters.crew = left;
          hud.meter('crew', { label: m.counter, text: String(left), big: true });
          // Christelle never dies: combat.js handles flinch + regen; there is no health-based fail here.
          if ((barkT += dt) > 5.5) { barkT = 0; bark(next()); }
          return left <= 0;
        },
        exit() { hud.meter('crew', null); api.combat?.setArmed?.(false); },
      };
    },

    chase: (m) => {
      let d, hp, cool, lostT, barkT, hits; const next = bag(m.barks);
      const hit = (dmg) => {
        if (hp <= 0) return; hp = Math.max(0, hp - dmg); play('hit');
        api.toast?.(m.hit[Math.min(m.hit.length - 1, hits++)]);
      };
      return {
        type: 'chase',
        enter() {
          hp = 100; cool = 0; lostT = 0; barkT = 0; hits = 0;
          spawnRival(-55, 86, headingTo(0, 1));
          stopDrivers(); d = drive(rival, PATHS.chase, { speed: 19, accel: 8, loop: true, delay: 0.8, cornerSpeed: 0.5 });
          objective(m.objectives.chase); setTarget(null);
          untarget(); unregisterTarget = api.combat?.registerTarget?.({ getPos: () => rival.state, radius: 2.6, onHit: (dmg = 12) => hit(dmg) }) || null;
        },
        update(dt) {
          const c = car(), gap = dist(player(), rival.state);
          cool -= dt;
          if (c && gap < 4.8 && cool <= 0) {
            const rel = Math.hypot(c.state.vx - rival.state.vx, c.state.vz - rival.state.vz);
            if (rel > 3 || speedOf(c.state) > 8) { hit(22); cool = 0.8; }
          }
          d.speedScale = gap > 90 ? 0.72 : gap < 25 ? 1.06 : 0.92;
          lostT = gap > 170 ? lostT + dt : 0;
          hud.meter('chase', { label: m.meter, text: Math.round(hp) + '%', value: hp / 100, warn: hp < 35 });
          if ((barkT += dt) > 8) { barkT = 0; bark(next()); }
          if (lostT > 8) { fail(m.fail); return false; }
          if (hp <= 0) { d.stop(); return speedOf(rival.state) < 0.5; }
          return false;
        },
        exit() { hud.meter('chase', null); untarget(); },
      };
    },

    delivery: (m) => {
      const LIMIT = 150;
      let time, dmg, prev, barkT; const next = bag(m.barks), nextBump = bag(m.bump);
      return {
        type: 'delivery',
        enter() { time = LIMIT; dmg = 0; prev = car() ? speedOf(car().state) : 0; barkT = 0; state.meters.cake = 100; objective(m.objectives.deliver); setTarget(PLACES.hotelService, 'SERVICE DOOR'); },
        update(dt) {
          const c = car();
          if (c) {
            const sp = speedOf(c.state), dv = prev - sp;
            if (dv > 4) { dmg += Math.min(45, dv * 2.5); play('hit'); bark(nextBump()); }
            prev = sp;
          } else prev = 0;
          time -= dt; state.meters.cake = 100 - dmg; state.meters.time = time;
          hud.meter('cake', { label: m.meter, text: Math.max(0, Math.round(100 - dmg)) + '%', value: 1 - dmg / 100, warn: dmg > 60 });
          const s = Math.max(0, Math.ceil(time));
          hud.meter('time', { label: 'TIME', text: Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'), big: true, warn: time < 20 });
          if (dmg >= 100) { fail(m.failCake); return false; }
          if (time <= 0) { fail(m.failTime); return false; }
          if ((barkT += dt) > 14) { barkT = 0; bark(next()); }
          return dist(player(), PLACES.hotelService) < PLACES.hotelService.r && (!c || speedOf(c.state) < 4);
        },
        exit() { hud.meter('cake', null); hud.meter('time', null); setTarget(null); },
      };
    },

    hold: (m) => {
      let held;
      return {
        type: 'hold',
        enter() { held = 0; objective(m.objectives.hold); setTarget(PLACES.lantern, 'LANTERN POINT'); },
        update(dt) {
          const c = car(), still = !c || speedOf(c.state) < 1.2, inside = dist(player(), PLACES.lantern) < PLACES.lantern.r + 4;
          held = still && inside ? held + dt : Math.max(0, held - dt * 2);
          hud.meter('hold', { label: m.meter, value: held / 1.6, text: '' });
          return held >= 1.6;
        },
        exit() { hud.meter('hold', null); setTarget(null); },
      };
    },

    // Helicopter: board (grapple) → fly → land on the roof. Never fails; heli.js owns the flying.
    heliBoard: (m) => ({
      type: 'heliBoard',
      enter() { objective(m.objectives.grapple); },
      update() {
        const h = api.heli.getPos?.() || api.heli.state || PLACES.heliHover;
        setTarget({ x: h.x, z: h.z, r: 35 }, 'HELICOPTER');
        return !!api.heli.isActive();
      },
      exit() { setTarget(null); },
    }),
    heliFly: (m) => {
      let t = 0, bi = 0, idle = 0;
      return {
        type: 'heliFly',
        enter() { t = 0; bi = 0; idle = 0; heliLanded = false; objective(m.objectives.fly); setTarget(PLACES.roofPad, S.places.hotel + ' · ROOF'); },
        update(dt) {
          t += dt;
          const landed = heliLanded || !!api.heli.state?.landed;
          if (landed) {
            // A quick landing skips the radio/friend lines, but the caller's promise is always heard first.
            const rest = m.flight.slice(bi).filter(l => l.who === 'CALLER'); bi = m.flight.length;
            if (rest.length) { say(rest); }
            return !voiceBusy();
          }
          if (bi < m.flight.length) { if (voiceBusy()) idle = 0; else idle += dt; if (t > 1.5 && idle > 1.5) { say([m.flight[bi++]]); idle = 0; } }
          return false;
        },
        exit() { setTarget(null); },
      };
    },

    finale: () => ({
      type: 'finale',
      enter() {
        const m = M[state.mission]; if (m && !state.memories.includes(memText(m))) state.memories.push(memText(m));   // the 8th memory: the flight itself
        cleanupMission(); hud.clear(); clearVoice(); state.phase = 'done'; state.finished = true; state.clock = clockNow(); play('finale'); api.startFinale();
      },
      update() { return false; },
    }),
  };

  // ---------- mission scripts ----------
  function build(i) {
    const m = M[i];
    const p = () => player();
    switch (m?.id ?? 'finale') {
      case 'call': return [
        step.wait(2.2),
        step.call(m.call),
        step.enterCar(m.objectives.enterCar),
        step.goto({ place: PLACES.paloma, text: m.objectives.pickup, label: S.places.paloma }),
        step.act(() => { api.setPassenger?.(S.cast.FRIEND.name); play('door'); }),
        step.sayLines(m.pickup),
        step.goto({ place: PLACES.clockTower, text: m.objectives.drive, label: S.places.clockTower, banter: m.banter }),
      ];
      case 'race': return [
        step.cutscene({
          lines: m.cutscene, minT: 4,
          onEnter: () => { spawnRival(PATHS.marcoArrives[0][0], PATHS.marcoArrives[0][1], Math.PI); stopDrivers(); drive(rival, PATHS.marcoArrives, { speed: 10, accel: 6 }); },
          shots: () => [orbitAround(p(), 12, 3.4, 0.2, 0.9, 6), { from: [p().x + 6, 2.2, p().z + 9], to: [p().x + 10, 2.4, p().z + 6], look: [12, 1.2, 35], dur: 10 }],
        }),
        step.act(() => { stopDrivers(); if (rival) rival.state = { ...PLACES.raceStart, z: CZ + 2.6, heading: 0, vx: 0, vz: 0 }; }),
        step.goto({ place: PLACES.raceStart, text: m.objectives.toStart, label: 'START LINE', banter: m.toStartBanter, first: 3 }),
        step.race(m),
        step.text(m.afterText, 5),
        step.text(m.afterText2, 3),
      ];
      case 'tail': return [
        step.call(m.call),
        step.goto({ place: PLACES.maree, text: m.objectives.drive, label: S.places.maree }),
        step.cutscene({
          lines: m.cutscene, minT: 3,
          onEnter: () => { spawnRival(PATHS.tail[0][0], PATHS.tail[0][1], Math.PI); },
          shots: () => [orbitAround(PLACES.maree, 13, 3.6, 2.2, 1.4, 7, 1.5), { from: [-40, 3, -20], to: [-34, 3.4, -22], look: [-20, 1, -30], dur: 8 }],
        }),
        step.tail(m),
        step.sayLines(m.arrive),
      ];
      case 'souk': return [
        step.cutscene({
          lines: m.cutscene, minT: 3,
          shots: () => [{ from: [-40, 7, 52], to: [-44, 5, 58], look: [-60, 2, 74], dur: 6 }, orbitAround({ x: -58, z: 74 }, 14, 3, -0.4, 0.5, 8, 1.6)],
        }),
        step.combat(m),
        step.cutscene({
          lines: m.after, minT: 2,
          onEnter: () => { spawnRival(-55, 86, headingTo(0, 1)); },
          shots: () => [orbitAround({ x: -55, z: 84 }, 12, 3, 1.0, 1.8, 9, 1)],
        }),
      ];
      case 'chase': return [
        step.enterCar(m.objectives.enterCar),
        step.call(m.call, S.cast.MARCO.name),
        step.chase(m),
        step.cutscene({ lines: m.caught, minT: 2, shots: () => [orbitAround(rival.state, 9, 2.6, 0.3, 1.4, 10, 1)] }),
        step.act(() => { stopDrivers(); }),
        step.text(m.afterText, 5),
        step.text(m.afterText2, 3),
      ];
      case 'delivery': return [
        step.delivery(m),
        step.cutscene({
          lines: () => [m.arriveTiers.find(a => (state.meters.cake ?? 100) >= a.min) || m.arriveTiers[m.arriveTiers.length - 1], ...m.arrive],
          minT: 2, shots: () => [orbitAround(p(), 10, 3, 2.6, 3.4, 9, 1.4)],
        }),
      ];
      case 'photo': return [
        step.call(m.call),
        step.goto({ place: PLACES.lantern, text: m.objectives.drive, label: S.places.lantern, stop: false }),
        step.hold(m),
        step.cutscene({
          lines: m.photo, minT: m.photoImage ? 7 : 4.5,
          shots: () => [{ from: [p().x - 9, 2.0, p().z + 5], to: [p().x - 6, 1.7, p().z + 3], look: [p().x, 1.3, p().z], dur: 5 }],
          events: [
            { t: 2.4, fn: () => { hud.flash(); play('camera'); hud.polaroid(m.polaroid, m.photoImage ? 7600 : 5200, api.photoURL?.() || ''); } },
            // the in-game shot "develops" into the real photo, if one was provided
            ...(m.photoImage ? [{ t: 4.6, fn: () => hud.polaroid(m.photoCaption, 6000, m.photoImage) }] : []),
          ],
        }),
      ];
      case 'heli': {
        // The helicopter comes to her at Lantern Point (no drive back along the gridlocked Corniche).
        const intro = [step.call(m.call)];
        if (!api.heli) return [...intro, // fallback without heli.js: drive to the hotel entrance
          step.goto({ place: PLACES.hotelFront, text: m.objectives.drive, label: S.places.hotel, stop: false, banter: m.flight, first: 3, gap: 4 }),
          step.finale()];
        return [...intro,
          step.act(() => { const h = PLACES.heliHover; api.heli.spawn(h.x, h.y, h.z); play('heli'); }),
          step.sayLines(m.reveal),
          step.heliBoard(m),
          step.heliFly(m),
          step.finale()];
      }
      default: return [step.finale()];
    }
  }

  // ---------- flow ----------
  function startMission(i) {
    state.mission = i; state.missionId = M[i]?.id ?? 'finale'; state.phase = 'run'; missionT = 0;
    steps = build(i);
    if (M[i]) { hud.titleCard(M[i].kicker, M[i].title, M[i].sub); play('mission'); log?.push(['mission', M[i].kicker, M[i].title]); }
    enterStep(0, true);
  }
  function enterStep(k, fresh) {
    state.step = k; cur = steps[k];
    if (!cur) { passMission(); return; }
    state.stepType = cur.type;
    if (fresh) snap = snapshot();
    cur.enter?.();
  }
  function nextStep() { cur?.exit?.(); enterStep(state.step + 1, true); }
  const memText = m => m.memory.replace('{cake}', String(Math.round(state.meters.cake ?? 100)));
  function passMission() {
    const m = M[state.mission];
    cur = null; state.stepType = null; objective('');
    if (!m) return;
    const mem = memText(m);
    state.memories.push(mem);
    hud.banner('passed', S.ui.passed, mem, S.ui.reward, 4200); play('pass');
    log?.push(['passed', m.kicker, mem]);
    state.phase = 'passed'; phaseT = 5;
  }
  function enterFinaleMode() {
    cur?.exit?.(); cur = null; cleanupMission(); clearVoice(); hud.clear(); hud.phone('', 'hidden'); hud.setFinale(true);
    api.setBlips?.([]); api.setCameraOverride?.(null); api.setInputLocked?.(false);
    if (!state.finished) { state.finished = true; state.phase = 'done'; state.clock = clockNow(); }
  }
  function cleanupMission() { removeRival(); disposeEncounter(); untarget(); hud.clearMeters(); setTarget(null); }
  function fail(reason) {
    if (state.phase !== 'run') return;
    state.phase = 'failed'; state.lastFail = reason; state.retries++; phaseT = 3;
    cur?.exit?.(); clearVoice(); stopDrivers(); hud.clearMeters(); disposeEncounter(); untarget();
    api.setCameraOverride?.(null); api.setInputLocked?.(false); hud.letterbox(false);
    hud.banner('failed', S.ui.failed, reason, '', 2800); play('fail');
    log?.push(['failed', state.missionId, reason]);
  }

  function update(dt) {
    state.time += dt; missionT += dt;
    state.clock = clockNow();
    updateVoice(dt);
    for (const d of drivers) d.update(dt);
    if (state.phase === 'failed') {
      if ((phaseT -= dt) <= 0) { restore(snap); state.phase = 'run'; hud.hideBanner(); api.toast?.(S.ui.retry); cur?.enter?.(); }
    } else if (state.phase === 'passed') {
      if ((phaseT -= dt) <= 0) { cleanupMission(); startMission(state.mission + 1); }
    } else if (state.phase === 'run' && cur) {
      if (cur.update(dt) && state.phase === 'run') nextStep();
    }
    skipReq = false;
    if ((blipT -= dt) <= 0 && api.setBlips) {
      blipT = 0.15;
      const b = [];
      if (state.target) b.push({ x: state.target.x, z: state.target.z, kind: 'objective' });
      if (rival) b.push({ x: rival.state.x, z: rival.state.z, kind: 'rival' });
      for (const e of encounter?.enemies?.() || []) b.push({ x: e.x, z: e.z, kind: 'enemy' });
      api.setBlips(b);
    }
  }

  return {
    state, story: S, hud, PLACES, PATHS,
    start(i = 0) { if (state.phase !== 'idle') return; startMission(i); },
    update,
    skip() { skipReq = true; if (voice.cur) voice.t = 0; },   // Enter: answer a ringing phone / next line / skip cutscene
    // Jump to mission n (1-based, 1..8). For testing / dev menus.
    debugSkipTo(n) {
      cur?.exit?.(); cleanupMission(); clearVoice(); hud.clear(); stopDrivers();
      const i = clamp(n - 1, 0, M.length - 1);
      state.memories = M.slice(0, i).map(memText); state.finished = false; state.retries = 0;
      const poses = [
        [PLACES.start.x, PLACES.start.z, 0, false],
        [PLACES.clockTower.x, PLACES.clockTower.z, headingTo(0, 1), true],
        [0, 38, headingTo(0, -1), true],
        [-55, 64, headingTo(0, 1), true],
        [-60, 60, headingTo(0, 1), 'foot'],
        [-110, 130, headingTo(0, -1), true],
        [104, 2.5, 0, true],
        [150, CZ, 0, true],
        [168, CZ, Math.PI, true],          // mission 8 starts at Lantern Point, under the helicopter
      ][Math.min(i, 7)];
      const c0 = api.cars?.[0];
      if (poses[3] && c0) { api.teleport(poses[0], poses[1], poses[2], { car: c0 }); if (poses[3] === 'foot') api.forceExitCar?.(); }
      else api.teleport(poses[0], poses[1], poses[2], {});
      if (i >= 1) api.setPassenger?.(S.cast.FRIEND.name);
      state.phase = 'run'; startMission(i);
    },
    getTarget() { return state.target; },
    clock() { return state.clock; },
    // Finale: engine.finale.tick(ft) each frame of updateFinale (see createFinaleDirector). The first tick
    // ends whatever mission state is still live (calls, objective, blips), however the finale was reached.
    finale: (() => {
      const dir = createFinaleDirector(S, hud, { play });
      let entered = false;
      return { ...dir,
        tick(ft) { if (!entered) { entered = true; enterFinaleMode(); } return dir.tick(ft); },
        reset() { entered = false; dir.reset(); },
        end() { hud.setFinale(false); hud.phone('', 'hidden'); hud.subtitle('', ''); hud.stats(null); },   // after the card (Keep cruising)
      };
    })(),
    finaleTick(ft) { return this.finale.tick(ft); },
    // End-of-night stats for an optional GTA-style panel: rows from STORY.finale.stats, tokens filled.
    getStats() {
      const v = { memories: state.memories.length, total: M.length, cake: Math.round(state.meters.cake ?? 100), retries: state.retries };
      const fillT = t => t.replace(/\{(\w+)\}/g, (_, k) => (k in v ? String(v[k]) : _));
      return { ...v, title: S.finale.stats?.title, rows: (S.finale.stats?.rows || []).map(([a, b]) => [a, fillT(b)]), memoryList: state.memories.slice(),
        credits: (S.finale.credits || '').split('\n').map(x => x.trim()).filter(Boolean), creditsTitle: S.finale.creditsTitle };
    },
    // Call from heli.js's onLanded (createHeli({ onLanded: () => engine.heliLanded() })).
    heliLanded() { heliLanded = true; },
    get drivers() { return [...drivers]; },
    dispose() { cur?.exit?.(); cleanupMission(); hud.destroy?.(); },
  };
}
