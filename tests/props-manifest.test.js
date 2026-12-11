import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PROP_META } from '../src/props.js';
import * as handwork from '../src/handwork.js';

describe('scenario-props-manifest & prop catalog', () => {
  const manifestPath = path.resolve(process.cwd(), 'docs/scenario-props-manifest.json');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  it('covers all 100 unique scenarios across 9 modules', () => {
    assert.equal(manifest.scenarios.length, 100);
    const ids = new Set(manifest.scenarios.map((s) => s.id));
    assert.equal(ids.size, 100, 'duplicate scenario IDs found in manifest');
    const mods = new Set(manifest.scenarios.map((s) => s.module));
    assert.equal(mods.size, 9, `expected 9 modules, got ${mods.size}`);
  });

  it('references only valid Blender prop keys defined in PROP_META', () => {
    const validProps = new Set(Object.keys(PROP_META));
    assert.ok(validProps.size >= 40, `expected >= 40 Blender props, got ${validProps.size}`);
    const validOrigins = new Set(manifest.rules.origins);
    for (const entry of [...manifest.everyday, ...manifest.scenarios]) {
      assert.ok(validOrigins.has(entry.origin), `${entry.id}: invalid origin ${entry.origin}`);
      for (const p of entry.props) {
        assert.ok(validProps.has(p), `${entry.id}: prop "${p}" missing from PROP_META`);
      }
    }
  });

  it('exports all multi-beat handwork solvers', () => {
    for (const fn of ['patAt', 'shuffleToward', 'workAtPoint', 'paintStrokeAt', 'dipBrushAt', 'hammerAt', 'sawAt', 'twoHandShaftAt']) {
      assert.equal(typeof handwork[fn], 'function', `handwork.${fn} must be a function`);
    }
  });
});
