# Beirut downtown restyle: integration

`src/beirut.js` is a new, self-contained module. It turns 04 Bay's downtown into an original city styled
after Beirut's Central District, Saifi/Gemmayzeh, Zaitunay Bay and the Corniche at sunset. It exports:

- `buildBeirut(scene, ctx)`: builds every downtown block (same footprints as `world.js`, so roads stay
  clear), pushes collision boxes into `solids` (`{x,z,hx,hz,h}`, same format as `world.js`), and adds the
  clock-tower square, the Ottoman serail, Hotel 04's heritage-luxury shell with neon letter signage,
  traffic lights and zebra crossings, and the distant elements (east downtown with the blue-domed mosque
  and the cathedral bell tower, a filler city, Mount Lebanon with village lights, Raouché-like sea arches).
  Returns `{ root, landmarks, stats, update(dt, t), setLitFraction(v) }`.
- `corniche(scene, opts)`: the white-and-blue Corniche railing on a white curb, double-armed lampposts,
  benches, Corniche paving and a Zaitunay-Bay-style timber boardwalk with glass pavilions. It's an
  alternative to `marina.js`'s stone balustrade. Returns `{ root, lamps, update }`.

Test bench: `beirut_test.html?view=0..5` (same render pipeline as `main.js`).

## 1. `main.js`

```js
import { buildBeirut, corniche } from './beirut.js';
// …
const world = buildWorld(scene);                       // with the block loop disabled (see §2)
const beirut = buildBeirut(scene, {
  solids: world.solids, roadsX: LAYOUT.roadsX, roadsZ: LAYOUT.roadsZ,
  hotel: world.hotel, park: world.park,
  // optional toggles (all default true):
  // mountains: false   // if skyline.js already draws mountains
  // rocks, landmarks (mosque + cathedral), filler, streetFurniture, distant
  // hotelSign: false   // keep world.js's 04 signs instead of the neon letters
});
const rooftop = buildRooftop(scene, world.hotel);     // unchanged: the hotel roof stays flat at h = 44
await buildMarina(scene, world);
```

- Call `buildBeirut` **before** the `scene.traverse(... envMapIntensity ...)` line so its materials get the
  same IBL clamp.
- In the animation loop: `beirut.update(dt, elapsed);` (window-light ramp 30 % to 40 %, village-light
  twinkle, TV flicker).
- `camera.layers.enable(1)` must stay. `main.js` already does this. Windows, foliage and small props live on
  layer 1, so the planar water reflection and the shadow map skip them. This is a large perf win.
  Pass `reflectDetail: true` to put them back on layer 0.

## 2. `world.js`: what to disable

1. **The block loop**: `for (const bx of blocksX) for (const bz of blocksZ) { … building(…) … }` (about line
   320). Skip it entirely (e.g. `if (!window.BEIRUT)`).
2. **The hotel body**: `const hb = building(hotel.x, hotel.z, hotel.w, hotel.d, hotel.h, 2, …)` (about line 340).
   Remove it. `buildBeirut` builds the hotel and pushes its solid. Keep `const hotel = {…}` and
   `world.hotel = hotel`.
3. **Hotel pink corner strips** (`strip = new THREE.Mesh(...)` loop right after). Remove them.
4. **Hotel signage** (`vSign`, `entrance`, `hotelSign`): optional. Keep them with `hotelSign: false`, or
   remove them to use the neon letters (italic "HOTEL 04" plus Arabic "فندق 04" on the sea and east faces).
5. **`faceSign(...)` calls** (MARÉE, THE MOON ROOM…): they search `solids` while `buildWorld` runs, before
   the Beirut buildings exist, so they silently do nothing. Delete them for cleanliness. Shop signs now come
   from `beirut.js` (generic EN/FR/AR fascias).
6. Optional: world.js's far skyline across the bay (`for (let i = 0; i < 120; i++)` towers at z −344…−454)
   can stay; it reads as the Jounieh/Dbayeh coast.
7. Keep everything else: ground, roads, Marina Drive, water, the park (`buildBeirut` leaves the park block
   empty), lamps, pier and palms. Palm spots are filtered against `solids` inside `buildWorld`, before the
   Beirut solids exist. That's fine because palms sit on sidewalks and medians.

The low heritage houses on block (−82.5, 2.5) stay under ~16 m, which keeps the opening view open.

## 3. `marina.js`: optional Corniche swap

To use the Corniche railing instead of the stone balustrade, skip the block
`// ---- stone balustrade along the water …` (rail, plinth, balusters, pillars, panels; about lines 114–131) and call:

```js
corniche(scene, { gaps: [[LAYOUT.pierX, 4.6]] });   // options: lampEvery, paving, benches, boardwalk:false|{x0,x1}
```

The Corniche has its own double-armed lamps every 24 m. If you keep marina.js's Poly Haven lamps too,
pass `lampEvery: 48`.

## 4. Coordinates of note (`beirut.landmarks`)

| landmark | where |
|---|---|
| Hotel 04 (heritage-luxury, flat roof at 44 m for the finale) | (82.5, 2.5) |
| Clock-tower square (original design, 31 m, open plaza you can drive through) | (−27.5, 67.5) |
| Ottoman serail with clock pavilion | (−82.5, ~133) |
| Blue-domed mosque, four minarets (68 m) | (290, 6), visible looking east down Marina Drive |
| Cathedral bell tower (48 m) | (258, 87) |
| Raouché-like arches offshore | (−120, −235) |
| Mount Lebanon range, ~700–1500 m inland arc with village lights | x/z ring centred (0, 150) |

Glass towers: (148, 132.5) 20 floors, (27.5, 132.5) 15 floors. Residential slabs: (−148, 67.5), (148, 2.5),
(−148, 132.5). Waterfront row (z ≈ −19.5): 1960s white seafront blocks with rounded corners, wrap-around
balconies, pink neon edge lines, magenta awnings and café tables.

## 5. Performance

- Per block, all walls, trim, roofs and balconies are merged by material: about 10 draws per block.
- Windows are instanced city-wide per module type: reveal, stone surround and sill, frame, interior-mapped
  glass, shutter leaves. That's about 5,000 windows in about 60 draws.
- Props (AC units, tanks, solar heaters, dishes, pots, plants, bougainvillea, jasmine, balusters, café
  furniture, traffic lights) are InstancedMeshes.
- All glows are a single `Points` draw.
- One real light: a warm point light at the clock tower.
- `stats.drawCalls` is about 350 for the module, including the distant parts.

## 6. Credits and licences

All CC0 from Poly Haven (polyhaven.com), downloaded as 1k JPG and stored in `assets/beirut/` (about 8 MB total):

| file | asset | authors | licence |
|---|---|---|---|
| sandstone_blocks_08_{diff,nor_gl,rough}_1k.jpg | Sandstone Blocks 08 | Rob Tuytel | CC0 |
| white_plaster_02_{diff,nor_gl,rough}_1k.jpg | White Plaster 02 | Rob Tuytel | CC0 |
| painted_plaster_wall_{diff,nor_gl,rough}_1k.jpg | Painted Plaster Wall | Amal Kumar | CC0 |
| clay_roof_tiles_02_{diff,nor_gl,rough}_1k.jpg | Clay Roof Tiles 02 | Amal Kumar | CC0 |
| rock_face_03_{diff,nor_gl}_1k.jpg | Rock Face 03 | Dario Barresi, Rico Cilliers | CC0 |

Everything else is procedural and original code: architecture, window modules, louvre and wrought-iron
textures, AC grilles, awnings, shop signs (generic EN/FR/AR words, no real businesses), clock faces,
interior-mapping shader, mountains, rocks and Corniche. The mosque, cathedral and clock tower are original
designs that evoke Beirut's skyline silhouettes; none is a replica.

No Objaverse models are used. Building and facade models there are heavy, mixed-licence and stylistically
inconsistent, and the modular procedural approach gave better control over draw calls and the look.

## 7. Notes from in-game integration (fixes)

- **Black shutters, awnings and signs; invisible iron railings.** In the full game the GPU process can reset
  mid-session (`CONTEXT_LOST_WEBGL` in the console). That wipes every 2D canvas backing store: all of this
  module's canvases reported `isContextLost() === true`, so the `CanvasTexture`s uploaded blank (black, or
  alpha 0 for the railings). Every procedural texture is now snapshotted into a `THREE.DataTexture` right after
  drawing (`ctex()` / `resnap()`), so the textures no longer depend on the canvases and survive WebGL context
  restores.
- Foliage used the shutter material by mistake; it now uses its own white-based material tinted per instance.
- Meshes with alpha-tested or custom-shader materials no longer cast shadows, so the depth pass doesn't
  recompile for them. Window and foliage instancing never cast shadows.
- Look tuning from visual review 2:
  - lit windows 24–34 %
  - canyon shading on the lower floors and less skylight fill on near walls
  - striped magenta/ivory awnings on the waterfront
  - pink (sometimes cyan) neon trim on about 1 in 3 buildings
  - neon shop words (EN/FR/AR) on about 22 % of shopfronts
  - "HOTEL 04" channel letters over the hotel's sea-side entrance, plus the crown sign "HOTEL 04 / فندق 04"
  - glass towers retuned to dark glass with warm office floors (no purple checkerboard)
  - offshore rocks desaturated into the haze
