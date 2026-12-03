// The woods as a PLACE, not backdrop: a woodcutters' camp with a fire, seats, a log pile and a tent; a meadow; a frozen glade.
// People walk back here (the floor reaches this far), sit by the camp fire, gather kindling and stand looking back at the village.
import * as THREE from 'three';
import { makeFire, makeLogSeat } from './props.js';
import { rbox, cyl, cone, ball, rnd, pick } from './shapes.js';
import { buildForest, WOODS } from './forest.js';
import { workAtPoint } from './handwork.js';
import { faceYaw } from './brain.js';

const DEG = Math.PI / 180;
const ringAt = (c, r, a) => ({ x: c.x + Math.cos(a * DEG) * r, z: c.z + Math.sin(a * DEG) * r });

export function makeWoods({ world, group, obstacles, updaters, hazeMats, keep = [] }) {
  // the camp / meadow / glade are decided before the trees so nothing grows on them
  const camp = WOODS.clearings.find((c) => c.id === 'camp'), meadow = WOODS.clearings.find((c) => c.id === 'meadow'), glade = WOODS.clearings.find((c) => c.id === 'glade');
  const forest = buildForest({ group, obstacles, updaters, hazeMats, keep });

  // ---- camp: fire (same flames as the village fire; no extra light so the scene's light count never changes), seats, log pile, tent, chopping block
  const fire = makeFire(); fire.light.parent?.remove(fire.light); fire.group.position.set(camp.x, 0, camp.z); fire.group.scale.setScalar(1.45); group.add(fire.group); updaters.push(fire.update);
  obstacles.push({ type: 'circle', x: camp.x, z: camp.z, r: 0.78 });
  const seats = [], stands = [];
  for (const a of [205, 262, 322]) { const p = ringAt(camp, 2.15, a), lg = makeLogSeat(1.0); lg.position.set(p.x, 0, p.z); lg.rotation.y = -(a * DEG) - Math.PI / 2; group.add(lg); const sp = ringAt(camp, 1.95, a); seats.push({ x: sp.x, z: sp.z, y: 0.2, yaw: faceYaw(sp, camp) }); }
  for (const a of [40, 120]) { const p = ringAt(camp, 1.75, a); stands.push({ x: p.x, z: p.z, yaw: faceYaw(p, camp) }); }
  const pile = new THREE.Group(); for (let i = 0; i < 9; i++) { const l = cyl(0.1, 0.1, 1.0, i % 2 ? '#8a5a36' : '#a2703f', 8); l.rotation.z = Math.PI / 2; l.position.set(0, 0.11 + Math.floor(i / 4) * 0.2, ((i % 4) - 1.5) * 0.21 + (i > 7 ? 0.1 : 0)); if (i > 3) l.position.z += 0.1; pile.add(l); }
  pile.position.set(camp.x - 3.2, 0, camp.z + 1.5); pile.rotation.y = 0.2; group.add(pile); obstacles.push({ type: 'rect', x0: camp.x - 3.8, x1: camp.x - 2.6, z0: camp.z + 0.8, z1: camp.z + 2.2 });
  const tent = new THREE.Group(); const hut = cone(1.1, 1.3, '#c4694a', 4); hut.rotation.y = Math.PI / 4; hut.position.y = 0.65; const door = cone(0.5, 0.8, '#3a2b25', 4); door.rotation.y = Math.PI / 4; door.scale.set(0.8, 1, 0.5); door.position.set(0, 0.4, 0.62); const tsnow = cone(0.9, 0.5, '#f7fbff', 4); tsnow.rotation.y = Math.PI / 4; tsnow.position.y = 1.0; tent.add(hut, door, tsnow);
  tent.position.set(camp.x + 3.7, 0, camp.z - 0.4); tent.rotation.y = -0.7; tent.scale.setScalar(1.45); group.add(tent); obstacles.push({ type: 'circle', x: camp.x + 3.7, z: camp.z - 0.4, r: 1.35 });
  const block = cyl(0.3, 0.34, 0.42, '#8a5a36', 12); block.position.set(camp.x + 1.6, 0.21, camp.z + 2.8); group.add(block); obstacles.push({ type: 'circle', x: camp.x + 1.6, z: camp.z + 2.8, r: 0.4 });
  const axe = new THREE.Group(); const hd = rbox(0.28, 0.1, 0.05, '#bfc6d2', { r: 0.015 }); hd.position.set(0.1, 0.0, 0); const hn = cyl(0.02, 0.025, 0.55, '#7a5230', 6); hn.rotation.z = Math.PI / 2 - 0.3; hn.position.set(-0.1, 0.02, 0); axe.add(hd, hn); axe.position.set(camp.x + 1.6, 0.46, camp.z + 2.8); axe.rotation.y = 0.5; group.add(axe);

  // ---- glade: a small frozen pond with a rim of snow and two boulders (rock is a solid; the ice is for looking at, people stay off it)
  const pond = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 2.3, 0.06, 28), new THREE.MeshStandardMaterial({ color: '#bcd9ee', roughness: 0.35, metalness: 0.05 })); pond.position.set(glade.x, 0.03, glade.z + 0.2); pond.scale.set(1, 1, 0.7); pond.receiveShadow = true; group.add(pond);
  obstacles.push({ type: 'circle', x: glade.x, z: glade.z + 0.2, r: 1.5 });
  const rim = new THREE.Mesh(new THREE.TorusGeometry(2.25, 0.2, 8, 28), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1 })); rim.rotation.x = -Math.PI / 2; rim.position.set(glade.x, 0.04, glade.z + 0.2); rim.scale.set(1, 0.7, 1); group.add(rim);

  // ---- where people may stand in the clearings
  const clearSpot = (c, r, a) => { const p = ringAt(c, r, a); return { x: p.x, z: p.z, yaw: faceYaw(p, { x: c.x, z: c.z + 6 }) }; };   // looking back toward the village
  const deepClear = [clearSpot(meadow, 1.6, 20), clearSpot(meadow, 2.4, 140), clearSpot(meadow, 2.0, 250), clearSpot(meadow, 1.1, 330), clearSpot(camp, 3.0, 85), clearSpot(glade, 2.0, 200), clearSpot(glade, 2.2, 90)];
  const spots = { campSeat: seats, campStand: stands, deepClear };

  // ---- mist: two soft drifting bands in the back (floating, fading out above AND below, so they can never leave a line where they meet the snow)
  const mistTex = (() => { const W = 256, H = 64, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
    for (let i = 0; i < 46; i++) { const x = Math.random() * W, y = H * (0.3 + Math.random() * 0.35), r = 14 + Math.random() * 26, gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.20)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; for (const dx of [-W, 0, W]) { g.save(); g.translate(dx, 0); g.fillRect(x - r, y - r, r * 2, r * 2); g.restore(); } }
    g.globalCompositeOperation = 'destination-in'; const vm = g.createLinearGradient(0, 0, 0, H); vm.addColorStop(0, 'rgba(0,0,0,0)'); vm.addColorStop(0.28, 'rgba(0,0,0,1)'); vm.addColorStop(0.62, 'rgba(0,0,0,1)'); vm.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = vm; g.fillRect(0, 0, W, H);   // soft at the top and the bottom: no edge anywhere
    const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.repeat.set(2.2, 1); return t; })();
  const mists = [[-21.0, 0.2, 1.4], [-25.0, 0.3, 2.0]].map(([z, op, hgt], i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(76, hgt * 2.2), new THREE.MeshBasicMaterial({ map: mistTex.clone(), color: '#dfe9f6', transparent: true, opacity: op, depthWrite: false, fog: false })); m.material.map.needsUpdate = true; m.position.set(0, hgt, z); m.renderOrder = 4; group.add(m); return m; });
  updaters.push((dt, env) => { mists.forEach((m, i) => { m.material.map.offset.x += dt * (0.0016 + i * 0.0009 + env.wind * 0.004); m.material.color.setRGB(1, 1, 1).lerp(new THREE.Color('#5d6f99'), env.night * 0.75); m.material.opacity = (i ? 0.3 : 0.22) * (0.55 + 0.45 * (1 - env.night * 0.5)); }); });

  // ---- errands that use the depth
  const sticks = () => { const g = new THREE.Group(); for (let i = 0; i < 4; i++) { const s = cyl(0.015, 0.02, 0.38, i % 2 ? '#6b4a33' : '#7d5a3c', 5); s.rotation.z = Math.PI / 2 + (i - 1.5) * 0.12; s.position.set(0, -0.03 + i * 0.02, 0.18); g.add(s); } return g; };
  const forage = {
    id: 'forageKindling', spot: 'deepClear', pose: 'crouch', dur: [5, 8], outdoor: true,
    weight: (c) => (c.daylight > 0.4 && c.pI < 0.5 && !c.heavy && !c.ch.skatesOn ? 1.2 : 0),
    enter(ch, w, br) { br.st.t = 0; br.st.got = false; },
    update(dt, ch, w, br) {
      br.st.t += dt; const h = ch.root.rotation.y, P = ch.root.position;
      if (!br.st.got) workAtPoint(ch, { x: P.x + Math.sin(h) * 0.32, y: 0.12, z: P.z + Math.cos(h) * 0.32 }, { rate: 2.6, amp: 0.05, lean: 0.55, lift: 0.02 });       // both hands in the snow, turning up sticks
      if (!br.st.got && br.st.t > 3.2) { br.st.got = true; ch.holdItem(sticks(), 'A'); ch.pose = 'idle'; }
    },
    exit(ch) { ch.holdItem(null); ch.pose = 'idle'; },
  };
  const lookBack = {
    id: 'lookBackAtVillage', spot: 'deepClear', pose: 'look', dur: [6, 12], outdoor: true,
    weight: (c) => (c.daylight > 0.25 && c.pI < 0.6 && !c.heavy ? 0.8 : 0),
    enter(ch, w, br) { br.st.t = 0; br.st.sw = rnd(0, 6); },
    update(dt, ch, w, br) { br.st.t += dt; ch.lookAtYaw(ch.root.rotation.y + Math.sin(br.st.t * 0.7 + br.st.sw) * 0.9); },
    exit(ch) { ch.lookAtYaw(null); },
  };
  const mug = () => { const g = new THREE.Group(); g.add(cyl(0.055, 0.05, 0.1, '#fffaf0', 12)); g.position.set(0, -0.02, 0.07); return g; };
  const campSit = { id: 'campSit', spot: 'campSeat', pose: 'cocoa', dur: [14, 26], outdoor: true, nightOk: true, item: mug, hand: 'A', weight: (c) => (c.heavy || c.ch.skatesOn ? 0 : 0.9 + c.nightness * 2.4) };
  const campWarm = { id: 'campWarm', spot: 'campStand', pose: 'warm', dur: [9, 16], outdoor: true, nightOk: true, weight: (c) => (c.heavy || c.ch.skatesOn ? 0 : 0.7 + c.nightness * 2.0) };
  return { forest, spots, tasks: [forage, lookBack, campSit, campWarm], camp: { fire, seats, stands }, clearings: WOODS.clearings };
}
