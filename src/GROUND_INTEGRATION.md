# Ground / roads integration (`src/ground.js`)

Photographic ground for Afterglow: wet asphalt, warm stone pavers, limestone/granite curbs, worn road paint,
crosswalks, stop lines, manholes, drains and a slab promenade. Everything uses **world-space UVs**
(triplanar on vertical faces), so tiling is identical on planes of any size and seams between overlapping
planes disappear.

Test page: `ground_test.html?view=marina|marina2|junction|junction2|promenade|close|top`
(extra params: `wet=0..1`, `pud=0..1`, `orig` = original world.js look, `noplanar` = no mirror reuse).

## Integration (main.js, after `buildWorld` / `buildMarina`)

```js
import { createGroundMaterials, buildRoadDetails, applyToWorld, DEFAULT_LAYOUT } from './ground.js';

const ground = createGroundMaterials(THREE, renderer, { wetness: 0.85, puddles: 0.45 });
applyToWorld(scene, ground, { reflector: world.water });   // swap materials, hide old markings/curbs, cut sidewalks at crossings
buildRoadDetails(scene, DEFAULT_LAYOUT, ground);           // markings, curbs, manholes, drains, promenade bands
wet.visible = false;                                       // the old additive "wet streets" overlay is now redundant (see caveats)

// in the frame loop (anywhere before composer.render):
ground.update(elapsed);
```

Runtime controls: `ground.setWetness(0..1)`, `ground.setPuddles(0..1)`, `ground.setReflectionStrength(s)`,
`ground.setReflector(null)` (disable mirror reuse), `ground.dispose()`.

`applyToWorld` returns a report, e.g. `{asphalt:10, sidewalk:18, promenade:1, ground:1, hidden:5, cut:18}`.
Options: `hideOldMarkings`, `hideOldCurbs`, `cutSidewalks`, `lot` (all default `true`).

## What it builds

| Material | Source (Poly Haven, CC0) | Notes |
|---|---|---|
| `asphalt` | asphalt_02 (2k diff / nor_gl / arm) | 3 m tile, macro variation, tyre-wear + oil stains from a layout mask |
| `sidewalk` | rectangular_paving (1k) | 2 m tile, rotated 90° |
| `promenade` | granite_tile_04 (1k) | 3.6 m tile (≈ 70 cm limestone slabs), warm tint |
| `curb`, `band` | granite_tile (1k) | bevelled extruded curbs; granite border/cross bands on the promenade |
| `lot` | rectangular_paving | dark pavers for the big base plane |
| `markings` | procedural | worn paint (chipped, faded in wheel paths), vertex-coloured white/yellow |
| `manhole`, `drain` | procedural canvas | cast-iron cover / gutter grate, bump mapped |

Wetness: porous surfaces darken (albedo x0.38 at full wet), roughness drops, a flat clear-coat layer acts as
the water film; puddles (world-noise, biased to gutters and wheel ruts via the layout mask) go mirror-smooth
with flattened normals and a damp halo. With a reflector, puddles and the wet film also sample the bay
mirror's render target (normal-distorted, Fresnel-weighted) — so neon, lamps and the pink sky reflect.

Markings: double solid yellow centre + dashed white lane lines + white edge lines on avenues/streets;
dashed white centre, white promenade-side edge and yellow median-side edge on Marina Drive; stop lines on
approaches; zebra crossings on every leg of every intersection and across Marina Drive at each avenue.

## Reflection tuning (critic feedback: "mirror roads, ghost buildings, hard light pools")

ground.js planar reflection now:
- **patchy**: the wet film only reflects in low-frequency damp patches (15–100 %), puddles are separate noise blobs biased to gutters/ruts;
- **blurred by roughness**: 8-tap rotated disc in mirror space, radius 0.002→0.045 (×w) as roughness goes 0.03→0.6 — puddles stay crisp, film is a soft smear;
- **angle fade**: Schlick Fresnel × `smoothstep(0.75, 0.25, V.y)` → nothing when looking steeply down;
- **per-surface cut**: `reflMul` asphalt 1.0, sidewalk 0.2, promenade 0.25, base lot 0.15, curbs 0.1 (≈80 % cut on pavers);
- **soft light pools**: reflected radiance is compressed `c / (1 + max(c)·0.35)` outside puddles so lamps/neon become glows, not copies.
Knobs: `ground.setWetness()`, `ground.setPuddles()`, `ground.setReflectionStrength()`; per material `mat.userData.ground.uniforms.uReflMul.value`.

### If you keep main.js's additive "wet streets" overlay instead

Drop-in replacement for the overlay `fragmentShader` in main.js (same uniforms: `tDiffuse`, `tPuddle`, `uTime`; same vertex shader). It cuts reflections on sidewalks/promenade by ~80 %, blurs by an implied roughness, fades at steep angles and makes the mask patchy. Use it **only if `applyToWorld` is called without `reflector`** — otherwise hide the overlay (`wet.visible = false`).

```glsl
uniform sampler2D tDiffuse; uniform sampler2D tPuddle; uniform float uTime; varying vec4 vUv; varying vec3 vW;
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float v=0.0,a=0.5; for(int i=0;i<4;i++){ v+=a*vn(p); p=p*2.03+11.7; a*=0.5; } return v/0.9375; }
// 1 on asphalt, 0 on sidewalks/promenade (LAYOUT: avenues x∈{-110,-55,0,55,110} w13, streets z∈{-30,35,100,165} w12, Marina z -49.4..-39.4)
float onRoad(vec2 p){
  float r = step(-49.4, p.y) * step(p.y, -39.4);
  for (int i = 0; i < 5; i++) { float x0 = -110.0 + 55.0*float(i); r = max(r, step(abs(p.x-x0), 6.5) * step(-36.0, p.y)); }
  for (int i = 0; i < 4; i++) { float z0 = (i==0) ? -30.0 : 35.0 + 65.0*float(i-1); r = max(r, step(abs(p.y-z0), 6.0)); }
  return r;
}
void main(){
  if (vW.z < -52.8) discard;
  vec3 V = normalize(cameraPosition - vW);
  float road = onRoad(vW.xz);
  float surf = mix(0.2, 1.0, road);                                     // sidewalks reflect ~20 %
  float puddle = smoothstep(0.55, 0.75, texture2D(tPuddle, vW.xz/46.0).r * 0.6 + fbm(vW.xz*0.085+7.3)*0.55) * mix(0.35, 1.0, road);
  float patchy = smoothstep(0.38, 0.72, fbm(vW.xz*0.06 + 19.0));
  float film = 0.22 * mix(0.15, 1.0, patchy);                           // damp asphalt, not a mirror
  float rough = mix(0.45, 0.03, puddle);
  float rad = mix(0.002, 0.045, smoothstep(0.03, 0.6, rough)) * vUv.w;
  float a0 = h21(gl_FragCoord.xy) * 6.2831;
  vec4 uv = vUv; uv.x += sin(vW.x*1.7 + uTime*0.8) * cos(vW.z*1.3 - uTime*0.6) * 0.0015 * puddle * uv.w;
  vec3 refl = texture2DProj(tDiffuse, uv).rgb * 0.2;
  for (int k = 0; k < 8; k++){ float a = a0 + float(k)*2.3999632, r = sqrt((float(k)+0.5)/8.0);
    refl += texture2DProj(tDiffuse, uv + vec4(cos(a)*r*rad, sin(a)*r*rad*0.6, 0.0, 0.0)).rgb * 0.1; }
  refl = refl / (1.0 + max(max(refl.r,refl.g),refl.b) * 0.35 * (1.0 - puddle*0.6));   // soft light pools
  float lum = dot(refl, vec3(0.3, 0.55, 0.15));
  vec3 col = refl * mix(0.16, 1.0, smoothstep(0.5, 1.8, lum));          // keep lamps/neon, mute broad sky
  float fres = (0.02 + 0.98*pow(1.0 - clamp(V.y, 0.0, 1.0), 5.0)) * smoothstep(0.75, 0.25, V.y);
  gl_FragColor = vec4(col * clamp(puddle + film, 0.0, 1.0) * surf * fres * 1.6, 1.0);
}
```

## Caveats

- **Matching is by colour.** `applyToWorld` identifies world.js meshes by their original material colours
  (asphalt `0x120e17`, walkMat `0x33242f`, paver `0x8c7280`, base ground `0x1a1220`, curb `0xcfb9b8`,
  markings `0x9c8c86`/`0xbfb2ae`/`0xd9a64a` on 0.02 m-tall boxes). If those colours change in world.js, update
  `applyToWorld`. Run it before anything else re-tints those materials.
- **Run after `buildWorld`** and before the `scene.traverse` that caps `envMapIntensity` — that cap skips
  MeshPhysicalMaterial anyway. Note: in r170 `scene.environmentIntensity` overrides `material.envMapIntensity`
  for every Standard material without its own `envMap`, so that cap actually has no effect; ground.js uses its
  own `uEnvSpec`/`uEnvDiff` gains instead.
- **Old wet overlay:** keep main.js's additive `wet` mesh hidden when a reflector is passed, or reflections
  double up. If you prefer the old overlay, call `applyToWorld(scene, ground)` without `reflector`.
- **Reflector feedback:** `setReflector` wraps `water.onBeforeRender` so the ground uses a black texture while
  the mirror renders (avoids a framebuffer feedback loop). The mirror plane is at y = -0.35, the road at ~0.03:
  reflections are ~0.4 m offset — invisible in puddles. Reflections are one frame behind (same as before).
- **Sidewalk cutting** replaces the geometry of the long sidewalk strips (they no longer run across road
  crossings, so the zebra crossings show). The meshes, positions and materials remain; only `geometry` changes.
- **Heights:** markings sit at y 0.032–0.042 with polygon offset; curbs top out at y 0.12 (sidewalks at
  0.06), so curbs read as a 5–6 cm granite edge. Nothing touches collision/physics.
- **Cost:** ~9 MeshPhysicalMaterial programs (clearcoat on). One 2048×1536 canvas mask, 2k asphalt + 1k
  others (≈15 MB on disk). Markings, curbs and bands are each one merged draw call; manholes/drains instanced.
- The layout mask covers x −200..200, z −60..210; outside it there is no tyre wear / gutter bias.
- On some ANGLE/Metal headless setups the console shows `MeshDepthMaterial VALIDATE_STATUS false` — this is
  pre-existing (it also appears with `?orig`), not caused by ground.js.

## Credits

All textures CC0 from [Poly Haven](https://polyhaven.com):
- asphalt_02 — Rob Tuytel
- rectangular_paving — Dimitrios Savva
- granite_tile_04 — Amal Kumar
- granite_tile — Charlotte Baglioni

Manhole, drain grate, paint wear and the tyre-wear/puddle layout mask are generated procedurally in ground.js.
