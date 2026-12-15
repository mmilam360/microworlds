// Pure analysis of a visiting-guest trace (qa/guests.mjs records it; the same function judges the real scenarios AND the deliberately bad
// controls, so a check that cannot fail is caught). All distances in metres, times in seconds, 20 Hz steps.
export const DWELL = 3.0;                     // a visitor's main action stays on screen, standing still, for at least this long
const isOff = (p) => p.z >= 19 || p.z <= -76 || Math.abs(p.x) >= 24;
const inView = (p) => Math.abs(p.x) < 22 && p.z > -50 && p.z < 14;

/** @returns {{fails: string[], facts: object}} fails are short codes; empty = the visit reads. */
export function analyzeGuest(tr, { expectOtherGate = true, needWalk = true } = {}) {
  const fails = [], facts = {}, steps = tr.steps;
  const names = [...new Set(steps.flatMap((s) => s.guests.map((g) => g.n)))];
  facts.guests = names;
  if (!names.length) return { fails: ['noGuest: no rigged visiting body took part (a primitive figure, or nobody)'], facts };
  for (const name of names) {
    const row = steps.map((s) => s.guests.find((g) => g.n === name)).filter(Boolean);
    const first = row[0], last = row.at(-1);
    // 1. in and out through the edge of town, never conjured or removed in view; leaves by the other gate
    if (!isOff(first)) fails.push(`${name}: appears in view at (${first.x.toFixed(1)},${first.z.toFixed(1)})`);
    if (!isOff(last)) fails.push(`${name}: ends in view at (${last.x.toFixed(1)},${last.z.toFixed(1)})`);
    const sideOf = (p) => (p.x < 0 ? 'left' : 'right');
    facts[name + '.gates'] = sideOf(first) + '->' + sideOf(last);
    if (expectOtherGate && sideOf(first) === sideOf(last) && isOff(last)) fails.push(`${name}: leaves through the gate they came in by (${sideOf(first)}): a U-turn`);
    // 2. a real walk cycle: while the root moves, the feet swing against each other and keep time with the ground speed
    let wins = 0, good = 0;
    for (let i = 0; i + 30 <= row.length; i += 10) {
      const w = row.slice(i, i + 30), sp = w.reduce((a, g) => a + g.sp, 0) / w.length;
      if (sp < 0.5) continue;
      wins++;
      const d = w.map((g) => (g.fL == null ? 0 : g.fL - g.fR)), p2p = Math.max(...w.map((g) => g.fL ?? 0)) - Math.min(...w.map((g) => g.fL ?? 0));
      let flips = 0; for (let k = 1; k < d.length; k++) if (d[k - 1] * d[k] < 0) flips++;
      if (p2p >= 0.12 && flips >= 2) good++;
    }
    facts[name + '.walkWindows'] = `${good}/${wins}`;
    if (needWalk && (wins < 3 || good / wins < 0.9)) fails.push(`${name}: no walk cycle (${good}/${wins} moving windows swing the feet)`);
    const vmax = Math.max(...row.map((g) => g.sp)); facts[name + '.maxSpeed'] = +vmax.toFixed(2);
    if (vmax > 2.6) fails.push(`${name}: glides at ${vmax.toFixed(1)} m/s`);
    // 3. stands still, in view, for long enough to read what they are doing
    let run = 0, best = 0;
    for (const g of row) { if (g.sp < 0.25 && inView(g)) { run += 0.05; best = Math.max(best, run); } else run = 0; }
    facts[name + '.bestDwell'] = +best.toFixed(1);
    if (best < DWELL) fails.push(`${name}: never stands in view for ${DWELL} s (best ${best.toFixed(1)} s)`);
    // 4. a bare out-and-back: far out, back near the start, and no real stop out there
    let far = 0, fi = 0; row.forEach((g, i) => { const d = Math.hypot(g.x - first.x, g.z - first.z); if (d > far) { far = d; fi = i; } });
    const back = Math.hypot(last.x - first.x, last.z - first.z);
    if (far >= 8 && back <= 3) {
      const near = row.filter((g) => Math.hypot(g.x - row[fi].x, g.z - row[fi].z) < 2.5 && g.sp < 0.25).length * 0.05;
      if (near < 2) fails.push(`${name}: walks ${far.toFixed(0)} m out and back with ${near.toFixed(1)} s standing: a bare U-turn`);
    }
    // 5. never through a bench, the fire, a house or a person
    let ob = 0, obName = null, vmin = 9; for (const s of steps) { const g = s.guests.find((q) => q.n === name); if (!g) continue; if (g.ob > ob) { ob = g.ob; obName = g.obName; } if (g.vmin < vmin) vmin = g.vmin; }
    facts[name + '.maxPenetration'] = +ob.toFixed(2); facts[name + '.minVillagerDist'] = +vmin.toFixed(2);
    if (ob > 0.12) fails.push(`${name}: walks into ${obName} (${ob.toFixed(2)} m deep)`);
    if (vmin < 0.35) fails.push(`${name}: passes through a person (${vmin.toFixed(2)} m)`);
  }
  // 6. the run itself ended clean
  if (tr.reason !== 'done' || tr.ok === false) fails.push(`run ended ${tr.reason}`);
  if (tr.violations?.length) fails.push('conservation: ' + tr.violations.slice(0, 3).join(', '));
  if (tr.end?.extraBodies) fails.push(`${tr.end.extraBodies} guest(s) left registered in the world`);
  if (tr.end?.poolBusy) fails.push(`${tr.end.poolBusy} guest rig(s) never returned to the pool`);
  if (tr.leaked > 0) fails.push(`leaked ${tr.leaked} objects`);
  if (tr.errors?.length) fails.push('engine errors: ' + tr.errors.join(' | ').slice(0, 200));
  facts.dur = tr.dur;
  return { fails, facts };
}

/** The bear is an animal, not a guest: it must really WALK (all four legs swing against each other while it moves), cross the far end of town
 *  from one edge to the other, and the two people who see it must stay clear of it. Same trace shape as analyzeGuest: steps[].bear = {x,z,sp,legs:[4 rx]}. */
export function analyzeBear(tr) {
  const fails = [], facts = {}, row = tr.steps.map((s) => s.bear).filter(Boolean);
  if (!row.length) return { fails: ['noBear: no animal named brownBear took part'], facts };
  const first = row[0], last = row.at(-1);
  facts.crossed = `${first.x.toFixed(0)}->${last.x.toFixed(0)}`;
  if (!isOff(first) || !isOff(last) || Math.sign(first.x) === Math.sign(last.x)) fails.push(`bear: does not cross from one edge of town to the other (${facts.crossed})`);
  let wins = 0, good = 0;
  for (let i = 0; i + 30 <= row.length; i += 10) {
    const w = row.slice(i, i + 30), sp = w.reduce((a, g) => a + g.sp, 0) / w.length; if (sp < 0.4) continue;
    wins++;
    const p2p = [0, 1, 2, 3].map((k) => Math.max(...w.map((g) => g.legs[k])) - Math.min(...w.map((g) => g.legs[k])));
    const anti = w.some((g) => g.legs[0] * g.legs[2] < -0.01) || w.some((g) => g.legs[0] * g.legs[1] < -0.01);
    if (p2p.every((v) => v >= 0.5) && anti) good++;
  }
  facts.walkWindows = `${good}/${wins}`;
  if (wins < 5 || good / wins < 0.9) fails.push(`bear: legs do not swing while it moves (${good}/${wins} moving windows)`);
  let still = 0, best = 0; for (const g of row) { if (g.sp < 0.15 && !isOff(g)) { still += 0.05; best = Math.max(best, still); } else still = 0; }
  facts.longestPause = +best.toFixed(1);
  if (tr.reason !== 'done' || tr.ok === false) fails.push(`run ended ${tr.reason}`);
  if (tr.violations?.length) fails.push('conservation: ' + tr.violations.slice(0, 3).join(', '));
  if (tr.leaked > 0) fails.push(`leaked ${tr.leaked} objects`);
  if (tr.errors?.length) fails.push('engine errors: ' + tr.errors.join(' | ').slice(0, 200));
  facts.dur = tr.dur;
  return { fails, facts };
}
