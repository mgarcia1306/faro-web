
import { sendEmail } from "../_shared/email.js";

function assert(condition: unknown, message: string) {
  if (!condition) throw new Error(message);
}

const message = {
  kind: "WELCOME",
  to: "faro.radar@gmail.com",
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
  FARO_ACTIVATION_TRANSPORT:"resend",
  RESEND_API_KEY: "re_TEST_FAKE_KEY",
  EMAIL_FROM: "FARO <onboarding@resend.dev>",
  EMAIL_TEST_MODE: "true",
  EMAIL_TEST_RECIPIENT: "faro.radar@gmail.com"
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

const smtpConfig = {
  SUPABASE_URL:"https://hgffemxgrfpmavwrijwf.supabase.co",
  EMAIL_TRANSPORT:"resend", SMTP_USER:message.to, SMTP_PASSWORD:"test",
  EMAIL_TEST_MODE:"true"
};

function gmail(final = "250 OK", rechazo = false) {
  const escrituras:string[]=[];
  const respuestas = ["220 smtp", "250-hola","250 OK","235 OK","250 OK",
      rechazo ? "550 NO":"250 OK","354 datos", final].filter(Boolean).join("\r\n")+"\r\n";
  const connect = async (opts: {hostname:string,port:number}) => {
    assert(opts.hostname==="smtp.gmail.com" && opts.port===465,"destino TLS inesperado");
    return {
      readable: new ReadableStream({start(c){
        for(const s of [respuestas.slice(0,10),respuestas.slice(10)]) c.enqueue(new TextEncoder().encode(s));
        c.close();
      }}),
      writable: new WritableStream({write(chunk){escrituras.push(new TextDecoder().decode(chunk));}}),
      close(){}
    };
  };
  return {connect,escrituras};
}

Deno.test("SMTP de alta y reenvío con un solo destinatario, UTF-8 y Message-ID estable",async()=>{
  await withConfig(smtpConfig,async()=>{
    for (const to of [message.to,Deno.env.get("FARO_PILOTO_2")].filter(Boolean)) {
      const m = {...message,to,kind:to===message.to?"WELCOME":"RESEND",html:"<b>Activación Ñ</b>"};
      const {connect,escrituras}=gmail();
      const r=await sendEmail(m,connect);
      assert(r.accepted && r.providerId?.endsWith("@gmail.com"),"no se registró la aceptación");
      assert(escrituras.filter(l=>l.startsWith("RCPT")).join("")==="RCPT TO:<"+to+">\r\n","sobre incorrecto");
      const data=escrituras.at(-1)!;
      assert(data.includes("Message-ID: <"+r.providerId+">"),"id incorrecto");
      assert(data.includes(btoa(String.fromCharCode(...new TextEncoder().encode(m.html)))),"HTML alterado");
      assert(data.endsWith("\r\n.\r\n"),"DATA sin terminar");
    }
  });
});

Deno.test("SMTP rechaza alias, cabeceras inyectadas y terceros antes de conectar",async()=>{
  await withConfig(smtpConfig,async()=>{
    const mock=gmail();
    for (const to of ["faro.radar+1@gmail.com","otro@example.test",message.to+"\r\nBcc: x@y.cl"]) {
      await expectError(()=>sendEmail({...message,to},mock.connect),"email_test_recipient_not_allowed");
    }
    assert(mock.escrituras.length===0,"SMTP no permitido");
  });
});

Deno.test("SMTP no recurre a Resend ante rechazo o pérdida de confirmación",async()=>{
  await withConfig(smtpConfig,async()=>{
    let intentos=0;
    await withMockFetch(async()=>{intentos++;return Response.json({});},async()=>{
      assert((await sendEmail(message,gmail("250 OK",true).connect)).accepted===false,"rechazo de RCPT");
      assert((await sendEmail(message,gmail("550 NO").connect)).accepted===false,"rechazo de DATA");
      const mock=gmail("");
      await expectError(()=>sendEmail(message,mock.connect),"email_delivery_uncertain");
      assert(intentos===0 && mock.escrituras.filter(x=>x==="DATA\r\n").length===1,"reintento indebido");
    });
  });
});
