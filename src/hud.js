// Afterglow mission HUD: title cards, phone calls, MISSION PASSED/FAILED banners, objective line,
// speaker subtitles, meters/timer/counter, countdown, letterbox, camera flash + polaroid.
// Everything is created and styled from JS (no edits to index.html / styles.css needed).
// Usage: const hud = createHud(); hud.titleCard('MISSION 2', 'CORNICHE RUN', 'Clock Tower Square');

const CSS = `
#ag-hud{position:fixed;inset:0;z-index:20;pointer-events:none;font-family:'DM Sans',Arial,sans-serif;color:#fff8f1}
#ag-hud *{box-sizing:border-box}
#ag-hud .ag-show{opacity:1!important;transform:none!important}

/* title card */
.ag-title{position:absolute;left:7vw;top:38vh;max-width:min(620px,80vw);opacity:0;transform:translateX(-24px);transition:opacity .7s ease,transform .9s cubic-bezier(.2,.8,.2,1)}
.ag-title .k{font-size:11px;font-weight:700;letter-spacing:.34em;color:#ffdf9a;text-shadow:0 0 14px rgba(255,170,90,.55)}
.ag-title h2{margin:8px 0 10px;font:italic 600 clamp(38px,5.4vw,74px)/1 'Playfair Display',Georgia,serif;letter-spacing:.01em;color:#fff4e6;text-shadow:0 4px 34px rgba(255,80,190,.45),0 1px 2px rgba(0,0,0,.6)}
.ag-title .rule{height:1px;width:0;background:linear-gradient(90deg,#ffdf9a,rgba(255,114,194,.8),transparent);transition:width 1.2s .25s cubic-bezier(.2,.8,.2,1)}
.ag-title.ag-show .rule{width:100%}
.ag-title .s{margin-top:10px;font-size:12px;letter-spacing:.2em;text-transform:uppercase;color:rgba(255,248,241,.72)}

/* phone */
.ag-phone{position:absolute;right:34px;top:250px;width:290px;padding:16px 18px 15px;border-radius:22px;background:linear-gradient(160deg,rgba(38,18,54,.9),rgba(18,9,28,.9));border:1px solid rgba(255,223,154,.35);box-shadow:0 18px 50px rgba(8,2,16,.55),inset 0 1px 0 rgba(255,255,255,.08);backdrop-filter:blur(10px);opacity:0;transform:translateX(26px);transition:opacity .35s ease,transform .45s cubic-bezier(.2,.8,.2,1)}
.ag-phone .row{display:flex;align-items:center;gap:12px}
.ag-phone .av{flex:none;width:44px;height:44px;border-radius:50%;display:grid;place-items:center;font:italic 600 19px 'Playfair Display',Georgia,serif;color:#1b0c22;background:radial-gradient(circle at 35% 30%,#fff1c9,#ffdf9a 45%,#d9a64a);box-shadow:0 0 0 0 rgba(255,223,154,.6)}
.ag-phone.ringing .av{animation:ag-ring 1.1s infinite}
@keyframes ag-ring{0%{box-shadow:0 0 0 0 rgba(255,223,154,.65)}100%{box-shadow:0 0 0 16px rgba(255,223,154,0)}}
.ag-phone .who{font-size:13px;font-weight:700;letter-spacing:.14em}
.ag-phone .st{font-size:11px;letter-spacing:.24em;color:#ff72c2;margin-top:3px;font-weight:700}
.ag-phone.talking .st{color:#ffdf9a}
.ag-phone .line{margin-top:12px;padding-top:11px;border-top:1px solid rgba(255,255,255,.1);font:italic 500 15px/1.45 'Playfair Display',Georgia,serif;color:#fff6ec;min-height:22px}
.ag-phone .line:empty{display:none}
.ag-phone .st:empty{display:none}
.ag-phone .btns{display:flex;justify-content:space-between;margin-top:12px}
.ag-phone .btns i{width:34px;height:34px;border-radius:50%;display:block}
.ag-phone .btns i:first-child{background:#e2457a;box-shadow:0 0 14px rgba(226,69,122,.5)}
.ag-phone .btns i:last-child{background:#3fcf8e;box-shadow:0 0 14px rgba(63,207,142,.5)}
.ag-phone.talking .btns{display:none}

/* banner */
.ag-banner{position:absolute;left:0;right:0;top:30vh;text-align:center;opacity:0;transform:scale(.96);transition:opacity .45s ease,transform .6s cubic-bezier(.2,.8,.2,1)}
.ag-banner .band{display:inline-block;padding:18px 70px 16px;background:linear-gradient(90deg,transparent,rgba(16,7,26,.78) 18%,rgba(16,7,26,.78) 82%,transparent)}
.ag-banner h3{margin:0;font:italic 700 clamp(36px,4.8vw,64px)/1 'Playfair Display',Georgia,serif;letter-spacing:.04em;color:#ffdf9a;text-shadow:0 0 28px rgba(255,170,80,.55),0 2px 2px rgba(0,0,0,.5)}
.ag-banner.fail h3{color:#ff8fcf;text-shadow:0 0 28px rgba(255,60,150,.55),0 2px 2px rgba(0,0,0,.5)}
.ag-banner .s{margin-top:10px;font-size:13px;letter-spacing:.08em;color:rgba(255,248,241,.86)}
.ag-banner .chip{display:inline-block;margin-top:12px;padding:6px 14px;border:1px solid rgba(255,223,154,.6);border-radius:30px;font-size:11px;font-weight:700;letter-spacing:.22em;color:#ffdf9a;background:rgba(255,223,154,.08)}
.ag-banner .chip:empty{display:none}

/* objective + subtitles */
.ag-obj{position:absolute;left:0;right:0;margin:0 auto;width:fit-content;bottom:42px;transform:translateY(8px);max-width:min(720px,70vw);padding:9px 18px;font-size:14px;letter-spacing:.03em;text-align:center;color:#fff8f1;background:linear-gradient(90deg,transparent,rgba(16,7,26,.66) 15%,rgba(16,7,26,.66) 85%,transparent);text-shadow:0 1px 6px rgba(0,0,0,.6);opacity:0;transition:opacity .4s,transform .4s}
.ag-obj b{color:#ffdf9a;font-weight:700}
.ag-sub{position:absolute;left:0;right:0;margin:0 auto;width:fit-content;bottom:13vh;transform:translateY(6px);max-width:min(780px,86vw);padding:9px 22px 10px;border-radius:12px;background:rgba(10,4,18,.66);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:0 6px 24px rgba(0,0,0,.35);text-align:center;font:italic 500 clamp(17px,1.55vw,22px)/1.4 'Playfair Display',Georgia,serif;color:#fff;text-shadow:0 1px 3px rgba(0,0,0,.9),0 0 14px rgba(0,0,0,.55);opacity:0;transition:opacity .35s,transform .35s}
.ag-sub .sp{font:700 11px 'DM Sans',Arial,sans-serif;letter-spacing:.24em;text-transform:uppercase;color:#ffdf9a;margin-right:10px;font-style:normal;vertical-align:2px}
.ag-sub .sp.MARCO,.ag-sub .sp.CREW{color:#c9d2ff}
.ag-sub .sp.FRIEND{color:#ff9ad6}
body.cinematic .ag-sub,.ag-lb .ag-sub{bottom:15vh}
.ag-sub.big{bottom:20vh!important;max-width:min(900px,84vw);padding:14px 30px 15px;font:italic 500 clamp(24px,2.5vw,36px)/1.35 'Playfair Display',Georgia,serif;color:#fff;background:rgba(10,4,18,.7)}

/* end-of-night stats */
.ag-stats{position:absolute;left:7vw;top:26vh;width:min(420px,80vw);padding:22px 26px 20px;background:linear-gradient(110deg,rgba(18,8,28,.9),rgba(18,8,28,.55));border-left:1px solid rgba(255,223,154,.75);opacity:0;transform:translateX(-20px);transition:opacity .6s,transform .8s cubic-bezier(.2,.8,.2,1)}
.ag-stats h4{margin:0 0 14px;font:700 11px 'DM Sans';letter-spacing:.34em;color:#ffdf9a}
.ag-stats .r{display:flex;justify-content:space-between;gap:20px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.08);font-size:12px;letter-spacing:.12em;opacity:0;transform:translateY(6px);transition:.4s}
.ag-stats .r b{font:italic 600 16px 'Playfair Display',Georgia,serif;letter-spacing:.02em;color:#fff4e6}
.ag-stats.ag-show .r{opacity:1;transform:none}

/* meters */
.ag-meters{position:absolute;left:36px;bottom:64px;width:250px;display:flex;flex-direction:column;gap:10px}
.ag-meter{padding:10px 12px 11px;background:linear-gradient(100deg,rgba(24,12,34,.74),rgba(24,12,34,.25));border-left:1px solid rgba(255,223,154,.7);opacity:0;transform:translateX(-10px);transition:.3s}
.ag-meter .l{display:flex;justify-content:space-between;font-size:11px;font-weight:700;letter-spacing:.2em;color:#ffdf9a;margin-bottom:7px}
.ag-meter .l span:last-child{color:rgba(255,248,241,.8)}
.ag-meter .bar{position:relative;height:6px;background:rgba(255,255,255,.12);border-radius:3px;overflow:hidden}
.ag-meter .bar i{position:absolute;left:0;top:0;bottom:0;width:0;background:linear-gradient(90deg,#ffdf9a,#ff72c2);box-shadow:0 0 10px rgba(255,140,200,.6);transition:width .15s linear}
.ag-meter .bar u{position:absolute;top:0;bottom:0;background:rgba(120,255,190,.22);border-left:1px solid rgba(120,255,190,.6);border-right:1px solid rgba(120,255,190,.6)}
.ag-meter .bar s{position:absolute;top:-3px;bottom:-3px;width:3px;margin-left:-1px;background:#fff;border-radius:2px;box-shadow:0 0 8px #fff;text-decoration:none}
.ag-meter.warn .bar i{background:linear-gradient(90deg,#ff72c2,#ff3d8b)}
.ag-meter.warn{border-left-color:#ff72c2}
.ag-meter.big .v{font:600 26px 'Playfair Display',Georgia,serif;color:#fff4e6;letter-spacing:.04em}

/* countdown */
.ag-count{position:absolute;left:50%;top:40vh;transform:translate(-50%,-50%) scale(1.4);font:italic 700 120px/1 'Playfair Display',Georgia,serif;color:#ffdf9a;text-shadow:0 0 40px rgba(255,150,80,.7);opacity:0;transition:opacity .2s,transform .5s cubic-bezier(.2,.8,.2,1)}
.ag-count.ag-show{transform:translate(-50%,-50%) scale(1)!important}

/* letterbox */
.ag-bar{position:absolute;left:0;right:0;height:0;background:#07030c;transition:height .8s cubic-bezier(.6,0,.2,1)}
.ag-bar.t{top:0}.ag-bar.b{bottom:0}
.ag-lb .ag-bar{height:9vh}
.ag-lb ~ * .ag-obj{opacity:0}
.ag-skip{position:absolute;right:30px;bottom:calc(9vh + 14px);font-size:11px;letter-spacing:.22em;color:rgba(255,248,241,.6);opacity:0;transition:.4s}
.ag-lb .ag-skip{opacity:1}

/* flash + polaroid */
.ag-flash{position:absolute;inset:0;background:#fff;opacity:0;transition:opacity .9s ease}
.ag-flash.on{opacity:.95;transition:none}
.ag-pol{position:absolute;right:15vw;top:22vh;width:min(300px,40vw);padding:14px 14px 0;background:#fbf6ee;box-shadow:0 30px 70px rgba(0,0,0,.5);opacity:0;transform:rotate(5deg) translateY(30px);transition:opacity .6s,transform .9s cubic-bezier(.2,.8,.2,1)}
.ag-pol.ag-show{transform:rotate(-3deg)!important}
.ag-pol .img{aspect-ratio:1/1;background:linear-gradient(180deg,#3a1c56 0%,#c8457f 55%,#ffb36b 80%,#2a1638 81%,#120a1e 100%);background-size:cover;background-position:center}
.ag-pol .cap{padding:14px 4px 18px;text-align:center;font:italic 500 18px 'Playfair Display',Georgia,serif;color:#3a2440}

/* cinematic (cutscenes + rooftop finale): only cinematic elements stay */
body.cinematic #ag-hud .ag-obj,body.cinematic #ag-hud .ag-meters,body.cinematic #ag-hud .ag-title,body.cinematic #ag-hud .ag-banner,body.cinematic #ag-hud .ag-count{opacity:0!important;visibility:hidden}
body.cinematic #ag-hud:not(.ag-finale) .ag-phone{opacity:0!important;visibility:hidden}
#ag-hud.ag-finale .ag-obj,#ag-hud.ag-finale .ag-meters,#ag-hud.ag-finale .ag-title,#ag-hud.ag-finale .ag-banner,#ag-hud.ag-finale .ag-count,#ag-hud.ag-finale .ag-pol{display:none}
body.cinematic #mission{opacity:0!important}

/* compact mission panel (main.js #mission): full card for ~4 s on a new objective, then a single line */
#mission{transition:opacity .3s,padding .35s ease,width .35s ease}
#mission.ag-compact{padding:9px 14px 9px 13px;width:auto;max-width:min(440px,60vw)}
#mission.ag-compact .mission-kicker,#mission.ag-compact h1,#mission.ag-compact .mission-progress,#mission.ag-compact .mission-count{display:none}
#mission.ag-compact p{font-size:13px;line-height:1.35;color:#fff8f1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#mission.ag-compact p::before{content:'◆';color:#ffdf9a;font-size:9px;margin-right:8px;vertical-align:2px}
#mission.ag-empty{opacity:0}

@media (max-width:700px){.ag-phone{top:auto;bottom:150px;right:14px;width:240px}.ag-meters{left:18px;bottom:120px;width:200px}.ag-title{left:6vw}}
`;

export function createHud(doc = globalThis.document) {
  if (!doc) return createNullHud();
  if (!doc.getElementById('ag-hud-css')) {
    const st = doc.createElement('style'); st.id = 'ag-hud-css'; st.textContent = CSS; doc.head.appendChild(st);
  }
  const old = doc.getElementById('ag-hud'); if (old) old.remove();
  const root = doc.createElement('div'); root.id = 'ag-hud';
  root.innerHTML = `
    <div class="ag-bar t"></div><div class="ag-bar b"></div><div class="ag-skip">ENTER · SKIP</div>
    <div class="ag-title"><div class="k"></div><h2></h2><div class="rule"></div><div class="s"></div></div>
    <div class="ag-phone"><div class="row"><div class="av">?</div><div><div class="who"></div><div class="st"></div></div></div><div class="line"></div><div class="btns"><i></i><i></i></div></div>
    <div class="ag-banner"><div class="band"><h3></h3><div class="s"></div><div class="chip"></div></div></div>
    <div class="ag-meters"></div>
    <div class="ag-count"></div>
    <div class="ag-sub"></div>
    <div class="ag-obj"></div>
    <div class="ag-pol"><div class="img"></div><div class="cap"></div></div>
    <div class="ag-stats"><h4></h4><div class="rows"></div></div>
    <div class="ag-flash"></div>`;
  doc.body.appendChild(root);
  const q = s => root.querySelector(s);
  const timers = {};
  const later = (key, ms, fn) => { clearTimeout(timers[key]); timers[key] = setTimeout(fn, ms); };
  const show = (el, on) => el.classList.toggle('ag-show', !!on);
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const meters = new Map();
  let lastObjective = null;
  const compactAfter = 4000;
  let callStart = 0;

  const hud = {
    root,
    titleCard(kicker, title, sub = '', ms = 3600) {
      const el = q('.ag-title');
      el.querySelector('.k').textContent = kicker; el.querySelector('h2').textContent = title; el.querySelector('.s').textContent = sub;
      show(el, true); later('title', ms, () => show(el, false));
    },
    hideTitle() { show(q('.ag-title'), false); },
    // state: 'ringing' | 'talking' | 'hidden'
    // avatar: letter shown in the gold circle (default '?' for UNKNOWN NUMBER, else the contact's initial)
    phone(contact, state = 'ringing', line = '', speaker = '', avatar) {
      const el = q('.ag-phone');
      if (state === 'hidden') { show(el, false); el.classList.remove('ringing', 'talking'); return; }
      el.querySelector('.who').textContent = contact;
      el.querySelector('.av').textContent = avatar ?? (/^unknown/i.test(contact) ? '?' : (contact.trim()[0] || '?').toUpperCase());
      el.classList.toggle('ringing', state === 'ringing'); el.classList.toggle('talking', state === 'talking');
      if (state === 'ringing') { el.querySelector('.st').textContent = 'INCOMING CALL'; callStart = Date.now(); }
      else { const s = Math.floor((Date.now() - callStart) / 1000); el.querySelector('.st').textContent = 'ON CALL · ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
      el.querySelector('.line').innerHTML = line ? (speaker && speaker !== contact ? `<span style="font:700 11px 'DM Sans';letter-spacing:.22em;color:#ff9ad6;display:block;margin-bottom:4px;font-style:normal">${esc(speaker)}</span>` : '') + esc(line) : '';
      show(el, true);
    },
    banner(kind, title, sub = '', chip = '', ms = 3800) {
      const el = q('.ag-banner');
      el.classList.toggle('fail', kind === 'failed');
      el.querySelector('h3').textContent = title; el.querySelector('.s').textContent = sub; el.querySelector('.chip').textContent = chip;
      show(el, true); later('banner', ms, () => show(el, false));
    },
    hideBanner() { show(q('.ag-banner'), false); },
    // One objective on screen: in the game it goes into main.js's #mission panel (expanded ~4 s, then a
    // compact single line); without that panel (test page) it shows as the bottom line. Same text = no-op.
    objective(html) {
      html = html || '';
      if (html === lastObjective) return;
      lastObjective = html;
      const el = q('.ag-obj'), panel = doc.getElementById('mission'), copy = doc.getElementById('mission-copy');
      if (panel && copy) {
        show(el, false);
        copy.textContent = html.replace(/<[^>]+>/g, '');
        panel.classList.toggle('ag-empty', !html);
        panel.classList.remove('ag-compact');
        clearTimeout(timers.compact);
        if (html) timers.compact = setTimeout(() => panel.classList.add('ag-compact'), compactAfter);
        return;
      }
      if (!html) { show(el, false); return; }
      el.innerHTML = html; show(el, true);
    },
    // Finale mode: only the finale phone, subtitles and stats remain (call engine.finale.end() to leave it).
    setFinale(on) { root.classList.toggle('ag-finale', !!on); },
    // cls: speaker colour class (cast key); 'big' = larger, label-less line held alone (finale REASON_3)
    subtitle(speaker, text, ms = 3200, cls = '') {
      const el = q('.ag-sub');
      if (!text) { show(el, false); return; }
      el.classList.toggle('big', cls === 'big');
      el.innerHTML = (speaker ? `<span class="sp ${esc(cls)}">${esc(speaker)}</span>` : '') + esc(text);
      show(el, true); later('sub', ms, () => show(el, false));
    },
    // meter(id, {label, value 0..1, text, band:[a,b] (0..1), mark: 0..1, warn, big})
    meter(id, o) {
      let el = meters.get(id);
      if (!o) { if (el) { show(el, false); const e = el; meters.delete(id); setTimeout(() => e.remove(), 400); } return; }
      if (!el) {
        el = doc.createElement('div'); el.className = 'ag-meter';
        el.innerHTML = '<div class="l"><span></span><span></span></div><div class="bar"><u></u><i></i><s></s></div><div class="v"></div>';
        q('.ag-meters').appendChild(el); meters.set(id, el);
        requestAnimationFrameSafe(() => show(el, true));
      }
      const [l1, l2] = el.querySelectorAll('.l span');
      l1.textContent = o.label ?? ''; l2.textContent = o.text ?? '';
      el.classList.toggle('warn', !!o.warn); el.classList.toggle('big', !!o.big);
      const bar = el.querySelector('.bar'); bar.style.display = o.value == null ? 'none' : '';
      el.querySelector('.v').textContent = o.big ? (o.text ?? '') : '';
      if (o.big) l2.textContent = '';
      el.querySelector('i').style.width = Math.round(Math.max(0, Math.min(1, o.value ?? 0)) * 100) + '%';
      const u = el.querySelector('u');
      if (o.band) { u.style.display = ''; u.style.left = o.band[0] * 100 + '%'; u.style.width = (o.band[1] - o.band[0]) * 100 + '%'; } else u.style.display = 'none';
      const s = el.querySelector('s');
      if (o.mark != null) { s.style.display = ''; s.style.left = Math.max(0, Math.min(1, o.mark)) * 100 + '%'; el.querySelector('i').style.opacity = .25; }
      else { s.style.display = 'none'; el.querySelector('i').style.opacity = 1; }
    },
    clearMeters() { for (const id of [...meters.keys()]) hud.meter(id, null); },
    countdown(text, ms = 800) {
      const el = q('.ag-count');
      if (!text) { show(el, false); return; }
      el.textContent = text; el.classList.remove('ag-show'); void el.offsetWidth; show(el, true);
      later('count', ms, () => show(el, false));
    },
    letterbox(on) { root.classList.toggle('ag-lb', !!on); },
    flash() { const el = q('.ag-flash'); el.classList.add('on'); void el.offsetWidth; requestAnimationFrameSafe(() => el.classList.remove('on')); },
    polaroid(caption, ms = 5200, imageURL = '') {
      const el = q('.ag-pol');
      if (!caption) { show(el, false); return; }
      el.querySelector('.cap').textContent = caption;
      if (imageURL) el.querySelector('.img').style.backgroundImage = `url(${imageURL})`;
      show(el, true); later('pol', ms, () => show(el, false));
    },
    // stats(title, [[label, value], ...], ms): GTA-style end-of-night panel, rows tick in one by one
    // also accepts engine.getStats() directly: hud.stats(engine.getStats(), ms)
    stats(title, rows, ms = 5000) {
      if (title && typeof title === 'object') { ms = (typeof rows === 'number' ? rows : ms); rows = title.rows; title = title.title; }
      const el = q('.ag-stats');
      if (!rows) { show(el, false); return; }
      el.querySelector('h4').textContent = title || '';
      el.querySelector('.rows').innerHTML = rows.map(([a, b], i) => `<div class="r" style="transition-delay:${0.15 + i * 0.22}s"><span>${esc(a)}</span><b>${esc(b)}</b></div>`).join('');
      el.classList.remove('ag-show'); void el.offsetWidth; show(el, true); later('stats', ms, () => show(el, false));
    },
    clear() {
      for (const k in timers) clearTimeout(timers[k]);
      ['.ag-title', '.ag-phone', '.ag-banner', '.ag-sub', '.ag-obj', '.ag-count', '.ag-pol', '.ag-stats'].forEach(s => show(q(s), false));
      hud.clearMeters(); hud.letterbox(false); hud.objective('');
    },
    destroy() { hud.clear(); root.remove(); },
  };
  return hud;
}

function requestAnimationFrameSafe(fn) { (globalThis.requestAnimationFrame || (f => setTimeout(f, 16)))(fn); }

// A no-DOM HUD with the same interface that records calls (used by the headless test).
export function createNullHud(log = null) {
  const rec = (name) => (...args) => { if (log) log.push([name, ...args]); };
  const h = {};
  for (const k of ['titleCard', 'hideTitle', 'phone', 'banner', 'hideBanner', 'objective', 'setFinale', 'subtitle', 'meter', 'clearMeters', 'countdown', 'letterbox', 'flash', 'polaroid', 'stats', 'clear', 'destroy']) h[k] = rec(k);
  return h;
}
