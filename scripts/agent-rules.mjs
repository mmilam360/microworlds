// What makes a machine-authored activity worth keeping. Pure functions, unit-tested (tests/agent.test.js).
export const SIG = ['kind', 'spot', 'pose', 'item', 'nightOk', 'outdoor'];
/** Share of the defining fields two activities have in common (1 = the same thing under another name). */
export const similarity = (a, b) => SIG.filter((k) => (a[k] ?? null) === (b[k] ?? null)).length / SIG.length;
/** Poses that read as something at diorama scale. 'idle' just looks like a villager standing there. */
export const READABLE = new Set(['sit', 'crouch', 'warm', 'read', 'decorate', 'fish', 'sleep']);
export const TOO_SIMILAR = 0.84;                                                    // 5 of 6 fields the same
const SCHEMA_OK = (c) => c && typeof c.id === 'string' && /^[a-z0-9][a-z0-9-]{2,40}$/.test(c.id) && Array.isArray(c.dur) && c.dur.length === 2 && c.dur[0] >= 3 && c.dur[1] <= 60 && c.dur[0] < c.dur[1] && (c.weight == null || (c.weight >= 0 && c.weight <= 6));

/** Split proposals into the ones worth simulating and the reasons the rest were turned away. Also drops near-twins among the proposals themselves. */
export function screen(candidates, library) {
  const keep = [], rejected = [];
  for (const c of candidates) {
    if (!SCHEMA_OK(c)) { rejected.push(`${c?.id ?? '?'}: malformed`); continue; }
    if (library.some((a) => a.id === c.id)) { rejected.push(`${c.id}: id already exists`); continue; }
    if (!READABLE.has(c.pose)) { rejected.push(`${c.id}: pose "${c.pose}" reads as standing still`); continue; }
    const twin = [...library, ...keep].find((a) => similarity(a, c) >= TOO_SIMILAR);
    if (twin) { rejected.push(`${c.id}: too close to ${twin.id}`); continue; }
    keep.push(c);
  }
  return { keep, rejected };
}
