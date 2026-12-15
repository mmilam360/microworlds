# Scenario quality evidence audit

Historical evidence against current manifest; no current-build runtime certification.

Completion and quality are separate. Unknown evidence is never a pass.

## Counts

```json
{
  "scenarios": 101,
  "trace_files": 103,
  "scenarios_with_trace": 101,
  "scenarios_with_visual_verdict": 99,
  "scenarios_with_spec": 97,
  "scenarios_with_existing_shots": 99,
  "primary_shots": 1329,
  "completion": {
    "pass": 101
  },
  "historical_visual_verdict": {
    "fail": 80,
    "weak": 18,
    "pass": 1
  },
  "trace_dimensions": {
    "animation": {
      "unverified": 101
    },
    "action": {
      "supported": 88,
      "unverified": 13
    },
    "props": {
      "conditional-supported": 1,
      "supported": 74,
      "not-required": 26
    },
    "dwell": {
      "supported": 63,
      "gap": 38
    },
    "ending": {
      "supported-proxy": 80,
      "unverified": 21
    }
  },
  "gap_counts": {
    "trace:animation:unverified": 101,
    "visual:why": 84,
    "visual:do": 97,
    "visual:end": 82,
    "visual:fail": 80,
    "trace:dwell:gap": 38,
    "trace:ending:unverified": 21,
    "trace:action:unverified": 13,
    "visual:dwell": 48,
    "visual:weak": 18,
    "missing-spec": 4,
    "missing-visual-verdict": 2
  },
  "quality_certified": 0,
  "current_build_verified": 0
}
```

## Per-scenario evidence and gaps

| Scenario | Completion | Trace props | Trace dwell (s) | Historical visual | Spec | Gaps |
|---|---|---|---:|---|---|---|
| recover | pass | conditional-supported | 19.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| foxInTheCoop | pass | supported | 16.0 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:fail |
| deerCrossing | pass | not-required | 0 | fail | proposal | trace:dwell:gap, trace:ending:unverified, trace:action:unverified, trace:animation:unverified, visual:why, visual:do, visual:fail |
| ducksAtThePond | pass | supported | 4.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| catOnTheRoof | pass | supported | 0 | fail | proposal | trace:dwell:gap, trace:action:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| goatEscapes | pass | supported | 0.5 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| owlWatcher | pass | supported | 5.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| squirrelRaid | pass | supported | 30.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| snowDog | pass | supported | 1.0 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| townMeeting | pass | supported | 7.5 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| wedding | pass | supported | 6.75 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| funeralBell | pass | supported | 13.75 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| bakeSale | pass | supported | 21.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| fireSongs | pass | supported | 12.25 | fail | proposal | trace:animation:unverified, visual:do, visual:end, visual:fail |
| snowAngels | pass | not-required | 3.5 | fail | proposal | trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| lanternWalk | pass | supported | 1.0 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| danceInPlaza | pass | supported | 9.5 | fail | proposal | trace:animation:unverified, visual:do, visual:end, visual:fail |
| storytimeAtFire | pass | supported | 8.0 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| argueAtMarket | pass | supported | 21.5 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| giftExchange | pass | supported | 4.5 | fail | proposal | trace:animation:unverified, visual:do, visual:dwell, visual:fail |
| toast | pass | supported | 5.5 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| fenceBuild | pass | supported | 3.75 | weak | missing | trace:animation:unverified, visual:why, visual:do, visual:weak, missing-spec |
| repaintHouseDoor | pass | supported | 12.75 | weak | proposal | trace:animation:unverified, visual:do, visual:weak |
| flowerBoxes | pass | supported | 4.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| lampInstall | pass | supported | 4.25 | weak | proposal | trace:animation:unverified, visual:why, visual:do, visual:weak |
| wellRepair | pass | supported | 6.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| signHang | pass | supported | 3.75 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| benchBuild | pass | supported | 11.5 | weak | proposal | trace:animation:unverified, visual:why, visual:do, visual:weak |
| shedRaise | pass | supported | 10.75 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| chimneySweep | pass | supported | 5.5 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| gardenBed | pass | supported | 4.75 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| cartRepair | pass | supported | 6.0 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:fail |
| archBuild | pass | supported | 7.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| woodpileStack | pass | supported | 2.5 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| whitewash | pass | supported | 4.0 | weak | proposal | trace:animation:unverified, visual:do, visual:weak |
| windstorm | pass | not-required | 0 | missing | missing | trace:dwell:gap, trace:action:unverified, trace:animation:unverified, missing-visual-verdict, missing-spec |
| blizzard | pass | not-required | 0 | fail | proposal | trace:dwell:gap, trace:action:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| snowfallDigOut | pass | supported | 12.0 | weak | proposal | trace:animation:unverified, visual:do, visual:weak |
| thunderRain | pass | not-required | 0 | fail | proposal | trace:dwell:gap, trace:action:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| lightningStrike | pass | not-required | 0 | fail | proposal | trace:dwell:gap, trace:action:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| flood | pass | supported | 7.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| hailstorm | pass | not-required | 0 | fail | proposal | trace:dwell:gap, trace:ending:unverified, trace:action:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| fogBank | pass | supported | 0 | fail | proposal | trace:dwell:gap, trace:action:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| coldSnap | pass | supported | 22.5 | weak | proposal | trace:animation:unverified, visual:do, visual:end, visual:weak |
| thaw | pass | not-required | 0 | missing | missing | trace:dwell:gap, trace:action:unverified, trace:animation:unverified, missing-visual-verdict, missing-spec |
| fenceCollapse | pass | not-required | 0 | fail | proposal | trace:dwell:gap, trace:action:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| roofSlide | pass | not-required | 0 | fail | proposal | trace:dwell:gap, trace:action:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| stormWreck | pass | not-required | 0 | fail | proposal | trace:dwell:gap, trace:ending:unverified, trace:action:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| armyMarch | pass | supported | 74.5 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| slipOnIce | pass | not-required | 13.0 | fail | proposal | trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| slipAmbulance | pass | supported | 41.75 | weak | proposal | trace:animation:unverified, visual:do, visual:end, visual:weak |
| fainting | pass | supported | 16.75 | weak | proposal | trace:animation:unverified, visual:do, visual:end, visual:dwell, visual:weak |
| chimneyFire | pass | supported | 5.5 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| runawayCart | pass | not-required | 0.75 | fail | proposal | trace:dwell:gap, trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| lostChild | pass | supported | 27.5 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| fallenFromLadder | pass | supported | 1.25 | weak | proposal | trace:dwell:gap, trace:animation:unverified, visual:do, visual:end, visual:weak |
| iceCrack | pass | supported | 20.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| dogSnatch | pass | supported | 1.25 | fail | proposal | trace:dwell:gap, trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| frozenPump | pass | supported | 6.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| lanternSpill | pass | supported | 1.25 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| doctorVisit | pass | supported | 0.5 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| kickabout | pass | supported | 2.5 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| snowballFight | pass | not-required | 11.75 | fail | proposal | trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| snowmanContest | pass | supported | 22.75 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| tugOfWar | pass | supported | 12.25 | weak | proposal | trace:animation:unverified, visual:do, visual:weak |
| hopscotch | pass | supported | 2.25 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| leapfrog | pass | not-required | 11.0 | fail | proposal | trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| racesToTheFire | pass | not-required | 1.75 | fail | proposal | trace:dwell:gap, trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| hoopRolling | pass | supported | 0.75 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| kiteFlying | pass | supported | 15.0 | weak | proposal | trace:animation:unverified, visual:why, visual:do, visual:weak |
| tagChase | pass | not-required | 8.75 | fail | proposal | trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| skippingRope | pass | supported | 8.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| iceSlideLine | pass | not-required | 0.25 | fail | proposal | trace:dwell:gap, trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| bicycleRide | pass | not-required | 0 | weak | proposal | trace:dwell:gap, trace:ending:unverified, trace:animation:unverified, visual:why, visual:end, visual:weak |
| sleighPass | pass | not-required | 1.25 | fail | proposal | trace:dwell:gap, trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| handcartDelivery | pass | supported | 1.75 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| wheelbarrowSnow | pass | supported | 4.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| ponyRide | pass | not-required | 0.25 | pass | missing | trace:dwell:gap, trace:ending:unverified, trace:animation:unverified, missing-spec |
| velocipede | pass | not-required | 0.5 | fail | proposal | trace:dwell:gap, trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| carriageArrival | pass | supported | 13.5 | weak | proposal | trace:animation:unverified, visual:do, visual:dwell, visual:weak |
| porterTrunks | pass | supported | 0.25 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| ropeSwingSled | pass | not-required | 0.25 | fail | proposal | trace:dwell:gap, trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| boatOnPond | pass | supported | 0.25 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| gutterClear | pass | supported | 5.0 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| stoopSweeping | pass | supported | 5.75 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| windowWash | pass | supported | 10.5 | weak | proposal | trace:animation:unverified, visual:why, visual:do, visual:weak |
| laundryLine | pass | supported | 1.75 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| tarpOverStall | pass | supported | 6.5 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| lampLighterRound | pass | supported | 1.25 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| peddlerCart | pass | supported | 15.75 | weak | proposal | trace:animation:unverified, visual:do, visual:end, visual:weak |
| travelingMusician | pass | supported | 20.5 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| mysteryParcel | pass | supported | 11.25 | weak | proposal | trace:animation:unverified, visual:why, visual:do, visual:weak |
| lostTraveler | pass | supported | 6.25 | fail | proposal | trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| theStatue | pass | not-required | 16.25 | fail | proposal | trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| fortuneTeller | pass | supported | 13.25 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| puppetShow | pass | supported | 21.75 | weak | proposal | trace:animation:unverified, visual:do, visual:weak |
| mailCoach | pass | supported | 0.25 | fail | proposal | trace:dwell:gap, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| bearAtTheEdge | pass | not-required | 0 | fail | proposal | trace:dwell:gap, trace:ending:unverified, trace:action:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| strangeLights | pass | not-required | 26.5 | fail | proposal | trace:ending:unverified, trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
| tinkerAndKettle | pass | supported | 6.0 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:dwell, visual:fail |
| wanderingPhotographer | pass | supported | 7.0 | fail | proposal | trace:animation:unverified, visual:why, visual:do, visual:end, visual:fail |
