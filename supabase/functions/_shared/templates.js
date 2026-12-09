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
