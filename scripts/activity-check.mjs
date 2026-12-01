// Sim-validates machine-authored activities: node scripts/activity-check.mjs  (FORCE_IDS=a,b boots with only those staged)
// Each forced id must be compiled in the theme, start for a solo villager, reach perform, and finish cleanly.
import fs from 'node:fs';
import assert from 'node:assert/strict';
const PW = process.env.PLAYWRIGHT || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs';
const { chromium } = await import(PW);
import { withFlags } from '../qa/_boot.mjs';
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173';
const ids = (process.env.FORCE_IDS || '').split(',').filter(Boolean);
if (!ids.length) { console.log('no ids to check'); process.exit(0); }
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-webgl'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = []; page.on('pageerror', (e) => errors.push(e.message.slice(0, 300)));
// run the library in an isolated file: swap the production library for the pending one via localStorage-backed flag? Simplest: the pending
// ids were already appended to the production file by the agent, so the theme includes them; FORCE_IDS only selects which to drive.
await page.goto(withFlags(BASE), { waitUntil: 'load' });
await page.waitForFunction(() => window.__mw?.world?.characters?.length === 12, null, { timeout: 90000 });
for (const id of ids) {
  const r = await page.evaluate((id) => {
    const mw = window.__mw, w = mw.world; w.setTimeMode('day'); w.setWeather({ precip: 'none', intensity: 0, thunder: false, fog: 0, clouds: 0.1, wind: 0.1 });
    d: { w.director.nextEventIn = 1e9; break d; }
    const task = w.theme.tasks.find((t) => t.id === id);
    if (!task) return { ok: false, why: 'not compiled into the theme' };
    for (const o of w.characters) { o.brain.endTask?.(); o.hidden = true; o.root.visible = false; o.brain.state = 'hidden'; o.brain.hiddenKind = 'offstage'; o.brain.timer = 1e9; o.brain.frozen = true; }
    const ch = w.characters[1]; ch.hidden = false; ch.root.visible = true; ch.brain.state = 'idle'; ch.brain.frozen = false; ch.brain.timer = 0.2; ch.hiddenKind = null; w.release(ch);
    mw.advance(1);
    const began = ch.brain.begin(task);
    let performed = false, done = false, err = null;
    for (let t = 0; t < task.dur[1] + 60; t += 0.05) { mw.advance(0.05); performed ||= ch.brain.state === 'perform'; if (performed && !ch.brain.task && ch.brain.state === 'idle') { done = true; break; } if (ch.brain.state === 'react') { /** reactions allowed */ } }
    return { ok: began && performed && done, began, performed, done, holding: !!ch.item };
  }, id).catch((e) => ({ ok: false, why: e.message.slice(0, 300) }));
  assert.ok(r.ok, `${id}: ${JSON.stringify(r)}${errors.length ? ' errors: ' + errors[0] : ''}`);
  console.log(`ok ${id}: began=${r.began} performed=${r.performed} clean=${r.done}`);
}
if (errors.length) { assert.fail('page errors: ' + errors[0]); }
console.log('ACTIVITY_CHECK_PASS');
await browser.close();
