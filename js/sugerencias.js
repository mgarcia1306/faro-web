/* FARO G4.3 — motor independiente, sin DOM ni persistencia. */
(function (root) {
  'use strict';
  const normalizarTexto = valor => String(valor ?? '').normalize('NFD')
    .replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const codigo = valor => String(valor ?? '').trim();
  const comparar = new Intl.Collator('es-CL', { sensitivity: 'base', numeric: true }).compare;
  function indexarCatalogo(catalogo, mapa) {
    if (!Array.isArray(catalogo) || !Array.isArray(mapa?.grupos)) throw new Error('Datos de catálogo inválidos');
    if (mapa.catalogo?.registros !== catalogo.length) throw new Error('Cantidad de registros incompatible');
    const porCodigo = new Map(), categorias = new Map(), rubros = new Map();
    for (const fila of catalogo) {
      const id = codigo(fila.CodigoProducto), cat = codigo(fila.IDCategoria);
      const nombre = String(fila.NombreProducto ?? '').trim();
      if (!/^\d+$/.test(id) || !/^\d+$/.test(cat) || !nombre || porCodigo.has(id)) throw new Error('Producto inválido o duplicado: ' + id);
      const producto = Object.freeze({ codigo: id, categoria: cat, nombre, tipo: fila.Tipo, niveles: Object.freeze([fila.Nivel1, fila.Nivel2, fila.Nivel3]), origen: 'catalogo' });
      const entrada = { producto, nombre: normalizarTexto(nombre), contexto: normalizarTexto(producto.niveles.join(' ')) };
      porCodigo.set(id, entrada);
      if (!categorias.has(cat)) categorias.set(cat, []);
      categorias.get(cat).push(id);
    }
    for (const grupo of mapa.grupos) for (const rubro of grupo.rubros) {
      if (!rubro.id || rubros.has(rubro.id)) throw new Error('Rubro inválido o duplicado');
      const ids = new Set();
      for (const cat of rubro.categorias_onu) {
        if (!categorias.has(codigo(cat))) throw new Error('Categoría inexistente: ' + cat);
        for (const id of categorias.get(codigo(cat))) ids.add(id);
      }
      for (const id of rubro.productos_onu ?? []) {
        if (!porCodigo.has(codigo(id))) throw new Error('Producto inexistente: ' + id);
        ids.add(codigo(id));
      }
      rubros.set(rubro.id, ids);
    }
    function asociados(ids = []) {
      const union = new Set();
      for (const id of ids) {
        if (!rubros.has(id)) throw new Error('Rubro desconocido: ' + id);
        for (const p of rubros.get(id)) union.add(p);
      }
      return union;
    }
    function pagina(resultados, opciones) {
      const { offset = 0, limite = 30 } = opciones;
      if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(limite) || limite < 1 || limite > 200) throw new Error('Paginación inválida');
      return { total: resultados.length, resultados: resultados.slice(offset, offset + limite), siguiente: offset + limite < resultados.length ? offset + limite : null };
    }
    function sugerirPorRubros(ids, opciones = {}) {
      const lista = [...asociados(ids)].map(id => porCodigo.get(id).producto);
      lista.sort((a,b) => comparar(a.nombre,b.nombre) || comparar(a.codigo,b.codigo));
      return pagina(lista, opciones);
    }
    function buscarProductos(texto, opciones = {}) {
      const q = normalizarTexto(texto);
      if (!q) return pagina([], opciones);
      const tokens = q.split(' '), preferidos = asociados(opciones.rubros ?? []), lista = [];
      for (const { producto: p, nombre, contexto } of porCodigo.values()) {
        let nivel = 0;
        if (p.codigo === q) nivel = 7;
        else if (nombre === q) nivel = 6;
        else if (nombre.startsWith(q)) nivel = 5;
        else if (tokens.every(t => nombre.includes(t))) nivel = 4;
        else if (/^\d+$/.test(q) && (p.codigo.startsWith(q) || p.categoria.startsWith(q))) nivel = 3;
        else if (tokens.every(t => (nombre + ' ' + contexto).includes(t))) nivel = 2;
        if (nivel) lista.push({ p, nivel, preferido: Number(preferidos.has(p.codigo)) });
      }
      lista.sort((a,b) => b.nivel-a.nivel || b.preferido-a.preferido || comparar(a.p.nombre,b.p.nombre) || comparar(a.p.codigo,b.p.codigo));
      return pagina(lista.map(x => x.p), opciones);
    }
    return Object.freeze({ sugerirPorRubros, buscarProductos, obtenerProducto: id => porCodigo.get(codigo(id))?.producto ?? null, total: porCodigo.size });
  }
  function crearProductoLibre(texto) {
    const nombre = String(texto ?? '').trim();
    if (!normalizarTexto(nombre)) throw new Error('Producto vacío');
    return Object.freeze({ nombre, codigo: null, categoria: null, origen: 'libre' });
  }
  function agregarSeleccion(selecciones, producto) {
    if (!normalizarTexto(producto?.nombre)) throw new Error('Producto inválido');
    const id = codigo(producto.codigo), nombre = normalizarTexto(producto.nombre);
    const existente = selecciones.findIndex(p => id && codigo(p.codigo) === id || (!id || !p.codigo) && normalizarTexto(p.nombre) === nombre);
    if (existente < 0) return [...selecciones, producto];
    if (id && !selecciones[existente].codigo) return selecciones.map((p,i) => i === existente ? Object.freeze({...producto, textoDeclarado: p.nombre}) : p);
    return [...selecciones];
  }
  function eliminarSeleccion(selecciones, producto) {
    return selecciones.filter(p => producto.codigo ? codigo(p.codigo) !== codigo(producto.codigo) : p.codigo || normalizarTexto(p.nombre) !== normalizarTexto(producto.nombre));
  }
  // Selector de rubros: las equivalencias son exactas y sólo se aplican tras confirmación.
  // Las señales de búsqueda NO son equivalencias para el registro.
  function indexarRubros(mapa) {
    if (!Array.isArray(mapa?.grupos) || !mapa.grupos.length) throw new Error('Catálogo de rubros inválido');
    const rubros = new Map(), aliases = new Map(), idsGrupo = new Set();
    for (const grupo of mapa.grupos) {
      if (!grupo.id || !grupo.nombre || idsGrupo.has(grupo.id) || !Array.isArray(grupo.rubros)) throw new Error('Grupo inválido');
      idsGrupo.add(grupo.id);
      for (const r of grupo.rubros) {
        if (!r.id || !normalizarTexto(r.nombre) || rubros.has(r.id)) throw new Error('Rubro inválido');
        rubros.set(r.id,r);
        for (const a of [r.nombre,r.id,...(r.equivalencias ?? [])]) {
          const key=normalizarTexto(a);
          if (!key) continue;
          if (!aliases.has(key)) aliases.set(key,new Set());
          aliases.get(key).add(r.id);
        }
      }
    }
    return Object.freeze({grupos:mapa.grupos, obtener:id=>rubros.get(id)??null,
      sugerir:texto=>{const ids=aliases.get(normalizarTexto(texto));return ids?.size===1?rubros.get([...ids][0]):null}});
  }
  const limpiarRubro = v => String(v ?? '').trim().replace(/\s+/g,' ');
  function rubrosPayload(selecciones) {
    // Conserva la declaración y, si fue confirmada, el nombre canónico.
    // Contrato existente de public.clientes: text[]; no admite metadatos por elemento.
    const values=[], seen=new Set();
    for (const value of [...selecciones.map(item=>item.original),...selecciones.map(item=>item.nombre)]) {
      const t=limpiarRubro(value), key=t.toLocaleLowerCase('es-CL');
      if (t&&!seen.has(key)){seen.add(key);values.push(t);}
    }
    if(values.length>20 || values.some(v=>v.length>120))throw new Error('Selecciona hasta 20 valores de rubro (incluidas las declaraciones originales).');
    return values;
  }
  function agregarRubro(selecciones, rubro, original=null) {
    const texto=limpiarRubro(original);
    if ((!rubro && !normalizarTexto(texto)) || texto.length>120) throw new Error('Ingresa un rubro de hasta 120 caracteres.');
    const item={id:rubro?.id??null,nombre:rubro?.nombre??texto,original:texto||null};
    // No perder declaraciones distintas aunque hayan confirmado el mismo rubro.
    const iguales=(a,b)=>limpiarRubro(a).toLocaleLowerCase('es-CL')===limpiarRubro(b).toLocaleLowerCase('es-CL');
    const next=selecciones.some(x=>x.id===item.id&&iguales(x.original,item.original)&&iguales(x.nombre,item.nombre))?selecciones:[...selecciones,item];
    rubrosPayload(next);
    return next;
  }
  function quitarRubro(selecciones, indice){return selecciones.filter((_,i)=>i!==indice);}
  // Listas del formulario: conservar el primer texto y validar el lote completo.
  function agregarTextos(anteriores, entrada) {
    const seen = new Set(), items = [];
    for (const valor of [...anteriores, String(entrada ?? '').split(/[,;\n]/)].flat()) {
      const texto = String(valor).trim().replace(/\s+/g, ' ');
      const key = texto.toLocaleLowerCase('es-CL');
      if (!texto || seen.has(key)) continue;
      seen.add(key);
      items.push(texto);
    }
    if (items.some(item => item.length > 180)) throw new Error('Cada elemento puede tener hasta 180 caracteres. Corrige el texto antes de continuar.');
    if (items.length > 50) throw new Error('Puedes agregar hasta 50 elementos. Reduce la lista antes de continuar.');
    return items;
  }
  let carga;
  function cargarCatalogo({ base = 'data/', fetcher = globalThis.fetch } = {}) {
    if (!carga) carga = (async () => {
      const leer = async archivo => { const r = await fetcher(base.replace(/\/?$/, '/') + archivo); if (!r.ok) throw new Error('No se pudo cargar ' + archivo); return r.json(); };
      const [catalogo, mapa] = await Promise.all([leer('Listado_rubros_ONU.json'), leer('rubros_faro.json')]);
      return indexarCatalogo(catalogo, mapa);
    })().catch(error => { carga = undefined; throw error; });
    return carga;
  }
  const api = Object.freeze({ normalizarTexto, indexarCatalogo, indexarRubros, agregarRubro, quitarRubro, rubrosPayload, agregarTextos, cargarCatalogo, crearProductoLibre, agregarSeleccion, eliminarSeleccion });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FaroSugerencias = api;
})(globalThis);
