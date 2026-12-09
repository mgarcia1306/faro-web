
import { sendEmail } from "../_shared/email.js";

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

const message = {
  kind: "WELCOME",
  to: "test@example.com",
  subject: "Prueba FARO",
  html: "<p>Correo de prueba</p>",
  idempotencyKey: "faro-test-001"
};

async function withConfig(
  config: Record<string, string>,
  run: () => Promise<void>
) {
  const previous = new Map<string, string | undefined>();

  for (const [key, value] of Object.entries(config)) {
    previous.set(key, Deno.env.get(key));
    Deno.env.set(key, value);
  }

  try {
    await run();
  } finally {
    for (const [key, value] of previous) {
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    }
  }
}

const resendConfig = {
  EMAIL_TRANSPORT: "resend",
  RESEND_API_KEY: "re_TEST_FAKE_KEY",
  EMAIL_FROM: "FARO <onboarding@resend.dev>",
  EMAIL_TEST_MODE: "true",
  EMAIL_TEST_RECIPIENT: "test@example.com"
};

async function withMockFetch(
  mock: typeof fetch,
  run: () => Promise<void>
) {
  const original = globalThis.fetch;
  globalThis.fetch = mock;

  try {
    await run();
  } finally {
    globalThis.fetch = original;
  }
}

async function expectError(
  run: () => Promise<unknown>,
  expected: string
) {
  try {
    await run();
  } catch (error) {
    assert(
      error instanceof Error && error.message === expected,
      `Error inesperado: ${String(error)}`
    );
    return;
  }

  throw new Error(`Se esperaba el error: ${expected}`);
}

Deno.test("simulacion exitosa", async () => {
  await withConfig({
    EMAIL_TRANSPORT: "simulation",
    SIMULATE_EMAIL_FAILURE: "false"
  }, async () => {
    const result = await sendEmail(message);
    assert(result.accepted === true, "Debe aceptar el envio");
    assert(
      result.providerId?.startsWith("simulation-"),
      "Identificador incorrecto"
    );
  });
});

Deno.test("simulacion de rechazo", async () => {
  await withConfig({
    EMAIL_TRANSPORT: "simulation",
    SIMULATE_EMAIL_FAILURE: "true"
  }, async () => {
    const result = await sendEmail(message);
    assert(result.accepted === false, "Debe rechazar el envio");
    assert(result.providerId === null, "No debe existir ID");
  });
});

Deno.test("Resend acepta el correo", async () => {
  await withConfig(resendConfig, async () => {
    await withMockFetch(async (_input, init) => {
      const headers = new Headers(init?.headers);

      assert(
        headers.get("Idempotency-Key") === message.idempotencyKey,
        "Falta la clave de idempotencia"
      );

      const body = JSON.parse(String(init?.body));

      assert(body.to[0] === message.to, "Destinatario incorrecto");
      assert(body.subject === message.subject, "Asunto incorrecto");
      assert(body.html === message.html, "HTML incorrecto");

      return Response.json({ id: "resend-test-001" });
    }, async () => {
      const result = await sendEmail(message);
      assert(result.accepted === true, "Debe aceptar");
      assert(result.providerId === "resend-test-001", "ID incorrecto");
    });
  });
});

Deno.test("Resend rechaza explicitamente el correo", async () => {
  await withConfig(resendConfig, async () => {
    await withMockFetch(async () => {
      return Response.json(
        { message: "Invalid request" },
        { status: 422 }
      );
    }, async () => {
      const result = await sendEmail(message);
      assert(result.accepted === false, "Debe rechazar");
      assert(result.providerId === null, "No debe existir ID");
    });
  });
});

Deno.test("bloquea destinatarios no autorizados", async () => {
  await withConfig(resendConfig, async () => {
    await expectError(
      () => sendEmail({
        ...message,
        to: "otro@example.com"
      }),
      "email_test_recipient_not_allowed"
    );
  });
});

Deno.test("bloquea envios de produccion", async () => {
  await withConfig({
    ...resendConfig,
    EMAIL_TEST_MODE: "false"
  }, async () => {
    await expectError(
      () => sendEmail(message),
      "production_email_disabled"
    );
  });
});

Deno.test("detecta errores de conexion", async () => {
  await withConfig(resendConfig, async () => {
    await withMockFetch(async () => {
      throw new TypeError("Network error");
    }, async () => {
      await expectError(
        () => sendEmail(message),
        "email_delivery_uncertain"
      );
    });
  });
});

Deno.test("detecta respuesta incierta del proveedor", async () => {
  await withConfig(resendConfig, async () => {
    await withMockFetch(async () => {
      return new Response(null, { status: 500 });
    }, async () => {
      await expectError(
        () => sendEmail(message),
        "email_delivery_uncertain"
      );
    });
  });
});

Deno.test("detecta respuesta exitosa sin identificador", async () => {
  await withConfig(resendConfig, async () => {
    await withMockFetch(async () => {
      return Response.json({});
    }, async () => {
      await expectError(
        () => sendEmail(message),
        "email_delivery_uncertain"
      );
    });
  });
});

Deno.test("detecta respuesta JSON ilegible del proveedor", async () => {
  await withConfig(resendConfig, async () => {
    await withMockFetch(async () => {
      return new Response("invalid-json", {
        status: 200,
        headers: {
          "Content-Type": "application/json"
        }
      });
    }, async () => {
      await expectError(
        () => sendEmail(message),
        "email_delivery_uncertain"
      );
    });
  });
});