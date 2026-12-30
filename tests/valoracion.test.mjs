import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const code=readFileSync(new URL("../js/valoracion.js",import.meta.url),"utf8");
function run({hostname="faro-testing.web.app",hash="#t="+"x".repeat(43)+"&v=no_corresponde",response="registrada"}={}){
 const events={}, calls=[], ids={};
 const mk=()=>({hidden:true,textContent:"",value:"",disabled:false,addEventListener:(k,f)=>{events[k]=f}});
 for(const id of ["vote-form","status","reason","send","demo","motivo","heading"])ids[id]=mk();
 const radio=["util","no_corresponde"].map(value=>({value,checked:false,addEventListener(){}}));
 const form=ids["vote-form"];
 form.querySelectorAll=()=>radio;form.querySelector=()=>radio.find(x=>x.checked);
 let cleared=false;
 vm.runInNewContext(code,{URLSearchParams,location:{hostname,hash,pathname:"/valoracion.html"},history:{replaceState(){cleared=true}},document:{getElementById:id=>ids[id]},fetch:async(...a)=>{calls.push(a);return {json:async()=>({status:response})}}});
 return {ids,calls,cleared,submit:()=>events.submit?.({preventDefault(){}})};
}
test("opening a valid rating link only preselects; no write until confirmation",async()=>{
 const state=run();assert.equal(state.calls.length,0);assert.equal(state.cleared,true);assert.equal(state.ids.reason.hidden,false);
 state.ids.motivo.value="producto";await state.submit();assert.equal(state.calls.length,1);
 const p=JSON.parse(state.calls[0][1].body);assert.deepEqual(p,{token:"x".repeat(43),valor:"no_corresponde",motivo:"producto"});
 assert.equal(state.ids["vote-form"].hidden,true);
});
test("missing token, unknown host and bad token never enable POST",async()=>{
 for(const opts of [{hash:"#v=util"},{hostname:"evil.test"},{hash:"#t=bad"}]){
  const s=run(opts);assert.ok(s.ids["vote-form"].hidden);await s.submit();assert.equal(s.calls.length,0);}
});
test("localhost is explicitly a demo; no production requests",async()=>{
 const s=run({hostname:"localhost",hash:"#v=util"});await s.submit();assert.equal(s.calls.length,0);assert.match(s.ids.status.textContent,/Demostración/);
});
test("expired link closes form and transient failure leaves it usable",async()=>{
 const a=run({response:"no_disponible"});await a.submit();assert.equal(a.ids["vote-form"].hidden,true);
 const b=run({response:"no_disponible_temporal"});await b.submit();assert.equal(b.ids["vote-form"].hidden,false);assert.equal(b.ids.send.disabled,false);
});
