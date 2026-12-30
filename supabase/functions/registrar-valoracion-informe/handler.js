/* Candidato FARO: conserva la separación entre info (lectura) y confirmación. */
const ORIGINS=new Set(["https://faro-testing.web.app","https://faro-testing.firebaseapp.com"]);
const TOKEN=/^[A-Za-z0-9_-]{43}$/;
async function readSmallBody(req,limit=4096){
  if(!req.body)throw Error("body");
  const reader=req.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
  let bytes=0,txt="";
  try{
    while(true){const x=await reader.read();if(x.done)break;
      bytes+=x.value.length;if(bytes>limit)throw Error("body");
      txt+=decoder.decode(x.value,{stream:true});}
    return JSON.parse(txt+decoder.decode());
  }finally{await reader.cancel().catch(()=>{});}
}
export async function handleInforme(req,consultar){
  const origin=req.headers.get("origin"),allowed=ORIGINS.has(origin);
  const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store","Vary":"Origin","Referrer-Policy":"no-referrer","X-Content-Type-Options":"nosniff"};
  if(allowed)Object.assign(headers,{"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"content-type","Access-Control-Max-Age":"600"});
  const reply=(code,body)=>new Response(JSON.stringify(body),{status:code,headers});
  if(!allowed)return reply(403,{status:"no_disponible"});
  if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(req.method!=="POST")return reply(405,{status:"no_disponible"});
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type")||""))return reply(415,{status:"invalido"});
  let p;try{p=await readSmallBody(req);}catch{return reply(400,{status:"invalido"});}
  if(!p||typeof p!=="object"||Array.isArray(p)||Object.keys(p).some(k=>!["token","accion","valor","comentario"].includes(k))
    ||typeof p.token!=="string"||!TOKEN.test(p.token)||!["info","registrar"].includes(p.accion)
    ||(p.accion==="info"&&(p.valor!==undefined||p.comentario!==undefined))
    ||(p.accion==="registrar"&&(![1,2,3].includes(p.valor)||(p.comentario!=null&&(typeof p.comentario!=="string"||p.comentario.length>500)))))
      return reply(400,{status:"invalido"});
  try{
    const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(p.token));
    const hash=Array.from(new Uint8Array(d),b=>b.toString(16).padStart(2,"0")).join("");
    const r=await consultar(hash,p.accion,p.valor??null,p.comentario??null);
    if(p.accion==="info"&&r?.status==="disponible"&&Number.isSafeInteger(r.numero)&&r.numero>0)
      return reply(200,{status:"disponible",numero:r.numero});
    if(p.accion==="registrar"&&["registrada","actualizada","sin_cambios"].includes(r?.status))
      return reply(200,{status:r.status});
    if(r?.status==="no_disponible")return reply(410,{status:"no_disponible"});
    if(r?.status==="invalido")return reply(400,{status:"invalido"});
    return reply(503,{status:"no_disponible_temporal"});
  }catch{return reply(503,{status:"no_disponible_temporal"});}
}
