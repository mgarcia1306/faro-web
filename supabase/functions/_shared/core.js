export const REGION_CODES = Object.freeze([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16]);
export const FLEXIBILITY_VALUES = Object.freeze(["NO", "SI_RELACIONADOS", "SI_ENCARGO"]);
export const TERMS_VERSION = "2026-11-27";

export const FIELD_LIMITS = Object.freeze({
  nombre_empresa: 180,
  contacto: 160,
  correo: 254,
  whatsapp: 40,
  experiencia: 30,
  inscrito: 20,
  cobertura_tipo: 16,
  flexibilidad_comercial: 30,
  rubro: 120,
  producto: 180,
  exclusion: 180,
  rubros_macro: 20,
  productos_estrella: 50,
  exclusiones: 50
});

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i;
const ALLOWED_EXPERIENCE = new Set(["NUNCA", "OCASIONAL", "FRECUENTE"]);
const ALLOWED_PROVIDER_STATUS = new Set(["SI", "NO", "NO_SE"]);
const ALLOWED_FIELDS = new Set([
  "nombre_empresa", "rut_empresa", "contacto", "correo", "whatsapp", "region_empresa",
  "experiencia", "inscrito", "cobertura_tipo", "cobertura", "rubros_macro",
  "productos_estrella", "exclusiones", "monto_min", "monto_max", "sello_mujer",
  "flexibilidad_comercial", "acepta_terminos", "acepta_alertas", "segundo_apellido"
]);
const FORBIDDEN_ADMIN_FIELDS = new Set(["plan", "estado", "fecha_inicio", "fecha_fin", "ultima_alerta_at", "version_terminos", "fecha_aceptacion"]);

function parseRut(value) {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  const plain = /^(\d{7,8})-([0-9kK])$/.exec(raw);
  const dotted = /^(\d{1,2})\.(\d{3})\.(\d{3})-([0-9kK])$/.exec(raw);
  if (!plain && !dotted) return null;
  const body = plain ? plain[1] : `${dotted[1]}${dotted[2]}${dotted[3]}`;
  const digit = (plain ? plain[2] : dotted[4]).toUpperCase();
  if (!/^\d{7,8}$/.test(body) || /^0+$/.test(body)) return null;
  return { body, digit, canonical: `${body.length === 8 ? body.replace(/^0/, "") : body}-${digit}` };
}

export function normalizeRut(value) {
  return parseRut(value)?.canonical ?? null;
}

export function isValidRut(value) {
  const parsed = parseRut(value);
  if (!parsed) return false;
  const { body, digit } = parsed;
  let sum = 0;
  let multiplier = 2;
  for (let index = body.length - 1; index >= 0; index -= 1) {
    sum += Number(body[index]) * multiplier;
    multiplier = multiplier === 7 ? 2 : multiplier + 1;
  }
  const result = 11 - (sum % 11);
  const expected = result === 11 ? "0" : result === 10 ? "K" : String(result);
  return digit === expected;
}

function normalizeString(value) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : null;
}

function validateString(value, maxLength, { required = true } = {}) {
  const normalized = normalizeString(value);
  if (normalized === null) return { ok: false, value: null };
  if ((required && !normalized) || normalized.length > maxLength) return { ok: false, value: normalized };
  return { ok: true, value: normalized || null };
}

function validateTextArray(value, maxItems, maxLength, { required = false } = {}) {
  if (!Array.isArray(value) || value.length > maxItems) return { ok: false, value: [] };
  const seen = new Set();
  const result = [];
  for (const item of value) {
    if (typeof item !== "string") return { ok: false, value: [] };
    const cleaned = item.trim().replace(/\s+/g, " ");
    if (cleaned.length > maxLength) return { ok: false, value: [] };
    const key = cleaned.toLocaleLowerCase("es-CL");
    if (!cleaned || seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
  }
  return { ok: !required || result.length > 0, value: result };
}

function validateNullableInteger(value) {
  if (value === null) return { ok: true, value: null };
  return { ok: typeof value === "number" && Number.isSafeInteger(value), value };
}

function validateRegions(value) {
  if (!Array.isArray(value) || value.length > REGION_CODES.length) return { ok: false, value: [] };
  if (value.some((item) => typeof item !== "number" || !Number.isInteger(item) || !REGION_CODES.includes(item))) return { ok: false, value: [] };
  return { ok: true, value: [...new Set(value)].sort((a, b) => a - b) };
}

export function maskEmail(value) {
  const [local = "", domain = ""] = String(value ?? "").split("@");
  if (!local || !domain) return "correo registrado";
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${"*".repeat(Math.max(3, Math.min(8, local.length - visible.length)))}@${domain}`;
}

export function validateAndNormalizeRegistration(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, code: "INVALID_PAYLOAD", errors: ["payload"] };
  }

  const keys = Object.keys(payload);
  if (keys.some((key) => FORBIDDEN_ADMIN_FIELDS.has(key))) {
    return { ok: false, code: "VALIDATION_ERROR", errors: ["administrative_fields"] };
  }
  if (keys.some((key) => !ALLOWED_FIELDS.has(key))) {
    return { ok: false, code: "VALIDATION_ERROR", errors: ["unknown_fields"] };
  }
  if (payload.segundo_apellido !== undefined && typeof payload.segundo_apellido !== "string") {
    return { ok: false, code: "VALIDATION_ERROR", errors: ["segundo_apellido"] };
  }
  if (typeof payload.segundo_apellido === "string" && payload.segundo_apellido.trim()) {
    return { ok: true, spam: true, value: null };
  }

  const nombreEmpresa = validateString(payload.nombre_empresa, FIELD_LIMITS.nombre_empresa);
  const contacto = validateString(payload.contacto, FIELD_LIMITS.contacto);
  const correo = validateString(payload.correo, FIELD_LIMITS.correo);
  const whatsapp = payload.whatsapp === null ? { ok: true, value: null } : validateString(payload.whatsapp, FIELD_LIMITS.whatsapp, { required: false });
  const experiencia = validateString(payload.experiencia, FIELD_LIMITS.experiencia);
  const inscrito = validateString(payload.inscrito, FIELD_LIMITS.inscrito);
  const coberturaTipo = validateString(payload.cobertura_tipo, FIELD_LIMITS.cobertura_tipo);
  const flexibilidad = validateString(payload.flexibilidad_comercial, FIELD_LIMITS.flexibilidad_comercial);
  const cobertura = validateRegions(payload.cobertura);
  const rubros = validateTextArray(payload.rubros_macro, FIELD_LIMITS.rubros_macro, FIELD_LIMITS.rubro, { required: true });
  const productos = validateTextArray(payload.productos_estrella, FIELD_LIMITS.productos_estrella, FIELD_LIMITS.producto, { required: true });
  const exclusiones = validateTextArray(payload.exclusiones, FIELD_LIMITS.exclusiones, FIELD_LIMITS.exclusion);
  const montoMin = validateNullableInteger(payload.monto_min);
  const montoMax = validateNullableInteger(payload.monto_max);
  const regionEmpresaValid = typeof payload.region_empresa === "number" && Number.isInteger(payload.region_empresa) && REGION_CODES.includes(payload.region_empresa);
  const selloMujerValid = payload.sello_mujer === true || payload.sello_mujer === false || payload.sello_mujer === null;
  const canonicalRut = normalizeRut(payload.rut_empresa);
  const value = {
    nombre_empresa: nombreEmpresa.value,
    rut_empresa: canonicalRut,
    contacto: contacto.value,
    correo: typeof correo.value === "string" ? correo.value.toLowerCase() : correo.value,
    whatsapp: whatsapp.value,
    region_empresa: payload.region_empresa,
    experiencia: typeof experiencia.value === "string" ? experiencia.value.toUpperCase() : experiencia.value,
    inscrito: typeof inscrito.value === "string" ? inscrito.value.toUpperCase() : inscrito.value,
    cobertura_tipo: typeof coberturaTipo.value === "string" ? coberturaTipo.value.toUpperCase() : coberturaTipo.value,
    cobertura: cobertura.value,
    rubros_macro: rubros.value,
    productos_estrella: productos.value,
    exclusiones: exclusiones.value,
    monto_min: montoMin.value,
    monto_max: montoMax.value,
    sello_mujer: payload.sello_mujer,
    flexibilidad_comercial: typeof flexibilidad.value === "string" ? flexibilidad.value.toUpperCase() : flexibilidad.value,
    acepta_terminos: payload.acepta_terminos === true,
    acepta_alertas: payload.acepta_alertas === true
  };

  const errors = [];
  if (!nombreEmpresa.ok) errors.push("nombre_empresa");
  if (!contacto.ok) errors.push("contacto");
  if (!canonicalRut || !isValidRut(payload.rut_empresa)) errors.push("rut_empresa");
  if (!correo.ok || !EMAIL_PATTERN.test(value.correo || "")) errors.push("correo");
  if (!whatsapp.ok) errors.push("whatsapp");
  if (!regionEmpresaValid) errors.push("region_empresa");
  if (!experiencia.ok || !ALLOWED_EXPERIENCE.has(value.experiencia)) errors.push("experiencia");
  if (!inscrito.ok || !ALLOWED_PROVIDER_STATUS.has(value.inscrito)) errors.push("inscrito");
  if (!rubros.ok) errors.push("rubros_macro");
  if (!productos.ok) errors.push("productos_estrella");
  if (!exclusiones.ok) errors.push("exclusiones");
  if (!flexibilidad.ok || !FLEXIBILITY_VALUES.includes(value.flexibilidad_comercial)) errors.push("flexibilidad_comercial");
  if (!coberturaTipo.ok || !["NACIONAL", "REGIONAL"].includes(value.cobertura_tipo)) errors.push("cobertura_tipo");
  if (!cobertura.ok || (value.cobertura_tipo === "REGIONAL" && !value.cobertura.length) || (value.cobertura_tipo === "NACIONAL" && value.cobertura.length)) errors.push("cobertura");
  if (!montoMin.ok || (montoMin.value !== null && montoMin.value < 0)) errors.push("monto_min");
  if (!montoMax.ok || (montoMax.value !== null && montoMax.value < 0)) errors.push("monto_max");
  if (montoMin.ok && montoMax.ok && montoMin.value !== null && montoMax.value !== null && montoMin.value > montoMax.value) errors.push("monto_rango");
  if (!selloMujerValid) errors.push("sello_mujer");
  if (!value.acepta_terminos) errors.push("acepta_terminos");
  if (!value.acepta_alertas) errors.push("acepta_alertas");
  return errors.length ? { ok: false, code: "VALIDATION_ERROR", errors } : { ok: true, spam: false, value };
}

export function randomToken(byteLength = 32) {
  const bytes = crypto.getRandomValues(new Uint8Array(byteLength));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export async function sha256Hex(value) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(signature)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
