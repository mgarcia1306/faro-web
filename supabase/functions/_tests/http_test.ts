import { assertEquals, assertRejects } from "jsr:@std/assert@1";
import { InvalidJsonError, PayloadTooLargeError, readJsonBody } from "../_shared/http.js";

Deno.test("lee JSON válido dentro del límite", async () => {
  const request = new Request("http://local.test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ok: true })
  });
  assertEquals(await readJsonBody(request, 1024), { ok: true });
});

Deno.test("rechaza el tamaño real aunque no exista Content-Length", async () => {
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(`{"data":"${"x".repeat(2048)}"}`));
      controller.close();
    }
  });
  const request = new Request("http://local.test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: stream
  });
  await assertRejects(() => readJsonBody(request, 1024), PayloadTooLargeError);
});

Deno.test("rechaza tipos de contenido y JSON inválidos", async () => {
  await assertRejects(() => readJsonBody(new Request("http://local.test", { method: "POST", body: "{}" }), 1024), InvalidJsonError);
  await assertRejects(() => readJsonBody(new Request("http://local.test", { method: "POST", headers: { "content-type": "application/json" }, body: "{" }), 1024), InvalidJsonError);
});

Deno.test("piloto permite solo el buzón exacto, incluso si se cambia el secreto de destino", async () => {
  const { verificarPiloto } = await import("../_shared/http.js");
  const correo = "faro.radar@gmail.com";
  const variables: Record<string, string> = {
    SUPABASE_URL: "https://hgffemxgrfpmavwrijwf.supabase.co", EMAIL_TEST_MODE: "true",
    EMAIL_TRANSPORT: "resend", RESEND_API_KEY: "test", EMAIL_FROM: "test@example.test",
    EMAIL_TEST_RECIPIENT: correo,
  };
  const verificar = (direccion: string) => verificarPiloto(new Request("https://example.test"), direccion, (k: string) => variables[k]);
  assertEquals(await verificar(correo), null);
  for (const otro of ["faro.radar+01@gmail.com", "otro@example.test"]) {
    variables.EMAIL_TEST_RECIPIENT = correo;
    assertEquals((await verificar(otro))?.status, 202);
    variables.EMAIL_TEST_RECIPIENT = otro;
    assertEquals((await verificar(otro))?.status, 202);
  }
});
