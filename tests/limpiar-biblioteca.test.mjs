// Tanda 162: «🧹 Limpiar biblioteca» de `#listened`. La regla, los lotes y el registro (`util/limpiar-biblioteca.js`), con los módulos REALES
// que usa, y los pedidos que salen con el `api.js` REAL contra un `fetch` de mentira. La pantalla la mira el banco `limpiar-biblioteca`.
//
// `RAIZ_T162=<carpeta>` corre la suite contra otra copia del repo (p. ej. 5f00c608, para verla en rojo).
// 🔴 Todo INVENTADO (el repo es público). La cuenta de nadie: `fetch` no llega a la red.

import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

register('./dobles/loader-t127.mjs', pathToFileURL(import.meta.filename));
const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const raiz = process.env.RAIZ_T162 || repo;
const deRaiz = (f) => import(pathToFileURL(join(raiz, 'src/js', f)).href);
const decir = console.log.bind(console);
let pasaron = 0, fallaron = 0;
const ok = (c, nombre) => { if (c) pasaron++; else fallaron++; decir(`  ${c ? '✓' : '✗'} ${nombre}`); };
const igual = (a, b, nombre) => ok(JSON.stringify(a) === JSON.stringify(b), `${nombre}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (${JSON.stringify(a)} ≠ ${JSON.stringify(b)})`}`);
for (const m of ['log', 'info', 'warn', 'error']) console[m] = () => {};

// ── El navegador de mentira ─────────────────────────────────────────────────────────────────────────────────────────
const almacenDe = (cambios = {}) => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, key: (i) => [...m.keys()][i] ?? null, get length() { return m.size; }, clear: () => m.clear(), ...cambios };
};
globalThis.localStorage = almacenDe();
globalThis.window ??= globalThis;
globalThis.document ??= { addEventListener() {} };   // `modal-stack.js`, que arrastra `listened-shared.js`, se engancha al cargar
globalThis.__DOBLE = { toasts: [] };
localStorage.setItem('sp_access_token', 'tok-inventado-t162');
localStorage.setItem('sp_token_expiry', String(Date.now() + 3_600_000));
localStorage.setItem('fonoteca_last_user_id', 't162-cuenta-inventada');

// Cada parte corre aunque el módulo no esté: contra BASE da asserts en rojo, no un import que revienta.
let M = {};
try { M = await deRaiz('util/limpiar-biblioteca.js'); } catch { /* lo dicen los asserts */ }
const parte = async (nombre, f) => {
  decir(`\n${nombre}`);
  try { await f(); } catch (e) { ok(false, `${nombre}: tiró «${e.message}»`); }
};
const { albumKey } = await import(pathToFileURL(join(repo, 'src/js/features/listened-shared.js')).href);
const { indexarLikes, cruzarConTracklist } = await import(pathToFileURL(join(repo, 'src/js/util/likes-de-la-obra.js')).href);
const { pendientesDeBiblioteca, indiceDelRegistro } = await import(pathToFileURL(join(repo, 'src/js/util/registro-escuchados.js')).href);

// ── Los datos ───────────────────────────────────────────────────────────────────────────────────────────────────────
const BANDA = 'Banda Inventada';
const pista = (id, name) => ({ id, name, uri: `spotify:track:${id}`, artists: [{ name: BANDA }] });
const guardado = (id, name, fecha, pistas = [], extra = {}) => ({
  added_at: '2026-01-01T00:00:00Z',
  album: { id, name, release_date: fecha, album_type: 'album', type: 'album', total_tracks: 12, images: [], artists: [{ name: BANDA }], tracks: { items: pistas }, ...extra },
});
const reg = (id, name, year, extra = {}) => ({ id, name, year, artist: BANDA, artistAlts: [BANDA], tracks: [], ...extra });
const like = (id, name, albumId, album) => ({ added_at: '2026-01-01T00:00:00Z', track: { ...pista(id, name), album: { id: albumId, name: album, images: [] } } });

const REGISTRO = [
  reg('mismoCon', 'Alfa', '2001'), reg('mismoSin', 'Beta', '2002'), reg('gammaVieja', 'Gamma', '2003'), reg('deltaVieja', 'Delta', '2004'),
  reg('epsilon', 'Épsilon', '2005'), reg('zeta', 'Zeta', '2006'), reg('eta', 'Eta', '2007'), reg('thetaVieja', 'Theta', ''),
  reg('iota', 'Iota', '2009'), reg('kappaSingle', 'Kappa', '2010', { tipo: 'single' }), reg('simbolos', '夜', '2011'), reg('lambdaVieja', 'Lambda', '0000'),
];
const GUARDADOS = [
  guardado('mismoCon', 'Alfa', '2001-02-03', [pista('a1', 'Uno'), pista('a2', 'Dos')]),
  guardado('mismoSin', 'Beta', '2002', [pista('b1', 'Tres')]),
  guardado('gammaNueva', 'GAMMA', '2003-05', [pista('g1', 'Cuatro')]),
  guardado('deltaNueva', 'Delta', '2014', [pista('d1', 'Cinco')]),
  guardado('epsilonAcustico', 'Épsilon (Acoustic)', '2005', [pista('e1', 'Seis')]),
  guardado('zeta', 'Zeta', '2006', [pista('z1', 'Siete')]),
  guardado('eta', 'Eta', '2007', [], { tracks: undefined, total_tracks: undefined }),
  guardado('thetaNueva', 'Theta', '2008', [pista('t1', 'Ocho')]),
  guardado('mismoCon', 'Alfa', '2001-02-03', [pista('a1', 'Uno')]),
  guardado('iota', 'Iota', '2009', [pista('i1', 'Nueve')], { album_type: 'single', total_tracks: 1 }),
  guardado('kappaDisco', 'Kappa', '2010', [pista('k1', 'Kappa')]),
  guardado('simbolosOtro', '朝', '2011', [pista('s1', 'Diez')]),
  guardado('lambdaNueva', 'Lambda', '0000', [pista('l1', 'Once')]),
  guardado('noEscuchado', 'Omega', '2012', [pista('o1', 'Doce')]),
  { added_at: '', album: null },
];
const LIKES = [
  like('a1', 'Uno', 'mismoCon', 'Alfa'), like('a2', 'Dos', 'mismoCon', 'Alfa'), like('g1', 'Cuatro', 'gammaNueva', 'Gamma'),
  like('d1', 'Cinco', 'deltaNueva', 'Delta'), like('e1', 'Seis', 'epsilonAcustico', 'Épsilon (Acoustic)'),
  like('zx', 'Otra Que No Está', 'zetaDeluxe', 'Zeta (Deluxe Edition)'), like('n1', 'Una De Eta', 'eta', 'Eta'), like('t1', 'Ocho', 'thetaNueva', 'Theta'),
  like('i1', 'Nueve', 'iota', 'Iota'), like('k1', 'Kappa', 'kappaDisco', 'Kappa'), like('s1', 'Diez', 'simbolosOtro', '朝'),
  like('l1', 'Once', 'lambdaNueva', 'Lambda'), like('o1', 'Doce', 'noEscuchado', 'Omega'),
];

await parte('1. clasificar', () => {
  const { listos, aparte } = M.clasificar({ guardados: GUARDADOS, registro: REGISTRO, indiceLikes: indexarLikes(LIKES), claveDe: albumKey });
  const de = (id) => listos.find((f) => f.id === id) || aparte.find((f) => f.id === id);
  const marcado = (id) => listos.some((f) => f.id === id);
  ok(marcado('mismoCon') && de('mismoCon').n === 2 && de('mismoCon').total === 12, 'el mismo id con me gusta: marcado, 2 de 12');
  ok(!marcado('mismoSin') && de('mismoSin').motivo === 'Sin ningún me gusta.', 'el mismo id sin me gusta: aparte');
  ok(marcado('gammaNueva'), 'el mismo nombre y año con otro id: marcado');
  ok(!marcado('deltaNueva') && de('deltaNueva').motivo === 'En tus escuchados está otra edición: «Delta» (2004).', `el mismo nombre y OTRO año: aparte (${de('deltaNueva').motivo})`);
  ok(!marcado('epsilonAcustico') && de('epsilonAcustico').motivo === 'En tus escuchados está otra edición: «Épsilon» (2005).', '«(Acoustic)» contra el normal: aparte');
  ok(!marcado('zeta') && de('zeta').n === 0 && de('zeta').motivo === 'Las canciones que te gustan son de otra edición.', 'me gusta solo en otra edición: aparte');
  ok(marcado('eta') && de('eta').n === 1 && de('eta').total === null, 'sin pistas en la respuesta, con un me gusta de su id: marcado, sin total');
  ok(!marcado('thetaNueva') && de('thetaNueva').motivo === 'En tus escuchados está otra edición: «Theta».', 'el del registro sin año: aparte, y el motivo sin paréntesis');
  ok(!marcado('lambdaNueva'), 'los dos con «0000»: eso no es un año, aparte');
  ok(marcado('iota') && de('iota').total === 1, 'un single: la misma regla');
  ok(!marcado('kappaDisco'), 'el single del mismo nombre y año no es el disco: aparte');
  ok(!marcado('simbolosOtro'), 'dos nombres sin letras latinas, del mismo artista y año: aparte (la clave los junta, el nombre no)');
  ok([...listos, ...aparte].filter((f) => f.id === 'mismoCon').length === 1, 'un id repetido cuenta una vez');
  ok(!de('noEscuchado'), 'lo que no está en los escuchados no aparece');
  ok(listos.every((f) => !f.motivo) && aparte.every((f) => f.motivo), 'los marcados van sin motivo y los de aparte, con el suyo');
  const pendientes = pendientesDeBiblioteca(GUARDADOS, indiceDelRegistro(REGISTRO, albumKey), albumKey).map((x) => x.album.id);
  const todos = [...listos, ...aparte].map((f) => f.id).concat(pendientes);
  igual([...todos].sort(), [...new Set(GUARDADOS.map((g) => g.album?.id).filter(Boolean))].sort(), 'el complemento: estos y los de «Por escuchar» son todos los guardados, sin repetir');
  const indice = indexarLikes(LIKES);
  ok(GUARDADOS.filter((g) => g.album).every((g) => {
    const f = de(g.album.id);
    const entero = cruzarConTracklist(indice, { name: g.album.name, artist: BANDA, albumId: g.album.id }, g.album.tracks?.items || []).n;
    return !f || f.n === Math.max(entero, LIKES.filter((l) => l.track.album.id === g.album.id).length);
  }), 'el número de me gusta es el de la ficha de álbum con TODOS los me gusta');
});

const ids = (n) => Array.from({ length: n }, (_, i) => `disco${String(i).padStart(3, '0')}`);
const suma = (r) => [...r.hechos, ...r.noHechos, ...r.sinComprobar, ...r.sinTocar].sort();
// Una biblioteca que cambia de verdad. `tocar`: qué falla en cada llamada.
function mundo(n, { accion = () => {}, preguntar = () => {}, terco = () => false } = {}) {
  const dentro = new Set(ids(n)), orden = [];
  let a = 0, p = 0;
  return {
    dentro, orden, esperas: [], avances: [],
    async accion(l) { orden.push(`A${l.length}`); a++; accion(a); l.forEach((id) => dentro.delete(id)); },
    async preguntar(l) { orden.push(`P${l.length}`); p++; preguntar(p); return new Map(l.map((id) => [id, dentro.has(id) || terco(id, p)])); },
  };
}
const correr = (n, m) => M.procesarPorLotes(ids(n), { accion: m.accion, preguntar: m.preguntar, esperado: false, esperar: async (ms) => { m.esperas.push(ms); m.orden.push('E'); }, alAvanzar: (x, t) => m.avances.push([x, t]) });
const cuentas = (r) => [r.hechos.length, r.noHechos.length, r.sinComprobar.length, r.sinTocar.length];

await parte('2. procesarPorLotes', async () => {
  let m = mundo(85), r = await correr(85, m);
  igual(m.orden, ['A40', 'P40', 'A40', 'P40', 'A5', 'P5'], '85 ids: 3 lotes, 6 llamadas en orden');
  igual(cuentas(r), [85, 0, 0, 0], '85: todos hechos'); igual(m.avances, [[40, 85], [80, 85], [85, 85]], 'el avance');
  m = mundo(120, { accion: (i) => { if (i === 2) throw new Error('500 inventado'); } }); r = await correr(120, m);
  igual(m.orden, ['A40', 'P40', 'A40', 'P40', 'E', 'P40'], 'el lote 2 falla: se pregunta igual, y el 3 no se manda');
  igual(cuentas(r), [40, 40, 0, 40], 'el lote 2 falla: los números'); ok(r.error?.message === '500 inventado', 'el error, crudo');
  igual(suma(r), ids(120), 'el lote 2 falla: suman lo pedido');
  m = mundo(50); const accion = m.accion; m.accion = async (l) => { await accion(l); throw new Error('cortado después'); }; r = await correr(50, m);
  igual(cuentas(r), [40, 0, 0, 10], 'la acción tira pero había llegado: cuentan como hechos, y para'); igual(suma(r), ids(50), 'suman lo pedido');
  m = mundo(90, { preguntar: (i) => { if (i === 2) throw new Error('contains caído'); } }); r = await correr(90, m);
  igual(cuentas(r), [40, 0, 40, 10], 'preguntar tira: ese lote, sin comprobar'); igual(suma(r), ids(90), 'suman lo pedido');
  m = mundo(45, { terco: (id, p) => id === 'disco003' && p === 1 }); r = await correr(45, m);
  igual(m.orden, ['A40', 'P40', 'E', 'P1', 'A5', 'P5'], 'uno sigue apareciendo y a la segunda no: se pregunta solo por él y sigue');
  igual(m.esperas, [2000], 'espera 2 segundos'); igual(cuentas(r), [45, 0, 0, 0], 'y quedan todos hechos');
  m = mundo(45, { terco: (id) => id === 'disco003' }); r = await correr(45, m);
  igual(cuentas(r), [39, 1, 0, 5], 'uno sigue apareciendo siempre: no hecho, y para'); igual(suma(r), ids(45), 'suman lo pedido');
  m = mundo(45, { terco: (id) => id === 'disco003', preguntar: (i) => { if (i === 2) throw new Error('x'); } }); r = await correr(45, m);
  igual(cuentas(r), [39, 0, 1, 5], 'la segunda pregunta tira: solo el que faltaba queda sin comprobar');
  igual(M.textoParcial({ hechos: ids(40), noHechos: ['a'], sinComprobar: ids(39), sinTocar: ids(40) }), 'Han salido 40 de 120. 1 todavía aparece en tu biblioteca. 39 no se han podido comprobar. 40 no se han tocado.', 'el aviso, cada número por separado');
});

// ── Con el `api.js` REAL ────────────────────────────────────────────────────────────────────────────────────────────
const CLAVE = 'albumes_quitados_log_v1_inventada';
const filas = (n) => ids(n).map((id) => ({ id, nombre: `Disco ${id}`, artista: BANDA, guardado: '2026-01-01T00:00:00Z' }));
const api = await deRaiz('api.js');
const pedidos = [];
const biblioteca = new Set();
globalThis.fetch = async (url, o = {}) => {
  const u = new URL(url), metodo = o.method || 'GET', uris = (u.searchParams.get('uris') || '').split(',');
  pedidos.push({ metodo, ruta: u.pathname, uris, registro: localStorage.getItem(CLAVE) });
  if (metodo === 'DELETE') uris.forEach((x) => biblioteca.delete(x));
  if (metodo === 'PUT') uris.forEach((x) => biblioteca.add(x));
  return new Response(metodo === 'GET' ? JSON.stringify(uris.map((x) => biblioteca.has(x))) : '{}', { status: 200, headers: { 'content-type': 'application/json' } });
};
const llenar = (n) => { biblioteca.clear(); ids(n).forEach((id) => biblioteca.add(`spotify:album:${id}`)); pedidos.length = 0; };
const deps = { quitar: api.removeAlbumsFromLibrary, preguntar: api.albumsInLibrary, esperar: async () => {}, clave: CLAVE };
const borrados = () => pedidos.filter((p) => p.metodo === 'DELETE');

await parte('3. sacar y volver a guardar, con el api.js real', async () => {
  llenar(100); localStorage.removeItem(CLAVE);
  const r = await M.sacarConRegistro(filas(85), { ...deps, almacen: localStorage, ahora: new Date('2026-12-24T10:00:00Z') });
  igual(cuentas(r), [85, 0, 0, 0], 'saca los 85'); ok(biblioteca.size === 15, 'y los otros 15 siguen');
  igual(pedidos.map((p) => `${p.metodo} ${p.ruta} ${p.uris.length}`), ['DELETE /v1/me/library 40', 'GET /v1/me/library/contains 40', 'DELETE /v1/me/library 40', 'GET /v1/me/library/contains 40', 'DELETE /v1/me/library 5', 'GET /v1/me/library/contains 5'], '6 pedidos, nunca más de 40');
  ok(borrados().length === 3 && borrados().every((p) => p.uris.every((u) => u.startsWith('spotify:album:'))), 'los DELETE llevan solo spotify:album:, nunca una pista');
  const escrito = JSON.parse(borrados()[0].registro);
  igual([escrito.length, escrito[0].fecha, escrito[0].total, escrito[0].albumes.length], [1, '2026-12-24T10:00:00.000Z', 85, 85], 'el registro ya estaba escrito, entero, al salir el primer DELETE');
  igual(Object.keys(escrito[0].albumes[0]), ['id', 'nombre', 'artista', 'guardado'], 'la forma de cada álbum');
  pedidos.length = 0; biblioteca.add('spotify:album:disco000');
  const v = await M.volverAGuardar(ids(85), { guardar: api.saveAlbumsToLibrary, preguntar: api.albumsInLibrary, esperar: async () => {} });
  igual([v.hechos.length, v.yaEstaban, biblioteca.size], [84, 1, 100], 'volver a guardar: solo los 84 que faltaban, y la biblioteca queda como al principio');
  igual(pedidos.map((p) => p.metodo).join(' '), 'GET GET GET PUT GET PUT GET PUT GET', '3 para preguntar + 2 por lote');
  ok(pedidos.filter((p) => p.metodo === 'PUT').every((p) => p.uris.every((u) => u.startsWith('spotify:album:'))), 'los PUT, solo álbumes');
});

await parte('4. el registro', async () => {
  llenar(5);
  const lleno = almacenDe({ setItem: () => { throw new Error('QuotaExceeded inventado'); } });
  let r = await M.sacarConRegistro(filas(5), { ...deps, almacen: lleno });
  ok(/Quota/.test(r.sinRegistro?.message) && pedidos.length === 0 && biblioteca.size === 5, 'setItem tira: 0 DELETE, 0 pedidos');
  r = await M.sacarConRegistro(filas(5), { ...deps, almacen: almacenDe({ setItem: () => {} }) });
  ok(!!r.sinRegistro && pedidos.length === 0, 'setItem no guarda: 0 DELETE');
  const roto = almacenDe(); roto.setItem(CLAVE, '{no es json');
  r = await M.sacarConRegistro(filas(5), { ...deps, almacen: roto });
  ok(!!r.sinRegistro && pedidos.length === 0 && roto.getItem(CLAVE) === '{no es json', 'un registro ilegible: 0 DELETE, y no se pisa');
  const a = almacenDe();
  for (let i = 0; i < 23; i++) M.anotarQuitados(a, CLAVE, { fecha: `2026-01-${String(i + 1).padStart(2, '0')}T00:00:00.000Z`, total: 1, albumes: [] });
  const l = M.leerQuitados(a, CLAVE);
  igual([l.length, l[0].fecha.slice(0, 10), l[19].fecha.slice(0, 10)], [20, '2026-01-23', '2026-01-04'], 'el tope: las 20 más nuevas, la más nueva primero');
});

await parte('5. ida y vuelta por la copia', async () => {
  const C = await deRaiz('util/copia-completa.js'), I = await deRaiz('util/copia-importar.js');
  const fila = C.CENSO.find((c) => c.clave === 'albumes_quitados_log_v1');
  igual(fila && [fila.donde, fila.clase, fila.entra, fila.porUsuario, fila.fusion, fila.fechaCampo], ['ls', 1, true, 'pref', 'registro', 'fecha'], 'la fila del CENSO');
  const uid = 't162-cuenta-inventada';
  const { prefKey } = await deRaiz('storage.js');
  const clave = prefKey('albumes_quitados_log_v1');
  ok(clave.endsWith(uid) && clave !== 'albumes_quitados_log_v1', `la clave lleva la cuenta (${clave})`);
  const e = (d) => ({ fecha: `2026-02-${d}T00:00:00.000Z`, total: 1, albumes: [{ id: `x${d}`, nombre: 'Disco', artista: BANDA, guardado: '' }] });
  const base = { fonoteca_last_user_id: uid };
  const copia = JSON.parse(C.serializar(await C.armarCopia({ ls: { ...base, [clave]: JSON.stringify([e('03'), e('01')]) }, uid })));
  igual(JSON.parse(copia.navegador.localStorage[clave] || 'null'), [e('03'), e('01')], 'sale en la copia, igual');
  const traer = (tuyo) => {
    const p = I.planDeImport({ copia, idb: {}, ls: { ...base, ...(tuyo ? { [clave]: JSON.stringify(tuyo) } : {}) }, uid });
    return JSON.parse(p.ls.find(([k]) => k === clave)?.[1] || 'null');
  };
  igual(traer(null), [e('03'), e('01')], 'a un navegador sin registro entra entero');
  igual(traer([e('02'), e('01')]), [e('03'), e('02'), e('01')], 'con uno propio se unen, sin repetir y la más nueva primero');
  igual(traer(Array.from({ length: 20 }, (_, i) => e(String(i + 4).padStart(2, '0'))).reverse())?.length ?? 20, 20, 'y nunca quedan más de 20');
});

decir(`\n${pasaron} asserts OK · ${fallaron} fallaron`);
process.exit(fallaron ? 1 : 0);
