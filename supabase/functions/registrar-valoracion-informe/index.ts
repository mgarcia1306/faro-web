// Propuesta: desplegar solo tras aprobación y pruebas con número de informe real.
import { handleInforme } from "./handler.js";
Deno.serve((req:Request)=>handleInforme(req,async(hash:string,accion:string,valor:number|null,comentario:string|null)=>{
  const url=Deno.env.get("SUPABASE_URL");
  const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(url!=="https://hgffemxgrfpmavwrijwf.supabase.co"||!key)throw Error("Configuración");
  const headers:Record<string,string>={apikey:key,"Content-Type":"application/json"};
  if(!key.startsWith("sb_secret_"))headers.Authorization="Bearer "+key;
  const r=await fetch(url+"/rest/v1/rpc/faro_informe_valorar",{
    method:"POST",headers,body:JSON.stringify({p_hash:hash,p_accion:accion,p_valor:valor,p_comentario:comentario}),
    signal:AbortSignal.timeout(8000),redirect:"error"
  });
  if(!r.ok)throw Error("No disponible");
  return await r.json();
}));
