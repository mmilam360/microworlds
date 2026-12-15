// Forced-scenario fixture only. Ordinary errands keep their real lifecycle and inventory.
export const routineTaskIds = ['buildTown', 'buildProject', 'repairHouse', 'marketRun', 'postRound', 'woodRun'];

// Pass as page.evaluate(quietScenarios). Do not close over Node/module state.
export function quietScenarios({ seconds = 1200 } = {}) {
  const w = window.__mw.world, H = window.__mw.happenings;
  const ids = ['buildTown', 'buildProject', 'repairHouse', 'marketRun', 'postRound', 'woodRun'];
  H.setMode('off');
  const pending = () => w.characters.filter((c) => ids.includes(c.brain.task?.id));
  const runs = new Set(H.runs), oldHistory = new Set(H.history);
  let ticks = 0;
  while (H.runs.length || pending().length) {
    if (ticks++ >= seconds * 20) throw new Error('fixture could not finish inventory normally: ' + JSON.stringify({
      runs: H.runs.map((r) => ({ id: r.id, task: r.def.id, actors: [...r.actors].map((c) => c.name), props: r.props.map((p) => p.uuid) })),
      pending: pending().map((c) => ({ name: c.name, task: c.brain.task?.id, state: c.brain.state, held: c.item?.uuid })),
    }));
    for (const r of H.runs) runs.add(r);
    w.update(0.05);
    for (const r of H.runs) runs.add(r);
  }
  const completed = H.history.filter((h) => !oldHistory.has(h));
  if (completed.length >= 120) throw new Error('fixture history overflow: inventory audit incomplete');
  for (const r of [...runs, ...completed]) {
    if (r.reason !== 'done' || !r.ok || r.conservation.violations.length) throw new Error('fixture inventory did not complete cleanly: ' + JSON.stringify({
      id: r.def?.id || r.id, reason: r.reason, ok: r.ok, violations: r.conservation.violations,
    }));
  }
  const sticky = w.characters.filter((c) => c.brain.frozen || c.brain.scripted || c.brain.task?.hap);
  if (sticky.length) throw new Error('fixture has orphaned actors: ' + sticky.map((c) => c.name + ':' + (c.brain.task?.id || c.brain.state)).join(','));
  return { ticks, completed: completed.map((h) => ({ id: h.id, reason: h.reason, ok: h.ok, conservation: h.conservation })) };
}
