// Recursive activity agent: grows the village activity library on its own.
//   node scripts/activity-agent.mjs --mutate          (offline: remix the catalog into new activities)
//   ACTIVITY_AGENT_ENDPOINT=... ACTIVITY_AGENT_KEY=... node scripts/activity-agent.mjs --llm
//
// Loop: propose candidates -> append to src/activities-data.js -> sim-validate headless (scripts/activity-check.mjs)
// -> keep the ones that actually run; restore the file on any failure; log every round. Nothing ships because a model
// said it would work - it ships because the real simulation ran it.
import fs from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import url from 'node:url';
import { screen, SPOT_COMPAT, compatError } from './agent-rules.mjs';

const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const LIB = path.join(ROOT, 'src', 'activities-data.js');
const LOG = path.join(ROOT, 'scripts', 'agent-log.md');
const BASE = process.env.MW_URL || 'http://127.0.0.1:5173';

const now = () => new Date().toISOString().slice(0, 16).replace('T', ' ');
const log = (s) => { fs.appendFileSync(LOG, '\n[' + now() + '] ' + s + '\n'); console.log(s); };

const library = async () => (await import(LIB + '?t=' + Date.now())).default;

// ---- file plumbing ----------------------------------------------------------
const backup = () => fs.copyFileSync(LIB, LIB + '.bak');
const restore = () => fs.copyFileSync(LIB + '.bak', LIB);
const readArr = () => { const src = fs.readFileSync(LIB, 'utf8'); return JSON.parse(src.slice(src.indexOf('['), src.lastIndexOf(']') + 1)); };
const writeArr = (arr) => {
  const src = fs.readFileSync(LIB, 'utf8');
  const head = src.slice(0, src.indexOf('export default')).trimEnd() + '\n';
  fs.writeFileSync(LIB, head + 'export default ' + JSON.stringify(arr, null, 1) + ';\n');
};
const appendCandidates = (defs) => writeArr([...readArr(), ...defs]);

// ---- proposals --------------------------------------------------------------
const SPOTS = ['fireSeat', 'iceFish', 'birdFeeder', 'tree', 'chop', 'skateBench', 'fireStand'];
const POSES = ['sit', 'crouch', 'warm', 'read', 'decorate'];   // 'idle' was dropped: it just looks like somebody standing there
const ITEMS = [null, 'fishingRod', 'storyBook', 'lantern', 'birdSeedBag'];
const FX = [
  [{ at: 4, type: 'puff', color: '#f4f8fc', n: 2 }],
  [{ at: 5, type: 'spark', color: '#ffd27a', n: 3 }, { at: 10, type: 'puff', color: '#f4f8fc', n: 2 }],
  [],
];

function mutateCandidates(lib, n) {
  const ids = new Set(lib.map((a) => a.id));
  const out = [];
  for (let i = 0; out.length < n && i < n * 24; i++) {
    const spot = SPOTS[Math.floor(Math.random() * SPOTS.length)];
    const rule = SPOT_COMPAT[spot]; if (!rule) continue;
    const poses = [...rule.poses], items = [...rule.items];
    const pose = poses[Math.floor(Math.random() * poses.length)];
    const item = items[Math.floor(Math.random() * items.length)];
    const id = spot.split(/[A-Z]/)[0] + '-' + pose + '-' + Math.random().toString(36).slice(2, 6);
    if (ids.has(id)) continue;
    const cand = {
      id, title: 'A quiet moment: ' + pose + ' at the ' + spot, kind: 'spot', spot, pose,
      item: item || undefined, dur: [8 + Math.floor(Math.random() * 10), 16 + Math.floor(Math.random() * 12)],
      weight: +(0.8 + Math.random() * 1.2).toFixed(2), nightOk: Math.random() < 0.35,
      outdoor: spot === 'fireSeat' ? false : true,
      fx: FX[Math.floor(Math.random() * FX.length)],
      gives: { fun: 0.02, rest: 0.015 },
      author: 'agent-mutate',
    };
    if (compatError(cand)) continue;
    ids.add(id);
    out.push(cand);
  }
  return out;
}

async function llmCandidates(lib, n) {
  const brief = {
    instruction: 'Invent NEW cozy winter-village activities for the microworld. Same spirit as the existing ones. Return ONLY a JSON array matching the schema.',
    schema: 'id kebab-case, title, kind "spot", spot (from the list), pose (from the list), item (from the list or null), dur [min,max] seconds, weight 0..6, nightOk bool, outdoor bool (false only for fireSeat), fx [{at, type: puff or spark, color hex, n}], gives {fun|rest|social|warm: 0..0.06}, author: "agent-llm"',
    existing: lib.map((a) => a.id),
    spotsAvailable: SPOTS, posesAvailable: POSES, itemsAvailable: ITEMS.filter(Boolean),
    count: n,
  };
  const res = await fetch(process.env.ACTIVITY_AGENT_ENDPOINT, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + process.env.ACTIVITY_AGENT_KEY },
    body: JSON.stringify({ model: process.env.ACTIVITY_AGENT_MODEL || 'gpt-5.5', messages: [{ role: 'user', content: JSON.stringify(brief) }], temperature: 0.9, max_tokens: 1500 }),
  });
  if (!res.ok) throw new Error('LLM ' + res.status + ': ' + (await res.text()).slice(0, 200));
  const j = await res.json();
  const text = (j.choices && j.choices[0] && j.choices[0].message && j.choices[0].message.content) || '';
  const arr = JSON.parse(text.slice(text.indexOf('['), text.lastIndexOf(']') + 1));
  if (!Array.isArray(arr)) throw new Error('model did not return an array');
  return arr.slice(0, n).map((a) => ({ ...a, author: 'agent-llm' }));
}

// ---- sim validation ---------------------------------------------------------
function soakCheck(ids) {                                                     // the full village, the candidates made 25x likelier, several simulated minutes
  try { execFileSync('node', ['scripts/activity-soak.mjs'], { env: { ...process.env, FORCE_IDS: ids.join(',') }, stdio: ['ignore', 'pipe', 'pipe'], timeout: 600000 }); return { ok: true }; }
  catch (e) { return { ok: false, err: ('soak: ' + (e.stdout || '') + ' ' + (e.stderr || '')).slice(-300) }; }
}
function simCheck(ids) {
  try {
    execFileSync('node', ['scripts/activity-check.mjs'], { env: { ...process.env, FORCE_IDS: ids.join(',') }, stdio: ['ignore', 'pipe', 'pipe'], timeout: 300000 });
    return { ok: true };
  } catch (e) {
    return { ok: false, err: (((e.stdout || '') + ' ' + (e.stderr || '')) + '').slice(-260) };
  }
}

// ---- main -------------------------------------------------------------------
const mode = process.argv.includes('--llm') ? 'llm' : 'mutate';
if (mode === 'mutate' && !process.argv.includes('--allow-mutate')) {
  console.error('activity-agent: offline --mutate mode is disabled by default to prevent nonsense prop/task pairings. Pass --allow-mutate explicitly if you really intend to generate compatible offline candidates.');
  process.exit(2);
}
const N = parseInt(process.env.AGENT_COUNT || '3', 10);
const lib = await library();
log('activity agent round: mode=' + mode + ' library=' + lib.length + ' activities');
let candidates = [];
try { candidates = mode === 'llm' ? await llmCandidates(lib, N) : mutateCandidates(lib, N); log('proposed: ' + candidates.map((c) => c.id).join(', ')); }
catch (e) { log('proposal failed: ' + e.message); process.exit(1); }

const { keep: fresh, rejected } = screen(candidates, lib);
if (rejected.length) log('turned away before simulating: ' + rejected.join('; '));
if (!fresh.length) { log('nothing new to try'); process.exit(0); }
backup();
appendCandidates(fresh);
const ids = fresh.map((c) => c.id);
let check = simCheck(ids); if (check.ok) check = soakCheck(ids);               // runs solo, THEN survives a multi-minute soak with everyone around
if (check.ok) {
  log('kept ' + fresh.length + ': ' + ids.join(', ') + ' - novel, readable, ran solo and survived the soak');
  fs.unlinkSync(LIB + '.bak');
} else {
  restore();
  fs.unlinkSync(LIB + '.bak');
  log('rejected all (sim failed), file restored. reason: ' + check.err);
}
log('round done: library now ' + ((await library()).length) + ' activities');
process.exit(0);
