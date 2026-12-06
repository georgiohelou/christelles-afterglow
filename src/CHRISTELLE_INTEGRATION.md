# Christelle v2: integration

## One-line swap (src/main.js, line 12)

```js
import { loadChristelle2 as loadChristelle } from './christelle2.js';
```

Nothing else changes. `loadChristelle2()` returns the same rig as `avatarReal.js`: `{ real: true, root, head, hair, update(dt, speed) }`.
- `root` is a `THREE.Group`. Position and rotate it as before.
- `update(dt, speed)` takes speed in m/s. It blends idle, walk, jog and run and sets each clip's playback rate from its measured root-motion speed (walk 1.21, jog 2.27 and fast run 5.38 m/s), so the feet match the ground. It also drives the hair and belt-tail springs.
- `hair` is the hair `SkinnedMesh`, and `head` is the `Bip01_Head` bone.

## What it builds
- **Body, suit and skeleton**: Rocketbox Business_Female_04 (`assets/char/christelle_base.glb`). The ivory texture is warmed and gets a procedural twill detail normal plus sheen. The trousers are flared toward the hem by pushing the lower-leg vertices outward. The shoes are repainted as champagne-gold heels using metalness and roughness maps.
- **Head**: Rocketbox Female_Adult_08 (slim oval face, fair skin, grey-green eyes), bound to the same Bip01 skeleton. Its texture is repainted at runtime: porcelain skin, a natural hairline, dark chocolate scalp hair, a winged liner with lashes, fuller arched brows, blush and contour, and deep red lips. Only A08's eyelash cards are kept.
- **Hair**: a procedural card groom of about 150 alpha-textured strand cards in 6 layers (base, mid, outer, top sweep, side curtain and face-framing locks). Each card follows the real scalp surface and drapes over the measured back and chest surfaces with S-waves. The material is MeshPhysical with an anisotropic highlight along the strands and alpha-to-coverage. The hair is skinned to the head and to three spring "sway" bones hung from Spine2.
- **Gold**: a chunky curb-chain belt and a finer swag chain (instanced links), a medallion, and a hanging tail chain with a teardrop pendant on a spring. There's a cuff and two bangles on the right wrist, a watch on the left wrist, teardrop earrings hung from the measured ear lobes, and a fine necklace with a pendant draped on the neck surface.

## Assets (assets/char2/, 3.6 MB)
| file | source | licence |
|---|---|---|
| head_a08.glb, a08_head_color.jpg, a08_head_normal.png, a08_opacity.png | Microsoft Rocketbox, Female_Adult_08 (FBX converted with FBX2glTF) | MIT, (c) 2020 Microsoft |
| jog.glb (f_run_slow_01), run_fast.glb (f_run_fast_01), run.glb (f_run_neutral, spare) | Microsoft Rocketbox animations, motextr_xy | MIT, (c) 2020 Microsoft |

Everything else (hair, makeup, jewellery, fabric detail) is generated in code.

## Credits line for ATTRIBUTION.md
> Christelle: Microsoft Rocketbox avatars Business_Female_04 and Female_Adult_08, plus Rocketbox female walk, jog and run animations. MIT License, (c) 2020 Microsoft (https://github.com/microsoft/Microsoft-Rocketbox).

## Test page
`christelle_test.html` shows a neutral studio with the HDR environment and a key light, using ACES tone mapping. Query parameters:
- `view` = back | backclose | front | face | side | full | feet | waist | ear
- `speed` (m/s)
- `t` (simulated seconds)
- `turn` (rad/s)
- `live=1` to animate
- `v=1` for the old avatar

## Robustness notes (pass 2)
- Every 2D canvas uses `getContext('2d', { willReadFrequently: true })`, which keeps it CPU-backed. In the full game, GPU-backed canvases returned blank `getImageData` reads. That made every head triangle count as "hair" and painted the face dark.
- Every generated texture is copied into a `THREE.DataTexture` right after drawing, so a GPU-process reset cannot blank it.
- If a canvas read ever comes back blank, the hair mask falls back to the head's 3D geometry.
- A08's lower chest stops just above Business_Female_04's neckline. Two dropped copies of the chest skin (`c2_decollete`) close the dark sliver under the necklace.
- A dark inflated scalp shell (`c2_scalp`) covers every A08 hair-texture triangle, so no light scalp texture shows between the hair cards.
