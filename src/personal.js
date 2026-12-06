// ─────────────────────────────────────────────────────────────────────────────────────────────
// PERSONAL TOUCHES: the only file the gift-giver needs to edit.
// Leave a value as '' to keep the default line written in src/story.js. Everything is optional,
// but REASON_3 and SIGNATURE matter most.
//
// How to write these lines:
//   • Write the way you actually talk to her. Short beats long.
//   • Use a concrete detail (a place, an object, a habit, a moment), not an adjective.
//   • Don't end with a full stop; the game adds it. Don't use quotes or { } characters.
//   • Avoid greeting-card clichés: "light up every room", "heart of gold", "you deserve the world".
//   • Read each line aloud. If you wouldn't say it to her face, rewrite it.
//   Weak:   One: you're so fun
//   Strong: One: you turned a flat tyre into the best road trip we've ever had
// ─────────────────────────────────────────────────────────────────────────────────────────────
export const PERSONAL = {
  // ── Priority 1 ──────────────────────────────────────────────────────────────────────────────
  SIGNATURE: '',      // The name she calls you (her nickname for you, ≤ 20 chars). On the rooftop,
                      // the all-night "UNKNOWN NUMBER" turns into this name, and it signs the final card.
  REASON_3: '',       // Rooftop, alone on screen for 5 s: "Three: ___."  A clause starting with "you" or
                      // "I", ≤ 90 chars. The one thing you most want her to remember: about HER AND YOU.
                      // The only line allowed to be fully sincere.

  // ── Priority 2 ──────────────────────────────────────────────────────────────────────────────
  REASON_1: '',       // Text after she beats Le Habileh in the race: "One: you ___."  ≤ 80 chars.
                      // Light and true, rhymes with winning: her nerve, her fun, her competitive streak.
  REASON_2: '',       // Text after she rescues the cake: "Two: you ___."  ≤ 80 chars.
                      // Warmer: how she looks after people, shows up, remembers things.
  MEMORY_1: '',       // Caller at Lantern Point (the quiet moment). A real, specific drive or night together,
                      // full sentence, no full stop; the game adds ". Here's to one more."  ≤ 100 chars.

  // ── Priority 3 ──────────────────────────────────────────────────────────────────────────────
  FRIEND: '',         // Her best friend's first name (≤ 12 chars). Default: Gaelle. Only rename if the real
                      // friend fits: playful, and actually helped with the surprise.
  FRIEND_LINE: '',    // Something that friend always says to her (≤ 70 chars). Last line of the first drive.
  INSIDE_JOKE: '',    // The friend on the phone during the helicopter flight (≤ 80 chars): a real joke between
                      // them, or the friend teasing YOU, the planner.
  MEMORY_2: '',       // Epilogue P.S. A FUTURE plan you'll really do together soon. Sentence, no full stop (≤ 90).

  // ── Optional extras ─────────────────────────────────────────────────────────────────────────
  PHOTO: '',          // Path to a real photo of the two of you, e.g. 'assets/us.jpg' (square, ~800 px).
                      // The Lantern Point polaroid "develops" into it. Highest-impact optional item.
  PHOTO_CAPTION: '',  // Caption for that photo, e.g. 'Us · Batroun · 2023' (≤ 32 chars).
  SONG: '',           // Her song (or yours), e.g. 'Song title · Artist' (≤ 40 chars). DJ Lumen dedicates it.
  IN_ROOM: '',        // 'yes' if you'll be next to her when she reaches the roof: the game then does NOT show
                      // REASON_3; it says "I'm not going to text this one", and you say it out loud.
  CREDITS: '',        // "Starring" roll, one per line, only real people who actually helped, ≤ 6 lines:
                      // e.g. 'GAELLE · Maya\nCHEF KARIM · Dad'
};
