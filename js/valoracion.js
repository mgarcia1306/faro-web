(() => {
  "use strict";
  const el = id => document.getElementById(id);
  const form=el("vote-form"), status=el("status"), reason=el("reason"), send=el("send");
  const params=new URLSearchParams(location.hash.slice(1));
  const token=params.get("t"),Initial=params.get("v");
  const demo=["localhost","127.0.0.1","[::1]"].includes(location.hostname);
  // El token sólo existió en fragmento (no se envía en GET ni en Referer).
  try{history.replaceState(null,"",location.pathname);}catch{}
  const hostAllowed=["faro-testing.web.app","faro-testing.firebaseapp.com"].includes(location.hostname);
  if(!demo&&(!hostAllowed||!token||!/^[A-Za-z0-9_-]{43}$/.test(token))){
    status.textContent="Este enlace no está disponible. Revisa el enlace original de tu correo.";
    return;
  }
  if(demo)el("demo").hidden=false;
  form.hidden=false;
  const selected=()=>form.querySelector('input[name="valor"]:checked')?.value;
  const update=()=>{reason.hidden=selected()!=="no_corresponde";if(reason.hidden)el("motivo").value="";};
  for(const input of form.querySelectorAll('input[name="valor"]')){
    if(input.value===Initial)input.checked=true;
    input.addEventListener("change",update);
  }
  update();
  form.addEventListener("submit",async event=>{
    event.preventDefault();
    if(send.disabled||!selected())return;
    send.disabled=true;status.textContent="";
    try{
      let answer;
      if(demo){answer={status:"registrada"};}
      else{
        const response=await fetch("https://kqoxbbhazxlnqifzvfzh.supabase.co/functions/v1/registrar-feedback",{
          method:"POST",headers:{"Content-Type":"application/json"},referrerPolicy:"no-referrer",
          body:JSON.stringify({token,valor:selected(),motivo:el("motivo").value||null})
        });
        answer=await response.json();
      }
      if(answer.status==="registrada"||answer.status==="ya_registrada"){
        form.hidden=true;
        el("heading").textContent=answer.status==="ya_registrada"?"Ya recibimos tu valoración":"¡Gracias por tu valoración!";
        status.textContent=demo?"Demostración completada. No se ha enviado ni guardado información.":"Tu opinión nos ayudará a mejorar FARO.";
      }else if(answer.status==="no_disponible"||answer.status==="invalido"){
        form.hidden=true;status.textContent="Este enlace ya no está disponible o no es válido.";
      }else throw Error("temporal");
    }catch{status.textContent="No pudimos registrar tu valoración. Puedes intentarlo nuevamente.";}
    finally{send.disabled=false;}
  });
})();
