// Physical contact, not just provenance or hand-slot flags. Every actual cast rig is sampled.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const {chromium}=await import('/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-webgl']});
try{
 const p=await b.newPage();await p.goto((process.env.MW_URL||'http://127.0.0.1:5173/')+'?sensors=0&live=0&post=0');await p.waitForFunction(()=>window.__mw?.props?.propsLoaded());
 const rows=await p.evaluate(async()=>{
  const mw=window.__mw,w=mw.world,T=mw.THREE,hw=await import('/src/handwork.js');window.requestAnimationFrame=()=>0;w.update=()=>{};w.render=()=>{};
  const rows=[];
  for(const c of w.characters){
   c.brain.endTask();c.brain.frozen=true;c.hidden=false;c.root.visible=true;c.root.position.set(0,.05,0);c.root.rotation.set(0,0,0);c.lookAtYaw(null);
   for(const key of ['push_broom','step_ladder','extension_ladder']){
    c.pose=key==='push_broom'?'sweep':'carry';c.holdItem(mw.props.makeProp(key,{carry:key!=='push_broom'}),key==='push_broom'?'A':'both',{instant:true});
    let min=Infinity,max=-Infinity,gripGap=0,offhandGap=0;
    for(let i=0;i<200;i++){
     if(key==='push_broom')hw.twoHandShaftAt(c,{x:0,y:.15,z:.75},{mode:'sweep',rate:4});
     c.update(.05);c.root.updateMatrixWorld(true);if(i<60)continue;
     const item=c.item,box=new T.Box3().setFromObject(item);min=Math.min(min,box.min.y);max=Math.max(max,box.min.y);
     if(key==='push_broom'){
      const L=c.bones.handL.getWorldPosition(new T.Vector3()),R=c.bones.handR.getWorldPosition(new T.Vector3());
      gripGap=Math.max(gripGap,L.distanceTo(item.getWorldPosition(new T.Vector3())));
      const shaft=new T.Line3(item.localToWorld(new T.Vector3(0,0,-.2)),item.localToWorld(new T.Vector3(0,0,.7)));
      offhandGap=Math.max(offhandGap,shaft.closestPointToPoint(R,true,new T.Vector3()).distanceTo(R));
     }
    }
    rows.push({name:c.name,kid:!!c.kid,key,min,max,gripGap,offhandGap});c.holdItem(null,key==='push_broom'?'A':'both',{instant:true});c.reachClear();
   }
  }
  return rows;
 });
 if(process.env.MW_EVIDENCE)fs.writeFileSync(process.env.MW_EVIDENCE,JSON.stringify(rows,null,2));
 const failed=rows.filter(r=>r.key==='push_broom'?(r.min<-.01||r.max>.11||r.gripGap>.03||r.offhandGap>.06):r.min<.03);
 console.log(JSON.stringify({checked:rows.length,failed}));assert.equal(rows.length,54);assert.deepEqual(failed,[],'broom must stay within6cm of cobbles with both hands attached; carried ladders must clear ground'); console.log('TOOL_CONTACT_PASS');
 // ---- painted-surface contact: feet ride the ice slab; seated hips rest on the painted seat top, not inside it
 const surface = await p.evaluate(() => {
  const mw = window.__mw, w = mw.world, T = mw.THREE, th = w.theme;
  const ice = th.spots.iceFish[0], bank = th.spots.pondEdge[0];
  const lift = +(th.groundY(ice.x, ice.z) - th.groundY(0, 6)).toFixed(4);
  const rimLift = +(th.groundY(bank.x, bank.z) - th.groundY(0, 6)).toFixed(4);
  const c = w.characters[0];
  const seats = [];
  for (const kind of ['parkBench', 'skateBench', 'fireSeat']) {
   for (const s of (th.spots[kind] || []).slice(0, 2)) {
    c.brain.endTask?.(); c.brain.react = null; c.hidden = false; c.root.visible = true;
    c.root.position.set(s.x, s.y, s.z); c.root.rotation.y = s.yaw; c.pose = 'sit';
    c.brain.state = 'perform'; c.brain.wps = [s]; c.brain.wpi = 0; c.brain.timer = 1e9;
    for (let i = 0; i < 40; i++) c.update(0.05);
    c.root.updateMatrixWorld(true);
    const hip = c.model.getObjectByName('hips');
    seats.push({ kind, hips: +(hip ? hip.getWorldPosition(new T.Vector3()).y - s.y : -9).toFixed(3), y: +(hip ? hip.getWorldPosition(new T.Vector3()).y : -9).toFixed(3) });
   }
  }
  return { lift, rimLift, seats };
 });
 console.log('surface', JSON.stringify(surface));
 assert.equal(surface.lift, 0.075, 'pond ice slab must lift feet onto its top face (measured 7.5 cm)');
 assert.ok(surface.rimLift < 0.01, 'ice lift must ease back to the snow at the rim, not pop');
 assert.ok(surface.seats.every((r) => r.y >= 0.52 && Math.abs(r.hips) <= 0.04), 'seated hips must rest on the painted seat top (>=0.52 m), not 7 cm inside it: ' + JSON.stringify(surface.seats));
 console.log('SURFACE_CONTACT_PASS');
}finally{await b.close();}
