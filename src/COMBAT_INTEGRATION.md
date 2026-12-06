# Combat integration (src/combat.js → src/main.js)

`combat.js` is self-contained. It creates its own DOM (crosshair, red edge vignette), its own AudioContext
(created on the first shot, which is a user gesture), and loads its assets from `assets/npc/`. It does not
touch any other module. Tested standalone in `combat_test.html` (open http://localhost:8799/combat_test.html).

**Christelle can never die.** A rival's hit only grazes her: a short flinch, a red edge-vignette pulse, a small
camera shake and a pink spark. `state.damage` (0..1) is a "recent hits" level that only tints the screen edges.
It goes back to 0 about 2.5 s after the last graze. There is no health, no zero-health state, no respawn and no
game over. Rivals also miss more often while `state.damage` is high. Rivals are only *knocked out*: they stagger,
fall, get three small gold stars, then fade away. There is no blood.

Anchors below quote the code in main.js, because other agents are changing its line numbers.

---

## 1. Import (top of main.js, next to the other imports)

```js
import { createCombat } from './combat.js';
const ENCOUNTERS = !params.has('noshoot');   // encounters are optional: ?noshoot turns combat off entirely
```
(`params` is defined a few lines below the imports. Put the `ENCOUNTERS` line after
`const TEST = params.has('test');`.)

## 2. Create it once the rig and `player` exist

Put this right after `const player = { x: ..., z: ..., y: 0, heading: ..., speed: 0 };`. `activeCar` and `mode`
are declared further down, but the closures only read them later, at runtime, so this is safe:

```js
const combat = createCombat({
  scene, camera, THREE,
  getPlayer: () => player,
  getRig: () => rig,
  isOnFoot: () => mode === 'play' && !activeCar,
  blocked: (x, z, r) => blocked(x, z, r),          // function declaration below → hoisted, fine
  solids: () => world.solids,                       // {x,z,hx,hz,h} boxes; used for raycasts + rival line of sight
  audio,                                            // optional; combat makes its own AudioContext
  isMuted: () => $('sound').textContent === 'SOUND OFF',
  toast: t => toast(t),
  message: (t, title) => message(t, title),
});
combat.setEnabled(false);                           // off during the intro
```

## 3. Input wiring (next to the existing keydown / pointer-lock / mousemove listeners)

```js
const combatInput = { aim: false, fire: false, mouseDX: 0, mouseDY: 0 };
renderer.domElement.addEventListener('contextmenu', e => e.preventDefault());
renderer.domElement.addEventListener('mousedown', e => {
  if (mode !== 'play') return;
  if (!document.pointerLockElement && innerWidth > 700) renderer.domElement.requestPointerLock?.();
  if (e.button === 2) combatInput.aim = true;
  if (e.button === 0) combatInput.fire = true;   // held fire (auto-repeat every 0.18 s)
});
addEventListener('mouseup', e => { if (e.button === 2) combatInput.aim = false; if (e.button === 0) combatInput.fire = false; });
addEventListener('blur', () => { combatInput.aim = combatInput.fire = false; });
```

In the existing `addEventListener('mousemove', ...)` handler, add these lines after the pointer-lock check.
They lower the look sensitivity while aiming and feed the crosshair spread:

```js
  const aimSens = combat.state.aiming ? 0.55 : 1;
  // multiply the existing 0.0025 / 0.0015 factors by aimSens
  combatInput.mouseDX += e.movementX; combatInput.mouseDY += e.movementY;
```

**Fire is the left mouse button only. Do not map Ctrl.** On Windows and Linux, Ctrl+W closes the tab and that
cannot be prevented. F is not a fire key either, because main.js uses E/F for "interact".

Taps are handled inside combat.js. It listens for every left `mousedown` on a `<canvas>` (capture phase) and
queues one shot for 0.3 s. This covers:
- the click that only acquires pointer lock;
- quick taps that press and release between two frames;
- a click without aiming, which becomes a melee strike (see 7c).

`combatInput.fire` only needs to report "button held", for auto-repeat.

## 4. Optional: strafe while aiming (recommended, GTA-like)

In `update(dt)`, on-foot branch (the `else {` after `audio.engine(0, false);`), replace
`player.heading += steer * 2.6 * dt;` with:

```js
      const aimingNow = combat.state.aiming;
      if (!aimingNow) player.heading += steer * 2.6 * dt;
```
and, after `nx`/`nz` are computed, add a sideways step while aiming:
```js
      let sx = 0, sz = 0;
      if (aimingNow && steer) { sx = -Math.sin(player.heading) * steer * 2.2 * dt; sz = -Math.cos(player.heading) * steer * 2.2 * dt; } // A = left
      // then test ok(nx + sx, nz + sz) etc. instead of ok(nx, nz)
```
Also cap the walking speed while aiming: `const target = fwd * (combat.state.aiming ? 2.2 : sprint ? 8.5 : 4.2) * ...`.
When strafing, pass a speed above 0 to `animateAvatar` so the legs walk.

## 5. Per-frame calls in `update(dt)`

Right after the existing `updateCamera(dt);` line:

```js
  if (ENCOUNTERS) {
    combat.setEnabled(mode === 'play');                       // hides the gun in the intro, the finale and cars
    combat.applyAimCamera(dt, player.heading, mousePitch);    // over-the-shoulder blend + graze shake
    if (mode === 'play') {
      combat.update(dt, { aim: combatInput.aim, fire: combatInput.fire, mouseDX: combatInput.mouseDX, mouseDY: combatInput.mouseDY });
      combat.postAnimate(dt);                                 // arm aim pose + finger grip + flinch (after rig.update)
    }
    combatInput.mouseDX = combatInput.mouseDY = 0;
  }
```

Order matters:
- `rig.update` (in `animateAvatar`) runs earlier in the frame, then the camera, then `combat.update`. `update`
  casts the crosshair ray from the final camera.
- `postAnimate` must run after the mixer has updated the rig, because it overwrites the right arm and finger
  bones procedurally.
- The keyLight block that follows can stay where it is.

`applyAimCamera` returns immediately when the player isn't aiming and nothing is shaking. While she aims, it blends
the camera toward an over-the-shoulder pose: `state.aimCam = { offsetRight: 1.0, offsetUp: 0.34, distance: 3.1,
fov: 44, lookAhead: 24, tilt: 0.035, weight }`. You can tune these live. It pulls the camera in when a wall is in
the way, using `blocked()`. If you'd rather write your own camera, read `combat.state.aimCam.weight` and the
offsets, and use them in `updateCamera`.

Because main.js already turns the on-foot heading with the mouse (`player.heading += mouseYaw`) and the camera
follows the heading, "the player faces the camera while aiming" works without any extra code. For a tighter feel,
you can snap `camYaw` while aiming: in `updateCamera`, use
`const followRate = activeCar ? ... : (combat.state.aiming ? 30 : 5);`.

## 6. Finale / cars

- `setEnabled(mode === 'play')` from step 5 hides the gun, the crosshair and the vignette during the finale.
- `isOnFoot()` returns false in a car, so the gun is hidden there. Rivals don't shoot at cars. They just turn to
  watch her.
- Optionally, in `startFinale()`, call `combat.clearAll()` to remove any rivals left over.

## 7. Encounters (optional, behind the `ENCOUNTERS` flag)

Spawn each one once, when its mission stage begins. In `reachMarker()`, after `missionStage++;`:

```js
  if (ENCOUNTERS && missionStage === 1) combat.spawnEncounter(22, 112, 3);   // ambush near Night Bloom (signal 2 at 28,100)
  if (ENCOUNTERS && missionStage === 2) combat.spawnEncounter(76, -14, 3);   // before Hotel 04 (signal 3 at 82.5,-27)
```
The positions are suggestions, a few metres off the signal so the marker ring stays clear. Adjust them so the
rivals stand on open pavement: the spawner tries 30 random spots per rival within 2–7 m and avoids `blocked()`.
`spawnEncounter(x, z, count, { radius = 25, onClear(id) })`:
- Rivals stay idle until she is on foot within `radius` m.
- Once triggered, they move to positions 8–15 m from her, preferring spots next to walls, then fire bursts of
  rose-coloured tracers. Most of these miss.
- Each rival takes 2–3 hits.
- At most 6 rivals exist at once.
- Spawns requested before the assets load are queued. You can also `await combat.ready`.
- Clearing an encounter plays a chime and shows the toast "Area clear · they won't bother you tonight".
  `onClear` fires too, so you could hand out a message or reward there.

Controls legend in index.html (that file is not edited here). Suggested extra line:
`<span>RIGHT MOUSE · AIM</span><span>CLICK / CTRL · FIRE</span>`

## 7b. Aim assist, readability (built in, tunable via `combat.state.assist`)

`state.assist` defaults to `{ aimCone: 6, hipCone: 12, pull: 3.0, hitRadius: 0.45, hitHeight: 1.95, gunScale: 1.15, fightLight: 45, extraConeMul: 0.5 }`.

- **Soft lock-on.** While aiming or firing, combat picks the live rival closest in angle to the aim direction:
  - within `aimCone`° of the aim direction (`hipCone`° only during the first frames of raising the gun, before the shoulder camera is in);
  - ambient pedestrians and drivers from `extraAimTargets()` use `extraConeMul` × the cone and never pull the view;
  - only if it has a clear line to him, trying chest first, then shoulders and head over low cover.

  When locked:
  - the aim point and the shot snap to him;
  - the crosshair glides onto him and turns rose with a tighter ring;
  - while aiming, `player.heading` is pulled gently toward him at rate `pull`.

  `state.lockTarget` exposes the current target.
- **There is no hip-fire any more.** Clicking without aiming is melee (7c). The gun fires only while right mouse is held.
- **Hit boxes** use radius `hitRadius` and height `hitHeight` (previously 0.32 / 1.86).
- **Readability.**
  - The gun is 1.15× larger, brighter gold, with an emissive fresnel rim.
  - Rivals get a subtle rose fresnel rim that fades with the knockout.
  - One warm PointLight (created once, so no shader recompiles) hovers over the active fight at intensity
    `fightLight` and fades out when the fight is cleared.
- `state.lastAim` is the actual shot result on the frame a shot is fired, so the `__combatTargets` hook in
  main.js sees the real hit point.

## 7c. Controls: gun vs melee

| input (on foot) | action |
|---|---|
| hold **right mouse** | raise the gold handgun, over-the-shoulder camera, soft lock-on |
| right mouse + **left click** (hold = repeat every 0.18 s) | shoot |
| **left click** or **Q** without aiming | strike combo: 1) left open-palm slap, 2) spinning backhand (gun hand), 3) high-heel front kick |

The strikes are procedural:
- **Poses:** minimal-twist limb aims layered over the mixer in `postAnimate`. The backhand spins the root once
  and the kick leans her back.
- **Timing:** each strike lasts 0.38–0.5 s. Pressing again in the second half of a strike, or within 0.6 s
  after it, chains the next one. Holding the button chains them too.
- **Movement and feedback:**
  - she auto-faces the nearest target within 3.2 m and ±75°;
  - she lunges up to 0.45 m, respecting `blocked()`;
  - a whoosh plays, then an impact sound and a small camera punch on contact.
- **Hit test:** a cone 1.7 m long, ±50°, checked once per strike at its contact frame.
- **Rivals:**
  - a slap or backhand does 0.5 damage and a kick does 0.75, so 2 strikes ≈ 1 bullet;
  - they stagger, then are knocked out exactly like a shot knockout.

**Holster.** The pistol is hidden on foot unless one of these holds:
- she is aiming;
- she fired or struck within `state.assist.holsterAfter` (6 s);
- a rival encounter that isn't cleared is within 40 m.

When it appears, the gun twirls once into her hand and scales up over 0.28 s. `state.holstered` reports the current
state. Strikes work while the gun is holstered: the slap and kick don't need it, and the gun is drawn on the next
frame for the backhand.

**F** is an alternative to left click: a tap queues a shot or strike, and holding it repeats.

Q is free on foot. heli.js uses Q only while flying, and combat is disabled then.

## 7d. Hooks for ambient NPCs (life.js pedestrians, drivers, cars)

You can shoot or strike anyone while on foot, not only during encounters. All of these ctx functions are
optional:

```js
createCombat({ ...,
  // nearest ambient hit along a ray (player shots only); return null if nothing within maxDist
  extraHitTest: (origin, dir, maxDist) => ({ kind: 'ped' | 'driver' | 'car', target, point: Vector3, distance }) | null,
  // melee cone query: everything within range and halfAngle (radians) of forward (horizontal unit Vector3)
  extraMelee: (origin, forward, range, halfAngle) => [{ kind, target, point? }],
  // cheap list for aim magnetism / melee auto-face (live peds only; omit cars if you like)
  extraAimTargets: () => [{ x, z, y?: 1.2, kind }],
  // the reaction belongs to life.js: comedic knockdown + panic, no gore
  onExtraHit: hit => { /* hit = { kind, target, point, distance?, dir: Vector3, melee?: true, strike?: 'slap'|'backhand'|'kick' } */ },
});
```

- **Shots.** `castRay` takes the nearest of world solids, ground, rivals and `extraHitTest`.
  - On an ambient hit, combat draws the tracer to `hit.point`, gold sparks, the hit marker and a thud, then calls
    `onExtraHit` once.
  - Rival bullets and line-of-sight checks ignore ambient NPCs.
- **Melee.** Each strike calls `extraMelee` once at its contact frame. Combat calls `onExtraHit({...t, melee:
  true, strike, dir, point})` for every returned target.
- **Rules.** The never-die rules and the no-gore rules still apply. Nothing in combat.js damages or ends
  anything about Christelle.

## 8. Public API

| member | purpose |
|---|---|
| `update(dt, {aim, fire, mouseDX, mouseDY})` | shooting, FX, rival AI, damage vignette |
| `postAnimate(dt)` | arm IK-style aim, finger grip, flinch (dt-based); also emits the muzzle flash/tracer from the posed gun |
| `applyAimCamera(dt, heading, pitch)` | over-shoulder aim camera + graze shake |
| `spawnEncounter(x, z, count, opts)` | returns encounter id |
| `setEnabled(bool)`, `clearAll()` | |
| `state` | `aiming, aimWeight, aimCam, assist, lockTarget, melee {idx, active, t}, damage, grazes, shake, shots, hits, knockouts, engaged, npcs, ready` |
| `ready` (Promise), `gun` (THREE.Group), `raycast(origin, dir, tMax)` | |

## 9. Credits (add to ATTRIBUTION.md / credits screen)

> Character models and animations from the Microsoft Rocketbox Avatar Library, MIT License, (c) 2020 Microsoft.
> https://github.com/microsoft/Microsoft-Rocketbox

- Rival NPCs: Rocketbox `Business_Male_01`, `Business_Male_04`, `Business_Male_05`. The animations are the
  Rocketbox clips `m_idle_neutral_01`, `m_idle_angry_01`, `m_walk_neutral_01` and `m_run_neutral_01`. The exact
  file list is in `assets/npc/CREDITS.txt`.
- The gold handgun, muzzle flash, tracers, sparks, KO stars and all combat sounds are procedural (made in code),
  so they need no credit.
