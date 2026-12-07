// Procedural chibi characters in the soft-isometric style. Everything is built from
// rounded primitives and animated by damping joint rotations toward per-pose
// targets, so any pose can follow any other without authored transitions.
//
// Art-swap seam: Character only needs `root` (THREE.Group, facing +Z) plus the joint
// groups in `this.j`. A glTF rig exposing the same joint names can replace buildBody().
import * as THREE from 'three';
import { rbox, ball, capsule, cyl, cone, pivot, mat, blobShadow, damp, wrapAngle, clamp } from './shapes.js';

export const CAST = [
  { name: 'Mara', kid: false, skin: '#f0c4a0', hair: '#4a2f22', hairStyle: 'long' },
  { name: 'Kai',  kid: false, skin: '#c98f66', hair: '#1f1a1a', hairStyle: 'short' },
  { name: 'Nana', kid: false, skin: '#f6d3b6', hair: '#d8d8df', hairStyle: 'bun' },
  { name: 'Pip',  kid: true,  skin: '#e9b48c', hair: '#8a4b2a', hairStyle: 'short' },
  { name: 'Juno', kid: true,  skin: '#8d5a3b', hair: '#14100f', hairStyle: 'bun' },
  { name: 'Suki', kid: true,  skin: '#f2cfae', hair: '#26201f', hairStyle: 'long' },
  { name: 'Rudi', kid: false, skin: '#7c4a2d', hair: '#171210', hairStyle: 'short' },
  { name: 'Bram', kid: false, skin: '#e6b08a', hair: '#6b3d21', hairStyle: 'bun' },
  { name: 'Otto', kid: false, skin: '#d9a06b', hair: '#3a2a1a', hairStyle: 'short' },
  { name: 'Vera', kid: false, skin: '#f4cba2', hair: '#5b3a1f', hairStyle: 'long' },
  { name: 'Milo', kid: true,  skin: '#c98850', hair: '#221712', hairStyle: 'short' },
  { name: 'Ivy',  kid: true,  skin: '#f0c096', hair: '#7a4522', hairStyle: 'long' },
];

export class Character {
  constructor(spec, outfit) {
    this.spec = spec; this.name = spec.name; this.kid = spec.kid; this.outfit = outfit;
    this.root = new THREE.Group(); this.root.userData.character = this;
    this.j = {};
    this._build();
    this.pose = 'idle'; this.moving = false; this.speed = spec.kid ? 1.15 : 0.95;
    this.walkPhase = Math.random() * 6; this.t = Math.random() * 20; this.pt = 0;
    this.lookYaw = null; this.item = null; this._stowing = [];
    this.dragged = false; this.selected = false; this.hidden = false;
    this.squash = 0; this.hop = 0;
    this._sayT = 0; this._sayDur = 0;
  }

  _build() {
    const { spec, outfit, j } = this;
    const k = spec.kid ? 1.12 : 1.5;
    const rig = pivot(); this.root.add(rig); j.rig = rig;
    this.root.add(this.shadowBlob = blobShadow(0.95, 0.6));

    for (const sx of [-1, 1]) {
      const hip = pivot(sx * 0.075, 0.27, 0);
      const leg = rbox(0.11, 0.27, 0.11, outfit.bottom, { r: 0.045 }); leg.position.y = -0.135; hip.add(leg);
      const shoe = rbox(0.125, 0.07, 0.17, outfit.shoe || '#f4f1ea', { r: 0.03 }); shoe.position.set(0, -0.25, 0.025); hip.add(shoe);
      rig.add(hip); j[sx < 0 ? 'legA' : 'legB'] = hip;
    }
    const torso = rbox(0.31, 0.3, 0.21, outfit.top, { r: 0.1 }); torso.position.y = 0.41; rig.add(torso);
    if (outfit.coat) { const hem = rbox(0.33, 0.1, 0.23, outfit.coat, { r: 0.045 }); hem.position.y = 0.3; rig.add(hem); }
    const sleeve = outfit.sleeve || outfit.top;
    for (const sx of [-1, 1]) {
      const sh = pivot(sx * 0.2, 0.53, 0);
      const arm = capsule(0.052, 0.15, sleeve); arm.position.y = -0.12; sh.add(arm);
      const hand = ball(0.058, spec.skin); hand.position.y = -0.255; sh.add(hand);
      rig.add(sh); j[sx < 0 ? 'armA' : 'armB'] = sh;
    }
    j.handA = pivot(0, -0.27, 0.02); j.armA.add(j.handA);
    j.handB = pivot(0, -0.27, 0.02); j.armB.add(j.handB);

    j.front = pivot(0, 0.42, 0.3); rig.add(j.front); // chest-height point for two-handed items (snowball, ball, book, gift)
    const head = pivot(0, 0.575, 0); rig.add(head); j.head = head;
    const face = ball(0.215, spec.skin); face.scale.set(1, 0.96, 1); face.position.y = 0.19; head.add(face);
    for (const sx of [-1, 1]) {
      const eye = ball(0.03, '#2a2230', { ws: 12, hs: 10 }); eye.position.set(sx * 0.075, 0.2, 0.19); eye.castShadow = false; head.add(eye);
      const cheek = ball(0.04, '#f19a9a', { ws: 12, hs: 8 }); cheek.scale.set(1, 0.6, 0.4); cheek.position.set(sx * 0.125, 0.145, 0.178); cheek.castShadow = false; head.add(cheek);
    }
    // hair
    const hc = spec.hair;
    if (spec.hairStyle !== 'none') {
      const cap = ball(0.228, hc); cap.scale.set(1, 0.92, 1); cap.position.set(0, 0.215, -0.04); head.add(cap);
      if (spec.hairStyle === 'bun') { const bun = ball(0.085, hc); bun.position.set(0, 0.43, -0.04); head.add(bun); }
      if (spec.hairStyle === 'long') { const back = rbox(0.34, 0.3, 0.12, hc, { r: 0.07 }); back.position.set(0, 0.11, -0.16); head.add(back); }
    }
    // hat
    const hat = outfit.hat;
    if (hat) {
      const g = pivot(0, 0.19, 0); head.add(g); this.hat = g; this.hatHome = { p: g.position.clone(), s: g.scale.clone() };
      if (hat.type === 'beanie') {
        const dome = ball(0.235, hat.color); dome.scale.set(1, 0.85, 1); dome.position.set(0, 0.1, -0.015); dome.userData.hatPrimary = true; g.add(dome);
        const cuff = cyl(0.236, 0.236, 0.07, hat.cuff || '#fffaf0', 24); cuff.position.set(0, 0.0, -0.012); g.add(cuff);
        const pom = ball(0.065, hat.cuff || '#fffaf0'); pom.position.set(0, 0.31, -0.015); g.add(pom);
      } else if (hat.type === 'santa') {
        const body = cone(0.23, 0.42, hat.color, 20); body.position.set(0, 0.2, -0.04); body.rotation.x = -0.25; body.userData.hatPrimary = true; g.add(body);
        const trim = cyl(0.235, 0.235, 0.07, '#fffaf0', 24); trim.position.set(0, -0.005, -0.012); g.add(trim);
        const pom = ball(0.06, '#fffaf0'); pom.position.set(0, 0.42, -0.14); g.add(pom);
      }
    }
    if (outfit.scarf) {
      const sc = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.052, 12, 28), mat(outfit.scarf)); sc.rotation.x = Math.PI / 2; sc.position.y = 0.01; sc.castShadow = true; sc.userData.scarfPart = true; head.add(sc);
      const tail = rbox(0.07, 0.2, 0.04, outfit.scarf, { r: 0.02 }); tail.position.set(0.07, -0.1, 0.13); tail.rotation.z = 0.12; tail.userData.scarfPart = true; head.add(tail);
    }
    // click/drag collider (invisible but raycastable)
    const hit = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.45, 4, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.45; hit.userData.character = this; this.root.add(hit); this.hitMesh = hit;
    // selection ring
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.42, 36), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.02; this.ring.visible = false; this.root.add(this.ring);
    this.root.scale.setScalar(k); this.baseScale = k;
    head.scale.setScalar(spec.kid ? 1.14 : 1);
  }

  /** A natural walking speed (world units / s) for this body. The animated rig overrides it with its measured stride. */
  pace() { return (this.kid ? 1.05 : 0.92) * this.baseScale * 0.85; }
  /** Bare-foot stub: the procedural fallback rig has no skate boots; KayKitCharacter dresses the feet. */
  setSkates(on) { this.skatesOn = on; }
  /** Hands onto the work (the animated rigs solve their arms onto the point; this procedural rig ignores it). */
  reachAt() {}
  reachClear() {}
  /** Refresh daily outfit colours in place on midnight rollover without rebuilding geometry, moving the character, or mutating shared cached materials. */
  applyOutfit(outfit) {
    if (!outfit) return;
    this.outfit = outfit;
    if (this.hat && outfit.hat?.color) {
      const nextHatMat = mat(outfit.hat.color);
      this.hat.traverse((o) => { if (o.isMesh && o.userData.hatPrimary) o.material = nextHatMat; });
    }
    if (outfit.scarf && this.j?.head) {
      const nextScarfMat = mat(outfit.scarf);
      this.j.head.traverse((o) => { if (o.isMesh && o.userData.scarfPart) o.material = nextScarfMat; });
    }
  }
  get x() { return this.root.position.x; }
  get z() { return this.root.position.z; }

  _stowPrev(prev, opts = {}) {
    if (!prev) return;
    delete prev.userData.pop; delete prev.userData.glide;
    // Immediate removal when hidden, explicitly instant, or owned by a happening that manages its own disposal
    if (opts.instant || this.hidden || !this.root.visible || !this.root.parent || prev.userData._hapProp) {
      prev.parent?.remove(prev);
      return;
    }
    const worldPos = new THREE.Vector3();
    prev.getWorldPosition(worldPos);
    const baseScale = prev.scale.clone();
    if (opts.toWorld) {
      const dst = opts.toWorld.isVector3 ? opts.toWorld.clone() : new THREE.Vector3(opts.toWorld.x, opts.toWorld.y ?? 0.12, opts.toWorld.z);
      this.root.parent.attach(prev);
      this._stowing.push({ mesh: prev, t: 0, dur: opts.dur ?? 0.28, from: prev.position.clone(), to: dst, baseScale: prev.scale.clone(), endScale: 0.25 });
    } else {
      // Smoothly stow toward hip/coat pocket instead of vanishing in 1 frame
      this.root.attach(prev);
      const hip = new THREE.Vector3(0.14, 0.36, 0.04);
      this._stowing.push({ mesh: prev, t: 0, dur: opts.dur ?? 0.24, from: prev.position.clone(), to: hip, baseScale: prev.scale.clone(), endScale: 0.12 });
    }
  }

  _tickItemAnim(dt) {
    // Active held-item pickup / draw glide (world pickup -> hand, or hip pocket -> hand)
    const it = this.item;
    const gl = it?.userData?.glide;
    if (gl) {
      gl.t += dt;
      const u = Math.min(1, gl.t / gl.dur), e = u * u * (3 - 2 * u);
      it.position.lerpVectors(gl.from, gl.to, e);
      const s = gl.fromScale + (1 - gl.fromScale) * e;
      it.scale.copy(gl.baseScale).multiplyScalar(s);
      if (u >= 1) { it.position.copy(gl.to); it.scale.copy(gl.baseScale); delete it.userData.glide; }
    }
    for (const m of [this.item, this.hat]) {
      const pop = m?.userData?.pop;
      if (pop) { pop.t += dt; const u = Math.min(1, pop.t / pop.dur), e = 1 - Math.pow(1 - u, 3); m.scale.copy(pop.base).multiplyScalar(0.55 + 0.45 * e); if (u >= 1) { m.scale.copy(pop.base); delete m.userData.pop; } }
    }
    // Short-lived stowing / put-down transitions (this.item is already null)
    if (this._stowing?.length) {
      for (let i = this._stowing.length - 1; i >= 0; i--) {
        const st = this._stowing[i];
        if (!st.mesh.parent) { this._stowing.splice(i, 1); continue; }
        st.t += dt;
        const u = Math.min(1, st.t / st.dur), e = u * u * (3 - 2 * u);
        st.mesh.position.lerpVectors(st.from, st.to, e);
        const s = 1 + (st.endScale - 1) * e;
        st.mesh.scale.copy(st.baseScale).multiplyScalar(Math.max(0.05, s));
        if (u >= 1) { st.mesh.parent?.remove(st.mesh); this._stowing.splice(i, 1); }
      }
    }
  }

  holdItem(mesh, hand = 'A', opts = {}) {
    if (hand === 'both') hand = 'front';
    const prev = this.item;
    this.item = mesh || null;
    if (!mesh && this.carryMode) this.carryMode = false;
    if (prev && prev !== mesh) this._stowPrev(prev, opts);
    if (mesh) {
      const grip = hand === 'front' ? this.j.front : hand === 'A' ? this.j.handA : this.j.handB;
      const toPos = mesh.position.clone(), baseScale = mesh.scale.clone();
      grip.add(mesh);
      if (opts.instant || this.hidden || !this.root.visible) {
        mesh.position.copy(toPos); mesh.scale.copy(baseScale);
      } else if (opts.fromWorld) {
        const fw = opts.fromWorld.isVector3 ? opts.fromWorld.clone() : new THREE.Vector3(opts.fromWorld.x, opts.fromWorld.y ?? 0.2, opts.fromWorld.z);
        grip.updateWorldMatrix(true, false);
        const fromLocal = grip.worldToLocal(fw.clone());
        if (fromLocal.length() > 1.6) fromLocal.setLength(1.6);
        mesh.position.copy(fromLocal);
        mesh.userData.glide = { t: 0, dur: opts.dur ?? 0.34, from: fromLocal, to: toPos, baseScale, fromScale: 0.92 };
        this.reachAt?.(fw, { lean: 0.25 });
      } else {
        const fromLocal = toPos.clone().add(new THREE.Vector3(hand === 'B' ? -0.08 : 0.08, -0.22, -0.10));
        mesh.position.copy(fromLocal);
        mesh.scale.copy(baseScale).multiplyScalar(0.22);
        mesh.userData.glide = { t: 0, dur: opts.dur ?? 0.28, from: fromLocal, to: toPos, baseScale, fromScale: 0.22 };
      }
    }
  }
  /** No floating speech/emote icons: the world must read as real little people, so feelings show in body language only. */
  say() {}
  /** The hat leaves the head and becomes a free object in the world (returned so the caller can fling it). */
  loseHat() {
    if (!this.hat || this.hatLost) return null;
    this.hatLost = true; this.hat.chase = null; this.root.parent.attach(this.hat); return this.hat; // attach() keeps its world scale and position
  }
  /** Pick the hat up into a fist (it slides the last bit into the grip). */
  grabHat(hand = 'A') {
    if (!this.hat || !this.hatLost || this.hat.chase) return false;
    const h = this.hat, p = hand === 'A' ? this.j.handA : this.j.handB;
    const lp = p.worldToLocal(h.getWorldPosition(new THREE.Vector3())); lp.y += 0.3;
    p.add(h); h.position.copy(lp);
    h.scale.setScalar(1); h.rotation.set(0.5, 0, 0.18); // carried in the fist
    h.userData.pop = { t: 0, dur: 0.2, base: h.scale.clone() };
    this.hatGliding = false; return true;
  }
  /** Raise the hat from the hand onto the head: a smooth world-space glide, finished by a clean re-parent. */
  donHat(dur = 1.0) {
    if (!this.hat || !this.hatLost || this.hatFlying) return false;
    this.hat.chase = { t: 0, dur }; this.hatGliding = true; return true;
  }
  restoreHat() {
    const h = this.hat;
    if (!h || !this.hatLost) return;
    if (this.hatFlying) { this.hatRestoreOnLand = true; return; }
    h.chase = null; this.hatGliding = false; this.hatLost = false; this.j.head.add(h); h.position.copy(this.hatHome.p); h.rotation.set(0, 0, 0); h.scale.copy(this.hatHome.s);
  }
  setSelected(v) { this.selected = v; this.ring.visible = v; }
  lookAtYaw(worldYaw) { this.lookYaw = worldYaw; }

  // ---- pose targets -------------------------------------------------------------------
  _targets() {
    const t = this.t, ph = this.walkPhase, mv = this.moving ? 1 : 0;
    const s = Math.sin(ph), b = this.moving ? Math.abs(Math.sin(ph)) * 0.035 : Math.sin(t * 2) * 0.006;
    const T = { legA: mv * s * 0.75, legB: -mv * s * 0.75, armAx: -mv * s * 0.6, armAz: -0.1, armBx: mv * s * 0.6, armBz: 0.1,
      rigY: b, rigX: 0, rigZ: 0, headX: 0 };
    switch (this.pose) {
      case 'wave': T.armAx = 0; T.armAz = -2.5 + Math.sin(t * 11) * 0.35; T.headX = -0.05; break;
      case 'sit': T.legA = -1.5; T.legB = -1.5; T.rigY = -0.23; T.armAx = -0.5; T.armBx = -0.5; break;
      case 'fish': T.armAx = -1.0; T.armAz = -0.15; T.armBx = -0.7; T.armBz = 0.2; T.headX = 0.12; break;
      case 'warm': T.armAx = -1.25; T.armBx = -1.25; T.armAz = -0.3; T.armBz = 0.3; T.rigX = Math.sin(t * 30) * 0.01; break;
      case 'crouch': T.legA = -1.0; T.legB = -1.0; T.rigY = -0.13; T.rigX = 0.45; T.armAx = -1.1 + Math.sin(t * 6) * 0.25; T.armBx = -1.1 - Math.sin(t * 6) * 0.25; T.headX = 0.2; break;
      case 'sunbathe': T.rigX = -Math.PI / 2; T.rigY = 0.13; T.armAz = -0.3; T.armBz = 0.3; T.armAx = 0; T.armBx = 0; T.legA = 0; T.legB = 0; break;
      case 'dance': T.rigY = Math.abs(Math.sin(t * 8)) * 0.09; T.rigZ = Math.sin(t * 4) * 0.15; T.armAz = -2.1 + Math.sin(t * 8) * 0.55; T.armBz = 2.1 - Math.sin(t * 8) * 0.55; T.armAx = 0; T.armBx = 0; T.legA = Math.sin(t * 8) * 0.5; T.legB = -Math.sin(t * 8) * 0.5; break;
      case 'cheer': T.rigY = Math.abs(Math.sin(t * 9)) * 0.1; T.armAz = -2.7 + Math.sin(t * 14) * 0.2; T.armBz = 2.7 - Math.sin(t * 14) * 0.2; T.armAx = 0; T.armBx = 0; break;
      case 'carry': T.armAx = -1.3; T.armBx = -1.3; T.armAz = -0.15; T.armBz = 0.15; break;
      case 'stumble': T.rigZ = Math.sin(t * 18) * 0.28; T.rigX = Math.sin(t * 13) * 0.15; T.armAz = -1.3 + Math.sin(t * 20) * 0.8; T.armBz = 1.3 - Math.sin(t * 21) * 0.8; T.armAx = 0; T.armBx = 0; T.legA = Math.sin(t * 16) * 0.45; T.legB = -Math.sin(t * 16) * 0.45; break;
      case 'fall': T.rigZ = 1.45; T.rigY = 0.12; T.armAz = -1.2; T.armBz = 1.2; T.armAx = 0; T.armBx = 0; T.legA = 0.2; T.legB = -0.1; break;
      case 'dragged': T.armAz = -2.4 + Math.sin(t * 3) * 0.2; T.armBz = 2.4 - Math.sin(t * 3.4) * 0.2; T.armAx = 0; T.armBx = 0; T.legA = Math.sin(t * 5) * 0.3; T.legB = -Math.sin(t * 5.4) * 0.3; T.rigZ = Math.sin(t * 3) * 0.1; break;
      case 'bow': T.rigX = 0.9; T.armAx = 0.2; T.armBx = 0.2; break;
      case 'skate': T.legA = 0.5; T.legB = -0.5; T.rigX = 0.22; T.armAz = -1.0; T.armBz = 1.0; T.armAx = 0; T.armBx = 0; break;
      case 'cocoa': T.legA = -1.5; T.legB = -1.5; T.rigY = -0.23; T.armAx = -1.55; T.armAz = -0.15; T.armBx = -0.6; T.headX = 0.1; break;
      case 'decorate': T.armAz = -2.3 + Math.sin(t * 2.2) * 0.2; T.armBz = 2.3 - Math.sin(t * 2.6 + 1) * 0.25; T.armAx = 0; T.armBx = 0; T.headX = -0.2; break;
      case 'shield': T.rigX = 0.2; T.armAx = -1.55; T.armAz = -0.35; T.armBx = -0.4; T.headX = 0.25; break;
      case 'hop': T.rigY = Math.abs(Math.sin(t * 12)) * 0.16; T.armAz = -1.6; T.armBz = 1.6; T.armAx = 0; T.armBx = 0; break;
      case 'look': T.headX = -0.1; break;
      case 'hand2head': T.armAx = -2.75 + Math.sin(t * 9) * 0.08; T.armAz = -0.35; T.headX = 0.04; break;
      case 'stretch': T.armAz = -2.85; T.armBz = 2.85; T.armAx = 0; T.armBx = 0; T.rigX = -0.22; T.headX = -0.32; T.rigY = 0.02; break;
      case 'yawn': T.armAx = -2.3; T.armAz = -0.2; T.headX = -0.38; break;
      case 'scratch': T.armAx = -2.8 + Math.sin(t * 15) * 0.14; T.armAz = -0.3; T.headX = 0.08; T.rigZ = 0.04; break;
      case 'watch': T.armAx = -1.6; T.armAz = 0.4; T.armBx = -0.3; T.headX = 0.38; break;
      case 'tie': T.legA = -1.15; T.legB = -0.3; T.rigY = -0.17; T.rigX = 0.85; T.armAx = -1.8; T.armBx = -1.6; T.headX = 0.2; break;
      case 'shiver': T.armAx = -1.2; T.armAz = 0.55; T.armBx = -1.2; T.armBz = -0.55; T.rigX = 0.08 + Math.sin(t * 38) * 0.02; T.rigZ = Math.sin(t * 33) * 0.035; T.headX = 0.1; break;
      case 'fan': T.armAx = -2.45 + Math.sin(t * 12) * 0.25; T.armAz = -0.25; T.headX = -0.12; break;
      case 'sneeze': { const p = this.pt; T.headX = p < 0.55 ? -0.55 * (p / 0.55) : 0.8; T.rigX = p < 0.55 ? -0.18 * (p / 0.55) : 0.4; T.armAx = p < 0.55 ? 0 : -2.2; break; }
      case 'stomp': T.legA = -0.9 * Math.max(0, Math.sin(t * 11)); T.legB = -0.9 * Math.max(0, -Math.sin(t * 11)); T.rigY = Math.abs(Math.sin(t * 11)) * 0.03; T.armAx = -1.1; T.armBx = -1.1; T.armAz = -0.4; T.armBz = 0.4; break;
      case 'blowHands': T.armAx = -1.95; T.armBx = -1.95; T.armAz = -0.15; T.armBz = 0.15; T.headX = 0.5; break;
      case 'trip': T.rigX = 0.75; T.armAz = -1.7; T.armBz = 1.7; T.armAx = -0.4; T.armBx = -0.4; T.legA = -0.9; T.legB = 0.8; break;
      case 'hop1': T.legA = 0.15; T.legB = 1.0; T.rigY = Math.abs(Math.sin(t * 9)) * 0.08; T.armAz = -1.1; T.armBz = 1.1; T.armAx = 0; T.armBx = 0; T.rigZ = Math.sin(t * 9) * 0.08; break;
      case 'throw': { const p = this.pt; T.armAx = p < 0.5 ? 0.5 + p * 1.6 : -2.3; T.armAz = -0.15; T.rigX = p < 0.5 ? -0.12 : 0.28; T.armBx = -0.7; T.legA = p < 0.5 ? 0.3 : -0.4; T.legB = p < 0.5 ? -0.3 : 0.4; break; }
      case 'reach': T.armAz = -2.95; T.armAx = 0; T.armBz = 2.6; T.armBx = 0; T.rigX = -0.12; T.headX = -0.5; T.rigY = 0.03; break;
      case 'drink': T.armAx = -2.45; T.armAz = -0.15; T.headX = -0.4; T.rigX = -0.08; break;
      case 'read': T.legA = -1.5; T.legB = -1.5; T.rigY = -0.23; T.armAx = -1.65; T.armBx = -1.65; T.armAz = -0.12; T.armBz = 0.12; T.headX = 0.5; break;
      case 'talk': T.armAx = -0.9 + Math.sin(t * 5.2) * 0.55; T.armBx = -0.5 + Math.sin(t * 4.3 + 1) * 0.55; T.armAz = -0.25; T.armBz = 0.25; T.headX = Math.sin(t * 3) * 0.09; T.rigZ = Math.sin(t * 2.2) * 0.04; break;
      case 'listen': T.headX = Math.max(0, Math.sin(t * 2.6)) * 0.12; T.rigZ = Math.sin(t * 1.1) * 0.02; break;
      case 'sitSled': T.legA = -1.5; T.legB = -1.5; T.rigY = -0.23; T.armAx = -0.7; T.armBx = -0.7; break;
      case 'roast': T.armAx = -1.1; T.armBx = -1.1; T.armAz = -0.15; T.armBz = 0.15; break;
      case 'toss': T.armAx = -1.9; T.armBx = -1.9; T.armAz = -0.12; T.armBz = 0.12; T.headX = -0.1; break;
      case 'splat': T.rigX = -0.32; T.headX = -0.4; T.armAz = -1.0; T.armBz = 1.0; T.armAx = 0; T.armBx = 0; T.rigZ = Math.sin(t * 22) * 0.1; break;
      case 'angel': T.rigX = -Math.PI / 2; T.rigY = 0.13; T.armAz = -1.25 - Math.sin(t * 5) * 0.9; T.armBz = 1.25 + Math.sin(t * 5) * 0.9; T.armAx = 0; T.armBx = 0; T.legA = Math.sin(t * 5) * 0.4; T.legB = -Math.sin(t * 5) * 0.4; break;
      case 'poke': T.rigX = 0.55; T.rigY = -0.08; T.legA = -0.6; T.legB = -0.6; T.armAx = -1.4; T.armBx = -0.3; T.headX = 0.3; break;
      case 'shrug': T.armAz = -0.9; T.armBz = 0.9; T.armAx = -0.3; T.armBx = -0.3; T.headX = -0.12; T.rigY = 0.02; break;
      default: break;
    }
    return T;
  }

  update(dt, camYaw) {
    this.t += dt;
    if (this.moving) this.walkPhase += dt * this.speed * (this.pose === 'skate' ? 0 : 8.5);
    const T = this._targets(), j = this.j, lam = this.moving ? 13 : 9.5;
    j.legA.rotation.x = damp(j.legA.rotation.x, T.legA, lam, dt);
    j.legB.rotation.x = damp(j.legB.rotation.x, T.legB, lam, dt);
    j.armA.rotation.x = damp(j.armA.rotation.x, T.armAx, lam, dt);
    j.armB.rotation.x = damp(j.armB.rotation.x, T.armBx, lam, dt);
    j.armA.rotation.z = damp(j.armA.rotation.z, T.armAz, lam, dt);
    j.armB.rotation.z = damp(j.armB.rotation.z, T.armBz, lam, dt);
    j.rig.position.y = damp(j.rig.position.y, T.rigY, 16, dt);
    j.rig.rotation.x = damp(j.rig.rotation.x, T.rigX, 9, dt);
    j.rig.rotation.z = damp(j.rig.rotation.z, T.rigZ, 10, dt);
    j.head.rotation.x = damp(j.head.rotation.x, T.headX, 10, dt);
    // head turn toward look target (relative to body heading), clamped
    let yawT = 0;
    if (this.lookYaw != null) yawT = clamp(wrapAngle(this.lookYaw - this.root.rotation.y), -1.1, 1.1);
    j.head.rotation.y = damp(j.head.rotation.y, yawT, 8, dt);
    // item lift/draw/stow & hat pop-in
    this._tickItemAnim(dt);
    // hat being put on: chase the head anchor in world space, re-parent only when it is already there
    const h = this.hat;
    if (h && h.chase) {
      if (this.hatLost) {
        const c = h.chase; c.t += dt;
        const lp = h.parent.worldToLocal(this.j.head.localToWorld(this.hatHome.p.clone()));
        const d = h.position.distanceTo(lp);
        h.position.lerp(lp, 1 - Math.exp(-4.2 * dt));
        h.quaternion.slerp(this.j.head.getWorldQuaternion(new THREE.Quaternion()).premultiply(h.parent.getWorldQuaternion(new THREE.Quaternion()).invert()));
        if ((c.t > c.dur && d < 0.22) || d < 0.045) { this.restoreHat(); }
      } else { h.chase = null; }
    }
    // landing squash
    if (this.squash > 0) { this.squash = Math.max(0, this.squash - dt * 3.5); }
    const sq = Math.sin(this.squash * Math.PI) * 0.18;
    this.root.scale.set(this.baseScale * (1 + sq * 0.6), this.baseScale * (1 - sq), this.baseScale * (1 + sq * 0.6));
    this.shadowBlob.visible = !this.dragged || true;
  }
}
