/* Piloto: acceso exclusivamente mediante token individual; no registra al abrir. */
const VALORES=Object.freeze({"1":"Insatisfecho","2":"Medianamente satisfecho","3":"Satisfecho"});
const HOSTS=new Set(["faro-testing.web.app","faro-testing.firebaseapp.com"]);
const ENDPOINT="https://hgffemxgrfpmavwrijwf.supabase.co/functions/v1/registrar-valoracion-informe";
const ACTIVO=true;
export function datosDemo(hash) {
  const v=new URLSearchParams(hash.slice(1)).get("v") || "2";
  return Object.hasOwn(VALORES,v)?{v,texto:VALORES[v],numero:"000042"}:null;
}
export function datosEnlace(hash){
  const p=new URLSearchParams(hash.slice(1)),v=p.get("v"),token=p.get("t");
  return p.getAll("v").length===1&&p.getAll("t").length===1&&Object.hasOwn(VALORES,v)&&
    /^[A-Za-z0-9_-]{43}$/.test(token||"")?{v,texto:VALORES[v],token}:null;
}
export function comentarioValido(valor) {
  return typeof valor==="string" && valor.length<=500;
}
export function esDemo(host) {
  return ["localhost","127.0.0.1","[::1]"].includes(host);
}
async function api(body){
  const r=await fetch(ENDPOINT,{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify(body),referrerPolicy:"no-referrer",credentials:"omit",redirect:"error",
    signal:AbortSignal.timeout(8000)});
  const data=await r.json();
  if(!r.ok && !["no_disponible","invalido"].includes(data?.status))throw Error("temporal");
  return data;
}
export async function iniciar(doc,loc,historyObj,{activo=ACTIVO,transport=api}={}) {
  const el=id=>doc.getElementById(id),form=el("vote-form"),status=el("status"),demo=esDemo(loc.hostname);
  const datos=demo?datosDemo(loc.hash):datosEnlace(loc.hash);
  try { historyObj.replaceState(null,"",loc.pathname); } catch {}
  el("year").textContent=String(new Date().getFullYear());
  const noDisponible=()=>{form.hidden=true;el("heading").textContent="Valoración no disponible";
    status.textContent="Este enlace no está disponible. Revisa el enlace original de tu correo."};
  if(!datos||(!demo&&(!activo||!HOSTS.has(loc.hostname)))){noDisponible();return;}
  let numero=datos.numero;
  if(demo){el("demo").hidden=false;}
  else{
    status.textContent="Cargando informe…";
    try{
      const r=await transport({token:datos.token,accion:"info"});
      if(r?.status==="no_disponible"||r?.status==="invalido"){noDisponible();return;}
      if(r?.status!=="disponible"||!Number.isSafeInteger(r.numero)||r.numero<1)throw Error("temporal");
      numero=String(r.numero).padStart(6,"0");status.textContent="";
    }catch{status.textContent="No pudimos abrir el informe. Vuelve a abrir el enlace original para reintentar.";return;}
  }
  el("folio").textContent="Informe N.º "+numero;
  el("folio").hidden=false;
  el("valor").textContent=datos.texto;
  el("seleccion").dataset.valor=datos.v;
  form.hidden=false;
  let enviando=false;
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(enviando)return;
    const comentario=el("comentario").value;
    if(!comentarioValido(comentario)) {status.textContent="El comentario no puede superar 500 caracteres.";return;}
    enviando=true;el("send").disabled=true;status.textContent="";
    try{
      if(!demo){
        const r=await transport({token:datos.token,accion:"registrar",valor:Number(datos.v),comentario:comentario.trim()||null});
        if(r?.status==="no_disponible"||r?.status==="invalido"){noDisponible();return;}
        if(!["registrada","actualizada","sin_cambios"].includes(r?.status))throw Error("temporal");
      }
      form.hidden=true;el("heading").textContent="¡Gracias por tu valoración!";
      status.textContent=demo?"Demostración completada. No se ha enviado ni guardado información.":"Tu opinión nos ayudará a mejorar FARO.";
    }catch{status.textContent="No pudimos registrar tu valoración. Puedes intentarlo nuevamente.";}
    finally{enviando=false;el("send").disabled=false;}
  });
}
if(typeof document!=="undefined") iniciar(document,location,history);
