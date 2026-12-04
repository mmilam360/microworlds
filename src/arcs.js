// Story arcs: slow, small dramas between a few villagers that unfold over days and show ONLY through props and poses (no text, ever).
// An arc is a persisted state machine whose beats are tied to the calendar day. At most two run at once, nobody is in two at once, and each
// kind rests for days after it ends, so there is nearly always something going on and never the same thing twice in a row.
// Pure logic (unit-tested in tests/arcs.test.js). The world turns the phase an arc is in into tasks and props (see src/victorian.js).

export const ARCS = {
  // Bram is poorly and keeps indoors. Neighbours carry covered bowls to his door, one or two a day, and a stack builds on the step.
  // On the last day he is up again; everybody who helped gathers at the fire.
  soup: { id: 'soup', cast: ['Bram'], helpers: ['Mara', 'Nana', 'Rudi', 'Elsie', 'Otto', 'Vera'], days: 6, rest: 8 },
  // Two neighbours keep meeting on the pond bench. After the fourth meeting a lantern is hung on the post beside it, and it stays lit for a week.
  lantern: { id: 'lantern', cast: ['Mara', 'Kai'], days: 5, rest: 10, meetings: 4 },
};

export function makeArcState(saved) {
  return { active: [], done: [], ...(saved || {}), active: [...(saved?.active || [])], done: [...(saved?.done || [])] };
}

const inCast = (state, name) => state.active.some((a) => ARCS[a.id].cast.includes(name));

/** Advance the calendar: finish what has run its course, then maybe begin something new. rand() in [0, 1). */
export function tickArcs(state, day, rand = Math.random, kinds = Object.keys(ARCS)) {
  const out = { started: [], finished: [] };
  for (const a of [...state.active]) {
    if (day - a.start >= ARCS[a.id].days) { state.active.splice(state.active.indexOf(a), 1); state.done.push({ id: a.id, end: day }); if (state.done.length > 30) state.done.shift(); out.finished.push(a.id); }
  }
  if (state.active.length >= 2) return out;
  const free = kinds.filter((k) => {
    const def = ARCS[k]; if (state.active.some((a) => a.id === k)) return false;
    if (def.cast.some((n) => inCast(state, n))) return false;
    const last = [...state.done].reverse().find((d) => d.id === k);
    return !last || day - last.end >= def.rest;
  });
  // one new story at a time, and not on a whim every day: a story is likelier the longer the village has been quiet
  const quiet = state.active.length === 0;
  if (free.length && rand() < (quiet ? 0.85 : 0.3)) {
    const id = free[Math.floor(rand() * free.length) % free.length];
    state.active.push({ id, start: day, meetings: 0, gave: {}, hung: false }); out.started.push(id);
  }
  return out;
}

export const arcOf = (state, id) => state.active.find((a) => a.id === id) || null;

/** What the soup story looks like today: 'sick' (days 0-4), 'recover' (the last day). */
export function soupPhase(a, day) { const d = day - a.start; return d >= ARCS.soup.days - 1 ? 'recover' : 'sick'; }

/** Is this person a helper who has not yet brought soup today? One bowl per helper per day, at most 2 helpers a day. */
export function canBringSoup(a, name, day) {
  if (!ARCS.soup.helpers.includes(name)) return false;
  const d = day - a.start; if (d < 1 || d >= ARCS.soup.days - 1) return false;
  if (a.gave[name] === day) return false;
  return Object.values(a.gave).filter((g) => g === day).length < 2;
}

export function noteBowl(a, name, day) { a.gave[name] = day; }
export const bowlsToday = (a, day) => Object.values(a.gave).filter((g) => g === day).length;

/** The lantern story: meetings are counted when a cast member finishes a bench sit while the other one is also sitting. */
export function noteMeeting(a, day) { if (a.meetings < ARCS.lantern.meetings) a.meetings++; return a.meetings; }
export const lanternHung = (a) => a.meetings >= ARCS.lantern.meetings;
