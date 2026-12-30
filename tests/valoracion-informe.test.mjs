import { test } from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const codigo=readFileSync(new URL("../js/valoracion-informe.js",import.meta.url),"utf8");
const {datosDemo,comentarioValido,esDemo,iniciar}=await import("data:text/javascript;base64,"+Buffer.from(codigo).toString("base64"));
test("tres opciones válidas sin introducir texto HTML",()=>{
  assert.deepEqual([1,2,3].map(v=>datosDemo("#v="+v).texto),["Insatisfecho","Medianamente satisfecho","Satisfecho"]);
  assert.equal(datosDemo("#v=10"),null);
  assert.equal(datosDemo("#v=%3Cscript%3E"),null);
  assert.equal(datosDemo("").numero,"000042");
});
test("comentario opcional hasta 500 caracteres",()=>{
  assert.ok(comentarioValido(""));
  assert.ok(comentarioValido("a".repeat(500)));
  assert.equal(comentarioValido("a".repeat(501)),false);
  assert.equal(comentarioValido(null),false);
});
test("la demo solo se habilita localmente",()=>{
  assert.ok(esDemo("localhost"));assert.ok(esDemo("127.0.0.1"));
  assert.equal(esDemo("faro-testing.web.app"),false);
  assert.equal(esDemo("localhost.evil.example"),false);
});

function instancia(host="localhost",hash="#v=2"){
 const ids={},events={};const el=id=>ids[id]??=( {hidden:true,textContent:"",value:"",dataset:{},addEventListener(k,f){events[k]=f;}});
 el("comentario");
 let limpiado=false;
 iniciar({getElementById:el},{hostname:host,hash,pathname:"/valoracion-informe.html"},{replaceState(){limpiado=true;}});
 return {ids,limpiado,submit:()=>events.submit?.({preventDefault(){}})};
}
test("el valor llega preseleccionado y la confirmación admite comentario vacío",()=>{
 const a=instancia();assert.equal(a.ids["vote-form"].hidden,false);assert.equal(a.ids.valor.textContent,"Medianamente satisfecho");
 assert.equal(a.ids.folio.textContent,"Informe N.º 000042");assert.ok(a.limpiado);
 a.submit();assert.equal(a.ids["vote-form"].hidden,true);assert.match(a.ids.status.textContent,/No se ha enviado ni guardado/);
});
test("la confirmación con comentario opcional no envía datos reales",()=>{
 const a=instancia("localhost","#v=3");a.ids.comentario.value="Mi sugerencia";a.submit();
 assert.equal(a.ids["vote-form"].hidden,true);assert.match(a.ids.heading.textContent,/Gracias/);
});
test("un enlace inválido o público no habilita el formulario",()=>{
 for(const a of [instancia("faro-testing.web.app"),instancia("localhost","#v=4")]){
  assert.equal(a.ids["vote-form"].hidden,true);assert.match(a.ids.heading.textContent,/no disponible/);
 }
});
