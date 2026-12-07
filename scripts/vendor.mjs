// Copies the few runtime dependencies out of node_modules into ./vendor so the app is a plain static site
// (GitHub Pages / any web server) with relative URLs and no build step.
import fs from 'node:fs';
import path from 'node:path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const nm = path.join(root, 'node_modules');
const cp = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.cpSync(from, to, { recursive: true }); };
const T = path.join(nm, 'three'), V = path.join(root, 'vendor');
for (const f of ['three.module.js', 'three.core.js']) cp(path.join(T, 'build', f), path.join(V, 'three/build', f));
for (const f of ['geometries/RoundedBoxGeometry.js', 'environments/RoomEnvironment.js', 'loaders/GLTFLoader.js', 'utils/SkeletonUtils.js', 'utils/BufferGeometryUtils.js']) cp(path.join(T, 'examples/jsm', f), path.join(V, 'three/examples/jsm', f));
const M = path.join(nm, '@mediapipe/tasks-vision');
cp(path.join(M, 'vision_bundle.mjs'), path.join(V, 'mediapipe/vision_bundle.mjs'));
for (const f of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) cp(path.join(M, 'wasm', f), path.join(V, 'mediapipe/wasm', f));
fs.copyFileSync(path.join(T, 'LICENSE'), path.join(V, 'three/LICENSE'));
fs.copyFileSync(path.join(M, 'package.json'), path.join(V, 'mediapipe/package.json'));
console.log('vendored');
