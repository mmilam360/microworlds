#!/usr/bin/env node
// Applies candidate patch blocks from the swarm output files.
// Block format (mandated in the briefs):
//   ```change
//   FILE: <path>
//   FIND_BEGIN ... FIND_END
//   REPLACE_BEGIN ... REPLACE_END
//   ```
// Safety: the FIND text must exist EXACTLY ONCE in the file; otherwise the block is skipped and reported.
import fs from 'node:fs';

const files = process.argv.slice(2);
const root = '/home/mm/microworlds';
let applied = 0, skipped = 0;
const report = [];

for (const file of files) {
  const text = fs.readFileSync(file, 'utf8');
  const blocks = [...text.matchAll(/```change\s*\n([\s\S]*?)```/g)].map((m) => m[1]);
  for (const b of blocks) {
    const fMatch = b.match(/FILE:\s*(\S+)/);
    const find = b.match(/FIND_BEGIN\n([\s\S]*?)FIND_END/);
    const repl = b.match(/REPLACE_BEGIN\n([\s\S]*?)REPLACE_END/);
    if (!fMatch || !find || !repl) { skipped++; report.push({ src: file, status: 'malformed' }); continue; }
    const path = root + '/' + fMatch[1].replace(/^\//, '').replace('microworlds/', '');
    const needle = find[1].replace(/\n$/, '');
    const patch = repl[1].replace(/\n$/, '');
    if (!fs.existsSync(path)) { skipped++; report.push({ src: file, path, status: 'no-file' }); continue; }
    const cur = fs.readFileSync(path, 'utf8');
    const n = cur.split(needle).length - 1;
    if (n === 0) { skipped++; report.push({ src: file, path, status: 'find-not-found', head: needle.slice(0, 80) }); continue; }
    if (n > 1) { skipped++; report.push({ src: file, path, status: 'find-not-unique', count: n, head: needle.slice(0, 80) }); continue; }
    fs.copyFileSync(path, path + '.bak');
    fs.writeFileSync(path, cur.replace(needle, patch));
    applied++;
    report.push({ src: file, path, status: 'applied', head: needle.slice(0, 60) });
  }
}
console.log(JSON.stringify({ applied, skipped, report }, null, 1));
