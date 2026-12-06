// Playwright: visual review 2 HUD checks (compact mission panel, subtitle plate on bright/dark, finale mode).
// Run ONLY under the shared GPU lock: /Users/georgio/.claude/jobs/b22b63a2/tmp/gpu-lock.sh node tests/hud_v2_shots.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire('/Users/georgio/.claude/jobs/b22b63a2/tmp/harness/node_modules/');
const { chromium } = require('playwright');
const OUT = '/Users/georgio/Downloads/afterglow-progress';
const outPath = name => { let p = path.join(OUT, `missions_02_${name}.png`), k = 2; while (fs.existsSync(p)) p = path.join(OUT, `missions_02_${name}_v${k++}.png`); return p; };
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://localhost:8799/missions_test.html');
  await page.waitForFunction(() => window.agReady === true);
  await page.evaluate(() => document.fonts.ready);
  const out = [];
  const shot = async (name, fn, settle = 700) => { const r = await page.evaluate(fn); await page.waitForTimeout(settle); const p = outPath(name); await page.screenshot({ path: p }); out.push([p, r]); };
  await shot('panel_expanded', () => { const e = ag.fresh(); e.start(); ag.tick(3); ag.runUntil(s => s.stepType === 'enterCar', 30); return document.getElementById('mission').className; }, 400);
  await page.waitForTimeout(4200);
  await shot('panel_compact', () => document.getElementById('mission').className + ' | ag-obj visible: ' + getComputedStyle(document.querySelector('#ag-hud .ag-obj')).opacity, 200);
  await shot('subtitle_bright_bg', () => { document.querySelector('.sky').style.background = 'linear-gradient(180deg,#fff6e0,#ffd9a0 60%,#ffffff)'; ag.hud.subtitle('GAELLE', 'Look at you. Ivory suit, gold everything. Drive.', 8000, 'FRIEND'); return 'bright'; });
  await shot('subtitle_dark_bg', () => { document.querySelector('.sky').style.background = '#05020a'; ag.hud.subtitle('LE HABILEH', 'The jacket speaks for itself.', 8000, 'MARCO'); return 'dark'; });
  await shot('finale_mode', () => {
    document.querySelector('.sky').style.background = '';
    const e = ag.fresh(); e.start(); ag.runUntil(s => s.stepType === 'goto', 60);   // mid M1, call + objective live
    document.body.classList.add('cinematic'); e.finale.reset();
    for (let ft = 0; ft <= 7.5; ft += 0.1) e.finale.tick(ft);
    const vis = sel => { const el = document.querySelector(sel); const cs = getComputedStyle(el); return cs.opacity !== '0' && cs.visibility !== 'hidden' && cs.display !== 'none' && el.classList.contains('ag-show'); };
    return JSON.stringify({ objective: vis('#ag-hud .ag-obj'), phoneVisible: vis('#ag-hud .ag-phone'), finished: e.state.finished, missionPanelOpacity: getComputedStyle(document.getElementById('mission')).opacity });
  }, 600);
  for (const [p, r] of out) console.log(p, '→', r);
  console.log('page errors:', errors.length ? errors : 'none');
} finally { await browser.close(); }
