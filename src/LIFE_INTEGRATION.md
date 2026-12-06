# Life in the streets: integrating `src/life.js`

`life.js` adds pedestrians, ambient traffic, parked cars and GTA-style carjacking. It only reads
from main.js through callbacks and never touches main.js state. All of its assets are under
`assets/life/` (about 11 MB). It loads `assets/fleet/fleet.json` if that file exists.

Test page: `life_test.html?view=promenade|cafe|cafeside|street|traffic|marina|overview` (add `&pcar=1`
to park a stand-in player car in the eastbound Marina Drive lane, so you can watch traffic queue behind it
and then overtake it).

## 1. Import and create (after `world`, `cars`, `player`, `blocked`, `offMap` exist)

```js
import { createLife } from './life.js';
// ...
const life = createLife({
  THREE, scene, camera,
  getPlayer: () => player,                       // {x, z}
  getPlayerCar: () => activeCar,                 // car | null  (car.state {x,z,heading,vx,vz})
  getCars: () => cars,                           // main.js cars (the parked hero cars count as obstacles; traffic overtakes them)
  blocked,                                       // blocked(x, z, r) -> bool  (world.solids)
  roads: { roadsX: LAYOUT.roadsX, roadsZ: LAYOUT.roadsZ, marinaDriveZ: -44.4 },
  cafes: [[-37, -21.6, 0.2], [-29, -21.8, -0.3], [-21, -21.5, 0.1], [17, -21.7, 0.4], [25, -21.5, -0.2], [72, -22.0, 0.3]]
           .map(([x, z, rot]) => ({ x, z, rot })),   // the same transforms marina.js uses for outdoor_table_chair_set_01
  // sidewalks: optional [{ax, az, bx, bz, w}] (centre line + half width). If you leave it out, life.js uses the
  // 3.2 m pavements at x = road ± 8.1 and z = road ± 7.6, plus the promenade at z = -51.2.
});
```

`createLife` returns at once and loads its assets in the background (`life.ready` is a Promise). Until
loading finishes, `update()` does nothing.

## 2. Per frame (inside `update(dt)`, in the `mode === 'play'` branch or always)

```js
life.update(dt, elapsed);
```

During the intro and the finale, use `life.setDensity(0)` to clear the streets, and `life.setDensity(1)` to bring people back.
On slow devices, `setDensity(0.6)` keeps about 15 pedestrians and 7 cars.

## 3. Collision with traffic and parked cars

The traffic is kinematic: it follows its lanes, slows behind other cars and stops for the player's car,
the player on foot and pedestrians. It also goes round stationary obstacles such as the parked hero cars
or a stopped player car. The player's car should treat every life car as a solid obstacle, the same way
it treats the other cars. Add one line to `hitsCar`:

```js
function hitsCar(st, self) {
  const mine = carPoints(st);
  for (const c of cars) { /* ...unchanged... */ }
  if (life.hitsTraffic(st)) return true;          // <- add (same 3-point capsule test, threshold 2.05)
  return false;
}
```

`carBlocked()` already calls `hitsCar()`, so the player car slides or bounces off traffic exactly as it
does off walls. Pedestrians jump out of the way of a fast player car on their own.
For the player on foot, add this to the `ok(x, z)` walk test (around line 653):

```js
const ok = (x, z) => !blocked(x, z, 0.4) && !offMap(x, z) && !life.pedBlocked(x, z, 0.35) && !cars.some(/* unchanged */);
```

`life.cars` is the full list of traffic and parked cars, each with
`{ state:{x,z,heading,vx,vz}, radius, length, width, parked, mesh, name }`, in case you want your own test,
for example a crash sound when `hitsTraffic` returns a car while the speed is above 8 m/s.

## 4. Carjacking (E key) and entering parked cars

In `interact()`, in the on-foot branch, try main.js's own cars first and then fall back to life:

```js
const car = nearestCar() || (() => {
  const c = life.tryCarjack(player);   // traffic car: driver door within about 3 m. Parked car: within about 3 m of its body
  if (c) cars.push(c);                 // c = { name, mesh, cfg, state, wheelSpin, color, kind, fromLife:true }
  return c;
})();
if (car) { /* existing code: activeCar = car; rig.root.visible = false; audio.door(); ... */ }
```

When the player takes a traffic car, it stops. The seated Rocketbox driver is pulled out through the
driver door (on the left, since the cars are left-hand drive). He stumbles back, turns round and shakes
his fists at the player with the `idle_angry` clip, then jogs off and despawns about 14 s later. The scene
is comic and contains no violence. A parked car has no driver, so the player just gets in.
The returned object is compatible with main.js cars:
- `mesh` faces +z at the origin, so `placeCar()` works unchanged (`rotation.y = heading + PI/2`).
- `mesh.userData = { spec:{r, L}, wheels:[], real:true }`, so the wheel-spin code skips it.
- `cfg` is `DEFAULT_VEHICLE2` with per-class overrides (sedan, taxi, SUV, van, sport).
- `color` is set for the minimap.
`S.cars[car.name] || car.name` shows the class name, for example "SERVICE TAXI" or "SUV".
Once handed over, the car belongs to main.js. life.js no longer moves it, and it spawns a replacement traffic car somewhere off-screen.

## 5. Car fleet

At start-up, life.js fetches `assets/fleet/fleet.json`. Accepted shapes are an array, or `{cars|fleet|vehicles:[...]}`, with entries like:
`{ id, file, name, class, length, width, height, paint:[material names], defaultColor, wheels, flipNose, credit }`.
`file` is relative to `assets/fleet/`. Each model is normalised: its longest axis becomes +z, it is scaled
to `length`, and its wheels sit on y = 0. It is turned 180° if `flipNose` is set. Its meshes are merged
by material, so one car costs only a few draw calls. Paint materials, matched by name, are repainted with
realistic colours for the class: mostly white, silver, grey and black, with occasional dark blue, maroon,
beige and green. Taxis are cream, white or yellow. A small share of cars keep `defaultColor`. The
`credit` strings show up in `life.credits`.
Entries marked `hero:true`, such as Marina GT, are skipped because they belong to main.js. For each fleet file, life.js
first tries the decimated copy `assets/life/cars/fleet_lod/<file>` (made with gltf-transform). When the player takes a
car, the full-resolution `assets/fleet/<file>` is swapped in automatically. Class weights for traffic are:
sedan 4, SUV 3, taxi 3, scooter 1.6, van 1.2, sport 0.8, convertible 0.25. Scooters carry a seated rider.
If there is no fleet file, life.js uses `assets/life/cars/car03{8,9,40}_lod.glb`. These are versions of the
game's own car GLBs, simplified to 12%, Draco-compressed and with WebP textures.

## 6. Performance budget

Measured in life_test.html at 1280×720, headless Chrome on Metal: a steady 60 fps (vsync-capped) in every view.
Life's own cost, measured by rendering only its objects, is about 90–130 draw calls and 400–500k triangles.
- **Pedestrians:** a pool of 20, built with SkeletonUtils.clone. Each character's materials are shared (2–3 per
  character). People are hidden beyond 50 m of the camera. Mixers only run on visible people inside the
  frustum: every frame within 20 m, every second frame at 20–35 m and every third frame beyond that. Only
  people within 18 m cast shadows. Nobody carries a light. People are recycled when more than about 55 m from
  the player and respawned 26–48 m away, off-screen when closer than 34 m. After a teleport of more than 40 m,
  the area is refilled. On screen they cost about 15–20 draw calls.
- **Traffic:** at most 12 moving cars. Bodies are decimated copies of the fleet in `assets/life/cars/fleet_lod/`.
  Materials are merged into buckets by texture, transparency and metal-or-matte, with colours baked into
  vertex colours, so each car costs about 3–6 draw calls. All four lamp glows share one mesh, with brake
  lights recoloured through vertex colours. A contact-shadow decal replaces real-time shadows. Cars are hidden
  beyond 95 m and recycled beyond 135 m. Drivers only render within 32 m. Total: about 25–40 calls.
- **Parked cars:** up to 18 cars in kerb slots within 75 m. They are drawn with InstancedMesh: one draw call per
  part of each of the ≤5 cheapest everyday models (saloon, hatchback, SUV, taxi or van, plus the scooter),
  with per-instance paint colour and frustum-culled bounds. Total: about 30–37 calls.
- Use `life.setDensity(0..1)` to scale everything down. `life.stats` gives `{peds, pedsAnimated, cars, parked}`.

## 7. Credits (add to ATTRIBUTION.md / end card)

```
Character models and animations from the Microsoft Rocketbox Avatar Library, MIT License, (c) 2020 Microsoft
(Female_Adult_01, Female_Adult_03, Female_Adult_17, Female_Party_02, Sports_Female_02, Male_Adult_01,
Male_Adult_08, Male_Adult_10, Male_Adult_14, Male_Adult_16; walk/run/idle/talk/sit/angry clips). https://github.com/microsoft/Microsoft-Rocketbox
```
Fallback traffic models are the game's existing car038/039/040 (already credited in ATTRIBUTION.md). Fleet
cars add their own CC-BY lines, which you can read from `life.credits`.

## 8. Road and heading conventions used

Forward is `(cos h, 0, -sin h)` and a mesh facing +z gets `rotation.y = h + PI/2`. Traffic drives on the
right. North-south roads have lanes at x ± 3.25 (northbound on +x). East-west roads have lanes at z ± 3
(eastbound on +z). Marina Drive has lanes at z = -42 (eastbound) and -46.8 (westbound) and U-turns at x = ±183.
Cars turn left, turn right or go straight at the grid intersections. The roads run north only as far as
z = -30, which forms a T-junction there. At the ends of the map, cars make a U-turn.
Parked cars sit at the kerb: x = road ± 5.75 on north-south roads and z = road ± 5.25 on east-west roads.
There is no kerb parking on Marina Drive.

## 9. Mayhem: shooting, melee, crashes (GTA-style, no gore)

When people are hit they **tumble over comically**. Three small gold stars circle their head while they are
down, which lasts about 3 s after a shot, about 1.7 s after melee, and about 0.5 s for a light stumble. Then
they get up and **panic-run** away from the source for 6–9 s. After that they walk back to the nearest
pavement and carry on strolling, or quietly despawn if they ended up far away. Panic spreads to everyone
within about 25 m (shots), 9 m (melee) or 18 m (car hits). Seated café guests jump up and chat groups break up.
Traffic within about 40 m drives 45% faster for 10 s.

**Heat**: each incident raises `life.heat`. Shots add 1, melee adds 0.5, and crashes add 0.3–1. Heat decays
by 0.04 per second. At heat 3 or more, people who come within 9 m of Christelle on foot shy away and run.
New spawns are unaffected.

All of these reactions are game logic only. Sounds are left to main.js, through the optional callback:
```js
createLife({ ..., onEvent: (type, info) => { /* type: 'scream'|'shout'|'knockdown'|'honk'|'thud'|'alarm'|'sparks'; info: {x, z, strength?, count?} */ } })
```

### API
- `life.hitTest(origin: Vector3, dir: Vector3, maxDist)` returns
  `{ kind: 'ped'|'car'|'driver', target, point, distance, origin, dir }`, or `null`.
  People are vertical capsules (r = 0.3 m, 0.05–1.8 m tall, lower when seated). People already lying down
  are skipped. Cars are oriented boxes (length × width × 0.95·height). A ray that enters a car through the
  driver's side window near the seat counts as `'driver'`. The shape matches combat.js's
  `ctx.extraHitTest(o, d, maxT)`, which reads `distance` and `point`.
- `life.meleeTest(origin, forward, range = 1.6, halfAngle = 0.7)` returns
  `[{ kind: 'ped'|'driver', target, point, distance }]`, nearest first. `'driver'` means a slow or stopped car (under 2.5 m/s)
  whose driver door is within reach.
- `life.onShot(hit)` takes a result from either test. Add `hit.melee = true` for punches and kicks.
  - **ped, shot:** a big tumble along the shot direction, stars, then a panic run. Nearby people panic too.
  - **ped, melee:** a shorter fall, a shout, then a run.
  - **traffic car or its driver, shot:** sparks at the hit point. The car leaves its lane and rolls to a stop.
    The driver bails out below about 4 m/s and runs, screaming. The car stays as a **wreck** that can be taken with E (`tryCarjack`).
  - **parked car, shot:** sparks and an `'alarm'` event, and people nearby panic.
  - **driver, melee:** the car stops, and the driver climbs out furious, shakes his fists and storms off. The car can be taken.
- `life.collidePlayerCar(nextState, prevState, { halfLength = 2.3, halfWidth = 1.0 }?)` → `{ hitPed, hitCar, impact, target, dvx, dvz } | null`
  - **People:** if a person is inside the player car's box and the car is above 3.2 m/s, they are knocked flying
    along the car's velocity and pushed sideways, a harder hit means a higher hop, a longer slide and some spin,
    and people nearby panic. Slower bumps just shove the person out of the way with a stumble and a shout.
    People still try to dodge a fast car on their own.
  - **Cars:** 2D SAT test between the oriented boxes.
    - Under 2.2 m/s closing speed against traffic, the other car stops and honks. `dvx/dvz` is a small bounce for you.
    - Harder hits apply an impulse with masses of 1500 kg for the player, 1400 for a car, 1900 for an SUV,
      2300 for a van and 180 for a scooter, and a restitution of 0.2. The other car is pushed out of the overlap
      and becomes a **wreck**: it slides and spins with friction and bounces off buildings with a `'thud'`.
      When it stops, its driver gets out, shakes his fist and leaves, and the car can then be taken.
    - Parked cars become real meshes when shoved, and set off an alarm.
    - `dvx/dvz` is the velocity change for the player car (momentum transfer). Add it to her velocity.
    - `impact` is the closing speed in m/s. Use it for the thud volume and camera shake.

### Exact main.js hooks
```js
// 1) driving: test the candidate state BEFORE the wall/car block test (around the stepVehicle2 call)
let next = stepVehicle2(prev, input, activeCar.cfg, dt);
const crash = life && life.collidePlayerCar(next, prev, { halfLength: (activeCar.cfg.halfLength ?? 2.3), halfWidth: (activeCar.cfg.halfWidth ?? 1.0) });
if (crash) {
  if (crash.hitCar) { next.vx += crash.dvx; next.vz += crash.dvz; if (crash.impact > 2) { audio.thud?.(Math.min(1, crash.impact / 15)); shake = Math.min(0.6, crash.impact * 0.03); } }
  if (crash.hitPed && crash.impact > 3.2) { next.vx *= 0.93; next.vz *= 0.93; }   // a small jolt
}
if (carBlocked(next.x, next.z, next.heading, activeCar)) { /* unchanged */ }
// hitsTraffic() already ignores a car for 0.35 s after you shove it, so the push isn't cancelled by the block test.

// 2) combat.js: wire the existing extra hit-test + the hit callback
ctx.extraHitTest = (o, d, maxT) => life.hitTest(o, d, maxT);
// where combat handles a resolved 'extra' hit from the player's gun:
life.onShot(res.extra);                       // res.extra is the object returned by hitTest
// melee:
for (const h of life.meleeTest(playerPos, playerForward, 1.6, 0.7)) { h.melee = true; life.onShot(h); }

// 3) optional audio
createLife({ ..., onEvent: (t, i) => audio[t]?.(i) });
```
E also takes wrecks: `tryCarjack` returns abandoned or wrecked cars within about 3 m, the same as parked cars.
