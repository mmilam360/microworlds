// A release owns its settlement history. Reloading is not a new release.
export const GROWTH_RELEASE = 'town-growth-2026-12-15-a';
export function createGrowthState(saved, ids, home, release = GROWTH_RELEASE) {
  if (saved?.release === release && ids.every(id => Number.isInteger(saved.work?.[id]) && saved.work[id] >= 0 && saved.work[id] <= 4)) return saved;
  const ordered = [home, ...ids.filter(id => id !== home)];
  const work = Object.fromEntries(ids.map(id => [id, 0]));
  // Alternate across the layout instead of leaving one whole street empty.
  const starter = [ordered[0], ...ordered.slice(1).filter((_, i) => i % 2 === 0)].slice(0, Math.ceil(ids.length / 2));
  for (const id of starter) work[id] = 4;
  return { release, work, elapsed: 0, completedJobs: 0 };
}
