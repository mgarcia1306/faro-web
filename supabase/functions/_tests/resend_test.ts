import { deepStrictEqual as assertEquals, ok as assert } from "node:assert/strict";
import { makeResendHandler } from "../_shared/resend-handler.js";
const valid = {rut_empresa:"12.345.678-5",correo:" Demo@Example.test "};
function fixture(outcome="CREATED", accepted: boolean|null=true) {
  const calls: Array<{name:string,args:Record<string,unknown>}> = [];
  const emails: Array<Record<string,unknown>> = [];
  const handler = makeResendHandler({env:()=>"test-secret",connect:()=>({rpc:async(name:string,args:Record<string,unknown>)=>{
    calls.push({name,args});
    return {data:name==="faro_solicitar_reenvio"?[{outcome,send_email:outcome==="CREATED",token_id:42,correo:"demo@example.test",contacto:"Demo",nombre_empresa:"Demo"}]:true,error:null};
  }}),sendEmail:async(m:Record<string,unknown>)=>{emails.push(m);if(accepted===null)throw new Error("email_delivery_uncertain");return {accepted,providerId:accepted?"fake":null};}});
  const request = (p:unknown=valid)=>handler(new Request("http://local.test",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(p)}));
  return {handler,request,calls,emails};
}
for(const outcome of ["IGNORED","COOLDOWN","DAILY_LIMIT","RATE_LIMITED"]) Deno.test(`reenvio ${outcome} generico`,async()=>{
 const f=fixture(outcome);const r=await f.request();assertEquals(r.status,202);assertEquals(await r.json(),{ok:true,status:"PENDING"});assertEquals(f.emails.length,0);assertEquals(f.calls.length,1);
});
for(const accepted of [true,false,null]) Deno.test(`reenvio resultado ${accepted}`,async()=>{
 const f=fixture("CREATED",accepted);const r=await f.request();assertEquals(r.status,202);assertEquals(await r.json(),{ok:true,status:"PENDING"});assertEquals(f.emails.length,1);assertEquals(f.emails[0].to,"demo@example.test");assertEquals(f.calls[0].args.p_rut,"12345678-5");assertEquals(f.calls[0].args.p_correo,"demo@example.test");assertEquals(f.calls[1].args.p_accepted,accepted);assertEquals(f.calls[1].args.p_kind,"RESEND");assert(/^[a-f0-9]{64}$/.test(String(f.calls[0].args.p_token_hash)));assertEquals(f.emails[0].idempotencyKey,`faro-resend-${f.calls[0].args.p_token_hash}`);
});
Deno.test("reenvio rechaza datos invalidos sin RPC",async()=>{const f=fixture();for(const p of [{...valid,rut_empresa:"12345678-0"},{...valid,correo:"bad"},{...valid,estado:"activo"}]) assertEquals((await f.request(p)).status,422);assertEquals(f.calls.length,0);});
Deno.test("reenvio honeypot",async()=>{const f=fixture();assertEquals((await f.request({...valid,segundo_apellido:"robot"})).status,202);assertEquals(f.calls.length,0);});
