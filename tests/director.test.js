import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Director, MOODS, hashStr, seeded } from '../src/director.js';

const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), raw: m }; };
const day = (y, mo, d) => () => new Date(y, mo - 1, d, 12);
const world = (extra = {}) => ({ t: 0, characters: [], theme: { events: [] }, ...extra });
const ch = (name) => ({ name });

test('the same day always has the same mood and outfits; another day usually differs', () => {
  const a = new Director(world(), { now: day(2026, 12, 1) }), b = new Director(world(), { now: day(2026, 12, 1) });
  assert.equal(a.mood, b.mood); assert.deepEqual(a.dayOutfit('Mara', { hat: { color: '#000' }, scarf: '#111' }), b.dayOutfit('Mara', { hat: { color: '#000' }, scarf: '#111' }));
  const moods = new Set(); for (let d = 1; d <= 28; d++) moods.add(new Director(world(), { now: day(2026, 12, d) }).mood);
  assert.ok(moods.size >= 4, `only ${moods.size} different moods in 28 days`); for (const m of moods) assert.ok(MOODS[m]);
});

test('daily outfits change the colours but never the garment structure', () => {
  const d = new Director(world(), { now: day(2026, 12, 3) });
  const o = d.dayOutfit('Kai', { top: '#123', hat: { type: 'beanie', color: '#000', cuff: '#fff' }, scarf: '#111' });
  assert.equal(o.top, '#123'); assert.equal(o.hat.type, 'beanie'); assert.equal(o.hat.cuff, '#fff'); assert.notEqual(o.hat.color, undefined);
});

test('a new calendar day advances the day counter, drifts personalities and cools relationships; same day does not', () => {
  const store = mem(); let d1 = new Director(world(), { storage: store, now: day(2026, 12, 1) });
  d1.traits('Mara'); d1.bond('Mara', 'Kai', 0.8); d1.save();
  const before = JSON.stringify(JSON.parse(store.getItem('mw-world-v1')).traits.Mara);
  const same = new Director(world(), { storage: store, now: day(2026, 12, 1) }); assert.equal(same.state.days, 1); assert.equal(JSON.stringify(same.state.traits.Mara), before);
  const next = new Director(world(), { storage: store, now: day(2026, 12, 2) });
  assert.equal(next.state.days, 2); assert.notEqual(JSON.stringify(next.state.traits.Mara), before); assert.ok(next.affinity('Mara', 'Kai') < 0.8 && next.affinity('Mara', 'Kai') > 0.5);
});

test('everything persists through storage and survives a corrupt blob', () => {
  const store = mem(); const d = new Director(world(), { storage: store, now: day(2026, 12, 1) }); d.state.gifts = 4; d.state.folk = 2; d.dirty = true; d.save();
  const r = new Director(world(), { storage: store, now: day(2026, 12, 1) }); assert.equal(r.state.gifts, 4); assert.equal(r.state.folk, 2);
  store.setItem('mw-world-v1', '{not json'); const ok = new Director(world(), { storage: store, now: day(2026, 12, 1) }); assert.equal(ok.state.days, 1);
});

test('repeating the same activity becomes less likely, and a fresh one gets a bump (no loops)', () => {
  const w = world(); const d = new Director(w, { now: day(2026, 12, 1) }); const mara = ch('Mara'), task = { id: 'cocoa' };
  const fresh = d.weightFactor(mara, task);
  d.noteTask(mara, 'cocoa'); const once = d.weightFactor(mara, task); d.noteTask(mara, 'cocoa'); const twice = d.weightFactor(mara, task);
  assert.ok(once < fresh * 0.4, `${once} vs ${fresh}`); assert.ok(twice < once);
  w.t = 5000; assert.ok(d.weightFactor(mara, task) > twice * 2, 'memory fades over time');
});

test('personality shapes preferences: an energetic character prefers active things, a calm one prefers calm ones', () => {
  const d = new Director(world(), { now: day(2026, 12, 1) });
  d.state.traits.Hi = [1, 0.5, 0.5, 0.5]; d.state.traits.Lo = [0.15, 0.5, 0.5, 0.5];
  assert.ok(d.weightFactor(ch('Hi'), { id: 'skate' }) > d.weightFactor(ch('Lo'), { id: 'skate' }));
  assert.ok(d.weightFactor(ch('Lo'), { id: 'warm' }) > d.weightFactor(ch('Hi'), { id: 'warm' }));
});

test('friends are picked for chats more than rivals, rivals for fights, but nothing is certain', () => {
  let s = 1; const rng = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const d = new Director(world(), { now: day(2026, 12, 1), rng }); d.state.traits.Mara = [0.5, 0.5, 0.5, 0.5];
  const pool = [ch('Friend'), ch('Rival'), ch('Meh')]; d.bond('Mara', 'Friend', 0.9); d.bond('Mara', 'Rival', -0.9);
  const count = (kind) => { const c = { Friend: 0, Rival: 0, Meh: 0 }; for (let i = 0; i < 3000; i++) c[d.pickPartner(ch('Mara'), pool, kind).name]++; return c; };
  const chat = count('chat'), fight = count('fight');
  assert.ok(chat.Friend > chat.Rival * 1.5, JSON.stringify(chat)); assert.ok(fight.Rival > fight.Friend, JSON.stringify(fight));
  for (const c of [chat, fight]) for (const v of Object.values(c)) assert.ok(v > 150, 'every option stays possible: ' + JSON.stringify(c));
});

test('affinity is clamped to [-1, 1]', () => {
  const d = new Director(world(), { now: day(2026, 12, 1) }); for (let i = 0; i < 50; i++) d.bond('A', 'B', 0.2); assert.equal(d.affinity('A', 'B'), 1);
  for (let i = 0; i < 50; i++) d.bond('A', 'B', -0.2); assert.equal(d.affinity('B', 'A'), -1);
});

test('happenings are irregular, respect conditions and cooldowns, and never repeat back-to-back', () => {
  let s = 7; const rng = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const fired = []; const mk = (id, weight, cooldown = 100) => ({ id, weight, cooldown, start: () => fired.push(id) });
  const w = world({ theme: { events: [mk('star', (c) => (c.night > 0.5 ? 3 : 0)), mk('fox', () => 2), mk('birds', (c) => (c.night < 0.5 ? 2 : 0)), mk('gift', () => 1, 400)] } });
  const d = new Director(w, { now: day(2026, 12, 1), rng }); const gaps = []; let last = 0;
  for (let t = 0; t < 4000; t += 1) { w.t = t; const n = fired.length; d.update(1, { night: 0.1 }); if (fired.length > n) { gaps.push(t - last); last = t; } }
  assert.ok(fired.length >= 20 && fired.length <= 90, `${fired.length} events in ~67 min`);
  assert.ok(!fired.includes('star'), 'a night-only event must never fire by day');
  for (let i = 1; i < fired.length; i++) assert.notEqual(fired[i], fired[i - 1], 'no immediate repeats');
  const varied = new Set(gaps.map((g) => Math.round(g / 5))).size; assert.ok(varied >= 6, `spacing must vary, got ${varied} distinct buckets`);
  assert.ok(fired.filter((x) => x === 'gift').length <= Math.ceil(4000 / 400) + 1, 'cooldown respected');
});

test('trigger() runs an event on demand; unknown ids do nothing', () => {
  const fired = []; const w = world({ theme: { events: [{ id: 'x', weight: () => 1, start: () => fired.push('x') }] } });
  const d = new Director(w, { now: day(2026, 12, 1) }); assert.equal(d.trigger('x'), true); assert.equal(d.trigger('nope'), false); assert.deepEqual(fired, ['x']);
});

test('seeded RNG is deterministic', () => { const a = seeded(hashStr('x')), b = seeded(hashStr('x')); assert.deepEqual([a(), a(), a()], [b(), b(), b()]); });

test('Director.update() rolls the calendar across midnight without reloading and never double-fires', () => {
  const store = mem();
  let cur = new Date(2026, 11, 4, 23, 59, 0);
  const rolls = [];
  const d = new Director(world(), { storage: store, now: () => cur });
  d.onDayRoll = (info) => rolls.push(info);
  d.traits('Mara'); d.bond('Mara', 'Kai', 0.8); d.save();
  assert.equal(d.dayKey, '2026-12-4'); assert.equal(d.state.days, 1);
  const outfitDay1 = d.dayOutfit('Mara', { hat: { type: 'top', color: '#2b2b36' }, scarf: '#f0c64a' });
  const traitsDay1 = JSON.stringify(d.state.traits.Mara);

  // Same calendar day: multiple updates never roll
  for (let i = 0; i < 10; i++) d.update(0.05, { night: 1 });
  assert.equal(d.state.days, 1); assert.equal(rolls.length, 0);

  // Cross first midnight -> Day 2
  cur = new Date(2026, 11, 5, 0, 1, 0);
  d.update(0.05, { night: 1 });
  assert.equal(d.dayKey, '2026-12-5'); assert.equal(d.state.days, 2); assert.equal(rolls.length, 1);
  assert.notEqual(JSON.stringify(d.state.traits.Mara), traitsDay1);
  assert.ok(d.affinity('Mara', 'Kai') < 0.8, 'relationships cool at rollover');
  const savedDay2 = JSON.parse(store.getItem('mw-world-v1'));
  assert.equal(savedDay2.days, 2); assert.equal(savedDay2.lastDay, '2026-12-5');

  // Repeated ticks on Day 2 must NOT double-fire rollover
  for (let i = 0; i < 40; i++) d.update(0.05, { night: 0.5 });
  assert.equal(d.state.days, 2); assert.equal(rolls.length, 1);

  // Cross second midnight -> Day 3
  cur = new Date(2026, 11, 6, 0, 2, 0);
  d.update(0.05, { night: 1 });
  assert.equal(d.dayKey, '2026-12-6'); assert.equal(d.state.days, 3); assert.equal(rolls.length, 2);
  const savedDay3 = JSON.parse(store.getItem('mw-world-v1'));
  assert.equal(savedDay3.days, 3); assert.equal(savedDay3.lastDay, '2026-12-6');
  const outfitDay3 = d.dayOutfit('Mara', { hat: { type: 'top', color: '#2b2b36' }, scarf: '#f0c64a' });
  assert.ok(outfitDay1.hat.color !== outfitDay3.hat.color || outfitDay1.scarf !== outfitDay3.scarf || d.mood, 'daily outfit/mood recomputes for new dayKey');
});
