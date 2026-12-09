import { normalizeRut, isValidRut, hmacHex, randomToken, sha256Hex, FIELD_LIMITS } from "./core.js";
import { InvalidJsonError, PayloadTooLargeError, corsHeaders, verificarPiloto, jsonResponse, readJsonBody, trustedClientAddress } from "./http.js";
import { welcomeEmail } from "./templates.js";

// Dependencies are supplied by the entrypoint; tests never contact external services.
export function makeResendHandler({ connect, sendEmail, env }) {
  return async (request) => {
    const pending = () => jsonResponse(request, 202, { ok: true, status: "PENDING" });
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
    if (request.method !== "POST") return jsonResponse(request, 405, { ok: false, code: "METHOD_NOT_ALLOWED" });
    try {
      const p = await readJsonBody(request, 4096);
      if (!p || typeof p !== "object" || Array.isArray(p) || Object.keys(p).some(k => !["rut_empresa", "correo", "segundo_apellido"].includes(k)) || (p.segundo_apellido !== undefined && typeof p.segundo_apellido !== "string")) return jsonResponse(request, 422, { ok: false, code: "VALIDATION_ERROR" });
      if (p.segundo_apellido?.trim()) return pending();
      const rut = normalizeRut(p.rut_empresa);
      const correo = typeof p.correo === "string" ? p.correo.trim().toLowerCase() : "";
      if (!rut || !isValidRut(p.rut_empresa) || correo.length > FIELD_LIMITS.correo || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(correo)) return jsonResponse(request, 422, { ok: false, code: "VALIDATION_ERROR" });
    const bloqueo = await verificarPiloto(request, correo, env);
    if (bloqueo) return bloqueo;
      const secret = env("RATE_LIMIT_SECRET");
      const site = (env("PUBLIC_SITE_URL") || (env("SUPABASE_URL") === "https://hgffemxgrfpmavwrijwf.supabase.co" ? "https://faro-testing.web.app" : "http://127.0.0.1:8000")).replace(/\/$/, "");
      if (!secret) throw new Error("missing_configuration");
      const token = randomToken();
      const hash = await sha256Hex(token);
      const entries = [{key: await hmacHex(secret, `email:${correo}`), limit:3}, {key: await hmacHex(secret, `rut:${rut}`), limit:3}];
      const ip = trustedClientAddress(request);
      if (ip) entries.push({key:await hmacHex(secret, `ip:${ip}`),limit:10});
      entries.sort((a,b)=>a.key.localeCompare(b.key));
      const db = connect();
      const {data,error} = await db.rpc("faro_solicitar_reenvio", {p_rut:rut,p_correo:correo,p_token_hash:hash,p_token_expires_at:new Date(Date.now()+48*3600000).toISOString(),p_rate_keys:entries.map(e=>e.key),p_rate_limits:entries.map(e=>e.limit)});
      if (error) throw new Error("resend_rpc_failed");
      const r = Array.isArray(data) ? data[0] : data;
      if (r?.send_email === false && ["IGNORED","COOLDOWN","DAILY_LIMIT","RATE_LIMITED"].includes(r.outcome)) return pending();
      if (r?.outcome !== "CREATED" || r.send_email !== true || !r.token_id || typeof r.correo !== "string" || r.correo.trim().toLowerCase() !== correo) throw new Error("unexpected_result");
      const template = welcomeEmail({contacto:r.contacto,empresa:r.nombre_empresa,activationUrl:`${site}/activacion.html`,activationCode:token});
      let delivery;
      try {
        delivery = await sendEmail({kind:"RESEND",to:r.correo,idempotencyKey:`faro-resend-${hash}`,...template,subject:"Tu nuevo código de activación FARO"});
      } catch (e) {
        // Preserve the token on ambiguous delivery; explicit preflight errors did not send.
        const known = ["email_transport_not_configured","email_configuration_missing","production_email_disabled","email_test_recipient_not_allowed","email_idempotency_key_missing"];
        delivery = {accepted:e instanceof Error && known.includes(e.message) ? false : null,providerId:null};
        console.warn("resend_transport_failed");
      }
      try {
        const marked = await db.rpc("faro_registrar_resultado_correo", {p_token_id:r.token_id,p_kind:"RESEND",p_accepted:delivery.accepted,p_provider_id:delivery.providerId});
        if (marked.error || marked.data !== true) console.error("resend_result_not_recorded");
      } catch { console.error("resend_result_not_recorded"); }
      return pending();
    } catch (e) {
      if (e instanceof PayloadTooLargeError) return jsonResponse(request,413,{ok:false,code:"PAYLOAD_TOO_LARGE"});
      if (e instanceof InvalidJsonError) return jsonResponse(request,400,{ok:false,code:"INVALID_JSON"});
      console.error("resend_request_failed");
      return jsonResponse(request,500,{ok:false,code:"INTERNAL_ERROR"});
    }
  };
}
