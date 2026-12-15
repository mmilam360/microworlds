// Proof for the happenings fixture: an ordinary errand that is still in flight when a scenario is forced is NOT a scenario leak.
// Runs the real battery on kickabout with Vera already walking out for firewood (a real daily:woodRun). The fixture must let that errand finish
// normally and audit it first; the old fixture reported 'still scripted: Vera:hap:daily:woodRun' at the end of kickabout.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const r = spawnSync('node', ['qa/happenings.mjs'], { env: { ...process.env, PRE_AMBIENT: '1', IDS: 'kickabout', SOAK: '0' }, encoding: 'utf8', timeout: 20 * 60 * 1000, maxBuffer: 1 << 26 });
const out = (r.stdout || '') + (r.stderr || '');
console.log(out.split('\n').filter((l) => /^(ok|FAIL|HAPPENINGS)/.test(l)).join('\n'));
assert.equal(r.status, 0, 'battery failed with an ordinary errand in flight:\n' + out.slice(-1500));
assert.match(out, /ok\s+kickabout/);
assert.doesNotMatch(out, /hap:daily|still scripted|still holding/);
console.log('HAPPENINGS_AMBIENT_PASS');
