import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Exercise the real verifier with hermetic command-boundary fixtures, not a live browser. A suite which fails once and would pass
// if retried must STOP the gate. Otherwise scripts/ship.sh mistakes a race for a clean release. No source assertions can prove that.
test('the release gate stops on the first failure, even when retrying would pass', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mw-verify-policy-'));
  try {
    for (const name of ['bin', 'tests', 'scripts', 'qa']) fs.mkdirSync(path.join(dir, name));
    fs.copyFileSync(new URL('../scripts/verify.mjs', import.meta.url), path.join(dir, 'scripts/verify.mjs'));
    fs.writeFileSync(path.join(dir, 'tests/probe.test.js'), '');
    fs.writeFileSync(path.join(dir, 'bin/curl'), '#!/bin/sh\nprintf 200\n', { mode: 0o755 });
    fs.writeFileSync(path.join(dir, 'bin/node'), `#!/bin/sh
printf '%s\\n' "$*" >> '${dir}/calls'
if [ "$1" = '--test' ]; then printf '# pass 1\\n# fail 0\\n'; exit 0; fi
n=$(basename "$1" .mjs | tr '[:lower:]-' '[:upper:]_')
if [ "$n" = LAYOUT ] && [ ! -f '${dir}/failed-once' ]; then
  touch '${dir}/failed-once'; printf 'AssertionError: deliberate first-attempt failure\\n'; exit 1
fi
printf '%s_PASS\\n' "$n"
`, { mode: 0o755 });
    const r = spawnSync(process.execPath, ['scripts/verify.mjs'], {
      cwd: dir, env: { ...process.env, PATH: path.join(dir, 'bin') + ':' + process.env.PATH }, encoding: 'utf8', timeout: 30000,
    });
    const calls = fs.readFileSync(path.join(dir, 'calls'), 'utf8').trim().split('\n');
    assert.equal(calls.filter((c) => c === 'qa/layout.mjs').length, 1, 'failed suites must never be rerolled by the release gate');
    assert.equal(r.status, 1, `first-attempt failure was accepted:\n${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /VERIFY_RED/);
    assert.doesNotMatch(r.stdout, /VERIFY_GREEN|FLAKY/);
    assert.ok(!calls.some((c) => c === 'qa/boot.mjs'), 'stop before running downstream suites on a failed tree');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
