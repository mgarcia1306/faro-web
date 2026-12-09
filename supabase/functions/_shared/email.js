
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

export async function sendEmail(message) {
  const transport = Deno.env.get("EMAIL_TRANSPORT");

  if (transport === "simulation") {
    return sendSimulatedEmail(message);
  }

  if (transport !== "resend") {
    throw new Error("email_transport_not_configured");
  }

  const apiKey = Deno.env.get("RESEND_API_KEY");
  const from = Deno.env.get("EMAIL_FROM");
  const testMode = Deno.env.get("EMAIL_TEST_MODE");
  const testRecipient = Deno.env.get("EMAIL_TEST_RECIPIENT");

  if (!apiKey || !from || !testRecipient) {
    throw new Error("email_configuration_missing");
  }

  // En esta etapa solo se permiten pruebas controladas.
  if (testMode !== "true") {
    throw new Error("production_email_disabled");
  }

  if (
    message.to.trim().toLowerCase() !==
    testRecipient.trim().toLowerCase()
  ) {
    throw new Error("email_test_recipient_not_allowed");
  }

  if (!message.idempotencyKey) {
    throw new Error("email_idempotency_key_missing");
  }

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
