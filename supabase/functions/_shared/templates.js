function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>'"]/g, (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character]);
}

function shell(title, greeting, body, activationUrl, activationCode, buttonLabel) {
  return `<!doctype html><html lang="es"><body style="margin:0;background:#f5f9fc;font-family:Arial,sans-serif;color:#172033"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:28px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#fff;border-radius:18px;overflow:hidden"><tr><td style="padding:30px;background:linear-gradient(135deg,#031331,#1d4c8c);color:#fff;text-align:center"><div style="font-size:30px;font-weight:800;letter-spacing:.08em">FARO</div><div style="margin-top:6px;color:#ceeaf6">Tu radar de oportunidades</div></td></tr><tr><td style="padding:40px"><p style="margin:0 0 10px;color:#1d4c8c;font-weight:700">${greeting}</p><h1 style="margin:0 0 20px;color:#031331;font-size:28px;line-height:1.2">${title}</h1>${body}<p style="margin:20px 0 8px;color:#68758a;font-size:13px;text-align:center">Copia este código de un solo uso:</p><div style="padding:14px;border:1px solid #b9d8e8;border-radius:8px;background:#eef7fc;color:#031331;font-family:Consolas,monospace;font-size:15px;font-weight:700;letter-spacing:.04em;text-align:center;word-break:break-all">${escapeHtml(activationCode)}</div><p style="margin:28px 0;text-align:center"><a href="${escapeHtml(activationUrl)}" style="display:inline-block;padding:15px 24px;border-radius:9px;background:#1668c7;color:#fff;text-decoration:none;font-weight:700">${buttonLabel}</a></p><p style="margin:0;color:#68758a;font-size:13px">El botón abre FARO sin incluir el código en la dirección. Pégalo en la pantalla y confirma la acción para activar el servicio.</p></td></tr><tr><td style="padding:24px;background:#eef7fc;color:#68758a;font-size:12px;text-align:center">FARO es un servicio independiente de ChileCompra y Mercado Público.</td></tr></table></td></tr></table></body></html>`;
}

export function welcomeEmail({ contacto, empresa, activationUrl, activationCode }) {
  const body = `<p style="line-height:1.7">Recibimos la solicitud de <strong>${escapeHtml(empresa)}</strong>. Tu radar todavía no está activo.</p><div style="margin:24px 0;padding:18px;border-left:4px solid #1d4c8c;background:#eef7fc"><strong>Los 30 días gratuitos comenzarán solo después de confirmar tu correo.</strong></div>`;
  return { subject: "Enciende tu FARO para comenzar", html: shell("Tu radar espera tu confirmación", `Hola ${escapeHtml(contacto)},`, body, activationUrl, activationCode, "Encender mi FARO") };
}

export function reminderEmail({ contacto, empresa, activationUrl, activationCode }) {
  const body = `<p style="line-height:1.7">Hace 24 horas recibimos la solicitud de <strong>${escapeHtml(empresa)}</strong>. El radar sigue pendiente y no ha comenzado a monitorear.</p><p style="line-height:1.7">Este es el único recordatorio automático de activación que enviaremos.</p>`;
  return { subject: "Tu FARO sigue pendiente de activación", html: shell("Tu radar aún no está encendido", `Hola ${escapeHtml(contacto)},`, body, activationUrl, activationCode, "Encender mi FARO") };
}

const REGION_NAMES = {1:"Tarapacá",2:"Antofagasta",3:"Atacama",4:"Coquimbo",5:"Valparaíso",6:"O’Higgins",7:"Maule",8:"Biobío",9:"Araucanía",10:"Los Lagos",11:"Aysén",12:"Magallanes",13:"Metropolitana",14:"Los Ríos",15:"Arica y Parinacota",16:"Ñuble"};
const PLAN_NAMES = {gratuito:"Prueba gratuita",pro:"Pro",premium:"Premium"};
const FLEX_NAMES = {NO:"Solo coincidencias exactas",SI_RELACIONADOS:"Puedo ofrecer alternativas relacionadas",SI_ENCARGO:"Puedo conseguir productos por encargo"};
const clp = value => value == null ? "Sin límite indicado" : new Intl.NumberFormat("es-CL",{style:"currency",currency:"CLP",maximumFractionDigits:0}).format(Number(value));
const localDate = value => {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat("es-CL",{dateStyle:"long",timeZone:"America/Santiago"}).format(date) : "No indicada";
};
const list = values => Array.isArray(values) && values.length ? values.join(", ") : "No indicado";
export function activatedWelcomeEmail(profile) {
  const rows = [
    ["Empresa", profile.nombre_empresa],
    ["Región de ubicación", REGION_NAMES[profile.region_empresa] || "No indicada"],
    ["Rubros comerciales", list(profile.rubros_macro)],
    ["Productos y servicios estrella", list(profile.productos_estrella)],
    ["Exclusiones", Array.isArray(profile.exclusiones) && profile.exclusiones.length ? profile.exclusiones.join(", ") : "Ninguna indicada"],
    ["Cobertura geográfica", profile.cobertura_tipo === "NACIONAL" ? "Todo Chile" : list((profile.cobertura || []).map(n => REGION_NAMES[n] || String(n)))],
    ["Monto mínimo", clp(profile.monto_min)],
    ["Monto máximo", clp(profile.monto_max)],
    ["Flexibilidad comercial", FLEX_NAMES[profile.flexibilidad_comercial] || "No indicada"],
    ["Sello Mujer declarado", profile.sello_mujer === true ? "Sí" : profile.sello_mujer === false ? "No" : "No indicado"]
  ];
  // Cantidad comercial del plan (no mostrar horarios ni ajustes internos del piloto).
  const frequency = profile.plan === "gratuito" ? "Hasta 1 envío diario" :
    profile.plan === "pro" ? "Hasta 2 envíos diarios" :
    profile.plan === "premium" || profile.inmediato === true ? "Alertas inmediatas al detectar oportunidades compatibles" :
    "Según las condiciones de tu plan";
  const planSummary = profile.plan === "gratuito"
    ? "Prueba gratuita · 30 días (vence el " + localDate(profile.fecha_fin) + ")"
    : (PLAN_NAMES[profile.plan] || "Plan vigente") + (profile.fecha_fin ? " (vence el " + localDate(profile.fecha_fin) + ")" : "");
  const rowHtml = rows.map(([key,value]) => '<tr><td style="padding:10px;border-bottom:1px solid #dce7ef;font-weight:700;vertical-align:top;width:34%">'+escapeHtml(key)+'</td><td style="padding:10px;border-bottom:1px solid #dce7ef;overflow-wrap:anywhere;word-break:break-word">'+escapeHtml(value ?? "No indicado")+'</td></tr>').join("");
  const html = '<!doctype html><html lang="es"><body style="margin:0;background:#f5f9fc;font-family:Arial,sans-serif;color:#172033"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 10px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:640px;background:#fff;border-radius:16px;overflow:hidden"><tr><td style="background:#031331;color:#fff;padding:24px;text-align:center"><strong style="font-size:28px;letter-spacing:.08em">FARO</strong><div style="color:#ceeaf6;margin-top:6px">Tu radar de oportunidades</div></td></tr><tr><td style="padding:25px"><p style="color:#1d4c8c;font-weight:700">Hola '+escapeHtml(profile.contacto)+',</p><h1 style="color:#031331;font-size:26px">¡Tu FARO está encendido!</h1><p>Bienvenido/a a FARO. El radar de <strong>'+escapeHtml(profile.nombre_empresa)+'</strong> está activo.</p><div style="background:#eef7fc;border-left:4px solid #1668c7;padding:14px"><strong>'+escapeHtml(planSummary)+'</strong><p style="margin:8px 0">Inicio: '+escapeHtml(localDate(profile.fecha_inicio))+'<br>Frecuencia de alertas: '+escapeHtml(frequency)+'</p></div><h2 style="color:#031331;font-size:20px">Qué esperar del servicio</h2><ul style="line-height:1.6;padding-left:20px"><li>Recibirás alertas de Compras Ágiles que FARO identifique como compatibles con tu perfil.</li><li>Si no se detectan nuevas coincidencias, puede que no recibas un correo.</li><li>Revisa los requisitos, montos, plazos y condiciones de cada oportunidad en Mercado Público antes de cotizar. FARO no cotiza ni garantiza adjudicaciones.</li></ul><h2 style="color:#031331;font-size:20px">Tu perfil comercial registrado</h2><p>Conserva este correo como respaldo de la configuración vigente al activar tu radar. Si deseas hacer cambios en tu perfil comercial, puedes solicitarlos respondiendo a este mismo correo.</p><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="table-layout:fixed;font-size:14px;background:#f8fafc">'+rowHtml+'</table><p style="margin-top:24px">¡Gracias por confiar en FARO!</p></td></tr><tr><td style="padding:18px;background:#eef7fc;color:#68758a;font-size:12px;text-align:center">FARO es un servicio independiente de ChileCompra y Mercado Público.</td></tr></table></td></tr></table></body></html>';
  return {subject:"¡Bienvenido a FARO! Tu radar está activo",html};
}
