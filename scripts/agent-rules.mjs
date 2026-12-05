// What makes a machine-authored activity worth keeping. Pure functions, unit-tested (tests/agent.test.js).
export const SIG = ['kind', 'spot', 'pose', 'item', 'nightOk', 'outdoor'];
/** Share of the defining fields two activities have in common (1 = the same thing under another name). */
export const similarity = (a, b) => SIG.filter((k) => (a[k] ?? null) === (b[k] ?? null)).length / SIG.length;
/** Poses that read as something at diorama scale. 'idle' just looks like a villager standing there. */
export const READABLE = new Set(['sit', 'crouch', 'warm', 'read', 'decorate', 'fish', 'sleep']);
export const TOO_SIMILAR = 0.84;                                                    // 5 of 6 fields the same
const SCHEMA_OK = (c) => c && typeof c.id === 'string' && /^[a-z0-9][a-z0-9-]{2,40}$/.test(c.id) && Array.isArray(c.dur) && c.dur.length === 2 && c.dur[0] >= 3 && c.dur[1] <= 60 && c.dur[0] < c.dur[1] && (c.weight == null || (c.weight >= 0 && c.weight <= 6));

/** Explicit compatibility table: which held props and poses make physical sense at each anchor spot. */
export const SPOT_COMPAT = {
  iceFish:    { poses: new Set(['sit', 'crouch', 'fish']), items: new Set([null, 'fishingRod']) },
  birdFeeder: { poses: new Set(['warm', 'crouch']),        items: new Set([null, 'birdSeedBag']) },
  fireSeat:   { poses: new Set(['sit', 'warm', 'read']),   items: new Set([null, 'storyBook', 'lantern']) },
  fireStand:  { poses: new Set(['warm', 'crouch']),        items: new Set([null, 'lantern']) },
  parkBench:  { poses: new Set(['sit', 'read']),           items: new Set([null, 'storyBook', 'lantern']) },
  tree:       { poses: new Set(['decorate', 'crouch']),    items: new Set([null, 'lantern']) },
  skateBench: { poses: new Set(['sit', 'crouch']),         items: new Set([null]) },
  chop:       { poses: new Set(['crouch']),                items: new Set([null]) },
};
/** Held props that only belong with specific poses/spots. */
export const ITEM_COMPAT = {
  fishingRod:  { spots: new Set(['iceFish']),                poses: new Set(['sit', 'crouch', 'fish']) },
  birdSeedBag: { spots: new Set(['birdFeeder']),             poses: new Set(['warm', 'crouch']) },
  storyBook:   { spots: new Set(['fireSeat', 'parkBench']),  poses: new Set(['sit', 'read']) },
  lantern:     { spots: new Set(['fireSeat', 'fireStand', 'parkBench', 'tree']), poses: new Set(['sit', 'warm', 'crouch', 'decorate']) },
};

/** Returns null when compatible, or a plain-English reason why the prop/pose/spot pairing is nonsense. */
export function compatError(c) {
  if (!c) return 'missing activity';
  const item = c.item ?? null;
  if (c.kind === 'spot') {
    const rule = SPOT_COMPAT[c.spot];
    if (!rule) return `unknown or unsupported spot "${c.spot}"`;
    if (!rule.poses.has(c.pose)) return `pose "${c.pose}" is incompatible with spot "${c.spot}"`;
    if (!rule.items.has(item)) return `item "${item}" is incompatible with spot "${c.spot}"`;
  }
  if (item !== null) {
    const ir = ITEM_COMPAT[item];
    if (!ir) return `unknown item "${item}"`;
    if (c.kind === 'spot' && !ir.spots.has(c.spot)) return `item "${item}" cannot be used at spot "${c.spot}"`;
    if (!ir.poses.has(c.pose)) return `item "${item}" is incompatible with pose "${c.pose}"`;
  }
  return null;
}

/** Split proposals into the ones worth simulating and the reasons the rest were turned away. Also drops near-twins among the proposals themselves. */
export function screen(candidates, library) {
  const keep = [], rejected = [];
  for (const c of candidates) {
    if (!SCHEMA_OK(c)) { rejected.push(`${c?.id ?? '?'}: malformed`); continue; }
    if (library.some((a) => a.id === c.id)) { rejected.push(`${c.id}: id already exists`); continue; }
    if (!READABLE.has(c.pose)) { rejected.push(`${c.id}: pose "${c.pose}" reads as standing still`); continue; }
    const ce = compatError(c);
    if (ce) { rejected.push(`${c.id}: ${ce}`); continue; }
    const twin = [...library, ...keep].find((a) => similarity(a, c) >= TOO_SIMILAR);
    if (twin) { rejected.push(`${c.id}: too close to ${twin.id}`); continue; }
    keep.push(c);
  }
  return { keep, rejected };
}
