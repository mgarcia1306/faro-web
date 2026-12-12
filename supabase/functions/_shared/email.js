import { sha256Hex } from "./core.js";

const FARO = "https://hgffemxgrfpmavwrijwf.supabase.co";
const ORIGEN = "faro.radar@gmail.com";
const PERMITIDOS = new Set([
  "a746f66b525d9f5180b2760834811a83ca17a11d7fc7a5c994b2e76decbbc78f",
  "017035a8332236a45482f99ba9d7fd3dbce705ad4cd6e313677a40dd6a3720ec",
]);

function transporte(env) {
  // El secreto EMAIL_TRANSPORT antiguo puede seguir indicando Resend.
  return env("SUPABASE_URL") === FARO
    ? (env("FARO_ACTIVATION_TRANSPORT") ?? "smtp")
    : env("EMAIL_TRANSPORT");
}

export async function permisoCorreo(correo, env) {
  if (typeof correo !== "string" || !PERMITIDOS.has(await sha256Hex(correo))) return "bloqueado";
  if (env("EMAIL_TEST_MODE") !== "true") return "configuracion";
  switch (transporte(env)) {
    case "smtp":
      return env("SMTP_USER") === ORIGEN && env("SMTP_PASSWORD")?.trim() ? "ok" : "configuracion";
    case "resend":
      if (correo !== ORIGEN || env("EMAIL_TEST_RECIPIENT") !== ORIGEN) return "bloqueado";
      return env("RESEND_API_KEY") && env("EMAIL_FROM") ? "ok" : "configuracion";
    default:
      return "configuracion";
  }
}

function base64utf8(texto) {
  const bytes = new TextEncoder().encode(texto);
  let binary = "";
  for (const n of bytes) binary += String.fromCharCode(n);
  return btoa(binary);
}

// Una sola transacción TLS por reserva de la RPC. Nunca se reintenta DATA.
async function smtp(message, connect) {
  const id = "faro-" + await sha256Hex(message.idempotencyKey) + "@gmail.com";
  const contenido = [
    "From: FARO <" + ORIGEN + ">", "To: " + message.to,
    "Subject: =?UTF-8?B?" + base64utf8(message.subject) + "?=",
    "Date: " + new Date().toUTCString(), "Message-ID: <" + id + ">",
    "MIME-Version: 1.0", "Content-Type: text/html; charset=UTF-8",
    "Content-Transfer-Encoding: base64", "",
    base64utf8(message.html).match(/.{1,76}/g).join("\r\n"), ".",
  ].join("\r\n");
  let conn, timer, vencido = false, transmitiendo = false;
  const fallo = {accepted:false, providerId:null};
  const cerrar = () => { try { conn?.close(); } catch { /* ya cerrado */ } };
  const operacion = async () => {
    conn = await connect({hostname:"smtp.gmail.com", port:465});
    if (vencido) { cerrar(); return fallo; }
    const reader = conn.readable.getReader(), writer = conn.writable.getWriter();
    const decoder = new TextDecoder();
    let buffer = "";
    async function respuesta(esperado) {
      for (;;) {
        const i = buffer.indexOf("\r\n");
        if (i < 0) {
          const parte = await reader.read();
          if (parte.done || buffer.length > 8192) throw new Error("smtp_incompleto");
          buffer += decoder.decode(parte.value, {stream:true});
          continue;
        }
        const linea = buffer.slice(0,i);
        buffer = buffer.slice(i+2);
        if (/^\d{3}-/.test(linea)) continue;
        if (!/^\d{3}( |$)/.test(linea)) throw new Error("smtp_protocolo");
        const codigo = Number(linea.slice(0,3));
        if (codigo !== esperado) {
          if (codigo >= 400 && codigo < 600) transmitiendo = false;
          throw new Error("smtp_rechazo");
        }
        return;
      }
    }
    async function enviar(linea, esperado) {
      if (vencido) throw new Error("smtp_timeout");
      await writer.write(new TextEncoder().encode(linea+"\r\n"));
      await respuesta(esperado);
    }
    await respuesta(220);
    await enviar("EHLO faro.local",250);
    await enviar("AUTH PLAIN " + btoa("\0"+ORIGEN+"\0"+Deno.env.get("SMTP_PASSWORD")),235);
    await enviar("MAIL FROM:<"+ORIGEN+">",250);
    await enviar("RCPT TO:<"+message.to+">",250);
    await enviar("DATA",354);
    transmitiendo = true;
    await enviar(contenido,250);
    return {accepted:true, providerId:id};
  };
  try {
    return await Promise.race([operacion(),new Promise((_,reject)=>{
      timer = setTimeout(()=>{ vencido=true; cerrar(); reject(new Error("smtp_timeout")); },20000);
    })]);
  } catch {
    if (transmitiendo) throw new Error("email_delivery_uncertain");
    return fallo;
  } finally {
    clearTimeout(timer);
    cerrar();
  }
}

export async function sendSimulatedEmail(message) {
  if (Deno.env.get("EMAIL_TRANSPORT") !== "simulation") {
    throw new Error("Simulation transport is not enabled");
  }

  if (Deno.env.get("SIMULATE_EMAIL_FAILURE") === "true") {
    return { accepted: false, providerId: null };
  }

  console.info(JSON.stringify({
    event: "email_simulated",
    kind: message.kind,
    recipient: "redacted"
  }));

  return {
    accepted: true,
    providerId: `simulation-${crypto.randomUUID()}`
  };
}

/** @param {(opts: {hostname: string, port: number}) => Promise<Pick<Deno.TlsConn,"readable"|"writable"|"close">>} [connect] */
export async function sendEmail(message, connect = (opts) => Deno.connectTls(opts)) {
  const env = (key) => Deno.env.get(key);
  const transport = transporte(env);
  if (transport === "simulation" && env("SUPABASE_URL") !== FARO) return sendSimulatedEmail(message);
  if (env("EMAIL_TEST_MODE") !== "true") throw new Error("production_email_disabled");
  const permiso = await permisoCorreo(message.to,env);
  if (permiso === "bloqueado") throw new Error("email_test_recipient_not_allowed");
  if (permiso !== "ok") throw new Error("email_configuration_missing");
  if (!message.idempotencyKey) throw new Error("email_idempotency_key_missing");
  if (transport === "smtp") return smtp(message,connect);

  // Respaldo únicamente por selección explícita antes de emitir el código.
  const apiKey = env("RESEND_API_KEY");
  const from = env("EMAIL_FROM");
  let response;

  try {
    response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "Idempotency-Key": message.idempotencyKey
      },
      body: JSON.stringify({
        from,
        to: [message.to],
        subject: message.subject,
        html: message.html
      }),
      signal: AbortSignal.timeout(15000)
    });
  } catch {
    // No sabemos si el proveedor recibio la solicitud.
    throw new Error("email_delivery_uncertain");
  }

  if (!response.ok) {
    console.warn(JSON.stringify({
      event: "email_provider_error",
      kind: message.kind,
      status: response.status
    }));

    // Rechazos explicitos.
    if ([400, 401, 403, 422, 429].includes(response.status)) {
      return { accepted: false, providerId: null };
    }

    // Otros resultados se tratan conservadoramente.
    throw new Error("email_delivery_uncertain");
  }

  let result;

  try {
    result = await response.json();
  } catch {
    throw new Error("email_delivery_uncertain");
  }

  if (typeof result.id !== "string" || !result.id) {
    throw new Error("email_delivery_uncertain");
  }

  console.info(JSON.stringify({
    event: "email_accepted",
    kind: message.kind
  }));

  return {
    accepted: true,
    providerId: result.id
  };
}
