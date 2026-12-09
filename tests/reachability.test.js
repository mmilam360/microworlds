// Module reachability & dead-code regression gate:
//   1. Every .js/.mjs file under src/ (including src/happenings.js + src/happenings/*) must be
//      transitively reachable from src/main.js via static or dynamic imports.
//   2. No file in src/, qa/, tests/, scripts/, index.html, or serve.mjs may import a missing local
//      module or any removed legacy module.
//   3. Removed legacy vendor assets (vendor/kenney, duplicate MediaPipe module WASM) must stay absent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const STATIC_IMP = /(?:^|[\n;])\s*(?:import|export)\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/g;
const DYN_IMP = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g;

const REMOVED_MODULES = [
  'src/winterbox.js',
  'src/winterbox.js.bak',
  'src/themes.js',
  'src/village.js',
  'src/evolve.js',
  'src/winterevents.js',
  'src/woods.js',
  'src/forest.js',
  'src/farlife.js',
  'src/kenneyrig.js',
  'src/activities.json',
];

function walk(dir, filter) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (['.git', 'node_modules', 'out'].includes(ent.name)) continue;
      out.push(...walk(p, filter));
    } else if (filter(p)) {
      out.push(p);
    }
  }
  return out;
}

function extractLocalImports(absFile) {
  const txt = fs.readFileSync(absFile, 'utf8');
  const specs = new Set();
  for (const re of [STATIC_IMP, DYN_IMP]) {
    for (const m of txt.matchAll(re)) specs.add(m[1]);
  }
  const resolved = [];
  for (const spec of specs) {
    if (!spec.startsWith('.')) continue;
    const target = path.resolve(path.dirname(absFile), spec);
    resolved.push({ spec, rel: path.relative(ROOT, target), abs: target });
  }
  return resolved;
}

test('every retained src/ module (including happenings) is transitively imported by src/main.js', () => {
  const allSrc = walk(path.join(ROOT, 'src'), (p) => /\.(js|mjs)$/.test(p))
    .map((p) => path.relative(ROOT, p))
    .sort();

  const seen = new Set();
  const queue = ['src/main.js'];
  while (queue.length) {
    const cur = queue.shift();
    if (seen.has(cur)) continue;
    seen.add(cur);
    const abs = path.join(ROOT, cur);
    assert.ok(fs.existsSync(abs), `imported module missing on disk: ${cur}`);
    for (const imp of extractLocalImports(abs)) {
      if (imp.rel.startsWith('src' + path.sep) || imp.rel.startsWith('src/')) {
        if (!seen.has(imp.rel)) queue.push(imp.rel);
      }
    }
  }

  const unreachable = allSrc.filter((f) => !seen.has(f));
  assert.deepEqual(unreachable, [], `unreachable src/ modules: ${unreachable.join(', ')}`);

  // Explicitly ensure the Victorian happenings subsystem is covered in the live runtime graph.
  const requiredHappenings = [
    'src/happenings.js',
    'src/happenings/index.js',
    'src/happenings/kit.js',
    'src/happenings/animals.js',
    'src/happenings/community.js',
    'src/happenings/construction.js',
    'src/happenings/disaster.js',
    'src/happenings/emergency.js',
    'src/happenings/sport.js',
    'src/happenings/transport.js',
    'src/happenings/upkeep.js',
    'src/happenings/visitors.js',
  ];
  for (const mod of requiredHappenings) {
    assert.ok(seen.has(mod), `required happenings module not reachable from src/main.js: ${mod}`);
  }
});

test('no file in src/, qa/, tests/, scripts/, index.html, or serve.mjs imports a missing or removed legacy module', () => {
  const roots = ['src', 'qa', 'tests', 'scripts']
    .map((d) => path.join(ROOT, d))
    .filter((d) => fs.existsSync(d));
  const codeFiles = [
    ...roots.flatMap((d) => walk(d, (p) => /\.(js|mjs)$/.test(p))),
    path.join(ROOT, 'index.html'),
    path.join(ROOT, 'serve.mjs'),
  ];

  const removedSet = new Set(REMOVED_MODULES);
  const broken = [];
  for (const f of codeFiles) {
    const fromRel = path.relative(ROOT, f);
    const inQa = fromRel.startsWith('qa' + path.sep) || fromRel.startsWith('qa/');
    for (const imp of extractLocalImports(f)) {
      let targetAbs = imp.abs;
      let relNorm = imp.rel.split(path.sep).join('/');
      // Browser page.evaluate() in qa/ resolves ./src/... against the site root (index.html).
      if (inQa && !fs.existsSync(targetAbs) && imp.spec.startsWith('./src/')) {
        targetAbs = path.resolve(ROOT, imp.spec);
        relNorm = path.relative(ROOT, targetAbs).split(path.sep).join('/');
      }
      if (removedSet.has(relNorm)) broken.push(`${fromRel} imports removed module ${relNorm}`);
      else if (!fs.existsSync(targetAbs)) broken.push(`${fromRel} imports missing path ${imp.spec} (${relNorm})`);
    }
  }
  assert.deepEqual(broken, [], `broken or legacy imports found:\n${broken.join('\n')}`);
});

test('removed legacy files and dead vendor assets stay absent', () => {
  for (const rel of REMOVED_MODULES) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `removed module still exists: ${rel}`);
  }
  assert.equal(fs.existsSync(path.join(ROOT, 'vendor/kenney')), false, 'vendor/kenney must stay removed');
  assert.equal(fs.existsSync(path.join(ROOT, 'vendor/mediapipe/wasm/vision_wasm_module_internal.wasm')), false, 'unused duplicate MediaPipe module WASM must stay removed');
  assert.equal(fs.existsSync(path.join(ROOT, 'vendor/mediapipe/wasm/vision_wasm_internal.wasm')), true, 'active MediaPipe classic WASM must exist');
});

test('no unused named imports in src/ (dead-import gate)', () => {
  const IMPORT_RE = /^[ \t]*import\s+(?:[\w$]+\s*,\s*)?(?:\{([^}]*)\}|\*\s+as\s+[\w$]+|[\w$]+)\s+from\s+['"][^'"]+['"]\s*;?/gm;
  const files = walk(path.join(ROOT, 'src'), (f) => /\.js$/.test(f));
  const unused = [];
  for (const abs of files) {
    const rel = path.relative(ROOT, abs).split(path.sep).join('/');
    const txt = fs.readFileSync(abs, 'utf8');
    const names = [];
    for (const m of txt.matchAll(IMPORT_RE)) {
      if (!m[1]) continue;
      for (const raw of m[1].split(',')) {
        const spec = raw.trim();
        if (!spec) continue;
        const parts = spec.split(/\s+as\s+/);
        names.push((parts[1] || parts[0]).trim());
      }
    }
    // Strip imports first, then line comments, then block comments: a // comment can contain a literal /*
    // (docs/happenings/*.js) that would otherwise open a phantom block comment and hide real references.
    const body = txt
      .replace(IMPORT_RE, '')
      .replace(/\/\/[^\n]*/g, ' ')
      .replace(/\/\*[\s\S]*?\*\//g, ' ');
    for (const name of names) {
      if (!new RegExp('\\b' + name.replace(/\$/g, '\\$') + '\\b').test(body)) unused.push(`${rel}: ${name}`);
    }
  }
  assert.deepEqual(unused, [], `unused named imports found (remove them):\n${unused.join('\n')}`);
});
