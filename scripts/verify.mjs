// One command that says whether the code on disk is safe to put on the wall.
//   node scripts/verify.mjs            full battery (unit + every browser suite + visual regression)
//   node scripts/verify.mjs quick      unit + boot + camera-lock + smoke only (for tight loops; NOT a ship gate)
// A suite that fails is re-run ONCE; a pass on the retry is recorded as FLAKY in scripts/verify-log.md (never hidden) and the
// run continues; two failures in a row = RED. Exit code 0 only if everything is green. Needs the local server on :5173.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quick = process.argv[2] === 'quick';
const env = { ...process.env, HOME: '/home/mm', TMPDIR: '/home/mm/.cache/tmp' }; delete env.MW_URL;

const probe = spawnSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', 'http://127.0.0.1:5173/'], { encoding: 'utf8' });
if (probe.stdout.trim() !== '200') { console.error('VERIFY_RED: the local server is not answering on :5173 (node serve.mjs)'); process.exit(2); }

const UNIT = ['--test', '--test-reporter=tap', ...fs.readdirSync(path.join(root, 'tests')).filter((f) => f.endsWith('.test.js')).map((f) => `tests/${f}`)];   // explicit files: works on every Node
const SUITES = quick
  ? [['unit', 'node', UNIT], ['boot', 'node', ['qa/boot.mjs']], ['camera-lock', 'node', ['qa/camera-lock.mjs']], ['kiosk', 'node', ['qa/kiosk.mjs']], ['smoke', 'node', ['qa/smoke.mjs']]]
  : [['unit', 'node', UNIT], ['layout', 'node', ['qa/layout.mjs']], ['boot', 'node', ['qa/boot.mjs']], ['camera-lock', 'node', ['qa/camera-lock.mjs']], ['kiosk', 'node', ['qa/kiosk.mjs']], ['rollover', 'node', ['qa/rollover.mjs']],
     ['victorian', 'node', ['qa/victorian.mjs']], ['living2', 'node', ['qa/living2.mjs']], ['animation-audit', 'node', ['qa/animation-audit.mjs']], ['weather-live', 'node', ['qa/weather-live.mjs']], ['feedback', 'node', ['qa/feedback.mjs']], ['smoke', 'node', ['qa/smoke.mjs']], ['behaviors', 'node', ['qa/behaviors.mjs']], ['gates', 'node', ['qa/gates.mjs']],
     ['environment', 'node', ['qa/environment.mjs']], ['village', 'node', ['qa/village.mjs']], ['look-check', 'node', ['qa/look-check.mjs']], ['legibility', 'node', ['qa/legibility.mjs']], ['stage', 'node', ['qa/stage.mjs']], ['motion', 'node', ['qa/motion.mjs']], ['projects', 'node', ['qa/projects.mjs']], ['reach', 'node', ['qa/reach.mjs']], ['handwork', 'node', ['qa/handwork.mjs']], ['sound', 'node', ['qa/sound.mjs']], ['visual', 'node', ['qa/visual.mjs']],
     ...(fs.existsSync(path.join(root, 'qa/extra.list')) ? fs.readFileSync(path.join(root, 'qa/extra.list'), 'utf8').split('\n').filter(Boolean).map((n) => [n, 'node', [`qa/${n}.mjs`]]) : [])];

const TOKEN = (name, out) => name === 'unit' ? /^(# |ℹ )fail 0$/m.test(out) && /^(# |ℹ )pass [1-9]\d*/m.test(out) : new RegExp(`${name.replace(/-/g, '_').toUpperCase()}_PASS`).test(out);
const rows = []; let red = false, flaky = [];
for (const [name, cmd, args] of SUITES) {
  let ok = false, tries = 0, out = '', ms = 0;
  while (!ok && tries < 2) {
    tries++; const t0 = Date.now();
    const r = spawnSync(cmd, args, { cwd: root, env, encoding: 'utf8', timeout: 14 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 });
    ms = Date.now() - t0; out = (r.stdout || '') + (r.stderr || '');
    ok = r.status === 0 && TOKEN(name, out);
    if (!ok) fs.writeFileSync(`/tmp/verify-${name}-try${tries}.log`, out);
  }
  if (ok && tries === 2) flaky.push(name);
  if (!ok) red = true;
  rows.push(`${ok ? (tries === 2 ? 'FLAKY' : 'PASS ') : 'RED  '} ${name.padEnd(12)} ${(ms / 1000).toFixed(0)}s${ok ? '' : '  -> ' + (out.split('\n').filter((l) => /AssertionError|Error:/.test(l))[0] || 'see /tmp/verify-' + name + '-try2.log').slice(0, 220)}`);
  console.log(rows[rows.length - 1]);
  if (!ok) break;                                                // no point running the rest on red
}
const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
fs.appendFileSync(path.join(root, 'scripts/verify-log.md'), `\n## ${stamp} ${quick ? '(quick)' : '(full)'} ${red ? 'RED' : 'GREEN'}${flaky.length ? ' flaky: ' + flaky.join(',') : ''}\n${rows.map((r) => '- ' + r).join('\n')}\n`);
console.log(red ? 'VERIFY_RED' : `VERIFY_GREEN${flaky.length ? ' (flaky: ' + flaky.join(', ') + ')' : ''}`);
process.exit(red ? 1 : 0);
