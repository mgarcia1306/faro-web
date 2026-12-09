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
  let carga;
  function cargarCatalogo({ base = 'data/', fetcher = globalThis.fetch } = {}) {
    if (!carga) carga = (async () => {
      const leer = async archivo => { const r = await fetcher(base.replace(/\/?$/, '/') + archivo); if (!r.ok) throw new Error('No se pudo cargar ' + archivo); return r.json(); };
      const [catalogo, mapa] = await Promise.all([leer('Listado_rubros_ONU.json'), leer('rubros_faro.json')]);
      return indexarCatalogo(catalogo, mapa);
    })().catch(error => { carga = undefined; throw error; });
    return carga;
  }
  const api = Object.freeze({ normalizarTexto, indexarCatalogo, cargarCatalogo, crearProductoLibre, agregarSeleccion, eliminarSeleccion });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FaroSugerencias = api;
})(globalThis);
