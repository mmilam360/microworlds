// Negative controls for the conservation gate: an author cannot certify removal by setting returned:true.
import assert from 'node:assert/strict';
const {chromium}=await import(process.env.PW||'/home/mm/ontonite-ops-audit/node_modules/playwright/index.mjs');
const b=await chromium.launch({args:['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--enable-webgl']});
try{
const p=await b.newPage();await p.goto((process.env.MW_URL||'http://127.0.0.1:5173/')+'?sensors=0&live=0&post=0');await p.waitForFunction(()=>window.__mw?.happenings&&window.__mw.props.propsLoaded());
const r=await p.evaluate(()=>{
 const w=window.__mw.world,H=window.__mw.happenings;window.requestAnimationFrame=()=>0;H.setMode('off');w.director.nextEventIn=1e9;w.setTimeMode('day');
 const cases={};
 const execute=(id,run)=>{const original=H.scenarios.get(id);H.scenarios.set(id,{id,cat:'test',maxDur:180,quiet:true,run});H.force(id);for(let i=0;i<4000&&H.runs.some(r=>r.def.id===id);i++)w.update(.05);const hist=H.history.filter(r=>r.id===id).pop();if(original)H.scenarios.set(id,original);else H.scenarios.delete(id);return hist?.conservation?.violations||[];};
 cases.fakeReturn=execute('qaFakeReturn',function*(h){const c=h.actors(1,{near:h.geo.plazaPt})?.[0];if(!c)return;const carry=yield h.fetchFromStand(c,()=>h.kit.tool.hammer());yield h.walk(c,{x:1,z:-8},{tol:.4});h.drop(carry.prop,{returned:true});});
 cases.forgedStage=execute('qaForgedStage',function*(h){const p=h.kit.toolbox();p.userData._origin={kind:'stand',pt:h.supplyStand({x:1,z:-8})};h.prop(p,{at:{x:1,z:-8},origin:'staged'});yield .1;h.drop(p);});
 cases.fakeNatural=execute('snowballFight',function*(h){const p=h.prop(h.kit.toolbox(),{at:{x:1,z:-8},origin:'natural'});yield .1;h.drop(p);});
 cases.fakeCarry=execute('qaFakeCarry',function*(h){const c=h.actors(1,{near:{x:1,z:-8}})?.[0];if(!c)return;h.item(c,h.kit.tool.hammer(),'A',{instant:true,origin:'carried'});yield .1;h.item(c,null);});
 return cases;
});console.log(JSON.stringify(r));for(const[k,v]of Object.entries(r))assert.ok(v.length>0,'gate accepted '+k+' without physical provenance');console.log('CONSERVATION_PROOF_PASS');
}finally{await b.close();}
