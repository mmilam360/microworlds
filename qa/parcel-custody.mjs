// Postal custody cannot swap the carried GLB for a new box or erase it on a doorstep timer.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-webgl']});
try {
 const p=await b.newPage(); await p.goto((process.env.MW_URL||'http://127.0.0.1:5173/')+'?sensors=0&live=0&post=0');
 await p.waitForFunction(()=>window.__mw?.happenings&&window.__mw.props.propsLoaded());
 const result=await p.evaluate(()=>{
  const mw=window.__mw,w=mw.world,H=mw.happenings,P=w.theme.props.parcels;
  window.requestAnimationFrame=()=>0;H.setMode('off');w.director.nextEventIn=1e9;w.setTimeMode('day');
  for(const t of w.theme.tasks)t.weight=()=>0;
  const ch=w.characters.find(c=>!c.kid);
  for(const c of w.characters){c.brain.endTask();c.brain.frozen=c!==ch;c.hidden=c!==ch;c.root.visible=c===ch;c.brain.state=c===ch?'idle':'hidden';c.brain.hiddenKind=c===ch?null:'offstage';c.brain.timer=1e9;}
  let uuid=null, adopted=null;
  H.scenarios.set('qaParcelCustody',{id:'qaParcelCustody',cat:'qa',maxDur:300,quiet:true,*run(h){
   h.claim(ch); const carry=yield h.fetchFromDoor(ch,()=>mw.props.makeProp('wrapped_parcel'),{house:h.geo.houses[1],hand:'both'});
   uuid=carry.prop.uuid;const house=h.geo.houses[0];
   const at=h.geo.snap({x:house.door.x,z:house.door.z},2);
   const prop=yield h.stageProp(ch,carry,at);
   if(!h.depositParcel(ch,prop,0))throw new Error('fixture doorstep was occupied');
   adopted=P.parcelAt(0)?.mesh.uuid;
  }});
  H.force('qaParcelCustody');for(let i=0;i<8000&&H.runs.some(r=>r.def.id==='qaParcelCustody');i++)w.update(.05);
  const delivery=H.history.findLast(r=>r.id==='qaParcelCustody');
  P.collectAt(0);
  for(let i=0;i<8000&&P.parcelAt(0);i++)w.update(.05);
  const collection=H.history.findLast(r=>r.id==='daily:collectParcel');
  return {uuid,adopted,delivery,collection,remaining:!!P.parcelAt(0),errors:[...H.errors],scripted:w.characters.filter(c=>c.brain.scripted).map(c=>c.name)};
 });
 console.log(JSON.stringify(result));
 assert.ok(result.uuid);assert.equal(result.adopted,result.uuid,'delivery replaced the actual carried parcel');
 for(const run of [result.delivery,result.collection]){assert.equal(run?.reason,'done');assert.equal(run?.ok,true);assert.deepEqual(run.conservation.violations,[]);}
 assert.ok(result.collection.conservation.objects.some(o=>o.uuid===result.uuid&&o.events.some(e=>e.event==='return')),'recipient did not carry the SAME parcel through a real door');
 assert.equal(result.remaining,false);assert.deepEqual(result.errors,[]);assert.deepEqual(result.scripted,[]);
 console.log('PARCEL_CUSTODY_PASS');
} finally {await b.close();}
