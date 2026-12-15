// Appointment rituals on the wall clock. Every villager has a habit that belongs to a time of day (or a day of the week), so people who
// look at the frame at breakfast, after work or on Sunday evening learn to look up at the right moment: the old woman feeds the birds at
// twenty to eight, the village gathers round the fire on Sunday at six, the children take the sleds out on Friday afternoon.
// Pure data + one function (unit-tested in tests/rituals.test.js); the world just multiplies task weights by what this says.

/** reserve: true = nobody else may start the ritual's task while it is open. The bird feeder is one spot; when somebody else was already
 *  scattering seed at twenty to eight the old woman's appointment simply had nowhere to happen and she missed it (about one morning in twelve).
 *  at: [hour, minute] local time; days: weekday numbers (0 = Sunday) or null for every day; window: minutes the ritual stays open;
 *  who: names | 'all' | 'kids' | 'adults'; boost: weight multiplier for the ritual's task while it is open (everything else is damped) */
export const RITUALS = [
  { id: 'birds',      who: ['Nana'],                      task: 'bird-feeding', at: [7, 40],  days: null,        window: 22, boost: 60, reserve: true },
  { id: 'bell',       who: ['Otto'],                      task: 'readClock',    at: [12, 0],  days: null,        window: 14, boost: 60 },
  { id: 'market',     who: ['Vera', 'Fenn', 'Elsie'],     task: 'browse',       at: [9, 0],   days: [1, 2, 3, 4, 5, 6], window: 120, boost: 7 },
  { id: 'tea',        who: ['Kai', 'Mara'],               task: 'parkSit',      at: [15, 0],  days: null,        window: 40, boost: 14 },
  { id: 'sleds',      who: 'kids',                        task: 'sledRun',      at: [15, 30], days: [5],         window: 60, boost: 16 },
  { id: 'sundayFire', who: 'all',                         task: 'warm',         at: [18, 0],  days: [0],         window: 40, boost: 10 },
  { id: 'cocoaNight', who: ['Pip', 'Juno', 'Milo', 'Dot'], task: 'cocoa',       at: [19, 15], days: null,        window: 40, boost: 8 },
  { id: 'choir',      who: ['Vera', 'Nana', 'Elsie', 'Bram', 'Otto', 'Hugo'], task: 'choir', at: [18, 40], days: [3, 5], window: 50, boost: 16 },
];

const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; };
const mine = (r, name, kid) => (r.who === 'all' ? true : r.who === 'kids' ? !!kid : r.who === 'adults' ? !kid : r.who.includes(name));

/** Each person's own few minutes of jitter, fixed for the day: "about twenty to eight", never to the second and never the same two days running. */
export function onsetMinute(r, name, date) { return r.at[0] * 60 + r.at[1] + Math.round((hash(`${name}|${r.id}|${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`) - 0.5) * 6); }

/** The ritual this person is inside right now (or null). */
export function activeRitual(name, kid, date, rituals = RITUALS) {
  const m = date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60, dow = date.getDay();
  for (const r of rituals) {
    if (!mine(r, name, kid) || (r.days && !r.days.includes(dow))) continue;
    const on = onsetMinute(r, name, date); if (m >= on && m < on + r.window) return r;
  }
  return null;
}

/** Multiplier for a task's weight: the ritual's own task pulls hard, everything else steps aside (errands and the dark are never touched). */
export function ritualMul(name, kid, taskId, date, rituals = RITUALS) {
  const r = activeRitual(name, kid, date, rituals); if (!r) return 1;
  return taskId === r.task || (r.alias && r.alias.includes(taskId)) ? r.boost : 0.3;
}

/** True when this person must NOT start `taskId` right now because it is reserved for somebody else's open appointment. */
export function reservedAgainst(name, kid, taskId, date, rituals = RITUALS) {
  const m = date.getHours() * 60 + date.getMinutes() + date.getSeconds() / 60, dow = date.getDay();
  for (const r of rituals) {
    if (!r.reserve || r.task !== taskId || (r.days && !r.days.includes(dow)) || mine(r, name, kid)) continue;
    const names = Array.isArray(r.who) ? r.who : [];
    for (const n of names) { const on = onsetMinute(r, n, date); if (m >= on - 1 && m < on + r.window) return true; }   // a minute early: whoever is already out there when she steps up is finished by then
  }
  return false;
}
