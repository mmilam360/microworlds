// Visiting strangers (pedlar, minstrel, fortune teller, a lost traveller...) are real people: the same KayKit rig, walk cycle and
// Brain as the villagers, so they path round houses, benches and the fire, villagers steer round them, and they carry their gear in
// their hands. They are NOT part of world.characters (that stays the 18-villager cast: tests, the director and the instanced shadow
// batch count on it); while a visitor scenario has one, it is a registered body (world.bodies) that everybody steers around, and
// it lives in world.guestGroup. The four rigs are allocated once on first visit and parked off-screen between visits.
//   guest.guest === true, guest.guestLook = look id, guest.brain.guest = true (never picks its own task: it only walks what H.walk gives it)
import { KayKitCharacter, KAYKIT_CAST, rigReady } from './kaykitrig.js';
import { Character } from './characters.js';
import { Brain } from './brain.js';

// Every look has an explicit outfit hat OR a hood: a Mage rig with no outfit hat shows its native pointed wizard hat, and that is
// exactly the figure the viewer could not read ("a wizard walks through town and turns round").
export const GUEST_LOOKS = [
  { id: 'wayfarer', model: 'Rogue_Hooded', tint: 0xcfd8e4, skin: '#e0b08c', hat: null },
  { id: 'pedlar', model: 'Barbarian', tint: 0xe9d3b0, skin: '#d9a06b', hat: { type: 'top', color: '#6a4a2a' } },
  { id: 'minstrel', model: 'Rogue', tint: 0xf3dcae, skin: '#f0c4a0', hat: { type: 'beanie', color: '#b8860b' } },
  { id: 'madame', model: 'Mage', tint: 0xd8c4ee, skin: '#c98f66', hat: { type: 'beanie', color: '#6a1a4a' } },
];

export function makeGuestPool(world) {
  const all = [];
  // No unused rig may consume the town's spawn RNG or pre-empt asset setup.
  // Allocate on first request, then recycle the same four rigs throughout the day.
  let initialized = false;
  function prepare() {
    if (initialized) return;
    initialized = true;
    for (const look of GUEST_LOOKS) {
    const name = 'Guest_' + look.id;
    KAYKIT_CAST[name] ||= { model: look.model, tint: look.tint };
    const spec = { name, kid: false, skin: look.skin, hair: '#3a2a1a', hairStyle: 'short' };
    const outfit = { top: '#5a6a7a', bottom: '#3a3f55', shoe: '#2b2b36', hat: look.hat };
    let ch;
    try { ch = rigReady(name) ? new KayKitCharacter(spec, outfit) : new Character(spec, outfit); } catch (e) { console.warn('[guests] rig for ' + name + ' unavailable: ' + e.message); continue; }
    ch.guest = true; ch.guestLook = look.id; ch.hidden = true; ch.root.visible = false;
    ch.root.position.set(0, -50, 0);                         // parked well below the street; never rendered while hidden
    const brain = new Brain(ch, world); brain.guest = true; brain.frozen = true; brain.timer = 1e9;
    world.guestGroup.add(ch.root);
    all.push(ch);
    }
  }
  const busy = new Set(), neutral = new WeakMap();
  function resetPose(g) {
    const pose = neutral.get(g);
    if (!pose) return;
    g.update = pose.update;
    g.root.rotation.x = pose.x;
    if (g.j?.rig) g.j.rig.rotation.x = pose.rigX;
  }
  return {
    all, resetPose,
    /** a free guest, preferring the listed looks; null when every rig is out. */
    take(prefer = []) {
      prepare();
      const free = all.filter((g) => !busy.has(g));
      const g = prefer.map((id) => free.find((f) => f.guestLook === id)).find(Boolean) || free[0] || null;
      if (g) {
        if (!neutral.has(g)) neutral.set(g, { update: g.update, x: g.root.rotation.x, rigX: g.j?.rig?.rotation.x ?? 0 });
        busy.add(g);
      }
      return g;
    },
    give(g) { resetPose(g); busy.delete(g); },
    busyCount: () => busy.size,
  };
}
