import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ARCS, makeArcState, tickArcs, arcOf, soupPhase, canBringSoup, noteBowl, bowlsToday, noteMeeting, lanternHung } from '../src/arcs.js';

const lcg = (seed) => () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

test('120 simulated days: stories start, finish, never overlap in cast, and one is nearly always running', () => {
  const s = makeArcState(), rand = lcg(7); let started = 0, finished = 0, covered = 0, windows = 0;
  const seen = new Map();
  for (let day = 1; day <= 120; day++) {
    const r = tickArcs(s, day, rand); started += r.started.length; finished += r.finished.length;
    assert.ok(s.active.length <= 2, 'at most two at once');
    const cast = s.active.flatMap((a) => ARCS[a.id].cast); assert.equal(new Set(cast).size, cast.length, `day ${day}: a villager is in two stories`);
    seen.set(day, s.active.length);
    if (day % 7 === 0) { windows++; let any = false; for (let d = day - 6; d <= day; d++) if (seen.get(d)) any = true; if (any) covered++; }
  }
  assert.ok(started >= 8, `plenty of stories (${started})`); assert.ok(finished >= started - 2, `they finish (${finished}/${started})`);
  assert.ok(covered / windows >= 0.9, `a story in ${covered}/${windows} weeks`);
});

test('a kind of story rests before it can happen again', () => {
  const s = makeArcState(), rand = () => 0.0; tickArcs(s, 1, rand, ['soup']); assert.equal(s.active[0].id, 'soup');
  tickArcs(s, 1 + ARCS.soup.days, rand, ['soup']); assert.equal(s.active.length, 0, 'finished, resting'); tickArcs(s, 3 + ARCS.soup.days, rand, ['soup']); assert.equal(s.active.length, 0);
  tickArcs(s, 1 + ARCS.soup.days + ARCS.soup.rest, rand, ['soup']); assert.equal(s.active.length, 1, 'allowed again');
});

test('soup: Bram is poorly for days, helpers bring one bowl each a day (two a day at most), then he is up', () => {
  const a = { id: 'soup', start: 10, gave: {} };
  assert.equal(soupPhase(a, 10), 'sick'); assert.equal(soupPhase(a, 14), 'sick'); assert.equal(soupPhase(a, 15), 'recover');
  assert.equal(canBringSoup(a, 'Mara', 10), false, 'not on the first day'); assert.ok(canBringSoup(a, 'Mara', 11)); assert.equal(canBringSoup(a, 'Pip', 11), false, 'only neighbours help');
  noteBowl(a, 'Mara', 11); assert.equal(canBringSoup(a, 'Mara', 11), false, 'one bowl per helper per day'); assert.ok(canBringSoup(a, 'Mara', 12));
  noteBowl(a, 'Nana', 11); assert.equal(bowlsToday(a, 11), 2); assert.equal(canBringSoup(a, 'Rudi', 11), false, 'two a day at most');
  assert.equal(canBringSoup(a, 'Mara', 15), false, 'nothing to bring once he is well');
});

test('lantern: the fourth meeting on the bench hangs it', () => {
  const a = { id: 'lantern', start: 3, meetings: 0 }; for (let i = 0; i < 3; i++) { noteMeeting(a, 4); assert.equal(lanternHung(a), false); }
  noteMeeting(a, 6); assert.ok(lanternHung(a)); noteMeeting(a, 6); assert.equal(a.meetings, ARCS.lantern.meetings, 'it does not count past the number');
});

test('saved state round-trips through JSON', () => {
  const s = makeArcState(); tickArcs(s, 5, () => 0.0, ['lantern']); const t = makeArcState(JSON.parse(JSON.stringify(s)));
  assert.deepEqual(t.active, s.active); assert.ok(arcOf(t, 'lantern'));
});
