// Stub world + scripted "bot player" for the mission engine. Shared by the headless Node test
// (tests/missions.test.mjs) and the browser HUD page (missions_test.html).

const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const speedOf = s => Math.hypot(s.vx || 0, s.vz || 0);

export function createStubWorld({ hud, heli = true, combat = true } = {}) {
  const W = {
    player: { x: -63.5, z: -45.9, heading: 0 }, active: null, npcs: [], marker: null, blips: [],
    finale: false, locked: false, cinematic: false, camOverride: null, heli: null, passenger: null,
    toasts: [], messages: [], sounds: [], encounter: null, targets: new Set(), panel: null, camMoves: 0,
  };
  const cars = [{ name: 'MARINA GT', state: { x: -60.2, z: -42.6, heading: 0, vx: 0, vz: 0 } }];
  const camera = { position: { set() { W.camMoves++; } }, lookAt() {} };
  const api = {
    camera, cars, hud,
    getPlayer: () => (W.active ? { x: W.active.state.x, z: W.active.state.z, heading: W.active.state.heading, onFoot: false } : { ...W.player, onFoot: true }),
    getActiveCar: () => W.active,
    spawnCar(def) { const c = { ...def, npc: true, state: { x: def.x, z: def.z, heading: def.heading, vx: 0, vz: 0 } }; W.npcs.push(c); return c; },
    removeCar(c) { W.npcs = W.npcs.filter(n => n !== c); },
    forceExitCar() { if (!W.active) return; const s = W.active.state; W.player = { x: s.x + 2.4 * Math.sin(s.heading), z: s.z + 2.4 * Math.cos(s.heading), heading: s.heading }; W.active = null; },
    teleport(x, z, heading, o = {}) {
      if (o.car) { o.car.state = { x, z, heading, vx: 0, vz: 0 }; W.active = o.car; }
      else { if (W.active) W.active.state = { ...W.active.state, vx: 0, vz: 0 }; W.active = null; W.player = { x, z, heading }; }
    },
    setMarker(m) { W.marker = m; },
    setBlips(b) { W.blips = b; },
    setCameraOverride(fn) { W.camOverride = fn; },
    setInputLocked(b) { W.locked = b; },
    setCinematic(b) { W.cinematic = b; },
    setMissionPanel(p) { W.panel = p; },
    setPassenger(n) { W.passenger = n; },
    play(n) { W.sounds.push(n); },
    toast(t) { W.toasts.push(t); },
    message(t, title) { W.messages.push([title, t]); },
    startFinale() { W.finale = true; },
  };
  if (combat) api.combat = {
    setArmed() {},
    spawnEncounter({ x, z, enemies }) {
      const list = enemies.map(e => ({ ...e, down: false }));
      W.encounter = list;
      return { remaining: () => list.filter(e => !e.down).length, enemies: () => list.filter(e => !e.down), dispose() { W.encounter = null; } };
    },
    registerTarget(t) { W.targets.add(t); return () => W.targets.delete(t); },
  };
  if (heli) api.heli = {
    spawn(x, y, z) { W.heli = { x, y, z, active: false, landed: false }; W.heliSpawn = { x, y, z }; },
    isActive: () => !!W.heli?.active,
    getPos: () => W.heli,
    get state() { return W.heli; },
  };
  return { W, api, cars };
}

// Move a car toward a point with limited accel/brake (so the cake meter only sees real bumps).
function driveTo(car, t, dt, vmax = 16, brake = true) {
  const s = car.state, d = dist(s, t);
  const cur = speedOf(s);
  const want = brake ? Math.min(vmax, d * 0.8) : vmax;
  const v = cur + Math.max(-6 * dt * 10, Math.min(8 * dt, want - cur));
  const h = Math.atan2(-(t.z - s.z), t.x - s.x);
  const step = Math.min(d, v * dt);
  const ux = d > 1e-6 ? (t.x - s.x) / d : 0, uz = d > 1e-6 ? (t.z - s.z) / d : 0;
  car.state = { x: s.x + ux * step, z: s.z + uz * step, heading: h, vx: Math.cos(h) * v, vz: -Math.sin(h) * v };
}
function park(car) { car.state = { ...car.state, vx: car.state.vx * 0.5, vz: car.state.vz * 0.5 }; if (speedOf(car.state) < 0.3) car.state = { ...car.state, vx: 0, vz: 0 }; }

// One bot tick: look at engine.state and do whatever the current step needs.
// opts: { failTailOnce, loseRaceOnce, bumpOnce } to exercise the fail → retry path.
export function botTick(engine, world, dt, opts = {}) {
  const { W, api, cars } = world;
  const st = engine.state, type = st.stepType;
  const mem = (botTick.mem ||= new WeakMap()).get(engine) || {};
  botTick.mem.set(engine, mem);
  const needCar = () => { if (!W.active) { const c = cars[0]; c.state = { ...c.state, x: W.player.x, z: W.player.z, vx: 0, vz: 0 }; W.active = c; } return W.active; };
  if (st.phase !== 'run') return;
  switch (type) {
    case 'enterCar': { const c = cars[0]; W.player = { x: c.state.x - 1, z: c.state.z, heading: 0 }; W.active = c; break; }
    case 'goto': case 'hold': {
      const c = needCar(), t = st.target || engine.PLACES.lantern;
      if (dist(c.state, t) > (t.r ?? 8) * 0.4) driveTo(c, t, dt, 22); else park(c);
      break;
    }
    case 'race': {
      if (W.locked) break;
      const c = needCar();
      if (opts.loseRaceOnce && !mem.lostRace) { if (st.retries > (mem.r0 ?? (mem.r0 = st.retries))) mem.lostRace = true; else break; }
      if (st.target) driveTo(c, st.target, dt, 30, false);
      break;
    }
    case 'tail': {
      const c = needCar(), r = st.rival.state;
      if (mem.t0 === undefined) mem.t0 = st.retries;
      if (st.retries > mem.t0) mem.tailFailed = true;
      const back = opts.failTailOnce && !mem.tailFailed ? 6 : 30;
      c.state = { x: r.x - Math.cos(r.heading) * back, z: r.z + Math.sin(r.heading) * back, heading: r.heading, vx: r.vx, vz: r.vz };
      break;
    }
    case 'combat': {
      if (W.active) { api.forceExitCar(); break; }
      mem.ct = (mem.ct || 0) + dt;
      if (mem.ct > 0.7) {
        mem.ct = 0;
        if (W.encounter) { const e = W.encounter.find(e => !e.down); if (e) { W.player = { x: e.x + 8, z: e.z, heading: Math.PI }; e.down = true; } }
        else { const e = W.blips.find(b => b.kind === 'enemy'); if (e) W.player = { x: e.x, z: e.z, heading: 0 }; }
      }
      break;
    }
    case 'chase': {
      const c = needCar(), r = st.rival.state;
      mem.ram = (mem.ram || 0) + dt;
      const ramming = mem.ram > 1.2; if (ramming) mem.ram = 0;
      const back = ramming ? 3 : 12, extra = ramming ? 8 : 0;
      c.state = { x: r.x - Math.cos(r.heading) * back, z: r.z + Math.sin(r.heading) * back, heading: r.heading,
        vx: r.vx + Math.cos(r.heading) * extra, vz: r.vz - Math.sin(r.heading) * extra };
      break;
    }
    case 'delivery': {
      const c = needCar(), t = st.target;
      if (opts.bumpOnce && !mem.bumped && speedOf(c.state) > 10) { mem.bumped = true; c.state = { ...c.state, vx: 0, vz: 0 }; break; }
      if (dist(c.state, t) > 2.5) driveTo(c, t, dt, 16); else park(c);
      break;
    }
    case 'heliBoard': if (W.heli) W.heli.active = true; if (W.active) api.forceExitCar(); break;
    case 'heliFly': {
      const p = engine.PLACES.roofPad, h = W.heli;
      const d = Math.hypot(p.x - h.x, p.z - h.z);
      if (d > 2) { h.x += (p.x - h.x) / d * Math.min(d, 30 * dt); h.z += (p.z - h.z) / d * Math.min(d, 30 * dt); }
      else if (!h.landed) { h.landed = true; engine.heliLanded(); }
      W.player = { x: h.x, z: h.z, heading: 0 };
      break;
    }
    default: break;
  }
}

// Advance the stub world one frame (camera override + engine).
export function worldTick(engine, world, dt) {
  world.W.camOverride?.(dt);
  engine.update(dt);
}
