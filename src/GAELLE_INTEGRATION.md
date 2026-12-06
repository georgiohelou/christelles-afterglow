# Gaelle (src/gaelle.js)

Gaelle is Christelle's blonde best friend. She is built from the Microsoft Rocketbox "Female_Party_01" character
(blonde hair), restyled for a birthday night out:
- a black satin mini dress (a satin sheen comes from a roughness/metalness map)
- a gold sequin neckline and gold metallic knee boots (painted into the texture)
- gold bangles on both wrists, small gold hoop earrings and a gold clutch in her left hand (built in code)

Her assets are in `assets/gaelle/` (about 3 MB). She also uses idle, walk, sit and talk clips from `assets/life/anim/`.
Test page: `gaelle_test.html?mode=idle|wave|cheer|clap|talk|walk|car|exit[&car=<realCars model>][&cam=close|front]`.

## API

```js
import { createGaelle, GAELLE_FINALE_OFFSET } from './gaelle.js';
const gaelle = createGaelle({ THREE, scene });     // starts loading at once; gaelle.ready is a Promise
// each frame (all modes):
gaelle.update(dt);
```

| call | what it does |
|---|---|
| `standAt(x, z, heading, y = 0)` | Takes her out of any car and stands her at the point in the idle pose. Heading uses the game convention: forward = (cos h, 0, -sin h). |
| `walkTo(x, z, cb, speed = 1.25)` | Walks her in a straight line with the stroll clip, then calls `cb()`. |
| `seatIn(car)` | Sits her in the **passenger seat** of `car.mesh`, which is the right-hand seat when the car faces +z (local −x). The seat height and position come from the car's own bounding box, so this works for every realCars or fleet model and for life.js cars. The car's glass is made more see-through (opacity 0.22) while she rides, so she is visible through tinted windows. Set `gaelle.dimGlassWhenSeated = false` to turn that off. |
| `exitCar(car?)` | Stands her about 0.7 m outside the passenger door, facing away from the car. |
| `hide()` | Hides her and restores the car glass. |
| `wave(loop = false)` | Waves once, or keeps waving every few seconds while she stands (good for the pickup). |
| `talk()`, `cheer()`, `clap()`, `idle()` | Gesture clips. Cheer and clap play once and then go back to idle or talk. |
| `lookAt(x, z)` | Turns her smoothly to face a point while she stands. |
| `state`, `position`, `root` | `'hidden'`, `'stand'`, `'walk'` or `'seated'`; her current x/z/heading; her THREE.Group. |

## main.js hooks

```js
// creation (next to the other actors)
const gaelle = createGaelle({ THREE, scene });
window.__boostEnv?.(gaelle.root);            // after `await gaelle.ready`, so her materials get the scene env map

// loop
gaelle.update(dt);

// mission 1 start — pickup at Paloma Café (27.5, -30), she waits on the pavement in front of it
gaelle.standAt(27.5, -26.5, Math.PI / 2);   // facing north toward the café/road; use -Math.PI/2 to face the street side
gaelle.wave(true);

// api.setPassenger(name | null) from the mission engine
setPassenger(name) {
  if (name === 'Gaelle' && activeCar) gaelle.seatIn(activeCar);
  else if (!name) gaelle.exitCar(activeCar);           // stands next to the passenger door
}
// optional nicer pickup: walk to the car first, then sit
//   gaelle.walkTo(doorX, doorZ, () => gaelle.seatIn(activeCar));

// finale — rooftop (rooftop2: origin = hotel centre (82.5, 2.5) at deck height H = 44.9)
const o = rooftop.origin, F = GAELLE_FINALE_OFFSET;
gaelle.standAt(o.x + F.dx, o.z + F.dz, Math.PI, rooftop.H);  // (86.4, 44.9, -9.9)
gaelle.lookAt(o.x + F.faceDx, o.z + F.faceDz);                // turns to Christelle at her balustrade stop (o.x, o.z - 13.3)
gaelle.cheer();                                               // when the sign lights up; then .clap() / .talk()
```

Recommended finale position: **(o.x + 3.9, H, o.z − 12.4) = (86.4, 44.9, −9.9)**. This is just east of the
cake table at (o.x + 2.7, o.z − 12.2) and about 4 m to Christelle's right at her stop point
(o.x, o.z − 13.3), close enough to share the crane shot. She faces Christelle.

If the car's own `placeCar()` replaces `car.mesh` (as main.js does for NPC cars), call `seatIn()` again
with the new mesh.

## Performance

She costs 3 draw calls for the body, head and hair, plus 7 small gold accent meshes. She casts shadows
and has one mixer, updated every frame.

## Credits

Character model and animations (Female_Party_01; idle, walk, sit, talk, wave, cheer and clap clips) are from the
Microsoft Rocketbox Avatar Library, MIT License, (c) 2020 Microsoft. https://github.com/microsoft/Microsoft-Rocketbox
The outfit recolour, the gold accents and the gaelle.js code are original to Afterglow.
