// SPORT & PLAY - things people do in the street for no reason. REFERENCE MODULE: kickabout is the worked example of the contract.
import * as THREE from 'three';

export default function register(R) {
  const { kit, geo } = R;

  /** a ball in flight from -> to over dur seconds, arcing to `arc` metres, then rolling out a little. Resolves on landing. */
  const flight = (H, ball, from, to, dur, arc = 0.5) => {
    let t = 0;
    return { tick(dt) {
      t += dt; const u = Math.min(1, t / dur);
      ball.position.set(from.x + (to.x - from.x) * u, geo.streetY + 0.1 + Math.sin(u * Math.PI) * arc, from.z + (to.z - from.z) * u);
      ball.rotation.x += dt * 9; ball.rotation.z += dt * 5; return u >= 1;
    } };
  };

  R.scenario({
    id: 'kickabout', cat: 'sport', maxDur: 170, cooldown: 420, watch: 1.3, dormant: 0.35,
    weight: (c) => (c.night > 0.65 || c.precipI > 0.45 || c.stormy ? 0 : 1) * (c.mood === 'playful' ? 1.7 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) {
      const mid = H.streetPt({ z0: -22, z1: 6 });
      const n = Math.random() < 0.45 ? 3 : 2;
      const kids = H.actors(n, { kid: true, near: mid, fuzz: 12, min: 2 }) || H.actors(2, { near: mid, fuzz: 12 });
      if (!kids) return;                                                  // nobody free: the scenario simply does not start
      const ring = kids.map((_, i) => { const a = (i / kids.length) * Math.PI * 2 + 0.6; return { x: mid.x + Math.cos(a) * 2.1, z: mid.z + Math.sin(a) * 2.1 }; });
      const ball = H.prop(kit.ball(), { at: mid });
      yield H.walkAll(kids.map((k, i) => [k, ring[i]]));
      for (const k of kids) H.face(k, mid);
      yield H.wait(0.6);
      let holder = 0;
      const passes = 7 + Math.floor(Math.random() * 7);
      for (let i = 0; i < passes; i++) {
        const next = (holder + 1 + Math.floor(Math.random() * (kids.length - 1))) % kids.length;
        const a = kids[holder], b = kids[next], miss = Math.random() < 0.2;
        H.face(a, b); H.pose(a, 'kick'); yield H.wait(0.32);
        const target = miss ? { x: b.x + (Math.random() < 0.5 ? -1 : 1) * 2.6, z: b.z + (Math.random() - 0.5) * 3 } : { x: b.x, z: b.z + 0.25 };
        H.kick(a.x, a.z, 3);
        yield flight(H, ball, { x: a.x + Math.sin(a.root.rotation.y) * 0.3, z: a.z + Math.cos(a.root.rotation.y) * 0.3 }, target, miss ? 1.3 : 0.95, miss ? 0.3 : 0.55);
        H.pose(a, 'idle');
        if (miss) { yield H.walk(b, target, { run: true, tol: 0.5 }); H.pose(b, 'crouch'); yield H.wait(0.5); H.pose(b, 'idle'); }
        else { H.face(b, a); yield H.wait(0.45); }
        holder = next;
      }
      for (const k of kids) { H.pose(k, 'cheer'); } yield H.wait(1.8);
      for (const k of kids) H.pose(k, 'idle');
    },
  });
}
