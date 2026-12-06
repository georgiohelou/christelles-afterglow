# postfx.js integration (main.js)

`src/postfx.js` replaces main.js's composer block (RenderPass, UnrealBloomPass, OutputPass and the grade ShaderPass). It renders:

| Stage | What it does | high | medium |
|---|---|---|---|
| G-buffer | Half-res depth and normals for AO/DOF. Sprites, Points, Lines, transparent or no-depth-write materials, the BackSide sky dome and the **Reflector are hidden** here, so the water/wet-street mirror is never re-rendered with an override material, and glow sprites do not leave AO halos. The shadow map is not refreshed for this render. | on | only for DOF |
| GTAO | three's `GTAOPass` fed our G-buffer, radius 3 m (city scale), 12 samples, AO^1.8, Poisson denoise. AO is applied **violet-tinted**, faded out from 45 m to 140 m, and kept off bright emitters (lum > 1.2–4), so lights and neon don't go grey. | 0.5× res | off |
| Scene | MSAA half-float render (4× on high, so alpha-to-coverage foliage works). Only this target is multisampled; the rest of the chain is single-sample, so there is no MSAA resolve at every pass. The shadow map renders **once per frame**: the Reflector's nested render reuses it instead of re-rendering it. | 4× MSAA, DPR ≤ 1.75 | 2× MSAA, DPR ≤ 1.25 |
| Streak | Quarter-res anamorphic horizontal streak from very bright lights only (> 2.4 HDR). Tinted blue-violet. | on | off |
| Bloom | UnrealBloomPass with threshold 1.1 and a **soft knee** (smoothWidth 0.35), so only lights, sun and neon bloom. The widest mips are tinted rose. | full | 0.75× |
| DOF | Depth-aware golden-angle gather (32/20 taps), larger blur in front of the focus point. Runs only while `setCinematic(true)`. This is our own pass, not BokehPass: BokehPass would render the scene a third time with an override material, which would also re-trigger the Reflector. | | |
| Final | Edge-only chromatic aberration (corners only, about 1–2 px) → tone mapping that follows `renderer.toneMapping` (ACES) at `renderer.toneMappingExposure` → sRGB → **procedural 32³ 3D LUT** (violet shadow lift, warm rose highlights, light S-curve, calmer greens, skin hues 8–48° protected) → soft plum vignette → mid-tone film grain and dither. | | |
| AA | Post-tonemap anti-aliasing on the display image, which catches shader and specular aliasing that MSAA misses. `params.aa` can override it with `'smaa'`, `'fxaa'` or `'none'`. | SMAA | FXAA |
| Fog | A global `THREE.ShaderChunk` fog patch: height-attenuated exp² fog (thins above about 55 m). Its colour shifts to pink-violet at the horizon and to rose toward the sun. It reuses `scene.fog` (FogExp2) colour and density as live uniforms. | | |

**Default quality is `medium`** (cheap: no GTAO, no streak, FXAA, DPR ≤ 1.25, 2× MSAA, which costs little on Apple TBDR GPUs). `high` is opt-in with `?q=high` or `fx.setQuality('high')`.

**Auto quality:** fps is measured from rAF over 2 s windows and ignores the first window. After two consecutive windows under 45 fps on `high`, the pipeline drops to `medium` once and does not bounce back. `setQuality()` disables auto mode.

## Steps

1. **Imports.** Add `import { createPostFX, applyLightingPreset } from './postfx.js';`. You can delete the imports of `EffectComposer`, `RenderPass`, `UnrealBloomPass`, `OutputPass` and `ShaderPass`, unless other code still uses them.

2. **Replace the composer block.** Delete everything from `const rt = new THREE.WebGLRenderTarget(...` through `composer.addPass(grade);` (the grade ShaderPass included). Put this in its place, after `camera` is created. Keep `scene.fog = new THREE.FogExp2(0x47204f, 0.0024)` above it, because the new fog reads its colour and density:
   ```js
   const fx = createPostFX({ THREE, renderer, scene, camera,
     sizes: { width: innerWidth, height: innerHeight },
     options: {
       quality: params.get('q') || 'medium',          // 'high' | 'medium'
       autoQuality: params.get('q') === 'high',       // watchdog only matters when starting on high
       bloomStrength: Number(params.get('bloom') ?? 0.34),
       bloomThreshold: Number(params.get('bth') ?? 1.1),
       fogOptions: { sunDir: LAYOUT.sunDir },
     } });
   const composer = fx.composer;   // only if something else still references `composer`
   ```
   Do this **before the first frame renders**, because the fog chunk patch must land before materials compile. That position in main.js already satisfies this. `createPostFX` sets `renderer.setPixelRatio` itself (DPR cap for each quality level), so `DPR` in main.js is no longer used for the post chain. The `exp`, `sky` and `env` URL params work as before. `bloom` and `bth` are passed in as shown above.

3. **Optional (recommended): lighting preset.** After `sun`, the hemisphere light and `rim` are created, add the line below. To call it, assign the hemisphere light to a variable: replace `scene.add(new THREE.HemisphereLight(...))` with `const hemi = new THREE.HemisphereLight(0xc99ae6, 0x140818, 0.4); scene.add(hemi);`.
   ```js
   applyLightingPreset({ THREE, renderer, sun, hemi, rim, quality: fx.params.quality });
   ```
   It switches to `PCFShadowMap` with `shadow.radius` 2.5 (PCFSoft ignores radius). On high it uses 2048² over ±38 m (about 3.7 cm per texel) with bias −0.00025 and normalBias 0.025. On medium it uses 1024² over ±34 m with radius 1.5. It also sets the sun to `0xff9a7c` at 2.3, the hemisphere to `0xc59be8`/`0x1c0b20` at 0.38, and the rim to `0x86b4ff` at 0.45. The values are in `LIGHTING_PRESET`, so tweak them there. PCSS was left out: at this shadow extent, PCF with radius 2.5 gives most of the soft-sunset feel at about a tenth of the cost.

4. **Resize handler.** Replace
   `renderer.setSize(...); composer.setSize(...); bloom.setSize(...); grade.uniforms.uAspect.value = ...`
   with `fx.setSize(innerWidth, innerHeight);`. Keep the camera aspect update. `fx.setSize` also resizes the renderer.

5. **Update loop.** In `update()`, delete `grade.uniforms.uTime.value = elapsed % 10;`. In `animate()`, replace `composer.render();` with `fx.render(dt);`.

6. **Cinematic DOF (finale).** In `startFinale()` add `fx.setCinematic(true);`. In `endFinaleKeepCruising()` add `fx.setCinematic(false);`. Inside `updateFinale` after the camera move, focus on Christelle:
   `fx.setDOF(camera.position.distanceTo(head), ft < 5.6 ? 0.6 : 1.0);`
   Units: `focusDist` is in metres. `aperture` is a blur multiplier: 1 gives a gentle portrait blur, capped at `params.dofMaxBlur` = 10 px × DPR.

7. **CSS vignette.** The post chain now has its own vignette. Lower `.vignette` in `styles.css` (for example to half its alpha) or remove it to avoid a double vignette.

8. **Debug and tuning.** Every field of `fx.params` is live: `aoIntensity`, `aoRadius`, `bloomStrength`, `bloomThreshold`, `bloomKnee`, `streakStrength`, `streakThreshold`, `lutIntensity`, `vignette`, `chromatic`, `grain`, `exposure` (null means use the renderer's). `fx.stats.fps` and `fx.stats.quality` show the watchdog's state. `fx.setQuality('medium')` forces a level.

## Notes / caveats
- The fog patch is global. Any material with `fog: true` gets it, including the hills in marina.js and sprites that keep fog on. Materials with `fog: false` (sky dome, glow sprites, wet overlay, fireworks) are unaffected. Water is a ShaderMaterial without fog and is unaffected too. To skip the patch, pass `options.fog = false`.
- The LUT is built procedurally by `buildGradeLUT(THREE, 32, { lift, warm, contrast, saturation, skinProtect })`. Rebuild it and assign the result to `fx.passes.finalPass.quad.material.uniforms.lut.value` to restyle.
- Test page: `postfx_test.html?pfx=1|0&q=high|medium&light=preset&cine=1&ao=debug`. It builds the real world and marina, three GLB cars and Christelle, from the hero street view.
