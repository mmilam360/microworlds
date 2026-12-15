// One command that says whether the code on disk is safe to put on the wall.
//   node scripts/verify.mjs            full battery (unit + every browser suite + visual regression)
//   node scripts/verify.mjs quick      unit + boot + camera-lock + smoke only (for tight loops; NOT a ship gate)
// A suite's FIRST failure stops the release gate. No automatic reroll: retries can classify a failure during investigation, but never
// turn it into release evidence. Failures are saved under TMPDIR and recorded in scripts/verify-log.md. Needs the local server on :5173.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quick = process.argv[2] === 'quick';
const port = Number(process.env.MW_VERIFY_PORT || 5173);
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid local verification port');
const env = { ...process.env, TMPDIR: process.env.TMPDIR || '/home/mm/.cache/tmp', MW_URL: `http://127.0.0.1:${port}/` };
for (const key of ['IDS','SHARD','SOAK','REPO','SEEDS','OUT']) delete env[key];
const fetchLocal = (args) => spawnSync('curl', ['--noproxy', '*', '--max-time', '10', '-fsS', ...args], { encoding: 'utf8', maxBuffer: 2 ** 23 });
const probe = fetchLocal(['-o', '/dev/null', '-w', '%{http_code}', env.MW_URL]);
if (probe.status !== 0 || probe.stdout.trim() !== '200') { console.error(`VERIFY_RED: the local server is not answering on :${port}`); process.exit(2); }
// A live dev server in another checkout is not evidence for the files on disk.
if (fs.existsSync(path.join(root, 'src'))) {
  for (const file of fs.readdirSync(path.join(root, 'src'), {recursive:true}).filter(f => f.endsWith('.js'))) {
    const served = fetchLocal([env.MW_URL + 'src/' + file]);
    if (served.status !== 0 || served.stdout !== fs.readFileSync(path.join(root, 'src', file), 'utf8')) {
      console.error(`VERIFY_RED: local server mismatch src/${file}`); process.exit(2);
    }
  }
}

const UNIT = ['--test', '--test-reporter=tap', ...fs.readdirSync(path.join(root, 'tests')).filter((f) => f.endsWith('.test.js')).map((f) => `tests/${f}`)];   // explicit files: works on every Node
const SUITES = quick
  ? [['unit', 'node', UNIT], ['boot', 'node', ['qa/boot.mjs']], ['camera-lock', 'node', ['qa/camera-lock.mjs']], ['kiosk', 'node', ['qa/kiosk.mjs']], ['smoke', 'node', ['qa/smoke.mjs']]]
  : [['unit', 'node', UNIT], ['layout', 'node', ['qa/layout.mjs']], ['boot', 'node', ['qa/boot.mjs']], ['camera-lock', 'node', ['qa/camera-lock.mjs']], ['kiosk', 'node', ['qa/kiosk.mjs']], ['rollover', 'node', ['qa/rollover.mjs']],
     ['victorian', 'node', ['qa/victorian.mjs']], ['living2', 'node', ['qa/living2.mjs']], ['animation-audit', 'node', ['qa/animation-audit.mjs']], ['weather-live', 'node', ['qa/weather-live.mjs']], ['feedback', 'node', ['qa/feedback.mjs']], ['smoke', 'node', ['qa/smoke.mjs']], ['behaviors', 'node', ['qa/behaviors.mjs']], ['gates', 'node', ['qa/gates.mjs']],
     ['environment', 'node', ['qa/environment.mjs']], ['village', 'node', ['qa/village.mjs']], ['look-check', 'node', ['qa/look-check.mjs']], ['legibility', 'node', ['qa/legibility.mjs']], ['stage', 'node', ['qa/stage.mjs']], ['motion', 'node', ['qa/motion.mjs']], ['projects', 'node', ['qa/projects.mjs']], ['reach', 'node', ['qa/reach.mjs']], ['handwork', 'node', ['qa/handwork.mjs']], ['sound', 'node', ['qa/sound.mjs']], ['visual', 'node', ['qa/visual.mjs']],
     ...(fs.existsSync(path.join(root, 'qa/extra.list')) ? fs.readFileSync(path.join(root, 'qa/extra.list'), 'utf8').split('\n').filter(Boolean).map((n) => [n, 'node', [`qa/${n}.mjs`]]) : [])];

const TOKEN = (name, out) => name === 'unit' ? /^(# |ℹ )fail 0$/m.test(out) && /^(# |ℹ )pass [1-9]\d*/m.test(out) : new RegExp(`${name.replace(/-/g, '_').toUpperCase()}_PASS`).test(out);
const rows = []; let red = false;
const failureDir = path.join(env.TMPDIR, 'microworlds-verify');
fs.mkdirSync(failureDir, { recursive: true });
for (const [name, cmd, args] of SUITES) {
  const t0 = Date.now();
  const r = spawnSync(cmd, args, { cwd: root, env, encoding: 'utf8', timeout: 14 * 60 * 1000, maxBuffer: 64 * 1024 * 1024 });
  const ms = Date.now() - t0, out = (r.stdout || '') + (r.stderr || '') + (r.error ? '\n' + r.error.message : '');
  const ok = r.status === 0 && TOKEN(name, out), failureFile = path.join(failureDir, `${name}-try1.log`);
  if (!ok) { fs.writeFileSync(failureFile, out); red = true; }
  rows.push(`${ok ? 'PASS ' : 'RED  '} ${name.padEnd(12)} ${(ms / 1000).toFixed(0)}s${ok ? '' : '  -> ' + (out.split('\n').filter((l) => /AssertionError|Error:/.test(l))[0] || 'see ' + failureFile).slice(0, 220)}`);
  console.log(rows[rows.length - 1]);
  if (!ok) break;
}
const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
fs.appendFileSync(path.join(root, 'scripts/verify-log.md'), `\n## ${stamp} ${quick ? '(quick)' : '(full)'} ${red ? 'RED' : 'GREEN'}\n${rows.map((r) => '- ' + r).join('\n')}\n`);
console.log(red ? 'VERIFY_RED' : 'VERIFY_GREEN');
process.exit(red ? 1 : 0);
