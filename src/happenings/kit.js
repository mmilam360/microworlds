// Shared prop box for happenings & chores (src/happenings/*.js).
// Every bespoke craft & village prop is instantiated from the unified Blender 5.3 GLB catalog (`assets/props/town-props.glb`)
// via `makeProp()`, sharing GPU BufferGeometries and flat Principled materials so Fire TV draw calls & memory stay minimal.
// Ground-placed props have origin at y=0 facing +Z; hand-held tools (`kit.tool.*`) have grip origin at (0,0,0) pointing along +Z.
import * as THREE from 'three';
import { rbox, cyl, ball } from '../shapes.js';
import { makeProp } from '../props.js';

const WOOD = '#9a7048', WOOD_D = '#6f4e30', WOOD_L = '#c19a68', IRON = '#6f6a73', CLOTH = '#e9e1cf', RED = '#c8553d';

export function buildKit({ streetY = 0.05 } = {}) {
  const G = (...kids) => { const g = new THREE.Group(); for (const k of kids) g.add(k); return g; };
  const at = (m, x, y, z) => { m.position.set(x, y, z); return m; };

  const wheel = (r = 0.3, color = WOOD_D) => {
    const g = new THREE.Group(), rim = cyl(r, r, 0.07, color, 16); rim.rotation.z = Math.PI / 2; g.add(rim);
    const hub = cyl(r * 0.25, r * 0.25, 0.1, IRON, 8); hub.rotation.z = Math.PI / 2; g.add(hub);
    for (let i = 0; i < 4; i++) { const sp = rbox(0.045, r * 1.8, 0.04, color, { r: 0.01 }); sp.rotation.x = (i / 4) * Math.PI; g.add(sp); }
    g.userData.spin = true; return g;
  };

  const kit = {
    streetY, G, at, wheel,
    /** Direct access to any named Blender prop in town-props.glb */
    glb: (name, opts) => makeProp(name, opts),

    // ---- Ground-staged & vehicle props (Blender GLB backed where authored) ----
    ball(color = null) { const g = makeProp('football', { tint: color }); g.userData.ball = true; return g; },
    crate(color = WOOD_L) { const c = rbox(0.5, 0.36, 0.38, color, { r: 0.03 }); c.position.y = 0.18; const band = rbox(0.52, 0.05, 0.4, WOOD_D, { r: 0.01 }); band.position.y = 0.2; return G(c, band); },
    barrel(color = '#8a6440') { const b = cyl(0.26, 0.26, 0.6, color, 14); b.position.y = 0.3; const r1 = cyl(0.275, 0.275, 0.04, IRON, 14), r2 = r1.clone(); r1.position.y = 0.15; r2.position.y = 0.45; return G(b, r1, r2); },
    plank(len = 1.6) { const p = makeProp('timber_plank', { scale: Math.max(0.5, len / 1.55) }); return p; },
    post(h = 1.0, color = WOOD) { const p = cyl(0.06, 0.07, h, color, 8); p.position.y = h / 2; return G(p); },
    fencePanel(paint = '#efe9dc') { const g = new THREE.Group(); for (const y of [0.25, 0.55]) g.add(at(rbox(1.2, 0.06, 0.05, WOOD_D, { r: 0.01 }), 0, y, -0.02)); for (let i = 0; i < 6; i++) g.add(at(rbox(0.1, 0.78, 0.04, paint, { r: 0.012 }), -0.52 + i * 0.208, 0.39, 0.02)); return g; },
    /** Leaning timber extension ladder (2.35 m tall, Blender sculpted) */
    ladder(h = 2.4) { return makeProp('extension_ladder', { scale: h / 2.35 }); },
    /** Wooden A-frame step ladder (1.42 m tall, Blender sculpted — for painting & trim) */
    stepLadder(scale = 1.0) { return makeProp('step_ladder', { scale }); },
    /** Folded/draped painter's ground drop cloth */
    dropCloth(tint = null) { return makeProp('drop_cloth', { tint }); },
    /** Open wooden carpenter's toolbox with peeking tools */
    toolbox(opts = {}) { return makeProp('toolbox', opts); },
    /** Tin paint can with wire bail and tintable paint pool inside */
    paintCan(color = '#d9453f', opts = {}) { return makeProp('paint_can', { tint: color, ...opts }); },
    /** Classic wooden single-wheel garden/work barrow */
    wheelbarrow(opts = {}) { return makeProp('wheelbarrow', opts); },
    wateringCan(opts = {}) { return makeProp('watering_can', opts); },
    woodBucket(opts = {}) { return makeProp('wood_bucket', opts); },
    marketBasket(opts = {}) { return makeProp('market_basket', opts); },
    wrappedParcel(opts = {}) { return makeProp('wrapped_parcel', opts); },
    firewoodBundle(opts = {}) { return makeProp('firewood_bundle', opts); },
    kettle(opts = {}) { return makeProp('kettle', opts); },
    laundryBasket(opts = {}) { return makeProp('laundry_basket', opts); },
    foldedTarp(opts = {}) { return makeProp('folded_tarp', opts); },
    tugRope(opts = {}) { return makeProp('tug_rope', opts); },
    rollingHoop(opts = {}) { return makeProp('rolling_hoop', opts); },
    kite(opts = {}) { return makeProp('kite', opts); },
    cameraTripod(opts = {}) { return makeProp('camera_tripod', opts); },
    travelTrunk(opts = {}) { return makeProp('travel_trunk', opts); },
    puppetBooth(opts = {}) { return makeProp('puppet_booth', opts); },
    crystalTable(opts = {}) { return makeProp('crystal_table', opts); },
    dog(opts = {}) { return makeProp('dog_prop', opts); },

    cart({ bed = WOOD_L, side = WOOD } = {}) {
      const g = new THREE.Group(); g.add(at(rbox(1.0, 0.1, 1.5, bed, { r: 0.02 }), 0, 0.5, -0.1));
      for (const x of [-0.5, 0.5]) g.add(at(rbox(0.06, 0.25, 1.5, side, { r: 0.015 }), x, 0.67, -0.1));
      g.add(at(rbox(1.0, 0.25, 0.06, side, { r: 0.015 }), 0, 0.67, -0.85));
      for (const x of [-0.58, 0.58]) { const w = wheel(0.34); w.position.set(x, 0.34, -0.15); g.add(w); (g.userData.wheels ||= []).push(w); }
      for (const x of [-0.3, 0.3]) g.add(at(rbox(0.05, 0.05, 1.1, WOOD_D, { r: 0.01 }), x, 0.46, 1.2));
      g.add(at(rbox(0.7, 0.05, 0.05, WOOD_D, { r: 0.01 }), 0, 0.46, 1.74)); return g;
    },
    snowPile(r = 0.9, h = 0.5) { const g = new THREE.Group(); g.userData.snowPile = true; for (let i = 0; i < 5; i++) { const a = (i / 5) * 6.28, m = ball(r * (0.5 + 0.18 * (i % 3)), '#f6f9fc', { ws: 12, hs: 8 }); m.scale.y = h / r * 0.85; m.position.set(Math.cos(a) * r * 0.42, 0, Math.sin(a) * r * 0.42); g.add(m); } const top = ball(r * 0.62, '#ffffff', { ws: 12, hs: 8 }); top.scale.y = h / r; g.add(top); return g; },
    flag(color = RED, h = 1.6) { const g = new THREE.Group(); g.add(at(cyl(0.025, 0.03, h, WOOD_D, 6), 0, h / 2, 0)); const f = rbox(0.5, 0.3, 0.02, color, { r: 0.01 }); f.position.set(0.27, h - 0.2, 0); g.add(f); g.userData.flag = f; return g; },
    snowball() { return G(ball(0.11, '#ffffff', { ws: 10, hs: 8 })); },
    lantern() { return makeProp('brass_lantern'); },
    stretcher(body = true) { const g = new THREE.Group(); for (const x of [-0.3, 0.3]) g.add(at(rbox(0.05, 0.05, 2.0, WOOD, { r: 0.012 }), x, 0.0, 0)); g.add(at(rbox(0.56, 0.05, 1.8, CLOTH, { r: 0.02 }), 0, 0.02, 0)); if (body) { g.add(at(rbox(0.36, 0.16, 1.1, '#6a7a96', { r: 0.06 }), 0, 0.13, -0.05)); g.add(at(ball(0.11, '#e9b48c', { ws: 10, hs: 8 }), 0, 0.14, 0.62)); } return g; },
    cross(size = 0.4) { const g = new THREE.Group(); g.add(at(rbox(size, size, 0.02, '#f6f2ea', { r: 0.01 }), 0, 0, 0)); g.add(at(rbox(size * 0.22, size * 0.7, 0.025, '#c8353d', { r: 0.005 }), 0, 0, 0.005)); g.add(at(rbox(size * 0.7, size * 0.22, 0.025, '#c8353d', { r: 0.005 }), 0, 0, 0.005)); return g; },
    tarp(color = '#4b6a8a') { const t = rbox(1.5, 0.12, 1.1, color, { r: 0.05 }); t.position.y = 0.2; t.rotation.z = 0.12; return G(t); },

    // ---- Hand-held tools (Blender GLB backed, origin at grip) ----
    tool: {
      shovel() { return makeProp('snow_shovel'); },
      hammer() { return makeProp('hammer'); },
      broom() { return makeProp('push_broom'); },
      saw() { return makeProp('hand_saw'); },
      bucket() { return makeProp('wood_bucket', { carry: true }); },
      rake() { return makeProp('garden_rake'); },
      paintbrush(color = '#d9453f') { return makeProp('paint_brush', { tint: color }); },
      paintPot(color = '#d9453f') { return makeProp('paint_can', { tint: color, carry: true }); },
      plankCarry(len = 1.55) { return makeProp('timber_plank', { scale: Math.max(0.55, len / 1.55), carry: true }); },
      toolbox() { return makeProp('toolbox', { carry: true }); },
      stepLadder() { return makeProp('step_ladder', { carry: true, scale: 0.85 }); },
      ladder() { return makeProp('extension_ladder', { carry: true, scale: 0.78 }); },
      dropCloth(color = null) { return makeProp('drop_cloth', { carry: true, tint: color, scale: 0.42 }); },
      oilCan() { return makeProp('oil_can'); },
      lantern() { return makeProp('brass_lantern'); },
      mug() { return makeProp('enamel_mug'); },
      clipboard() { return makeProp('clipboard_ledger'); },
      doctorBag() { return makeProp('doctor_bag'); },
      bouquet() { return makeProp('bouquet'); },
      chalkBox() { return makeProp('chalk_box'); },
      lute() { return makeProp('lute'); },
      chimneyBrush() { return makeProp('chimney_brush'); },
      picnicLoaf() { return makeProp('picnic_loaf'); },
      mailSack() { return makeProp('mail_sack'); },
      jumpRope() { return makeProp('jump_rope'); },
      wateringCan() { return makeProp('watering_can', { carry: true }); },
      kettle() { return makeProp('kettle', { carry: true }); },
      marketBasket() { return makeProp('market_basket', { carry: true }); },
      wrappedParcel() { return makeProp('wrapped_parcel', { carry: true }); },
      firewoodBundle() { return makeProp('firewood_bundle', { carry: true }); },
      laundryBasket() { return makeProp('laundry_basket', { carry: true }); },
      foldedTarp() { return makeProp('folded_tarp', { carry: true }); },
    },
  };
  return kit;
}
