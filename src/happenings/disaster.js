// DISASTERS & THE DAMAGE THEY LEAVE. REFERENCE MODULE: the damage kinds below are the contract for anything that can be left lying about;
// 'recover' (src/happenings.js) walks crews to ledger items and clears them, so every kind needs a build() and a repair spec.
import * as THREE from 'three';
import { rbox, cyl, ball } from '../shapes.js';

export default function register(R) {
  const { kit, geo } = R;

  // ---- damage kinds: build(item, kit) -> Group at the origin (the engine places it at item.x/z and item.yaw)
  //      repair: { tool: 'shovel'|'broom'|'saw'|'hammer'|'rake'|'bucket', pose, crew: n, dur: [min,max] seconds, rate, y }
  R.damageKind('rubble', {                      // what an improvement turns into when a disaster takes it (rebuilt by the crews)
    build(item) { const g = new THREE.Group(); for (let i = 0; i < 7; i++) { const b = rbox(0.5 + Math.random() * 0.5, 0.12, 0.1, i % 2 ? '#8a6440' : '#c19a68', { r: 0.02 }); b.position.set((Math.random() - 0.5) * 1.4, 0.06 + (i % 3) * 0.08, (Math.random() - 0.5) * 1.0); b.rotation.set(Math.random() * 0.3, Math.random() * 3, Math.random() * 0.4); g.add(b); } const sn = kit.snowPile(0.5, 0.18); sn.position.set(0.2, 0, 0.1); g.add(sn); return g; },
    repair: { tool: 'hammer', pose: 'hammer', crew: 2, dur: [16, 30], rate: 5.2, y: 0.4 },
  });
  R.damageKind('branch', {
    build(item) { const g = new THREE.Group(), l = 1.8 + (item.id % 3) * 0.5; const t = cyl(0.08, 0.11, l, '#6f4e30', 7); t.rotation.z = Math.PI / 2; t.position.y = 0.1; g.add(t); for (let i = 0; i < 4; i++) { const tw = cyl(0.02, 0.04, 0.6, '#6f4e30', 5); tw.rotation.z = Math.PI / 2 + (i - 1.5) * 0.5; tw.position.set(-l * 0.3 + i * l * 0.18, 0.16, (i % 2 ? 1 : -1) * 0.2); g.add(tw); } const sn = kit.snowPile(0.35, 0.12); sn.position.y = 0.05; g.add(sn); return g; },
    repair: { tool: 'saw', pose: 'sweep', crew: 2, dur: [10, 20], rate: 6, y: 0.2 },
  });

  // ---- a windstorm: the sky turns, gusts shove everyone, a branch or two comes down in the street, then it blows over.
  R.scenario({
    id: 'windstorm', cat: 'disaster', major: true, maxDur: 160, cooldown: 1500, watch: 1, dormant: 0.05,
    weight: (c) => (c.watched ? 1 : 0.3) * (c.mood === 'adventurous' ? 1.6 : 1),
    *run(H, c) {
      H.weather({ wind: 0.9, clouds: 0.75, precip: 'snow', intensity: 0.45 });
      yield H.wait(6);
      for (let k = 0; k < 3; k++) { H.world.gust(0.9 + Math.random() * 0.5); yield H.wait(3 + Math.random() * 4); }
      const n = 1 + Math.floor(Math.random() * 3);
      for (let i = 0; i < n; i++) {
        const p = H.streetPt({ z0: -30, z1: 8 });
        H.puff(p.x, 3, p.z, { color: '#f4f8fc', size: 0.5, grow: 2, life: 1.2, vy: -2, opacity: 0.6 });
        yield H.wait(0.5); H.kick(p.x, p.z, 8); H.ledger.add('branch', { x: p.x, z: p.z, sev: 1 });
        H.world.noise(0.7); yield H.wait(1.5 + Math.random() * 2);
      }
      yield H.wait(10 + Math.random() * 12);                                // it howls a while longer, then eases (the weather returns at the end of the run)
    },
  });
}
