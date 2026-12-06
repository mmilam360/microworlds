# Happenings: authoring contract

A happening ("scenario") is a small thing that goes right, wrong or strange in the village. The engine is `src/happenings.js`;
scenarios live in `src/happenings/<module>.js`. Real examples to copy: `sport.js` (kickabout) and `disaster.js` (windstorm + damage kinds).
The `recover` scenario (engine) already sends crews to repair anything left in the ledger.

## Shape

```js
export default function register(R) {
  const { kit, geo } = R;
  R.damageKind('fallenFence', { build(item, kit) { /* Group at origin */ }, repair: { tool: 'hammer', pose: 'hammer', crew: 2, dur: [14, 26], rate: 5, y: 0.4 } });
  R.upgradeKind('flowerBox', { build(u, kit) { /* Group */ } });          // permanent improvement; disasters may wreck it -> rubble -> rebuilt
  R.scenario({
    id: 'kickabout', cat: 'sport', maxDur: 170, cooldown: 420,            // cooldown: seconds before THIS id may run again
    watch: 1.3, dormant: 0.35,                                             // weight multiplier when a person is / is not at the frame (0 = never unwatched)
    major: false,                                                          // true = at most one major thing at a time (disasters, big parades)
    weight: (c) => (c.night > 0.65 || c.stormy ? 0 : 1) * (c.free >= 2 ? 1 : 0),
    *run(H, c) { ...generator... },
  });
}
```

`c` (context): `t night precip precipI wind thunder fog hour day month mood watched watchT audience people damage damageCount upgrades free active activeCats lastCat sinceEnd sinceDisaster snowy rainy stormy`.
Weights must be PURE (called often). `c.free` = villagers available to be claimed.

## The generator

`*run(H, c, opts)` yields what it waits for: a number (seconds), a function (until truthy), `H.walk(..)` / `H.walkAll(..)` / `H.drive(..)`, or an array of those (all).
If it cannot cast the scene (not enough free people) it simply `return`s before yielding anything: the engine treats that as "never happened" and picks something else.
Everything a run touches is released automatically when it ends - finished, thrown, or past `maxDur`: claimed people, props, weather, listeners.
What it may leave behind on purpose: ledger items (damage / upgrades). Nothing else.

### H helpers (see makeH in happenings.js)
- people: `H.actors(n, {kid, near, fuzz, within, min, prefer, only, exclude, home, errands})` claims free villagers (returns array or null). Kids: `ch.kid`.
- movement: `H.walk(ch, pt, {run, speed, tol, yaw, travelPose, timeout})` real brain pathing (routes around houses). `H.walkAll([[ch,pt],...])`. `H.streetPt({z0,z1})`, `H.nearestHouse(pt)`, `H.randomHouse()`, `geo.houses[i] = {id,p,door,yaw}`, `geo.plazaPt`, `geo.fire`, `geo.pond`, `geo.snap(pt)`, `geo.inRect(r)`.
- body: `H.pose(ch, name)` (any key of GESTURE/LOOP in kaykitrig.js, e.g. idle crouch cheer kick hammer sweep swing lie collapsed kneel ride sitDown lift jump hurt dodgeL dodgeR spin point cast run), `H.face(ch, ptOrYaw)`, `H.look`, `H.item(ch, mesh, 'A'|'B')` (hand-held, auto-released), `H.react(ch, 'startle'|'notice'|...)`, `H.notice(pt)`.
- work: `H.work(ch, {x,y,z}, {rate, amp, lean})` does the hammering/digging motion every frame until `H.stopWork(ch)` (the poses `hammer`/`sweep`/`crouch` pair with it).
- props: `H.prop(mesh, {at, yaw, y, keep})` adds to the world for the run. `H.drop(mesh)`. `H.drive(mesh, [pts], {speed, yawOff, onStep})` moves + turns a prop along a path. `H.each((dt, t) => ...)` per-frame hook (return true to stop).
- world: `H.world.gust(i)`, `H.world.noise(l)`, `H.world.quake(s)`, `H.weather({precip:'snow'|'rain'|'none', intensity, clouds, wind, thunder, fog})` (restored at the end), `H.world.fx.puff(...)`, `H.kick(x,z,n)` (dust/snow), `H.puff`.
- ledger: `H.ledger.add(kind, {x,z,yaw,sev})`, `.upgrade(kind, {x,z,yaw})`, `.wreck(upgrade)`, `.count(kind)`, `.fix(item)`. Damage persists across reloads (director.state.town) until the recover crews fix it. Upgrades persist forever.
- `H.chance(p)`, `H.onEnd(fn)`, `H.log(msg)`, `H.wait(sec)`, `H.until(fn, timeout)`.

### Props
`kit` (src/happenings/kit.js) has ball, crate, barrel, plank, fencePanel, ladder, cart, snowPile, flag, lantern, stretcher, cross, tarp and hand tools (shovel hammer broom saw bucket rake paintbrush paintPot). Build your own in your module from `rbox cyl ball cone` (src/shapes.js) if only your scenarios need it - do NOT edit kit.js. Origin on the ground, facing +Z. Villager scale: about 1.5 tall, door 2.2.

## Rules (the QA battery enforces them)
1. Scenario is started by `H.force(id)` in a clean day with `qa/happenings.mjs IDS=yourid`: it must END ITSELF (reason `done`), within `maxDur`.
2. After it ends: nobody scripted/frozen, nobody holding an item, nobody left lying/kneeling/riding, nobody floating, no leaked objects, no NaN, no page errors.
3. Never mutate the world outside `H`/`ledger` (no direct scene edits, no globals). Nothing may skip a hard reset: damage is repaired by crews, not by deleting.
4. Randomise: counts, order, who, how it ends (a branch of 2-3 outcomes is better than a script). No two runs should read the same.
5. Cast with `H.actors`, use `kid:true` for children, make `weight` respect night/weather/crowding, and give the unwatched weight (`dormant`) 0 for anything loud or big.
6. Do not write emoji or text overlays. No customer-visible copy.
7. Character count: 12+ villagers exist, 3 run at once, keep each scene to 1-5 actors.

## Run & look
- `node qa/happenings.mjs` (needs `npm run dev` / server on :5173; `IDS=a,b SOAK=0` to focus; `SHARD=1/3`).
- `node qa/hap-shot.mjs <id> --at=4,10,20 [--mode=night] [--weather=snow] [--full]` writes crops to `qa/out/hap-<id>-<s>.png`. LOOK at them (vision) and fix what is wrong: floating props, clipping, wrong facing, nobody reacting.
