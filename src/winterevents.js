// Things that happen in the snow world on their own: a fox wandering through, birds crossing the sky, a shooting star,
// the aurora, snow sliding off the cabin roof, a balloon drifting past, and presents that appear under the tree and
// stay there from day to day. The Director decides WHEN (irregular, mood- and time-aware); this file only knows HOW.
import * as THREE from 'three';
import { rbox, ball, cyl, cone, rnd, pick, clamp, smoothstep } from './shapes.js';
import { makePresent } from './props.js';

const GIFT_SLOTS = [[-1.0, 1.5], [-0.3, 1.95], [0.55, 1.7], [1.25, 1.35], [-1.55, 0.95], [1.6, 0.6], [-0.85, 2.45], [0.25, 2.6], [1.05, 2.3]];
const GIFT_COLORS = [['#d9453f', '#fff6df'], ['#2f6f8f', '#ffe08a'], ['#4fb3a9', '#fff6df'], ['#f2c14e', '#d9453f'], ['#9b6be0', '#fff6df'], ['#e8736a', '#ffffff'], ['#7bc4a4', '#fff6df'], ['#f2a03d', '#2f6f8f'], ['#4b5d73', '#ffe08a']];

function streakTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 8; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 128, 0); gr.addColorStop(0, 'rgba(255,255,255,0)'); gr.addColorStop(0.75, 'rgba(255,248,220,0.7)'); gr.addColorStop(1, 'rgba(255,255,255,1)');
  g.fillStyle = gr; g.fillRect(0, 2, 128, 4); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function auroraTexture() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  for (let x = 0; x < 256; x += 2) {
    const h = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(x * 0.045) * Math.sin(x * 0.013 + 1.3)), hue = 130 + 70 * (x / 256) + 20 * Math.sin(x * 0.03);
    const top = 128 - 128 * h, sway = Math.sin(x * 0.05) * 6, gr = g.createLinearGradient(0, 128, 0, top);
    gr.addColorStop(0, `hsla(${hue},85%,62%,0.0)`); gr.addColorStop(0.22, `hsla(${hue},88%,60%,0.6)`); gr.addColorStop(0.62, `hsla(${hue + 55},80%,66%,0.38)`); gr.addColorStop(1, `hsla(${290 + 20 * Math.sin(x * 0.02)},75%,72%,0)`);
    const ray = 0.45 + 0.55 * Math.abs(Math.sin(x * 0.31 + Math.sin(x * 0.07) * 2.0)); g.globalAlpha = ray; g.fillStyle = gr; g.fillRect(x, sway, 2, 128); g.globalAlpha = 1;
  }
  g.filter = 'blur(1.2px)'; g.drawImage(c, 0, 0);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; return t;
}

export function makeWinterEvents({ world, group, CX, CZ, TX, TZ, BACK_Z, OPEN_W, OPEN_H, gates, SKY = null }) {
  const sky = SKY || { wallY: [6.2, 8.0], flyZ: BACK_Z + 1.4, flyY: [5.4, 7.4], auroraY: OPEN_H - 3.0, auroraH: 5.2 };
  const live = [];                                      // running effects: { update(dt, env) -> true when finished }
  const add = (m) => { m.userData.happening = true; group.add(m); return m; }; // tagged so tests can tell happenings from the rest of the scene
  const kill = (m) => { group.remove(m); m.traverse?.((o) => { o.geometry?.dispose?.(); if (o.material && !o.material.userData?.shared) o.material.dispose?.(); }); };
  const playing = (id) => live.some((e) => e.id === id);
  const busy = () => live.length > 0;
  const run = (id, update, cleanup) => live.push({ id, update, cleanup });

  // ---------------------------------------------------------------- shooting star
  const streakTex = streakTexture();
  function shootingStar() {
    const mat = new THREE.MeshBasicMaterial({ map: streakTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
    const m = add(new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.1), mat));
    const dir = Math.random() < 0.5 ? 1 : -1, sx = dir > 0 ? rnd(-12, 2) : rnd(-2, 12), sy = rnd(sky.wallY[0] + (sky.wallY[1] - sky.wallY[0]) * 0.55, sky.wallY[1]), slope = rnd(0.05, 0.12), speed = rnd(7, 10), dur = rnd(0.9, 1.4);
    m.position.set(sx, sy, BACK_Z + 0.06); m.rotation.z = Math.atan2(-slope, dir) + (dir < 0 ? Math.PI : 0);
    let t = 0, noticed = false;
    run('shootingStar', (dt) => {
      t += dt; const u = t / dur;
      m.position.x = sx + dir * speed * t; m.position.y = sy - slope * speed * t; mat.opacity = Math.sin(Math.PI * clamp(u, 0, 1)) * 0.95;
      if (!noticed && u > 0.2) { noticed = true; world.notice({ x: sx, z: BACK_Z }, { radius: 99, prob: 0.55, emote: pick(['star', '!', 'star']) }); }
      return t >= dur;
    }, () => kill(m));
  }

  // ---------------------------------------------------------------- aurora
  let auroraMesh = null, auroraMat = null, auroraMesh2 = null, auroraMat2 = null, auroraT = 0, auroraLife = 0;
  function aurora() {
    if (!auroraMesh) {
      const tex = auroraTexture(); auroraMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
      auroraMesh = new THREE.Mesh(new THREE.PlaneGeometry(OPEN_W * 0.96, sky.auroraH), auroraMat); auroraMesh.position.set(0, sky.auroraY, BACK_Z + 0.045); auroraMesh.userData.aurora = true; auroraMat.userData.shared = true; group.add(auroraMesh);
      // a second, fainter curtain a little in front that drifts the other way, so it reads as layers of light rather than one flat wash
      const tex2 = tex.clone(); tex2.needsUpdate = true; tex2.repeat.set(0.7, 1); auroraMat2 = new THREE.MeshBasicMaterial({ map: tex2, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, fog: false });
      auroraMesh2 = new THREE.Mesh(new THREE.PlaneGeometry(OPEN_W * 0.8, sky.auroraH * 0.8), auroraMat2); auroraMesh2.position.set(0, sky.auroraY + 0.3, BACK_Z + 0.05); auroraMat2.userData.shared = true; group.add(auroraMesh2);
    }
    auroraLife = rnd(40, 75); auroraT = 0;
    world.notice({ x: 0, z: BACK_Z }, { radius: 99, prob: 0.5, emote: 'star' });
  }

  // ---------------------------------------------------------------- fox
  function makeFox() {
    const g = new THREE.Group(), O = '#e8823a', W = '#fff6ea', D = '#3a2a22';
    const body = ball(0.2, O, { ws: 14, hs: 10 }); body.scale.set(1.45, 0.82, 0.8); body.position.y = 0.34; g.add(body);
    const chest = ball(0.12, W, { ws: 10, hs: 8 }); chest.position.set(0.18, 0.31, 0); g.add(chest);
    const head = new THREE.Group(); head.position.set(0.36, 0.45, 0); g.add(head);
    const skull = ball(0.14, O, { ws: 12, hs: 10 }); skull.scale.set(1.05, 0.9, 0.95); head.add(skull);
    const snout = cone(0.07, 0.17, W, 10); snout.rotation.z = -Math.PI / 2; snout.position.set(0.14, -0.03, 0); head.add(snout);
    const nose = ball(0.02, D, { ws: 6, hs: 6 }); nose.position.set(0.23, -0.03, 0); head.add(nose);
    for (const z of [-0.07, 0.07]) { const ear = cone(0.045, 0.14, O, 8); ear.position.set(-0.02, 0.15, z); head.add(ear); const eye = ball(0.014, D, { ws: 6, hs: 6 }); eye.position.set(0.1, 0.04, z * 0.9); head.add(eye); }
    const tail = new THREE.Group(); tail.position.set(-0.28, 0.36, 0); g.add(tail);
    const tb = ball(0.12, O, { ws: 10, hs: 8 }); tb.scale.set(2.3, 0.8, 0.8); tb.position.x = -0.2; tail.add(tb);
    const tip = ball(0.08, W, { ws: 8, hs: 6 }); tip.scale.set(1.2, 0.9, 0.9); tip.position.x = -0.46; tail.add(tip); tail.rotation.z = 0.25;
    const legs = [];
    for (const [x, z] of [[0.2, 0.08], [0.2, -0.08], [-0.16, 0.08], [-0.16, -0.08]]) { const l = new THREE.Group(); l.position.set(x, 0.24, z); const c = cyl(0.026, 0.022, 0.24, D, 6); c.position.y = -0.12; l.add(c); g.add(l); legs.push(l); }
    g.userData = { head, tail, legs }; return g;
  }
  function fox() {
    const f = add(makeFox()); f.scale.setScalar(2.0);
    const left = Math.random() < 0.5; const lane = gates[left ? 1 : 0], other = gates[left ? 0 : 1];
    const sniff = { x: lane.approach.x + rnd(-0.5, 0.9), z: rnd(0.4, 1.4) };
    const route = [{ ...lane.far }, { ...lane.edge }, { ...lane.approach }, sniff, { x: (sniff.x + other.approach.x) / 2, z: rnd(0.2, 0.9) }, { ...other.approach }, { ...other.edge }, { ...other.far }];
    f.position.set(route[0].x, 0, route[0].z);
    let i = 1, pause = 0, paused = false, t = 0, told = false;
    run('fox', (dt) => {
      t += dt; const U = f.userData, tgt = route[i]; if (!tgt) return true;
      if (pause > 0) { pause -= dt; U.head.rotation.z = Math.sin(t * 7) * 0.35 - 0.25; U.head.rotation.y = Math.sin(t * 2.1) * 0.5; for (const l of U.legs) l.rotation.z = 0; }
      else {
        const dx = tgt.x - f.position.x, dz = tgt.z - f.position.z, d = Math.hypot(dx, dz), step = 3.4 * dt;   // the hamlet is wide; the fox trots
        f.rotation.y = THREE.MathUtils.lerp(f.rotation.y, Math.atan2(-dz, dx), 1 - Math.exp(-8 * dt));
        U.head.rotation.z = Math.sin(t * 7) * 0.05; U.head.rotation.y = 0;
        U.legs.forEach((l, k) => { l.rotation.z = Math.sin(t * 12 + (k % 2 ? Math.PI : 0) + (k > 1 ? Math.PI / 2 : 0)) * 0.7; });
        f.position.y = Math.abs(Math.sin(t * 12)) * 0.03;
        if (d <= step) { f.position.x = tgt.x; f.position.z = tgt.z; if (tgt === sniff && !paused) { paused = true; pause = rnd(2.2, 4.2); } i++; } else { f.position.x += dx / d * step; f.position.z += dz / d * step; }
      }
      U.tail.rotation.y = Math.sin(t * 3.4) * 0.35;
      if (!told && Math.abs(f.position.z) < 2 && f.position.z > -1.6) { told = true; world.notice({ x: f.position.x, z: f.position.z }, { radius: 8, prob: 0.8, emote: pick(['heart', '!', 'heart', '?']) }); }
      return false;
    }, () => kill(f));
  }

  // ---------------------------------------------------------------- birds
  function birds() {
    const flock = add(new THREE.Group()), dir = Math.random() < 0.5 ? 1 : -1, n = 3 + Math.floor(Math.random() * 3), y0 = rnd(sky.flyY[0], sky.flyY[1]), cols = ['#33425a', '#46556b'];
    const allMats = []; flock.traverse((o) => { if (o.isMesh) { o.material.transparent = true; allMats.push(o.material); } });
    const bs = [];
    for (let k = 0; k < n; k++) {
      const b = new THREE.Group(); const body = ball(0.07, cols[k % 2], { ws: 8, hs: 6 }); body.scale.set(1.5, 0.8, 0.8); b.add(body);
      const mk = (s) => { const w = ball(0.1, cols[k % 2], { ws: 8, hs: 4 }); w.scale.set(0.5, 0.12, 1.5); const piv = new THREE.Group(); w.position.z = s * 0.14; piv.add(w); b.add(piv); return piv; };
      const wa = mk(1), wb = mk(-1); b.position.set(-dir * k * 0.55, (k % 2 ? 1 : -1) * k * 0.14, (k % 2 ? 0.2 : -0.2) * k); flock.add(b); bs.push({ b, wa, wb, ph: Math.random() * 6 });
    }
    flock.position.set(dir > 0 ? -(OPEN_W / 2 - 2.4) : (OPEN_W / 2 - 2.4), y0, sky.flyZ); flock.scale.setScalar(0.85);
    let t = 0, told = false; const sp = rnd(1.5, 2.1);
    run('birds', (dt) => {
      t += dt; flock.position.x += dir * sp * dt; flock.position.y = y0 + Math.sin(t * 0.9) * 0.2;
      bs.forEach((o) => { const f = Math.sin(t * 13 + o.ph) * 0.8; o.wa.rotation.x = f; o.wb.rotation.x = -f; o.b.rotation.y = dir > 0 ? 0 : Math.PI; });
      const edge = Math.abs(flock.position.x) / (OPEN_W / 2 - 1.0); // fade near either wall
      const op = clamp(Math.min(1 - Math.max(0, edge - 0.75) * 4, 1), 0, 1); if (t < 0.7) for (const m of allMats) m.opacity = Math.min(m.opacity ?? 1, t / 0.7); else for (const m of allMats) m.opacity = op;
      if (!told && Math.abs(flock.position.x) < OPEN_W / 2 - 2.5) { told = true; world.notice({ x: 0, z: BACK_Z }, { radius: 99, prob: 0.4, emote: pick([null, '?', '!']) }); }
      return edge > 0.97;
    }, () => kill(flock));
  }

  // ---------------------------------------------------------------- snow slides off the cabin roof
  function snowSlide() {
    const side = Math.random() < 0.5 ? -1 : 1; let t = 0, ground = false;
    run('snowSlide', (dt) => {
      t += dt;
      if (t < 1.4 && Math.random() < dt * 22) world.fx.puff(CX + side * rnd(1.1, 2.2), 2.1 - t * 0.7, CZ + rnd(0.2, 1.2), { color: '#ffffff', size: 0.24, grow: 1.4, life: 1.2, vx: side * rnd(0.3, 0.9), vy: -0.4, opacity: 0.95, gravity: 3 });
      if (!ground && t > 0.9) {
        ground = true; for (let k = 0; k < 7; k++) world.fx.puff(CX + side * rnd(1.9, 2.8), 0.15, CZ + rnd(0.2, 1.4), { color: '#ffffff', size: 0.34, grow: 2.2, life: 1.4, vy: 0.6, vx: side * rnd(0.1, 0.5), opacity: 0.9 });
        for (const c of world.characters) {
          if (c.hidden) continue; const d = Math.hypot(c.x - (CX + side * 2.3), c.z - (CZ + 0.8));
          if (d < 2.6 && Math.random() < 0.75) world.later(Math.random() * 0.25, () => c.brain.reactTo('startle'));
          else if (d < 8 && Math.random() < 0.45) world.later(0.2 + Math.random() * 0.6, () => c.brain.reactTo('notice', { toward: { x: CX + side * 2.3, z: CZ + 0.8 }, emote: pick([null, '!', '?']) }));
        }
      }
      return t > 1.7;
    });
  }

  // ---------------------------------------------------------------- hot-air balloon
  function balloon() {
    const g = add(new THREE.Group()); const pal = pick([['#e8736a', '#fff4d6'], ['#4fb3a9', '#ffe08a'], ['#f2c14e', '#d9453f'], ['#9b6be0', '#fff6df']]);
    const env = ball(0.7, pal[0], { ws: 16, hs: 12 }); env.scale.set(1, 1.15, 1); env.position.y = 1.15; g.add(env);
    const band = ball(0.71, pal[1], { ws: 16, hs: 4 }); band.scale.set(1.0, 0.28, 1.0); band.position.y = 1.15; g.add(band);
    const neck = cone(0.32, 0.4, pal[0], 12); neck.rotation.x = Math.PI; neck.position.y = 0.35; g.add(neck);
    const basket = rbox(0.34, 0.26, 0.34, '#a37b58', { r: 0.03 }); basket.position.y = -0.1; g.add(basket);
    for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const r = cyl(0.014, 0.014, 0.62, '#6b4a30', 5); r.position.set(x * 0.19, 0.18, z * 0.19); r.rotation.z = -x * 0.3; r.rotation.x = z * 0.3; g.add(r); }
    const burner = ball(0.035, '#ffb347', { ws: 6, hs: 5 }); burner.material = new THREE.MeshBasicMaterial({ color: '#ffd27a', toneMapped: false }); burner.position.y = 0.18; g.add(burner);
    for (let k = 0; k < 6; k++) { const a = (k / 6) * Math.PI; const gore = ball(0.7, pal[1], { ws: 14, hs: 10 }); gore.scale.set(0.12, 1.1, 1.01); gore.position.y = 1.15; gore.rotation.y = a; g.add(gore); } // stripes
    g.scale.setScalar(0.8); const dir = Math.random() < 0.5 ? 1 : -1, y0 = rnd(sky.flyY[0], sky.flyY[1]);
    const gMats = []; g.traverse((o) => { if (o.isMesh) { o.material.transparent = true; gMats.push(o.material); } });
    g.position.set(dir > 0 ? -(OPEN_W / 2 - 2.6) : (OPEN_W / 2 - 2.6), y0, sky.flyZ);   // starts inside the fade-out edge, not on it
    let t = 0, told = false;
    run('balloon', (dt) => {
      t += dt; g.position.x += dir * 0.5 * dt; g.position.y = y0 + Math.sin(t * 0.5) * 0.25; g.rotation.z = Math.sin(t * 0.7) * 0.05;
      const edge = Math.abs(g.position.x) / (OPEN_W / 2 - 1.0);
      const op = clamp(Math.min(1 - Math.max(0, edge - 0.72) * 3.5, 1), 0, 1); if (t < 0.9) for (const m of gMats) m.opacity = Math.min(m.opacity ?? 1, t / 0.9); else for (const m of gMats) m.opacity = op;
      if (!told && Math.abs(g.position.x) < OPEN_W / 2 - 3) { told = true; world.notice({ x: g.position.x, z: BACK_Z }, { radius: 99, prob: 0.6, emote: pick(['star', '?', 'heart']) }); }
      return edge > 0.97;
    }, () => kill(g));
  }

  // ---------------------------------------------------------------- presents under the tree (persist across days)
  const presents = [];
  function placePresent(i, pop) {
    if (i >= GIFT_SLOTS.length || presents[i]) return;
    const [bx, bz] = GIFT_SLOTS[i], [c1, c2] = GIFT_COLORS[i % GIFT_COLORS.length], p = makePresent(c1, c2, 0.6 + (i % 3) * 0.08);
    p.position.set(TX + bx, 0, TZ + bz); p.rotation.y = rnd(-0.6, 0.6); add(p); p.userData.persistent = true; presents[i] = p;
    if (pop) { for (let k = 0; k < 8; k++) world.fx.puff(TX + bx + rnd(-0.3, 0.3), 0.4 + rnd(0, 0.4), TZ + bz + rnd(-0.3, 0.3), { color: pick(['#fff6df', '#ffe08a', '#ffffff']), size: 0.1, grow: 0.8, life: 1.1, vy: rnd(0.6, 1.4), opacity: 0.95, gravity: -0.5 }); p.scale.setScalar(0.01); let t = 0; run('giftPop', (dt) => { t += dt; p.scale.setScalar(Math.min(1, 1.15 * Math.sin(Math.min(1, t / 0.45) * Math.PI * 0.62))); return t > 0.5; }); }
  }
  function giftDrop(dir) {
    const n = dir.state.gifts; if (n >= GIFT_SLOTS.length) return; dir.state.gifts = n + 1; dir.dirty = true; placePresent(n, true);
    world.notice({ x: TX, z: TZ + 2 }, { radius: 10, prob: 0.7, emote: pick(['star', 'heart', '!']) });
  }

  // ---------------------------------------------------------------- what the Director can choose from
  const calm = (c) => (c.precip === 'none' || c.precip === undefined) && c.overcast < 0.6;
  const events = [
    { id: 'fox',          cooldown: 400, weight: (c) => (c.daylight > 0.2 && c.precip !== 'rain' ? 2.2 : 0), start: () => fox() },
    { id: 'birds',        cooldown: 260, weight: (c) => (c.daylight > 0.55 && calm(c) ? 2.4 : 0), start: () => birds() },
    { id: 'shootingStar', cooldown: 200, weight: (c) => (c.night > 0.65 && c.overcast < 0.5 ? 3 : 0), start: () => shootingStar() },
    { id: 'aurora',       cooldown: 1200, weight: (c) => (c.night > 0.8 && c.overcast < 0.35 ? 1.1 : 0), start: () => aurora() },
    { id: 'snowSlide',    cooldown: 300, weight: (c) => (c.night < 0.8 ? (c.precip === 'snow' ? 2.8 : 1.3) : 0), start: () => snowSlide() },
    { id: 'balloon',      cooldown: 900, weight: (c) => (c.daylight > 0.6 && calm(c) ? 0.9 : 0), start: () => balloon() },
    { id: 'giftDrop',     cooldown: 700, weight: (c) => (c.daylight > 0.25 ? 0.7 : 0), start: (w, dir) => giftDrop(dir) },
  ];

  return {
    events, busy,
    /** Adds one present under the tree (persisted); false when the pile is full. */
    addPresent() { const dir = world.director, n = dir.state.gifts; if (n >= GIFT_SLOTS.length) return false; dir.state.gifts = n + 1; dir.dirty = true; placePresent(n, true); return true; },
    onDirector(dir) { for (let i = 0; i < Math.min(dir.state.gifts, GIFT_SLOTS.length); i++) placePresent(i, false); },
    update(dt, env) {
      for (let i = live.length - 1; i >= 0; i--) if (live[i].update(dt, env)) { live[i].cleanup?.(); live.splice(i, 1); }
      if (auroraMesh) {
        auroraT += dt; auroraLife -= dt;
        const want = auroraLife > 0 && env.night > 0.6 && env.overcast < 0.6 ? Math.min(1, auroraLife / 6) * 0.62 : 0;
        auroraMat.opacity += (want - auroraMat.opacity) * Math.min(1, dt * 0.7); auroraMesh.visible = auroraMat.opacity > 0.01;
        auroraMat.map.offset.x = auroraT * 0.004; auroraMesh.position.y = sky.auroraY + Math.sin(auroraT * 0.3) * 0.1;
        auroraMat2.opacity += (want * 0.65 - auroraMat2.opacity) * Math.min(1, dt * 0.5); auroraMesh2.visible = auroraMat2.opacity > 0.01;
        auroraMat2.map.offset.x = -auroraT * 0.0027 + 0.3; auroraMesh2.position.y = sky.auroraY + 0.3 + Math.sin(auroraT * 0.21 + 1) * 0.12;
      }
    },
    /** Test hook: how many effects of this kind are running right now. */
    active: (id) => live.filter((e) => e.id === id).length,
    playing,
  };
}
