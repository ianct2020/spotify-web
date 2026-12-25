// tests/generos-escaneo.test.mjs — el escaneo «Buscar géneros» de `#generos` (v=313, tanda 61)
//
// T168 (v=400): el escaneo pasó de Last.fm a MusicBrainz. Esta suite afirmaba la dirección, los códigos de error y el candado de
// Last.fm: cada assert pasó a su equivalente. DE QUIÉN son las etiquetas y qué se guarda está en `tests/generos-mb.test.mjs`.
//
// `util/generos-escaneo.js` es el bucle, con la red, el reloj y el guardado INYECTADOS, como el del mapa. Acá corre en Node contra
// un MusicBrainz y un reloj de mentira, con el almacén de verdad (`crearAlmacenGeneros`) sobre una IndexedDB de mentira.
//
//   1. «Ya buscado»: `fuentes.lastfm` no nulo (aunque sea `[]`), la marca de MusicBrainz, o un `migrado` con alguna etiqueta.
//   2. Un 503, un 429, un corte o un cuerpo raro NO se guardan nunca: se reintenta EL MISMO artista con `esperaTrasFallo` del
//      mapa; `FALLOS_PARA_PAUSAR` seguidos pausan. Un 4xx sigue con el siguiente, sin guardar.
//   3. El ritmo: dos comienzos nunca a menos de `INTERVALO_MS` (el de `#mapa`), y nunca dos esperas sin una petición.
//   4. Retomable: con la mitad guardada, «Seguir» pide solo la otra mitad.
//   5. Las filas de «Cuánto se sabe» suman el total, contra una cuenta hecha a mano (cinco desde v=314).
//   6. El cliente de Last.fm no está más en ningún lado.
//
// 🔴 Todo INVENTADO: artistas, etiquetas, respuestas.
//
// Correr con: node tests/generos-escaneo.test.mjs

import { register } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

register('./dobles/loader-generos.mjs', pathToFileURL(import.meta.filename));

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');

let pasaron = 0, fallaron = 0;
function ok(cond, nombre, detalle = '') {
  if (cond) { pasaron++; console.log(`  ✓ ${nombre}`); }
  else { fallaron++; console.log(`  ✗ ${nombre}${detalle ? '\n      ' + detalle : ''}`); }
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const cargar = async (p) => { try { return await import(pathToFileURL(join(raiz, p)).href); } catch (e) { console.log(`  (no se pudo importar ${p}: ${e.message})`); return {}; } };
const G = await cargar('src/js/util/generos-escaneo.js');
const A = await cargar('src/js/util/generos-artista.js');
const M = await cargar('src/js/util/mapa-escaneo.js');
const tiene = (f) => typeof f === 'function';

// ── El almacén de verdad, sobre una IndexedDB de mentira ────────────────────
const UID = 'uid-inventado';
let ahoraAlmacen = Date.UTC(2026, 9, 17, 12, 0, 0);
async function almacenCon(registros = {}) {
  const kv = new Map();
  for (const [nombre, fuentes] of Object.entries(registros)) {
    const k = nombre.toLowerCase();
    kv.set(A.claveGeneros(UID, k), { uid: UID, nombre: k, fuentes: { migrado: null, lastfm: null, musicbrainz: null, statsfm: null, ...fuentes } });
  }
  const al = A.crearAlmacenGeneros({
    leerRango: async (p) => [...kv].filter(([k]) => k.startsWith(p)),
    escribir: async (k, v) => { kv.set(k, v); },
    escribirVarios: async (pares) => { for (const [k, v] of pares) kv.set(k, v); },
    leerMarca: async () => ({ ya: true }),
    leerBlob: () => ({}),
    ahora: () => ++ahoraAlmacen,
    avisar: () => {},
  });
  await al.cargar(UID);
  return { al, kv };
}

// ── El MusicBrainz de mentira ───────────────────────────────────────────────
// `respuestas`: nombre → lista de lo que contesta cada vez (la última se repite): `{ tags: [[nombre, votos]] }` (un artista que
// se llama así), `{ cuerpo }` (un 200 con otra cosa), un número (status sin cuerpo útil) o 'red' (un corte).
function crearMB(respuestas = {}, { alPedir = null } = {}) {
  const llamadas = [];
  const vez = {};
  async function pedir(url, { signal } = {}) {
    const nombre = new URL(url).searchParams.get('query').match(/artist:"([^"]*)"/)[1];
    llamadas.push(nombre);
    if (alPedir) await alPedir(nombre, llamadas.length);
    if (signal?.aborted) { const e = new Error('abortado'); e.name = 'AbortError'; throw e; }
    const lista = respuestas[nombre] || [{ tags: [] }];
    const i = Math.min(vez[nombre] = (vez[nombre] ?? -1) + 1, lista.length - 1);
    const r = lista[i];
    if (r === 'red') throw new TypeError('Failed to fetch');
    if (typeof r === 'number') return { status: r, datos: null };
    if ('cuerpo' in r) return { status: 200, datos: r.cuerpo };
    return { status: 200, datos: { artists: [{ id: `id-${nombre}`, name: nombre, tags: r.tags.map(([name, count]) => ({ name, count })) }] } };
  }
  return { pedir, llamadas };
}

// El reloj de mentira: `esperar` adelanta el tiempo y anota la espera.
function crearReloj() {
  const r = { t: 0, esperas: [], ultimo: null };
  r.ahora = () => r.t;
  r.esperar = async (ms) => { r.esperas.push({ ms, despuesDe: r.ultimo }); r.t += ms; r.ultimo = 'espera'; };
  return r;
}

const item = (nombre, minutos) => ({ nombre, minutos, decimas: Math.round(minutos * 10) });

async function correr({ lista, registros = {}, respuestas = {}, saltar, alPedir, signal, seguir } = {}) {
  const { al, kv } = await almacenCon(registros);
  const lf = crearMB(respuestas, { alPedir });
  const reloj = crearReloj();
  const comienzos = [], peticiones = [], artistas = [];
  const pedir = async (url, o) => { reloj.ultimo = 'peticion'; return lf.pedir(url, o); };
  const r = await G.escanearGeneros({
    lista, registro: (n) => al.registro(n),
    pedir, reloj, signal, seguir, saltar,
    guardar: (n, tags, extra) => al.guardar(n, tags, 'musicbrainz', extra),
    onPeticion: (p) => { comienzos.push(p.comienzo); peticiones.push(p); },
    onArtista: (n, e) => artistas.push([n, e]),
  });
  return { r, al, kv, lf, reloj, comienzos, peticiones, artistas };
}

// ── 1. «Ya buscado» ─────────────────────────────────────────────────────────
console.log('1. Qué cuenta como ya buscado');
{
  const f = (fuentes) => ({ uid: UID, nombre: 'x', fuentes: { migrado: null, lastfm: null, musicbrainz: null, statsfm: null, ...fuentes } });
  const yb = tiene(G.yaBuscado) ? G.yaBuscado : () => undefined;
  ok(yb(f({ lastfm: { tags: [], fecha: 1 } })) === true, 'lastfm con `[]`: ya buscado (Last.fm dijo que no tiene)');
  ok(yb(f({ lastfm: { tags: [{ name: 'polka inventada', count: 50 }], fecha: 1 } })) === true, 'lastfm con etiquetas: ya buscado');
  ok(yb(f({ migrado: { tags: [{ name: 'polka inventada', count: 50 }], fecha: 1 } })) === true, 'migrado con etiquetas: ya buscado');
  ok(yb(f({ migrado: { tags: [], fecha: 1 } })) === false, 'migrado con `[]`: NO (pudo ser el `[]` de MusicBrainz a ciegas)');
  ok(yb(f({ musicbrainz: { tags: [{ name: 'polka inventada', count: 1 }], fecha: 1 } })) === false, 'solo musicbrainz, sin la marca: NO');
  ok(yb(f({ musicbrainz: { tags: [], fecha: 1, regla: 1, clase: 'sin-candidato', mbid: null } })) === true, 'T168: musicbrainz con la marca de la regla: ya buscado');
  ok(yb(f({ statsfm: { tags: [{ name: 'polka inventada', count: 100 }], fecha: 1 } })) === false, 'solo statsfm: NO');
  ok(yb(null) === false, 'sin registro: NO');
}

// ── 2. Qué se guarda y qué no ───────────────────────────────────────────────
console.log('2. Qué se guarda');
if (tiene(G.escanearGeneros)) {
  const lista = [item('Banda Uno Inventada', 300), item('Banda Tres Inventada', 100)];
  const { r, al, lf } = await correr({ lista, respuestas: { 'Banda Uno Inventada': [{ tags: [['Vals Inventado', 1], ['polka inventada', 3]] }] } });
  ok(r.motivo === 'completo' && lf.llamadas.length === 2, `termina con 2 peticiones (${r.motivo}, ${lf.llamadas.length})`);
  const uno = al.registro('Banda Uno Inventada')?.fuentes?.musicbrainz;
  ok(igual(uno?.tags, [{ name: 'polka inventada', count: 3 }, { name: 'vals inventado', count: 1 }]), `un 200 guarda las etiquetas, también con un voto: ${JSON.stringify(uno?.tags)}`);
  ok(uno?.regla === 1 && uno?.clase === 'unico' && uno?.mbid === 'id-Banda Uno Inventada', 'con la marca');
  ok(igual(al.leer('Banda Uno Inventada'), uno?.tags), 'la decisión (`leer`) no cambia por los campos nuevos');
  ok(igual(al.registro('Banda Tres Inventada')?.fuentes?.musicbrainz?.tags, []), 'un 200 sin etiquetas, `[]`');
} else ok(false, 'escanearGeneros existe');

console.log('2b. Los fallos de MusicBrainz no se guardan nunca y reintentan el MISMO artista');
if (tiene(G.escanearGeneros) && tiene(M.esperaTrasFallo)) {
  const lista = [item('Cuota Inventada', 300), item('Cinco Inventada', 200), item('Red Inventada', 150), item('Raro Inventada', 120), item('Siguiente Inventada', 100)];
  const { r, al, lf, reloj, peticiones } = await correr({
    lista,
    respuestas: {
      'Cuota Inventada': [429, 429, { tags: [['polka inventada', 6]] }],
      'Cinco Inventada': [503, 502, { tags: [['vals inventado', 6]] }],
      'Red Inventada': ['red', { tags: [['jota inventada', 6]] }],
      'Raro Inventada': [{ cuerpo: null }, { cuerpo: { error: 'x' } }, { cuerpo: { artists: 'x' } }, { tags: [['fado inventado', 6]] }],
      'Siguiente Inventada': [{ tags: [['tango inventado', 6]] }],
    },
  });
  ok(r.motivo === 'completo', `termina igual (${r.motivo})`);
  ok(igual(lf.llamadas, [...Array(3).fill('Cuota Inventada'), ...Array(3).fill('Cinco Inventada'), ...Array(2).fill('Red Inventada'), ...Array(4).fill('Raro Inventada'), 'Siguiente Inventada']),
    'cada fallo reintenta el MISMO artista, nunca salta al siguiente', lf.llamadas.join(' > '));
  for (const n of ['Cuota Inventada', 'Cinco Inventada', 'Red Inventada', 'Raro Inventada']) {
    ok(al.registro(n)?.fuentes?.musicbrainz?.tags?.length === 1, `«${n}» guardado con lo de la respuesta buena, no con el fallo`);
  }
  const esperasDeFallo = reloj.esperas.map((e) => e.ms).filter((ms) => ms > M.INTERVALO_MS);
  ok(igual(esperasDeFallo, [1, 2, 1, 2, 1, 1, 2, 3].map(M.esperaTrasFallo)), `las esperas tras un fallo son las de \`esperaTrasFallo\` del mapa (${esperasDeFallo.join(', ')})`);
  ok(peticiones.filter((p) => p.reintento).length === 8, `8 reintentos marcados (${peticiones.filter((p) => p.reintento).length})`);
}

console.log('2c. Sin respuesta buena no se guarda nada: ni un `[]`');
for (const [que, fallo] of [['429', 429], ['503', 503]]) {
  const { r, al, kv } = await correr({ lista: [item('Siempre Cae Inventada', 300), item('Nunca Pedida Inventada', 100)], respuestas: { 'Siempre Cae Inventada': [fallo] } });
  ok(r.motivo === 'pausa' && r.peticiones === M.FALLOS_PARA_PAUSAR, `${que}: a los FALLOS_PARA_PAUSAR (${M.FALLOS_PARA_PAUSAR}) seguidos, pausa sola (${r.motivo}, ${r.peticiones})`);
  ok(al.registro('Siempre Cae Inventada') === null && kv.size === 0, `y nada guardado (${kv.size} claves)`);
}

console.log('2d. Los otros 4xx');
if (tiene(G.escanearGeneros)) {
  const { r, al, lf, artistas } = await correr({ lista: [item('Rara Inventada', 300), item('Normal Inventada', 100)], respuestas: { 'Rara Inventada': [400], 'Normal Inventada': [{ tags: [['polka inventada', 9]] }] } });
  ok(r.motivo === 'completo' && igual(lf.llamadas, ['Rara Inventada', 'Normal Inventada']), `un 400 es del artista: se sigue con el siguiente (${lf.llamadas.join(' > ')})`);
  ok(al.registro('Rara Inventada') === null && igual(r.noSePudo, ['Rara Inventada']), 'sin guardarlo, y queda en «no se pudo consultar»');
  ok(igual(artistas.map((a) => a.slice(0, 2)), [['Rara Inventada', 'no-se-pudo'], ['Normal Inventada', 'resuelto']]), `onArtista lo dice (${JSON.stringify(artistas)})`);
  const g = await (async () => { const { al: a2 } = await almacenCon({}); const mb = crearMB(); return { r: await G.escanearGeneros({ lista: [item('G Uno Inventada', 2), item('G Dos Inventada', 1)], registro: a2.registro, pedir: mb.pedir, reloj: crearReloj(), guardar: async () => false }), mb }; })().catch((e) => ({ r: { motivo: e.message }, mb: { llamadas: [] } }));
  ok(g.r.motivo === 'no-guarda' && g.mb.llamadas.length === 1, `si el navegador no guarda, se para (${g.r.motivo})`);
}

// ── 3. El ritmo ─────────────────────────────────────────────────────────────
console.log('3. El ritmo');
if (tiene(G.escanearGeneros)) {
  const lista = Array.from({ length: 12 }, (_, i) => item(`Ritmo Inventada ${i}`, 100 - i));
  const { comienzos, reloj } = await correr({ lista, respuestas: { 'Ritmo Inventada 3': [503, { tags: [] }], 'Ritmo Inventada 7': ['red', { tags: [] }] } });
  const gaps = comienzos.slice(1).map((t, i) => t - comienzos[i]);
  ok(M.INTERVALO_MS === 1200, `el intervalo es el de #mapa: 1.200 ms (${M.INTERVALO_MS})`);
  ok(gaps.every((g) => g >= M.INTERVALO_MS), `dos comienzos nunca a menos de ${M.INTERVALO_MS} ms (mínimo ${Math.min(...gaps)})`);
  ok(reloj.esperas.every((e) => e.despuesDe !== 'espera'), 'nunca dos esperas seguidas sin una petición en el medio');
}

// ── 4. Retomable ────────────────────────────────────────────────────────────
console.log('4. Retomable');
if (tiene(G.escanearGeneros)) {
  const lista = Array.from({ length: 8 }, (_, i) => item(`Retoma Inventada ${i}`, 100 - i));
  const { al, kv } = await almacenCon({});
  const ctrl = new AbortController();
  const lf1 = crearMB({}, { alPedir: (n, k) => { if (k === 5) ctrl.abort(); } });
  const reloj = crearReloj();
  const base = { lista, registro: (n) => al.registro(n), reloj, guardar: (n, t, extra) => al.guardar(n, t, 'musicbrainz', extra) };
  const r1 = await G.escanearGeneros({ ...base, pedir: lf1.pedir, signal: ctrl.signal });
  const contestados = lista.filter((it) => al.registro(it.nombre)?.fuentes?.musicbrainz).map((it) => it.nombre);
  ok(r1.motivo === 'parado' && contestados.length === 4, `se para a mitad con 4 contestados y guardados (${r1.motivo}, ${contestados.length}, ${kv.size} claves)`);
  const lf2 = crearMB({});
  const r2 = await G.escanearGeneros({ ...base, pedir: lf2.pedir });
  ok(r2.motivo === 'completo' && lf2.llamadas.length === 4 && lf2.llamadas.every((n) => !contestados.includes(n)), `«Seguir» pide solo la otra mitad (${lf2.llamadas.join(', ')})`);
}
if (tiene(G.escanearGeneros)) {
  // Con registros sembrados: solo se piden los que no tienen género ni marca (`faltaBuscar`, T168).
  const lista = [item('Sembrada Lastfm', 500), item('Sembrada Migrado', 400), item('Migrado Vacio', 300), item('Solo MB', 200), item('Solo MB Sin Genero', 150), item('Lastfm Vacio', 120), item('Nueva', 100)];
  const { lf } = await correr({
    lista,
    registros: {
      'Sembrada Lastfm': { lastfm: { tags: [{ name: 'polka inventada', count: 50 }], fecha: 1 } },
      'Sembrada Migrado': { migrado: { tags: [{ name: 'vals inventado', count: 50 }], fecha: 1 } },
      'Migrado Vacio': { migrado: { tags: [], fecha: 1 } },
      'Solo MB': { musicbrainz: { tags: [{ name: 'jota inventada', count: 1 }], fecha: 1 } },
      'Solo MB Sin Genero': { musicbrainz: { tags: [{ name: 'british', count: 1 }], fecha: 1 } },
      'Lastfm Vacio': { lastfm: { tags: [], fecha: 1 } },
    },
  });
  ok(igual(lf.llamadas, ['Migrado Vacio', 'Solo MB Sin Genero', 'Lastfm Vacio', 'Nueva']), `pide exactamente los que faltan, uno por artista (${lf.llamadas.join(', ')})`);
}
if (tiene(G.escanearGeneros)) {
  // Al parar (teardown), 0 peticiones más.
  const lista = Array.from({ length: 6 }, (_, i) => item(`Para Inventada ${i}`, 100 - i));
  let vigente = true;
  const { lf, r } = await correr({ lista, seguir: () => vigente, alPedir: (n, k) => { if (k === 2) vigente = false; } });
  ok(r.motivo === 'parado' && lf.llamadas.length === 2, `si la ruta deja de estar vigente, para sin pedir más (${r.motivo}, ${lf.llamadas.length})`);
}

// ── 5. Las filas (cinco desde v=314) ────────────────────────────────────────
console.log('5. «Cuánto se sabe»: las cinco filas, contra una cuenta a mano');
if (tiene(G.armarCobertura) && tiene(A.crearAlmacenGeneros)) {
  const T = (min) => [1, min, 2021, 2025, [], '2021-01-01'];
  const totals = {
    'Con Lastfm': T(120.04), 'Con Migrado': T(80), 'Con MB Solo': T(33.3), 'Lastfm Vacio': T(50.5),
    'Migrado Vacio': T(20), 'Nadie': T(10), 'Chica Uno': T(9.99), 'Chica Dos': T(0.4),
  };
  const P = await cargar('src/js/util/mapa-paises.js');
  const lista = P.universo(totals, {});
  const { al } = await almacenCon({
    'Con Lastfm': { lastfm: { tags: [{ name: 'polka inventada', count: 50 }], fecha: 1 } },
    'Con Migrado': { migrado: { tags: [{ name: 'vals inventado', count: 50 }], fecha: 1 } },
    'Con MB Solo': { musicbrainz: { tags: [{ name: 'jota inventada', count: 1 }], fecha: 1 } },
    'Lastfm Vacio': { lastfm: { tags: [], fecha: 1 }, migrado: { tags: [], fecha: 1 } },
    'Migrado Vacio': { migrado: { tags: [], fecha: 1 } },
  });
  const c = G.armarCobertura({ totals, lista, registro: (n) => al.registro(n) });
  // A mano, en décimas: 120,04 → 1200; 80 → 800; 33,3 → 333; 50,5 → 505; 20 → 200; 10 → 100;
  // 9,99 → 100; 0,4 → 4. Total 3242.
  // con géneros: Con Lastfm + Con Migrado + Con MB Solo = 1200 + 800 + 333 = 2333 (3 artistas): las tres etiquetas
  //   inventadas son géneros para la regla de v=314 (hasta v=313 la fila se llamaba «con etiquetas» y daba lo mismo)
  // con etiquetas, ninguna de género: nadie = 0 (0) — la fila nueva de v=314
  // Last.fm dice que no tiene: Lastfm Vacio = 505 (1)
  // sin buscar: Migrado Vacio + Nadie = 200 + 100 = 300 (2)
  // menos de 10 min: Chica Uno + Chica Dos = 100 + 4 = 104 (2)
  const f = c.filas;
  ok(c.total === 3242, `el total, a mano: 3242 décimas (${c.total})`);
  // v=314: eran cuatro filas, [conEtiquetas, noTiene, sinBuscar, menos10] = [3/2333, 1/505, 2/300, 2/104]; ahora son
  // cinco y la de en medio es nueva («con etiquetas, ninguna de género»), vacía en este caso.
  ok(igual([f.conGeneros, f.sinGenero, f.noTiene, f.sinBuscar, f.menos10], [{ artistas: 3, decimas: 2333 }, { artistas: 0, decimas: 0 }, { artistas: 1, decimas: 505 }, { artistas: 2, decimas: 300 }, { artistas: 2, decimas: 104 }]), `las cinco filas = la cuenta a mano (${JSON.stringify(f)})`);
  ok(['conGeneros', 'sinGenero', 'noTiene', 'sinBuscar', 'menos10'].reduce((s, k) => s + (f[k]?.decimas ?? NaN), 0) === c.total, 'y suman exactamente el total');
  // T168: por pedir, los que no tienen género ni marca: entra el que Last.fm no conocía y sale el que ya tiene uno de MusicBrainz.
  ok(c.universo === 6 && c.pendientes === 3, `universo 6 y por pedir 3 (Lastfm Vacio, Migrado Vacio, Nadie): ${c.universo}, ${c.pendientes}`);
}

// ── 6. Last.fm ya no está ───────────────────────────────────────────────────
// T168 (v=400): afirmaba que el corte `count >= 5` de Last.fm estaba en una sola función y que `getArtistTopTags` no cambiaba.
// Ya no se le pide nada: ni el corte ni la función existen, y ningún módulo le habla.
console.log('6. Ninguna vista le habla a Last.fm');
{
  const sinComentarios = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const fuentes = readdirSync(join(raiz, 'src/js'), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => [f, sinComentarios(readFileSync(join(raiz, 'src/js', f), 'utf8'))]);
  const hablan = fuentes.filter(([, t]) => /audioscrobbler|lastfmFetch|pedirLastfm|getArtistTopTags|filtrarEtiquetasLastfm/.test(t)).map(([f]) => f);
  ok(fuentes.length > 50 && hablan.length === 0, `en ${fuentes.length} módulos, ninguno (${hablan.join(', ') || 'nadie'})`);
  const ge = fuentes.find(([f]) => f.endsWith('util/generos-escaneo.js'))?.[1] ?? '';
  ok(/esperaTrasFallo/.test(ge) && /FALLOS_PARA_PAUSAR/.test(ge) && !/ESPERAS_MS\s*=/.test(ge) && /from '\.\/mapa-escaneo\.js'/.test(ge), 'las esperas y la pausa salen de mapa-escaneo.js, importadas');
}

// ── 7. Lo que se importa del mapa, sin tocarlo ──────────────────────────────
console.log('7. El texto y la clave del ritmo');
if (tiene(G.claveRitmo) && tiene(G.textoLoQueFalta) && tiene(M.estimarLoQueFalta)) {
  ok(G.claveRitmo('abc') === 'generos_ritmo_v1_abc', `la clave del ritmo lleva el uid (${G.claveRitmo('abc')})`);
  ok(G.NOMBRE_CANDADO === undefined && M.NOMBRE_CANDADO === 'fonoteca-mapa-escaneo', `T168: sin candado propio; es el de #mapa (${M.NOMBRE_CANDADO})`);
  let rt = M.ritmoVacio();
  for (let i = 0; i < 6; i++) { rt = M.sumarPeticion(rt, 200); rt = M.sumarArtista(rt, 1000 + i * 50); }
  const est = M.estimarLoQueFalta({ pendientes: 2000, ritmo: rt });
  const tx = G.textoLoQueFalta(est);
  ok(/^Quedan ~2000 peticiones: entre .+ y .+, según cuántos fallos dé MusicBrainz\.$/.test(tx), `el texto habla de MusicBrainz: «${tx}»`);
}
{
  // El candado de `#mapa` (T168: había otro propio): con otro escaneo en marcha, éste no corre.
  const pedidos = [];
  const locks = { request: async (nombre, op, fn) => { pedidos.push([nombre, op.ifAvailable]); return fn(null); } };
  const r = await M.conCandado(locks, async () => 'corrió');
  ok(G.conCandado === undefined && r.candado === 'ocupado' && r.valor === null && igual(pedidos, [['fonoteca-mapa-escaneo', true]]), `ocupado: no corre, y se pide con ifAvailable (${JSON.stringify(r)} ${JSON.stringify(pedidos)})`);
  const r2 = await M.conCandado({ request: async (n, o, fn) => fn({ name: n }) }, async () => 'corrió');
  ok(r2.candado === 'propio' && r2.valor === 'corrió', 'libre: corre');
  const r3 = await M.conCandado(undefined, async () => 'corrió');
  ok(r3.candado === 'sin-soporte' && r3.valor === 'corrió', 'sin navigator.locks: corre igual');
}

console.log(`\n${fallaron ? 'FALLÓ' : 'OK'} generos-escaneo: ${pasaron} de ${pasaron + fallaron} · ${pasaron + fallaron} asserts`);
if (fallaron) process.exit(1);
