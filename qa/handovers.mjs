// H.handOver is an actual, nearby change of custody, not a convenient teleport or provenance stamp.
// Positive control: the same observed prop changes hands and is put away at the receiver's real house door.
// Negative controls: an immobilized receiver whose approach fails; a bogus item pointer; a receiver already carrying equipment.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const browser = await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-webgl']});
try {
  for (const mode of ['valid','blocked','occupied','pointerOnly']) {
    const p = await browser.newPage();
    await p.addInitScript(() => { window.requestAnimationFrame = () => 0; let s=11; Math.random=()=>((s=(Math.imul(1664525,s)+1013904223)>>>0)/4294967296); });
    await p.goto((process.env.MW_URL||'http://127.0.0.1:5173/')+'?sensors=0&live=0&post=0');
    await p.waitForFunction(()=>window.__mw?.happenings&&window.__mw.props.propsLoaded(),null,{polling:100,timeout:120000});
    const r = await p.evaluate((mode)=>{
      const mw=window.__mw,w=mw.world,H=mw.happenings,T=mw.THREE;
      H.setMode('off');w.director.nextEventIn=1e9;w.setTimeMode('day');w.setWeather({precip:'none',intensity:0,thunder:false,fog:0,clouds:.1,wind:.05});
      for(const t of w.theme.tasks)t.weight=()=>0;
      for(let i=0;i<300;i++)w.update(.05);
      let from,to,prop,other,oldMove,attempted=false,transferred=false,originalUuid,receiverOriginalUuid,detachedOnFailure=false;
      const id='qaHandover';
      H.scenarios.set(id,{id,cat:'qa',quiet:true,maxDur:280,*run(h){
        [from,to]=h.actors(2,{near:{x:0,z:3},min:2});
        for(const c of w.characters)if(c!==from&&c!==to){c.hidden=true;c.root.visible=false;c.brain.frozen=true;c.brain.state='hidden';c.brain.hiddenKind='offstage';c.brain.timer=1e9;}
        const carry=yield h.fetchFromStand(from,()=>h.kit.wrappedParcel(),{hand:'both'});prop=carry.prop;originalUuid=prop.uuid;
        yield [h.walk(from,{x:-1,z:4},{tol:.2}),h.walk(to,{x:mode==='blocked'?8:0,z:4},{tol:.2})];
        if(mode==='occupied'){
          other=new T.Group();other.name='receiver-owned-gear';to.holdItem(other,'A',{instant:true});receiverOriginalUuid=other.uuid;
        }
        if(mode==='pointerOnly')h.root?.remove?.(prop); // below: keep the sender's pointer but break the physical parent chain
        if(mode==='pointerOnly')prop.parent?.remove(prop);
        if(mode==='blocked'){oldMove=to.brain.moveToward;to.brain.moveToward=()=>100;h.onEnd(()=>{to.brain.moveToward=oldMove;});}
        attempted=true;
        try { yield h.handOver(from,to,prop,{house:h.geo.houses[0],hand:'both'}); transferred=to.item===prop; }
        catch(e){detachedOnFailure=from.item!==prop||to.item===prop;throw e;}
        if(transferred){yield h.wait(1);yield h.returnToOrigin(to,prop);}
      }});
      H.force(id);
      for(let i=0;i<16000&&H.runs.some(x=>x.def.id===id);i++)w.update(.05);
      const hist=H.history.findLast(x=>x.id===id);
      return {mode,attempted,transferred,detachedOnFailure,originalUuid,receiverOriginalUuid,hist,errors:[...H.errors],pending:H.runs.map(x=>x.def.id)};
    },mode);
    console.log(JSON.stringify({mode:r.mode,attempted:r.attempted,transferred:r.transferred,reason:r.hist?.reason,errors:r.errors.map(e=>e.split('\n')[0]),pending:r.pending}));
    assert.ok(r.attempted,'fixture never reached handover');
    assert.deepEqual(r.pending,[],'unfinished inventory cleanup');
    if(mode==='valid'){
      assert.ok(r.transferred,'positive control did not transfer');assert.equal(r.hist?.reason,'done');assert.equal(r.hist?.ok,true);
      assert.deepEqual(r.hist.conservation.violations,[]);assert.deepEqual(r.errors,[]);
      const parcel=r.hist.conservation.objects.find(o=>o.uuid===r.originalUuid);
      assert.ok(parcel,'same object UUID must remain in ledger');assert.ok(new Set(parcel.events.filter(e=>e.event==='carry').map(e=>e.actor)).size===2);
      assert.ok(parcel.events.some(e=>e.event==='return'),'recipient must put away the actual parcel');
    }else{
      assert.equal(r.transferred,false,`gate accepted ${mode}: a handover must not bypass reach, custody or an occupied hand`);
      assert.ok(r.errors.some(e=>/handOver:/.test(e)),`negative control ${mode} was not explicitly refused`);
      assert.equal(r.detachedOnFailure,false,'a failed transfer must preserve sender custody');
    }
    await p.close();
  }
  console.log('HANDOVERS_PASS cases=4');
}finally{await browser.close();}
