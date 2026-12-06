// The happenings modules. Each file exports default function register(R) and calls R.scenario / R.damageKind / R.upgradeKind.
// A module that throws while registering is logged and skipped; it cannot take the town down.
import sport from './sport.js';
import emergency from './emergency.js';
import disaster from './disaster.js';
import construction from './construction.js';
import visitors from './visitors.js';
import community from './community.js';
import animals from './animals.js';
import transport from './transport.js';
import upkeep from './upkeep.js';

export default [sport, emergency, disaster, construction, visitors, community, animals, transport, upkeep];
