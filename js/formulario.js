(() => {
  "use strict";

  const form = document.getElementById("clienteForm");
  if (!form) return;

  const steps = [...form.querySelectorAll(".wizard-step")];
  const progressItems = [...document.querySelectorAll("[data-progress-step]")];
  const previousButton = document.getElementById("prev-step");
  const nextButton = document.getElementById("next-step");
  const submitButton = document.getElementById("submit-radar");
  const stepStatus = document.getElementById("step-status");
  const summaryGrid = document.getElementById("summary-grid");
  const successPanel = document.getElementById("simulation-success");
  const regionsFieldset = document.getElementById("regiones-fieldset");
  const regionCheckboxes = [...document.querySelectorAll(".region")];
  let currentStep = 1;
  let simulatedRecord = null;
  window.FARO_LOCAL_SIMULATION = null;

  const getValue = (id) => document.getElementById(id)?.value.trim() || "";
  const getCheckedValue = (name) => form.querySelector(`input[name="${name}"]:checked`)?.value || "";
  const selectedText = (id) => {
    const element = document.getElementById(id);
    return element?.selectedOptions[0]?.textContent.trim() || "";
  };

  const rubroApi = window.FaroSugerencias;
  const rubroArea = document.getElementById("rubros");
  const rubroOpciones = document.getElementById("rubros-opciones");
  const rubroLista = document.getElementById("rubros-seleccionados");
  const rubroManual = document.getElementById("rubro-manual");
  const rubroPanel = document.getElementById("rubro-manual-panel");
  const rubroSugerencia = document.getElementById("rubro-sugerencia");
  const rubroConfirmar = document.getElementById("rubro-confirmar");
  const rubroConservar = document.getElementById("rubro-conservar");
  let rubrosElegidos = [], rubroCatalogo = null, sugerido = null;
  const areasElegidas = new Set();
  function renderAreas() {
    rubroArea.replaceChildren();
    for (const grupo of rubroCatalogo?.grupos ?? []) {
      const label = document.createElement("label");
      const check = document.createElement("input");
      const texto = document.createElement("span");
      check.type = "checkbox";
      check.value = grupo.id;
      check.checked = areasElegidas.has(grupo.id);
      check.setAttribute("aria-controls", "rubros-opciones");
      texto.textContent = grupo.nombre;
      check.addEventListener("change", () => {
        if (check.checked) areasElegidas.add(grupo.id);
        else {
          areasElegidas.delete(grupo.id);
          const ids = new Set(grupo.rubros.map(r => r.id));
          rubrosElegidos = rubrosElegidos.filter(item => !ids.has(item.id));
        }
        clearError(rubroArea, "rubros-error");
        renderRubros();
      });
      label.append(check, texto);
      rubroArea.append(label);
    }
  }
  function renderRubros() {
    rubroOpciones.replaceChildren();
    for (const grupo of rubroCatalogo?.grupos ?? []) {
      if (!areasElegidas.has(grupo.id)) continue;
      const section = document.createElement("section");
      const heading = document.createElement("h3");
      heading.textContent = grupo.nombre;
      const grid = document.createElement("div");
      grid.className = "rubros-grid";
      section.append(heading, grid);
      for (const r of grupo.rubros) {
        const label = document.createElement("label"), check = document.createElement("input");
        check.type = "checkbox";
        check.value = r.id;
        check.checked = rubrosElegidos.some(item => item.id === r.id);
        check.addEventListener("change", () => {
          if (check.checked) agregarSeleccionRubro(r);
          else {
            rubrosElegidos = rubrosElegidos.filter(item => item.id !== r.id);
            clearError(rubroArea, "rubros-error");
            renderRubros();
          }
          [...rubroOpciones.querySelectorAll("input")].find(input => input.value === r.id)?.focus();
        });
        const texto = document.createElement("span");
        texto.textContent = r.nombre;
        label.append(check, texto);
        grid.append(label);
      }
      rubroOpciones.append(section);
    }
    document.getElementById("rubros-contador").textContent =
      rubroApi.rubrosPayload(rubrosElegidos).length + " de 20 valores";
    rubroLista.replaceChildren();
    if (!rubrosElegidos.length) {
      const li=document.createElement("li");li.textContent="Sin rubros seleccionados";rubroLista.append(li);
    }
    rubrosElegidos.forEach((item,i) => {
      const li = document.createElement("li"), texto=document.createElement("span");
      texto.textContent = item.original && item.original!==item.nombre ? item.original+" → "+item.nombre : item.nombre;
      const quitar=document.createElement("button");quitar.type="button";quitar.textContent="×";quitar.setAttribute("aria-label","Quitar "+texto.textContent);
      quitar.addEventListener("click",()=>{rubrosElegidos=rubroApi.quitarRubro(rubrosElegidos,i); renderRubros();rubroArea.focus();});
      li.append(texto,quitar);rubroLista.append(li);
    });
  }
  function agregarSeleccionRubro(r, original=null) {
    try {
      rubrosElegidos=rubroApi.agregarRubro(rubrosElegidos,r,original);
      const grupo = r && rubroCatalogo?.grupos.find(g => g.rubros.some(item => item.id === r.id));
      if (grupo && !areasElegidas.has(grupo.id)) {
        areasElegidas.add(grupo.id);
        renderAreas();
      }
      clearError(rubroArea,"rubros-error");
      renderRubros();
      return true;
    } catch(error) {setError(rubroArea,"rubros-error",error.message);renderRubros();return false;}
  }
  function limpiarSugerencia() {sugerido=null;rubroSugerencia.hidden=true;rubroConfirmar.hidden=true;rubroConservar.hidden=true;}
  function abrirManual() {rubroPanel.hidden=false;rubroManual.focus();}
  function finalizarManual(r) {
    if(agregarSeleccionRubro(r,rubroManual.value)) {
      rubroManual.value="";limpiarSugerencia();rubroPanel.hidden=true;
      document.getElementById("rubro-otro").focus();
    }
  }
  document.getElementById("rubro-otro").addEventListener("click",abrirManual);
  document.getElementById("rubro-cancelar").addEventListener("click",()=>{
    rubroManual.value="";limpiarSugerencia();rubroPanel.hidden=true;
    clearError(rubroArea,"rubros-error");document.getElementById("rubro-otro").focus();
  });
  rubroManual.addEventListener("input",limpiarSugerencia);
  rubroManual.addEventListener("keydown",event=>{
    if(event.key!=="Enter" || event.isComposing) return;
    event.preventDefault();
    if(!rubroApi.normalizarTexto(rubroManual.value)){setError(rubroArea,"rubros-error","Escribe un rubro válido.");return;}
    sugerido=rubroCatalogo?.sugerir(rubroManual.value)??null;
    clearError(rubroArea,"rubros-error");
    document.getElementById("rubro-mensaje").textContent=sugerido?"Rubro sugerido: "+sugerido.nombre:"No encontramos una sugerencia cercana, pero puedes guardar tu rubro personalizado.";
    rubroConfirmar.hidden=!sugerido;rubroConservar.hidden=false;rubroSugerencia.hidden=false;
  });
  rubroConfirmar.addEventListener("click",()=>{if(sugerido)finalizarManual(sugerido);});
  document.getElementById("rubro-conservar").addEventListener("click",()=>finalizarManual(null));
  // Carga únicamente el catálogo pequeño. Si no está disponible, queda la entrada manual.
  fetch("data/rubros_faro.json").then(r=>{if(!r.ok)throw Error("Catálogo no disponible");return r.json();})
    .then(mapa=>{
      rubroCatalogo=rubroApi.indexarRubros(mapa);
      renderAreas();
      renderRubros();
    }).catch(()=>{
      rubroArea.textContent = "Catálogo no disponible";
      document.getElementById("rubros-carga").textContent="Puedes ingresar tus rubros manualmente.";
    });
  renderRubros();

  function normalizeIntegerArray(values) {
    return [...new Set(values.map((value) => Number.parseInt(value, 10)).filter(Number.isInteger))];
  }

  function nullableInteger(value) {
    if (value === "") return null;
    const parsedValue = Number(value);
    return Number.isInteger(parsedValue) ? parsedValue : null;
  }

  function normalizeSeal(value) {
    if (value === "SI") return true;
    if (value === "NO") return false;
    return null;
  }

  function errorContainer(element) {
    return element?.closest(".field, fieldset, .terms-box") || null;
  }

  function setError(element, errorId, message) {
    const error = document.getElementById(errorId);
    if (error) error.textContent = message;
    if (element) {
      element.setAttribute("aria-invalid", "true");
      errorContainer(element)?.classList.add("has-error");
    }
  }

  function clearError(element, errorId) {
    const error = document.getElementById(errorId);
    if (error) error.textContent = "";
    if (element) {
      element.removeAttribute("aria-invalid");
      errorContainer(element)?.classList.remove("has-error");
    }
  }

  function clearStepErrors(stepNumber) {
    const step = steps.find((item) => Number(item.dataset.step) === stepNumber);
    step?.querySelectorAll(".field-error").forEach((error) => { error.textContent = ""; });
    step?.querySelectorAll("[aria-invalid]").forEach((element) => element.removeAttribute("aria-invalid"));
    step?.querySelectorAll(".has-error").forEach((element) => element.classList.remove("has-error"));
  }

  function requireField(id, label) {
    const element = document.getElementById(id);
    const errorId = `${id}-error`;
    clearError(element, errorId);
    if (!getValue(id)) {
      setError(element, errorId, `Ingresa ${label}.`);
      return false;
    }
    return true;
  }

  function parseRut(rut) {
    if (typeof rut !== "string") return null;
    const raw = rut.trim();
    const plain = /^(\d{7,8})-([0-9kK])$/.exec(raw);
    const dotted = /^(\d{1,2})\.(\d{3})\.(\d{3})-([0-9kK])$/.exec(raw);
    if (!plain && !dotted) return null;
    const body = plain ? plain[1] : `${dotted[1]}${dotted[2]}${dotted[3]}`;
    const digit = (plain ? plain[2] : dotted[4]).toUpperCase();
    if (!/^\d{7,8}$/.test(body) || /^0+$/.test(body)) return null;
    return { body, digit };
  }

  function isValidRut(rut) {
    const parsed = parseRut(rut);
    if (!parsed) return false;
    const { body, digit: suppliedDigit } = parsed;
    let sum = 0;
    let multiplier = 2;
    for (let index = body.length - 1; index >= 0; index -= 1) {
      sum += Number(body[index]) * multiplier;
      multiplier = multiplier === 7 ? 2 : multiplier + 1;
    }
    const result = 11 - (sum % 11);
    const expectedDigit = result === 11 ? "0" : result === 10 ? "K" : String(result);
    return suppliedDigit === expectedDigit;
  }

  function formatRut(rut) {
    const parsed = parseRut(rut);
    if (!parsed) return typeof rut === "string" ? rut.trim() : "";
    const body = parsed.body.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return `${body}-${parsed.digit}`;
  }

  function focusFirstError(stepNumber) {
    const step = steps.find((item) => Number(item.dataset.step) === stepNumber);
    step?.querySelector("[aria-invalid='true']")?.focus();
  }

  function validateStepOne() {
    clearStepErrors(1);
    let valid = true;
    valid = requireField("empresa", "el nombre de tu empresa") && valid;
    valid = requireField("rut_empresa", "el RUT de tu empresa") && valid;
    valid = requireField("contacto", "el nombre de contacto") && valid;
    valid = requireField("correo", "tu correo electrónico") && valid;
    valid = requireField("correo2", "la confirmación de tu correo") && valid;
    valid = requireField("region", "tu región") && valid;
    valid = requireField("experiencia", "tu nivel de experiencia") && valid;
    valid = requireField("inscrito", "tu situación en el Registro de Proveedores") && valid;

    const rutInput = document.getElementById("rut_empresa");
    if (getValue("rut_empresa") && !isValidRut(getValue("rut_empresa"))) {
      setError(rutInput, "rut-error", "Ingresa un RUT chileno válido, incluido su dígito verificador.");
      valid = false;
    }

    const email = document.getElementById("correo");
    if (getValue("correo") && !email.validity.valid) {
      setError(email, "correo-error", "Ingresa un correo electrónico válido.");
      valid = false;
    }
    const emailConfirmation = document.getElementById("correo2");
    if (getValue("correo2") && !emailConfirmation.validity.valid) {
      setError(emailConfirmation, "correo2-error", "Ingresa un correo electrónico válido.");
      valid = false;
    } else if (getValue("correo") && getValue("correo2") && getValue("correo").toLowerCase() !== getValue("correo2").toLowerCase()) {
      setError(emailConfirmation, "correo2-error", "Los correos electrónicos no coinciden.");
      valid = false;
    }
    return valid;
  }

  function validateStepTwo() {
    clearStepErrors(2);
    let valid = true;
    if (!rubrosElegidos.length || rubroManual.value.trim()) {
      setError(rubroArea,"rubros-error",rubroManual.value.trim()?"Confirma o conserva el rubro escrito antes de continuar.":"Selecciona o agrega al menos un rubro comercial.");
      valid=false;
    }
    const productsValid = commitTextList("productos");
    const exclusionsValid = commitTextList("exclusiones");
    if (!productsValid || !exclusionsValid) valid = false;
    const firstProduct = textLists.productos.input;
    if (productsValid && !textLists.productos.items.length) {
      setError(firstProduct, "productos-error", "Agrega al menos un producto o servicio para tu radar.");
      valid = false;
    }
    const flexibilityGroup = document.getElementById("flexibilidad-group");
    if (!getCheckedValue("flexibilidad")) {
      setError(flexibilityGroup, "flexibilidad-error", "Selecciona una opción de flexibilidad.");
      valid = false;
    }
    return valid;
  }

  function validateStepThree() {
    clearStepErrors(3);
    let valid = true;
    const coverageGroup = document.getElementById("cobertura-tipo-group");
    const coverageType = getCheckedValue("cobertura_tipo");
    if (!coverageType) {
      setError(coverageGroup, "cobertura-error", "Selecciona el alcance de tu cobertura.");
      valid = false;
    }
    if (coverageType === "REGIONAL" && !regionCheckboxes.some((region) => region.checked)) {
      setError(regionsFieldset, "regiones-error", "Selecciona al menos una región de cobertura.");
      valid = false;
    }

    const minimumInput = document.getElementById("monto_min");
    const maximumInput = document.getElementById("monto_max");
    const minimum = getValue("monto_min") === "" ? null : Number(getValue("monto_min"));
    const maximum = getValue("monto_max") === "" ? null : Number(getValue("monto_max"));
    if (minimum !== null && (!Number.isFinite(minimum) || !Number.isInteger(minimum) || minimum < 0)) {
      setError(minimumInput, "monto_min-error", "El monto mínimo debe ser un número entero igual o mayor que cero.");
      valid = false;
    }
    if (maximum !== null && (!Number.isFinite(maximum) || !Number.isInteger(maximum) || maximum < 0)) {
      setError(maximumInput, "monto_max-error", "El monto máximo debe ser un número entero igual o mayor que cero.");
      valid = false;
    }
    if (minimum !== null && maximum !== null && maximum < minimum) {
      setError(maximumInput, "monto_max-error", "El monto máximo no puede ser menor que el mínimo.");
      valid = false;
    }

    const sealGroup = document.getElementById("sello-group");
    if (!getCheckedValue("Sello_Mujer")) {
      setError(sealGroup, "sello-error", "Selecciona una opción para Sello Empresa Mujer.");
      valid = false;
    }
    return valid;
  }

  function validateStepFour() {
    clearStepErrors(4);
    const terms = document.getElementById("acepta_terminos");
    const alerts = document.getElementById("acepta_alertas");
    let valid = true;
    if (!terms.checked) {
      setError(terms, "terminos-error", "Debes aceptar las condiciones para activar la simulación.");
      valid = false;
    }
    if (!alerts.checked) {
      setError(alerts, "alertas-error", "Debes aceptar la recepción de alertas para activar tu radar.");
      valid = false;
    }
    return valid;
  }

  function validateStep(stepNumber) {
    const validators = { 1: validateStepOne, 2: validateStepTwo, 3: validateStepThree, 4: validateStepFour };
    return validators[stepNumber]();
  }

  function showStep(stepNumber, shouldFocus = true) {
    currentStep = stepNumber;
    steps.forEach((step) => {
      const active = Number(step.dataset.step) === stepNumber;
      step.hidden = !active;
      step.classList.toggle("is-active", active);
    });
    progressItems.forEach((item) => {
      const number = Number(item.dataset.progressStep);
      item.classList.toggle("is-active", number === stepNumber);
      item.classList.toggle("is-complete", number < stepNumber);
      if (number === stepNumber) item.setAttribute("aria-current", "step");
      else item.removeAttribute("aria-current");
    });
    previousButton.hidden = stepNumber === 1;
    nextButton.hidden = stepNumber === 4;
    submitButton.hidden = stepNumber !== 4;
    stepStatus.textContent = `Paso ${stepNumber} de 4`;
    successPanel.hidden = true;
    if (stepNumber === 4) updateSummary();
    if (shouldFocus) {
      document.querySelector(`[data-step="${stepNumber}"] h2`)?.focus?.();
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  }

  // Se conserva el contrato text[] de registro; cada elemento se valida antes de agregarse.
  const textLists = {
    productos: { input: document.getElementById("prod_1"), items: [], noun: "producto o servicio", suffix: "agregados" },
    exclusiones: { input: document.getElementById("exc_1"), items: [], noun: "exclusión", suffix: "agregadas" }
  };
  function renderTextList(key) {
    const state = textLists[key];
    const list = document.getElementById(key + "-list");
    list.replaceChildren();
    for (const [index, item] of state.items.entries()) {
      const li = document.createElement("li"), texto = document.createElement("span");
      texto.textContent = item;
      const quitar = document.createElement("button");
      quitar.type = "button";
      quitar.textContent = "×";
      quitar.setAttribute("aria-label", "Quitar " + state.noun + ": " + item);
      quitar.addEventListener("click", () => {
        state.items.splice(index, 1);
        renderTextList(key);
        clearError(state.input, key + "-error");
        state.input.focus();
      });
      li.append(texto, quitar);
      list.append(li);
    }
    document.getElementById(key + "-contador").textContent = state.items.length + " de 50 " + state.suffix;
  }
  function commitTextList(key) {
    const state = textLists[key];
    try {
      state.items = rubroApi.agregarTextos(state.items, state.input.value);
    } catch (error) {
      setError(state.input, key + "-error", error.message);
      return false;
    }
    state.input.value = "";
    clearError(state.input, key + "-error");
    renderTextList(key);
    return true;
  }
  for (const [key, state] of Object.entries(textLists)) {
    state.input.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        commitTextList(key);
      }
    });
    state.input.addEventListener("input", () => clearError(state.input, key + "-error"));
    renderTextList(key);
  }

  function updateCoverageVisibility() {
    const regional = getCheckedValue("cobertura_tipo") === "REGIONAL";
    regionsFieldset.hidden = !regional;
    if (getCheckedValue("cobertura_tipo")) clearError(document.getElementById("cobertura-tipo-group"), "cobertura-error");
  }

  function formatCurrency(value) {
    if (value === "") return "Sin límite";
    return new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 }).format(Number(value));
  }

  function displayLabel(value, labels) {
    return labels[value] || value || "Sin información";
  }

  function addSummaryCard(title, stepNumber, items) {
    const article = document.createElement("article");
    article.className = "summary-card";
    const header = document.createElement("header");
    const heading = document.createElement("h3");
    heading.textContent = title;
    const edit = document.createElement("button");
    edit.type = "button";
    edit.dataset.editStep = String(stepNumber);
    edit.textContent = "Editar";
    header.append(heading, edit);
    const list = document.createElement("dl");
    items.forEach(([term, description]) => {
      const wrapper = document.createElement("div");
      const dt = document.createElement("dt");
      const dd = document.createElement("dd");
      dt.textContent = term;
      dd.textContent = description || "Sin información";
      wrapper.append(dt, dd);
      list.append(wrapper);
    });
    article.append(header, list);
    summaryGrid.append(article);
  }

  function selectedRegionNames() {
    return regionCheckboxes.filter((region) => region.checked).map((region) => region.closest("label").innerText.trim());
  }

  function updateSummary() {
    summaryGrid.replaceChildren();
    const experienceLabels = { NUNCA: "Nunca ha participado", OCASIONAL: "Participación ocasional", FRECUENTE: "Participación frecuente" };
    const providerLabels = { SI: "Sí", NO: "No", NO_SE: "No sabe" };
    const flexibilityLabels = { SI_RELACIONADOS: "Puede ofrecer alternativas relacionadas", SI_ENCARGO: "Puede conseguir productos por encargo", NO: "Solo coincidencias exactas" };
    const sealLabels = { SI: "Sí", NO: "No", NO_SE: "No sabe" };
    const coverage = getCheckedValue("cobertura_tipo") === "NACIONAL" ? "Todo Chile" : selectedRegionNames().join(", ");
    addSummaryCard("Tu empresa", 1, [
      ["Empresa", getValue("empresa")], ["RUT", formatRut(getValue("rut_empresa"))], ["Contacto", getValue("contacto")],
      ["Correo", getValue("correo")], ["WhatsApp", getValue("whatsapp") || "No informado"], ["Ubicación", selectedText("region")],
      ["Experiencia", displayLabel(getValue("experiencia"), experienceLabels)], ["Registro de Proveedores", displayLabel(getValue("inscrito"), providerLabels)]
    ]);
    addSummaryCard("Tu oferta", 2, [
      ["Rubros", rubrosElegidos.map(item=>item.original && item.original!==item.nombre?item.original+" → "+item.nombre:item.nombre).join(", ")], ["Productos o servicios", textLists.productos.items.join(", ")],
      ["Exclusiones", textLists.exclusiones.items.join(", ") || "Sin exclusiones"], ["Flexibilidad", displayLabel(getCheckedValue("flexibilidad"), flexibilityLabels)]
    ]);
    addSummaryCard("Tu alcance", 3, [
      ["Cobertura", coverage], ["Monto mínimo", formatCurrency(getValue("monto_min"))], ["Monto máximo", formatCurrency(getValue("monto_max"))],
      ["Sello Empresa Mujer", displayLabel(getCheckedValue("Sello_Mujer"), sealLabels)]
    ]);
  }

  function buildRecord() {
    const nationalCoverage = getCheckedValue("cobertura_tipo") === "NACIONAL";
    return {
      nombre_empresa: getValue("empresa"),
      rut_empresa: formatRut(getValue("rut_empresa")),
      contacto: getValue("contacto"),
      correo: getValue("correo").toLocaleLowerCase("es-CL"),
      whatsapp: getValue("whatsapp") || null,
      region_empresa: nullableInteger(getValue("region")),
      experiencia: getValue("experiencia"),
      inscrito: getValue("inscrito"),
      rubros_macro: rubroApi.rubrosPayload(rubrosElegidos),
      productos_estrella: [...textLists.productos.items],
      exclusiones: [...textLists.exclusiones.items],
      flexibilidad_comercial: getCheckedValue("flexibilidad"),
      cobertura_tipo: getCheckedValue("cobertura_tipo"),
      cobertura: nationalCoverage ? [] : normalizeIntegerArray(regionCheckboxes.filter((region) => region.checked).map((region) => region.value)),
      monto_min: nullableInteger(getValue("monto_min")),
      monto_max: nullableInteger(getValue("monto_max")),
      sello_mujer: normalizeSeal(getCheckedValue("Sello_Mujer")),
      acepta_terminos: document.getElementById("acepta_terminos").checked,
      acepta_alertas: document.getElementById("acepta_alertas").checked,
      segundo_apellido: getValue("segundo_apellido")
    };
  }

  nextButton.addEventListener("click", () => {
    if (!validateStep(currentStep)) {
      focusFirstError(currentStep);
      return;
    }
    showStep(currentStep + 1);
  });

  previousButton.addEventListener("click", () => showStep(currentStep - 1));

  form.addEventListener("click", (event) => {
    const addButton = event.target.closest("[data-add-list]");
    if (addButton) {
      const key = addButton.dataset.addList;
      commitTextList(key);
      textLists[key].input.focus();
      return;
    }
    const editButton = event.target.closest("[data-edit-step]");
    if (editButton) showStep(Number(editButton.dataset.editStep));
  });

  form.addEventListener("input", (event) => {
    const element = event.target;
    if (element.id) clearError(element, `${element.id}-error`);
  });

  form.addEventListener("change", (event) => {
    const element = event.target;
    if (element.name === "cobertura_tipo") updateCoverageVisibility();
    if (element.name === "flexibilidad") clearError(document.getElementById("flexibilidad-group"), "flexibilidad-error");
    if (element.name === "Sello_Mujer") clearError(document.getElementById("sello-group"), "sello-error");
    if (element.classList.contains("region")) clearError(regionsFieldset, "regiones-error");
    if (element.id === "acepta_terminos") clearError(element, "terminos-error");
    if (element.id === "acepta_alertas") clearError(element, "alertas-error");
  });

  document.getElementById("rut_empresa").addEventListener("blur", (event) => {
    if (event.target.value.trim()) event.target.value = formatRut(event.target.value);
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    for (let stepNumber = 1; stepNumber <= 3; stepNumber += 1) {
      if (!validateStep(stepNumber)) {
        showStep(stepNumber);
        focusFirstError(stepNumber);
        return;
      }
    }
    if (!validateStepFour()) {
      focusFirstError(4);
      return;
    }

    const candidateRecord = buildRecord();
    const registrationEndpoint = window.FARO_REGISTRATION_ENDPOINT || (["faro-testing.web.app", "faro-testing.firebaseapp.com"].includes(location.hostname)
      ? "https://hgffemxgrfpmavwrijwf.supabase.co/functions/v1/registrar-cliente" : "");
    if (registrationEndpoint) {
      submitButton.disabled = true;
      submitButton.textContent = "Enviando solicitud…";
      try {
        const response = await fetch(registrationEndpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(candidateRecord)
        });
        const result = await response.json();
        if (response.status !== 202 || result?.ok !== true || result.status !== "PENDING") throw new Error(result.code || "REGISTRATION_FAILED");
        const maskedEmail = typeof result.correo === "string" ? result.correo : "";
        window.location.assign(`gracias.html${maskedEmail ? `#correo=${encodeURIComponent(maskedEmail)}` : ""}`);
      } catch (_) {
        submitButton.disabled = false;
        submitButton.textContent = "Solicitar mi prueba gratuita";
        const notice = form.querySelector(".wizard-notice p");
        notice.textContent = "No fue posible procesar la solicitud. Revisa tus datos e inténtalo nuevamente más tarde.";
        notice.parentElement.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return;
    }

    if (!["localhost","127.0.0.1","[::1]"].includes(location.hostname)) {
      form.querySelector(".wizard-notice p").textContent = "El registro todavía no está habilitado.";
      return;
    }
    if (candidateRecord.segundo_apellido) {
      window.FARO_LOCAL_SIMULATION = { resultado: "descartado_silenciosamente" };
      steps.forEach((step) => { step.hidden = true; });
      document.querySelector(".wizard-actions").hidden = true;
      successPanel.hidden = false;
      successPanel.focus();
      return;
    }

    simulatedRecord = candidateRecord;
    window.FARO_LOCAL_SIMULATION = simulatedRecord;
    steps.forEach((step) => { step.hidden = true; });
    document.querySelector(".wizard-actions").hidden = true;
    successPanel.hidden = false;
    successPanel.focus();
  });

  document.getElementById("restart-wizard").addEventListener("click", () => {
    document.querySelector(".wizard-actions").hidden = false;
    showStep(4);
  });

  updateCoverageVisibility();
  showStep(1, false);
})();
