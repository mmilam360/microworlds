// MACHINE-MAINTAINED activity library (the agent appends/edits here; see scripts/activity-agent.mjs).
// Every entry is data — the compiler in src/activities.js turns it into a village task.
export default [
 {
  "id": "ice-fishing",
  "title": "Sit out on the frozen pond and fish through the ice",
  "kind": "spot",
  "spot": "iceFish",
  "pose": "sit",
  "item": "fishingRod",
  "dur": [
   18,
   30
  ],
  "weight": 1.5,
  "outdoor": true,
  "fx": [
   {
    "at": 7,
    "type": "spark",
    "color": "#bfe8f2",
    "n": 3
   },
   {
    "at": 16,
    "type": "spark",
    "color": "#bfe8f2",
    "n": 4
   }
  ],
  "gives": {
   "fun": 0.03,
   "rest": 0.02
  }
 },
 {
  "id": "bird-feeding",
  "title": "Bring seed to the bird feeder and scatter it",
  "kind": "spot",
  "spot": "birdFeeder",
  "pose": "warm",
  "item": "birdSeedBag",
  "dur": [
   8,
   14
  ],
  "weight": 1.2,
  "outdoor": true,
  "fx": [
   {
    "at": 3,
    "type": "puff",
    "color": "#e8dcc2",
    "n": 3
   },
   {
    "at": 6,
    "type": "puff",
    "color": "#e8dcc2",
    "n": 3
   }
  ],
  "gives": {
   "social": 0.03
  }
 },
 {
  "id": "evening-read",
  "title": "Sit by the fire with a storybook",
  "kind": "spot",
  "spot": "fireSeat",
  "pose": "read",
  "item": "storyBook",
  "dur": [
   14,
   24
  ],
  "weight": 1.4,
  "nightOk": true,
  "gives": {
   "rest": 0.04,
   "fun": 0.02
  }
 },
 {
  "id": "fire-decorate-yi7o",
  "title": "A quiet moment: decorate at the fireSeat",
  "kind": "spot",
  "spot": "fireSeat",
  "pose": "decorate",
  "item": "birdSeedBag",
  "dur": [
   11,
   24
  ],
  "weight": 2,
  "nightOk": false,
  "outdoor": false,
  "fx": [
   {
    "at": 4,
    "type": "puff",
    "color": "#f4f8fc",
    "n": 2
   }
  ],
  "gives": {
   "fun": 0.02,
   "rest": 0.015
  },
  "author": "agent-mutate"
 },
 {
  "id": "fire-warm-trol",
  "title": "A quiet moment: warm at the fireStand",
  "kind": "spot",
  "spot": "fireStand",
  "pose": "warm",
  "item": "birdSeedBag",
  "dur": [
   9,
   18
  ],
  "weight": 1.66,
  "nightOk": false,
  "outdoor": true,
  "fx": [
   {
    "at": 5,
    "type": "spark",
    "color": "#ffd27a",
    "n": 3
   },
   {
    "at": 10,
    "type": "puff",
    "color": "#f4f8fc",
    "n": 2
   }
  ],
  "gives": {
   "fun": 0.02,
   "rest": 0.015
  },
  "author": "agent-mutate"
 },
 {
  "id": "tree-decorate-7hex",
  "title": "A quiet moment: decorate at the tree",
  "kind": "spot",
  "spot": "tree",
  "pose": "decorate",
  "item": "fishingRod",
  "dur": [
   10,
   24
  ],
  "weight": 1.42,
  "nightOk": false,
  "outdoor": true,
  "fx": [
   {
    "at": 4,
    "type": "puff",
    "color": "#f4f8fc",
    "n": 2
   }
  ],
  "gives": {
   "fun": 0.02,
   "rest": 0.015
  },
  "author": "agent-mutate"
 },
 {
  "id": "skate-decorate-jufj",
  "title": "A quiet moment: decorate at the skateBench",
  "kind": "spot",
  "spot": "skateBench",
  "pose": "decorate",
  "dur": [
   9,
   16
  ],
  "weight": 0.95,
  "nightOk": false,
  "outdoor": true,
  "fx": [
   {
    "at": 5,
    "type": "spark",
    "color": "#ffd27a",
    "n": 3
   },
   {
    "at": 10,
    "type": "puff",
    "color": "#f4f8fc",
    "n": 2
   }
  ],
  "gives": {
   "fun": 0.02,
   "rest": 0.015
  },
  "author": "agent-mutate"
 },
 {
  "id": "tree-decorate-o83x",
  "title": "A quiet moment: decorate at the tree",
  "kind": "spot",
  "spot": "tree",
  "pose": "decorate",
  "item": "storyBook",
  "dur": [
   13,
   17
  ],
  "weight": 1.72,
  "nightOk": false,
  "outdoor": true,
  "fx": [],
  "gives": {
   "fun": 0.02,
   "rest": 0.015
  },
  "author": "agent-mutate"
 },
 {
  "id": "fire-crouch-xw38",
  "title": "A quiet moment: crouch at the fireStand",
  "kind": "spot",
  "spot": "fireStand",
  "pose": "crouch",
  "item": "fishingRod",
  "dur": [
   9,
   25
  ],
  "weight": 1.97,
  "nightOk": false,
  "outdoor": true,
  "fx": [
   {
    "at": 5,
    "type": "spark",
    "color": "#ffd27a",
    "n": 3
   },
   {
    "at": 10,
    "type": "puff",
    "color": "#f4f8fc",
    "n": 2
   }
  ],
  "gives": {
   "fun": 0.02,
   "rest": 0.015
  },
  "author": "agent-mutate"
 }
];
