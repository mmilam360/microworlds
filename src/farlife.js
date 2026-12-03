// Life at the back of the world: smoke from the far chimneys, and a few tiny people going about on the hills. Nothing here
// interacts with anything; at that distance you only ever catch a little movement and, at night, a lantern.
import * as THREE from 'three';
import { ball, cone, cyl, glowSprite, rnd, pick } from './shapes.js';

const COATS = ['#c0564a', '#4f7fb0', '#d19a3a', '#5d9a6d', '#8a5aa8', '#c9c0b0'];

export function makeFarLife({ world, group, updaters, houses, hills, hillY }) {
  // ---- chimney smoke: only a couple of chimneys smoke at any time, each on its own irregular clock (lit for a spell, cold for much longer)
  const smoke = houses.map((h) => ({ ...h, on: false, left: rnd(5, 400), gap: 0, t: 0 }));
  let smoking = 0;
  // ---- walkers: tiny figures on the hills' front slopes, a lantern each at night. They are rarely there: one turns up, crosses, and is gone for minutes.
  const surface = (x, z) => { let y = 0; for (const h of hills) { const u = (x - h.x) / h.rx, v = (z - h.z) / h.rz, t = 1 - u * u - v * v; if (t > 0) y = Math.max(y, h.ry * Math.sqrt(t)); } return y; };
  const folk = [];
  for (let i = 0; i < 3; i++) {
    const g = new THREE.Group(), coat = pick(COATS);
    const body = cyl(0.17, 0.22, 0.62, coat, 8); body.position.y = 0.4; const head = ball(0.13, '#f1d2b4', { ws: 8, hs: 6 }); head.position.y = 0.86; const hat = cone(0.14, 0.2, pick(['#2f3b52', '#9a3b32', '#d6c7a8']), 7); hat.position.y = 1.02;
    const lan = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0, toneMapped: false, fog: false })); lan.position.set(0.22, 0.45, 0.05);
    const glow = glowSprite('#ffc766', 0.7); glow.position.copy(lan.position); glow.material.opacity = 0;
    body.castShadow = head.castShadow = hat.castShadow = false; g.add(body, head, hat, lan, glow); g.scale.setScalar(1.7); g.visible = false; group.add(g);
    folk.push({ g, lan, glow, x: 0, z: -25.4, dir: 1, v: rnd(0.35, 0.6), here: false, wait: rnd(20, 240) * (i + 1), life: 0, t: rnd(0, 6), lantern: i !== 1 });
  }
  let sm = 0;
  updaters.push((dt, env) => {
    for (const h of smoke) {
      h.left -= dt;
      if (h.left <= 0) {                                                                      // flip on/off at random; never more than two lit at once
        if (h.on) { h.on = false; smoking--; h.left = rnd(90, 420); }
        else if (smoking < 2) { h.on = true; smoking++; h.left = rnd(25, 90); h.gap = 0; } else h.left = rnd(20, 80);
      }
      if (!h.on) continue;
      h.gap -= dt; if (h.gap > 0) continue; h.gap = rnd(2.2, 5.5);
      world.fx?.puff(h.x, h.y, h.z, { color: '#f1f5fb', size: 0.26, grow: 3.0, life: 4.2, vy: 0.45, opacity: 0.4 + env.night * 0.08, gravity: -0.04 });
    }
    for (const f of folk) {
      f.t += dt;
      if (!f.here) {
        f.wait -= dt; if (f.wait > 0) continue;                                               // rest of the time nobody is there
        f.here = true; f.dir = Math.random() < 0.5 ? 1 : -1; f.x = f.dir > 0 ? -27 : 27; f.z = -25.2 - rnd(0, 1.0); f.life = rnd(30, 70); f.g.visible = true; continue;
      }
      f.life -= dt; f.x += f.dir * f.v * dt;
      if (f.life <= 0 || Math.abs(f.x) > 29) { f.here = false; f.g.visible = false; f.wait = rnd(120, 480); continue; }
      const y = surface(f.x, f.z);
      f.g.position.set(f.x, y - 0.03 + Math.abs(Math.sin(f.t * 6.5)) * 0.035, f.z); f.g.rotation.y = f.dir > 0 ? Math.PI / 2 : -Math.PI / 2; f.g.rotation.z = Math.sin(f.t * 6.5) * 0.04;
      const on = f.lantern ? Math.min(1, Math.max(0, (env.night - 0.25) / 0.4)) : 0; f.lan.material.opacity = on; f.glow.material.opacity = on * 0.8; f.lan.visible = on > 0.02;
    }
  });
  return { folk, smoke };
}
