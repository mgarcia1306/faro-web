
import { createClient } from "jsr:@supabase/supabase-js@2";
import { randomToken, sha256Hex } from "../_shared/core.js";
import { jsonResponse } from "../_shared/http.js";
import { sendEmail } from "../_shared/email.js";
import { reminderEmail } from "../_shared/templates.js";

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return jsonResponse(request, 405, {
      ok: false,
      code: "METHOD_NOT_ALLOWED"
    });
  }

  if (
    !Deno.env.get("REMINDER_JOB_SECRET") ||
    request.headers.get("x-faro-job-secret") !==
      Deno.env.get("REMINDER_JOB_SECRET")
  ) {
    return jsonResponse(request, 401, {
      ok: false,
      code: "UNAUTHORIZED"
    });
  }

  try {
    const url = Deno.env.get("SUPABASE_URL");
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const siteUrl = (
      Deno.env.get("PUBLIC_SITE_URL") ||
      "http://127.0.0.1:8000"
    ).replace(/\/$/, "");

    if (!url || !serviceKey) {
      throw new Error("missing_server_configuration");
    }

    const supabase = createClient(url, serviceKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false
      }
    });

    const { data: candidates, error } = await supabase.rpc(
      "faro_reclamar_recordatorios",
      { p_limit: 50 }
    );

    if (error) {
      throw new Error(`reminder_claim:${error.code || "unknown"}`);
    }

    let sent = 0;
    let uncertain = 0;
    let rejected = 0;
    let failed = 0;
    let skipped = 0;

    for (const candidate of candidates || []) {
      try {
        const token = randomToken();
        const tokenHash = await sha256Hex(token);

        const { data: prepared, error: prepareError } =
          await supabase.rpc("faro_preparar_token_recordatorio", {
            p_outbox_id: candidate.outbox_id,
            p_token_hash: tokenHash,
            p_token_expires_at: new Date(
              Date.now() + 48 * 60 * 60 * 1000
            ).toISOString()
          });

        if (prepareError) {
          throw new Error(
            `reminder_prepare:${prepareError.code || "unknown"}`
          );
        }

        if (prepared !== "READY") {
          skipped += 1;
          continue;
        }

        const template = reminderEmail({
          contacto: candidate.contacto,
          empresa: candidate.nombre_empresa,
          activationUrl: `${siteUrl}/activacion.html`,
          activationCode: token
        });

        let delivery: {
          accepted: boolean | null;
          providerId: string | null;
        };

        try {
          delivery = await sendEmail({
            kind: "REMINDER",
            to: candidate.correo,
            idempotencyKey: `faro-reminder-${tokenHash}`,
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

          console.warn("reminder_email_delivery_uncertain");
        }

        const { data: finalized, error: finalizeError } =
          await supabase.rpc("faro_finalizar_recordatorio", {
              p_outbox_id: candidate.outbox_id,
              p_token_hash: tokenHash,
              p_accepted: delivery.accepted,
              p_provider_id: delivery.providerId
          });

        if (finalizeError || finalized !== true) {
          throw new Error(
            `reminder_finalize:${finalizeError?.code || "unexpected_result"}`
          );
        }

        if (delivery.accepted === true) {
          sent += 1;
        } else if (delivery.accepted === null) {
          uncertain += 1;
        } else {
          rejected += 1;
        }

      } catch {
        failed += 1;

        console.error(JSON.stringify({
          event: "reminder_candidate_failed",
          outbox_id: candidate.outbox_id
        }));
      }
    }

    return jsonResponse(request, 200, {
      ok: failed === 0,
      processed: candidates?.length || 0,
      sent,
      uncertain,
      rejected,
      failed,
      skipped
    });

  } catch (error) {
    console.error(JSON.stringify({
      event: "reminder_failed",
      message: error instanceof Error ? error.message : "unknown"
    }));

    return jsonResponse(request, 500, {
      ok: false,
      code: "INTERNAL_ERROR"
    });
  }
});
