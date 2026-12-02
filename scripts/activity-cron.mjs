// Daily self-improvement run: grow the activity library, validate it, and let the GATED ship script put it on the wall.
// Safety rules (the old version rsynced the whole working tree with no checks):
//   - it refuses to run if the working tree has anything uncommitted (it must never deploy half-finished work)
//   - the agent itself only keeps a candidate that is novel, readable, runs in a solo check AND survives a multi-minute soak
//   - the full verify battery + live smoke test + automatic rollback in scripts/ship.sh decide whether it reaches the wall
//   - if the gate says no, the library is put back exactly as it was
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const LIB = path.join(ROOT, 'src', 'activities-data.js');
const say = (s) => console.log(`[${new Date().toISOString().slice(0, 16)}] ${s}`);
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' });

if (git('status', '--porcelain').trim()) { say('working tree has uncommitted changes: skipping this round (never deploy half-finished work)'); process.exit(0); }
try { execFileSync('curl', ['-sf', '-o', '/dev/null', 'http://127.0.0.1:5173/']); } catch { say('local server is not running on :5173: skipping'); process.exit(0); }
const before = fs.readFileSync(LIB, 'utf8');
try { execFileSync('node', ['scripts/activity-agent.mjs', '--mutate'], { cwd: ROOT, env: process.env, stdio: 'inherit', timeout: 40 * 60000 }); } catch (e) { say('agent round failed: ' + (e.message || '').slice(0, 200)); }
if (fs.readFileSync(LIB, 'utf8') === before) { say('no library change; nothing to deploy'); process.exit(0); }
say('library grew: running the gated ship');
try {
  execFileSync('bash', ['scripts/ship.sh', 'activity agent: new validated village activities'], { cwd: ROOT, env: process.env, stdio: 'inherit', timeout: 90 * 60000 });
  say('shipped');
} catch (e) {
  say('the gate said no: restoring the library');
  try { if (/^activity agent/.test(git('log', '-1', '--format=%s').trim())) { git('revert', '--no-edit', 'HEAD'); try { git('push', '-q', 'origin', 'master'); } catch {} } else { git('reset', '-q'); git('checkout', '--', '.'); } } catch (err) { say('restore failed: ' + (err.message || '').slice(0, 200)); }
}
