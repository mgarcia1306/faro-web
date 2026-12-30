import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("./handler.js",import.meta.url),"utf8");
const {handleInforme}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
const token="x".repeat(43), origin="https://faro-testing.web.app";
const req=(body,method="POST",o=origin)=>new Request("https://example.test/",{method,headers:{origin:o,"Content-Type":"application/json"},...(method==="POST"?{body:JSON.stringify(body)}:{})});
test("abrir enlace solo consulta; no filtra identificadores ni token",async()=>{
 let llamadas=0;
 const r=await handleInforme(req({token,accion:"info"}),async(h,a,v,c)=>{
  llamadas++;assert.match(h,/^[a-f0-9]{64}$/);assert.notEqual(h,token);
  assert.equal(a,"info");assert.equal(v,null);assert.equal(c,null);
  return {status:"disponible",numero:42,rut_cliente:"NO EXPONER"};
 });
 assert.equal(r.status,200);assert.deepEqual(await r.json(),{status:"disponible",numero:42});assert.equal(llamadas,1);
});
test("confirmación acepta comentario opcional y actualización idempotente",async()=>{
 for(const estado of ["registrada","actualizada","sin_cambios"]){
  const r=await handleInforme(req({token,accion:"registrar",valor:2}),async(h,a,v,c)=>{
   assert.equal(a,"registrar");assert.equal(v,2);assert.equal(c,null);return{status:estado};
  });assert.deepEqual(await r.json(),{status:estado});
 }
});
test("GET, origen ajeno, token malo, valor fuera del rango, comentario largo y campos adicionales no llegan a DB",async()=>{
 const no=()=>assert.fail("No debe consultar");
 for(const r of [req({},"GET"),req({token,accion:"info"},"POST","https://evil.test"),
  req({token:"bad",accion:"info"}),req({token,accion:"registrar",valor:4}),
  req({token,accion:"registrar",valor:2,comentario:"x".repeat(501)}),
  req({token,accion:"info",valor:2}),req({token,accion:"registrar",valor:2,rut:"x"})]){
  assert.ok((await handleInforme(r,no)).status>=400);
 }
});
test("respuesta expirada y fallo temporal son distintos",async()=>{
 const a=await handleInforme(req({token,accion:"info"}),async()=>({status:"no_disponible"}));assert.equal(a.status,410);
 const b=await handleInforme(req({token,accion:"info"}),async()=>{throw Error("timeout")});assert.equal(b.status,503);
});
