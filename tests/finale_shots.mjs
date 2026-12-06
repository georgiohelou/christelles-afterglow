// Playwright: screenshots of the rooftop finale HUD beats (caller reveal, REASON_3, end stats).
// Run ONLY under the shared GPU lock: /Users/georgio/.claude/jobs/b22b63a2/tmp/gpu-lock.sh node tests/finale_shots.mjs
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
const require = createRequire('/Users/georgio/.claude/jobs/b22b63a2/tmp/harness/node_modules/');
const { chromium } = require('playwright');
const OUT = '/Users/georgio/Downloads/afterglow-progress';
const outPath = name => { let p = path.join(OUT, `missions_01_${name}.png`), k = 2; while (fs.existsSync(p)) p = path.join(OUT, `missions_01_${name}_v${k++}.png`); return p; };
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--use-angle=metal', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto('http://localhost:8799/missions_test.html');
  await page.waitForFunction(() => window.agReady === true);
  await page.evaluate(() => document.fonts.ready);
  const shots = [];
  const shot = async (name, fn, settle = 900) => { await page.evaluate(fn); await page.waitForTimeout(settle); const p = outPath(name); await page.screenshot({ path: p }); shots.push(p); };
  await shot('finale_caller_reveal', () => { const e = ag.fresh(); e.finale.reset(); for (let ft = 0; ft <= 7.2; ft += 0.1) e.finale.tick(ft); document.body.classList.add('cinematic'); });
  await shot('finale_reason3', () => { const e = ag.engine; for (let ft = 7.3; ft <= 18.7; ft += 0.1) e.finale.tick(ft); }, 1100);
  await shot('finale_end_stats', () => { const e = ag.engine; e.hud.subtitle('', ''); e.hud.phone('', 'hidden'); const st = e.getStats(); e.hud.stats(st.title, st.rows, 8000); }, 1800);
  console.log(shots.join('\n')); console.log('page errors:', errors.length ? errors : 'none');
} finally { await browser.close(); }
