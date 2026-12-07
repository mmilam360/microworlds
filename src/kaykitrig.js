// KayKit Adventurers rig: 41-bone humanoid (shoulders/lower arms/wrists, knees, toes) with 76 authored clips — the
// articulate villager bodies. CC0 from KayKit-Game-Assets (github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0).
// Five base bodies, tinted per villager so all eighteen read as their own person. Preserves the Character surface —
// the world swaps rigs without touching task logic: pose strings, holdItem, hats, skates, lookAtYaw all stay.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from '../vendor/three/examples/jsm/utils/SkeletonUtils.js';
import { Character } from './characters.js';
import { blobShadow, ball, cyl, cone, rbox, clamp, wrapAngle } from './shapes.js';

// A thin dark shell around every body (inverted hull, pushed out along the normals BEFORE skinning so it follows every pose):
// at 20-40 px tall a villager otherwise melts into pale snow. ?outline=0 turns it off (QA baseline).
const LIFE_ON = typeof location === 'undefined' || new URLSearchParams(location.search).get('life') !== '0';   // ?life=0: the bare clips (QA baseline)
const OUTLINE_ON = typeof location === 'undefined' || new URLSearchParams(location.search).get('outline') !== '0';
let _outlineMat = null;
function outlineMaterial() {
  if (_outlineMat) return _outlineMat;
  const m = new THREE.MeshBasicMaterial({ color: '#232b45', side: THREE.BackSide, transparent: true, opacity: 0.88, fog: true });
  m.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  transformed += normalize(normal) * 0.065;'); };
  return (_outlineMat = m);
}

const OUT_DAY = new THREE.Color('#232b45'), OUT_NIGHT = new THREE.Color('#aebfee');   // dark line against snow by day; a pale moonlit rim against dark snow at night
export const KAYKIT_MODELS = ['Barbarian', 'Knight', 'Mage', 'Rogue', 'Rogue_Hooded'];

// which hero plays which villager (tint keeps them readable as different people)
export const KAYKIT_CAST = {
  Mara: { model: 'Knight', tint: 0xffd9c9 }, Kai: { model: 'Barbarian', tint: 0xcfe3ff },
  Nana: { model: 'Rogue_Hooded', tint: 0xe6d2ff }, Pip: { model: 'Rogue', tint: 0xffe3b0 },
  Juno: { model: 'Mage', tint: 0xc9f2e8 }, Suki: { model: 'Knight', tint: 0xc8e6ff },
  Rudi: { model: 'Barbarian', tint: 0xffd0b0 }, Bram: { model: 'Mage', tint: 0xd9ffd9 },
  Otto: { model: 'Knight', tint: 0xe8e2cf }, Vera: { model: 'Rogue', tint: 0xf0d6ff },
  Milo: { model: 'Rogue_Hooded', tint: 0xd6ecff }, Ivy: { model: 'Rogue', tint: 0xffe8c9 },
  // the town's extra villagers (src/victorian.js)
  Hugo: { model: 'Barbarian', tint: 0xf0e0cc }, Elsie: { model: 'Mage', tint: 0xffd6e8 }, Tilly: { model: 'Rogue', tint: 0xd8f0ff },
  Wren: { model: 'Knight', tint: 0xe2ffe0 }, Fenn: { model: 'Rogue_Hooded', tint: 0xffe9d0 }, Dot: { model: 'Mage', tint: 0xe6e0ff },
};

const REGISTRY = new Map(); // model -> { scene, clips, height, stride }
// Preserve exact unstripped rig reference heights so stripping hidden medieval weapons/headgear never shifts villager scale or proportions.
const MODEL_HEIGHT = { Barbarian: 2.397801, Knight: 2.466579, Mage: 3.002829, Rogue: 2.187005, Rogue_Hooded: 2.251267 };
export const rigReady = (name) => { const m = KAYKIT_CAST[name]; return !!m && REGISTRY.has(m.model); };

export async function preloadKaykit() {
  const loadGLB = (url) => new Promise((resolve) => {
    new GLTFLoader().load(url, (gltf) => resolve(gltf), undefined, () => resolve(null));
  });
  const [animGltf, ...modelGltfs] = await Promise.all([
    loadGLB('./vendor/kaykit/animations.glb'),
    ...KAYKIT_MODELS.map((model) => loadGLB(`./vendor/kaykit/${model}.glb`)),
  ]);
  const sharedClips = animGltf?.animations || [];
  KAYKIT_MODELS.forEach((model, i) => {
    const gltf = modelGltfs[i];
    if (!gltf) return;
    const clips = gltf.animations?.length ? gltf.animations : sharedClips;
    const byName = new Map(clips.map((c) => [c.name, c]));
    const box = new THREE.Box3().setFromObject(gltf.scene);
    const height = MODEL_HEIGHT[model] || Math.max(0.1, box.max.y - box.min.y || 1.7);
    const stride = {
      walk: byName.get('Walking_A') ? measureStride(gltf.scene, byName.get('Walking_A')) : null,
      run: byName.get('Running_A') ? measureStride(gltf.scene, byName.get('Running_A')) : null,
    };
    REGISTRY.set(model, { scene: gltf.scene, clips, height, stride });
  });
}

/** Nominal ground speed of a locomotion clip, from the lowest skinned vertices ("feet") per side. */
function measureStride(scene, clip) {
  const holder = new THREE.Group(); const model = skeletonClone(scene); holder.add(model); holder.updateMatrixWorld(true);
  const skinned = []; model.traverse((o) => { if (o.isSkinnedMesh) skinned.push(o); });
  if (!skinned.length) return null;
  const v = new THREE.Vector3(), verts = [];
  let minY = Infinity, maxY = -Infinity;
  for (const m of skinned) {
    const n = m.geometry.attributes.position.count;
    for (let i = 0; i < n; i++) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); verts.push({ x: v.x, y: v.y, z: v.z }); if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y; }
  }
  const cut = minY + (maxY - minY) * 0.05;
  const feet = verts.filter((p) => p.y < cut);
  if (feet.length < 3) return null;
  const mixer = new THREE.AnimationMixer(model); mixer.clipAction(clip).play();
  const N = 48, out = [];
  for (let k = 0; k <= N; k++) {
    mixer.setTime((k / N) * clip.duration); holder.updateMatrixWorld(true);
    let xs = 0, zs = 0;
    for (const p of feet) { xs += p.x; zs += p.z; }
    out.push({ x: xs / feet.length, z: zs / feet.length });
  }
  let step = 0;
  for (let k = 1; k < out.length; k++) step += Math.abs(out[k].z - out[k - 1].z) + Math.abs(out[k].x - out[k - 1].x);
  step /= (out.length * 2);
  return step > 0.02 ? +step.toFixed(3) : null;
}

// our pose vocabulary -> the KayKit authored clips
const LOOP = {
  idle: 'Idle', wander: 'Idle', arrive: 'Walking_A', leave: 'Walking_A', sleep: 'Lie_Idle', inside: 'Sit_Floor_Idle',
  sit: 'Sit_Floor_Idle', sitChair: 'Sit_Chair_Idle', sitSled: 'Sit_Floor_Idle', cocoa: 'Sit_Chair_Idle', read: 'Sit_Chair_Idle',
  fish: 'Sit_Floor_Idle', roast: 'Use_Item', snowAngel: 'Lie_Idle', sandcastle: 'Sit_Floor_Idle', skipStone: 'Sit_Floor_Idle',
  coconut: 'Sit_Floor_Idle', snowman: 'PickUp', skate: 'Walking_C', carry: 'Interact',
};
const GESTURE = {
  wave: 'Cheer', waveBack: 'Cheer', cheer: 'Cheer', dance: 'Cheer', stretch: 'Cheer', hop: 'Cheer', hop1: 'Cheer',
  shrug: 'Interact', cmdIdle: 'Cheer', poke: 'Interact', hand2head: 'Interact', warm: 'Interact', decorate: 'Interact',
  drink: 'Use_Item', reach: 'Interact', toss: 'Throw', blowHands: 'Interact', tie: 'Interact', yawn: 'Idle',
  scratch: 'Interact', watch: 'Interact', fan: 'Interact', checkWatch: 'Interact', stubToe: 'Interact', look: 'Idle',
  lookUp: 'Idle', chat: 'Interact', snowball: 'Idle', crouch: 'PickUp', bow: 'Interact', chop: '1H_Melee_Attack_Chop',
  splat: 'Sit_Floor_Idle', stumble: 'Dodge_Forward', fall: 'Sit_Floor_Idle', dragged: 'Sit_Floor_Idle',
  quake: 'Dodge_Backward', sneeze: 'Interact', trip: 'Dodge_Backward', angel: 'Lie_Idle', shiver: 'Idle', carry: 'Interact',
};
Object.assign(GESTURE, {                                            // reactions to the room: authored clips, snapped in
  shadeEyes: 'Block', flinch: 'Hit_B', jumpLook: 'Jump_Full_Short', shield: 'Blocking', brace: 'Blocking', pointUp: 'Spellcast_Raise', recoil: 'Dodge_Backward',
});
Object.assign(GESTURE, {                                            // happenings (src/happenings): the authored clips the pack already has, named for what they look like on a street
  kick: 'Unarmed_Melee_Attack_Kick', punch: 'Unarmed_Melee_Attack_Punch_A', jump: 'Jump_Full_Short', jumpLong: 'Jump_Full_Long', hit: 'Hit_A', hurt: 'Hit_B',
  collapse: 'Death_A', collapsed: 'Death_A_Pose', lieDown: 'Lie_Down', standUp: 'Lie_StandUp', dodgeL: 'Dodge_Left', dodgeR: 'Dodge_Right', swing: '2H_Melee_Attack_Chop',
  hammer: '1H_Melee_Attack_Chop', sweep: '2H_Melee_Attack_Slice', spin: '2H_Melee_Attack_Spin', aim: '1H_Ranged_Aiming', cast: 'Spellcast_Long', point: 'Spellcast_Raise',
  headDown: 'PickUp', lift: 'PickUp', kneel: 'Sit_Floor_Down', sitDown: 'Sit_Floor_Down', chairDown: 'Sit_Chair_Down', chairUp: 'Sit_Chair_StandUp', floorUp: 'Sit_Floor_StandUp',
  run: 'Running_B', march: 'Walking_C', jumpIdle: 'Jump_Idle', land: 'Jump_Land',
});
Object.assign(LOOP, { lie: 'Lie_Idle', collapsed: 'Death_A_Pose', kneel: 'Sit_Floor_Idle', ride: 'Sit_Chair_Idle', rideBike: 'Sit_Chair_Idle', hold2h: '2H_Melee_Idle', guard: 'Blocking', aimLoop: '1H_Ranged_Aiming' });
const CLIP_RATE = { dance: 1.3, cheer: 1.2, flinch: 1.15, roast: 0.7, kick: 1.1, hammer: 1.0, sweep: 0.9 };
const ONCE = new Set(['Block', 'Hit_A', 'Hit_B', 'Jump_Full_Short', 'Dodge_Forward', 'Dodge_Backward', 'Spellcast_Raise', 'Unarmed_Melee_Attack_Kick', 'Unarmed_Melee_Attack_Punch_A', 'Jump_Full_Long', 'Death_A', 'Lie_Down', 'Lie_StandUp', 'Dodge_Left', 'Dodge_Right', 'Jump_Land', 'Sit_Floor_Down', 'Sit_Chair_Down', 'Sit_Chair_StandUp', 'Sit_Floor_StandUp', 'Throw']);   // play through once and hold
export const SEATED_POSES = new Set(['sit', 'sitChair', 'sitSled', 'cocoa', 'read', 'fish', 'ride', 'rideBike', 'kneel']);
export const LYING_POSES = new Set(['sleep', 'snowAngel', 'angel', 'fall', 'splat', 'dragged', 'lie', 'collapsed']);
const BENCH_SIT_POSES = new Set(['sitChair', 'cocoa', 'read', 'ride', 'rideBike']);
const TALK_CYCLE = ['Interact', 'Use_Item', 'Interact', 'Idle', 'Use_Item'];
const LISTEN_CYCLE = ['Idle', 'Idle', 'Use_Item', 'Idle'];

/** Authoritative KayKit clip selection: explicit task poses and locomotion modes win over generic velocity/item fallbacks. */
export function selectKayKitClip({
  pose = 'idle', moving = false, vel = 0, hidden = false, reacting = false,
  brainState = 'idle', seatedOnBench = false, skatesOn = false,
  item = null, carryMode = false, nomWalk = null, nomRun = null, t = 0, lph = 0,
  taskId = null,
}) {
  if (reacting) {
    const clip = (GESTURE[pose] && GESTURE[pose] !== 'idle') ? GESTURE[pose] : (LOOP[pose] || 'Idle');
    return { target: clip, rate: CLIP_RATE[pose] || 1, fade: 0.07, walking: false };
  }
  if (LYING_POSES.has(pose)) {
    return { target: LOOP[pose] || GESTURE[pose] || 'Lie_Idle', rate: CLIP_RATE[pose] || 1, fade: 0.24, walking: false };
  }
  if (seatedOnBench || SEATED_POSES.has(pose)) {
    const target = (seatedOnBench || BENCH_SIT_POSES.has(pose)) ? 'Sit_Chair_Idle' : 'Sit_Floor_Idle';
    return { target, rate: 1, fade: 0.30, walking: false };
  }
  if (pose === 'chairDown' || pose === 'chairUp') {
    return { target: GESTURE[pose], rate: 1.25, fade: 0.16, walking: false };
  }
  const activeMove = !hidden && (moving ? vel > 0.08 : (brainState !== 'perform' && vel > 0.35));
  if ((pose === 'skate' || (skatesOn && activeMove)) && taskId !== 'skateOff') {
    const ratio = nomWalk ? vel / nomWalk : vel / 1.5;
    return { target: LOOP.skate, rate: activeMove ? clamp(ratio * 0.78, 0.55, 1.35) : 0.75, fade: 0.16, walking: activeMove };
  }
  if (activeMove) {
    const ratio = nomWalk ? vel / nomWalk : 1;
    if (nomRun && ratio > 1.7) return { target: 'Running_A', rate: clamp(vel / nomRun, 0.7, 1.5), fade: 0.16, walking: true };
    return { target: 'Walking_A', rate: clamp(ratio, 0.55, 1.8), fade: 0.16, walking: true };
  }
  if (pose === 'talk') {
    const idx = Math.floor((t + lph) / 2.2) % TALK_CYCLE.length;
    return { target: TALK_CYCLE[(idx + TALK_CYCLE.length) % TALK_CYCLE.length], rate: 0.85, fade: 0.24, walking: false };
  }
  if (pose === 'listen') {
    const idx = Math.floor((t + lph) / 2.6) % LISTEN_CYCLE.length;
    return { target: LISTEN_CYCLE[(idx + LISTEN_CYCLE.length) % LISTEN_CYCLE.length], rate: 0.75, fade: 0.24, walking: false };
  }
  if (pose && pose !== 'idle' && pose !== 'carry' && (GESTURE[pose] || LOOP[pose])) {
    const clip = (GESTURE[pose] && GESTURE[pose] !== 'idle') ? GESTURE[pose] : (LOOP[pose] || 'Idle');
    return { target: clip, rate: CLIP_RATE[pose] || 1, fade: 0.24, walking: false };
  }
  if (carryMode && item && (pose === 'carry' || pose === 'idle' || !pose)) {
    return { target: '2H_Melee_Idle', rate: 1, fade: 0.24, walking: false };
  }
  return { target: LOOP[pose] || 'Idle', rate: CLIP_RATE[pose] || 1, fade: 0.24, walking: false };
}

/** Which local axis (and sign) of `bone` tips the face UP, measured on this skeleton rather than assumed. */
function probePitch(bone, root) {
  if (!bone) return null;
  root.updateWorldMatrix(true, true);
  const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
  const eye = bone.getWorldPosition(new THREE.Vector3()).add(fwd.multiplyScalar(0.4));
  const local = bone.worldToLocal(eye.clone()), y0 = eye.y;
  let best = null;
  for (const axis of ['x', 'z']) {
    const q0 = bone.quaternion.clone();
    bone.rotateOnAxis(new THREE.Vector3(axis === 'x' ? 1 : 0, 0, axis === 'z' ? 1 : 0), 0.4); bone.updateWorldMatrix(true, false);
    const dy = bone.localToWorld(local.clone()).y - y0;
    bone.quaternion.copy(q0); bone.updateWorldMatrix(true, false);
    if (!best || Math.abs(dy) > Math.abs(best.dy)) best = { axis, sign: Math.sign(dy) || 1, dy };
  }
  return { v: new THREE.Vector3(best.axis === 'x' ? best.sign : 0, 0, best.axis === 'z' ? best.sign : 0) };
}

const _v3a = new THREE.Vector3(), _v3b = new THREE.Vector3(), _v3c = new THREE.Vector3(), _Z = new THREE.Vector3(0, 0, 1), _Y = new THREE.Vector3(0, 1, 0);

const _hv = new THREE.Vector3(), _hf = new THREE.Vector3(), _hm = new THREE.Vector3(), _hs = new THREE.Vector3(), _hl = new THREE.Vector3(), _hr = new THREE.Vector3(), _hq = new THREE.Quaternion();
const _S = new THREE.Vector3(), _E = new THREE.Vector3(), _H = new THREE.Vector3(), _D = new THREE.Vector3(), _P = new THREE.Vector3(), _E2 = new THREE.Vector3(), _c1 = new THREE.Vector3(), _n1 = new THREE.Vector3();
const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _qU = new THREE.Quaternion(), _qL = new THREE.Quaternion();
/** Swing `bone` so the direction `from` (world) lands on `to` (world); children follow. */
function swing(bone, from, to) {
  bone.getWorldQuaternion(_q1); _q2.setFromUnitVectors(from, to).multiply(_q1);
  bone.parent.getWorldQuaternion(_q3).invert(); bone.quaternion.copy(_q3.multiply(_q2)); bone.updateWorldMatrix(false, true);
}
/** Two-bone arm solve: shoulder -> elbow -> hand slot onto a world point; the elbow stays out and down; `k` blends from the authored pose. */
function solveArm(arm, T, k, root) {
  const { up, lo, end } = arm;
  const o1 = up.quaternion.clone(), o2 = lo.quaternion.clone();
  _S.setFromMatrixPosition(up.matrixWorld); _E.setFromMatrixPosition(lo.matrixWorld); _H.setFromMatrixPosition(end.matrixWorld);
  const l1 = _S.distanceTo(_E), l2 = _E.distanceTo(_H);
  _D.copy(T).sub(_S); let d = _D.length(); if (d < 1e-4) return; _D.divideScalar(d);
  const lim = Math.max(Math.abs(l1 - l2) + 0.01, Math.min(d, (l1 + l2) * 0.985));
  const x = (lim * lim + l1 * l1 - l2 * l2) / (2 * lim), y = Math.sqrt(Math.max(0, l1 * l1 - x * x));
  _P.set(arm.sx * 0.55, -0.85, -0.2).applyQuaternion(root.getWorldQuaternion(_q1)); _P.addScaledVector(_D, -_P.dot(_D)); if (_P.lengthSq() < 1e-6) _P.set(0, -1, 0); _P.normalize();
  _E2.copy(_S).addScaledVector(_D, x).addScaledVector(_P, y);
  swing(up, _c1.copy(_E).sub(_S).normalize(), _n1.copy(_E2).sub(_S).normalize());
  _E.setFromMatrixPosition(lo.matrixWorld); _H.setFromMatrixPosition(end.matrixWorld);
  _D.multiplyScalar(lim).add(_S);                                              // the reachable point
  swing(lo, _c1.copy(_H).sub(_E).normalize(), _n1.copy(_D).sub(_E).normalize());
  if (k < 0.999) { _qU.copy(up.quaternion); _qL.copy(lo.quaternion); up.quaternion.copy(o1).slerp(_qU, k); lo.quaternion.copy(o2).slerp(_qL, k); up.updateWorldMatrix(false, true); }
}

export class KayKitCharacter extends Character {
  _build() {
    const { spec, j } = this;
    const cast = KAYKIT_CAST[spec.name]; const src = REGISTRY.get(cast.model);
    if (!src) throw new Error(`kaykit: preload missing for ${cast.model}`);
    const rig = new THREE.Group(); this.root.add(rig); j.rig = rig;
    this.root.add(this.shadowBlob = blobShadow(0.95, 0.6));
    this.hitMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.45, 4, 8), new THREE.MeshBasicMaterial({ visible: false }));
    this.hitMesh.position.y = 0.55; this.hitMesh.userData.character = this; this.root.add(this.hitMesh);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.42, 8), new THREE.MeshBasicMaterial({ visible: false })); this.root.add(this.ring);
    j.legA = j.legB = new THREE.Group();
    this.model = skeletonClone(src.scene);
    this.model.scale.setScalar(1.05 / src.height);
    rig.add(this.model);
    this.baseScale = spec.kid ? 1.12 : 1.5;
    this.root.scale.setScalar(this.baseScale);
    // the hero packs come with weapons and kit baked in (axes, swords, shields, knives, crossbows, staves, mugs...): keep only
    // the body itself and its cape - the villagers are off duty. Their own hero headgear goes too when the day's outfit has a hat.
    const BODY = /_(Arm|Body|Head|Leg|Cape)/, HEADGEAR = /_(Hat|Helmet)$/;
    const ownHat = !!this.outfit?.hat?.type;
    this.model.traverse((o) => { if (o.isMesh && !(BODY.test(o.name || '') || (!ownHat && HEADGEAR.test(o.name || '')))) o.visible = false; });
    if (OUTLINE_ON) {
      const shells = [];
      this.model.traverse((o) => { if (o.isSkinnedMesh && o.visible && !o.userData.outline) shells.push(o); });
      for (const o of shells) {
        const h = new THREE.SkinnedMesh(o.geometry, outlineMaterial()); h.bind(o.skeleton, o.bindMatrix);
        h.position.copy(o.position); h.quaternion.copy(o.quaternion); h.scale.copy(o.scale);
        h.castShadow = false; h.receiveShadow = false; h.frustumCulled = false; h.userData.outline = true; h.renderOrder = -1;
        o.parent.add(h);
      }
    }
    // tint the hero toward their winter outfit (kept close to white so shading stays)
    const tint = new THREE.Color(cast.tint).lerp(new THREE.Color('#ffffff'), 0.55);
    this.model.traverse((o) => { if (o.isMesh && o.material && !o.userData.outline) { o.material = o.material.clone(); o.material.color = tint; } });
    this.stride = src.stride;
    this.bones = {
      head: this.model.getObjectByName('head'), chest: this.model.getObjectByName('chest'),
      hip: this.model.getObjectByName('hips'),
      armL: this.model.getObjectByName('upperarml'), armR: this.model.getObjectByName('upperarmr'),
      foreL: this.model.getObjectByName('lowerarml'), foreR: this.model.getObjectByName('lowerarmr'),
      handL: this.model.getObjectByName('handslotl'), handR: this.model.getObjectByName('handslotr'),
      footL: this.model.getObjectByName('footl'), footR: this.model.getObjectByName('footr'),
    };
    this.arms = [['L', this.bones.armL, this.bones.foreL, this.bones.handL], ['R', this.bones.armR, this.bones.foreR, this.bones.handR]].filter((a) => a[1] && a[2] && a[3]).map(([side, up, lo, end]) => ({ side, up, lo, end, sx: side === 'L' ? 1 : -1 }));
    this._reach = null; this._reachAge = 9; this._reachK = 0; this._leanApplied = 0;
    j.head = this.bones.head || this.model;
    // grips live on the pack's own hand-attachment slots, falling back to the wrist
    for (const [key, slot] of [['handA', 'handslotl'], ['handB', 'handslotr']]) {
      const b = this.model.getObjectByName(slot) || this.model.getObjectByName(slot.replace('handslot', 'wrist')) || this.model;
      const grip = new THREE.Group(); b.add(grip); j[key] = grip;
    }
    const front = new THREE.Group(); front.position.set(0, 1.0, 0.35); (this.bones.chest || this.model).add(front); j.front = front;
    this.carryG = new THREE.Group(); this.root.add(this.carryG); this.carryMode = false; this._armOffset = new Map();
    this.armBones = [];
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = new Map();
    for (const clip of src.clips) {
      const a = this.mixer.clipAction(clip);
      if (ONCE.has(clip.name)) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; }
      else a.setLoop(THREE.LoopRepeat, Infinity);
      this.actions.set(clip.name, a);
    }
    this.lookPitch = 0; this.pitchOff = 0; this._applied = []; this._life = []; this._lph = Math.random() * 6.28;
    this.pitchBones = [[this.bones.head, 0.7], [this.bones.chest, 0.3]].map(([b, k]) => (b ? { b, k, ax: probePitch(b, this.root) } : null)).filter((x) => x?.ax);
    this.cur = null; this.lookOff = 0; this._appliedHead = 0;
    this.vel = 0; this._last = null;
    this._hat();
  }

  _hat() {
    const hat = this.outfit.hat; if (!hat) return;
    this.hat = hat.type ? this._buildHat(hat.type, hat) : null;
    if (this.hat) {
      this.j.head.add(this.hat); // fitted live once visible & skeleton matrices are updated
      this.hatHome = { p: new THREE.Vector3(0, 0.32, 0), s: this.hat.scale.clone() };
    }
  }

  _buildHat(kind, hat) { // yarn shapes sized for the KayKit head proportions
    const g = new THREE.Group();
    if (kind === 'beanie') {
      const dome = ball(0.235, hat.color); dome.scale.set(1, 0.85, 1); dome.position.set(0, 0.08, -0.01); dome.userData.hatPrimary = true; g.add(dome);
      const cuff = cyl(0.236, 0.236, 0.07, hat.cuff || '#fffaf0', 24); g.add(cuff);
      const pom = ball(0.05, hat.cuff || '#fffaf0'); pom.position.y = 0.3; g.add(pom);
    } else if (kind === 'top') {
      const brim = cyl(0.27, 0.27, 0.025, hat.color, 28); brim.userData.hatPrimary = true; g.add(brim);
      const crown = cyl(0.17, 0.17, 0.3, hat.color, 28); crown.position.y = 0.16; crown.userData.hatPrimary = true; g.add(crown);
      const band = cyl(0.172, 0.172, 0.07, hat.cuff || '#e8c05a', 28); band.position.y = 0.06; g.add(band);
    } else if (kind === 'santa') {
      const body = cone(0.23, 0.42, hat.color, 20); body.position.set(0, 0.16, -0.04); body.rotation.x = -0.25; body.userData.hatPrimary = true; g.add(body);
      const trim = cyl(0.235, 0.235, 0.07, '#fffaf0', 24); g.add(trim);
      const pom = ball(0.06, '#fffaf0'); pom.position.set(0, 0.38, -0.13); g.add(pom);
    }
    return g;
  }

  /** Fit the hat to the head from LIVE matrices only (build-time skinned bounds lie). */
  _fitHat() {
    this.root.updateWorldMatrix(true, false);
    this.root.updateMatrixWorld(true); // MUST call updateMatrixWorld so SkinnedMesh.bindMatrixInverse stays synced without waiting for WebGLRenderer.render()
    const h = this.j.head, HB = headBox(this.model, this.bones.head);
    if (!HB || HB.isEmpty()) return;
    const headW = HB.max.x - HB.min.x, headH = HB.max.y - HB.min.y;
    const hb = new THREE.Box3().setFromObject(this.hat);
    const curW = Math.max(0.001, hb.max.x - hb.min.x);
    if (curW > 0.001 && Math.abs(curW - headW * 1.02) / headW > 0.04) this.hat.scale.multiplyScalar((headW * 1.02) / curW);
    this.hat.updateMatrixWorld(true);
    const baseWorld = new THREE.Vector3((HB.min.x + HB.max.x) / 2, HB.max.y - headH * 0.14, (HB.min.z + HB.max.z) / 2);
    this.hat.position.copy(h.worldToLocal(baseWorld.clone()));
    if (this.hatLost) return;
    this.hatHome = { p: this.hat.position.clone(), s: this.hat.scale.clone() };
  }

  _updateHatFit(dt = 0.05) {
    if (!this.hat || this.hatLost) { this._hatFitT = 3; return; }
    if (this.hidden || !this.root.visible) return; // never fit or consume fit window while hidden/unrendered (e.g. night-boot sleepers)
    if ((this._hatFitT ?? 0) >= 2.5) return;
    this._fitHat(); this._hatFitT = (this._hatFitT ?? 0) + Math.max(0.01, dt);
  }

  /** An unhurried stroll: absolute world speed proportional to body size (the raw stride measure under-shoots on KayKit). */
  pace() { return this.baseScale * 1.32 * (this.kid ? 0.88 : 1); }

  say() {} // no floating emotes: body language only

  holdItem(mesh, hand = 'A', opts = {}) {
    if (hand !== 'both') return super.holdItem(mesh, hand, opts);
    const prev = this.item;
    this.item = mesh || null;
    this.carryMode = !!mesh;
    if (prev && prev !== mesh) this._stowPrev(prev, opts);
    if (mesh) {
      const toPos = mesh.position.clone(), baseScale = mesh.scale.clone();
      this.carryG.add(mesh);
      if (opts.instant || this.hidden || !this.root.visible) {
        mesh.position.copy(toPos); mesh.scale.copy(baseScale);
      } else if (opts.fromWorld) {
        const fw = opts.fromWorld.isVector3 ? opts.fromWorld.clone() : new THREE.Vector3(opts.fromWorld.x, opts.fromWorld.y ?? 0.2, opts.fromWorld.z);
        this.carryG.updateWorldMatrix(true, false);
        const fromLocal = this.carryG.worldToLocal(fw.clone());
        if (fromLocal.length() > 1.6) fromLocal.setLength(1.6);
        mesh.position.copy(fromLocal);
        mesh.userData.glide = { t: 0, dur: opts.dur ?? 0.34, from: fromLocal, to: toPos, baseScale, fromScale: 0.92 };
        this.reachAt(fw, { lean: 0.28 });
      } else {
        const fromLocal = toPos.clone().add(new THREE.Vector3(0, -0.24, -0.10));
        mesh.position.copy(fromLocal);
        mesh.scale.copy(baseScale).multiplyScalar(0.25);
        mesh.userData.glide = { t: 0, dur: opts.dur ?? 0.28, from: fromLocal, to: toPos, baseScale, fromScale: 0.25 };
      }
    }
  }

  /** Both hands settle on whatever is carried (the arms are solved onto the item, not nudged by a canned rotation). */
  _updateCarry(dt) {
    if (!this.carryMode) return;
    if (this.pose === 'sitSled') {
      _v3a.set(0, 0.22, -0.26); // seat the sled directly under the gliding child
      this.carryG.position.lerp(_v3a, 1 - Math.exp(-14 * dt));
      return;
    }
    const a = this.j.handA.getWorldPosition(_v3a), c = this.j.handB.getWorldPosition(_v3b);
    const mid = a.add(c).multiplyScalar(0.5);
    this.root.worldToLocal(mid);
    this.carryG.position.lerp(mid, 1 - Math.exp(-14 * dt));
  }

  /** Ask for the hands to be at world points for the next ~0.25 s (call every frame while working; stops by itself).
   *  to = {L, R} points, or one point for both hands (spread apart sideways); lean = chest pitch toward the work (radians). */
  reachAt(to, { spread = 0.11, lean = 0, k = 1, pat = null } = {}) {
    const P = (p) => (p?.isVector3 ? p : p ? new THREE.Vector3(p.x, p.y, p.z) : null);
    this._reach = to.L || to.R ? { L: P(to.L), R: P(to.R), lean, k, pat } : { P: P(to), spread, lean, k, pat };
    this._reachAge = 0;
  }
  reachClear() { this._reachAge = 9; }

  _holdTargets() {                                                       // in front of the chest, hands either side of the item
    const A = this.arms; if (A.length < 2) return null;
    const sL = A[0].up.getWorldPosition(_v3a), sR = A[1].up.getWorldPosition(_v3b);
    const arm = A[0].up.getWorldPosition(_v3c).distanceTo(A[0].end.getWorldPosition(_hv));
    const fwd = _hf.set(0, 0, 1).applyQuaternion(this.root.getWorldQuaternion(_hq));
    const mid = _hm.copy(sL).add(sR).multiplyScalar(0.5).addScaledVector(fwd, arm * 0.62); mid.y -= arm * 0.42;
    const side = _hs.copy(sL).sub(sR).normalize().multiplyScalar(arm * 0.30);
    return { L: _hl.copy(mid).add(side), R: _hr.copy(mid).sub(side) };
  }

  _applyReach(dt) {
    let want = this._reachAge < 0.25 ? this._reach : null;
    if (!want && this.carryMode && this.item && !this.hidden && this.pose !== 'sitSled') want = { hold: true, k: 1, lean: 0 };
    this._reachAge += dt;
    const target = want ? 1 : 0;
    this._reachK += (target * (want?.k ?? 1) - this._reachK) * Math.min(1, dt * (want ? 9 : 6));
    if (this._reachK < 0.01 || this.arms.length < 2 || this.hidden) { this._reachK = Math.max(0, this._reachK); if (this._reachK < 0.01) return; }
    if (!want) want = this._lastWant; else this._lastWant = want;
    if (!want) return;
    this.root.updateWorldMatrix(true, true);
    let T = null;
    if (want.hold) T = this._holdTargets();
    else if (want.P) { const side = _hs.copy(this.arms[0].up.getWorldPosition(_v3a)).sub(this.arms[1].up.getWorldPosition(_v3b)).normalize().multiplyScalar(want.spread); T = { L: _hl.copy(want.P).add(side), R: _hr.copy(want.P).sub(side) }; }
    else T = { L: _hl.copy(want.L || want.R), R: _hr.copy(want.R || want.L) };
    if (!T) return;
    if (want.pat) {                                                      // alternating pats / hammer blows: each hand presses in along `dir` in turn
      const pt = want.pat, a = pt.amp ?? 0.05;
      T.L.x += pt.dir.x * a * (0.5 + 0.5 * Math.sin(this.t * pt.rate)); T.L.z += pt.dir.z * a * (0.5 + 0.5 * Math.sin(this.t * pt.rate)); T.L.y += (pt.lift ?? 0) * Math.sin(this.t * pt.rate);
      T.R.x += pt.dir.x * a * (0.5 + 0.5 * Math.sin(this.t * pt.rate + Math.PI)); T.R.z += pt.dir.z * a * (0.5 + 0.5 * Math.sin(this.t * pt.rate + Math.PI)); T.R.y += (pt.lift ?? 0) * Math.sin(this.t * pt.rate + Math.PI);
    }
    // lean the chest toward the work (undone by the layering at the top of the next frame)
    const pc = this.pitchBones.find((p) => p.b === this.bones.chest);
    if (pc && want.lean) { const ang = want.lean * this._reachK; pc.b.rotateOnAxis(pc.ax.v, ang); this._applied.push({ b: pc.b, v: pc.ax.v, ang }); this.root.updateWorldMatrix(true, true); }
    for (const arm of this.arms) solveArm(arm, arm.side === 'L' ? T.L : T.R, this._reachK, this.root);
  }

  setSkates(on) {
    this.skatesOn = on;
    if (on && !this.skateMeshes) {
      this.skateMeshes = [];
      for (const bn of ['footl', 'footr']) {
        const bone = this.model.getObjectByName(bn); if (!bone) continue;
        const g = new THREE.Group();
        const boot = rbox(0.3, 0.18, 0.26, '#39404f', { r: 0.04 }); boot.position.y = 0.1; g.add(boot);
        const blade = rbox(0.34, 0.05, 0.07, '#d7dde8', { r: 0.012, material: new THREE.MeshStandardMaterial({ color: '#e8edf5', roughness: 0.35, metalness: 0.6 }) }); blade.position.y = -0.04; g.add(blade);
        bone.add(g); this.skateMeshes.push(g);
        const footWorld = bone.getWorldPosition(_v3a).clone(); footWorld.y = 0.05;
        g.position.copy(bone.worldToLocal(footWorld)); g.scale.setScalar(1);
      }
    } else if (!on && this.skateMeshes) { for (const g of this.skateMeshes) g.parent?.remove(g); this.skateMeshes = null; }
  }

  update(dt) {
    this.t += dt;
    if (this.moving) this.walkPhase += dt * this.speed * 8.5;
    if (this.squash > 0) this.squash = Math.max(0, this.squash - dt * 3.5);
    const sq = Math.sin(this.squash * Math.PI) * 0.18;
    this.root.scale.set(this.baseScale * (1 + sq * 0.6), this.baseScale * (1 - sq), this.baseScale * (1 + sq * 0.6));
    const p = this.root.position;
    if (this._last && dt > 0) { const inst = Math.hypot(p.x - this._last.x, p.z - this._last.z) / dt; this.vel += (Math.min(inst, 6) - this.vel) * Math.min(1, dt * 8); }
    this._last = { x: p.x, z: p.z };

    if (_outlineMat && this.brain?.w) { const n = this.brain.w.env.night, th = this.brain.w.theme; if (th.outlineColor) _outlineMat.color.set(th.outlineColor); else _outlineMat.color.lerpColors(OUT_DAY, OUT_NIGHT, Math.min(1, Math.max(0, (n - 0.25) / 0.5))); _outlineMat.opacity = (0.88 - 0.2 * n) * (th.outlineMul ?? 1); }
    if (this.shadowBlob && this.brain?.w?.theme.blobMul) this.shadowBlob.material.opacity = Math.min(1, 0.6 * this.brain.w.theme.blobMul);
    const reacting = this.brain?.state === 'react';
    const lastWp = this.brain?.wps?.length ? this.brain.wps[this.brain.wps.length - 1] : null;
    const groundY = this.brain?.w?.groundY ? this.brain.w.groundY(p.x, p.z) : 0;
    const seatedOnBench = this.brain?.state === 'perform' && lastWp?.y != null && lastWp.y > groundY + 0.15;
    const scaleW = this.model.scale.x * this.baseScale;
    const nomWalk = this.stride?.walk ? this.stride.walk * scaleW : null, nomRun = this.stride?.run ? this.stride.run * scaleW : null;
    const { target, rate, fade, walking } = selectKayKitClip({
      pose: this.pose, moving: this.moving, vel: this.vel, hidden: this.hidden, reacting,
      brainState: this.brain?.state || 'idle', seatedOnBench, skatesOn: !!this.skatesOn,
      item: this.item, carryMode: !!this.carryMode, nomWalk, nomRun, t: this.t, lph: this._lph,
      taskId: this.brain?.task?.id || null,
    });
    this.mixer.timeScale = rate * (this.kid ? 1.08 : 1);
    this.crossTo(target, fade);
    // Align Sit_Chair_Idle (and sit-down/stand-up transitions) hips onto bench seats so knees clear the front lip and feet hang down below the bench top.
    const onRaisedSeat = (target === 'Sit_Chair_Idle' || target === 'Sit_Chair_Down' || target === 'Sit_Chair_StandUp') && (seatedOnBench || p.y > groundY + 0.15);
    const rigK = 1 - Math.exp(-10 * Math.max(0.01, dt));
    this.j.rig.position.y += ((onRaisedSeat ? -0.21 : 0) - this.j.rig.position.y) * rigK;
    this.j.rig.position.z += ((onRaisedSeat ? 0.17 : 0) - this.j.rig.position.z) * rigK;
    // head look-at (and look-up) layered on top of the clip
    const head = this.bones.head;
    for (let i = this._applied.length - 1; i >= 0; i--) { const a = this._applied[i]; a.b.rotateOnAxis(a.v, -a.ang); }
    this._applied.length = 0;
    if (head) head.rotateY(-this._appliedHead);
    this.mixer.update(dt);
    this._updateHatFit(dt);
    const want = this.lookYaw != null ? clamp(wrapAngle(this.lookYaw - this.root.rotation.y), -1.2, 1.2) : 0;
    this.lookOff += (want - this.lookOff) * Math.min(1, dt * 7);
    this._appliedHead = this.lookOff * 0.6;
    if (head) head.rotateY(this._appliedHead);
    // a living idle layered over the clip: breathing in the chest, a slow weight shift through the hips, a lean into the wind
    for (let i = this._life.length - 1; i >= 0; i--) { const a = this._life[i]; a.b.rotateOnAxis(a.v, -a.ang); }
    this._life.length = 0;
    if (LIFE_ON && !walking && !reacting && !this.hidden && !/^(Sit|Lie)/.test(this.cur || '')) {
      const e = this.brain?.w?.env, ph = this._lph, wind = Math.min(1, e?.wind ?? 0), dir = e?.windDir ?? 1;
      const add = (b, v, ang) => { if (b && Math.abs(ang) > 1e-5) { b.rotateOnAxis(v, ang); this._life.push({ b, v, ang }); } };
      const pc = this.pitchBones.find((p) => p.b === this.bones.chest);
      if (pc) add(pc.b, pc.ax.v, Math.sin(this.t * 1.75 + ph) * 0.018);                                      // breath
      add(this.bones.hip, _Z, Math.sin(this.t * 0.52 + ph * 1.3) * 0.032 + dir * wind * 0.05);              // shifts weight; leans downwind into a gust
      add(this.bones.hip, _Y, Math.sin(this.t * 0.31 + ph * 0.7) * 0.04);                                   // a slow turn of the hips
    } else if (LIFE_ON && this.pose === 'skate' && walking && !reacting && !this.hidden) {
      const b = this.bones.hip;
      if (b) { const ang = Math.sin(this.t * 2.4 + this._lph) * 0.09; b.rotateOnAxis(_Z, ang); this._life.push({ b, v: _Z, ang }); }
    }
    this.pitchOff += ((this.lookPitch || 0) - this.pitchOff) * Math.min(1, dt * 9);
    if (Math.abs(this.pitchOff) > 0.002) for (const pb of this.pitchBones) { const ang = this.pitchOff * pb.k; pb.b.rotateOnAxis(pb.ax.v, ang); this._applied.push({ b: pb.b, v: pb.ax.v, ang }); }
    this._applyReach(dt);                                                  // hands onto the work / the carried thing (after every layer that moves the torso)
    this._updateCarry(dt);
    this._tickItemAnim(dt);
    const h = this.hat;
    if (h && h.chase) {
      if (this.hatLost) { const lc = h.chase; lc.t += dt; const lp = h.parent.worldToLocal(this.j.head.localToWorld(new THREE.Vector3())); h.position.lerp(lp, 1 - Math.exp(-4.2 * dt)); if (h.position.distanceTo(lp) < 0.06) this.restoreHat(); } else h.chase = null;
    }
  }

  crossTo(name, fade) {
    if (this.cur === name) return;
    const next = this.actions.get(name);
    if (!next) {                                                     // any pose the pack doesn't author degrades to the idle
      const fb = this.actions.get('Idle');
      if (!fb || this.cur === 'Idle') return;
      this.cur = name; this.crossTo('Idle', fade); return;
    }
    if (!this.cur) { next.reset().play(); next.time = Math.random() * next.getClip().duration; this.cur = name; return; }
    next.reset().fadeIn(fade).play();
    if (!ONCE.has(name)) next.setLoop(THREE.LoopRepeat, Infinity);
    if (name === 'Idle' || name === 'Sit_Chair_Idle' || name === 'Sit_Floor_Idle') { next.time = Math.random() * next.getClip().duration * 0.5; }   // (2200 is LoopOnce: after one pass the action disabled itself and the body dropped to the bind pose - the T-pose)
    this.actions.get(this.cur)?.fadeOut(fade);
    this.cur = name;
  }
}

function headBox(model, headBone) {
  if (!headBone) return null;
  model.updateWorldMatrix(true, false);
  model.updateMatrixWorld(true); // updates SkinnedMesh.bindMatrixInverse for every skinned child before getVertexPosition()
  const box = new THREE.Box3(), v = new THREE.Vector3();
  model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.visible || o.userData.outline) return;   // a hidden helmet (or an outline shell) must not size the hat
    const idx = o.skeleton.bones.indexOf(headBone); if (idx < 0) return;
    o.skeleton.update();                                                // ensure boneMatrices match live bone world matrices even before first WebGL render
    const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    for (let i = 0; i < si.count; i++) {
      let wgt = 0; for (let k = 0; k < 4; k++) if (si.getComponent(i, k) === idx) wgt += sw.getComponent(i, k);
      if (wgt < 0.7) continue;
      o.getVertexPosition(i, v); o.localToWorld(v); box.expandByPoint(v);
    }
  });
  return box.min.x !== Infinity ? box : null;
}
