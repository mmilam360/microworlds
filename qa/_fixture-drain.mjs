// Browser-installed test fixture boundary. Resets may not hide an in-flight physical inventory.
// Serialize with page.addInitScript(installFixtureDrain), then call window.__mwDrain() BEFORE
// overriding a brain, position, visibility, clock phase or world.update. Errors are never cleared.
export function installFixtureDrain() {
  window.__mwDrain = () => {
    const w = window.__mw.world, H = w.theme.props.happenings;
    const tasks = w.theme.tasks.filter((t) => ['buildProject','repairHouse','marketRun','postRound','woodRun'].includes(t.id));
    const weights = tasks.map((t) => t.weight);
    try {
      for (const task of tasks) task.weight = () => 0;
      H.stop();
      for (let i = 0; i < 12000 && H.runs.length; i++) w.update(.05);
      if (H.runs.length) throw new Error('fixture cannot reset a world with active physical inventory');
    } finally { tasks.forEach((task, i) => { task.weight = weights[i]; }); }
  };
}
