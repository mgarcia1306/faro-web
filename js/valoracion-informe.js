/* Prototipo exclusivo de desarrollo: sin API ni escritura de valoraciones. */
const VALORES=Object.freeze({"1":"Insatisfecho","2":"Medianamente satisfecho","3":"Satisfecho"});
export function datosDemo(hash) {
  const v=new URLSearchParams(hash.slice(1)).get("v") || "2";
  return Object.hasOwn(VALORES,v)?{v,texto:VALORES[v],numero:"000042"}:null;
}
export function comentarioValido(valor) {
  return typeof valor==="string" && valor.length<=500;
}
export function esDemo(host) {
  return ["localhost","127.0.0.1","[::1]"].includes(host);
}
export function iniciar(doc,loc,historyObj) {
  const el=id=>doc.getElementById(id),form=el("vote-form"),status=el("status");
  const datos=datosDemo(loc.hash);
  try { historyObj.replaceState(null,"",loc.pathname); } catch {}
  el("year").textContent=String(new Date().getFullYear());
  if(!esDemo(loc.hostname)||!datos){
    el("heading").textContent="Valoración no disponible";
    status.textContent="Este enlace no está disponible. Revisa el enlace original de tu correo.";
    return;
  }
  el("demo").hidden=false;
  el("folio").textContent="Informe N.º "+datos.numero;
  el("folio").hidden=false;
  el("valor").textContent=datos.texto;
  el("seleccion").dataset.valor=datos.v;
  form.hidden=false;
  form.addEventListener("submit",event=>{
    event.preventDefault();
    if(!comentarioValido(el("comentario").value)) {status.textContent="El comentario no puede superar 500 caracteres.";return;}
    form.hidden=true;
    el("heading").textContent="¡Gracias por tu valoración!";
    status.textContent="Demostración completada. No se ha enviado ni guardado información.";
  });
}
if(typeof document!=="undefined") iniciar(document,location,history);
