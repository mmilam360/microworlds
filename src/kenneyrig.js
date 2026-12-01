// Real-rig characters: Kenney "Mini Characters" (CC0, kenney.nl) instead of the procedural toy bodies.
// One shared 7-bone skeleton, 32 embedded clips per GLB (idle, walk, sprint, crouch, sit, pick-up, holding-*,
// interact-*, attack-*, emote-*), so NPC motion is authored animation with proper crossfades - not damping.
// Opt-in via ?rig=kenney; the procedural characters stay the default until this is judged better.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/examples/jsm/loaders/GLTFLoader.js';
import { clone as skeletonClone } from '../vendor/three/examples/jsm/utils/SkeletonUtils.js';
import { Character } from './characters.js';
import { blobShadow, ball, cyl, cone, clamp } from './shapes.js';

// which mini plays which villager (kids are the same models, scaled down)
export const KENNEY_CAST = {
  Mara: 'female-a', Kai: 'male-b', Nana: 'female-e', Pip: 'female-b', Juno: 'male-c', Suki: 'female-c', Rudi: 'male-f', Bram: 'male-e',
};

const REGISTRY = new Map(); // cast name -> { scene, clips, height }

export const rigReady = (name) => REGISTRY.has(name);

export async function preloadRigs(names = Object.keys(KENNEY_CAST)) {
  const loader = new GLTFLoader();
  await Promise.all(names.map(async (name) => {
    const file = KENNEY_CAST[name]; if (!file) return;
    const gltf = await new Promise((res, rej) => loader.load(`./vendor/kenney/cast/${file}.glb`, res, undefined, rej));
    gltf.scene.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(gltf.scene);
    REGISTRY.set(name, { scene: gltf.scene, clips: gltf.animations, height: box.max.y - box.min.y, centerZ: (box.min.z + box.max.z) / 2 });
  }));
}

// continuous ("loop") clips our task poses map to
const LOOP = { wander: 'idle', arrive: 'walk', leave: 'walk', sleep: 'sit', inside: 'sit', sit: 'sit', cocoa: 'sit', fish: 'sit', read: 'sit', sunbathe: 'sit', snowAngel: 'sit', sandcastle: 'crouch', skipStone: 'crouch', coconut: 'crouch', snowman: 'crouch', skate: 'walk', idle: 'idle' };
// one-shot gesture clips for reactions and small actions
const GESTURE = { wave: 'emote-yes', waveBack: 'emote-yes', cheer: 'emote-yes', dance: 'emote-yes', stretch: 'emote-yes', hop: 'emote-yes', hop1: 'emote-yes', shrug: 'emote-no', cmdIdle: 'emote-yes', poke: 'interact-left', adjustHat: 'interact-right', hand2head: 'interact-right', warm: 'interact-right', decorate: 'interact-left', drink: 'interact-right', reach: 'interact-right', toss: 'interact-right', blowHands: 'pick-up', tie: 'pick-up', yawn: 'pick-up', scratch: 'interact-left', watch: 'interact-left', fan: 'interact-left', checkWatch: 'interact-left', stubToe: 'pick-up', bow: 'pick-up', throw: 'attack-melee-right', crouch: 'crouch', shield: 'crouch', splat: 'crouch', stumble: 'crouch', fall: 'sit', dragged: 'sit', quake: 'crouch', sneeze: 'crouch', trip: 'crouch', talk: 'idle', look: 'idle', lookUp: 'idle', chat: 'idle', snowball: 'idle' };
const ONESHOT = new Set(['pick-up', 'interact-right', 'interact-left', 'emote-yes', 'emote-no', 'attack-melee-right']);

export class KenneyCharacter extends Character {
  _build() {
    const { spec, j } = this;
    const src = REGISTRY.get(spec.name);
    const rig = new THREE.Group(); this.root.add(rig); j.rig = rig;
    this.root.add(this.shadowBlob = blobShadow(0.95, 0.6));
    this.hitMesh = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.45, 4, 8), new THREE.MeshBasicMaterial({ visible: false }));
    this.hitMesh.position.y = 0.55; this.hitMesh.userData.character = this; this.root.add(this.hitMesh);
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.42, 36), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.02; this.ring.visible = false; this.root.add(this.ring);
    this.bubble = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
    this.bubble.scale.set(0.42, 0.42, 1); this.bubble.position.y = 1.4; this.bubble.visible = false; this.bubble.renderOrder = 10; this.root.add(this.bubble);
    this.j.legA = this.j.legB = new THREE.Group(); // procedural-rig compat: never animated here
    if (!src) throw new Error(`kenneyrig: preload missing for ${spec.name}`);
    this.model = skeletonClone(src.scene);
    this.model.scale.setScalar(1.05 / src.height); // normalise to ~1.05 units, root scale k applies on top
    rig.add(this.model);
    this.baseScale = spec.kid ? 1.12 : 1.5;
    this.root.scale.setScalar(this.baseScale);
    // head look + item grips
    j.head = this.model.getObjectByName('head') || this.model;
    for (const [key, side] of [['handA', -1], ['handB', 1]]) {
      const bone = this.model.getObjectByName(side < 0 ? 'arm-left' : 'arm-right');
      const grip = new THREE.Group(); grip.position.set(side * 0.14, -0.5, 0.1); (bone || this.model).add(grip); j[key] = grip;
    }
    const front = new THREE.Group(); front.position.set(0, 0.6, 0.3); (this.model.getObjectByName('torso') || this.model).add(front); j.front = front;
    this.mixer = new THREE.AnimationMixer(this.model);
    this.actions = new Map();
    for (const clip of src.clips) this.actions.set(clip, this.mixer.clipAction(clip));
    this.cur = null; this.one = null; this.oneT = 0; this.aimYaw = 0;
    this._hat();
  }

  _hat() {
    const hat = this.outfit.hat; if (!hat) return;
    const g = new THREE.Group(); this.hat = g; this.hatHome = { p: g.position.clone(), s: g.scale.clone() };
    const h = this.j.head; h.add(g);
    // Fit the hat to THIS head: the minis come with their own painted heads, so a fixed-size hat swallows some of them.
    this.model.updateWorldMatrix(true, true);
    const natural = new THREE.Box3().setFromObject(g); // the hat at scale 1
    const natW = Math.max(0.2, natural.max.x - natural.min.x);
    const headBox = new THREE.Box3().setFromObject(h);
    const headW = headBox.max.x - headBox.min.x, headH = headBox.max.y - headBox.min.y;
    g.scale.setScalar((headW * 1.05) / natW);
    const kind = hat.type;
    if (kind === 'beanie') {
      const dome = ball(0.235, hat.color); dome.scale.set(1, 0.85, 1); dome.position.set(0, 0.08, -0.01); g.add(dome);
      const cuff = cyl(0.236, 0.236, 0.07, hat.cuff || '#fffaf0', 24); g.add(cuff);
      const pom = ball(0.065, hat.cuff || '#fffaf0'); pom.position.y = 0.3; g.add(pom);
      g.position.y = headH * 0.34;
    } else if (kind === 'santa') {
      const body = cone(0.23, 0.42, hat.color, 20); body.position.set(0, 0.16, -0.04); body.rotation.x = -0.25; g.add(body);
      const trim = cyl(0.235, 0.235, 0.07, '#fffaf0', 24); g.add(trim);
      const pom = ball(0.06, '#fffaf0'); pom.position.set(0, 0.38, -0.13); g.add(pom);
      g.position.y = headH * 0.26;
    } else if (kind === 'straw' || kind === 'sun') {
      const brim = cyl(0.36, 0.36, 0.035, hat.color, 28); brim.position.y = 0.15; g.add(brim);
      const dome = ball(0.2, hat.color); dome.scale.set(1, 0.7, 1); dome.position.y = 0.17; g.add(dome);
      const band = cyl(0.205, 0.205, 0.05, hat.band || '#ef6a5a', 24); band.position.y = 0.18; g.add(band);
      g.position.y = headH * 0.4;
    }
  }

  update(dt) {
    this.t += dt;
    if (this.moving) this.walkPhase += dt * this.speed * 8.5;
    if (this.squash > 0) this.squash = Math.max(0, this.squash - dt * 3.5);
    const sq = Math.sin(this.squash * Math.PI) * 0.18;
    this.root.scale.set(this.baseScale * (1 + sq * 0.6), this.baseScale * (1 - sq), this.baseScale * (1 + sq * 0.6));
    if (this.bubble.visible) {
      this._sayT += dt;
      const f = this._sayT / this._sayDur;
      this.bubble.material.opacity = f < 0.1 ? f / 0.1 : f > 0.8 ? Math.max(0, (1 - f) / 0.2) : 1;
      this.bubble.position.y = 1.4 + Math.sin(this._sayT * 5) * 0.025;
      if (f >= 1) this.bubble.visible = false;
    }
    // head yaw toward whoever/whatever they are looking at
    if (this.j.head) {
      const yawT = this.lookYaw != null ? clamp(this.lookYaw - this.root.rotation.y, -1.1, 1.1) : 0;
      this.j.head.rotation.y += (yawT - this.j.head.rotation.y) * Math.min(1, dt * 9);
    }
    if (!this.mixer) return;
    const moving = this.moving && (this.hidden === false);
    let target;
    if (this.one) {
      target = this.one;
      this.oneT += dt;
      const a = this.actions.get(this.one), dur = a ? a.getClip().duration : 1;
      if (this.oneT > dur - 0.1) this.one = null;
    } else {
      target = this.moving ? (this.speed > 1.25 ? 'sprint' : 'walk')
        : this.item ? 'holding-both'
          : (GESTURE[this.pose] && GESTURE[this.pose] !== 'idle' ? GESTURE[this.pose] : LOOP[this.pose] || 'idle');
    }
    this.crossTo(target, this.moving ? 0.14 : 0.2);
    this.mixer.update(dt);
  }

  /** Play the gesture version of a pose right now (a one-shot that returns to the loop by itself). */
  gesture(name) {
    const clip = GESTURE[name];
    if (clip && ONESHOT.has(clip)) { this.one = clip; this.oneT = 0; return true; }
    return false;
  }

  crossTo(name, fade) {
    if (this.cur === name) return;
    const next = this.actions.get(name); if (!next) { this.cur = name; return; }
    next.reset().fadeIn(fade).play();
    const prev = this.actions.get(this.cur);
    if (prev && prev !== next) prev.fadeOut(fade);
    this.cur = name;
  }
}
