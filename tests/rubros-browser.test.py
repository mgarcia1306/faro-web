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
            page=browser.new_page(viewport={"width":390,"height":844})
            page.route("**/*",lambda r: r.continue_() if r.request.url.startswith(base+"/") else r.abort())
            errors=[]
            page.on("pageerror",lambda e:errors.append(str(e)))
            page.goto(base+"/formulario.html")
            for k,v in {"empresa":"Empresa simular","rut_empresa":"76.123.456-0","contacto":"Persona ficticia","correo":"prueba@example.invalid","correo2":"prueba@example.invalid"}.items():
                page.locator("#"+k).fill(v)
            for k,v in {"region":"14","experiencia":"NUNCA","inscrito":"SI"}.items():page.locator("#"+k).select_option(v)
            page.locator("#next-step").click()
            expect(page.locator('[data-step="2"]')).to_be_visible()
            expect(page.locator("#rubros option")).to_have_count(7)
            page.locator("#rubros").select_option("construccion-e-industria")
            page.locator('#rubros-opciones input[value="ferreteria"]').check()
            page.locator("#rubros").select_option("tecnologia-y-comunicaciones")
            page.locator('#rubros-opciones input[value="informatica"]').check()
            page.locator("#rubros").select_option("construccion-e-industria")
            expect(page.locator('#rubros-opciones input[value="ferreteria"]')).to_be_checked()
            page.locator("#rubro-otro").click()
            page.locator("#rubro-manual").fill("Artículos hospitalarios")
            page.locator("#rubro-sugerir").click()
            expect(page.locator("#rubro-mensaje")).to_contain_text("Insumos médicos")
            page.locator("#rubro-confirmar").click()
            page.locator("#rubro-otro").click()
            page.locator("#rubro-manual").fill("artículos hospitalarios")
            page.locator("#rubro-sugerir").click()
            page.locator("#rubro-conservar").click()
            page.locator("#rubro-otro").click()
            page.locator("#rubro-manual").fill("Oficio singular XYZ")
            page.locator("#rubro-sugerir").click()
            expect(page.locator("#rubro-confirmar")).to_be_hidden()
            page.locator("#rubro-conservar").click()
            page.locator("#rubro-otro").click()
            page.locator("#rubro-manual").fill("Cancelar borrador")
            page.locator("#rubro-cancelar").click()
            page.get_by_role("button",name="Quitar Informática").click()
            expect(page.locator("#rubros-seleccionados")).to_contain_text("Artículos hospitalarios")
            expect(page.locator("#rubros-seleccionados")).to_contain_text("Oficio singular XYZ")
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"),"desbordamiento en móvil"
            page.locator("#prod_1").fill("jeringas")
            page.locator('input[name="flexibilidad"][value="NO"]').check()
            page.locator("#next-step").click()
            expect(page.locator('[data-step="3"]')).to_be_visible()
            page.locator("#todas-regiones").check()
            page.locator('input[name="Sello_Mujer"][value="NO"]').check()
            page.locator("#next-step").click()
            expect(page.locator('[data-step="4"]')).to_be_visible()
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
            browser.close()
    finally:
        server.shutdown()

if __name__=="__main__":test()
