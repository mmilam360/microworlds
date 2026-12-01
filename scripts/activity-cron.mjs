// Daily self-improvement run: grow the activity library, validate, and auto-deploy if anything was kept.
import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import url from 'node:url';
const ROOT = path.resolve(path.dirname(url.fileURLToPath(import.meta.url)), '..');
const LIB = path.join(ROOT, 'src', 'activities-data.js');
const before = fs.readFileSync(LIB, 'utf8');
try { execFileSync('node', ['scripts/activity-agent.mjs', '--mutate'], { cwd: ROOT, env: process.env, stdio: 'inherit', timeout: 20 * 60000 }); } catch (e) { console.log('agent round failed:', (e.stderr || e.message || '').toString().slice(-300)); }
const after = fs.readFileSync(LIB, 'utf8');
if (before === after) { console.log('no library change; nothing to deploy'); process.exit(0); }
try {
  console.log('library grew — deploying');
  execFileSync('git', ['add', 'src/activities-data.js'], { cwd: ROOT });
  execFileSync('git', ['-c', 'user.name=Cody', '-c', 'user.email=cody@ontonite.app', 'commit', '-qm', 'activity agent: new validated village activities'], { cwd: ROOT });
  execFileSync('git', ['push', '-q', 'origin', 'master'], { cwd: ROOT });
  execSync('rsync -az --delete --exclude .git --exclude node_modules --exclude qa/out -e ssh ./ ontonite-vps:/opt/microworlds-demo/current/', { cwd: ROOT, stdio: 'inherit' });
  console.log('deployed');
} catch (e) { console.log('deploy failed:', (e.stderr || e.message || '').toString().slice(-300)); }
