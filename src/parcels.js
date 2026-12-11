// Parcels on the doorsteps. The postman sets one down at a door and it sits in the snow until somebody takes it in
// (a few seconds later the doorstep is clear again). The ones already out survive a page reload: the theme keeps the
// list in the director state (VIC.parcels) and hands it back here on the next visit.
//
//   makeParcels({ world, group, doors, save, load }) -> { update, deliverAt, collectAt, stats }
//   doors: [{ x, z, yaw }] the step in front of each door, as the theme passes them to the town
import * as THREE from 'three';
import { rbox, cyl, rnd } from './shapes.js';

const WRAP = ['#d8c7a8', '#c9b48f', '#e0d3b6', '#cdb99a'];
const KEEP = 24 * 3600 * 1000;            // a parcel left out a whole day was taken in long ago

export function makeParcels({ world, group, doors, save, load }) {
  const live = new Map();                  // door index -> { mesh, t }
  const take = [];                         // { i, t } the doorstep is cleared after a few seconds
  let delivered = 0;
  const side = (i) => (i % 2 ? 1 : -1);

  /** A small wrapped box with string round it, set down just outside the door. */
  const meshAt = (i) => {
    const d = doors[i], g = new THREE.Group();
    const box = rbox(0.3, 0.24, 0.28, WRAP[i % WRAP.length], { r: 0.02 }); box.position.y = 0.12; g.add(box);
    const lid = rbox(0.32, 0.04, 0.3, '#efe3c8', { r: 0.015 }); lid.position.y = 0.25; g.add(lid);
    for (const k of [-0.1, 0.1]) { const s = cyl(0.011, 0.011, 0.32, '#8a6a4a', 6); s.rotation.x = Math.PI / 2; s.position.set(k, 0.262, 0); g.add(s); }
    const tag = rbox(0.1, 0.07, 0.012, '#f7f2e6', { r: 0.005, shadow: false }); tag.position.set(0.09, 0.27, 0.13); g.add(tag);
    const back = 0.42, out = 0.34 * side(i);
    const x = d.x - Math.sin(d.yaw) * back + Math.cos(d.yaw) * out, z = d.z - Math.cos(d.yaw) * back - Math.sin(d.yaw) * out;
    g.position.set(x, world.groundY(x, z) + 0.02, z);
    g.rotation.y = d.yaw + rnd(-0.35, 0.35);
    group.add(g);
    return g;
  };

  const persist = () => save?.([...live].map(([i, o]) => ({ i, t: o.t })));

  const put = (i, t, adopt = null) => {
    if (!(i >= 0 && i < doors.length) || live.has(i)) return false;                            // one parcel a doorstep
    if (adopt) group.attach(adopt); // SAME carried parcel, at the SAME resting transform
    live.set(i, { mesh: adopt || meshAt(i), t, due: world.t + (Date.now() - t > 60000 ? rnd(30, 120) : rnd(150, 360)) });
    return true;
  };

  // what was out last visit is still out there (set back down on the first tick: while the theme is still being built the ground is not there to stand them on)
  let restored = false;
  const restore = () => {
    restored = true;
    try { for (const q of load?.() || []) if (q && Date.now() - (q.t || 0) < KEEP) put(q.i, q.t); } catch (e) { console.warn('[parcels]', e.message); }
  };

  // nobody leaves a parcel out for ever: somebody indoors takes it in a few minutes after it was set down
  const update = (dt) => {
    if (!restored) restore();
    for (const [i, o] of live) if (world.t > o.due && !take.some((q) => q.i === i)) take.push({ i, t: rnd(2, 6) });
    for (let k = take.length - 1; k >= 0; k--) {
      const q = take[k]; q.t -= dt;
      if (q.t > 0) continue;
      const o = live.get(q.i);
      if (!o) { take.splice(k, 1); continue; }
      if (o.collecting) { take.splice(k, 1); continue; }
      // Somebody must actually walk to the step and carry this exact object indoors.
      if (world.theme?.props?.happenings?.collectParcel(q.i)) { o.collecting = true; take.splice(k, 1); }
      else q.t = 2;
    }
  };

  /** the postman leaves one — returns false when that doorstep already has a parcel */
  const deliverAt = (i, adopt = null) => { if (!put(i, Date.now(), adopt)) return false; delivered++; persist(); return true; };
  const parcelAt = (i) => { const o = live.get(i); return o ? { mesh: o.mesh, door: doors[i] } : null; };
  const receivedAt = (i, mesh, received) => {
    const o = live.get(i); if (!o || o.mesh !== mesh) return false;
    if (!received) { o.collecting = false; return false; }
    live.delete(i); persist(); return true;
  };

  /** somebody takes it in: the doorstep is clear two to six seconds later */
  const collectAt = (i) => {
    if (!live.has(i)) return false;
    if (!take.some((q) => q.i === i)) take.push({ i, t: rnd(2, 6) });
    return true;
  };

  const stats = () => {
    const parcels = doors.map(() => 0);
    for (const i of live.keys()) parcels[i]++;
    return { parcels, delivered, waiting: take.length };
  };

  return { update, deliverAt, collectAt, parcelAt, receivedAt, stats };
}
