// Regenerates story/STORY.md from src/story.js (so the script and the data never drift).
// Run: node tests/build_story_md.mjs
import fs from 'node:fs';
import { STORY } from '../src/story.js';
const S = STORY;
const name = w => (w === 'FRIEND' ? 'GAELLE' : S.cast[w]?.name || w);
const L = arr => arr.map(l => `> **${name(l.who)}${l.phone ? ' (phone)' : ''}:** ${l.text}`).join('  \n');
const q = x => '“' + x + '”';
let o = `# Afterglow: Story Script (v3, mission chain after story review 1)

All lines live as data in \`src/story.js\` (\`STORY\`, \`fill\`, \`fillAll\`). \`src/missions.js\` plays them; \`src/MISSIONS_INTEGRATION.md\` covers the wiring. This file is generated from story.js by \`node tests/build_story_md.mjs\`, so the two always match. Speaker **GAELLE** is \`{{FRIEND: Gaelle}}\`.

## Logline

On her birthday, Christelle gets a call from an unknown number. Someone has planned her whole night, and promises three things they don't say to her enough, one at a time. Then a vain rival in a satin jacket tries to steal the night (technically only the cake: "a separate event"). She races him down the Corniche, tails him to the souk, knocks out his crew with a gold pistol that only dazzles, rescues the cake and delivers it in one piece. A gold helicopter picks her up at Lantern Point and lands her on the Hotel 04 roof. There the unknown number finally gets a name: Le Habileh's job was to keep her busy, the whole city was in on it, and the third thing is said out loud.

## Shape (about 15–20 minutes)

| # | Title | Play | Beat |
|---|---|---|---|
${S.missions.map((m, i) => `| ${i + 1} | ${m.title} | ${['phone-call intro, pickup, banter drive', 'checkpoint street race against an AI rival', 'tail a car inside a distance band', 'on-foot knock-out fight (combat.js)', 'chase: ram or shoot tyres; Le Habileh phones mid-chase', 'timed delivery with a cake-damage meter', 'stop, hold still, photo (a real photo can develop in)', 'grapple into a gold helicopter at Lantern Point, fly, land on the roof'][i]} | ${m.hook} |`).join('\n')}
| Finale | Rooftop (~30 s) | cinematic | The unknown number rings with a name. Le Habileh's job was to keep her busy. The whole city was in on it. Three, alone on screen. Look up. |

**The spine.** M1's call sets up three things she'll get "one at a time". Reason one arrives alone after the race and reason two after the cake is rescued. Each is held about 5 s on its own before anything else appears (no banner, title card or call on top), and the logistics follow as a separate text. Reason three is said on the roof.

## Cast

| Speaker | Who |
|---|---|
${Object.entries(S.cast).map(([k, c]) => `| ${k === 'FRIEND' ? 'GAELLE ({{FRIEND}})' : c.name} | ${c.role} |`).join('\n')}

Places are fictional and lightly Beirut-flavoured: ${Object.values(S.places).filter(p => !p.includes('·')).map(p => p.charAt(0) + p.slice(1).toLowerCase()).join(', ')}.

## Tone notes

- **A GTA presentation with a birthday heart.** The stakes are comic. The villain is a vain peacock with a lawyer's logic, never menacing, and every knockout ends in gold stars.
- **Christelle can never die.** Hits are only momentary grazes. Missions fail only for objective reasons, with a light-hearted reason line and an instant retry. There is never a game over.
- **The caller** is short, dry and warm, and never gushes. They stay UNKNOWN NUMBER until the rooftop.
- **Gaelle** is sworn to secrecy and terrible at it. She nearly slips three times ("Someone rehearsed that phone call", "Florists. They love birthdays", "I've never met him").
- **Barks** come from shuffle bags: no line repeats before the bag is empty, never twice in a row, and barks never queue.
- **Christelle** stays nearly silent ("Who is this?", "You didn't."). The player's own reaction on the roof is her line.

## Title screen

| Element | Line |
|---|---|
| Eyebrow | ${S.title.eyebrow} |
| Heading | ${S.title.heading.join(' / ')} |
| Subtitle | ${S.title.subtitle.join(' / ')} |
| Button | ${S.title.start} |
| Foot | ${S.title.foot} |

## Opening

${S.opening.captions.map(c => `- **${c.t} s** ${c.text}`).join('\n')}

The engine then waits 2.2 s, shows the MISSION 1 title card and rings the phone.

## The missions

`;
for (const m of S.missions) {
  o += `### ${m.kicker} · ${m.title}\n\n*${m.sub}.* ${m.hook}\n\n`;
  const sec = (label, arr) => { if (arr && arr.length) o += `**${label}**\n\n${L(arr)}\n\n`; };
  sec(m.id === 'chase' ? 'Phone call (contact: LE HABILEH)' : 'Phone call (contact: UNKNOWN NUMBER)', m.call);
  sec('Cutscene', m.cutscene);
  sec('Pickup', m.pickup);
  sec('Banter while driving', m.banter);
  sec('On the way to the start line', m.toStartBanter);
  if (m.countdown) o += `**Countdown:** ${m.countdown.join(' · ')}\n\n`;
  sec('Barks (shuffle bag)', m.barks);
  sec('Win', m.win);
  sec('Bumps (cake damage; barks, never queued)', m.bump);
  sec('After the fight', m.after);
  sec('Caught', m.caught);
  if (m.arriveTiers) o += `**Arrival: Elie, by cake %**\n\n${m.arriveTiers.map(a => `> **ELIE (≥ ${a.min}%):** ${a.text}`).join('  \n')}\n\n`;
  sec(m.arriveTiers ? 'Then' : 'Arrival', m.arrive);
  sec('Photo', m.photo);
  sec('Helicopter reveal', m.reveal);
  sec('In flight (a quick landing skips all but the caller line)', m.flight);
  o += `**Objectives:** ${Object.values(m.objectives).map(q).join(' / ')}\n\n`;
  const extra = [];
  if (m.meter) extra.push('meter: ' + m.meter);
  if (m.counter) extra.push('counter: ' + m.counter);
  if (m.warnClose) extra.push(`toasts: ${q(m.warnClose)} / ${q(m.warnFar)}`);
  if (m.hit) extra.push('hit toasts: ' + m.hit.map(q).join(', '));
  if (m.polaroid) extra.push(`polaroid: ${q(m.polaroid)}, which develops into \`{{PHOTO}}\` captioned ${q(m.photoCaption)} if a photo is given`);
  if (extra.length) o += `**HUD:** ${extra.join(' · ')}\n\n`;
  const fails = [m.lose, m.failClose, m.failFar, m.fail, m.failCake, m.failTime].filter(Boolean);
  if (fails.length) o += `**MISSION FAILED reasons (instant retry):** ${fails.map(q).join(' · ')}\n\n`;
  if (m.afterText) o += `**Text, held 5 s alone:** *${m.afterText.text}*  \n**Then, 3 s:** *${m.afterText2.text}*\n\n`;
  o += m.id !== 'heli' ? `**MISSION PASSED** · +1 MEMORY · ${q(m.memory)}\n\n` : `*No banner: landing on the roof starts the rooftop finale.*\n\n`;
}
const F = S.finale;
o += `## Car flavour lines

| Car | Line |
|---|---|
${Object.entries(S.cars).map(([k, v]) => `| ${k} | ${v} |`).join('\n')}

## Rooftop finale (about 30 s)

**Fade caption:** ${F.caption.place}, ${F.caption.time}

\`ft\` is seconds after the fade clears. Fireworks start at about 1.6 s, as before.

| ft | What happens |
|---|---|
| ${F.phone.at} | The phone rings. The contact that was UNKNOWN NUMBER all night now reads **${F.phone.contact}**, and the "?" avatar becomes their initial. |
| ${F.phone.talkAt} | The call connects (phone panel in its talking state). |
${F.subtitles.map(l => `| ${l.t} | ${l.big ? '*(alone, larger type, no label)*' : '**' + l.speaker + ':**'} ${l.text} *(held ${l.hold} s)* |`).join('\n')}
| ${F.signAt}–${F.signAt + F.signDur} | The neon sign lights and the wide crane shot B starts (\`signAt\`, \`craneAt\`). |
| ${F.phone.hangUpAt} | The call ends. |
| ${F.cardAt} | The final card appears (\`cardAt\`). |

**If \`IN_ROOM\` is set**, the 15.5 s line becomes "${F.subtitlesInRoom[3].text}" and nothing appears on screen from about 18.5 to 24.5 s while the giver says the third thing out loud. Then "Look up." The card adds "${F.card.signoffInRoom}"

**Neon sign:** ${F.sign.line1} / ${F.sign.line2}, with the tagline ${F.sign.tagline}

**Card:** kicker ${F.card.kicker} · headline ${F.card.headline} · sub *${F.card.sub}* · sign-off ${F.card.signoff} · buttons ${F.card.cruise} / ${F.card.replay}

**Optional end stats** (\`engine.getStats()\` and \`hud.stats()\`): ${F.stats.title}: ${F.stats.rows.map(r => r.join(' ')).join(' · ')}. The optional ${F.creditsTitle} roll comes from \`{{CREDITS}}\`.

## "Keep cruising" epilogue

**Toast:** ${S.epilogueToast}

| t (s) | From | Line |
|---|---|---|
${S.epilogue.map(l => `| ${l.t} | ${l.title || S.epilogueTitle} | ${l.text} |`).join('\n')}

## Placeholders

These are filled from \`src/personal.js\`, which also holds the writing guidance for the gift-giver. An empty value means the default is used.

| Priority | Key | Where | Default |
|---|---|---|---|
| 1 | \`SIGNATURE\` | rooftop phone contact and speaker ("You know who") · card sign-off | someone who loves you |
| 1 | \`REASON_3\` | rooftop, alone for 5.5 s | every good night I can remember has you in it |
| 2 | \`REASON_1\` | text after the race | you make everything more fun just by showing up |
| 2 | \`REASON_2\` | text after the cake rescue | you look after the people you love, every single time |
| 2 | \`MEMORY_1\` | caller at Lantern Point (+ ". Here's to one more.") | Some of my favourite memories of us started on a drive like this |
| 3 | \`FRIEND\` | Gaelle's name everywhere | Gaelle |
| 3 | \`FRIEND_LINE\` | last banter line, M1 | Also, I'm picking the music. That's non-negotiable. |
| 3 | \`INSIDE_JOKE\` | Gaelle on the phone in flight | For the record, they rehearsed every one of those phone calls. |
| 3 | \`MEMORY_2\` | epilogue P.S. | Next time, I'm driving and you're picking the music |
| opt | \`PHOTO\` / \`PHOTO_CAPTION\` | the polaroid develops into a real photo | none / Christelle · 04 Bay · Dec 7 |
| opt | \`SONG\` | DJ Lumen's dedication | She knows the one |
| opt | \`IN_ROOM\` | finale: say the third thing out loud | none |
| opt | \`CREDITS\` | "STARRING" roll | none |

## Where the lines hook in

- \`STORY.missions\` is played by \`createMissionEngine\` (src/missions.js), with the HUD in src/hud.js.
- \`STORY.finale\` is played by \`engine.finale.tick(ft)\` (\`createFinaleDirector\`). main.js reads \`signAt\`, \`craneAt\` and \`cardAt\`, or uses the tick result.
- \`STORY.title\`, \`opening.captions\`, \`cars\` and \`epilogue\` are read by main.js. Epilogue lines may carry their own \`title\`.
- \`STORY.signals\` and \`opening.seatNote\` are legacy (used only when the engine is off).
`;
fs.writeFileSync(new URL('../story/STORY.md', import.meta.url), o);
console.log('wrote story/STORY.md', o.split('\n').length, 'lines');
