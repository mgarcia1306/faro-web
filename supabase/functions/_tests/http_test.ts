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
