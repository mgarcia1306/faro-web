import { createClient } from "jsr:@supabase/supabase-js@2";
import { TERMS_VERSION, hmacHex, randomToken, sha256Hex, validateAndNormalizeRegistration } from "../_shared/core.js";
import { InvalidJsonError, PayloadTooLargeError, corsHeaders, verificarPiloto, jsonResponse, readJsonBody, trustedClientAddress } from "../_shared/http.js";
import { sendEmail } from "../_shared/email.js";
import { welcomeEmail } from "../_shared/templates.js";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
  if (request.method !== "POST") return jsonResponse(request, 405, { ok: false, code: "METHOD_NOT_ALLOWED" });

  try {
    const payload = await readJsonBody(request, 65536);
    const validated = validateAndNormalizeRegistration(payload);
    if (!validated.ok) return jsonResponse(request, 422, { ok: false, code: validated.code, fields: validated.errors });
    if (validated.spam) return jsonResponse(request, 202, { ok: true, status: "PENDING" });

    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const rateSecret = Deno.env.get("RATE_LIMIT_SECRET");
    const siteUrl = (Deno.env.get("PUBLIC_SITE_URL") || (Deno.env.get("SUPABASE_URL") === "https://hgffemxgrfpmavwrijwf.supabase.co" ? "https://faro-testing.web.app" : "http://127.0.0.1:8000")).replace(/\/$/, "");
    if (!url || !serviceKey || !rateSecret) throw new Error("missing_server_configuration");

    const token = randomToken();
    const tokenHash = await sha256Hex(token);
    const registration = validated.value;
    const bloqueo = await verificarPiloto(request, registration.correo, (name: string) => Deno.env.get(name));
    if (bloqueo) return bloqueo;
    const rateEntries = [
      { key: await hmacHex(rateSecret, `email:${registration.correo}`), limit: 3 },
      { key: await hmacHex(rateSecret, `rut:${registration.rut_empresa}`), limit: 3 }
    ];
    const clientIp = trustedClientAddress(request);
    if (clientIp) rateEntries.push({ key: await hmacHex(rateSecret, `ip:${clientIp}`), limit: 10 });
    rateEntries.sort((a, b) => a.key.localeCompare(b.key));
    const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await supabase.rpc("faro_registrar_cliente_pendiente", {
      p_cliente: registration,
      p_token_hash: tokenHash,
      p_token_expires_at: new Date(Date.now() + 48 * 60 * 60 * 1000).toISOString(),
      p_terms_version: TERMS_VERSION,
      p_rate_keys: rateEntries.map((entry) => entry.key),
      p_rate_limits: rateEntries.map((entry) => entry.limit)
    });
    if (error) throw new Error(`registration_rpc:${error.code || "unknown"}`);
    const result = Array.isArray(data) ? data[0] : data;
    if (result?.rate_limited) return jsonResponse(request, 429, { ok: false, code: "TOO_MANY_REQUESTS" });
    if (result?.outcome === "PROTECTED_DUPLICATE" || result?.outcome === "PENDING_EXISTS") {
      return jsonResponse(request, 202, { ok: true, status: "PENDING" });
    }
    if (result?.outcome !== "CREATED" || result?.send_email !== true || !result?.token_id) {
      throw new Error("registration_rpc:unexpected_result");
    }

    const activationUrl = `${siteUrl}/activacion.html`;
    const template = welcomeEmail({ contacto: registration.contacto, empresa: registration.nombre_empresa, activationUrl, activationCode: token });
    let delivery: {
  accepted: boolean | null;
  providerId: string | null;
};

try {
  delivery = await sendEmail({
    kind: "WELCOME",
    to: registration.correo,
    idempotencyKey: `faro-welcome-${tokenHash}`,
    ...template
  });
} catch (error) {
  if (
    !(error instanceof Error) ||
    error.message !== "email_delivery_uncertain"
  ) {
    throw error;
  }

  delivery = {
    accepted: null,
    providerId: null
  };

  console.warn("welcome_email_delivery_uncertain");
}
    const { data: marked, error: markError } = await supabase.rpc("faro_registrar_resultado_correo", {
      p_token_id: result.token_id,
      p_kind: "WELCOME",
      p_accepted: delivery.accepted,
      p_provider_id: delivery.providerId
    });
    if (markError || marked !== true) throw new Error(`email_result_rpc:${markError?.code || "unexpected_result"}`);
    if (delivery.accepted === false) return jsonResponse(request, 503, { ok: false, code: "EMAIL_TEMPORARILY_UNAVAILABLE" });

    return jsonResponse(request, 202, { ok: true, status: "PENDING" });
  } catch (error) {
    if (error instanceof PayloadTooLargeError) return jsonResponse(request, 413, { ok: false, code: "PAYLOAD_TOO_LARGE" });
    if (error instanceof InvalidJsonError) return jsonResponse(request, 400, { ok: false, code: "INVALID_JSON" });
    console.error(JSON.stringify({ event: "registration_failed", message: error instanceof Error ? error.message : "unknown" }));
    return jsonResponse(request, 500, { ok: false, code: "INTERNAL_ERROR" });
  }
});
