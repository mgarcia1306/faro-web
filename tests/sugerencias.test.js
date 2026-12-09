const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const f = require('../js/sugerencias.js');
const bytes = fs.readFileSync(path.join(__dirname,'../data/Listado_rubros_ONU.json'));
const catalogo = JSON.parse(bytes);
const mapa = require('../data/rubros_faro.json');
const motor = f.indexarCatalogo(catalogo,mapa);
test('integridad del catálogo', () => {
  // El manifiesto original se calculó con CRLF. Solo canonizar finales de línea.
  const canonico = bytes.toString('latin1').replace(/\r?\n/g, '\r\n');
  const hash = crypto.createHash('sha256').update(canonico, 'latin1').digest('hex');
  assert.equal(hash, mapa.catalogo.sha256);
  assert.equal(motor.total, 18881);
});
test('39 rubros con sugerencias',()=>{const rubros=mapa.grupos.flatMap(g=>g.rubros);assert.equal(rubros.length,39);for(const r of rubros) assert.ok(motor.sugerirPorRubros([r.id]).total>0,r.id);});
test('normalización',()=>assert.equal(f.normalizarTexto('  VÁLVULAS de PVC '),'valvulas de pvc'));
test('código exacto fuera del rubro',()=>assert.equal(motor.buscarProductos('10101501',{rubros:['ferreteria']}).resultados[0].nombre,'Gatos'));
test('búsqueda sin tildes',()=>assert.deepEqual(motor.buscarProductos('válvulas'),motor.buscarProductos('VALVULAS')));
test('consulta vacía',()=>assert.equal(motor.buscarProductos('  ').total,0));
test('categoría mixta y paginación',()=>{const a=motor.sugerirPorRubros(['animales-de-granja'],{limite:200}).resultados;assert.ok(a.some(p=>p.codigo==='10101516'));assert.ok(!a.some(p=>['10101501','10101502'].includes(p.codigo)));});
test('unión sin duplicados y páginas completas',()=>{let offset=0,ids=[];const rubros=['ferreteria','construccion'];do{const p=motor.sugerirPorRubros(rubros,{offset,limite:200});ids.push(...p.resultados.map(x=>x.codigo));offset=p.siguiente;}while(offset!==null);assert.equal(ids.length,new Set(ids).size);assert.equal(ids.length,motor.sugerirPorRubros(rubros).total);});
test('texto libre preservado y deduplicado',()=>{let a=f.agregarSeleccion([],f.crearProductoLibre('GÁTOS'));a=f.agregarSeleccion(a,f.crearProductoLibre('gatos'));assert.equal(a.length,1);a=f.agregarSeleccion(a,motor.obtenerProducto('10101501'));assert.equal(a[0].textoDeclarado,'GÁTOS');assert.equal(a[0].codigo,'10101501');assert.equal(f.eliminarSeleccion(a,a[0]).length,0);});
test('sin límite comercial de selecciones',()=>{let a=[];for(let i=0;i<100;i++)a=f.agregarSeleccion(a,f.crearProductoLibre('Producto especial '+i));assert.equal(a.length,100);});
test('rubros no alteran selecciones',()=>{const a=f.agregarSeleccion([],motor.obtenerProducto('10101501'));motor.sugerirPorRubros(['ferreteria']);assert.equal(a[0].codigo,'10101501');});
test('rechaza entradas inválidas',()=>{assert.throws(()=>f.crearProductoLibre('   '));assert.throws(()=>motor.buscarProductos('gatos',{limite:0}));assert.throws(()=>motor.sugerirPorRubros(['inexistente']));});
test('carga única, recuperación tras error',async()=>{await assert.rejects(f.cargarCatalogo({fetcher:async()=>({ok:false})}));let llamadas=0;const fetcher=async url=>{llamadas++;return {ok:true,json:async()=>url.endsWith('rubros_faro.json')?mapa:catalogo};};const a=f.cargarCatalogo({fetcher}),b=f.cargarCatalogo({fetcher});assert.equal(a,b);assert.equal((await a).total,18881);assert.equal(llamadas,2);});
