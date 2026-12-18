// The community activity library. Each activity is DATA: the village reads this file and anyone — us, or the recursive
// activity agent (scripts/activity-agent.mjs) — can add new things without touching the simulation code.
//
// Schema (enforced by compiledSchema()):
//   id        unique kebab id                  pose      rig pose while performing
//   title     human label                      item      registered prop factory (see PROPS below) or null
//   kind      "spot" | "pois"                  spot      spot key the activity claims ("chop", "iceFish", ...)
//   dur       [min, max] seconds outdoor        boolean (true: heavy weather cancels it)
//   nightOk   boolean (true: can happen at night) weight number (relative pull, tuned by the agent)
//   fx        [{ at, type: "puff"|"spark", color, n }]   gives   { need: amount } for the needs system
export const LIBRARY_VERSION = 1;

export const PROPS = {
  fishingRod: (THREE, shapes) => { const g = new THREE.Group(); const rod = shapes.cyl(0.014, 0.018, 1.5, '#6b4a34', 8); rod.rotation.x = Math.PI / 2.2; rod.position.z = 0.5; g.add(rod); const line = shapes.cyl(0.004, 0.004, 0.5, '#e8f2f8', 4); line.position.set(0, -0.45, 1.15); g.add(line); g.position.set(0.1, 0.05, 0.1); return g; },
  storyBook: (THREE, shapes) => { const g = new THREE.Group(); const b = shapes.rbox(0.24, 0.05, 0.32, '#b5483f', { r: 0.015 }); const pg = shapes.rbox(0.22, 0.04, 0.3, '#f6ead6', { r: 0.01 }); pg.position.y = 0.04; g.add(b, pg); g.position.set(0, 0.02, 0.12); return g; },
  lantern: (THREE, shapes) => { const g = new THREE.Group(); const c = shapes.cyl(0.09, 0.11, 0.2, '#ffd27a', 10); g.add(c); g.position.set(0, 0.1, 0.12); return g; },
  birdSeedBag: (THREE, shapes) => { const g = new THREE.Group(); const bag = shapes.rbox(0.16, 0.22, 0.1, '#c8b28a', { r: 0.03 }); g.add(bag); g.position.set(0, 0.05, 0.12); return g; },
};

export function compiledSchema() {
  return {
    id: 'string!', title: 'string!', kind: '"spot"|"pois"', spot: '$string(when kind=spot)', pose: '$string(rig pose)',
    item: '?PROPS', dur: '$[min,max] seconds', weight: '$number 0..6', nightOk: '?bool', outdoor: '?bool',
    fx: '?[{ at: seconds, type: puff|spark, color: hex, n: 1..8 }]', gives: '?{ warm|fun|social|rest: amount }',
  };
}

const needKeys = ['warm', 'fun', 'social', 'rest'];

/** Compile a library entry into a Brain task. Throws a readable error on a bad definition. */
export function compileActivity(def, ctx) {
  const { THREE, shapes, spots, needFor, fxPuff } = ctx;
  const bad = (m) => { throw new Error(`activity "${def?.id || '?'}": ${m}`); };
  if (!def || typeof def !== 'object') bad('definition missing');
  for (const k of ['id', 'title', 'kind', 'pose', 'dur', 'weight']) if (def[k] === undefined) bad(`missing ${k}`);
  if (!/^[a-z][a-z0-9-]{2,40}$/.test(def.id)) bad('id must be kebab-case');
  if (def.kind !== 'spot' && def.kind !== 'pois') bad('kind must be spot|pois');
  if (def.kind === 'spot' && !spots[def.spot]) bad(`unknown spot "${def.spot}"`);
  if (!Array.isArray(def.dur) || def.dur.length !== 2 || def.dur.some((x) => typeof x !== 'number')) bad('dur must be [min,max]');
  if (!(def.weight >= 0 && def.weight <= 6)) bad('weight must be 0..6');
  if (def.item && !PROPS[def.item]) bad(`unknown item "${def.item}"`);
  const w = def.weight ?? 1.2;
  const task = {
    id: def.id, title: def.title,
    ...(def.kind === 'spot' ? { spot: def.spot } : {}),
    pose: def.pose, dur: [def.dur[0], def.dur[1]],
    outdoor: !!def.outdoor,
    weight: (c) => {
      let m = w;
      if (def.nightOk !== true && c.nightness > 0.72) m = 0;
      if (def.outdoor && c.heavy) m = 0;
      return m;
    },
  };
  if (def.item) {
    const makeIt = () => PROPS[def.item](THREE, shapes);
    task.hand = 'A';
    const origWps = task.waypoints;
    task.waypoints = (c, w2, ch) => {
      const dest = origWps ? origWps(c, w2, ch) : (def.spot ? (() => { const s = w2.claim(def.spot, ch); return s ? [s] : null; })() : null);
      if (!dest || !dest.length) return null;
      const doors = (w2.theme?.doors || []).filter((d) => d?.porch);
      if (doors.length) {
        const src = doors.slice().sort((a, b) => Math.hypot(a.porch.x - ch.x, a.porch.z - ch.z) - Math.hypot(b.porch.x - ch.x, b.porch.z - ch.z))[0];
        return [{ x: src.porch.x, z: src.porch.z, tol: 0.65, _pickupDoor: true }, ...dest];
      }
      return dest;
    };
    task.travelUpdate = (dt, ch, w2, br) => {
      if (!br.st.picked && br.wps?.[0]?._pickupDoor && Math.hypot(ch.x - br.wps[0].x, ch.z - br.wps[0].z) < 0.95) {
        br.st.picked = true;
        ch.holdItem(makeIt(), 'A', { fromWorld: { x: br.wps[0].x, y: 0.7, z: br.wps[0].z }, dur: 0.25 });
      }
    };
    task.exit = (ch) => { ch.holdItem(null); };
  }
  if (def.kind === 'pois' && !def.item) task.waypoints = (c, w2) => { const q = (w2.theme.pois || []).filter((x) => w2.free(x)); return q.length ? [q[Math.floor(Math.random() * q.length)]] : null; };
  task.enter = (ch, w, br) => { br.st.fx = [...(def.fx || [])]; br.st.t = 0; };
  task.update = (dt, ch, w, br) => {
    br.st.t += dt;
    while (br.st.fx.length && br.st.fx[0].at <= br.st.t) {
      const f = br.st.fx.shift();
      if (f.type === 'puff' || f.type === 'spark') fxPuff(ch.x, 0.9, ch.z, f.n || 3, f.color || (f.type === 'spark' ? '#ffd27a' : '#f4f8fc'));
    }
  };
  if (def.gives) { for (const k of Object.keys(def.gives)) if (!needKeys.includes(k)) bad(`gives.${k} unknown`); task.givesNeeds = def.gives; }
  task.fromLibrary = true;
  return task;
}

export function validateLibrary(raw) {
  if (!Array.isArray(raw)) throw new Error('library file must be an array');
  const seen = new Set();
  for (const def of raw) { if (seen.has(def.id)) throw new Error(`duplicate id ${def.id}`); seen.add(def.id); }
  return raw;
}
