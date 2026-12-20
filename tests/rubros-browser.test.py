"""Prueba local del formulario y del validador real. No registra ni envía correos.
Requiere Python Playwright y Chromium (CHROMIUM_PATH si se usa uno del sistema).
"""
import json
import os
from functools import partial
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_): pass

def test():
    server=ThreadingHTTPServer(("127.0.0.1",0), partial(Quiet,directory=str(ROOT)))
    Thread(target=server.serve_forever,daemon=True).start()
    base=f"http://127.0.0.1:{server.server_port}"
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH") or None)
            page=browser.new_page(viewport={"width":int(os.getenv("FARO_TEST_VIEWPORT_WIDTH", "390")),"height":844})
            page.route("**/*",lambda r: r.continue_() if r.request.url.startswith(base+"/") else r.abort())
            errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)))
            page.goto(base+"/formulario.html")
            for k,v in {"empresa":"Empresa simular","rut_empresa":"76.123.456-0","contacto":"Persona ficticia","correo":"prueba@example.invalid","correo2":"prueba@example.invalid"}.items():
                page.locator("#"+k).fill(v)
            for k,v in {"region":"14","experiencia":"NUNCA","inscrito":"SI"}.items():page.locator("#"+k).select_option(v)
            page.locator("#next-step").click()
            expect(page.locator('[data-step="2"]')).to_be_visible()
            expect(page.locator("#rubros input")).to_have_count(6)
            construction = page.locator('#rubros input[value="construccion-e-industria"]')
            technology = page.locator('#rubros input[value="tecnologia-y-comunicaciones"]')
            construction.locator("..").click()
            choice = page.locator('#rubros-opciones input[value="ferreteria"]')
            spacing = choice.evaluate("""input => {
                const label = input.parentElement, span = label.querySelector("span");
                return { display: getComputedStyle(label).display,
                         gap: span.getBoundingClientRect().left - input.getBoundingClientRect().right };
            }""")
            assert spacing["display"] == "flex" and spacing["gap"] >= 8, spacing
            choice.check()
            technology.locator("..").click()
            page.locator('#rubros-opciones input[value="informatica"]').check()
            expect(page.locator('#rubros-opciones input[value="ferreteria"]')).to_be_checked()
            expect(construction).to_be_checked()
            expect(technology).to_be_checked()
            technology.locator("..").click()
            expect(page.locator('#rubros-opciones input[value="informatica"]')).to_have_count(0)
            expect(page.locator("#rubros-seleccionados")).not_to_contain_text("Informática")
            technology.locator("..").click()
            expect(page.locator('#rubros-opciones input[value="informatica"]')).not_to_be_checked()
            page.locator('#rubros-opciones input[value="informatica"]').check()
            # Selección de más de un rubro de la misma área.
            second = page.locator('#rubros-opciones section').filter(has_text="Tecnología y comunicaciones").locator("input").nth(1)
            second.check()
            expect(page.locator("#rubros-contador")).to_have_text("3 de 20 valores")
            second.uncheck()
            page.locator("#rubro-otro").click()
            expect(page.locator("#rubro-equivalencia-ayuda")).to_be_visible()
            expect(page.locator("label[for=rubro-manual]")).to_contain_text("presiona Enter")
            expect(page.locator("#rubro-sugerir")).to_have_count(0)
            expect(page.locator("#rubro-conservar")).to_be_hidden()
            page.locator("#rubro-manual").fill("Artículos hospitalarios")
            page.locator("#rubro-manual").press("Enter")
            expect(page.locator("#rubro-mensaje")).to_contain_text("Rubro sugerido: Insumos médicos")
            expect(page.locator("#rubro-confirmar")).to_have_text("Guardar sugerencia")
            page.locator("#rubro-confirmar").click()
            page.locator("#rubro-otro").click()
            page.locator("#rubro-manual").fill("artículos hospitalarios")
            page.locator("#rubro-manual").press("Enter")
            page.locator("#rubro-conservar").click()
            page.locator("#rubro-otro").click()
            page.locator("#rubro-manual").fill("Oficio singular XYZ")
            page.locator("#rubro-manual").press("Enter")
            expect(page.locator("#rubro-confirmar")).to_be_hidden()
            expect(page.locator("#rubro-mensaje")).to_contain_text("No encontramos una sugerencia cercana")
            expect(page.locator("#rubro-conservar")).to_be_visible()
            page.locator("#rubro-conservar").click()
            page.locator("#rubro-otro").click()
            page.locator("#rubro-manual").fill("Cancelar borrador")
            page.locator("#rubro-cancelar").click()
            page.get_by_role("button",name="Quitar Informática").click()
            expect(page.locator("#rubros-seleccionados")).to_contain_text("Artículos hospitalarios")
            expect(page.locator("#rubros-seleccionados")).to_contain_text("Oficio singular XYZ")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),"desbordamiento en móvil"
            product = page.locator("#prod_1")
            exclusion = page.locator("#exc_1")
            product.fill(" jeringas,  pernos , JERINGAS,  , curetas ")
            page.locator('[data-add-list="productos"]').click()
            expect(page.locator("#productos-list li")).to_have_count(3)
            expect(page.locator("#productos-contador")).to_have_text("3 de 50 agregados")
            page.get_by_role("button",name="Quitar producto o servicio: curetas").click()
            product.fill("PERNO, pernos")
            product.press("Enter")
            expect(page.locator("#productos-list li")).to_have_count(3)
            exclusion.fill(" usados,  REACONDICIONADOS, Usados, , instalación ")
            page.locator('[data-add-list="exclusiones"]').click()
            expect(page.locator("#exclusiones-list li")).to_have_count(3)
            page.get_by_role("button",name="Quitar exclusión: instalación").click()
            # No se trunca ni pierde una entrada que supera los límites.
            product.fill(", ".join(f"producto{i}" for i in range(48)))
            page.locator('[data-add-list="productos"]').click()
            expect(page.locator("#productos-error")).to_contain_text("50")
            expect(page.locator("#productos-list li")).to_have_count(3)
            assert product.input_value().startswith("producto0")
            product.fill("x"*181)
            page.locator('[data-add-list="productos"]').click()
            expect(page.locator("#productos-error")).to_contain_text("180")
            product.fill("tornillos")
            exclusion.fill(", ".join(f"exclusion{i}" for i in range(49)))
            page.locator('input[name="flexibilidad"][value="NO"]').locator("..").click()
            expect(page.locator('input[name="flexibilidad"][value="NO"]')).to_be_checked()
            page.locator("#next-step").click()
            expect(page.locator('[data-step="2"]')).to_be_visible()
            expect(page.locator("#exclusiones-error")).to_contain_text("50")
            expect(page.locator("#productos-list li")).to_have_count(4)
            exclusion.fill("y"*181)
            page.locator("#next-step").click()
            expect(page.locator("#exclusiones-error")).to_contain_text("180")
            exclusion.fill("arriendo")
            page.locator("#next-step").click()
            expect(page.locator('[data-step="3"]')).to_be_visible()
            page.locator('input[name="cobertura_tipo"][value="REGIONAL"]').locator("..").click()
            expect(page.locator("#regiones-fieldset")).to_be_visible()
            regions=page.locator(".regions-grid input[type=checkbox]")
            expect(regions).to_have_count(16)
            for region in regions.all():
                spacing=region.evaluate("""input => {
                    const label=input.parentElement, span=label.querySelector("span");
                    return {display:getComputedStyle(label).display,
                            gap:span.getBoundingClientRect().left-input.getBoundingClientRect().right,
                            width:input.getBoundingClientRect().width};
                }""")
                assert spacing["display"]=="flex" and spacing["gap"]>=8 and spacing["width"]>=17,spacing
            regions.first.locator("..").locator("span").click()
            expect(regions.first).to_be_checked()
            regions.first.locator("..").locator("span").click()
            expect(regions.first).not_to_be_checked()
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),"desbordamiento de regiones"
            page.locator("#todas-regiones").locator("..").click()
            expect(page.locator("#todas-regiones")).to_be_checked()
            page.locator('input[name="Sello_Mujer"][value="NO"]').locator("..").click()
            expect(page.locator('input[name="Sello_Mujer"][value="NO"]')).to_be_checked()
            page.locator("#next-step").click()
            expect(page.locator('[data-step="4"]')).to_be_visible()
            for checkbox in page.locator(".terms-box input[type=checkbox]").all():
                gap=checkbox.evaluate("""input => input.nextElementSibling.getBoundingClientRect().left-input.getBoundingClientRect().right""")
                assert gap>=8,gap
            page.locator("#acepta_terminos").check()
            page.locator("#acepta_alertas").check()
            page.locator("#submit-radar").click()
            expect(page.locator("#simulation-success")).to_be_visible()
            result=page.evaluate("""async () => {
                const {validateAndNormalizeRegistration} = await import('/supabase/functions/_shared/core.js');
                return validateAndNormalizeRegistration(window.FARO_LOCAL_SIMULATION);
            }""")
            assert result["ok"],result
            rubros=result["value"]["rubros_macro"]
            assert set(rubros)=={"Ferretería","Artículos hospitalarios","Insumos médicos","Oficio singular XYZ"},rubros
            assert result["value"]["productos_estrella"] == ["jeringas", "pernos", "PERNO", "tornillos"],result
            assert result["value"]["exclusiones"] == ["usados", "REACONDICIONADOS", "arriendo"],result
            assert not errors,errors
            if os.getenv("FARO_TEST_PAYLOAD"):
                Path(os.environ["FARO_TEST_PAYLOAD"]).write_text(json.dumps(result["value"],ensure_ascii=False))
            page.goto(base+"/tests/registration-flow.test.html")
            expect(page.locator("body")).to_have_attribute("data-failed","0")
            print("Formulario móvil + contrato backend: OK; flujo de registro:",page.locator("body").get_attribute("data-passed"),"pruebas OK")
            # Catálogo inaccesible: se conserva el registro manual.
            page.route("**/data/rubros_faro.json",lambda r:r.abort())
            page.goto(base+"/formulario.html")
            expect(page.locator("#rubros-carga")).to_contain_text("manualmente")
            # Confirmación pendiente: anonimato, ayuda, límites y navegación sin envío real.
            page.goto(base+"/gracias.html#correo=p%2A%2A%2A%40example.invalid")
            expect(page.locator("#registered-email")).to_have_text("p***@example.invalid")
            assert "#" not in page.url,page.url
            expect(page.locator(".resend-limits")).to_contain_text("15 minutos")
            expect(page.locator(".resend-limits")).to_contain_text("2 reenvíos cada 24 horas")
            expect(page.get_by_role("link",name="faro.radar@gmail.com")).to_have_attribute("href","mailto:faro.radar@gmail.com")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),"desbordamiento de confirmación"
            page.get_by_role("link",name="Ya tengo mi código").click()
            expect(page.locator("#activation-code")).to_be_visible()
            browser.close()
    finally:
        server.shutdown()

if __name__=="__main__":test()
