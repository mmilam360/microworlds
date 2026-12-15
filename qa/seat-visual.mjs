import fs from 'node:fs';
const { chromium } = await import('/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist']});
try {
 const p=await b.newPage({viewport:{width:3840,height:2160}});
 await p.goto((process.env.MW_URL||'http://127.0.0.1:5191/')+'?sensors=0&live=0&post=0');await p.waitForFunction(()=>window.__mw?.world?.characters?.length===18); await p.waitForTimeout(2500);
 const spots=await p.evaluate(()=>{
  const {world:w}=window.__mw;w.update=()=>{};w.setTimeMode('day');w.env.night=0;
  for(const c of w.characters){c.brain.endTask();c.brain.frozen=true;c.brain.react=null;c.brain.cancelMicro();c.hidden=true;c.root.visible=false;}
  const out=[];let i=0;
  for(const kind of ['fireSeat','parkBench','skateBench']) for(const [index,s] of w.theme.spots[kind].entries()){
   const c=w.characters[i++];c.hidden=false;c.root.visible=true;c.brain.state='perform';c.brain.wps=[s];c.brain.timer=1e9;c.pose='sit';c.moving=false;c.root.position.set(s.x,s.y,s.z);c.root.rotation.set(0,s.yaw,0);
   for(let k=0;k<100;k++)c.update(.05);
   out.push({kind,index,name:c.name,s,screen:window.__mw.screenOf({x:s.x,y:s.y+.45,z:s.z})});
  }
  w.renderer.render(w.scene,w.camera);return out;
 });
 fs.mkdirSync('qa/out',{recursive:true});fs.writeFileSync('qa/out/seat-visual.json',JSON.stringify(spots,null,2));
 await p.screenshot({path:`qa/out/seats-${process.env.LABEL||'before'}.png`});
 console.log(JSON.stringify(spots));
}finally{await b.close()}
