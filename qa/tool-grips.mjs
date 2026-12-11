// Independent close-up rig regression: actual hand-slot/shaft geometry distances, not finite-bone checks alone.
import assert from 'node:assert/strict';
const { chromium } = await import(process.env.PW || '/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const b = await chromium.launch({ args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-webgl'] });
try {
  const p = await b.newPage({viewport:{width:640,height:360}});
  await p.goto((process.env.MW_URL || 'http://127.0.0.1:5173/') + '?sensors=0&live=0&post=0');
  await p.waitForFunction(() => window.__mw?.props?.propsLoaded());
  const out = await p.evaluate(async () => {
    const mw = window.__mw, w = mw.world, T = mw.THREE, hw = await import('/src/handwork.js');
    window.requestAnimationFrame = () => 0; w.update = () => {}; w.render = () => {};
    const pos = (o) => o.getWorldPosition(new T.Vector3()), results = [];
    for (const c of [w.characters.find(c=>!c.kid),w.characters.find(c=>c.kid)]) {
      c.brain.endTask(); c.brain.frozen = true; c.hidden = false; c.root.visible = true;
      c.root.position.set(0,0.05,0); c.root.rotation.set(0,0,0); c.pose='idle';
      for(let i=0;i<60;i++) c.update(0.05);
      for(const [key,fn] of [['paint_brush','paintStrokeAt'],['hammer','hammerAt'],['hand_saw','sawAt'],['snow_shovel','twoHandShaftAt'],['push_broom','twoHandShaftAt']]) {
        c.holdItem(mw.props.makeProp(key),'A',{instant:true}); const gaps=[],shaft=[],length=[];
        for(let i=0;i<80;i++) {
          hw[fn](c,{x:0,y:0.7,z:0.55},{mode:key==='push_broom'?'sweep':'shovel'});
          c.update(0.05); c.root.updateMatrixWorld(true);
          if(i<=20) continue;
          const grip=c.item.localToWorld(new T.Vector3()),L=pos(c.bones.handL),R=pos(c.bones.handR);
          gaps.push(L.distanceTo(grip));
          if(key==='push_broom'||key==='snow_shovel') {
            const a=c.item.localToWorld(new T.Vector3(0,0,-0.2)),bb=c.item.localToWorld(new T.Vector3(0,0,0.7));
            shaft.push(new T.Line3(a,bb).closestPointToPoint(R,true,new T.Vector3()).distanceTo(R));
          }
          length.push(c.item.localToWorld(new T.Vector3(0,0,1)).distanceTo(grip));
        }
        results.push({name:c.name,tool:key,maxGripGap:Math.max(...gaps),maxOffhandShaftGap:shaft.length?Math.max(...shaft):null,worldMetre:Math.max(...length),expected:c.item.userData.authoredScale});
        c.holdItem(null,'A',{instant:true});c.reachClear();
      }
      for (const key of ['timber_plank','toolbox','extension_ladder']) {
        c.pose='carry'; c.holdItem(mw.props.makeProp(key,{carry:true}),'both',{fromWorld:new T.Vector3(.4,.35,.25),dur:.34});
        const lengths=[];
        for(let i=0;i<50;i++) { c.update(.05); const grip=c.item.localToWorld(new T.Vector3()); lengths.push(c.item.localToWorld(new T.Vector3(0,0,1)).distanceTo(grip)); }
        results.push({name:c.name,tool:key,carry:true,worldMetre:Math.max(...lengths),minWorldMetre:Math.min(...lengths),expected:c.item.userData.authoredScale});
        c.holdItem(null,'both',{instant:true});c.reachClear();
      }
    }
    return results;
  });
  for(const r of out) {
    if(!r.carry) assert.ok(r.maxGripGap < 0.03, JSON.stringify(r));
    if(r.maxOffhandShaftGap != null) assert.ok(r.maxOffhandShaftGap < 0.06, JSON.stringify(r));
    assert.ok(Math.abs(r.worldMetre-r.expected)<0.001, 'bone-scale leak: '+JSON.stringify(r));
    if(r.carry) assert.ok(Math.abs(r.minWorldMetre-r.expected)<0.001, 'pickup shrank a conserved prop: '+JSON.stringify(r));
  }
  console.log(JSON.stringify(out)); console.log('TOOL_GRIPS_PASS');
} finally { await b.close(); }
