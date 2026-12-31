(() => {
  "use strict";
  const periods = Object.freeze({
    "1": {text:"1 mes", billing:"Facturación mensual", note:""},
    "3": {text:"3 meses", billing:"Facturación trimestral", note:""},
    "6": {text:"6 meses", billing:"Facturación semestral", note:" · Descuento por definir"},
    "12": {text:"12 meses", billing:"Facturación anual", note:" · Descuento por definir"}
  });
  const selector = document.querySelector(".period-selector");
  if (!selector) return;
  const update = () => {
    const selected = selector.querySelector('input[name="periodo"]:checked');
    const period = selected && periods[selected.value];
    if (!period) return;
    document.querySelectorAll("[data-period-label]").forEach(el => { el.textContent = period.billing + " · CLP" + period.note; });
    document.getElementById("selected-period").textContent = "Período seleccionado: " + period.text + ". El importe total en CLP se publicará al definir los precios." + (period.note ? " Descuento pendiente de confirmación." : "");
  };
  selector.addEventListener("change", update);
  update();
})();
