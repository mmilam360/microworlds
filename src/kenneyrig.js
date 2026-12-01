// Real-rig characters: Kenney "Mini Characters" (CC0, kenney.nl). One shared 7-bone skeleton, 32 embedded clips per
// GLB (idle, walk, sprint, crouch, sit, pick-up, holding-*, interact-*, attack-*, emote-*), played through a real
// AnimationMixer with crossfades. Walk/sprint playback speed is matched to the character's ACTUAL ground speed using
// a stride measured from the skinned foot vertices, so feet do not skate. Head/torso look-at is layered on top of the
// animation (after the mixer) so the clip never overwrites it.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from '../vendor/three/examples/jsm/utils/SkeletonUtils.js';
import { Character } from './characters.js';
import { blobShadow, ball, cyl, cone, clamp, rbox } from './shapes.js';

// which mini plays which villager (kids are the same models, scaled down)
export const KENNEY_CAST = {
  Mara: 'female-a', Kai: 'male-b', Nana: 'female-e', Pip: 'female-b', Juno: 'male-c', Suki: 'female-c', Rudi: 'male-f', Bram: 'male-e', Otto: 'male-a', Vera: 'female-d', Milo: 'male-d', Ivy: 'female-f',
};

const REGISTRY = new Map(); // cast name -> { scene, clips, height, stride: { walk, sprint } }

export const rigReady = (name) => REGISTRY.has(name);

/**
 * Ground speed (model units / second) the planted foot moves backwards at during a looping locomotion clip.
 * Measured on the real skinned mesh: lowest-vertex "foot" sets per side, stance = frames where the foot is near
 * its lowest point, speed = mean |d(forward)/dt| over the stance frames.
 */
export function measureStride(scene, clip) {
  const holder = new THREE.Group(); const model = skeletonClone(scene); holder.add(model); holder.updateMatrixWorld(true);
  const skinned = []; model.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
  if (!skinned.length) return null;
  const v = new THREE.Vector3(), verts = [];
  let minY = Infinity, maxY = -Infinity;
  for (const m of skinned) {
    const n = m.geometry.attributes.position.count;
    for (let i = 0; i < n; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); verts.push({ m, i, x: v.x, y: v.y }); if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y; }
  }
  const cut = minY + (maxY - minY) * 0.06;
  const feet = { L: verts.filter((p) => p.y < cut && p.x < 0), R: verts.filter((p) => p.y < cut && p.x >= 0) };
  if (feet.L.length < 3 || feet.R.length < 3) return null;
  const mixer = new THREE.AnimationMixer(model); mixer.clipAction(clip).play();
  const N = 48, dur = clip.duration, out = [];
  for (const side of ['L', 'R']) {
    const ys = [], zs = [], xs = [];
    for (let k = 0; k <= N; k++) {
      mixer.setTime((k / N) * dur); holder.updateMatrixWorld(true);
      let sx = 0, sy = 0, sz = 0;
      for (const p of feet[side]) { p.m.getVertexPosition(p.i, v); v.applyMatrix4(p.m.matrixWorld); sx += v.x; sy += v.y; sz += v.z; }
      const c = feet[side].length; xs.push(sx / c); ys.push(sy / c); zs.push(sz / c);
    }
    const along = (Math.max(...zs) - Math.min(...zs)) >= (Math.max(...xs) - Math.min(...xs)) ? zs : xs; // forward axis = the bigger sweep
    const yMin = Math.min(...ys), yMax = Math.max(...ys), thresh = yMin + (yMax - yMin) * 0.3 + 1e-4;
    let sum = 0, cnt = 0;
    for (let k = 1; k <= N; k++) if (ys[k] < thresh && ys[k - 1] < thresh) { sum += Math.abs(along[k] - along[k - 1]) / (dur / N); cnt++; }
    if (cnt) out.push(sum / cnt);
  }
  return out.length ? out.reduce((a, b) => a + b, 0) / out.length : null;
}

/** World-space bounds of the vertices skinned (mostly) to the head bone, in the pose the model is in right now. */
function headBox(model, headBone) {
  if (!headBone) return null;
  model.updateWorldMatrix(true, true);
  const box = new THREE.Box3(), v = new THREE.Vector3();
  model.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    const idx = o.skeleton.bones.indexOf(headBone); if (idx < 0) return;
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    for (let i = 0; i < si.count; i++) {
      let wt = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === idx) wt += sw.getComponent(i, k);
      if (wt < 0.5) continue;
      o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); box.expandByPoint(v);
    }
  });
  return box.isEmpty() ? null : box;
}

export async function preloadRigs(names = Object.keys(KENNEY_CAST)) {
  const loader = new GLTFLoader();
  await Promise.all(names.map(async (name) => {
    const file = KENNEY_CAST[name]; if (!file) return;
    const gltf = await new Promise((res, rej) => loader.load(`./vendor/kenney/cast/${file}.glb`, res, undefined, rej));
    gltf.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const byName = new Map(gltf.animations.map((a) => [a.name, a]));
    const stride = { walk: byName.get('walk') ? measureStride(gltf.scene, byName.get('walk')) : null, sprint: byName.get('sprint') ? measureStride(gltf.scene, byName.get('sprint')) : null };
    REGISTRY.set(name, { scene: gltf.scene, clips: gltf.animations, height: box.max.y - box.min.y, stride });
  }));
}

// continuous clips our task poses map to
const _v3a = new THREE.Vector3(), _v3b = new THREE.Vector3();
const LOOP = { wander: 'idle', arrive: 'walk', leave: 'walk', sleep: 'sit', inside: 'sit', sit: 'sit', cocoa: 'sit', fish: 'sit', read: 'sit', sunbathe: 'sit', snowAngel: 'sit', sandcastle: 'crouch', skipStone: 'crouch', coconut: 'crouch', snowman: 'crouch', idle: 'idle' };
// gesture-like poses -> the closest authored clip (this pack has no wave / dance / drink / throw clips, so these are approximations)
const GESTURE = { wave: 'emote-yes', waveBack: 'emote-yes', cheer: 'emote-yes', dance: 'emote-yes', stretch: 'emote-yes', hop: 'emote-yes', hop1: 'emote-yes', shrug: 'emote-no', cmdIdle: 'emote-yes', poke: 'interact-left', adjustHat: 'interact-right', hand2head: 'interact-right', warm: 'interact-right', decorate: 'interact-left', drink: 'interact-right', reach: 'interact-right', toss: 'interact-right', blowHands: 'pick-up', tie: 'pick-up', yawn: 'pick-up', scratch: 'interact-left', watch: 'interact-left', fan: 'interact-left', checkWatch: 'interact-left', stubToe: 'pick-up', bow: 'pick-up', throw: 'attack-melee-right', crouch: 'crouch', shield: 'crouch', splat: 'crouch', stumble: 'crouch', fall: 'sit', dragged: 'sit', quake: 'crouch', sneeze: 'crouch', trip: 'crouch', talk: 'idle', look: 'idle', lookUp: 'idle', chat: 'idle', snowball: 'idle' };
const CLIP_RATE = { dance: 1.7, cheer: 1.4, hop: 1.5, hop1: 1.5, throw: 1.5, wave: 1.3, waveBack: 1.3 }; // livelier playback for energetic poses

export class KenneyCharacter extends Character {
  _build() {
    const { spec, j } = this;
    const src = REGISTRY.get(spec.name);
    if (!src) throw new Error(`kenneyrig: preload missing for ${spec.name}`);
    const rig = new THREE.Group(); this.root.add(rig); j.rig = rig;
    this.root.add(this.shadowBlob = blobShadow(0.95, 0.6));
    this.hitMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.45, 4, 8), new THREE.MeshBasicMaterial({ visible: false }));
    this.hitMesh.position.y = 0.55; this.hitMesh.userData.character = this; this.root.add(this.hitMesh);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.42, 8), new THREE.MeshBasicMaterial({ visible: false })); // (selection is gone; kept so shared code never null-checks)
    this.root.add(this.ring);
    j.legA = j.legB = new THREE.Group(); // procedural-rig compat: never animated here
    this.model = skeletonClone(src.scene);
    this.model.scale.setScalar(1.05 / src.height);
    rig.add(this.model);
    this.baseScale = spec.kid ? 1.12 : 1.5;
    this.root.scale.setScalar(this.baseScale);
    this.stride = src.stride;
    this.bones = { head: this.model.getObjectByName('head'), torso: this.model.getObjectByName('torso') };
    j.head = this.bones.head || this.model;
    // the hands sit at each arm bone's tip (the arm hangs from the shoulder and reaches out along +x/-x)
    for (const [key, bone, handSide] of [['handA', 'arm-left', 0.284], ['handB', 'arm-right', -0.284]]) {
      const grip = new THREE.Group(); grip.position.set(handSide, 0.04, 0.044); (this.model.getObjectByName(bone) || this.model).add(grip); j[key] = grip;
    }
    const front = new THREE.Group(); front.position.set(0, 0.6, 0.3); (this.bones.torso || this.model).add(front); j.front = front;
    this.carryG = new THREE.Group(); this.root.add(this.carryG); this.carryMode = false; this._armOffset = new Map();
    this.armBones = ['arm-left', 'arm-right'].map((n) => this.model.getObjectByName(n)).filter(Boolean);
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = new Map();
    for (const clip of src.clips) this.actions.set(clip.name, this.mixer.clipAction(clip)); // keyed by NAME: every lookup is by name
    this.cur = null; this.lookOff = 0; this._appliedHead = 0; this._appliedTorso = 0;
    this.vel = 0; this._last = null;
    this._hat();
  }

  _hat() {
    const hat = this.outfit.hat; if (!hat) return;
    this.hat = hat.type ? this._buildHat(hat.type, hat) : null;
    if (this.hat) this.j.head.add(this.hat); // fitted live on the first frames (see update)
  }

  _buildHat(kind, hat) {
    const g = new THREE.Group();
    if (kind === 'beanie') {
      const dome = ball(0.235, hat.color); dome.scale.set(1, 0.85, 1); dome.position.set(0, 0.08, -0.01); g.add(dome);
      const cuff = cyl(0.236, 0.236, 0.07, hat.cuff || '#fffaf0', 24); g.add(cuff);
      const pom = ball(0.05, hat.cuff || '#fffaf0'); pom.position.y = 0.3; g.add(pom);
    } else if (kind === 'santa') {
      const body = cone(0.23, 0.42, hat.color, 20); body.position.set(0, 0.16, -0.04); body.rotation.x = -0.25; g.add(body);
      const trim = cyl(0.235, 0.235, 0.07, '#fffaf0', 24); g.add(trim);
      const pom = ball(0.06, '#fffaf0'); pom.position.set(0, 0.38, -0.13); g.add(pom);
    } else if (kind === 'straw' || kind === 'sun') {
      const brim = cyl(0.36, 0.36, 0.035, hat.color, 28); brim.position.y = 0.15; g.add(brim);
      const dome = ball(0.2, hat.color); dome.scale.set(1, 0.7, 1); dome.position.y = 0.17; g.add(dome);
      const band = cyl(0.205, 0.205, 0.05, hat.band || '#ef6a5a', 24); band.position.y = 0.18; g.add(band);
    }
    return g;
  }

  /**
   * Fit the hat to this head from LIVE matrices only (the build-time transform chain lies about the skinned skeleton,
   * which is how hats ended up several times too big and hovering). Runs every frame for the first few seconds.
   */
  _fitHat() {
    const h = this.j.head, HB = headBox(this.model, this.bones.head);
    if (!HB || HB.isEmpty()) return;
    const headW = HB.max.x - HB.min.x, headH = HB.max.y - HB.min.y;
    const hb = new THREE.Box3().setFromObject(this.hat);
    const curW = Math.max(0.001, hb.max.x - hb.min.x);
    if (curW > 0.001 && Math.abs(curW - headW * 1.02) / headW > 0.04) this.hat.scale.multiplyScalar((headW * 1.02) / curW);
    this.hat.updateWorldMatrix(true, true);
    const baseWorld = new THREE.Vector3((HB.min.x + HB.max.x) / 2, HB.max.y - headH * 0.14, (HB.min.z + HB.max.z) / 2);
    this.hat.position.copy(h.worldToLocal(baseWorld.clone()));
    if (this.hatLost) return;                                                // never fight the fetch choreography
    this.hatHome = { p: this.hat.position.clone(), s: this.hat.scale.clone() };
  }

  /** Two-handed carry: the item sits on a ring placed between the two hands every frame, and the arms add a forward hold on top of the walk. */
  holdItem(mesh, hand = 'A') {
    if (hand !== 'both') return super.holdItem(mesh, hand);
    if (this.item) this.item.parent?.remove(this.item);
    this.item = mesh; this.carryMode = true;
    if (mesh) { this.carryG.add(mesh); mesh.userData.pop = { t: 0, dur: 0.16, base: mesh.scale.clone() }; }
  }
  _updateCarry(dt) {
    if (!this.carryMode) {                                        // carrying stopped: release the arm bend
      if (this._armOffset.size) for (const b of this.armBones) { const o = this._armOffset.get(b.uuid) || { x: 0, z: 0 }; b.rotateX(-o.x); b.rotateZ(-o.z); this._armOffset.set(b.uuid, { x: 0, z: 0 }); }
      return;
    }
    const a = this.j.handA.getWorldPosition(_v3a), c = this.j.handB.getWorldPosition(_v3b);
    const mid = a.add(c).multiplyScalar(0.5); mid.y += 0.02;
    this.root.worldToLocal(mid); mid.x *= 1.0; mid.z += 0.16;                  // a little further out in front of the body
    this.carryG.position.lerp(mid, 1 - Math.exp(-10 * dt));
    // arms: bend forward onto the load while walking (the holding-both clip already does it while standing)
    const on = !(this.cur === 'holding-both');
    for (const b of this.armBones) {
      const prev = this._armOffset.get(b.uuid) || { y: 0 }; b.rotateY(-prev.y);
      let oy = 0; if (on) oy = b.name === 'arm-left' ? -0.95 : 0.95;                 // swing the arm forward into the carry
      b.rotateY(oy); this._armOffset.set(b.uuid, { y: oy });
    }
  }
  setSkates(on) {
    this.skatesOn = on;
    if (on && !this.skateMeshes) {
      this.skateMeshes = [];
      const stand = this.root.position; const rw = this.root.getWorldPosition(_v3a);
      for (const [name, side] of [['leg-left', -1], ['leg-right', 1]]) {
        const bone = this.model.getObjectByName(name); if (!bone) continue;
        const g = new THREE.Group();
        const boot = rbox(0.34, 0.26, 0.2, '#39404f', { r: 0.04 }); boot.position.y = 0.13; g.add(boot);
        const blade = rbox(0.36, 0.05, 0.06, '#d7dde8', { r: 0.012, material: new THREE.MeshStandardMaterial({ color: '#e8edf5', roughness: 0.35, metalness: 0.6 }) }); blade.position.y = -0.02; g.add(blade);
        bone.add(g); this.skateMeshes.push(g);
        const staticPose = this.model.getWorldPosition(_v3b).clone();
        const footWorld = new THREE.Vector3(rw.x + side * 0.16 * this.baseScale * this.model.scale.x * 1.5, stand.y + 0.05, rw.z + 0.03);
        g.position.copy(bone.worldToLocal(footWorld)); g.scale.setScalar(1.05);
      }
    } else if (!on && this.skateMeshes) { for (const g of this.skateMeshes) g.parent?.remove(g); this.skateMeshes = null; }
  }

  /** An unhurried walk: ~65% of the speed the walk clip was authored for, so the feet plant and the gait reads as strolling. */
  pace() { const nom = this.stride?.walk ? this.stride.walk * this.model.scale.x * this.baseScale : this.baseScale; return nom * (this.kid ? 0.74 : 0.66); }

  /** Speech/emote icons were removed on purpose: the world must look like real little people, not a game HUD. */
  say() {}
  /** No floating speech/emote icons: the world must read as real little people, so feelings show in body language only. */

  update(dt) {
    if (this.hat && this._hatFitPending !== false) { this._fitHat(); this._hatFitT = (this._hatFitT ?? 0) + dt; if (this._hatFitT > 2.5) this._hatFitPending = false; }
    this.t += dt;
    if (this.moving) this.walkPhase += dt * this.speed * 8.5;
    if (this.squash > 0) this.squash = Math.max(0, this.squash - dt * 3.5);
    const sq = Math.sin(this.squash * Math.PI) * 0.18;
    this.root.scale.set(this.baseScale * (1 + sq * 0.6), this.baseScale * (1 - sq), this.baseScale * (1 + sq * 0.6));
    // measured ground speed (world units / s), smoothed
    const p = this.root.position;
    if (this._last && dt > 0) { const inst = Math.hypot(p.x - this._last.x, p.z - this._last.z) / dt; this.vel += (Math.min(inst, 6) - this.vel) * Math.min(1, dt * 8); }
    this._last = { x: p.x, z: p.z };

    // ---- choose the clip --------------------------------------------------------------------------------------
    const walking = this.vel > 0.12 && !this.hidden;
    const scaleW = this.model.scale.x * this.baseScale;           // model units -> world units
    const nomWalk = this.stride.walk ? this.stride.walk * scaleW : null, nomRun = this.stride.sprint ? this.stride.sprint * scaleW : null;
    let target, rate = 1;
    if (walking) {
      const ratio = nomWalk ? this.vel / nomWalk : 1;
      if (nomRun && ratio > 1.7) { target = 'sprint'; rate = clamp(this.vel / nomRun, 0.7, 1.6); } else { target = 'walk'; rate = clamp(ratio, 0.55, 1.9); }
      if (this.pose === 'skate') rate = clamp(rate * 0.55, 0.3, 1);
    } else if (this.item && !this.moving) target = 'holding-both';
    else target = (GESTURE[this.pose] && GESTURE[this.pose] !== 'idle' ? GESTURE[this.pose] : LOOP[this.pose] || 'idle');
    if (!walking) rate = CLIP_RATE[this.pose] || 1;
    this.mixer.timeScale = rate * (this.kid ? 1.08 : 1);
    this.crossTo(target, walking ? 0.16 : 0.24);

    // ---- look-at layered AFTER the animation -----------------------------------------------------------------
    const head = this.bones.head, torso = this.bones.torso;
    if (head) head.rotateY(-this._appliedHead);                    // undo last frame's offset (matters if the clip does not key the bone)
    if (torso) torso.rotateY(-this._appliedTorso);
    this.mixer.update(dt);
    const want = this.lookYaw != null ? clamp(wrap(this.lookYaw - this.root.rotation.y), -1.2, 1.2) : 0;
    this.lookOff += (want - this.lookOff) * Math.min(1, dt * 7);
    this._appliedHead = this.lookOff * 0.7; this._appliedTorso = this.lookOff * 0.25;
    if (head) head.rotateY(this._appliedHead);
    if (torso) torso.rotateY(this._appliedTorso);

    this._updateCarry(dt);

    // item / hat tweens (same rules as the procedural rig)
    for (const m of [this.item, this.hat]) {
      const pop = m?.userData?.pop;
      if (pop) { pop.t += dt; const u = Math.min(1, pop.t / pop.dur), e = 1 - Math.pow(1 - u, 3); m.scale.copy(pop.base).multiplyScalar(0.55 + 0.45 * e); if (u >= 1) { m.scale.copy(pop.base); delete m.userData.pop; } }
    }
    const h = this.hat;
    if (h && h.chase) {
      if (this.hatLost) {
        const c = h.chase; c.t += dt;
        const lp = h.parent.worldToLocal(this.j.head.localToWorld(this.hatHome.p.clone()));
        const d = h.position.distanceTo(lp);
        h.position.lerp(lp, 1 - Math.exp(-4.2 * dt));
        h.quaternion.slerp(this.j.head.getWorldQuaternion(new THREE.Quaternion()).premultiply(h.parent.getWorldQuaternion(new THREE.Quaternion()).invert()));
        if ((c.t > c.dur && d < 0.22) || d < 0.045) this.restoreHat();
      } else h.chase = null;
    }
  }

  crossTo(name, fade) {
    if (this.cur === name) return;
    const next = this.actions.get(name);
    if (!next) { console.warn(`[kenneyrig] missing clip "${name}"`); return; }
    if (!this.cur) { next.reset().play(); next.time = Math.random() * next.getClip().duration; this.cur = name; return; } // desynchronised starts: nobody sways in unison
    next.reset().fadeIn(fade).play();
    if (name === 'idle' || name === 'sit' || name === 'crouch') next.time = Math.random() * next.getClip().duration * 0.5;
    this.actions.get(this.cur)?.fadeOut(fade);
    this.cur = name;
  }
}

function wrap(a) { while (a > Math.PI) a -= Math.PI * 2; while (a < -Math.PI) a += Math.PI * 2; return a; }
