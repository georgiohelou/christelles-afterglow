# Wiring the mission engine into main.js

New files: `src/missions.js` (engine and NPC road driver), `src/hud.js` (mission HUD, which injects its own CSS), and `src/story.js` (all the lines, including `STORY.missions`).
Tests: `tests/missions.test.mjs` (headless, `node tests/missions.test.mjs`), `tests/missionStub.mjs` (stub world and bot), `missions_test.html` with `tests/missions_shots.mjs` (Playwright HUD screenshots; run only through `/Users/georgio/.claude/jobs/b22b63a2/tmp/gpu-lock.sh node tests/missions_shots.mjs`).

The engine never touches the DOM outside `#ag-hud` and never imports three. Everything it needs from the game comes through `api`.

## 1. The `api` object

```js
import { createMissionEngine } from './missions.js';

const npcCars = [];                    // AI cars spawned by missions (render + collide, never enterable)
let cameraOverride = null, inputLocked = false, missionBlips = [], missionMarker = null;

const api = {
  camera,                              // THREE.PerspectiveCamera; cutscenes call camera.position.set() and camera.lookAt()
  values: PERSONAL,                    // fills {{KEY: default}} placeholders
  cars,                                // player cars; cars[0] must be the Marina GT
  getPlayer: () => activeCar
    ? { x: activeCar.state.x, z: activeCar.state.z, heading: activeCar.state.heading, onFoot: false }
    : { x: player.x, z: player.z, heading: player.heading, onFoot: true },
  getActiveCar: () => activeCar,       // the car she is driving, or null
  spawnCar(def) {                      // def: { name, kind, model, color, opts, x, z, heading }
    const mesh = makeCarModel(def.kind, def.color, def.opts);      // or makeRealCar(def.model, def.color), async
    scene.add(mesh);
    const c = { ...def, mesh, npc: true, cfg: { ...DEFAULT_VEHICLE }, state: { x: def.x, z: def.z, heading: def.heading, vx: 0, vz: 0 }, wheelSpin: 0 };
    npcCars.push(c); placeCar(c); return c;
  },
  removeCar(c) { scene.remove(c.mesh); npcCars.splice(npcCars.indexOf(c), 1); },
  forceExitCar() { /* same as the "step out" branch of interact(), skipping the speed check */ },
  teleport(x, z, heading, { car } = {}) {
    if (car) { car.state = { x, z, heading, vx: 0, vz: 0 }; placeCar(car); activeCar = car; rig.root.visible = false; player.x = x; player.z = z; }
    else { if (activeCar) { activeCar.state = { ...activeCar.state, vx: 0, vz: 0 }; activeCar = null; rig.root.visible = true; } player.x = x; player.z = z; player.heading = heading; }
  },
  isBlocked: (x, z, r) => blocked(x, z, r),           // optional: NPC drivers brake/swerve for walls and props
                                                       // (player cars are avoided automatically via api.cars + getActiveCar())
  setMarker(m) { missionMarker = m; },                 // {x, z, radius, label} or null: drives the gold beam and #waypoint
  setBlips(b) { missionBlips = b; },                   // [{x, z, kind: 'objective'|'rival'|'enemy'}] for the minimap
  setCameraOverride(fn) { cameraOverride = fn; },      // fn(dt) or null
  setInputLocked(b) { inputLocked = b; },              // ignore WASD/E/G while true (cutscenes, race countdown)
  setCinematic(b) { document.body.classList.toggle('cinematic', b); },  // hides the HUD; hud.js adds its own letterbox
  setMissionPanel(p) {                                 // optional: reuse the existing top-left panel
    $('mission-title').textContent = p.title; $('mission-copy').textContent = p.copy;
    $('mission-count').textContent = p.count; $('mission-progress').style.width = (p.progress * 100) + '%';
    document.querySelector('.mission-kicker').textContent = p.kicker;
  },
  setPassenger(name) {},                               // optional cosmetic (e.g. show a passenger in the car)
  play(name) {},                                       // optional sfx: ring beep go checkpoint pass fail warn hit door camera mission heli finale chime
  toast, message,                                      // the existing functions
  startFinale,                                         // the existing rooftop finale
  combat: combatAdapter,                               // section 3 (optional: without it, the souk uses a walk-into-them fallback)
  heli: heliAdapter,                                   // section 4 (optional: without it, mission 8 ends with a drive to the hotel entrance)
  photoURL: () => renderer.domElement.toDataURL('image/jpeg', 0.8),  // optional: real screenshot in the polaroid (needs preserveDrawingBuffer, or call right after a render)
};
const engine = createMissionEngine(api);
```

## 2. Changes in main.js

1. **Remove the three-signal mission.** Delete or bypass `SIGNAL_POS`, `route`, `MISSION_UI`, `reachMarker()`, the marker-reached check that calls `reachMarker()`, the ambient-line block in `update()` (`stageT`/`ambientIdx`), and the passenger-seat note in `interact()` (`S.opening.seatNote`). `updateMissionUI()` becomes `api.setMissionPanel`.
2. **Start the engine.** In `startGame()`, keep the opening captions (2 lines, done by about 6 s). Remove `toast(S.opening.toast)` and add `engine.start();`. The engine waits 2.2 s, then shows the MISSION 1 title card and rings the phone.
3. **Run it every frame.** In `update(dt)`, in play mode, call `engine.update(dt)` and then `for (const c of npcCars) placeCar(c);`.
4. **Input lock.** When `inputLocked` is true, use zero throttle, steer and walk input, and ignore E/F/G in `keydown`.
5. **Skip.** In `keydown`, if `e.code === 'Enter' && mode === 'play'`, call `engine.skip()`. Enter skips cutscenes and answers ringing calls.
6. **Camera.** At the top of `updateCamera(dt)`, add `if (cameraOverride) { cameraOverride(dt); return; }`.
7. **Marker and waypoint.** Wherever the code reads `route[missionStage]`, read `missionMarker` instead (`{x, z, label}`). This covers the gold beam position, `marker.visible`, `updateWaypoint()` and the dashed minimap line. Remove the old "reached" check, because the engine decides arrival.
8. **Minimap blips.** In `drawMinimap()`, after the cars, draw `missionBlips`: `objective` as a gold dot (#ffde9a), `rival` as silver-blue (#c9d2ff), `enemy` as rose (#ff72c2), 4 px.
9. **Collisions.** Include `npcCars` in `hitsCar` and `carBlocked`, so she can ram Marco. `nearestCar()` and `interact()` must skip cars with `npc: true`, so she can't steal them.
10. **Finale.** `api.startFinale` is the existing `startFinale()`. It already clears `activeCar` and fades. If she arrives by helicopter, also hide or park the heli in `startFinale()`. Main's `S.finale.subtitles` and card already use the new lines from story.js.
11. **Keep cruising.** `endFinaleKeepCruising()` is unchanged. The engine is finished at that point (`engine.state.finished === true`), so stop calling `engine.update` or let it idle.
12. **Dev shortcut (optional).** For example, `?m=5` → `engine.debugSkipTo(5)` after `startGame()`. This teleports her, sets up the friend and memories, and starts mission 5.

## 3. Combat adapter (src/combat.js)

**Remove the old stage-based ambushes** from COMBAT_INTEGRATION.md (`if (ENCOUNTERS && missionStage === 1/2) combat.spawnEncounter(...)`). In the mission chain, the only encounter is the souk fight, which the engine spawns through this adapter. Keep `?noshoot`: if it is set, pass `combat: undefined` and mission 4 uses the walk-into-them fallback.

combat.js has `spawnEncounter(x, z, count, opts)`, which returns an id (or `null` while its models load). Encounters live in `combat.encounters` as `Map<id, {npcs:[{mode, root}]}>`, and an NPC is knocked out when `mode` is `'down'` or `'gone'`. Christelle never dies. The engine has **no** health-based fail: combat.js handles grazes (flinch, vignette, regen) on its own.

```js
const isUp = n => n.mode !== 'down' && n.mode !== 'gone';
const combatTargets = new Set(); let lastShots = 0;
const combatAdapter = {
  setArmed(on) { /* optional: e.g. combat.setEnabled(on) if the gun should only show in missions */ },
  spawnEncounter({ x, z, enemies }) {
    let id = combat.spawnEncounter(x, z, Math.min(6, enemies.length), { radius: 30 });
    const enc = () => (id != null ? combat.encounters.get(id) : null) || (id = [...combat.encounters.keys()].pop(), combat.encounters.get(id));
    return {
      remaining: () => { const e = enc(); return e ? e.npcs.filter(isUp).length : enemies.length; },
      enemies: () => (enc()?.npcs || []).filter(isUp).map(n => ({ x: n.root.position.x, z: n.root.position.z })),
      dispose() {},
    };
  },
  // Mission 5: shooting Marco's tyres. combat.js has no car targets, so check the aim point after each shot.
  registerTarget(t) { combatTargets.add(t); return () => combatTargets.delete(t); },
};
// Per frame, after combat.update(...):
if (combat.state.shots !== lastShots) {
  lastShots = combat.state.shots;
  const pt = combat.state.lastAim?.point;
  for (const t of combatTargets) { const p = t.getPos(); if (pt && Math.hypot(pt.x - p.x, pt.z - p.z) < t.radius + 0.6) t.onHit(12); }
}
```

Ramming works without any of this. The engine detects contact under 4.8 m with a speed difference, at 22 damage per hit with a 0.8 s cooldown, so about 5 good rams stop him.

## 4. Helicopter adapter (src/heli.js)

```js
const heliSys = createHeli({ /* ..., */ onLanded: () => engine.heliLanded() });
const heliAdapter = {
  spawn: (x, y, z) => heliSys.spawn(x, y, z),        // hovering over the water off Lantern Point (PLACES.heliHover = 172, 16, -64)
  isActive: () => heliSys.isActive(),                // true once she has grappled in (G within 35 m)
  getPos: () => heliSys.state,                       // {x, y, z} for the blip and the "HELICOPTER" marker
  get state() { return heliSys.state; },             // engine also accepts state.landed === true
};
// and per frame: heliSys.update(dt)
```

The mission 8 flow is: phone call ("The Corniche is gridlocked… Don't start the car. Look up."). She is already at Lantern Point after mission 7, so there is no drive. Then `heli.spawn()` and Nour's line, then the objective "Grapple up to the helicopter. Press G." with the marker and blip on the heli, then once `isActive()` the objective "Fly across the bay. Land on the Hotel 04 roof." with the marker on `PLACES.roofPad`. Flight lines from Nour and the caller appear in the **phone panel** (she's alone in the heli); DJ Lumen is a radio subtitle. When `onLanded` → `engine.heliLanded()` fires, the caller's line ("…Land on the roof. I'm there.") always plays before `api.startFinale()`, even on a fast landing.

## 5. Engine interface

`createMissionEngine(api, { values?, log? })` returns:

| member | |
|---|---|
| `start(i = 0)` | Begin at mission i. Call once from `startGame()`. |
| `update(dt)` | Call every frame in play mode. |
| `skip()` | Enter key: skip a cutscene or answer the phone. |
| `heliLanded()` | Called from heli.js `onLanded`. |
| `finale` / `finaleTick(ft)` | Rooftop director (section 7). |
| `getStats()` | `{memories, total, cake, retries, title, rows, memoryList, credits, creditsTitle}` for the optional end panel. |
| `debugSkipTo(n)` | n = 1..8. Teleports her, sets the memories and starts mission n. |
| `getTarget()` | `{x, z, r, label}` or null. Same as what `setMarker` received. |
| `state` | `{ phase: idle/run/failed/passed/done, mission, missionId, step, stepType, objective, target, memories[], retries, lastFail, finished, rival }` |
| `drivers` | Active NPC road drivers (debugging). |
| `story` | The filled STORY. |

Exported helpers: `createRoadDriver(car, points, opts)` (kinematic pure-pursuit driver that slows for corners, supports `loop`, `speedScale` for rubber-banding, `progress()` and `stop()`), `buildRoadGraph(ROADS)` (with `.path(from, to)`, a Dijkstra route over the road grid and the Corniche), `samplePath(points, step)`, `headingTo(dx, dz)`, `PLACES`, `PATHS`, `ROADS`, `CORNICHE_Z`.
If the Beirut restyle moves things, edit only `PLACES` and `PATHS` at the top of missions.js. The test checks that every path leg is axis-aligned and lies on `roadsX`, `roadsZ` or the Corniche (z = -44.4).

**Fail and retry.** Fails happen only for objective reasons: Marco wins the race, Marco spots her or she loses him while tailing, Marco escapes for 8 s at more than 170 m, the cake reaches 100 % damage, or the 2:30 delivery timer runs out. Each fail shows MISSION FAILED with a reason, then after 3 s restores the checkpoint snapshot taken when that step began (her position and car) and restarts only that step. There is no game over.

## 6. Missions on the map

Coordinates: x runs east. +z runs inland, so the water is at z < -52. Roads are at x = -110/-55/0/55/110 and z = -30/35/100/165, and the Corniche is z = -44.4.

| # | Title | Gameplay | Starts | Ends |
|---|---|---|---|---|
| 1 | A CALL AT SUNSET | Phone-call intro, get in the Marina GT, pick up Nour, drive with banter | Marina GT on the Corniche (-60, -42.6) | Clock Tower Square (0, 30) via Paloma Café (27.5, -30) |
| 2 | CORNICHE RUN | Cutscene: Marco pulls up. Drive to the start line, 3-2-1 countdown, 11-checkpoint race against an AI rival (forgiving rubber band) | Clock Tower Square (0, 30) | Start (-160, -44.4) → Corniche east → x=110 north → z=165 west → x=0 south → finish (0, 30) |
| 3 | SWEET TOOTH | Call, drive to the bakery, cutscene, tail the silver car (stay 12–66 m) | (0, 30) | Maison Marée (-27.5, -30) → Corniche → x=110 → z=100 → souk (-55, 74) |
| 4 | SOUK SHOWDOWN | Cutscene, step out, knock out 6 crew with the gold pistol (combat.js), cutscene: Marco flees | Souk al-Zahr (-55, 70) | (-55, 86) |
| 5 | CAKE THIEF | Back in a car, chase Marco's looping car (ram or shoot tyres, 100 % health bar), caught cutscene | (-55, 86) | Anywhere on the loop (-55,100)→(-110,100)→(-110,165)→(55,165)→(55,35)→(-55,35) |
| 6 | HANDLE WITH CARE | Timed delivery (2:30), cake damage meter (sudden stops and crashes) | Where the chase ended | Hotel 04 service door (110, 2.5) |
| 7 | ONE FOR THE WALL | Call, drive to the viewpoint, stop and hold still, photo cutscene (flash and polaroid; develops into `PERSONAL.PHOTO` if set) | (110, 2.5) | Lantern Point (172, -44.4) |
| 8 | ABOVE IT ALL | Call, the heli appears overhead, grapple (G), fly across the bay, land on the roof, rooftop finale | Lantern Point (168, -44.4) | heli at (172, 16, -64), then the roof pad (82.5, 2.5) |

Placeholders in story.js are filled from `PERSONAL` (src/personal.js has every key and the writing guidance): SIGNATURE, REASON_1–3, MEMORY_1–2, INSIDE_JOKE, FRIEND, FRIEND_LINE, PHOTO, PHOTO_CAPTION, SONG, IN_ROOM, CREDITS. Pass `values: PERSONAL` in the api.

## 7. Rooftop finale data (story review 1)

`STORY.finale` (filled with PERSONAL) is now a ~30 s script:

```js
finale: {
  caption: { place, time },
  phone: { at: 3.0, contact: '<SIGNATURE or "You know who">', talkAt: 4.0, hangUpAt: 26.5 },   // the caller reveal
  subtitles: [ { t, speaker, text, hold, big? }, ... ],   // t: ft seconds; speaker '' = no label; hold: seconds on screen
  //   4.0 "You made it." (2.5) · 7.0 Marco's job… (4.0) · 11.5 whole city… (3.5) · 15.5 "And three…" (2.5)
  //   18.5 REASON_3, big, no label (5.5) · 24.5 "Look up." (2.0)
  inRoom: '' | 'yes',                 // PERSONAL.IN_ROOM
  subtitlesInRoom: [ ... ],           // used instead when inRoom: no REASON_3 on screen
  signAt: 24.5, signDur: 3.0,         // neon sign progress 0→1 over [signAt, signAt + signDur]
  craneAt: 24.5,                      // start wide camera shot B here (was 5.6)
  cardAt: 28.5,                       // show #finale card (was 10.5)
  subtitlesEnd: 26.5,
  sign: { line1, line2, tagline },
  card: { kicker, headline, headlineHTML, sub, signoff, signoffInRoom, cruise, replay },
  stats: { title, rows: [[label, valueTemplate], ...] },   // optional end panel; tokens filled by engine.getStats()
  creditsTitle, credits,              // optional "STARRING" roll (PERSONAL.CREDITS, newline-separated)
}
```

The easiest way to drive it from `updateFinale(dt)` (ft = t - 1.1):

```js
const f = engine.finale.tick(ft);       // shows the phone reveal and speaker/big subtitles on the mission HUD
rooftop.update(dt, elapsed, { lights: clamp01((ft - 0.6) / 3.5), sign: f.sign });
// camera: shot A while !f.crane, shot B (crane) from f.crane, shot C (portrait) after craneAt + ~5 s
if (f.card && finaleStage < 3) { finaleStage = 3; $('finale').classList.add('show'); }
// replace the old `for (const l of S.finale.subtitles) … subtitle(l.text, 1.9)` loop (the director does it)
// if (f.inRoom) also append S.finale.card.signoffInRoom under the card sign-off
// optional, at ~cardAt - 4: const st = engine.getStats(); engine.hud.stats(st.title, st.rows, 4000);
```

If you want to drive it yourself instead, the data is above: show `subtitles[i].text` from `t` for `hold` seconds, with the `speaker` label (none if empty), and a larger style when `big`.

Epilogue lines may now carry their own `title` (the Marco line uses `'MARCO SATIN'`), so use `message(l.text, l.title || S.epilogueTitle)`.

## 8. Gameplay review 1 changes

- **NPC drivers and obstacles.** `createRoadDriver` takes `isBlocked(x, z, r)` and `avoid() → [{x, z}]`. The engine passes `api.isBlocked` and the positions of every player car, including the one she's driving. The driver looks ahead at least its braking distance, swerves ±20° or ±40° if the path ahead is blocked, and brakes to a stop if every option is blocked (`driver.blocked`). Wire `api.isBlocked` to main's `blocked()` and, if you like, to street props.
- **M3 tail.** The silver car now starts at (12, -30), about 40 m east of Maison Marée and facing west. There's a 6 s grace period before the spotted/lost checks start. A retry restores her snapshot from the start of the step, so she's ~40 m back again.
- **Phone calls don't block.** When the phone rings, Enter (`engine.skip()`) answers early. Once answered, the call step ends at once and the lines play in the phone panel while the next step runs: she can drive and the objective is already live. Enter also advances the current phone line. The panel hides itself after the last line. **Don't lock input during calls.** `setInputLocked` is only called by cutscenes and the race countdown.
- **M5 copy.** It now reads "Stop Marco's car. Ram it off the road." `registerTarget` stays, so tyre shots still count if you add drive-by aiming later.
- **Clock.** `engine.state.clock` (also `engine.clock()`) is a string like `'7:12 PM'`. Each mission has a `clock` in story.js: 6:40, 7:05, 7:35, 8:00, 8:20, 8:45, 9:15 and 9:45 PM. Within a mission the clock advances 1 minute per 12 s of play, capped just before the next mission's time. It reads `9:58 PM` once the finale starts. In `update()`, do `$('.district').lastChild.textContent = ' 04 BAY • ' + engine.state.clock` (or similar).
- **Finale.**
  - **Card.** It shows when `fd.card` (ft ≥ `cardAt` = 28.5) is true; your `updateFinale` already does `if (fd ? fd.card : ft > cardAt)`. Note that the gameplay review ran before the 30 s timeline, which is why it saw no card at 22 s.
  - **Phone pill.** It now folds away at `phone.hangUpAt = 6.5`, so it no longer lingers empty. The speaker-labelled subtitles carry the call.
  - **Readability.** HUD subtitles (`.ag-sub`) have a soft dark pill behind light text, plus a text-shadow.
  - **Stats bug.** main.js currently calls `engine.hud.stats(...engine.getStats())`. Spreading an object throws (it's caught, so the stats never show). `hud.stats()` now also accepts the object directly: `engine.hud.stats(engine.getStats(), 4000)`.
  - **Your `#subs`.** main.js's own `#subs` is styled in styles.css and needs a similar backdrop if you keep using it.
- **HUD minimum font size** is now 11 px everywhere in hud.js.
- **Broken-image glyph during the heli flight.** It isn't from hud.js, which has no `<img>` (the polaroid uses a CSS background). Check heli.js or main.js.

## 9. Visual review 2 changes (hud.js / missions.js)

- **One objective on screen.** When main's `#mission` panel exists, `hud.objective()` writes the objective into `#mission-copy` and hides the bottom `.ag-obj` line, which was the "ghost" duplicate. The panel shows in full for about 4 s on each new objective, then collapses to a single compact line (`#mission.ag-compact`: a gold ◆ plus the objective). It expands again when the objective changes, and fades out when the objective is empty. Repeating the same text does nothing. All of this is CSS injected by hud.js; styles.css and index.html are unchanged. Without the panel (the test page), the bottom line is used instead.
- **Phone card.** Calls run in the background and the card hides itself after the call's last line.
- **Cinematic mode** (`body.cinematic`) hides the objective, meters, title card, banner, countdown, the mission panel and any mission phone call. Rooftop finale mode (`#ag-hud.ag-finale`) also drops the polaroid. Only the finale phone, subtitles and stats remain.
- **Finale start.** The first `engine.finale.tick(ft)` ends any live mission state, however the finale was reached (including `__ag.finale()`). It drops the call (no more lines), objective, meters, marker and blips (`api.setBlips([])`), plus the camera override and input lock, then marks the engine finished. After the card, if she picks Keep cruising, call `engine.finale.end()` to leave finale mode.
- **Subtitles** (`.ag-sub`): white text with a dark shadow, on a dark translucent plate (rgba(10,4,18,.66) plus blur). The REASON_3 line uses a larger plate. Checked on bright and dark backgrounds: `missions_02_subtitle_bright_bg.png` and `missions_02_subtitle_dark_bg.png`.
- **Names** (04 Bay, Hotel 04, 04 FM, Gaelle, Le Habileh) are left exactly as they are in story.js.
