(() => {
  "use strict";
  const form = document.getElementById("resend-form");
  const button = document.getElementById("resend-submit");
  const status = document.getElementById("resend-status");
  const rut = document.getElementById("resend-rut");
  const email = document.getElementById("resend-email");
  const trap = document.getElementById("resend-trap");
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  const endpoint = (local && window.FARO_RESEND_ENDPOINT) || (["faro-testing.web.app", "faro-testing.firebaseapp.com"].includes(location.hostname) ? "https://hgffemxgrfpmavwrijwf.supabase.co/functions/v1/solicitar-reenvio" : "");
  let busy = false;
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (busy) return;
    if (!endpoint) { status.textContent = "El reenvío no está habilitado en este entorno."; return; }
    busy = true;
    button.disabled = true;
    status.textContent = "Procesando solicitud…";
    try {
      const response = await fetch(endpoint, {method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify({rut_empresa:rut.value.trim(),correo:email.value.trim(),segundo_apellido:trap.value}), credentials:"omit", referrerPolicy:"no-referrer", signal:AbortSignal.timeout(30000)});
      const result = await response.json();
      if (response.status === 422 || response.status === 400) { status.textContent = "Revisa el RUT y el correo ingresados."; return; }
      if (response.status !== 202 || result?.ok !== true || result.status !== "PENDING") throw new Error("request_failed");
      form.reset();
      status.textContent = "Si los datos coinciden con un registro pendiente y se cumplen los límites de envío, recibirás un nuevo código de activación en tu correo.";
    } catch { status.textContent = "No pudimos confirmar la solicitud. Revisa tu correo antes de volver a intentarlo."; }
    finally { busy = false; button.disabled = false; }
  });
  button.disabled = !endpoint;
  if (!endpoint) status.textContent = "El reenvío no está habilitado en este entorno.";
})();
