const DEFAULT_LOCAL_ORIGINS = ["http://127.0.0.1:5500", "http://localhost:5500", "http://127.0.0.1:8000", "http://localhost:8000"];

export function corsHeaders(request) {
  const origin = request.headers.get("origin") || "";
  const configured = (Deno.env.get("ALLOWED_ORIGINS") || "").split(",").map((item) => item.trim()).filter(Boolean);
  const alojado = Deno.env.get("SUPABASE_URL") === "https://hgffemxgrfpmavwrijwf.supabase.co";
  const defaults = alojado ? ["https://faro-testing.web.app", "https://faro-testing.firebaseapp.com"] : DEFAULT_LOCAL_ORIGINS;
  const allowed = configured.length ? configured : defaults;
  return {
    "Access-Control-Allow-Origin": allowed.includes(origin) ? origin : allowed[0],
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };
}

export function jsonResponse(request, status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(request), "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
  });
}

export class PayloadTooLargeError extends Error {}
export class InvalidJsonError extends Error {}

export async function readJsonBody(request, maxBytes) {
  const contentType = request.headers.get("content-type") || "";
  if (!/^application\/json(?:\s*;|$)/i.test(contentType)) throw new InvalidJsonError("content_type");
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maxBytes) throw new PayloadTooLargeError("declared_size");
  if (!request.body) throw new InvalidJsonError("missing_body");

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel();
        throw new PayloadTooLargeError("stream_size");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (_) {
    throw new InvalidJsonError("invalid_json");
  }
}

function isPlausibleIp(value) {
  if (!value || value.length > 45 || value.includes(",") || /\s/.test(value)) return false;
  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(value)) return value.split(".").every((part) => Number(part) <= 255);
  return /^[0-9a-f:]+$/i.test(value) && value.includes(":");
}

export function trustedClientAddress(request) {
  const headerName = (Deno.env.get("TRUSTED_CLIENT_IP_HEADER") || "").trim().toLowerCase();
  if (!headerName || !/^[a-z0-9-]+$/.test(headerName)) return null;
  const value = request.headers.get(headerName)?.trim() || "";
  return isPlausibleIp(value) ? value : null;
}


export async function verificarPiloto(request, correo, env) {
  if (env("SUPABASE_URL") !== "https://hgffemxgrfpmavwrijwf.supabase.co") return null;
  const permitido = env("EMAIL_TEST_RECIPIENT")?.trim().toLowerCase();
  if (!permitido || env("EMAIL_TEST_MODE") !== "true" || env("EMAIL_TRANSPORT") !== "resend" ||
      !env("RESEND_API_KEY") || !env("EMAIL_FROM")) {
    return jsonResponse(request, 503, { ok: false, code: "EMAIL_NOT_READY" });
  }
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(permitido));
  const huella = Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,"0")).join("");
  if (huella !== "017035a8332236a45482f99ba9d7fd3dbce705ad4cd6e313677a40dd6a3720ec" || correo !== permitido) {
    return jsonResponse(request, 202, { ok: true, status: "PENDING" });
  }
  return null;
}
