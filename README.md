# Mafia Princess — Christelle's birthday night in 04 Bay

A browser-first Three.js driving adventure made for Christelle. One night in 04 Bay:
a pink-violet sunset waterfront, wet neon streets, four cars to switch between, three clues,
and a rooftop birthday reveal at Hotel 04.

## Play

Open `index.html` through any static web server (e.g. `python3 -m http.server 8000`).
Three.js and two Google Fonts load from public CDNs; no build step.

## Controls (desktop keyboard)

- W A S D / arrows — walk, or accelerate / steer
- E — enter or exit the nearest car (walk to any of the four cars to switch)
- Shift — run on foot / drift in a car · Space — handbrake
- C — toggle camera distance · click + mouse — look · M — sound

## Credits

- Arcade vehicle dynamics in `src/vehiclePhysics.js` are adapted from VehicleModel.ts in
  depixeled-chris/gta7, used under the included MIT license (see LICENSE and ATTRIBUTION.md).
- Three.js (MIT) via jsDelivr. DM Sans and Playfair Display (SIL Open Font License) via Google Fonts.
- Everything else — the city, characters, cars, mission, music-box arrangement of the public-domain
  "Happy Birthday to You" melody, art direction and UI — is original to this project and generated in code.
