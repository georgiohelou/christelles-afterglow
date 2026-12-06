# Afterglow: Story Script (v3, mission chain after story review 1)

All lines live as data in `src/story.js` (`STORY`, `fill`, `fillAll`). `src/missions.js` plays them; `src/MISSIONS_INTEGRATION.md` covers the wiring. This file is generated from story.js by `node tests/build_story_md.mjs`, so the two always match. Speaker **GAELLE** is `{{FRIEND: Gaelle}}`.

## Logline

On her birthday, Christelle gets a call from an unknown number. Someone has planned her whole night, and promises three things they don't say to her enough, one at a time. Then a vain rival in a satin jacket tries to steal the night (technically only the cake: "a separate event"). She races him down the Corniche, tails him to the souk, knocks out his crew with a gold pistol that only dazzles, rescues the cake and delivers it in one piece. A gold helicopter picks her up at Lantern Point and lands her on the Hotel 04 roof. There the unknown number finally gets a name: Le Habileh's job was to keep her busy, the whole city was in on it, and the third thing is said out loud.

## Shape (about 15–20 minutes)

| # | Title | Play | Beat |
|---|---|---|---|
| 1 | A CALL AT SUNSET | phone-call intro, pickup, banter drive | An unknown number calls with a plan for her night, and a promise of three things. First stop: her best friend. |
| 2 | CORNICHE RUN | checkpoint street race against an AI rival | Le Habileh and his silver car crash the plan and bet her a race down the Corniche: she wins, he stays out of her night. |
| 3 | SWEET TOOTH | tail a car inside a distance band | The cake is gone from the bakery. A silver car is pulling away. Follow it, quietly. |
| 4 | SOUK SHOWDOWN | on-foot knock-out fight (combat.js) | Le Habileh finds a loophole and the Habileh Crew holds the souk. Christelle gets a gold pistol that only dazzles. |
| 5 | CAKE THIEF | chase: ram or shoot tyres; Le Habileh phones mid-chase | Le Habileh makes a run for it with the cake, and even calls to negotiate. Ram him until his car gives up. |
| 6 | HANDLE WITH CARE | timed delivery with a cake-damage meter | Get the cake to the Hotel 04 service door before the party starts. Every bump counts. |
| 7 | ONE FOR THE WALL | stop, hold still, photo (a real photo can develop in) | One quiet stop at the end of the Corniche: a photo, and a memory. |
| 8 | ABOVE IT ALL | grapple into a gold helicopter at Lantern Point, fly, land on the roof | The Corniche is gridlocked, so the caller sends a gold helicopter to Lantern Point. She grapples up and lands on the Hotel 04 roof. |
| Finale | Rooftop (~30 s) | cinematic | The unknown number rings with a name. Le Habileh's job was to keep her busy. The whole city was in on it. Three, alone on screen. Look up. |

**The spine.** M1's call sets up three things she'll get "one at a time". Reason one arrives alone after the race and reason two after the cake is rescued. Each is held about 5 s on its own before anything else appears (no banner, title card or call on top), and the logistics follow as a separate text. Reason three is said on the roof.

## Cast

| Speaker | Who |
|---|---|
| UNKNOWN NUMBER | Planned the whole night. Warm, playful, never says who they are until the rooftop. |
| GAELLE ({{FRIEND}}) | Best friend, blonde, riding shotgun. Sworn to secrecy, terrible at it. |
| LE HABILEH | Leader of the Habileh Crew. Silver car, shinier jacket. Comic villain. Secretly in on it. |
| HABILEH CREW | Le Habileh’s crew. Loud, dramatic, fall over easily. |
| CHEF KARIM | Pastry chef at Maison Marée. Bakes the cake (and, wisely, a spare). |
| MADAME ROSE | Florist in the souk. Unbothered by gunfire, deeply bothered by trampled lilies. |
| ELIE | Valet at Hotel 04. Has seen everything. Says very little. |
| DJ LUMEN | Late-night voice of 04 FM. Radio cameo. |
| CHRISTELLE | Our hero. Ivory suit, gold accents. Says little, drives like she means it. |

Places are fictional and lightly Beirut-flavoured: The corniche, Paloma café, Clock tower square, Maison marée, Souk al-zahr, Hotel 04, Lantern point.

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
| Eyebrow | ONE NIGHT IN 04 BAY |
| Heading | MAFIA / PRINCESS |
| Subtitle | Someone planned your whole night. / Someone in a satin jacket wants to steal it. |
| Button | START THE NIGHT |
| Foot | MADE FOR CHRISTELLE ✦ DECEMBER 7 |

## Opening

- **0.4 s** 04 Bay. December 7. The sun is almost gone.
- **3.3 s** Somebody has been planning this night for weeks.

The engine then waits 2.2 s, shows the MISSION 1 title card and rings the phone.

## The missions

### MISSION 1 · A CALL AT SUNSET

*The Corniche · 6:40 PM.* An unknown number calls with a plan for her night, and a promise of three things. First stop: her best friend.

**Phone call (contact: UNKNOWN NUMBER)**

> **UNKNOWN NUMBER:** Christelle. Don’t hang up. Happy birthday.  
> **CHRISTELLE:** Who is this?  
> **UNKNOWN NUMBER:** Someone with a plan. Tonight you drive, and I do the worrying.  
> **UNKNOWN NUMBER:** Somewhere in tonight are three things I don’t say to you enough. You’ll get them one at a time.  
> **UNKNOWN NUMBER:** First stop, Paloma Café. {{FRIEND: Gaelle}} is waiting, pretending to know nothing.

**Pickup**

> **GAELLE:** Look at you. Ivory suit, gold everything. Drive.

**Banter while driving**

> **GAELLE:** Don’t look at me like that. I’ve been sworn to secrecy.  
> **GAELLE:** Fine, one hint. There’s cake. A lot is riding on this cake.  
> **GAELLE:** Whatever happens tonight, act surprised. Someone rehearsed that phone call.  
> **GAELLE:** {{FRIEND_LINE: Also, I’m picking the music. That’s non-negotiable.}}

**Objectives:** “Get in the Marina GT.” / “Pick up {{FRIEND: Gaelle}} at Paloma Café.” / “Stop in the gold circle.” / “Drive to Clock Tower Square.”

**MISSION PASSED** · +1 MEMORY · “Picked up {{FRIEND: Gaelle}}. She knows everything”

### MISSION 2 · CORNICHE RUN

*Clock Tower Square.* Le Habileh and his silver car crash the plan and bet her a race down the Corniche: she wins, he stays out of her night.

**Cutscene**

> **LE HABILEH:** Well, well. Christelle. I hear it’s your big night.  
> **LE HABILEH:** Le Habileh. The jacket speaks for itself.  
> **GAELLE:** Oh no. It’s him.  
> **LE HABILEH:** Race me down the Corniche. You win, I stay out of your night. Word of honour.  
> **LE HABILEH:** Start line’s by the marina. Try to keep up.

**On the way to the start line**

> **GAELLE:** “Word of honour.” He has a crew and a skincare routine. I don’t trust it.

**Countdown:** 3 · 2 · 1 · GO

**Barks (shuffle bag)**

> **LE HABILEH:** Is that your best? In that car?  
> **GAELLE:** Use the whole road. The palms will grow back.  
> **LE HABILEH:** Mind the palms. They’re municipal.  
> **GAELLE:** He’s checking his hair in the mirror. Now. Go now.  
> **LE HABILEH:** I’d slow down for you, but the jacket won’t let me.  
> **GAELLE:** I can see his teeth. Why are they so white?

**Win**

> **LE HABILEH:** I let you win. For your birthday. Obviously.  
> **GAELLE:** He did not.

**Objectives:** “Meet Le Habileh at the start line on the Corniche.” / “Win the race. Hit every checkpoint.”

**MISSION FAILED reasons (instant retry):** “Le Habileh took this one. He’s already telling people. Run it back.”

**Text, held 5 s alone:** *One: {{REASON_1: you make everything more fun just by showing up}}.*  
**Then, 3 s:** *Also: nice driving.*

**MISSION PASSED** · +1 MEMORY · “Beat Le Habileh. The jacket survived”

### MISSION 3 · SWEET TOOTH

*Maison Marée.* The cake is gone from the bakery. A silver car is pulling away. Follow it, quietly.

**Phone call (contact: UNKNOWN NUMBER)**

> **UNKNOWN NUMBER:** Small detour. Chef Karim at Maison Marée has something with your name on it.  
> **UNKNOWN NUMBER:** Literally. In icing.

**Cutscene**

> **CHEF KARIM:** Christelle! Your friend already came for the cake.  
> **GAELLE:** What friend?  
> **CHEF KARIM:** Satin jacket. Very shiny. He said he was you.  
> **GAELLE:** He looks nothing like her.  
> **CHEF KARIM:** He was very convincing.  
> **GAELLE:** The silver car. Follow it. Quietly.

**Barks (shuffle bag)**

> **GAELLE:** Not too close. He checks his mirror every four seconds. Vanity.  
> **GAELLE:** “Word of honour.” I knew it.  
> **GAELLE:** Who steals a birthday cake? Who has the time?  
> **DJ LUMEN:** 04 FM. Clear skies, warm night, and a suspicious number of people in a good mood.  
> **GAELLE:** He’s indicating. Who indicates during a crime?

**Arrival**

> **GAELLE:** The souk? He’s hiding a birthday cake in a flower market?

**Objectives:** “Drive to Maison Marée.” / “Tail the silver car. Don’t let him spot you.”

**HUD:** meter: DISTANCE · toasts: “Back off · he’ll spot you” / “Close the gap · you’re losing him”

**MISSION FAILED reasons (instant retry):** “Le Habileh spotted you. He waved.” · “You lost the silver car. Impressive. It’s very shiny.”

**MISSION PASSED** · +1 MEMORY · “Tailed a man in satin”

### MISSION 4 · SOUK SHOWDOWN

*Souk al-Zahr.* Le Habileh finds a loophole and the Habileh Crew holds the souk. Christelle gets a gold pistol that only dazzles.

**Cutscene**

> **GAELLE:** You said you’d stay out of her night!  
> **LE HABILEH:** Her night, yes. The cake is a separate event. Habileh Crew!  
> **GAELLE:** He has a crew. Of course he has a crew.  
> **GAELLE:** Here. Don’t ask why I have this. It only dazzles.

**Barks (shuffle bag)**

> **HABILEH CREW:** Not the jacket! Anything but the jacket!  
> **HABILEH CREW:** Is it too late to switch sides?  
> **HABILEH CREW:** Ow. That was rude. Accurate, but rude.  
> **HABILEH CREW:** Le Habileh, she’s really good at this!  
> **LE HABILEH:** Hold the line! Think of the cake!  
> **HABILEH CREW:** I only joined for the jackets!  
> **HABILEH CREW:** Tell my mother I looked great.  
> **GAELLE:** Behind the lemons! Left! Your other left!  
> **LE HABILEH:** Protect the cake! And my hair!

**After the fight**

> **LE HABILEH:** Fine! Then I’m taking the cake to go!  
> **MADAME ROSE:** My lilies! Oh, it’s you, chérie. These were for you anyway.  
> **GAELLE:** She means in general. Florists. They love birthdays. Get in the car.

**Objectives:** “Step out of the car.” / “Knock out the Habileh Crew.”

**HUD:** counter: CREW LEFT

**MISSION PASSED** · +1 MEMORY · “Six knockouts. One very upset florist”

### MISSION 5 · CAKE THIEF

*Stop that silver car.* Le Habileh makes a run for it with the cake, and even calls to negotiate. Ram him until his car gives up.

**Phone call (contact: LE HABILEH)**

> **LE HABILEH:** How did you get this number? Wait. I called you.  
> **LE HABILEH:** Please don’t ram me. The car is leased.

**Barks (shuffle bag)**

> **LE HABILEH:** Careful! There’s a cake in here!  
> **GAELLE:** Don’t hit the cake! Hit everything else!  
> **LE HABILEH:** You’re getting dust on my upholstery!  
> **DJ LUMEN:** This hour is brought to you by Habileh Motors. Because matte is for quitters.  
> **LE HABILEH:** I am indicating! I am a responsible criminal!

**Caught**

> **LE HABILEH:** Okay, okay. Truce. The cake is fine. I held it like a baby.  
> **LE HABILEH:** Take it. Seatbelt on the cake. Happy birthday, by the way. I mean that.  
> **GAELLE:** He does mean that. Not that I’d know. I’ve never met him. Drive.

**Objectives:** “Get back in a car.” / “Stop Le Habileh’s car. Ram it off the road.”

**HUD:** meter: MARCO’S CAR · hit toasts: “Bump!”, “Nice hit”, “He’s slowing”

**MISSION FAILED reasons (instant retry):** “Le Habileh got away. Don’t worry, he only knows one route.”

**Text, held 5 s alone:** *Two: {{REASON_2: you look after the people you love, every single time}}.*  
**Then, 3 s:** *Now get that cake to Hotel 04. In one piece. I’m begging.*

**MISSION PASSED** · +1 MEMORY · “Got the cake back. Le Habileh held it like a baby”

### MISSION 6 · HANDLE WITH CARE

*One cake, three layers.* Get the cake to the Hotel 04 service door before the party starts. Every bump counts.

**Barks (shuffle bag)**

> **GAELLE:** Every bump, I feel it in my soul.  
> **DJ LUMEN:** 04 FM. This one goes out to a birthday girl on the Corniche. {{SONG: She knows the one}}.  
> **GAELLE:** Gentle. Gentle. It has three layers.  
> **DJ LUMEN:** Traffic: the Corniche is filling up fast tonight. Nobody will tell me why.  
> **GAELLE:** Drive like your grandmother is holding the cake.

**Bumps (cake damage; barks, never queued)**

> **GAELLE:** The cake! Is the cake okay?  
> **GAELLE:** That was a curb. That was definitely a curb.  
> **GAELLE:** I heard a layer move.  
> **GAELLE:** We don’t talk about that one.  
> **GAELLE:** Karim is going to feel that from the bakery.  
> **GAELLE:** It’s fine. It’s rustic now.

**Arrival: Elie, by cake %**

> **ELIE (≥ 90%):** Madame. Not a crumb out of place. I’m almost moved.  
> **ELIE (≥ 50%):** Madame. I’ll take it from here. It’s… surprisingly intact.  
> **ELIE (≥ 0%):** Madame. I’ve seen worse. Not recently. But I have.

**Then**

> **GAELLE:** Now go. Someone wants you to see something first.

**Objectives:** “Deliver the cake to the Hotel 04 service door.”

**HUD:** meter: CAKE

**MISSION FAILED reasons (instant retry):** “The cake didn’t make it. Chef Karim always bakes a spare.” · “Elie is checking his watch. Try again.”

**MISSION PASSED** · +1 MEMORY · “Delivered the cake, {cake}% intact”

### MISSION 7 · ONE FOR THE WALL

*Lantern Point.* One quiet stop at the end of the Corniche: a photo, and a memory.

**Phone call (contact: UNKNOWN NUMBER)**

> **UNKNOWN NUMBER:** Before you go up. Lantern Point, end of the Corniche. Stop the car.  
> **UNKNOWN NUMBER:** {{MEMORY_1: Some of my favourite memories of us started on a drive like this}}. Here’s to one more.

**Photo**

> **GAELLE:** Hold still. Chin up. Don’t do the face.  
> **GAELLE:** …Perfect.

**Objectives:** “Drive to Lantern Point.” / “Stop the car and hold still.”

**HUD:** meter: HOLD STILL · polaroid: “Christelle · 04 Bay · Dec 7”, which develops into `{{PHOTO}}` captioned “{{PHOTO_CAPTION: Christelle · 04 Bay · Dec 7}}” if a photo is given

**MISSION PASSED** · +1 MEMORY · “One for the wall”

### MISSION 8 · ABOVE IT ALL

*Lantern Point · 9:45 PM.* The Corniche is gridlocked, so the caller sends a gold helicopter to Lantern Point. She grapples up and lands on the Hotel 04 roof.

**Phone call (contact: UNKNOWN NUMBER)**

> **UNKNOWN NUMBER:** Change of plan. The Corniche is gridlocked. The whole city is out tonight.  
> **UNKNOWN NUMBER:** Don’t start the car. Look up.  
> **CHRISTELLE:** You didn’t.  
> **UNKNOWN NUMBER:** I did. It’s gold. Obviously.

**Helicopter reveal**

> **GAELLE:** Okay. That’s a helicopter. Go. I’ll bring the car. And the cake’s fine, before you ask.

**In flight (a quick landing skips all but the caller line)**

> **DJ LUMEN:** 04 FM. If you see a gold helicopter over the bay tonight, no, you didn’t.  
> **GAELLE (phone):** {{INSIDE_JOKE: For the record, they rehearsed every one of those phone calls.}}  
> **UNKNOWN NUMBER (phone):** The third one I wanted to say in person. Land on the roof. I’m there.

**Objectives:** “Grapple up to the helicopter. Press G.” / “Fly across the bay. Land on the Hotel 04 roof.” / “Take the elevator at Hotel 04.”

*No banner: landing on the roof starts the rooftop finale.*

## Car flavour lines

| Car | Line |
|---|---|
| MARINA GT | Marina GT · your colour |
| SOLSTICE | Solstice · top down, gold rims. Very you |
| NOCTURNE S | Nocturne S · dark, fast, a bit dramatic |
| PEARL GT | Pearl GT · matches the suit, on purpose |

## Rooftop finale (about 30 s)

**Fade caption:** HOTEL 04, Rooftop · 9:58 PM

`ft` is seconds after the fade clears. Fireworks start at about 1.6 s, as before.

| ft | What happens |
|---|---|
| 3 | The phone rings. The contact that was UNKNOWN NUMBER all night now reads **{{SIGNATURE: You know who}}**, and the "?" avatar becomes their initial. |
| 4 | The call connects (phone panel in its talking state). |
| 4 | **{{SIGNATURE: You know who}}:** You made it. *(held 2.5 s)* |
| 7 | **{{SIGNATURE: You know who}}:** Le Habileh’s job was to keep you busy for three hours. He took it very seriously. *(held 4 s)* |
| 11.5 | **{{SIGNATURE: You know who}}:** Karim, Rose, Elie, the radio. The whole city was in on it. *(held 3.5 s)* |
| 15.5 | **{{SIGNATURE: You know who}}:** And three. Out loud, like I promised: *(held 2.5 s)* |
| 18.5 | *(alone, larger type, no label)* {{REASON_3: every good night I can remember has you in it}}. *(held 5.5 s)* |
| 24.5 | **{{SIGNATURE: You know who}}:** Look up. *(held 2 s)* |
| 24.5–27.5 | The neon sign lights and the wide crane shot B starts (`signAt`, `craneAt`). |
| 6.5 | The call ends. |
| 28.5 | The final card appears (`cardAt`). |

**If `IN_ROOM` is set**, the 15.5 s line becomes "And three. I’m not going to text this one." and nothing appears on screen from about 18.5 to 24.5 s while the giver says the third thing out loud. Then "Look up." The card adds "P.S. Look up from the screen."

**Neon sign:** Happy Birthday, / Christelle, with the tagline ✦  DEC 7  ·  ALL FOR YOU  ✦

**Card:** kicker THE WHOLE CITY WAS IN ON IT · headline Happy birthday, Christelle. · sub *The race, the cake, the helicopter. All of it, just so you’d know how loved you are.* · sign-off — {{SIGNATURE: someone who loves you}} · buttons KEEP CRUISING / DRIVE IT AGAIN

**Optional end stats** (`engine.getStats()` and `hud.stats()`): TONIGHT: MEMORIES {memories} / {total} · CAKE INTEGRITY {cake}% · MARCO’S DIGNITY 0% · RETRIES {retries} (nobody’s counting). The optional STARRING roll comes from `{{CREDITS}}`.

## "Keep cruising" epilogue

**Toast:** The night is yours · keep cruising

| t (s) | From | Line |
|---|---|---|
| 6 | ONE MORE NOTE | No more missions. Just you, the Corniche, and every road in the city. |
| 45 | LE HABILEH | Rematch. Corniche. Whenever. (Happy birthday. I meant it.) |
| 90 | ONE MORE NOTE | P.S. {{MEMORY_2: Next time, I’m driving and you’re picking the music}}. |
| 140 | ONE MORE NOTE | Happy birthday, Christelle. Stay out as late as you like. |

## Placeholders

These are filled from `src/personal.js`, which also holds the writing guidance for the gift-giver. An empty value means the default is used.

| Priority | Key | Where | Default |
|---|---|---|---|
| 1 | `SIGNATURE` | rooftop phone contact and speaker ("You know who") · card sign-off | someone who loves you |
| 1 | `REASON_3` | rooftop, alone for 5.5 s | every good night I can remember has you in it |
| 2 | `REASON_1` | text after the race | you make everything more fun just by showing up |
| 2 | `REASON_2` | text after the cake rescue | you look after the people you love, every single time |
| 2 | `MEMORY_1` | caller at Lantern Point (+ ". Here's to one more.") | Some of my favourite memories of us started on a drive like this |
| 3 | `FRIEND` | Gaelle's name everywhere | Gaelle |
| 3 | `FRIEND_LINE` | last banter line, M1 | Also, I'm picking the music. That's non-negotiable. |
| 3 | `INSIDE_JOKE` | Gaelle on the phone in flight | For the record, they rehearsed every one of those phone calls. |
| 3 | `MEMORY_2` | epilogue P.S. | Next time, I'm driving and you're picking the music |
| opt | `PHOTO` / `PHOTO_CAPTION` | the polaroid develops into a real photo | none / Christelle · 04 Bay · Dec 7 |
| opt | `SONG` | DJ Lumen's dedication | She knows the one |
| opt | `IN_ROOM` | finale: say the third thing out loud | none |
| opt | `CREDITS` | "STARRING" roll | none |

## Where the lines hook in

- `STORY.missions` is played by `createMissionEngine` (src/missions.js), with the HUD in src/hud.js.
- `STORY.finale` is played by `engine.finale.tick(ft)` (`createFinaleDirector`). main.js reads `signAt`, `craneAt` and `cardAt`, or uses the tick result.
- `STORY.title`, `opening.captions`, `cars` and `epilogue` are read by main.js. Epilogue lines may carry their own `title`.
- `STORY.signals` and `opening.seatNote` are legacy (used only when the engine is off).
