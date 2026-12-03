// Life at the back of the world: smoke from the far chimneys, and a few tiny people going about on the hills. Nothing here
// interacts with anything; at that distance you only ever catch a little movement and, at night, a lantern.
import * as THREE from 'three';
import { ball, cone, cyl, glowSprite, rnd, pick } from './shapes.js';

const COATS = ['#c0564a', '#4f7fb0', '#d19a3a', '#5d9a6d', '#8a5aa8', '#c9c0b0'];

export function makeFarLife({ world, group, updaters, houses, hills, hillY }) {
  // ---- chimney smoke: a thin grey ribbon rising and leaning with the wind (houses with lit windows burn more)
  const smoke = houses.map((h) => ({ ...h, t: rnd(0, 3), gap: rnd(1.5, 2.6) }));
  // ---- walkers: tiny figures on the hills' front slopes, lantern at night
  const surface = (x, z) => { let y = 0; for (const h of hills) { const u = (x - h.x) / h.rx, v = (z - h.z) / h.rz, t = 1 - u * u - v * v; if (t > 0) y = Math.max(y, h.ry * Math.sqrt(t)); } return y; };
  const folk = [];
  for (let i = 0; i < 8; i++) {
    const g = new THREE.Group(), coat = pick(COATS);
    const body = cyl(0.17, 0.22, 0.62, coat, 8); body.position.y = 0.4; const head = ball(0.13, '#f1d2b4', { ws: 8, hs: 6 }); head.position.y = 0.86; const hat = cone(0.14, 0.2, pick(['#2f3b52', '#9a3b32', '#d6c7a8']), 7); hat.position.y = 1.02;
    const lan = new THREE.Mesh(new THREE.SphereGeometry(0.06, 6, 5), new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0, toneMapped: false, fog: false })); lan.position.set(0.22, 0.45, 0.05);
    const glow = glowSprite('#ffc766', 0.7); glow.position.copy(lan.position); glow.material.opacity = 0;
    body.castShadow = head.castShadow = hat.castShadow = false; g.add(body, head, hat, lan, glow); g.scale.setScalar(1.7); group.add(g);
    const z = -25.2 - rnd(0, 1.0), dir = Math.random() < 0.5 ? 1 : -1;
    folk.push({ g, lan, glow, x: rnd(-26, 26), z, dir, v: rnd(0.35, 0.7), pause: rnd(0, 9), t: rnd(0, 6), lantern: i % 2 === 0 });
  }
  let sm = 0;
  updaters.push((dt, env) => {
    for (const h of smoke) {
      h.t += dt; if (h.t < h.gap) continue; h.t = 0; h.gap = rnd(1.3, 2.4);
      world.fx?.puff(h.x, h.y, h.z, { color: '#f1f5fb', size: 0.3, grow: 3.4, life: 4.4, vy: 0.5, opacity: 0.5 + env.night * 0.1, gravity: -0.04 });
    }
    for (const f of folk) {
      f.t += dt;
      if (f.pause > 0) f.pause -= dt;
      else { f.x += f.dir * f.v * dt; if (Math.abs(f.x) > 29) f.dir *= -1; if (Math.random() < dt * 0.05) f.pause = rnd(2.5, 6); }
      const y = surface(f.x, f.z), moving = f.pause <= 0;
      f.g.position.set(f.x, y - 0.03 + (moving ? Math.abs(Math.sin(f.t * 6.5)) * 0.035 : 0), f.z); f.g.rotation.y = f.dir > 0 ? Math.PI / 2 : -Math.PI / 2; f.g.rotation.z = moving ? Math.sin(f.t * 6.5) * 0.04 : 0;
      const on = f.lantern ? Math.min(1, Math.max(0, (env.night - 0.25) / 0.4)) : 0; f.lan.material.opacity = on; f.glow.material.opacity = on * 0.8; f.lan.visible = on > 0.02;
    }
  });
  return { folk, smoke };
}
