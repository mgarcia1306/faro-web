(() => {
  "use strict";

  const button = document.getElementById("confirm-activation");
  const title = document.getElementById("activation-title");
  const copy = document.getElementById("activation-copy");
  const status = document.getElementById("activation-status");
  const card = document.getElementById("activation-card");
  const codeField = document.getElementById("activation-code-field");
  const codeInput = document.getElementById("activation-code");
  const codeError = document.getElementById("activation-code-error");
  if (!button || !title || !copy || !status || !card || !codeField || !codeInput || !codeError) return;

  const endpoint = window.FARO_ACTIVATION_ENDPOINT || (["faro-testing.web.app", "faro-testing.firebaseapp.com"].includes(location.hostname)
      ? "https://hgffemxgrfpmavwrijwf.supabase.co/functions/v1/activar-cliente" : "");
  if (window.location.search || window.location.hash) history.replaceState(null, "", window.location.pathname);

  function showError(message) {
    button.hidden = true;
    codeField.hidden = true;
    codeInput.value = "";
    card.classList.add("status-card--error");
    title.textContent = "No pudimos encender tu FARO";
    copy.textContent = message;
    status.textContent = "Si necesitas un nuevo código, vuelve a la página de confirmación (gracias.html).";
  }

  function showSuccess() {
    button.hidden = true;
    codeField.hidden = true;
    codeInput.value = "";
    card.classList.add("status-card--success");
    title.textContent = "¡Tu FARO está encendido!";
    copy.textContent = "Tu radar está activo y desde ahora comienzan tus 30 días gratuitos.";
    status.textContent = "Recibirás informes personalizados cuando FARO detecte oportunidades compatibles con tu empresa. Ahora puedes cerrar esta ventana.";
    history.replaceState(null, "", window.location.pathname);
  }

  button.addEventListener("click", async () => {
    const activationCode = codeInput.value.trim();
    codeError.textContent = "";
    if (!activationCode || activationCode.length < 40 || activationCode.length > 200 || !/^[A-Za-z0-9_-]+$/.test(activationCode)) {
      codeError.textContent = "Ingresa el código de activación completo recibido por correo.";
      codeInput.focus();
      return;
    }
    if (!endpoint) {
      showError("La activación no está configurada en este entorno. Ningún código de demostración puede activar el radar.");
      return;
    }

    button.disabled = true;
    button.textContent = "Encendiendo…";
    codeInput.value = "";
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ activation_code: activationCode }),
        referrerPolicy: "no-referrer"
      });
      const result = await response.json().catch(() => null);
      if (response.status === 400) {
        codeError.textContent = "El código es inválido, venció o ya fue utilizado.";
        return;
      }
      if (!response.ok || result?.status !== "ACTIVE" || result.ok !== true) throw new Error("activation_failed");
      showSuccess();
    } catch (_) {
      codeError.textContent = "No pudimos confirmar la activación. Vuelve a pegar tu código e inténtalo de nuevo.";
    } finally {
      button.disabled = false;
      button.textContent = "Confirmar activación";
    }
  });
})();
