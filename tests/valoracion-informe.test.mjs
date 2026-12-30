import { test } from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const codigo=readFileSync(new URL("../js/valoracion-informe.js",import.meta.url),"utf8");
const {datosDemo,datosEnlace,comentarioValido,esDemo,iniciar}=await import("data:text/javascript;base64,"+Buffer.from(codigo).toString("base64"));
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

function instancia(host="localhost",hash="#v=2",opciones={}){
 const ids={},events={};const el=id=>ids[id]??=( {hidden:true,textContent:"",value:"",dataset:{},addEventListener(k,f){events[k]=f;}});
 el("comentario");
 let limpiado=false;
 const listo=iniciar({getElementById:el},{hostname:host,hash,pathname:"/valoracion-informe.html"},{replaceState(){limpiado=true;}},opciones);
 return {ids,limpiado,listo,submit:()=>events.submit?.({preventDefault(){}})};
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

test("token y selección del enlace deben ser válidos y únicos",()=>{
 const t="x".repeat(43);
 assert.equal(datosEnlace("#t="+t+"&v=3").v,"3");
 assert.equal(datosEnlace("#t="+t+"&v=3&v=1"),null);
 assert.equal(datosEnlace("#t=bad&v=2"),null);
 assert.equal(datosEnlace("#t="+t),null);
});
test("con conexión habilitada por defecto solo consulta al abrir y registra al confirmar",async()=>{
 const llamadas=[];
 const a=instancia("faro-testing.web.app","#t="+"x".repeat(43)+"&v=2",{transport:async p=>{
   llamadas.push(p);return p.accion==="info"?{status:"disponible",numero:34394823}:{status:"registrada"};
 }});
 await a.listo;assert.equal(llamadas.length,1);assert.equal(llamadas[0].accion,"info");
 assert.equal(a.ids.folio.textContent,"Informe N.º 34394823");
 a.ids.comentario.value="Mejorar rubro";
 await a.submit();assert.equal(llamadas.length,2);assert.equal(llamadas[1].accion,"registrar");assert.equal(llamadas[1].comentario,"Mejorar rubro");
 assert.match(a.ids.status.textContent,/mejorar FARO/);
});
test("fallo temporal conserva el formulario y enlace expirado no registra",async()=>{
 const token="x".repeat(43);
 const a=instancia("faro-testing.web.app","#t="+token+"&v=1",{activo:true,transport:async p=>{
   if(p.accion==="info")return{status:"disponible",numero:1};throw Error("timeout");
 }});
 await a.listo;await a.submit();assert.equal(a.ids["vote-form"].hidden,false);assert.match(a.ids.status.textContent,/nuevamente/);
 const b=instancia("faro-testing.web.app","#t="+token+"&v=1",{activo:true,transport:async()=>({status:"no_disponible"})});
 await b.listo;assert.equal(b.ids["vote-form"].hidden,true);
});
