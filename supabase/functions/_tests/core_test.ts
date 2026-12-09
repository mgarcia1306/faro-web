import { assert, assertEquals } from "jsr:@std/assert@1";
import { normalizeRut, validateAndNormalizeRegistration } from "../_shared/core.js";

const validPayload = {
  nombre_empresa: "Ferretería Demo", rut_empresa: "76.123.456-0", contacto: "Ana Prueba", correo: "ana@example.test",
  whatsapp: "", region_empresa: 10, experiencia: "OCASIONAL", inscrito: "SI", cobertura_tipo: "REGIONAL", cobertura: [10, 14, 10],
  rubros_macro: ["Ferretería"], productos_estrella: ["Pernos", "pernos", "Taladros"], exclusiones: ["", "Usados"],
  monto_min: null, monto_max: 5000000, sello_mujer: null, flexibilidad_comercial: "SI_ENCARGO", acepta_terminos: true, acepta_alertas: true
};


Deno.test("normaliza y valida una ficha", () => {
  const result = validateAndNormalizeRegistration(validPayload);
  assert(result.ok && !result.spam);
  assert(result.value != null, "La ficha normalizada no puede ser nula");
  assertEquals(result.value.rut_empresa, "76123456-0");
  assertEquals(result.value.productos_estrella, ["Pernos", "Taladros"]);
});


Deno.test("normaliza formatos equivalentes de RUT", () => {
  assertEquals(normalizeRut("76.123.456-0"), normalizeRut("76123456-0"));
  assertEquals(normalizeRut("01.234.567-4"), "1234567-4");
  assertEquals(normalizeRut("1.000.005-k"), "1000005-K");
});

Deno.test("rechaza RUT y rango de montos inválidos", () => {
  assert(!validateAndNormalizeRegistration({ ...validPayload, rut_empresa: "76.123.456-7" }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, rut_empresa: "00.000.000-0" }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, rut_empresa: "76x123x456-0" }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, monto_min: 200, monto_max: 100 }).ok);
});

Deno.test("rechaza coerciones, regiones, sello y tamaños inválidos", () => {
  assert(!validateAndNormalizeRegistration({ ...validPayload, nombre_empresa: { value: "Empresa" } }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, region_empresa: "10" }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, cobertura: ["10"] }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, monto_max: "1000" }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, sello_mujer: "SI" }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, productos_estrella: [false] }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, nombre_empresa: "x".repeat(181) }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, productos_estrella: ["x".repeat(181)] }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, productos_estrella: Array(51).fill("producto") }).ok);
});

Deno.test("rechaza campos administrativos y desconocidos", () => {
  assert(!validateAndNormalizeRegistration({ ...validPayload, plan: "premium" }).ok);
  assert(!validateAndNormalizeRegistration({ ...validPayload, inesperado: true }).ok);
});

Deno.test("descarta el honeypot antes de persistir", () => {
  const result = validateAndNormalizeRegistration({ ...validPayload, segundo_apellido: "robot" });
  assert(result.ok && result.spam);
});
