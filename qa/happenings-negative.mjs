// Negative control for the happenings battery: two scenarios that break the rules on purpose must be reported by the real battery.
//   qaLeakMesh leaves an object in the happenings group (a leaked prop) and qaThrow dies mid-run.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
const r = spawnSync('node', ['qa/happenings.mjs'], { env: { ...process.env, NEGATIVE: '1', IDS: 'qaLeakMesh,qaThrow', SOAK: '0' }, encoding: 'utf8', timeout: 20 * 60 * 1000, maxBuffer: 1 << 26 });
const out = (r.stdout || '') + (r.stderr || '');
console.log(out.split('\n').filter((l) => /^(ok|FAIL|HAPPENINGS)/.test(l)).join('\n'));
assert.notEqual(r.status, 0, 'the battery passed scenarios that leak and throw: its checks are not checking');
assert.match(out, /FAIL\s+qaLeakMesh[^\n]*leaked 1 objects/, 'a leaked object in the happenings group was not reported');
assert.match(out, /FAIL\s+qaThrow[^\n]*(ended by error|engine errors)/, 'a scenario that throws was not reported');
assert.match(out, /HAPPENINGS_RED/);
console.log('HAPPENINGS_NEGATIVE_PASS');
