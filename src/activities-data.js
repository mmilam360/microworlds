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
 }
];
