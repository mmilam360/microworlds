# The 100 happenings

Module -> file in src/happenings/. IDs are camelCase and unique. `cat` is the scheduler category. W = watched-only (dormant weight 0), M = major (one at a time),
D = leaves damage in the ledger (the recover crews repair it), U = leaves a permanent upgrade. Setting: snowy Victorian village; 12+ villagers incl. kids; a plaza with
a fire, a pond, a street with ~10 houses, a clock. Existing day-to-day tasks (skate, sled, choir, roast, post round, market run, house repair/build projects) already exist; do not duplicate them.

## sport.js (play, 12) - cat sport
1. kickabout (DONE, reference) 2. snowballFight - two sides, throws, one gets hit and flops 3. snowmanContest - two teams race to build, judge picks 4. tugOfWar - 2v2 along a rope
5. hopscotch - kids chalk then hop 6. leapfrog - three kids in a line 7. racesToTheFire - 3 villagers sprint to the plaza fire, winner cheers, loser slumps
8. hoopRolling - kid rolls a barrel hoop down the street 9. kiteFlying - kid + adult, kite on a line (wind permitting) 10. tagChase - kids tag each other, one frozen "it"
11. skippingRope - two turn, one jumps 12. iceSlideLine - kids take a running slide along an icy patch, someone wipes out

## emergency.js (accidents & rescue, 12) - cat emergency
13. slipOnIce - someone falls, passers help them up (minor) 14. slipAmbulance - bad fall: crowd gathers, a villager runs for the doctor, a stretcher cart arrives
(kit.cart + kit.stretcher), they carry the person off W 15. fainting - someone faints at the market, others fan them 16. chimneyFire - smoke from a house, bucket chain from the pond
17. runawayCart - an empty cart rolls down the street, people dive aside, one catches it 18. lostChild - kid cries on the street, adult comforts, parent runs up
19. fallenFromLadder - painter drops off a ladder, groans, others carry W 20. iceCrack - someone on the pond ice cracks through to the knees, pulled out with a plank
21. dogSnatch - a dog steals a hat/food, a chase 22. frozenPump - the pump freezes, a crowd hacks at it, it bursts 23. lanternSpill - spilled oil flare, stamped out
24. doctorVisit - doctor walks with a bag to a house, door opens, stays inside

## disaster.js (weather & disaster, 14) - cat disaster / weather
25. windstorm (DONE, reference) 26. blizzard M D - whiteout 90 s, everyone heads indoors, drifts across the street (damage 'drift'), crews dig out
27. snowfallDigOut M D - heavy snowfall leaves drifts at doors, villagers shovel their way out 28. thunderRain M - rain storm, umbrellas/hoods up, people run for cover, puddles
29. lightningStrike M D - a bolt hits a tree/pole, fallen branch, everyone flinches 30. flood M D - pond overflows a little, planks laid, buckets 31. hailstorm - people shield heads
32. fogBank - fog rolls in, a lantern-bearer escorts people 33. coldSnap - everybody huddles at the fire, breath puffs 34. thaw - drip and slush, puddle damage
35. fenceCollapse D - snow load takes a fence down 36. roofSlide D - a snow slab slides off a roof, someone dives 37. stormWreck M D U-wreck - disaster takes upgrades back to rubble
38. armyMarch M D - a column of strangers with a flag marches in, villagers watch from doors, they leave a mess (broken crates, trampled snow) that crews clear

## construction.js (build, fix, restyle, 14) - cat build
39. fenceBuild U - posts and panels go up (upgrade 'fence') 40. repaintHouseDoor U - ladder, brush, new door colour (upgrade) 41. flowerBoxes U - window boxes appear
42. lampInstall U - ladder, new street lamp 43. wellRepair - bucket and rope, crank 44. signHang U - hang a shop sign 45. benchBuild U - two villagers build a park bench
46. shedRaise U - small shed goes up in stages 47. chimneySweep - sweep on the roof edge with a ladder 48. gardenBed U - dig and plant a bed
49. cartRepair - broken wheel on a cart, one jacks, one hammers 50. archBuild U - garden arch, then someone ties lights on it 51. woodpileStack U - grow a woodpile
52. whitewash - two paint a fence white section by section

## visitors.js (strangers & mysteries, 12) - cat visitor
53. peddlerCart - a stranger pulls a cart in, sets out wares, some buy 54. travelingMusician - stranger plays, small crowd, tip 55. mysteryParcel - a box appears, curious huddle, opened
56. lostTraveler - map in hand, asks directions, gets walked there 57. theStatue - a statue/snowman appears overnight, villagers gather puzzled 58. fortuneTeller W
59. puppetShow - small stage, kids gather 60. mailCoach - coach drives in with sacks, villagers collect 61. bearAtTheEdge - far figure, calm villagers retreat 62. strangeLights - everyone
looks up, points 63. tinkerAndKettle - sharpens knives, line forms 64. wanderingPhotographer - poses a group, flash puff

## community.js (gatherings, 12) - cat community
65. townMeeting - bell rings, villagers gather at the clock, one speaks 66. wedding W - couple at the gazebo, ring, rice/snow confetti 67. funeralBell - quiet gathering, bowed heads
68. bakeSale - table, queue 69. fireSongs - circle at the plaza fire, one sings, others clap 70. snowAngels - a group lies and swishes 71. lanternWalk - evening procession
72. danceInPlaza - pairs dance 73. storytimeAtFire - kids sit, one tells 74. argueAtMarket - two argue, third intervenes, hug 75. giftExchange - presents at the plaza, surprise
76. toast - mugs raised at the pub door

## animals.js (animals, 8) - cat animals (animals are small prop meshes with a hop/trot via H.each)
77. foxInTheCoop 78. deerCrossing - slow deer walks across the street, everyone freezes 79. ducksAtThePond 80. catOnTheRoof - villager climbs a ladder to fetch it
81. goatEscapes - chase 82. owlWatcher - night, a villager points at the owl 83. squirrelRaid - steals a villager's snack 84. snowDog - dog digs, buried toy

## transport.js (bikes, carts, rides, 10) - cat transport
85. bicycleRide - a villager pedals a bicycle (build one) down the street and loops the plaza; the rider uses H.pose(ch,'ride') and H.each to move root; kids wave
86. sleighPass - horse-less sleigh pulled by two villagers 87. handcartDelivery - barrels 88. wheelbarrowSnow - one hauls snow out of the plaza 89. ponyRide - kid rides a pony prop
90. velocipede W - a comic big-wheel bicycle, wobble, fall, laugh 91. carriageArrival - horse carriage prop arrives at a house, formal greeting 92. porterTrunks - two carry a trunk
93. ropeSwingSled - sled train of kids pulled by an adult 94. boatOnPond - small rowboat on the pond

## upkeep.js (daily-life texture, 6) - cat upkeep
95. gutterClear - roof edge, shovel 96. stoopSweeping - sweep a doorstep 97. windowWash 98. laundryLine - hang and take down sheets in a yard 99. tarpOverStall - cover market goods before snow
100. lampLighterRound - a villager walks the lamps at dusk, lights each (dusk only)
