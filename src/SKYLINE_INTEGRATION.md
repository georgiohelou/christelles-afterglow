# Skyline integration (`src/skyline.js`)

`buildSkyline()` draws everything across the bay: towers, mid-rise and Levantine low-rise blocks, cranes, the sea wall, the ground behind the shore, four Mount Lebanon ridges (the highest has a snow-tipped crest), village, street and corniche lights, moving car lights, red aviation beacons, and light columns on the water. It uses no external assets. All geometry and shading are procedural.

## 1. Disable the old skyline and hills

Line numbers are from the current files. Search for the quoted comments to find the code.

**world.js**, section `// ---------- Far skyline across the bay ----------` (about lines 266–300):
- Remove or skip `farGround`, `farWall`, `shoreLights`, `farMats`, `bandTex`, and the whole `for (let i = 0; i < 120; i++) { ... }` tower loop, including its setback crowns, spires, crown bands and beacon spheres.
- Keep `const beacons = []` and the `world.beacons = beacons` assignment (about line 477). main.js line ~612 iterates `world.beacons`, and an empty array is harmless. `streakX` is unused elsewhere and can go.
- Easiest way: wrap the block in `if (!opts?.newSkyline) { ... }`, or delete it.

**marina.js**, section `// ---- distant hills behind the skyline ----` (about lines 232–237): remove the `hillGeo` / `hills` mesh.

Leave the water `Reflector` alone. The new skyline appears in its reflection automatically.

## 2. Call it (main.js)

```js
import { buildSkyline } from './skyline.js';
// after buildWorld()/buildMarina():
const skyline = buildSkyline(scene, { sunDir: LAYOUT.sunDir, shoreZ: -330 });
// in the frame loop (anywhere before composer.render()):
skyline.update(dt, elapsed);
```

- The skyline finds the HDR `skyDome` by itself: it looks for any mesh whose material has `uniforms.tSky` and `uRot`. It then copies `tSky`, `uRot` and `uExposure`, so its haze and glass reflections always match the visible sky. Until the HDR loads it uses a procedural fallback. You can also pass `{ skyDome }` explicitly.
- The materials are `ShaderMaterial`s that do their own aerial perspective, so `scene.fog` does not affect them. They output linear HDR, so ACES and bloom work as before. Most lit windows stay below the 1.15 bloom threshold; the brightest panes, beacons and lamps cross it and glow softly.
- **Important:** main.js lines ~118–119 traverse the scene to clamp `envMapIntensity` on `MeshStandardMaterial`s. This doesn't touch the skyline (it has no standard materials), so call order doesn't matter.
- Options:
  - `haze` (default `0.0011`): aerial-perspective density.
  - `lights` (default `1`): global light multiplier. It can also be changed live via `skyline.uniforms.uLights.value`, for example to ramp the city lights on at dusk.
  - `seed`: changes the layout.
  - `waterY` (default `-0.35`).
  - `THREE`: optional; the module imports `three` itself.
- Returns `{ update(dt, t), objects, group, uniforms, stats, dispose() }`.

## 3. Cost

- 5 draw calls: buildings (one merged mesh, about 23k triangles), ridges, ground, one `Points` object with about 14.6k lights, and water streaks. Each is drawn again in the bay reflector pass, for 10 in total, well under the 80 budget.
- No textures and no loading time.
- The window grid is box-filtered with `fwidth` and fades to its average lit value when cells drop below about 2 px, so distant facades don't shimmer or show moiré.

## 4. Layout notes

- The downtown core and the hero towers follow the line from the promenade camera to the sun (x ≈ 260 at the shore), so the slim towers stand out against the glow. Both the promenade and the rooftop views see them.
- The ridges are lowered in a broad valley along the sun's azimuth, so the photographed sun is not hidden.
- The ridges run from about x = −1350 to 1950 at z = −580, −800, −1050 and −1330, and the ground covers z < −330.

## 5. Test page

`skyline_test.html` copies the renderer, post-processing, fog, HDR dome and water reflector from main.js and world.js. Views: `?view=ground|ground2|ground3|roof|roof2|tele`. `window.__setView(name)` switches the view.

## Credits

All skyline content is original procedural code written for Afterglow, with no third-party models or textures. The sky it samples is the existing Poly Haven "The Sky Is On Fire" HDR (CC0), which is already credited in ATTRIBUTION.md.
