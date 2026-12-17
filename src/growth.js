import * as THREE from 'three';
import { createGrowthState } from './growth-state.js';
import { makeProp } from './props.js';

// Construction is earned at the plot, not inferred from the calendar on reload.
export function makeTownGrowth(world, theme) {
  const { layout, plateMat } = theme.growthSource;
  const ids = layout.doors.map(d => d.house);
  const dir = world.director;
  const state = dir.state.growth = createGrowthState(dir.state.growth, ids, layout.home);
  dir.dirty = true;
  const allObstacles = theme.obstacles.slice();
  const allPois = theme.pois.slice();
  // Door indexes are persisted parcel addresses. Filter when selecting a destination, never renumber them.
  const allHouses = theme.props.happenings.geo.houses.slice();
  const originalDoorFor = theme.doorFor;
  const sites = ids.map(id => {
    const obstacle = allObstacles.find(o => o.name === id);
    const door = theme.doors.find(d => d.house === id);
    const group = new THREE.Group(); group.name = `construction:${id}`; theme.group.add(group);
    const x = (obstacle.x0 + obstacle.x1) / 2, z = (obstacle.z0 + obstacle.z1) / 2;
    const w = obstacle.x1 - obstacle.x0, d = obstacle.z1 - obstacle.z0;
    group.position.set(x, world.groundY(x, z), z);
    const add = (width, height, depth, px, py, pz, color) => {
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, height, depth), new THREE.MeshStandardMaterial({ color, roughness: 1 }));
      mesh.position.set(px, py, pz); mesh.castShadow = true; mesh.receiveShadow = true; group.add(mesh); return mesh;
    };
    const foundation = add(w, 0.2, d, 0, 0.1, 0, '#b4a28d');
    const frame = [];
    for (const px of [-w / 2, w / 2]) for (const pz of [-d / 2, d / 2]) frame.push(add(0.16, 2.7, 0.16, px, 1.5, pz, '#bd8854'));
    const beams = [add(w + 0.2, 0.18, 0.18, 0, 2.8, -d / 2, '#bd8854'), add(w + 0.2, 0.18, 0.18, 0, 2.8, d / 2, '#bd8854')];
    return { id, obstacle, door, group, foundation, frame, beams };
  });
  // Outer streets extend past the area used for ambient spawns and framing.
  const b = theme.bounds, porches = sites.map(s => s.door.porch);
  theme.movementBounds = {
    minX: Math.min(b.minX, ...porches.map(p => Math.floor(p.x) - 2)),
    maxX: Math.max(b.maxX, ...porches.map(p => Math.ceil(p.x) + 2)),
    minZ: Math.min(b.minZ, ...porches.map(p => Math.floor(p.z) - 2)),
    maxZ: Math.max(b.maxZ, ...porches.map(p => Math.ceil(p.z) + 2)),
  };
  const isBuilt = id => !ids.includes(id) || state.work[id] === 4;
  let active = null;
  const replace = (array, values) => array.splice(0, array.length, ...values);
  function refresh() {
    // Keep live snow, debris and project blockers; only the house footprints belong to growth.
    replace(theme.obstacles, [...theme.obstacles.filter(o => !ids.includes(o.name)),
      ...allObstacles.filter(o => ids.includes(o.name) && state.work[o.name] > 0)]);
    replace(theme.props.happenings.geo.houses, allHouses.filter(d => isBuilt(d.house)));
    replace(theme.pois, allPois.filter(p => !sites.some(s => !isBuilt(s.id) && Math.hypot(p.x - s.door.porch.x, p.z - s.door.porch.z) < 2)));
    world._nav = null;
    theme.growthSource.refreshRoofs(isBuilt);
    const u = plateMat.uniforms;
    u.uGrowthCount.value = sites.filter(s => !isBuilt(s.id)).length;
    sites.forEach((s, i) => { u.uBuilt.value[i + 1] = Number(isBuilt(s.id)); });
    for (const s of sites) {
      const stage = state.work[s.id];
      s.group.visible = stage > 0 && stage < 4;
      s.frame.forEach(m => { m.visible = stage >= 2; });
      s.beams.forEach(m => { m.visible = stage >= 3; });
    }
    dir.dirty = true;
  }
  theme.doorFor = ref => { const d = originalDoorFor(ref); return isBuilt(d?.house) ? d : null; };
  refresh();
  const current = () => sites.find(s => state.work[s.id] < 4) || null;
  function update(dt) { state.elapsed += dt; }
  function due() {
    if (active || state.elapsed < 120) return false;
    const completed = Math.floor(state.completedJobs / 4);
    return state.elapsed >= completed * 1800 && !!current();
  }
  theme.tasks.push({
    id: 'buildTown', errand: true, outdoor: true, micro: false, dur: [7, 10], pose: 'hammer',
    weight: c => due() && c.daylight > 0.45 && !c.ch.skatesOn && !c.ch.kid ? 5.5 : 0,
    waypoints(c, w, ch, br) {
      if (!due()) return null;
      const site = current();
      // Some painted porches intersect scenery. Keep the builder clear of the new foundation too.
      const p = site.door.porch, o = site.obstacle;
      let workPoint;
      for (let r = 0; r <= 1.25 && !workPoint; r += 0.125) {
        for (let i = 0; i < 16; i++) {
          const a = i * Math.PI / 8;
          const x = p.x + r * Math.cos(a), z = p.z + r * Math.sin(a);
          if (x > o.x0 - 0.6 && x < o.x1 + 0.6 && z > o.z0 - 0.6 && z < o.z1 + 0.6) continue;
          if (w.free({ x, z })) { workPoint = { x, z }; break; }
        }
      }
      if (!workPoint) return null;
      br.st.workPoint = workPoint;
      br.st.site = site;
      active = { house: site.id, stage: state.work[site.id], villager: ch.name, phase: 'travel' };
      return [{ ...workPoint, tol: 0.15 }];
    },
    enter(ch, w, br) {
      const { site, workPoint } = br.st, stage = active.stage;
      active.phase = 'fetch'; br.st.handoff = true;
      const run = theme.props.happenings.routine(ch, 'buildTown', function* (H) {
        H.onEnd(() => { active = null; });
        const load = yield H.fetchFromStand(ch, () => makeProp('hammer'), { stand: H.supplyStand(site.door.porch), hand: 'A' });
        if (!(yield H.walk(ch, workPoint, { tol: 0.15 }))) throw new Error('town builder could not reach plot');
        active.phase = 'work'; H.face(ch, site.door.interior);
        H.pose(ch, 'hammer');
        yield H.wait(18);
        // Wait until the new foundation is clear; never grow solid walls around a passer-by.
        let clear = false;
        for (let i = 0; i < 30; i++) {
          clear = !world.bodies.some(c => !c.hidden && c.x > site.obstacle.x0 - 0.4 && c.x < site.obstacle.x1 + 0.4 && c.z > site.obstacle.z0 - 0.4 && c.z < site.obstacle.z1 + 0.4);
          if (clear) break;
          yield H.wait(1);
        }
        if (clear && state.work[site.id] === stage) { state.work[site.id]++; state.completedJobs++; refresh(); dir.save(); }
        active.phase = 'return';
        yield H.returnToOrigin(ch, load);
      }, { maxDur: 600 });
      if (!run) { br.st.handoff = false; br.endTask('invalid'); active = null; }
    },
    exit(ch, w, br) {
      if (!br.st.handoff && active?.villager === ch.name) active = null;
    },
  });
  return { state, sites, isBuilt, update, refresh, get active() { return active; }, snapshot: () => ({ release: state.release, total: ids.length, built: sites.filter(s => isBuilt(s.id)).length, elapsed: state.elapsed, jobs: state.completedJobs, active, stages: { ...state.work } }) };
}
