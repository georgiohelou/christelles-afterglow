# Rooftop finale v2 ("04 Sky Lounge") — integration

`src/rooftop2.js` is a drop-in replacement for `buildRooftop()` in `src/fx.js`. It has the same return shape:
`{ H, group, origin, hd, toWorld(x,z), reset(), update(dt, t, {lights, sign}) }`. It also adds `hw` and `cake`, a world-space Vector3 just above the cake that you can use as a camera target.
`Fireworks` stays in `fx.js`, and nothing in `fx.js` changes.

## Steps (main.js)

1. Change the import:
   ```js
   import { Fireworks } from './fx.js';
   import { buildRooftop2 } from './rooftop2.js';      // main.js lives in src/
   ```
2. Change the build call (main.js already uses top-level `await`, as in `await buildMarina`):
   ```js
   const rooftop = await buildRooftop2(scene, world.hotel);
   ```
   The build takes about 0.5 s. All 10 GLBs load in parallel. If one fails to load, that prop is skipped and the function still resolves.
3. That's all. `rooftop.H`, `.origin`, `.hd`, `.reset()` and `.update(dt, elapsed, { lights, sign })` behave as before.
   The existing walk (`player.z` from `o.z + 0.5` to `o.z - hd + 3.2` along `x = o.x`) is kept clear. Nothing stands in x∈[-1.3, 1.3] (local) between z = -14 and +2.
4. Optional: the global `envMapIntensity ≤ 0.45` pass that runs after the world build also catches rooftop materials. That is fine. Bulbs, neon, pool, onyx bar and sconces are emissive or `MeshBasic` and `toneMapped: false`, so they still bloom at `bth = 1.15`.

## What is on the deck (local coordinates; -z = north / bay)

- **Deck**: Poly Haven `wood_floor_deck` PBR (diffuse, normal, roughness) over a terrazzo podium ring, with a rosemary/lavender hedge strip outside the glass.
- **Balustrade**: frameless toughened glass panes (instanced) set in a bronze base shoe, with a bronze cap rail.
- **North lounge** (bay view), two conversation pits at x = ±7.4, z ≈ -10.4. Each has a modern teak + linen modular sofa (procedural; Poly Haven `rough_linen` fabric), 2× `modern_arm_chair_01`, `coffee_table_round_01` (marble/chrome), `side_table_01`, a rug, `Lantern_01` hurricane lanterns, a champagne bucket with flutes, and pillar candles.
- **Birthday cake table** at (2.7, -12.2), just right of her stop point. Pedestal table with a draped linen cloth and a gold cake stand. The bottom tier is white fondant with pearl piping and a blush ribbon. The top tier is Poly Haven `strawberry_chocolate_cake` (scaled ×1.75) with 9 spiral candles (flame sprites). Plates, flutes and a knife complete the table. A balloon bouquet (latex + gold foil + foil star) is tied beside it.
- **Bar** (west) under a black-steel pergola with teak louvres and **bougainvillea**. The counter is fluted bronze with a marble top and an LED strip. The back bar has a backlit onyx wall and glass shelves of `wine_bottles_01`. There are 6 leather/chrome stools and 4 glass pendant globes.
- **Pool** (east, x 5.6–12, z -3.4–8.6): a recessed infinity-edge pool with tiled walls, rippling water, underwater light pucks, a chrome ladder, and 2 teak sun loungers.
- **South lounge** under the sign: a long banquette (2 sofas), a linear fire table with ember beads, and 2 armchairs.
- **Planting**: 3 coconut palms in charcoal planters (project's existing `assets/models/palm_coconut.glb`), olive-like `potted_plant_01` trees at the north corners, and `potted_plant_02` greens.
- **Back of house**: the stair/lift bulkhead (SW) has a bronze glazed door, sconces and roof vents. The HVAC (SE) sits behind a teak louvre screen: 3 split condensers and 2 twin-fan condensers on a concrete plinth, plus a duct.
- **Festoon lights**: 10 steel masts, with criss-cross and perimeter catenary spans of about 300 real bulbs (glass globe + filament + socket, instanced) and additive halos. On `phase.lights` they light up as a ripple outward from Christelle's start point. The same phase also turns on the candles, pool, bar LED, onyx wall, pendants, sconces and fire table.
- **Neon sign**: rebuilt as free-standing neon script on an open steel frame with black raceways. There is no billboard panel. Unlit glass tubes are always visible. `phase.sign` lights the letters one by one with an ignition flicker. Each line's font size is auto-fitted by `measureText`, so the text can't be clipped whatever font loads. The canvas is redrawn once `Playfair Display` / `DM Sans` have loaded. `makeNeonSign(lines)` and `SIGN_LINES` are exported if you want other copy.
- **Real-time lights: exactly 4 PointLights**: two warm festoon fills (north lounge, bar/south), the cake candle light (flickers) and the pink sign spill. Everything else is emissive.

## Recommended finale camera framings (main.js `updateFinale`)

Notation: `o = rooftop.origin` (hotel centre at deck height), `H = rooftop.H`, `stopZ = o.z - rooftop.hd + 3.2` (= o.z - 13.3). The sun is `LAYOUT.sunDir = (0.76, 0.1, -0.65)`, which is NE, over the bay.

**C. Hero portrait (end card).** Christelle is on the left third with the sunset bay behind her. The right half is open sky and water for the HTML card, with the cake table centre-right just below it.
```js
pos  = new THREE.Vector3(o.x - 2.7, H + 1.45, stopZ + 3.8);
look = new THREE.Vector3(o.x - 2.7 + 0.76 * 30, H + 2.9, stopZ + 3.8 - 0.65 * 30);   // straight down LAYOUT.sunDir
fov  = 46;
// slow push: lerp pos toward (o.x - 2.2, H + 1.5, stopZ + 3.1) over ~10 s; keep look fixed
```
For this shot, turn her toward the sun: `player.heading` such that she faces (0.76, -0.65) in (x, z).
If your heading convention matches `Math.PI/2` = north (-z), that is `player.heading = Math.atan2(0.65, 0.76) ≈ 0.707`. Please check this against the rig.

**B. Exterior crane over the bay**, looking back at the lit deck and the neon. The camera starts NE over the water, so the sunset is behind it and the sign faces it.
```js
pos  = new THREE.Vector3(o.x + 30, H + 9, o.z - 40);       // animate e.g. from (o.x + 42, H + 18, o.z - 52)
look = new THREE.Vector3(o.x - 1, H + 3.2, o.z + 1);
fov  = 44;
```
The current crane (`ang -0.95 → -0.40`, `rad 46 → 34`) also works with this set (see `rooftop_crane`).

**A. Follow** (unchanged): `pos = (player.x + 0.75, H + 1.6, player.z + 2.6)`, `look = (player.x - 1.2, H + 2.6…7.6, player.z - 25)`. The walk path, the lanterns at x = ±2 and the cake table frame her.

**Portrait looking back at the sign** (alternative end shot, used for `rooftop_portrait`):
`pos = (o.x + 0.9, H + 1.65, o.z - hd + 1.4)`, `look = (o.x - 0.4, H + 3.2, o.z + hd)`, `fov = 50`.

## Test page

`rooftop_test.html?view=crane|portrait|finaleC|finaleB|follow|cake|bar|south|hvac|top|orbit&lights=0..1&sign=0..1&anim=1&hud=0`.
The page builds a stand-in hotel, bay and city, with HDRI env/background, ACES tone mapping at exposure 0.8 and bloom matching main.js. `anim=1` plays the lights/sign sequence.

## Assets (`assets/rooftop/`, about 5.9 MB total)

All GLBs went through `gltf-transform optimize --compress draco --texture-compress webp --texture-size 1024`. They decode with the three r170 DRACO decoder from jsDelivr. Textures are 1k WebP.

## Credits

**Poly Haven (CC0, https://polyhaven.com)**
- Modern Arm Chair 01 — Vibrant Nordic
- Coffee Table Round 01 — Ulan Cabanilla
- Side Table 01 — James Ray Cock
- Potted Plant 01, Potted Plant 02 — Rico Cilliers
- Strawberry Chocolate Cake — Kuutti Siitonen
- Wine Bottles 01 — Rico Cilliers, Jurita Burger
- Lantern 01 — Rajil Jose Macatangay
- Textures: Wood Floor Deck (Dimitrios Savva), Rough Linen (colormass, Rico Cilliers), Marble 01 (Rob Tuytel), Terrazzo Tiles (Amal Kumar)

**Sketchfab via Objaverse (allenai/objaverse on Hugging Face), CC BY 4.0. Attribution required.**
- "Industrial Air Conditioner" by HusarL — https://sketchfab.com/3d-models/industrial-air-conditioner-82797367c2b94fb1981e556577a3c898 (→ `ac_condenser_twin.glb`)
- "Air conditioner external unit | Game-ready model" by GhInko — https://sketchfab.com/3d-models/air-conditioner-external-unit-game-ready-model-b7a9a04e62144bdc85d5580e594b0b22 (→ `ac_condenser_unit.glb`)
- Reused from the project (already in `assets/models/`): "Coconut Palm" by evolveduk, CC BY 4.0 — https://sketchfab.com/3d-models/coconut-palm-26e787f2ff2e4c0fb004c3b0210805a3

Please add these lines to `ATTRIBUTION.md`, which I have not edited. The palm credit was missing there too.

Everything else is procedural (Three.js r170, MIT): sofas, loungers, stools, pergola, bougainvillea, balloons, champagne set, cake stand and tier, festoon bulbs, pool, bulkhead, screen and neon.
