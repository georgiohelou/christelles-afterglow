// Headless test for src/missions.js: runs the full chain against a stub world with a scripted bot.
// Run: node tests/missions.test.mjs
import assert from 'node:assert/strict';
import { createMissionEngine, createRoadDriver, buildRoadGraph, createFinaleDirector, PATHS, PLACES, ROADS, CORNICHE_Z } from '../src/missions.js';
import { STORY, fillAll, fill } from '../src/story.js';
import { createNullHud } from '../src/hud.js';
import { createStubWorld, botTick, worldTick } from './missionStub.mjs';

let passed = 0;
const test = (name, fn) => { try { fn(); passed++; console.log('  ok  ' + name); } catch (e) { console.log('  FAIL ' + name + '\n       ' + (e.stack || e).toString().split('\n').slice(0, 4).join('\n       ')); process.exitCode = 1; } };
const DT = 1 / 30;

function run({ opts = {}, world = {}, skipTo = 0, maxT = 3600, skipCutscenes = false, values = {} } = {}) {
  const log = []; let t = 0;
  log.push = (...items) => Array.prototype.push.apply(log, items.map(x => Object.assign(x, { t })));   // timestamp every entry
  const w = createStubWorld({ hud: createNullHud(log), ...world });
  const msg = w.api.message; w.api.message = (text, title) => { log.push(['message', title, text]); msg(text, title); };
  const engine = createMissionEngine({ ...w.api, values }, { log });
  if (skipTo) { engine.state.phase = 'idle'; engine.debugSkipTo(skipTo); } else engine.start();
  const perMission = {};
  while (!w.W.finale && t < maxT) {
    if (skipCutscenes && engine.state.stepType === 'cutscene') engine.skip();
    botTick(engine, w, DT, opts); worldTick(engine, w, DT); t += DT;
    const id = engine.state.missionId; perMission[id] = (perMission[id] || 0) + DT;
  }
  return { w, engine, log, t, perMission };
}

console.log('story data');
test('every string fills with no leftover placeholders', () => {
  const S = fillAll(STORY, {});
  const walk = (n, path) => { if (typeof n === 'string') assert.ok(!n.includes('{{'), path); else if (n && typeof n === 'object') for (const k in n) walk(n[k], path + '.' + k); };
  walk(S, 'STORY');
  assert.equal(fill('A {{X: b}} c', { X: 'Z' }), 'A Z c');
  assert.equal(fill('A {{X: b}} c', { X: '  ' }), 'A b c');
});
test('line lengths: titles ≤ 28, objectives ≤ 70, lines ≤ 140, finale subs ≤ 90', () => {
  const S = fillAll(STORY, {});
  for (const m of S.missions) {
    assert.ok(m.title.length <= 28, m.title);
    for (const o of Object.values(m.objectives)) assert.ok(o.length <= 70, o);
    for (const k of Object.keys(m)) if (Array.isArray(m[k])) for (const l of m[k]) if (l.text) assert.ok(l.text.length <= 140, l.text);
  }
  for (const s of S.finale.subtitles) assert.ok(s.text.length <= 90, s.text);
  assert.ok(S.finale.sign.line1.includes('Happy Birthday') && S.finale.sign.line2.includes('Christelle'));
  assert.ok(S.finale.card.sub.length <= 90);
});
test('legacy keys used by current main.js still exist', () => {
  for (const k of ['title', 'opening', 'signals', 'cars', 'finale', 'epilogue', 'epilogueToast', 'epilogueTitle']) assert.ok(STORY[k], k);
  assert.equal(STORY.signals.length, 3);
});

console.log('map + AI');
test('all PATHS legs are axis-aligned and lie on roads', () => {
  const onRoad = (a, b) => (a[0] === b[0] && ROADS.roadsX.includes(a[0])) || (a[1] === b[1] && [...ROADS.roadsZ, CORNICHE_Z].includes(a[1]));
  for (const [name, pts] of Object.entries(PATHS)) {
    const legs = pts.map((p, i) => [pts[i - 1], p]).slice(1);
    if (name === 'chase') legs.push([pts[pts.length - 1], pts[0]]);
    for (const [a, b] of legs) assert.ok(onRoad(a, b), `${name}: ${a} → ${b}`);
  }
});
test('road graph routes between far points along the grid', () => {
  const g = buildRoadGraph();
  const r = g.path({ x: -160, z: CORNICHE_Z }, { x: 110, z: 165 });
  assert.ok(r.length >= 3);
  for (let i = 1; i < r.length; i++) assert.ok(r[i][0] === r[i - 1][0] || r[i][1] === r[i - 1][1]);
});
test('road driver completes the race path and stays on the road', () => {
  const car = { state: { x: -160, z: CORNICHE_Z, heading: 0, vx: 0, vz: 0 } };
  const d = createRoadDriver(car, PATHS.race, { speed: 24, accel: 9, turnRate: 2.6, cornerSpeed: 0.45 });
  let t = 0, worst = 0;
  const pts = PATHS.race;
  const segDist = p => Math.min(...pts.slice(1).map((b, i) => { const a = pts[i]; const ax = a[0], az = a[1], bx = b[0], bz = b[1]; const L2 = (bx - ax) ** 2 + (bz - az) ** 2; const k = Math.max(0, Math.min(1, ((p.x - ax) * (bx - ax) + (p.z - az) * (bz - az)) / L2)); return Math.hypot(p.x - ax - k * (bx - ax), p.z - az - k * (bz - az)); }));
  while (!d.done && t < 120) { d.update(DT); t += DT; worst = Math.max(worst, segDist(car.state)); }
  assert.ok(d.done, 'driver finished');
  assert.ok(t > 25 && t < 60, 'race time ' + t.toFixed(1));
  assert.ok(worst < 6.5, 'max off-path ' + worst.toFixed(2));
  console.log(`       race AI lap ${t.toFixed(1)} s, max off-centre ${worst.toFixed(2)} m`);
});
test('looping driver keeps lapping the chase path', () => {
  const car = { state: { x: -55, z: 86, heading: -Math.PI / 2, vx: 0, vz: 0 } };
  const d = createRoadDriver(car, PATHS.chase, { speed: 19, loop: true });
  for (let i = 0; i < 30 * 90; i++) d.update(DT);
  assert.ok(!d.done && d.progress() > 600, 'progress ' + d.progress().toFixed(0));
});

console.log('full chain');
test('happy path: all 8 missions → helicopter lands → startFinale()', () => {
  const r = run();
  assert.ok(r.w.W.finale, 'finale reached at step ' + r.engine.state.missionId + '/' + r.engine.state.stepType);
  const titles = r.log.filter(l => l[0] === 'mission').map(l => l[1]);
  assert.deepEqual(titles, ['MISSION 1', 'MISSION 2', 'MISSION 3', 'MISSION 4', 'MISSION 5', 'MISSION 6', 'MISSION 7', 'MISSION 8']);
  assert.equal(r.log.filter(l => l[0] === 'passed').length, 7);
  assert.equal(r.engine.state.memories.length, 8);
  assert.equal(r.engine.state.retries, 0);
  assert.ok(r.w.W.camMoves > 100, 'cutscene camera paths drove the camera');
  assert.ok(r.log.some(l => l[0] === 'phone'), 'phone UI used');
  assert.ok(r.w.W.passenger, 'friend picked up');
  console.log('       sim time ' + r.t.toFixed(0) + ' s · per mission ' + Object.entries(r.perMission).map(([k, v]) => k + ' ' + v.toFixed(0)).join(', '));
});
test('fail → instant retry: lose race once, get spotted once, bump the cake once', () => {
  const r = run({ opts: { loseRaceOnce: true, failTailOnce: true, bumpOnce: true } });
  assert.ok(r.w.W.finale);
  const fails = r.log.filter(l => l[0] === 'failed').map(l => l[1]);
  assert.deepEqual(fails, ['race', 'tail']);
  assert.equal(r.engine.state.retries, 2);
  assert.ok(r.log.some(l => l[0] === 'say' && /cake/i.test(l[2]) && l[1] === 'FRIEND'), 'bump bark');
  assert.ok(r.w.W.toasts.some(t => /Retrying/.test(t)));
});
test('skipping cutscenes (Enter) still completes the chain', () => {
  const r = run({ skipCutscenes: true });
  assert.ok(r.w.W.finale);
});
test('no combat.js and no heli.js: fallbacks still reach the finale', () => {
  const r = run({ world: { combat: false, heli: false } });
  assert.ok(r.w.W.finale, 'stuck at ' + r.engine.state.missionId + '/' + r.engine.state.stepType);
});
for (let n = 1; n <= 8; n++) test(`debugSkipTo(${n}) runs through to the finale`, () => {
  const r = run({ skipTo: n });
  assert.ok(r.w.W.finale, 'stuck at ' + r.engine.state.missionId + '/' + r.engine.state.stepType);
  assert.equal(r.engine.state.memories.length, 8);
});
test('there is no health-based fail anywhere (Christelle never dies)', () => {
  const S = fillAll(STORY, {});
  assert.ok(!S.missions.some(m => 'down' in m));
});

console.log('story review patch');
test('M1 call sets up the three things before any reason arrives', () => {
  const r = run();
  const setup = r.log.findIndex(l => l[0] === 'say' && /three things/.test(l[2]));
  const one = r.log.findIndex(l => l[0] === 'message' && /^One:/.test(l[2]));
  assert.ok(setup >= 0 && one > setup);
});
test('reasons are held alone ≥ 5 s: no banner / title card / call / other text on top', () => {
  const r = run();
  for (const re of [/^One:/, /^Two:/]) {
    const i = r.log.findIndex(l => l[0] === 'message' && re.test(l[2]));
    const t0 = r.log[i].t;
    const clash = r.log.find(l => l.t > t0 && l.t < t0 + 4.95 && ['banner', 'titleCard', 'message'].includes(l[0]) || (l[0] === 'phone' && l[2] === 'ringing' && l.t > t0 && l.t < t0 + 4.95));
    assert.ok(!clash, re + ' overlapped by ' + JSON.stringify(clash));
    const passed = r.log.find(l => l[0] === 'banner' && l[1] === 'passed' && l.t > t0);
    assert.ok(passed.t - t0 >= 7.9, 'held ' + (passed.t - t0).toFixed(1));
  }
});
test('barks never repeat back-to-back; bumps don’t queue', () => {
  const r = run({ opts: { bumpOnce: true } });
  const says = r.log.filter(l => l[0] === 'say').map(l => l[2]);
  for (let i = 1; i < says.length; i++) assert.notEqual(says[i], says[i - 1], 'repeat: ' + says[i]);
});
test('Le Habileh phones mid-chase (contact LE HABILEH); Lumen and Gaelle slips are heard', () => {
  const r = run();
  assert.ok(r.log.some(l => l[0] === 'phone' && l[1] === 'LE HABILEH' && l[2] === 'ringing'));
  assert.ok(r.log.some(l => l[0] === 'say' && /separate event/.test(l[2])));
  assert.ok(r.log.some(l => l[0] === 'say' && /Florists/.test(l[2])));
  assert.ok(r.log.some(l => l[0] === 'say' && l[1] === 'LUMEN'));
});
test('Elie’s line depends on the cake; memory shows the cake %', () => {
  const clean = run(), bumped = run({ opts: { bumpOnce: true } });
  assert.ok(clean.log.some(l => l[0] === 'say' && l[1] === 'ELIE' && /Not a crumb/.test(l[2])));
  assert.ok(bumped.log.some(l => l[0] === 'say' && l[1] === 'ELIE' && /surprisingly intact/.test(l[2])));
  assert.ok(clean.engine.state.memories.includes('Delivered the cake, 100% intact'));
  assert.ok(!bumped.engine.state.memories.some(m => m.includes('{cake}')));
});
test('M7 retitled; M8 heli spawns at Lantern Point with no back-drive; flight lines on the phone', () => {
  const r = run();
  assert.ok(r.log.some(l => l[0] === 'mission' && l[2] === 'ONE FOR THE WALL'));
  assert.ok(r.w.W.heliSpawn && r.w.W.heliSpawn.x === PLACES.heliHover.x && PLACES.heliHover.x > 150);
  const heliStart = r.log.find(l => l[0] === 'mission' && l[1] === 'MISSION 8').t;
  assert.ok(!r.log.some(l => l[0] === 'objective' && l.t > heliStart && /marina/i.test(l[1] || '')));
  assert.ok(r.log.some(l => l[0] === 'phone' && l[1] === 'UNKNOWN NUMBER' && l[2] === 'talking' && /I’m there/.test(l[3] || '')), 'caller on phone in flight');
});
test('a real PHOTO develops into the polaroid', () => {
  const r = run({ skipTo: 7, values: { PHOTO: 'assets/us.jpg', PHOTO_CAPTION: 'Us · 2023' } });
  assert.ok(r.log.some(l => l[0] === 'polaroid' && l[1] === 'Us · 2023' && l[3] === 'assets/us.jpg'));
});
test('finale director: caller reveal, REASON_3 alone for 5.5 s, card at 28.5 s', () => {
  const log = []; const S = fillAll(STORY, { SIGNATURE: 'G.' });
  const d = createFinaleDirector(S, createNullHud(log));
  let card = null, sign1 = null;
  for (let ft = 0; ft <= 31; ft += 0.05) { const o = d.tick(ft); if (o.card && card === null) card = ft; if (o.sign >= 1 && sign1 === null) sign1 = ft; }
  assert.ok(log.some(l => l[0] === 'phone' && l[1] === 'G.' && l[2] === 'ringing' && l[5] === 'G'));
  const big = log.find(l => l[0] === 'subtitle' && l[4] === 'big');
  assert.ok(big && /every good night/.test(big[2]) && big[3] === 5500 && big[1] === '');
  assert.ok(card >= 28.4 && card < 28.6 && sign1 >= 27.4 && sign1 < 27.6);
  const subsT = S.finale.subtitles; for (let i = 1; i < subsT.length; i++) assert.ok(subsT[i - 1].t + subsT[i - 1].hold <= subsT[i].t + 1e-6, 'overlap at ' + subsT[i].t);
  const log2 = []; createFinaleDirector(fillAll(STORY, { IN_ROOM: 'yes' }), createNullHud(log2)).tick(30);
  assert.ok(!log2.some(l => l[0] === 'subtitle' && l[4] === 'big'));
});

console.log('gameplay review 1');
test('road driver swerves around / brakes for a parked car and a wall', () => {
  const parked = { x: -100, z: CORNICHE_Z };
  const car = { state: { x: -160, z: CORNICHE_Z, heading: 0, vx: 0, vz: 0 } };
  const d = createRoadDriver(car, PATHS.race, { speed: 24, avoid: () => [parked] });
  let t = 0, minGap = 1e9;
  while (!d.done && t < 120) { d.update(DT); t += DT; minGap = Math.min(minGap, Math.hypot(car.state.x - parked.x, car.state.z - parked.z)); }
  assert.ok(d.done && minGap > 2.4, 'min gap ' + minGap.toFixed(2));
  const wall = { state: { x: -160, z: CORNICHE_Z, heading: 0, vx: 0, vz: 0 } };
  const w = createRoadDriver(wall, PATHS.race, { speed: 24, isBlocked: (x) => x > -120 && x < -110 });
  for (let i = 0; i < 30 * 20; i++) w.update(DT);
  assert.ok(wall.state.x < -110 && w.blocked, 'stopped before a full-width wall at x ' + wall.state.x.toFixed(1));
});
test('tail: rival starts ≥ 35 m from the bakery and a 6 s grace prevents the instant-fail loop', () => {
  assert.ok(Math.hypot(PATHS.tail[0][0] - PLACES.maree.x, PATHS.tail[0][1] - PLACES.maree.z) >= 35);
  const r = run({ skipTo: 3 });
  const tailStart = r.log.find(l => l[0] === 'objective' && /Tail/.test(l[1] || '')).t;
  assert.ok(!r.log.some(l => l[0] === 'failed' && l.t < tailStart + 6));
  assert.ok(r.w.W.finale);
});
test('phone calls are non-blocking and Enter advances lines', () => {
  const log = [];
  const w = createStubWorld({ hud: createNullHud(log) });
  const e = createMissionEngine(w.api, { log });
  e.start();
  let t = 0; while (e.state.stepType !== 'enterCar' && t < 20) { e.update(DT); t += DT; }
  assert.equal(e.state.stepType, 'enterCar', 'enterCar objective live while the caller is still talking');
  const before = log.filter(l => l[0] === 'say').length;
  e.skip(); e.update(DT); e.skip(); e.update(DT);
  assert.ok(log.filter(l => l[0] === 'say').length >= before + 2, 'Enter advanced the phone lines');
});
test('clock: plausible, monotonic, ends at the rooftop time', () => {
  const r = run(); const toMin = c => { const m = /(\d+):(\d+) (AM|PM)/.exec(c); return (+m[1] % 12 + (m[3] === 'PM' ? 12 : 0)) * 60 + +m[2]; };
  assert.equal(r.engine.state.clock, '9:58 PM');
  const S = fillAll(STORY, {}); const cs = S.missions.map(m => toMin(m.clock));
  for (let i = 1; i < cs.length; i++) assert.ok(cs[i] > cs[i - 1]);
  assert.ok(cs[0] === toMin('6:40 PM') && cs[cs.length - 1] < toMin('9:58 PM'));
});
test('M5 copy is ram-focused (no shooting from the car)', () => {
  const S = fillAll(STORY, {});
  assert.ok(!/shoot/i.test(S.missions[4].objectives.chase));
});

console.log('visual review 2');
test('finale first tick ends a live mission (call, objective, blips) and enters finale mode', () => {
  const log = []; const w = createStubWorld({ hud: createNullHud(log) });
  const e = createMissionEngine(w.api, { log });
  e.start(); for (let i = 0; i < 30 * 5; i++) e.update(DT);          // mid mission-1 call
  e.finale.tick(0.1);
  assert.ok(e.state.finished && e.state.phase === 'done');
  assert.ok(log.some(l => l[0] === 'setFinale' && l[1] === true));
  assert.ok(log.some(l => l[0] === 'phone' && l[2] === 'hidden'));
  assert.deepEqual(w.W.blips, []);
  const n = log.filter(l => l[0] === 'say').length; for (let i = 0; i < 30 * 10; i++) e.update(DT);
  assert.equal(log.filter(l => l[0] === 'say').length, n, 'no more call lines after the finale starts');
});

console.log(`\n${passed} passed${process.exitCode ? ', some FAILED' : ''}`);
