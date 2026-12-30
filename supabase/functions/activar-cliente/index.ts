import { createClient } from "jsr:@supabase/supabase-js@2";
import { sha256Hex } from "../_shared/core.js";
import { sendEmail } from "../_shared/email.js";
import { dispatchActivationWelcome } from "../_shared/activation-welcome.js";
import { InvalidJsonError, PayloadTooLargeError, corsHeaders, jsonResponse, readJsonBody } from "../_shared/http.js";

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(request) });
  if (request.method !== "POST") return jsonResponse(request, 405, { ok: false, code: "METHOD_NOT_ALLOWED" });
  try {
    const body = await readJsonBody(request, 1024);
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).some((key) => key !== "activation_code")) {
      return jsonResponse(request, 400, { ok: false, code: "INVALID_REQUEST" });
    }
    const token = body.activation_code;
    if (typeof token !== "string" || token.length < 40 || token.length > 200 || !/^[A-Za-z0-9_-]+$/.test(token)) {
      return jsonResponse(request, 400, { ok: false, code: "INVALID_TOKEN" });
    }
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!url || !serviceKey) throw new Error("missing_server_configuration");
    const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await supabase.rpc("faro_activar_y_reservar_bienvenida", { p_token_hash: await sha256Hex(token) });
    if (error) throw new Error(`activation_rpc:${error.code || "unknown"}`);
    if (data?.activated !== true) return jsonResponse(request, 400, { ok: false, code: "INVALID_OR_EXPIRED_TOKEN" });
    // La activación ya está confirmada. Un fallo de correo no la revierte.
    await dispatchActivationWelcome({ reservation: data, send: sendEmail, log: (event: string) => console.warn(event), finish: async (id: number, delivery: { accepted: boolean | null; providerId: string | null }) => {
      const { data: marked, error: markError } = await supabase.rpc("faro_finalizar_bienvenida_activa", { p_outbox_id: id, p_accepted: delivery.accepted, p_provider_id: delivery.providerId });
      return !markError && marked === true;
    }});
    return jsonResponse(request, 200, { ok: true, status: "ACTIVE", trial_days: 30 });
  } catch (error) {
    if (error instanceof PayloadTooLargeError) return jsonResponse(request, 413, { ok: false, code: "PAYLOAD_TOO_LARGE" });
    if (error instanceof InvalidJsonError) return jsonResponse(request, 400, { ok: false, code: "INVALID_JSON" });
    console.error(JSON.stringify({ event: "activation_failed", message: error instanceof Error ? error.message : "unknown" }));
    return jsonResponse(request, 500, { ok: false, code: "INTERNAL_ERROR" });
  }
});
