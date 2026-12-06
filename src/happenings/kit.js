// A small shared box of props for the happenings (src/happenings/*.js). Everything is built from the same rounded primitives as the
// rest of the town (shapes.js), in the town's own scale: a grown villager is about 1.5 tall, a door about 2.2, a chair seat 0.45.
// Each builder returns a fresh THREE.Group whose origin sits ON THE GROUND at the centre of its footprint, facing +Z.
// Hand-held tools (kit.tool.*) are built to be passed to H.item(ch, mesh, 'A'): origin at the grip, blade/head pointing along +Z/up.
// Add new props in your own module if they are only yours; put them here when a second scenario wants them.
import * as THREE from 'three';
import { rbox, cyl, ball, cone } from '../shapes.js';

const WOOD = '#9a7048', WOOD_D = '#6f4e30', WOOD_L = '#c19a68', IRON = '#6f6a73', CLOTH = '#e9e1cf', RED = '#c8553d';

export function buildKit({ streetY = 0.05 } = {}) {
  const G = (...kids) => { const g = new THREE.Group(); for (const k of kids) g.add(k); return g; };
  const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };

  const wheel = (r = 0.3, color = WOOD_D) => {                     // a spoked cart wheel standing in the XY plane
    const g = new THREE.Group(), rim = cyl(r, r, 0.07, color, 16); rim.rotation.z = Math.PI / 2; g.add(rim);
    const hub = cyl(r * 0.25, r * 0.25, 0.1, IRON, 8); hub.rotation.z = Math.PI / 2; g.add(hub);
    for (let i = 0; i < 4; i++) { const sp = rbox(0.045, r * 1.8, 0.04, color, { r: 0.01 }); sp.rotation.x = (i / 4) * Math.PI; g.add(sp); }
    g.userData.spin = true; return g;
  };

  const kit = {
    streetY, G, at, wheel,
    /** a football-sized ball (0.2 across), a hand-sewn patchwork one by default */
    ball(color = '#d9b27a', stripe = '#7a4a2a') { const m = ball(0.1, color, { ws: 14, hs: 10 }), s = rbox(0.205, 0.035, 0.035, stripe, { r: 0.01 }); const g = G(m, s); g.userData.ball = true; return g; },
    crate(color = WOOD_L) { const c = rbox(0.5, 0.36, 0.38, color, { r: 0.03 }); c.position.y = 0.18; const band = rbox(0.52, 0.05, 0.4, WOOD_D, { r: 0.01 }); band.position.y = 0.2; return G(c, band); },
    barrel(color = '#8a6440') { const b = cyl(0.26, 0.26, 0.6, color, 14); b.position.y = 0.3; const r1 = cyl(0.275, 0.275, 0.04, IRON, 14), r2 = r1.clone(); r1.position.y = 0.15; r2.position.y = 0.45; return G(b, r1, r2); },
    plank(len = 1.6, color = WOOD_L) { const p = rbox(len, 0.05, 0.2, color, { r: 0.01 }); p.position.y = 0.03; return G(p); },
    post(h = 1.0, color = WOOD) { const p = cyl(0.06, 0.07, h, color, 8); p.position.y = h / 2; return G(p); },
    /** one picket fence panel, 1.2 wide, 0.8 tall; colour is the paint */
    fencePanel(paint = '#efe9dc') { const g = new THREE.Group(); for (const y of [0.25, 0.55]) g.add(at(rbox(1.2, 0.06, 0.05, WOOD_D, { r: 0.01 }), 0, y, -0.02)); for (let i = 0; i < 6; i++) g.add(at(rbox(0.1, 0.78, 0.04, paint, { r: 0.012 }), -0.52 + i * 0.208, 0.39, 0.02)); return g; },
    /** a leaning ladder 2.4 tall, leaning toward -Z (so a wall at -Z of it) */
    ladder(h = 2.4) { const g = new THREE.Group(); for (const x of [-0.22, 0.22]) g.add(at(rbox(0.06, h, 0.06, WOOD, { r: 0.015 }), x, h / 2, 0)); for (let y = 0.3; y < h - 0.1; y += 0.34) g.add(at(rbox(0.46, 0.045, 0.05, WOOD_L, { r: 0.01 }), 0, y, 0)); g.rotation.x = -0.2; const out = new THREE.Group(); out.add(g); return out; },
    /** a hand cart with two big wheels and two poles to pull by: 1.7 long, pulled toward +Z (poles at the front) */
    cart({ bed = WOOD_L, side = WOOD } = {}) {
      const g = new THREE.Group(); g.add(at(rbox(1.0, 0.1, 1.5, bed, { r: 0.02 }), 0, 0.5, -0.1));
      for (const x of [-0.5, 0.5]) g.add(at(rbox(0.06, 0.25, 1.5, side, { r: 0.015 }), x, 0.67, -0.1));
      g.add(at(rbox(1.0, 0.25, 0.06, side, { r: 0.015 }), 0, 0.67, -0.85));
      for (const x of [-0.58, 0.58]) { const w = wheel(0.34); w.position.set(x, 0.34, -0.15); g.add(w); (g.userData.wheels ||= []).push(w); }
      for (const x of [-0.3, 0.3]) g.add(at(rbox(0.05, 0.05, 1.1, WOOD_D, { r: 0.01 }), x, 0.46, 1.2));
      g.add(at(rbox(0.7, 0.05, 0.05, WOOD_D, { r: 0.01 }), 0, 0.46, 1.74)); return g;
    },
    /** a sled-sized snow pile / drift: a lumpy white mound, r wide */
    snowPile(r = 0.9, h = 0.5) { const g = new THREE.Group(); for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.28, m = ball(r * (0.5 + 0.18 * (i % 3)), '#f6f9fc', { ws: 12, hs: 8 }); m.scale.y = h / r * 0.85; m.position.set(Math.cos(a) * r * 0.42, 0, Math.sin(a) * r * 0.42); g.add(m); } const top = ball(r * 0.62, '#ffffff', { ws: 12, hs: 8 }); top.scale.y = h / r; g.add(top); return g; },
    flag(color = RED, h = 1.6) { const g = new THREE.Group(); g.add(at(cyl(0.025, 0.03, h, WOOD_D, 6), 0, h / 2, 0)); const f = rbox(0.5, 0.3, 0.02, color, { r: 0.01 }); f.position.set(0.27, h - 0.2, 0); g.add(f); g.userData.flag = f; return g; },
    snowball() { return G(ball(0.11, '#ffffff', { ws: 10, hs: 8 })); },
    lantern(color = '#ffd27a') { const g = new THREE.Group(); g.add(at(rbox(0.14, 0.2, 0.14, IRON, { r: 0.02 }), 0, 0.1, 0)); const l = ball(0.07, color, { ws: 8, hs: 6 }); l.material = new THREE.MeshBasicMaterial({ color, toneMapped: false }); g.add(at(l, 0, 0.1, 0)); return g; },
    /** a white-sheeted stretcher (2.0 x 0.6) with something lying on it if `body` */
    stretcher(body = true) { const g = new THREE.Group(); for (const x of [-0.3, 0.3]) g.add(at(rbox(0.05, 0.05, 2.0, WOOD, { r: 0.012 }), x, 0.0, 0)); g.add(at(rbox(0.56, 0.05, 1.8, CLOTH, { r: 0.02 }), 0, 0.02, 0)); if (body) { g.add(at(rbox(0.36, 0.16, 1.1, '#6a7a96', { r: 0.06 }), 0, 0.13, -0.05)); g.add(at(ball(0.11, '#e9b48c', { ws: 10, hs: 8 }), 0, 0.14, 0.62)); } return g; },
    /** a little red cross on a white square, for the doctor's cart and the sheet over a stretcher */
    cross(size = 0.4) { const g = new THREE.Group(); g.add(at(rbox(size, size, 0.02, '#f6f2ea', { r: 0.01 }), 0, 0, 0)); g.add(at(rbox(size * 0.22, size * 0.7, 0.025, '#c8353d', { r: 0.005 }), 0, 0, 0.005)); g.add(at(rbox(size * 0.7, size * 0.22, 0.025, '#c8353d', { r: 0.005 }), 0, 0, 0.005)); return g; },
    /** tarp over something: a slumped sheet 1.4 x 1.0 */
    tarp(color = '#4b6a8a') { const t = rbox(1.5, 0.12, 1.1, color, { r: 0.05 }); t.position.y = 0.2; t.rotation.z = 0.12; return G(t); },
    /** hand tools: origin at the grip */
    tool: {
      shovel() { const g = new THREE.Group(); g.add(at(rbox(0.04, 0.04, 0.95, WOOD, { r: 0.012 }), 0, 0, 0.15)); g.add(at(rbox(0.2, 0.025, 0.28, IRON, { r: 0.01 }), 0, -0.02, 0.7)); return g; },
      hammer() { const g = new THREE.Group(); g.add(at(rbox(0.04, 0.04, 0.36, WOOD, { r: 0.012 }), 0, 0, 0.1)); g.add(at(rbox(0.07, 0.07, 0.14, IRON, { r: 0.012 }), 0, 0, 0.3)); return g; },
      broom() { const g = new THREE.Group(); g.add(at(rbox(0.035, 0.035, 1.1, WOOD, { r: 0.01 }), 0, 0, 0.2)); g.add(at(rbox(0.3, 0.08, 0.26, '#c8a45a', { r: 0.03 }), 0, -0.02, 0.8)); return g; },
      saw() { const g = new THREE.Group(); g.add(at(rbox(0.04, 0.1, 0.14, WOOD_D, { r: 0.015 }), 0, 0, 0.02)); g.add(at(rbox(0.012, 0.12, 0.7, '#b9bec6', { r: 0.004 }), 0, 0.02, 0.4)); return g; },
      bucket(color = '#8f9aa6') { const g = new THREE.Group(); g.add(at(cyl(0.14, 0.11, 0.24, color, 12), 0, -0.14, 0.1)); const h = cyl(0.01, 0.01, 0.26, IRON, 4); h.rotation.z = Math.PI / 2; g.add(at(h, 0, 0.0, 0.1)); return g; },
      rake() { const g = new THREE.Group(); g.add(at(rbox(0.035, 0.035, 1.05, WOOD, { r: 0.01 }), 0, 0, 0.2)); g.add(at(rbox(0.34, 0.03, 0.05, IRON, { r: 0.008 }), 0, -0.01, 0.74)); return g; },
      paintbrush(color = '#d9453f') { const g = new THREE.Group(); g.add(at(rbox(0.025, 0.025, 0.3, WOOD, { r: 0.008 }), 0, 0, 0.1)); g.add(at(rbox(0.06, 0.03, 0.08, color, { r: 0.01 }), 0, 0, 0.3)); return g; },
      plankCarry(len = 1.6) { const g = new THREE.Group(); g.add(at(rbox(0.16, 0.05, len, WOOD_L, { r: 0.01 }), 0, 0, len * 0.3)); return g; },
      paintPot(color = '#d9453f') { const g = new THREE.Group(); g.add(at(cyl(0.12, 0.12, 0.16, '#9aa3ad', 10), 0, -0.12, 0.1)); g.add(at(cyl(0.105, 0.105, 0.02, color, 10), 0, -0.035, 0.1)); return g; },
    },
  };
  return kit;
}
