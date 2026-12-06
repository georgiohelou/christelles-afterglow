# Helicopter finale: integration notes (`src/heli.js`)

Christelle walks up to the champagne-gold helicopter hovering over the marina and fires a gold grapple line at it.
She is reeled up and climbs into the cabin (short letterboxed cutscene). Then you fly it across the bay and settle it
on the glowing pad on the Hotel 04 roof. The rotors spin down, she steps out, and `onLanded()` fires. That callback
should start the existing rooftop birthday finale.

The module never edits game state on its own, apart from three things:
- `player.x/z/y/heading` is set to her spot on the roof right before `onLanded()`.
- Her rig's position and visibility change while the heli is active.
- `document.body.classList` gets `cinematic` toggled for the letterbox.

## Model and licence

`assets/heli/jetranger.glb` (240 KB, Draco). The source is **"Jet Ranger" by rtulloch**, licensed **CC BY 4.0**:
https://sketchfab.com/3d-models/jet-ranger-742d79bd765146339a8178d79051913d. It was taken from the Objaverse HF mirror.
The licence was checked in `metadata/000-*.json.gz` (`license: "by"`), and the GLB's own `asset.extras.license`
also says CC-BY-4.0. The source has no textures, logos or brand marks. At load time every material is replaced:
- champagne-gold metallic clearcoat on the body
- an ivory tail boom
- gold pinstripes
- graphite rotors
- smoked glass

The main and tail rotors are found from mesh bounds and re-pivoted. All meshes are merged into about 12 draw calls.

**Add to `ATTRIBUTION.md`:**
`Helicopter: "Jet Ranger" by rtulloch (https://sketchfab.com/3d-models/jet-ranger-742d79bd765146339a8178d79051913d), CC BY 4.0, recoloured.`
The same text is in `assets/heli/ATTRIBUTION.txt`.

## Controls

| Phase | Input |
|---|---|
| On foot, within 35 m of the hovering heli | The **G · GRAPPLE** prompt appears. Press **G**. A **left-click while aiming** also works if you pass `isAiming` (see below). |
| Flying | **W / S**: fly forward / brake and back up. **A / D**: yaw. **Space**: climb. **Shift** or **Q**: descend. Ctrl and C are deliberately not used: Ctrl+W closes the tab and C is the camera toggle. Arrow keys also work. The mouse orbits the chase camera while the pointer is locked and re-centres after 1.5 s. |
| Landing | **Auto-assist:** within 25 m of the pad, below 20 m above the roof and slower than 8 m/s (29 km/h), the heli steers itself over the pad centre and descends on its own. Shift or Q sinks faster. **Hold** Space for 0.5 s to abort. The readout (ALT · KM/H · PAD distance plus a hint line such as SLOW DOWN, DESCEND or AUTO-LANDING) sits above the objective bar. |

Forgiving rules:
- Touching the water, or a hard impact (more than 13 m/s into a wall, or sinking faster than 9 m/s), fades out and respawns the heli hovering just north of the hotel at (82.5, 62, -50), nose toward it.
- Bumping a building slowly just slides along it.
- Leaving the play area gently pushes you back.
- Touching down anywhere on the hotel roof also counts as landing (it drifts onto the pad).

Buildings use AABB collision against `world.solids`. The hotel's top counts as the deck height, 44.9. The rooftop
neon sign is an extra obstacle.

## Wiring it into `main.js` (about 15 lines)

```js
import { createHeli } from './heli.js';

// after rig, player, keys, world, audio exist:
const heli = createHeli({
  THREE, scene, camera, keys,
  solids: world.solids,
  getRig: () => rig,
  getPlayer: () => player,
  setPlayerVisible: v => { rig.root.visible = v; },
  isOnFoot: () => mode === 'play' && !activeCar,
  isAiming: () => !!combat?.state.aiming,                // optional: left-click while aiming also grapples
  // audioCtx: <your AudioContext>, audioOut: <your master GainNode>  // optional, so the SOUND toggle applies
  hud: {
    toast, subtitle,
    setObjective: (title, copy) => { $('mission-title').textContent = title; $('mission-copy').textContent = copy; },
  },
  onStart: () => { marker.visible = false; },            // optional
  onLanded: () => { startFinale(); },                    // existing rooftop finale
});
heli.ready.then(() => heli.spawn(-20, 18, -75, 0));     // over the marina; door faces the promenade
```

In `update(dt)`, call it **every frame, in every mode**. It keeps the rotors, sound and downwash alive and runs its
own timers:

```js
const heliActive = heli.update(dt);
...
} else if (mode === 'play') {
  if (!heliActive) {
    /* existing car / on-foot code */
  }
}
...
if (!heliActive) updateCamera(dt);   // the heli drives the camera during grapple / boarding / flying / landing
```

Things to know:
- `heli.update(dt)` returns `true` while it owns the camera and Christelle. That covers `grapple`, `boarding`,
  `flying`, `landing`, and `landed` until `onLanded()` is called. After that it returns `false`, so `updateFinale()`
  can take over the camera immediately.
- `startFinale()` puts up the fade. The heli hides itself 1.0 s after `onLanded()`, while the screen is dark, so its
  rotor does not cut through the string lights. To keep it parked there instead, pass `config: { hideAfterLanding: false }`.
- `heli.position` is a live `Vector3`: the same object every frame, in world space, at the skids. `heli.getPos()` returns a `{x, y, z, heading}` copy.
- The module does **not** move `player.x/z` while flying, so the third signal marker can't trigger mid-air. For the
  minimap or shadows during flight, use `heli.isActive() ? heli.position : actorPos()`. `heli.heading` uses the same
  convention as `player.heading`.
- Gate it with `heli.setEnabled(missionStage >= N)` if the helicopter should only be grappleable at a certain point in
  the story. You can also call `heli.spawn(...)` only at that point. Until `spawn()` is called, the heli stays invisible.
- `G` is not bound to anything else in `main.js`. While the heli is active, don't handle `E` (interact). It's harmless
  anyway, because `interact()` only acts on nearby cars and `player` stays on the promenade.
- Sound: by default it makes its own `AudioContext` on the first key or pointer press. Pass `audioCtx` and
  `audioOut` (the master gain) so the SOUND button mutes it, or call `heli.setMuted(bool)`.
- To silence the car engine while flying, call `audio.engine(0, 0, false)` when `heliActive` is true.

## API

`createHeli(opts)` returns:
- `ready`: a Promise that resolves once the model is built. It falls back to a simple procedural heli if the GLB fails.
- `spawn(x, y, z, heading = 0)`: shows the heli hovering there in the `idle` state.
- `update(dt)`: returns a boolean, `true` while it controls the camera and player.
- `state`: one of `'idle' | 'grapple' | 'boarding' | 'flying' | 'landing' | 'landed'`.
- `isActive()`, `inRange()`, `tryGrapple()` (for a custom trigger such as combat's fire button).
- `position` (a `Vector3`), `heading`, `velocity`, `group`.
- `setEnabled(bool)`, `setMuted(bool)`, `hide()`, `dispose()`.
- `opts.config` overrides: `spawn`, `pad {x,z,y,r}` (default `{82.5, -2.5, 44.9, 6}`), `respawn`, `grappleRange`,
  `maxFwd`, `climb`, `sink`, `bounds`, `hideAfterLanding`, and so on.
- `opts.isWater(x, z)`: by default, `z < -53` excluding the pier.
- `opts.extraSolids`: by default, the rooftop sign.

## Visual details

- Rotor blur: above about 70 % RPM the blades are hidden and replaced by soft, semi-transparent discs with blade ghosts.
- Nav lights: red and green, a white tail strobe and a red beacon. There is also a warm cabin glow and a
  searchlight (one SpotLight) while flying.
- Downwash: when the heli is below about 20 m, mist particles and a rippling ring spread over the water. It turns warm
  dust over roofs and streets.
- Pad marker: a large (about 15.6 m) glowing gold "H" circle with a pulse ring and a soft light pillar. The pillar fades as the camera comes within about 75 m, so it never blooms to white. It is visible only while flying.
- During heli flight, hide `main.js`'s own mission marker beam: `marker.visible = !!missionMarker && !heli.isActive()`. Flying through its 70 m additive beam is what whited out the screen in review #6.
- heli.js injects no `<img>` elements. The broken-image glyph seen in flight comes from somewhere else (probably hud.js).
- Rotor audio: WebAudio filtered noise chopped at blade-pass frequency, a low thump and a turbine whine. It scales with
  RPM and distance, and spins down on landing.

## Test page

`heli_test.html` contains water, a box hotel with its deck, the real Christelle rig and the HDR environment.
`window.__heli.s()` reports the state.
