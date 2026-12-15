import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RITUALS, activeRitual, ritualMul, onsetMinute } from '../src/rituals.js';

const at = (y, mo, d, h, mi) => new Date(y, mo, d, h, mi, 0);

test('the old woman feeds the birds at about twenty to eight, every day, inside a few minutes of jitter', () => {
  for (let day = 1; day <= 30; day++) {
    const d = at(2026, 11, day, 7, 0), r = RITUALS.find((x) => x.id === 'birds'), on = onsetMinute(r, 'Nana', d);
    assert.ok(Math.abs(on - (7 * 60 + 40)) <= 3, `day ${day}: onset ${on}`);
    assert.equal(activeRitual('Nana', false, at(2026, 11, day, 7, 20))?.id, undefined, 'not before the time');
    assert.equal(activeRitual('Nana', false, new Date(d.getTime() + (on - 420 + 5) * 60000))?.id, 'birds');
    assert.equal(activeRitual('Nana', false, at(2026, 11, day, 9, 30))?.id, undefined, 'and not all morning');
  }
});

test('the jitter is fixed within a day and differs between days and people', () => {
  const r = RITUALS.find((x) => x.id === 'market'); const a = onsetMinute(r, 'Vera', at(2026, 11, 2, 9, 0)), b = onsetMinute(r, 'Vera', at(2026, 11, 2, 15, 0)); assert.equal(a, b);
  const set = new Set(); for (let d = 1; d < 20; d++) for (const n of ['Vera', 'Fenn', 'Elsie']) set.add(onsetMinute(r, n, at(2026, 11, d, 9, 0))); assert.ok(set.size >= 4, 'not the same minute for everyone');
});

test('Sunday evening everybody gathers at the fire; on Monday nobody has to', () => {
  const sun = at(2026, 11, 6, 18, 12), mon = at(2026, 11, 7, 18, 12); assert.equal(sun.getDay(), 0);
  for (const [n, kid] of [['Mara', false], ['Pip', true], ['Otto', false]]) { assert.ok(ritualMul(n, kid, 'warm', sun) >= 10, n); assert.ok(ritualMul(n, kid, 'snowman', sun) < 1, 'other things step aside'); assert.equal(ritualMul(n, kid, 'warm', mon), 1); }
});

test('Friday afternoon the children take the sleds out; the adults do not', () => {
  const fri = at(2026, 11, 4, 15, 45); assert.equal(fri.getDay(), 5);
  assert.ok(ritualMul('Pip', true, 'sledRun', fri) >= 10); assert.equal(ritualMul('Mara', false, 'sledRun', fri), 1);
});

test('rituals together fill a small part of the day (the surprise layer still dominates)', () => {
  let minutes = 0; const people = [['Mara', false], ['Kai', false], ['Nana', false], ['Pip', true], ['Juno', true], ['Otto', false], ['Vera', false], ['Milo', true]];
  for (let m = 0; m < 24 * 60; m += 5) for (const [n, k] of people) if (activeRitual(n, k, at(2026, 11, 4, 0, 0).getTime() + 0 && new Date(2026, 11, 4, Math.floor(m / 60), m % 60))) minutes += 5;
  const share = minutes / (people.length * 24 * 60); assert.ok(share < 0.2, `ritual share of the day ${(share * 100).toFixed(1)}%`);
});

test('while the old woman has her appointment at the bird feeder nobody else may take the feeder (it is one spot: she would have nowhere to go)', async () => {
  const { reservedAgainst } = await import('../src/rituals.js');
  const d = at(2026, 11, 7, 7, 52);
  for (const [n, kid] of [['Kai', false], ['Pip', true], ['Otto', false], ['Tilly', true]]) assert.equal(reservedAgainst(n, kid, 'bird-feeding', d), true, `${n} must stand aside`);
  assert.equal(reservedAgainst('Nana', false, 'bird-feeding', d), false, 'and she herself is not held back');
  assert.equal(reservedAgainst('Kai', false, 'bird-feeding', at(2026, 11, 7, 11, 0)), false, 'outside her window the feeder is anybody\'s');
  assert.equal(reservedAgainst('Kai', false, 'bird-feeding', at(2026, 11, 7, 7, 20)), false, 'long before it, too');
  assert.equal(reservedAgainst('Kai', false, 'cocoa', d), false, 'only the reserved task is reserved');
  assert.equal(reservedAgainst('Kai', false, 'readClock', at(2026, 11, 7, 12, 3)), false, 'other rituals reserve nothing');
});
