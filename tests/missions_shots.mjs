// Playwright screenshots of the mission HUD driven by the real engine on a stub world.
// Run ONLY under the shared GPU lock: /Users/georgio/.claude/jobs/b22b63a2/tmp/gpu-lock.sh node tests/missions_shots.mjs
// (dev server must serve v2 at http://localhost:8799/; one browser, closed at the end)
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire('/Users/georgio/.claude/jobs/b22b63a2/tmp/harness/node_modules/');
const { chromium } = require('playwright');
const OUT = '/Users/georgio/Downloads/afterglow-progress';
fs.mkdirSync(OUT, { recursive: true });
const outPath = name => { let p = path.join(OUT, `missions_01_${name}.png`), k = 2; while (fs.existsSync(p)) p = path.join(OUT, `missions_01_${name}_v${k++}.png`); return p; };

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', e => errors.push(e.message));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto('http://localhost:8799/missions_test.html');
await page.waitForFunction(() => window.agReady === true);
await page.evaluate(() => document.fonts.ready);
const shots = [];
async function shot(name, setup, settle = 900) {
  const ok = await page.evaluate(setup);
  await page.waitForTimeout(settle);
  const p = outPath(name); await page.screenshot({ path: p }); shots.push([p, ok]);
}
await shot('title_card', () => { const e = ag.fresh(); e.start(); ag.tick(0.2); return e.state.missionId; }, 1300);
await shot('phone_call', () => { ag.fresh().start(); ag.runUntil(s => s.stepType === 'call'); ag.tick(2.5); return ag.engine.state.stepType; }, 700);
await shot('mission_passed', () => { ag.fresh().start(); return ag.runUntil(s => s.phase === 'passed'); }, 900);
await shot('cutscene_subtitle', () => { const e = ag.fresh(); e.debugSkipTo(2); ag.tick(5.2); return e.state.stepType; }, 700);
await shot('race_countdown', () => { const e = ag.fresh(); e.debugSkipTo(2); ag.runUntil(s => s.stepType === 'race'); ag.tick(1.25); return e.state.stepType; }, 250);
await shot('tail_meter', () => { const e = ag.fresh(); e.debugSkipTo(3); ag.runUntil(s => s.stepType === 'tail'); ag.tick(6); return e.state.stepType; }, 600);
await shot('mission_failed', () => { const e = ag.fresh({ failTailOnce: true }); e.debugSkipTo(3); return ag.runUntil(s => s.phase === 'failed'); }, 900);
await shot('combat_counter', () => { const e = ag.fresh(); e.debugSkipTo(4); ag.runUntil(s => s.stepType === 'combat'); ag.tick(2.2); return e.state.stepType; }, 600);
await shot('delivery_meters', () => { const e = ag.fresh({ bumpOnce: true }); e.debugSkipTo(6); ag.tick(6); return e.state.stepType; }, 600);
await shot('photo_polaroid', () => { const e = ag.fresh(); e.debugSkipTo(7); ag.runUntil(s => s.stepType === 'cutscene'); ag.tick(2.6); return e.state.stepType; }, 1300);
await shot('heli_objective', () => { const e = ag.fresh(); e.debugSkipTo(8); ag.runUntil(s => s.stepType === 'heliBoard'); return e.state.stepType; }, 700);
const finale = await page.evaluate(() => { const e = ag.fresh(); e.start(); ag.runUntil((s, w) => w.W.finale, 3000); return ag.world.W.finale; });
await browser.close();
for (const [p, ok] of shots) console.log(ok ? 'ok ' : '?? ', String(ok).padEnd(10), p);
console.log('full chain in browser reached finale:', finale);
console.log('page errors:', errors.length ? errors : 'none');
