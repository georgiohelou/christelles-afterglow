// Afterglow: story data. Every on-screen line of the narrative lives here.
// Placeholders look like {{KEY: default text}}. Run strings through fill()/fillAll() before showing them:
// fill(text, values) uses values[KEY] when it's a non-empty string, otherwise the default.
// Lines carry no wrapping quotes; the game adds “ ” around message() bodies if it wants them.
//
// v2: an eight-mission chain (see STORY.missions, driven by src/missions.js). The older three-signal
// keys (signals, opening.seatNote) are legacy (only used with the mission engine off).

export const STORY = {
  title: {
    eyebrow: 'ONE NIGHT IN 04 BAY',
    heading: ['MAFIA', 'PRINCESS'],
    subtitle: [
      'Someone planned your whole night.',
      'Someone in a satin jacket wants to steal it.',
    ],
    start: 'START THE NIGHT',
    foot: 'MADE FOR CHRISTELLE ✦ DECEMBER 7',
  },

  // Cast. Speaker names are what the subtitle/phone UI shows.
  cast: {
    CALLER: { name: 'UNKNOWN NUMBER', role: 'Planned the whole night. Warm, playful, never says who they are until the rooftop.' },
    FRIEND: { name: '{{FRIEND: Gaelle}}', role: 'Best friend, blonde, riding shotgun. Sworn to secrecy, terrible at it.' },
    MARCO: { name: 'LE HABILEH', role: 'Leader of the Habileh Crew. Silver car, shinier jacket. Comic villain. Secretly in on it.' },
    CREW: { name: 'HABILEH CREW', role: 'Le Habileh’s crew. Loud, dramatic, fall over easily.' },
    KARIM: { name: 'CHEF KARIM', role: 'Pastry chef at Maison Marée. Bakes the cake (and, wisely, a spare).' },
    ROSE: { name: 'MADAME ROSE', role: 'Florist in the souk. Unbothered by gunfire, deeply bothered by trampled lilies.' },
    ELIE: { name: 'ELIE', role: 'Valet at Hotel 04. Has seen everything. Says very little.' },
    LUMEN: { name: 'DJ LUMEN', role: 'Late-night voice of 04 FM. Radio cameo.' },
    CHRISTELLE: { name: 'CHRISTELLE', role: 'Our hero. Ivory suit, gold accents. Says little, drives like she means it.' },
  },

  // Places (fictional, lightly Beirut-flavoured). Positions live in src/missions.js PLACES.
  places: {
    corniche: 'THE CORNICHE',
    paloma: 'PALOMA CAFÉ',
    clockTower: 'CLOCK TOWER SQUARE',
    maree: 'MAISON MARÉE',
    souk: 'SOUK AL-ZAHR',
    hotel: 'HOTEL 04',
    hotelService: 'HOTEL 04 · SERVICE DOOR',
    lantern: 'LANTERN POINT',
  },

  opening: {
    // Seconds after startGame(). Keep these short: mission 1's phone rings at ~6.5 s.
    captions: [
      { t: 0.4, text: '04 Bay. December 7. The sun is almost gone.' },
      { t: 3.3, text: 'Somebody has been planning this night for weeks.' },
    ],
    toastAt: 30,                               // legacy; the mission engine shows objectives instead
    toast: 'Your Marina GT is waiting · press E',
    seatNoteTitle: 'A NOTE ON THE PASSENGER SEAT',
    seatNote: 'I hid three lights in 04 Bay, one for each thing I never say enough. The first is by the water. — {{SIGNATURE: someone who loves you}}',
  },

  // ---------------------------------------------------------------------------------------------
  // Mission chain. Line = { who: CAST key, text }. Calls show in the phone panel; banter/cutscene
  // lines show as speaker subtitles. Objectives ≤ ~60 chars, titles ≤ 28, barks ≤ ~70.
  // ---------------------------------------------------------------------------------------------
  missions: [
    {
      id: 'call', clock: '6:40 PM', kicker: 'MISSION 1', title: 'A CALL AT SUNSET', sub: 'The Corniche · 6:40 PM',
      hook: 'An unknown number calls with a plan for her night, and a promise of three things. First stop: her best friend.',
      call: [
        { who: 'CALLER', text: 'Christelle. Don’t hang up. Happy birthday.' },
        { who: 'CHRISTELLE', text: 'Who is this?' },
        { who: 'CALLER', text: 'Someone with a plan. Tonight you drive, and I do the worrying.' },
        { who: 'CALLER', text: 'Somewhere in tonight are three things I don’t say to you enough. You’ll get them one at a time.' },
        { who: 'CALLER', text: 'First stop, Paloma Café. {{FRIEND: Gaelle}} is waiting, pretending to know nothing.' },
      ],
      objectives: {
        enterCar: 'Get in the Marina GT.',
        pickup: 'Pick up {{FRIEND: Gaelle}} at Paloma Café.',
        stop: 'Stop in the gold circle.',
        drive: 'Drive to Clock Tower Square.',
      },
      pickup: [
        { who: 'FRIEND', text: 'Look at you. Ivory suit, gold everything. Drive.' },
      ],
      banter: [
        { who: 'FRIEND', text: 'Don’t look at me like that. I’ve been sworn to secrecy.' },
        { who: 'FRIEND', text: 'Fine, one hint. There’s cake. A lot is riding on this cake.' },
        { who: 'FRIEND', text: 'Whatever happens tonight, act surprised. Someone rehearsed that phone call.' },
        { who: 'FRIEND', text: '{{FRIEND_LINE: Also, I’m picking the music. That’s non-negotiable.}}' },
      ],
      memory: 'Picked up {{FRIEND: Gaelle}}. She knows everything',
    },
    {
      id: 'race', clock: '7:05 PM', kicker: 'MISSION 2', title: 'CORNICHE RUN', sub: 'Clock Tower Square',
      hook: 'Le Habileh and his silver car crash the plan and bet her a race down the Corniche: she wins, he stays out of her night.',
      cutscene: [
        { who: 'MARCO', text: 'Well, well. Christelle. I hear it’s your big night.' },
        { who: 'MARCO', text: 'Le Habileh. The jacket speaks for itself.' },
        { who: 'FRIEND', text: 'Oh no. It’s him.' },
        { who: 'MARCO', text: 'Race me down the Corniche. You win, I stay out of your night. Word of honour.' },
        { who: 'MARCO', text: 'Start line’s by the marina. Try to keep up.' },
      ],
      toStartBanter: [
        { who: 'FRIEND', text: '“Word of honour.” He has a crew and a skincare routine. I don’t trust it.' },
      ],
      objectives: {
        toStart: 'Meet Le Habileh at the start line on the Corniche.',
        race: 'Win the race. Hit every checkpoint.',
      },
      countdown: ['3', '2', '1', 'GO'],
      barks: [
        { who: 'MARCO', text: 'Is that your best? In that car?' },
        { who: 'FRIEND', text: 'Use the whole road. The palms will grow back.' },
        { who: 'MARCO', text: 'Mind the palms. They’re municipal.' },
        { who: 'FRIEND', text: 'He’s checking his hair in the mirror. Now. Go now.' },
        { who: 'MARCO', text: 'I’d slow down for you, but the jacket won’t let me.' },
        { who: 'FRIEND', text: 'I can see his teeth. Why are they so white?' },
      ],
      win: [
        { who: 'MARCO', text: 'I let you win. For your birthday. Obviously.' },
        { who: 'FRIEND', text: 'He did not.' },
      ],
      lose: 'Le Habileh took this one. He’s already telling people. Run it back.',
      // The reason arrives alone and is held ~5 s before anything else; the logistics follow separately.
      afterText: { title: 'UNKNOWN NUMBER', text: 'One: {{REASON_1: you make everything more fun just by showing up}}.' },
      afterText2: { title: 'UNKNOWN NUMBER', text: 'Also: nice driving.' },
      memory: 'Beat Le Habileh. The jacket survived',
    },
    {
      id: 'tail', clock: '7:35 PM', kicker: 'MISSION 3', title: 'SWEET TOOTH', sub: 'Maison Marée',
      hook: 'The cake is gone from the bakery. A silver car is pulling away. Follow it, quietly.',
      call: [
        { who: 'CALLER', text: 'Small detour. Chef Karim at Maison Marée has something with your name on it.' },
        { who: 'CALLER', text: 'Literally. In icing.' },
      ],
      objectives: {
        drive: 'Drive to Maison Marée.',
        tail: 'Tail the silver car. Don’t let him spot you.',
      },
      cutscene: [
        { who: 'KARIM', text: 'Christelle! Your friend already came for the cake.' },
        { who: 'FRIEND', text: 'What friend?' },
        { who: 'KARIM', text: 'Satin jacket. Very shiny. He said he was you.' },
        { who: 'FRIEND', text: 'He looks nothing like her.' },
        { who: 'KARIM', text: 'He was very convincing.' },
        { who: 'FRIEND', text: 'The silver car. Follow it. Quietly.' },
      ],
      meter: 'DISTANCE',
      warnClose: 'Back off · he’ll spot you',
      warnFar: 'Close the gap · you’re losing him',
      failClose: 'Le Habileh spotted you. He waved.',
      failFar: 'You lost the silver car. Impressive. It’s very shiny.',
      barks: [
        { who: 'FRIEND', text: 'Not too close. He checks his mirror every four seconds. Vanity.' },
        { who: 'FRIEND', text: '“Word of honour.” I knew it.' },
        { who: 'FRIEND', text: 'Who steals a birthday cake? Who has the time?' },
        { who: 'LUMEN', text: '04 FM. Clear skies, warm night, and a suspicious number of people in a good mood.' },
        { who: 'FRIEND', text: 'He’s indicating. Who indicates during a crime?' },
      ],
      arrive: [
        { who: 'FRIEND', text: 'The souk? He’s hiding a birthday cake in a flower market?' },
      ],
      memory: 'Tailed a man in satin',
    },
    {
      id: 'souk', clock: '8:00 PM', kicker: 'MISSION 4', title: 'SOUK SHOWDOWN', sub: 'Souk al-Zahr',
      hook: 'Le Habileh finds a loophole and the Habileh Crew holds the souk. Christelle gets a gold pistol that only dazzles.',
      cutscene: [
        { who: 'FRIEND', text: 'You said you’d stay out of her night!' },
        { who: 'MARCO', text: 'Her night, yes. The cake is a separate event. Habileh Crew!' },
        { who: 'FRIEND', text: 'He has a crew. Of course he has a crew.' },
        { who: 'FRIEND', text: 'Here. Don’t ask why I have this. It only dazzles.' },
      ],
      objectives: {
        exit: 'Step out of the car.',
        fight: 'Knock out the Habileh Crew.',
      },
      counter: 'CREW LEFT',
      barks: [
        { who: 'CREW', text: 'Not the jacket! Anything but the jacket!' },
        { who: 'CREW', text: 'Is it too late to switch sides?' },
        { who: 'CREW', text: 'Ow. That was rude. Accurate, but rude.' },
        { who: 'CREW', text: 'Le Habileh, she’s really good at this!' },
        { who: 'MARCO', text: 'Hold the line! Think of the cake!' },
        { who: 'CREW', text: 'I only joined for the jackets!' },
        { who: 'CREW', text: 'Tell my mother I looked great.' },
        { who: 'FRIEND', text: 'Behind the lemons! Left! Your other left!' },
        { who: 'MARCO', text: 'Protect the cake! And my hair!' },
      ],
      after: [
        { who: 'MARCO', text: 'Fine! Then I’m taking the cake to go!' },
        { who: 'ROSE', text: 'My lilies! Oh, it’s you, chérie. These were for you anyway.' },
        { who: 'FRIEND', text: 'She means in general. Florists. They love birthdays. Get in the car.' },
      ],
      memory: 'Six knockouts. One very upset florist',
    },
    {
      id: 'chase', clock: '8:20 PM', kicker: 'MISSION 5', title: 'CAKE THIEF', sub: 'Stop that silver car',
      hook: 'Le Habileh makes a run for it with the cake, and even calls to negotiate. Ram him until his car gives up.',
      call: [   // contact: LE HABILEH
        { who: 'MARCO', text: 'How did you get this number? Wait. I called you.' },
        { who: 'MARCO', text: 'Please don’t ram me. The car is leased.' },
      ],
      objectives: {
        enterCar: 'Get back in a car.',
        chase: 'Stop Le Habileh’s car. Ram it off the road.',
      },
      meter: 'MARCO’S CAR',
      barks: [
        { who: 'MARCO', text: 'Careful! There’s a cake in here!' },
        { who: 'FRIEND', text: 'Don’t hit the cake! Hit everything else!' },
        { who: 'MARCO', text: 'You’re getting dust on my upholstery!' },
        { who: 'LUMEN', text: 'This hour is brought to you by Habileh Motors. Because matte is for quitters.' },
        { who: 'MARCO', text: 'I am indicating! I am a responsible criminal!' },
      ],
      hit: ['Bump!', 'Nice hit', 'He’s slowing'],
      fail: 'Le Habileh got away. Don’t worry, he only knows one route.',
      caught: [
        { who: 'MARCO', text: 'Okay, okay. Truce. The cake is fine. I held it like a baby.' },
        { who: 'MARCO', text: 'Take it. Seatbelt on the cake. Happy birthday, by the way. I mean that.' },
        { who: 'FRIEND', text: 'He does mean that. Not that I’d know. I’ve never met him. Drive.' },
      ],
      afterText: { title: 'UNKNOWN NUMBER', text: 'Two: {{REASON_2: you look after the people you love, every single time}}.' },
      afterText2: { title: 'UNKNOWN NUMBER', text: 'Now get that cake to Hotel 04. In one piece. I’m begging.' },
      memory: 'Got the cake back. Le Habileh held it like a baby',
    },
    {
      id: 'delivery', clock: '8:45 PM', kicker: 'MISSION 6', title: 'HANDLE WITH CARE', sub: 'One cake, three layers',
      hook: 'Get the cake to the Hotel 04 service door before the party starts. Every bump counts.',
      objectives: {
        deliver: 'Deliver the cake to the Hotel 04 service door.',
      },
      meter: 'CAKE',
      barks: [
        { who: 'FRIEND', text: 'Every bump, I feel it in my soul.' },
        { who: 'LUMEN', text: '04 FM. This one goes out to a birthday girl on the Corniche. {{SONG: She knows the one}}.' },
        { who: 'FRIEND', text: 'Gentle. Gentle. It has three layers.' },
        { who: 'LUMEN', text: 'Traffic: the Corniche is filling up fast tonight. Nobody will tell me why.' },
        { who: 'FRIEND', text: 'Drive like your grandmother is holding the cake.' },
      ],
      bump: [
        { who: 'FRIEND', text: 'The cake! Is the cake okay?' },
        { who: 'FRIEND', text: 'That was a curb. That was definitely a curb.' },
        { who: 'FRIEND', text: 'I heard a layer move.' },
        { who: 'FRIEND', text: 'We don’t talk about that one.' },
        { who: 'FRIEND', text: 'Karim is going to feel that from the bakery.' },
        { who: 'FRIEND', text: 'It’s fine. It’s rustic now.' },
      ],
      failCake: 'The cake didn’t make it. Chef Karim always bakes a spare.',
      failTime: 'Elie is checking his watch. Try again.',
      // Elie's line depends on how much cake is left (engine picks the first tier with cake% ≥ min).
      arriveTiers: [
        { min: 90, who: 'ELIE', text: 'Madame. Not a crumb out of place. I’m almost moved.' },
        { min: 50, who: 'ELIE', text: 'Madame. I’ll take it from here. It’s… surprisingly intact.' },
        { min: 0, who: 'ELIE', text: 'Madame. I’ve seen worse. Not recently. But I have.' },
      ],
      arrive: [
        { who: 'FRIEND', text: 'Now go. Someone wants you to see something first.' },
      ],
      memory: 'Delivered the cake, {cake}% intact',   // {cake} is filled by the engine at pass time
    },
    {
      id: 'photo', clock: '9:15 PM', kicker: 'MISSION 7', title: 'ONE FOR THE WALL', sub: 'Lantern Point',
      hook: 'One quiet stop at the end of the Corniche: a photo, and a memory.',
      call: [
        { who: 'CALLER', text: 'Before you go up. Lantern Point, end of the Corniche. Stop the car.' },
        { who: 'CALLER', text: '{{MEMORY_1: Some of my favourite memories of us started on a drive like this}}. Here’s to one more.' },
      ],
      objectives: {
        drive: 'Drive to Lantern Point.',
        hold: 'Stop the car and hold still.',
      },
      meter: 'HOLD STILL',
      photo: [
        { who: 'FRIEND', text: 'Hold still. Chin up. Don’t do the face.' },
        { who: 'FRIEND', text: '…Perfect.' },
      ],
      polaroid: 'Christelle · 04 Bay · Dec 7',
      // If PHOTO is set, the polaroid develops into that real photo ~2 s later, with PHOTO_CAPTION.
      photoImage: '{{PHOTO:}}',
      photoCaption: '{{PHOTO_CAPTION: Christelle · 04 Bay · Dec 7}}',
      memory: 'One for the wall',
    },
    {
      id: 'heli', clock: '9:45 PM', kicker: 'MISSION 8', title: 'ABOVE IT ALL', sub: 'Lantern Point · 9:45 PM',
      hook: 'The Corniche is gridlocked, so the caller sends a gold helicopter to Lantern Point. She grapples up and lands on the Hotel 04 roof.',
      call: [
        { who: 'CALLER', text: 'Change of plan. The Corniche is gridlocked. The whole city is out tonight.' },
        { who: 'CALLER', text: 'Don’t start the car. Look up.' },
        { who: 'CHRISTELLE', text: 'You didn’t.' },
        { who: 'CALLER', text: 'I did. It’s gold. Obviously.' },
      ],
      objectives: {
        grapple: 'Grapple up to the helicopter. Press G.',
        fly: 'Fly across the bay. Land on the Hotel 04 roof.',
        drive: 'Take the elevator at Hotel 04.',   // fallback if no helicopter is available
      },
      reveal: [
        { who: 'FRIEND', text: 'Okay. That’s a helicopter. Go. I’ll bring the car. And the cake’s fine, before you ask.' },
      ],
      // phone: true → shown in the phone panel (she's alone in the helicopter); otherwise a radio subtitle.
      flight: [
        { who: 'LUMEN', text: '04 FM. If you see a gold helicopter over the bay tonight, no, you didn’t.' },
        { who: 'FRIEND', phone: true, text: '{{INSIDE_JOKE: For the record, they rehearsed every one of those phone calls.}}' },
        { who: 'CALLER', phone: true, text: 'The third one I wanted to say in person. Land on the roof. I’m there.' },
      ],
      memory: 'Took the long way up',
    },
  ],

  // Shared mission UI strings.
  ui: {
    passed: 'MISSION PASSED',
    failed: 'MISSION FAILED',
    retry: 'Retrying from checkpoint…',
    reward: '+1 MEMORY',
    incoming: 'INCOMING CALL',
    skip: 'ENTER · SKIP',
    stopHint: 'Slow down to stop',
  },

  // Legacy three-signal flow (used by the current main.js until the mission engine is wired in).
  signals: [
    {
      title: 'The first light',
      copy: 'Take the Marina GT east along the waterfront. Look for the gold.',
      count: 'SIGNAL 1 OF 3',
      toast: 'SIGNAL 1 OF 3 · THE WATER',
      messageTitle: 'THE FIRST LIGHT',
      message: 'One: {{REASON_1: you make everything more fun just by showing up}}. The bay tried to match it tonight and lost. Next: Night Bloom, inland.',
      ambient: [
        'No rush. Windows down. This part of the drive is half the point.',
        'Follow the water. You’ll see the gold before I can explain it.',
      ],
    },
    {
      title: 'Follow the lights',
      copy: 'Head inland to the Night Bloom gardens. Any car will do.',
      count: 'SIGNAL 2 OF 3',
      toast: 'SIGNAL 2 OF 3 · NIGHT BLOOM',
      messageTitle: 'NIGHT BLOOM',
      message: 'Two: {{REASON_2: you look after the people you love, every single time}}. These flowers only open after dark. So do the best surprises.',
      ambient: [
        '{{MEMORY_1: Some of my favourite memories of us started on a drive like this}}. Here’s to one more.',
        'Any car will do. You look good in all of them anyway.',
      ],
    },
    {
      title: 'One last turn',
      copy: 'Back to the water. Hotel 04 is lit up and waiting for you.',
      count: 'SIGNAL 3 OF 3',
      toast: 'SIGNAL 3 OF 3 · HOTEL 04',
      messageTitle: 'HOTEL 04',
      message: 'The third one I want to tell you in person. Take the elevator all the way up.',
      ambient: [
        'Almost there. Try not to guess. You’re going to guess.',
        '{{INSIDE_JOKE: Yes, I planned all of this. No, I’m not as calm as I sound.}}',
      ],
    },
  ],

  // Shown instead of the bare toast(car.name) when she gets into each car (≤ 40 chars).
  cars: {
    'MARINA GT': 'Marina GT · your colour',
    'SOLSTICE': 'Solstice · top down, gold rims. Very you',
    'NOCTURNE S': 'Nocturne S · dark, fast, a bit dramatic',
    'PEARL GT': 'Pearl GT · matches the suit, on purpose',
  },

  finale: {
    caption: { place: 'HOTEL 04', time: 'Rooftop · 9:58 PM' },
    // Timeline in seconds after the fade clears (ft in updateFinale). ~30 s, card last.
    //  phone: the caller's number rings, now showing their name (UNKNOWN NUMBER → {{SIGNATURE}}); the pill
    //  folds away at hangUpAt and the speaker-labelled subtitles carry the call.
    //  subtitles: {t, text, speaker, hold, big?}. speaker '' = no label; big = larger type, alone on screen.
    //  signAt/signDur: neon sign lights; craneAt: start camera shot B (wide crane); cardAt: final card.
    phone: { at: 3.0, contact: '{{SIGNATURE: You know who}}', talkAt: 4.0, hangUpAt: 6.5 },
    subtitles: [
      { t: 4.0, speaker: '{{SIGNATURE: You know who}}', text: 'You made it.', hold: 2.5 },
      { t: 7.0, speaker: '{{SIGNATURE: You know who}}', text: 'Le Habileh’s job was to keep you busy for three hours. He took it very seriously.', hold: 4.0 },
      { t: 11.5, speaker: '{{SIGNATURE: You know who}}', text: 'Karim, Rose, Elie, the radio. The whole city was in on it.', hold: 3.5 },
      { t: 15.5, speaker: '{{SIGNATURE: You know who}}', text: 'And three. Out loud, like I promised:', hold: 2.5 },
      { t: 18.5, speaker: '', big: true, text: '{{REASON_3: every good night I can remember has you in it}}.', hold: 5.5 },
      { t: 24.5, speaker: '{{SIGNATURE: You know who}}', text: 'Look up.', hold: 2.0 },
    ],
    // If PERSONAL.IN_ROOM is set ('yes'): the giver says the third thing out loud, nothing on screen.
    inRoom: '{{IN_ROOM:}}',
    subtitlesInRoom: [
      { t: 4.0, speaker: '{{SIGNATURE: You know who}}', text: 'You made it.', hold: 2.5 },
      { t: 7.0, speaker: '{{SIGNATURE: You know who}}', text: 'Le Habileh’s job was to keep you busy for three hours. He took it very seriously.', hold: 4.0 },
      { t: 11.5, speaker: '{{SIGNATURE: You know who}}', text: 'Karim, Rose, Elie, the radio. The whole city was in on it.', hold: 3.5 },
      { t: 15.5, speaker: '{{SIGNATURE: You know who}}', text: 'And three. I’m not going to text this one.', hold: 3.0 },
      { t: 24.5, speaker: '{{SIGNATURE: You know who}}', text: 'Look up.', hold: 2.0 },
    ],
    signAt: 24.5, signDur: 3.0, craneAt: 24.5,
    cardAt: 28.5,
    subtitlesEnd: 26.5,
    sign: {
      line1: 'Happy Birthday,',
      line2: 'Christelle',
      tagline: '✦  DEC 7  ·  ALL FOR YOU  ✦',
    },
    card: {
      kicker: 'THE WHOLE CITY WAS IN ON IT',
      headline: 'Happy birthday, Christelle.',
      headlineHTML: 'Happy birthday, <em>Christelle.</em>',
      sub: 'The race, the cake, the helicopter. All of it, just so you’d know how loved you are.',
      signoff: '— {{SIGNATURE: someone who loves you}}',
      signoffInRoom: 'P.S. Look up from the screen.',
      cruise: 'KEEP CRUISING',
      replay: 'DRIVE IT AGAIN',
    },
    // Optional GTA-style end stats (engine.getStats() fills {memories} {total} {cake} {retries}).
    stats: {
      title: 'TONIGHT',
      rows: [
        ['MEMORIES', '{memories} / {total}'],
        ['CAKE INTEGRITY', '{cake}%'],
        ['LE HABILEH’S DIGNITY', '0%'],
        ['RETRIES', '{retries} (nobody’s counting)'],
      ],
    },
    // Optional "starring" roll from PERSONAL.CREDITS (e.g. 'GAELLE · Maya\nCHEF KARIM · Dad'); empty = skip.
    creditsTitle: 'STARRING',
    credits: '{{CREDITS:}}',
  },

  epilogueToast: 'The night is yours · keep cruising',
  epilogueTitle: 'ONE MORE NOTE',
  // title (optional) overrides epilogueTitle for that line.
  epilogue: [
    { t: 6, text: 'No more missions. Just you, the Corniche, and every road in the city.' },
    { t: 45, title: 'LE HABILEH', text: 'Rematch. Corniche. Whenever. (Happy birthday. I meant it.)' },
    { t: 90, text: 'P.S. {{MEMORY_2: Next time, I’m driving and you’re picking the music}}.' },
    { t: 140, text: 'Happy birthday, Christelle. Stay out as late as you like.' },
  ],
};

const PLACEHOLDER = /\{\{\s*([A-Za-z0-9_]+)\s*(?::\s*([^}]*?))?\s*\}\}/g;

// Replace {{KEY: default}} with values[KEY] (if a non-empty string) or the default.
export function fill(text, values = {}) {
  if (typeof text !== 'string') return text;
  return text.replace(PLACEHOLDER, (_, key, def = '') => {
    const v = values[key];
    return typeof v === 'string' && v.trim() ? v.trim() : def;
  });
}

// Fill every string in a nested object/array (e.g. fillAll(STORY, PERSONAL)).
export function fillAll(node, values = {}) {
  if (typeof node === 'string') return fill(node, values);
  if (Array.isArray(node)) return node.map(n => fillAll(n, values));
  if (node && typeof node === 'object') {
    const out = {};
    for (const k in node) out[k] = fillAll(node[k], values);
    return out;
  }
  return node;
}
