# Drivable boats: how to hook `src/boats.js` into `main.js`

`boats.js` is self-contained. It loads its own models, owns one superyacht, and drives the camera, the boat audio and Christelle's seat while a boat is driven. `main.js` needs about 8 small hooks, listed below.
Test page: `boats_test.html`. It uses the real `buildWorld` and `buildMarina`, the HDR environment and Christelle. Its `window.__t` has `sim()` and `autopilot()` helpers.

## What it adds
| Boat | Type | Where | Feel |
|---|---|---|---|
| **Cedar Star** | sport cruiser (`assets/props2/speedboat_cruiser.glb`, 10 m) | east side of the pier, (-74.6, -71), bow to sea | ~86 km/h (+20 % with Shift), planes bow-up, banks into turns, drifts |
| **Midnight Rosé** | same model, magenta hull stripe | west side of the pier, (-87.4, -70) | same |
| **Golden Hour** | the `world.yachts` superyacht nearest the pier, taken over by reference (not rebuilt) | moved stern-to off the pier head, (-81, ≈-103), so you board from the swim platform | ~34 km/h, heavy, slow to respond, wide turning circle, long glide |

The cruisers' transoms carry their names. The yacht's floating porthole glows (sprites in `marina.js`) are re-parented to it so they move with it.

## Controls (while aboard)
- **W / ↑**: throttle. **S / ↓**: brake, then reverse.
- **A / D**: helm. Steering grip grows with speed, with a little prop-wash steering at low speed while throttling.
- **Shift**: cruiser boost.
- **E**: step ashore. This needs speed below 12.6 km/h (cruiser) or 5.8 km/h (yacht) and land within about 5.5 m (7 m for the yacht).
  - Otherwise it toasts "Ease off the throttle to step ashore" or "Bring her alongside the pier".
  - She lands on the pier or the promenade (z ≈ -51.2…-52), never in the water.
- **On foot**: within 4 m of a hull (from the pier, the pier head or the seawall walkway) the prompt is `E · BOARD <NAME>`.
- **C**: far camera. This works if you pass `getCamFar`.

## API
```js
const boats = createBoats({ THREE, scene, camera, world, getPlayer, getRig, keys, toast,
  audioCtx?, audioOut?, canStand?(x,z), getCamFar?(), animateIdle?(rig,dt), names?, cruiserDocks?, yachtBerth?, staticBoats?, yacht?: false });
await boats.ready;                 // GLB loads; update() is a no-op until then
boats.update(dt)                   // → true while a boat is driven (does physics, wakes, spray, seat, camera, audio)
boats.nearestBoat(player, 4)       // boat or null (distance to hull outline)
boats.promptFor(player)            // { boat, label: 'BOARD · CEDAR STAR', text: 'E · BOARD CEDAR STAR' } | null
boats.board(boat) / boats.disembark()   // disembark → false (+toast) if too fast / too far from land
boats.forceExit()                  // unconditional (finale, teleports); caller positions the player
boats.isDriving(); boats.state     // { driving, name, speed (m/s), kmh, throttle, camYaw, ready }
boats.setMuted(bool)               // boat engine has its own gain node
boats.boats                        // [{ name, mesh, st:{x,z,heading,vx,vz,...}, spec, width }]
```
- While driving, it writes `player.x/z/heading` every frame, so the minimap, `actorPos()`, sun shadows and mission distance checks follow the boat.
- It sets the world transform of `rig.root` to the helm seat, standing in her idle pose. `rig.root` stays a child of `scene`.

## main.js hooks
1. **Import and create** (after `rig` and `toast` exist, e.g. right after `const keys = …`):
   ```js
   import { createBoats } from './boats.js';
   const boats = createBoats({ THREE, scene, camera, world, keys, toast,
     getPlayer: () => player, getRig: () => rig,
     canStand: (x, z) => !blocked(x, z, 0.4) && !offMap(x, z),
     getCamFar: () => camFar,
     animateIdle: (r, dt) => animateAvatar(r, dt, 0, 'idle') });
   ```
   `boats.ready` can be awaited, but doesn't have to be.
   - The yacht takeover runs synchronously at creation. It splices the yacht out of `world.yachts`, so the generic bobbing loop (`world.yachts.forEach(...)`) no longer fights it.
   - So create `boats` **after** `await buildMarina(...)`.

2. **interact()**: at the very top, after the `mode` check:
   ```js
   if (boats.isDriving()) { if (boats.disembark()) { camYaw = player.heading; audio.door(); } return; }
   ```
   In the on-foot part, before `const car = nearestCar();`:
   ```js
   const boat = boats.nearestBoat(player);
   if (boat && !nearestCar()) { boats.board(boat); audio.door(); return; }
   ```

3. **Play loop** (`} else if (mode === 'play') {`): wrap the car / on-foot branches:
   ```js
   if (boats.update(dt)) {
     audio.engine(0, 0, false);
     $('interaction').classList.remove('show');
     $('speed').textContent = String(Math.round(boats.state.kmh)).padStart(3, '0');
     $('speed-fill').style.width = Math.min(100, boats.state.kmh / 0.9) + '%';
   } else if (activeCar) { …existing… } else { …existing on-foot… }
   ```
   In the on-foot branch, after the car prompt, add the boat prompt:
   ```js
   const bp = !near && boats.promptFor(player);
   if (bp) { $('interaction').classList.add('show'); $('interaction-label').textContent = bp.label; }
   ```
   HUD card: change to `$('car-info').classList.toggle('active', !!activeCar || boats.isDriving())`, and set `$('car-name').textContent = boats.state.name.toUpperCase()` while boating.

4. **Outside play mode**: call `boats.update(dt)` once per frame in the intro and finale as well, so wakes and spray settle and moored boats bob. It returns `false` there.
   The simplest way to do this is to call it unconditionally before the mode branches and use its result in step 3, instead of calling it twice.

5. **updateCamera()**: after `if (mode === 'finale') return;`:
   ```js
   if (boats.isDriving()) { camYaw = boats.state.camYaw; return; }
   ```

6. **keyLight**: it uses `rig.root.position`. That still works, because the rig stays a child of `scene`.

7. **Finale / teleport / `forceExitCar`**: where `activeCar = null` is forced, also call `boats.forceExit()` and then position the player as now.
   - `startFinale` / `updateFinale` stage 1
   - `__ag.teleport`
   - the mission engine's `forceExitCar`

8. **Sound toggle**: in the `#sound` click handler, add `boats.setMuted(!on)`, where `on` is the new state returned by `audio.toggle()`.
   Optional: pass `audioCtx` (and `audioOut: master`) if main's audio closure exposes them, so the boat audio goes through the main mix. Otherwise boats creates its own context on first boarding, which always happens inside a key press.

Optional extras:
- **Minimap**: draw `boats.boats` as small white dots.
- **Combat**: skip `combat.update` while `boats.isDriving()`.
- **Overlapping dressing**: the static `speedboat_cruiser` instances in `marina.js` at (-75,-60) / (-88,-60) stay where they are. The drivable ones are berthed clear of them.

## Collision model
- Hull sample points are pushed out of:
  - the seawall (z > -53.5)
  - the pier rectangle (|x+81| < 5, z > -87)
  - bay limits (z < -318, |x| > 598)
  - capsules for the other `world.yachts`, the static marina boats (`DEFAULT_STATIC`, copied from `marina.js` placements) and the other drivable boats
- The boat centre is also kept at z ≤ -56.
- The inward velocity is cancelled with a small bounce and a thud, so boats glance off and slide along walls.
- Nothing can hurt Christelle.

If `marina.js` moves its static boats, update `DEFAULT_STATIC` or pass `staticBoats: [[x, z, ry, length, width], …]`.
