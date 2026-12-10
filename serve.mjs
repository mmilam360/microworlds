// Tiny static server + local WebSocket room relay for Microworlds.  `npm start`  ->  http://localhost:5173
// localhost counts as a secure context, so getUserMedia (camera/mic) works without HTTPS.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { attachRelay } from './relay/mw-relay.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 5173);
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm', '.tflite': 'application/octet-stream',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.map': 'application/json',
  '.glb': 'model/gltf-binary',
};
// Only these top-level paths are served; everything else (tests, package files, .git, relay) is not exposed.
const allowed = ['/index.html', '/tv.html', '/sensor.html', '/styles.css', '/src/', '/companion/', '/models/', '/vendor/', '/assets/', '/docs/art-reference.png'];

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/api/relay/health') return; // handled by attachRelay request listener
  if (p === '/') p = '/index.html';
  else if (p === '/tv' || p === '/tv/') p = '/tv.html';
  else if (p === '/sensor' || p === '/sensor/') p = '/sensor.html';
  const file = path.normalize(path.join(root, p));
  if (!file.startsWith(root + path.sep) || !allowed.some((a) => p === a || p.startsWith(a))) { res.writeHead(404); return res.end('not found'); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    res.end(buf);
  });
});

attachRelay(server);
server.listen(port, '127.0.0.1', () => console.log(`Microworlds running at http://localhost:${port}`));
