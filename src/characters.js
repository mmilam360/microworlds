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
];

// ---- speech icons (canvas-drawn, no emoji) --------------------------------------------
const iconCache = {};
function iconTexture(kind) {
  if (iconCache[kind]) return iconCache[kind];
  const c = document.createElement('canvas'); c.width = c.height = 96;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(255,255,255,0.96)'; g.strokeStyle = 'rgba(40,40,60,0.25)'; g.lineWidth = 3;
  g.beginPath(); g.arc(48, 44, 36, 0, Math.PI * 2); g.fill(); g.stroke();
  g.beginPath(); g.moveTo(34, 74); g.lineTo(30, 90); g.lineTo(50, 78); g.closePath(); g.fill();
  g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 46px system-ui, sans-serif';
  if (kind === '!') { g.fillStyle = '#ef5b4b'; g.fillText('!', 48, 46); }
  else if (kind === '?') { g.fillStyle = '#3b82d6'; g.fillText('?', 48, 46); }
  else if (kind === 'z') { g.fillStyle = '#5b6cc9'; g.font = '800 38px system-ui, sans-serif'; g.fillText('Zz', 48, 46); }
  else if (kind === 'heart') {
    g.fillStyle = '#ef5b7b'; g.beginPath(); g.moveTo(48, 62);
    g.bezierCurveTo(22, 44, 30, 22, 48, 36); g.bezierCurveTo(66, 22, 74, 44, 48, 62); g.fill();
  } else if (kind === 'star') {
    g.fillStyle = '#f2b632'; g.beginPath();
    for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 11 : 26; g.lineTo(48 + Math.cos(a) * r, 44 + Math.sin(a) * r); }
    g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return (iconCache[kind] = t);
}

export class Character {
  constructor(spec, outfit) {
    this.spec = spec; this.name = spec.name; this.kid = spec.kid; this.outfit = outfit;
    this.root = new THREE.Group(); this.root.userData.character = this;
    this.j = {};
    this._build();
    this.pose = 'idle'; this.moving = false; this.speed = spec.kid ? 1.15 : 0.95;
    this.walkPhase = Math.random() * 6; this.t = Math.random() * 20; this.pt = 0;
    this.lookYaw = null; this.item = null;
    this.dragged = false; this.selected = false; this.hidden = false;
    this.squash = 0; this.hop = 0;
    this._sayT = 0; this._sayDur = 0;
  }

  _build() {
    const { spec, outfit, j } = this;
    const k = spec.kid ? 1.12 : 1.5;
    const rig = pivot(); this.root.add(rig); j.rig = rig;
    this.root.add(this.shadowBlob = blobShadow(0.95, 0.6));

    const legColor = outfit.shorts ? spec.skin : outfit.bottom;
    for (const sx of [-1, 1]) {
      const hip = pivot(sx * 0.075, 0.27, 0);
      const leg = rbox(0.11, 0.27, 0.11, legColor, { r: 0.045 }); leg.position.y = -0.135; hip.add(leg);
      if (outfit.shorts) { const sh = rbox(0.13, 0.13, 0.13, outfit.bottom, { r: 0.05 }); sh.position.y = -0.04; hip.add(sh); }
      if (outfit.sandals) {
        const foot = rbox(0.1, 0.045, 0.15, spec.skin, { r: 0.02 }); foot.position.set(0, -0.258, 0.03); hip.add(foot);
        const sand = new THREE.Group();
        const sole = rbox(0.13, 0.03, 0.2, outfit.sandals, { r: 0.012 }); sole.position.set(0, -0.29, 0.035); sand.add(sole);
        const strap = rbox(0.12, 0.025, 0.045, outfit.sandals, { r: 0.01 }); strap.position.set(0, -0.255, 0.02); sand.add(strap);
        hip.add(sand); (this.sandals ||= {})[sx < 0 ? 'A' : 'B'] = sand; sand.userData.hip = hip;
      } else {
        const shoe = rbox(0.125, 0.07, 0.17, outfit.shoe || '#f4f1ea', { r: 0.03 }); shoe.position.set(0, -0.25, 0.025); hip.add(shoe);
      }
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
    // sunglasses (hidden until put on)
    const gl = new THREE.Group(); const lensM = mat('#1d1b26', { rough: 0.25, metal: 0.1 });
    for (const sx of [-1, 1]) { const l = rbox(0.105, 0.07, 0.035, '#1d1b26', { r: 0.02, material: lensM }); l.position.set(sx * 0.082, 0.2, 0.203); l.castShadow = false; gl.add(l); const t = rbox(0.02, 0.018, 0.17, '#1d1b26', { r: 0.008, material: lensM }); t.position.set(sx * 0.14, 0.205, 0.12); t.castShadow = false; gl.add(t); }
    const br = rbox(0.05, 0.016, 0.02, '#1d1b26', { r: 0.006, material: lensM }); br.position.set(0, 0.21, 0.21); br.castShadow = false; gl.add(br);
    gl.visible = false; head.add(gl); this.glasses = gl;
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
      if (hat.type === 'straw' || hat.type === 'sun') {
        const brim = cyl(0.36, 0.36, 0.035, hat.color, 28); brim.position.y = 0.17; g.add(brim);
        const dome = ball(0.2, hat.color); dome.scale.set(1, 0.7, 1); dome.position.y = 0.19; g.add(dome);
        const band = cyl(0.205, 0.205, 0.05, hat.band || '#ef6a5a', 24); band.position.y = 0.2; g.add(band);
      } else if (hat.type === 'beanie') {
        const dome = ball(0.235, hat.color); dome.scale.set(1, 0.85, 1); dome.position.set(0, 0.1, -0.015); g.add(dome);
        const cuff = cyl(0.236, 0.236, 0.07, hat.cuff || '#fffaf0', 24); cuff.position.set(0, 0.0, -0.012); g.add(cuff);
        const pom = ball(0.065, hat.cuff || '#fffaf0'); pom.position.set(0, 0.31, -0.015); g.add(pom);
      } else if (hat.type === 'santa') {
        const body = cone(0.23, 0.42, hat.color, 20); body.position.set(0, 0.2, -0.04); body.rotation.x = -0.25; g.add(body);
        const trim = cyl(0.235, 0.235, 0.07, '#fffaf0', 24); trim.position.set(0, -0.005, -0.012); g.add(trim);
        const pom = ball(0.06, '#fffaf0'); pom.position.set(0, 0.42, -0.14); g.add(pom);
      }
    }
    if (outfit.scarf) {
      const sc = new THREE.Mesh(new THREE.TorusGeometry(0.135, 0.052, 12, 28), mat(outfit.scarf)); sc.rotation.x = Math.PI / 2; sc.position.y = 0.01; sc.castShadow = true; head.add(sc);
      const tail = rbox(0.07, 0.2, 0.04, outfit.scarf, { r: 0.02 }); tail.position.set(0.07, -0.1, 0.13); tail.rotation.z = 0.12; head.add(tail);
    }
    // click/drag collider (invisible but raycastable)
    const hit = new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 0.45, 4, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.45; hit.userData.character = this; this.root.add(hit); this.hitMesh = hit;
    // selection ring
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.34, 0.42, 36), new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.9, depthWrite: false }));
    this.ring.rotation.x = -Math.PI / 2; this.ring.position.y = 0.02; this.ring.visible = false; this.root.add(this.ring);
    // speech bubble sprite
    this.bubble = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthTest: false }));
    this.bubble.scale.set(0.42, 0.42, 1); this.bubble.position.y = 1.3; this.bubble.visible = false; this.bubble.renderOrder = 10; this.root.add(this.bubble);

    this.root.scale.setScalar(k); this.baseScale = k;
    head.scale.setScalar(spec.kid ? 1.14 : 1);
  }

  get x() { return this.root.position.x; }
  get z() { return this.root.position.z; }

  holdItem(mesh, hand = 'A') {
    if (this.item) this.item.parent?.remove(this.item);
    this.item = mesh;
    if (mesh) {
      (hand === 'front' ? this.j.front : hand === 'A' ? this.j.handA : this.j.handB).add(mesh);
      mesh.userData.pop = { t: 0, dur: 0.16, base: mesh.scale.clone() }; // taken out of a pocket, not teleported
    }
  }
  say(kind, dur = 1.8) {
    this.bubble.material.map = iconTexture(kind); this.bubble.material.needsUpdate = true;
    this.bubble.visible = true; this._sayT = 0; this._sayDur = dur;
  }
  /** Flip-flop comes off: returns the sandal mesh, now parented to the world so it can slide/fly. */
  loseSandal(side = 'B') {
    const s = this.sandals?.[side]; if (!s || s.userData.lost) return null;
    s.userData.lost = true; this.root.parent.attach(s); return s;
  }
  restoreSandal(side = 'B') {
    const s = this.sandals?.[side]; if (!s || !s.userData.lost) return;
    s.userData.lost = false; s.userData.hip.add(s); s.position.set(0, 0, 0); s.rotation.set(0, 0, 0); s.scale.set(1, 1, 1);
  }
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
  setGlasses(on) { this.wearingGlasses = on; if (this.glasses) this.glasses.visible = on; }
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
    // item pop-in (taken out of a pocket)
    for (const m of [this.item, this.hat]) {
      const pop = m?.userData?.pop;
      if (pop) { pop.t += dt; const u = Math.min(1, pop.t / pop.dur), e = 1 - Math.pow(1 - u, 3); m.scale.copy(pop.base).multiplyScalar(0.55 + 0.45 * e); if (u >= 1) { m.scale.copy(pop.base); delete m.userData.pop; } }
    }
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
    // speech bubble life
    if (this.bubble.visible) {
      this._sayT += dt;
      const f = this._sayT / this._sayDur;
      this.bubble.material.opacity = f < 0.1 ? f / 0.1 : f > 0.8 ? Math.max(0, (1 - f) / 0.2) : 1;
      this.bubble.position.y = 1.32 + Math.sin(this._sayT * 5) * 0.025;
      if (f >= 1) this.bubble.visible = false;
    }
    this.shadowBlob.visible = !this.dragged || true;
  }
}
