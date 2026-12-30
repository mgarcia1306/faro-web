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

test('selector jerárquico conserva grupos, ids y 39 rubros',()=>{
  const ix=f.indexarRubros(mapa);
  assert.equal(ix.grupos.length,6);
  assert.equal(ix.grupos.flatMap(g=>g.rubros).length,39);
  assert.equal(ix.obtener('gasfiteria').nombre,'Gasfitería');
});
test('equivalencia exacta, normalizada y confirmable; no sugiere una señal amplia',()=>{
  const ix=f.indexarRubros(mapa);
  assert.equal(ix.sugerir('  ARTÍCULOS hospitalarios ').id,'insumos-medicos');
  assert.equal(ix.sugerir('primeros auxilios'),null);
  assert.equal(ix.sugerir('materiales'),null);
});
test('selección desde distintas áreas, duplicados y eliminación',()=>{
  const ix=f.indexarRubros(mapa);
  let a=f.agregarRubro([],ix.obtener('ferreteria'));
  a=f.agregarRubro(a,ix.obtener('insumos-medicos'));
  a=f.agregarRubro(a,ix.obtener('ferreteria'));
  assert.deepEqual(f.rubrosPayload(a),['Ferretería','Insumos médicos']);
  assert.deepEqual(f.rubrosPayload(f.quitarRubro(a,0)),['Insumos médicos']);
});
test('confirmación conserva original junto al rubro canónico',()=>{
  const ix=f.indexarRubros(mapa);
  let a=f.agregarRubro([],ix.sugerir('Artículos hospitalarios'),'Artículos hospitalarios');
  assert.deepEqual(f.rubrosPayload(a),['Artículos hospitalarios','Insumos médicos']);
  a=f.agregarRubro(a,null,'Servicio especializado de calibración, nivel 2');
  assert.ok(f.rubrosPayload(a).includes('Servicio especializado de calibración, nivel 2'));
});
test('rechazo/no equivalencia no agrega nombre canónico',()=>{
  const a=f.agregarRubro([],null,'Artículos hospitalarios');
  assert.deepEqual(f.rubrosPayload(a),['Artículos hospitalarios']);
});
test('equivalencias ambiguas no sugieren rubro',()=>{
  const m={grupos:[{id:'a',nombre:'A',rubros:[{id:'x',nombre:'X',equivalencias:['equivalente']},{id:'y',nombre:'Y',equivalencias:['equivalente']}]}]};
  assert.equal(f.indexarRubros(m).sugerir('equivalente'),null);
});
test('respeta el contrato de rubros_macro y no trunca',()=>{
  assert.throws(()=>f.agregarRubro([],null,'x'.repeat(121)));
  assert.throws(()=>f.rubrosPayload(Array.from({length:21},(_,i)=>({nombre:'Rubro '+i}))));
  const a=f.agregarRubro([{id:'ferreteria',nombre:'Ferretería'}],{id:'ferreteria',nombre:'Ferretería'},'FERRETERÍA');
  assert.deepEqual(f.rubrosPayload(a),['FERRETERÍA']);
});
test('selector y validador real mantienen el contrato de registro',async()=>{
  const {validateAndNormalizeRegistration}=await import('../supabase/functions/_shared/core.js');
  const ix=f.indexarRubros(mapa);
  let a=f.agregarRubro([],ix.sugerir('Artículos hospitalarios'),'Artículos hospitalarios');
  a=f.agregarRubro(a,null,'Oficio singular XYZ');
  const result=validateAndNormalizeRegistration({
    nombre_empresa:'Empresa simulada',rut_empresa:'76.123.456-0',contacto:'Contacto ficticio',
    correo:'prueba@example.test',whatsapp:null,region_empresa:14,experiencia:'NUNCA',inscrito:'SI',
    cobertura_tipo:'NACIONAL',cobertura:[], rubros_macro:f.rubrosPayload(a),
    productos_estrella:['jeringas'],exclusiones:[],monto_min:null,monto_max:null,
    sello_mujer:null,flexibilidad_comercial:'NO',acepta_terminos:true,acepta_alertas:true
  });
  assert.equal(result.ok,true,JSON.stringify(result));
  assert.deepEqual(result.value.rubros_macro,['Artículos hospitalarios','Oficio singular XYZ','Insumos médicos']);
});

test('listas: agregar individual, lote separado, duplicados y entradas vacías',()=>{
  const a=f.agregarTextos([], ' jeringas,  pernos, JERINGAS, , curetas ');
  assert.deepEqual(a,['jeringas','pernos','curetas']);
  assert.deepEqual(f.agregarTextos(a,'PERNOS; computadores\nmaterial   eléctrico'),['jeringas','pernos','curetas','computadores','material eléctrico']);
  assert.deepEqual(f.agregarTextos(a,' , ; '),a);
  assert.deepEqual(f.agregarTextos([], ' usados, REACONDICIONADOS, Usados '),['usados','REACONDICIONADOS']);
});
test('listas: límite exacto de 50 elementos y 180 caracteres; rechazo atómico',()=>{
  const a = f.agregarTextos([], Array.from({length:49},(_,i)=>'Producto '+i).join(','));
  assert.equal(f.agregarTextos(a,'x'.repeat(180)).length,50);
  assert.throws(()=>f.agregarTextos(a,'nuevo, otro'),/50/);
  assert.throws(()=>f.agregarTextos(a,'x'.repeat(181)),/180/);
  assert.equal(a.length,49);
  assert.equal(f.agregarTextos(a,'producto 0').length,49);
});
test('listas del formulario con el validador de registro existente', async()=>{
  const {validateAndNormalizeRegistration}=await import('../supabase/functions/_shared/core.js');
  const resultado=validateAndNormalizeRegistration({
    nombre_empresa:'Empresa simulada',rut_empresa:'76.123.456-0',contacto:'Contacto ficticio',
    correo:'prueba@example.test',whatsapp:null,region_empresa:14,experiencia:'NUNCA',inscrito:'SI',
    cobertura_tipo:'NACIONAL',cobertura:[],rubros_macro:['Ferretería','Informática'],
    productos_estrella:f.agregarTextos(['Pernos'],' computadores, PERNOS, tornillos'),
    exclusiones:f.agregarTextos(['usados'],'USADOS, reparación'),
    monto_min:null,monto_max:null,sello_mujer:null,flexibilidad_comercial:'NO',acepta_terminos:true,acepta_alertas:true
  });
  assert.equal(resultado.ok,true,JSON.stringify(resultado));
  assert.deepEqual(resultado.value.productos_estrella,['Pernos','computadores','tornillos']);
  assert.deepEqual(resultado.value.exclusiones,['usados','reparación']);
});
