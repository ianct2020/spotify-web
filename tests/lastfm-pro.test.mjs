// Sin Last.fm (v=399, tanda 167; v=400, tanda 168).
//
// Desde el 1/12/2026 Last.fm pide una cuenta Pro y contesta 403 con `{"error": 33}`. En v=399 cinco vistas todavía le preguntaban y
// este test afirmaba que con el 33 paraban, no decían «Listo» y nombraban la salida. T168: ya no le pregunta ninguna. Cada assert
// pasó a su equivalente: 0 pedidos a Last.fm, y lo mismo cuando el que no contesta es MusicBrainz o Deezer.
//
// Las vistas y `util/generos-mb-red.js` REALES con `dobles/loader-t167.mjs`, y un `fetch` de mentira. Datos INVENTADOS.
//   1. `#genre`, «Analizar»: lo que cuenta, «Parar», salir y el candado ocupado;
//   2. `#recs`, «Agrupar por estilo», con MusicBrainz caído;  3. `#rabbit`, con Deezer bien y caído;  4. lectura estática.
// `RAIZ_T167` corre el código de otra copia.

import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

register('./dobles/loader-t167.mjs', pathToFileURL(import.meta.filename));
const RAIZ = resolve(process.env.RAIZ_T167 || join(dirname(fileURLToPath(import.meta.url)), '..'));
const cargar = (p) => import(pathToFileURL(join(RAIZ, p)).href);
const leer = (p) => readFileSync(join(RAIZ, p), 'utf8');
let bien = 0, mal = 0;
function ok(cond, nombre) { console.log(`  ${cond ? '✓' : '✗'} ${nombre}`); cond ? bien++ : mal++; }
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plano = (h) => String(h).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

console.warn = () => {};
const ls = new Map();
globalThis.localStorage = { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => { ls.set(k, String(v)); }, removeItem: (k) => { ls.delete(k); } };
const setTimeoutReal = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...r) => setTimeoutReal(f, 0, ...r);
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true });
const elementos = new Map();
const elemento = (id) => {
  if (!elementos.has(id)) elementos.set(id, { id, innerHTML: '', textContent: '', value: '', style: {}, dataset: {}, disabled: false, focus() {}, addEventListener() {}, querySelector: () => ({ textContent: '' }), querySelectorAll: () => [] });
  return elementos.get(id);
};
globalThis.document = { getElementById: elemento, querySelector: () => null, querySelectorAll: () => [], addEventListener() {}, body: {} };

// ── La red de mentira: MusicBrainz contesta `contesta(nombre, tipo)`; Last.fm, siempre el 33 ─────
const pedidos = [], aLastfm = [];
let contesta = () => 503;
globalThis.fetch = async (u) => {
  const url = new URL(u);
  if (url.hostname !== 'musicbrainz.org') { aLastfm.push(String(u)); return new Response(JSON.stringify({ error: 33 }), { status: 403 }); }
  const q = url.searchParams.get('query'), nombre = q.match(/artist:"([^"]*)"/)[1], tipo = url.pathname.includes('recording') ? 'grabacion' : 'artista';
  pedidos.push(`${tipo} ${nombre}`);
  const r = await contesta(nombre, tipo);
  return typeof r === 'number' ? new Response('<html>saturado</html>', { status: r }) : new Response(JSON.stringify(r));
};
const uno = (n, tag, id = 'a') => ({ id, name: n, tags: tag ? [{ name: tag, count: 1 }] : [] });
const UID = 'uid-inventado-t132';   // el de `getCurrentUserId` de t132-doble
const kv = new Map();
globalThis.__IDB_GENEROS = { kv, escrituras: [] };
const GA = await cargar('src/js/util/generos-artista.js');
const guardado = (uid, n, tag) => kv.set(GA.claveGeneros(uid, n.toLowerCase()), { uid, nombre: n.toLowerCase(), fuentes: { migrado: null, lastfm: { tags: [{ name: tag, count: 100 }], fecha: 1, artista: n }, musicbrainz: null, statsfm: null } });
for (const n of ['Rec Uno', 'Rec Dos', 'Rec Tres']) guardado(UID, n, 'niebla pop');
const foto = JSON.stringify([...kv]);
const ponerLocks = (locks) => Object.defineProperty(globalThis, 'navigator', { value: locks ? { locks } : {}, configurable: true, writable: true });

console.log('[1] #genre, «Analizar»');
{
  const nombres = ['Gen Uno', 'Gen Dos', 'Gen Tres', 'Gen Cuatro', 'Gen Cinco'];
  globalThis.__T86 = { me: UID, likes: nombres.map((n, i) => ({ track: { uri: `spotify:track:inventado${i}`, name: 'Tema Inventado', artists: [{ name: n }] } })), llamadas: [], etiquetas: 0 };
  const G = await cargar('src/js/features/by-genre.js');
  const L = await cargar('src/js/api/lastfm.js');
  let salir;
  const analizar = async () => {
    for (const k of [...kv.keys()]) if (k.includes('gen ')) kv.delete(k);
    await L.cargarEtiquetas('otro-uid'); await L.cargarEtiquetas(UID);
    elementos.clear();
    elemento('genre-statsfm-btn').textContent = 'Conectar Stats.fm';
    salir = G.render(elemento('contenedor'));
    for (let i = 0; i < 20 && !elemento('genre-begin-btn').onclick; i++) await new Promise((r) => setTimeoutReal(r, 1));
    await elemento('genre-begin-btn').onclick();
    pedidos.length = 0;
    await elemento('genre-fetch-btn').onclick();
    return plano(elemento('genre-progress-card').innerHTML);
  };
  const guardados = () => [...kv.keys()].filter((k) => k.includes('gen ')).length;
  contesta = () => 503;
  let texto = await analizar();
  ok(pedidos.length === 8 && guardados() === 0, `con MusicBrainz caído: 8 intentos, 0 guardados (${pedidos.length}, ${guardados()})`);
  ok(!/Listo/.test(texto) && /^MusicBrainz no contesta ahora; lo que ya se ha buscado queda guardado\./.test(texto) && /5 sin contestar\./.test(texto), `no dice «Listo» y cuenta los que faltan: «${texto}»`);

  contesta = (n, tipo) => (tipo === 'grabacion' ? { recordings: [] } : n === 'Gen Uno' ? { artists: [uno(n, 'vals')] } : n === 'Gen Dos' ? { artists: [uno(n)] }
    : n === 'Gen Tres' ? { artists: [uno(n, 'x', 'a'), uno(n, 'y', 'b')] } : n === 'Gen Cuatro' ? 400 : { artists: [] });
  texto = await analizar();
  ok(texto === 'Búsqueda terminada, con artistas sin contestar. 1 con género, 2 sin género en MusicBrainz, 1 con varios artistas del mismo nombre y 1 sin contestar.', `cada cosa por separado: «${texto}»`);
  ok(pedidos.includes('grabacion Gen Tres'), 'el tema para desempatar sale de tus me gusta');

  contesta = (n) => ({ artists: [uno(n, 'vals')] });
  texto = await analizar();
  ok(texto === 'Listo. 5 con género, 0 sin género en MusicBrainz, 0 con varios artistas del mismo nombre y 0 sin contestar.' && pedidos.length === 5, `si contestó por todos, «Listo»: «${texto}»`);

  contesta = (n) => { if (n === 'Gen Dos') elemento('genre-stop-btn').onclick(); return { artists: [uno(n, 'vals')] }; };
  texto = await analizar();
  ok(/^Búsqueda parada/.test(texto) && pedidos.length === 2, `«Parar» corta (${pedidos.length} pedidos: «${texto}»)`);
  contesta = (n) => { if (n === 'Gen Dos') salir(); return { artists: [uno(n, 'vals')] }; };
  await analizar();
  ok(pedidos.length === 2, `y salir de la vista también (${pedidos.length})`);
  ponerLocks({ request: async (n, o, fn) => fn(null) });
  texto = await analizar();
  ok(pedidos.length === 0 && /^Ya hay una búsqueda de países o de géneros en marcha en otra pestaña\./.test(texto), `con el candado ocupado no pide nada: «${texto}»`);
  ponerLocks(null);
}

console.log('[2] #recs, «Agrupar por estilo», con MusicBrainz caído');
{
  const nombres = ['Rec Uno', 'Rec Dos', 'Rec Tres', 'Rec Cuatro', 'Rec Cinco'];
  globalThis.__T132 = { llamadas: [], likes: [], similares: nombres.map((name, i) => ({ name, id: i + 1, puesto: i + 1, match: 1 - i / 10 })) };
  const R = await cargar('src/js/features/recommendations.js');
  const agrupar = async () => {
    elementos.clear();
    R.render(elemento('contenedor'));
    await elemento('recs-run-btn').onclick?.();
    pedidos.length = 0;
    await elemento('recs-estilo-btn').onclick?.();
    return elemento('recs-panel').innerHTML;
  };
  contesta = () => 503;
  let html = await agrupar();
  const estilos = [...html.matchAll(/data-estilo="([^"]+)" aria-pressed="[^"]*">[^<]*<span class="recs-estilo-cuenta">(\d+)</g)].map((m) => [m[1], +m[2]]);
  ok(igual(estilos, [['niebla pop', 3]]), `agrupa con lo guardado (${JSON.stringify(estilos)})`);
  ok(/MusicBrainz no ha contestado por todos/.test(plano(html)) && /2 sin estilo: 2 sin buscar\./.test(plano(html)) && !/paraste/i.test(html), 'lo dice, y los que faltan son «sin buscar», sin decir que paraste');
  ok(foto === JSON.stringify([...kv].slice(0, 3)), 'lo que ya estaba guardado queda byte a byte igual');
  globalThis.__T132.similares = nombres.slice(3).map((name, i) => ({ name, id: i + 1, puesto: i + 1, match: 1 }));
  html = await agrupar();
  ok(plano(html).includes('Con las etiquetas que ya tienes guardadas no sale ningún estilo.'), 'si no sale ningún estilo, lo dice sin afirmar que no comparten ninguno');
}

console.log('[3] #rabbit');
{
  const mios = { 'Rec Uno': 300, 'Rec Dos': 200, 'Rec Tres': 100 };
  Object.assign(globalThis.__T132, {
    historial: { totals: Object.fromEntries(Object.entries(mios).map(([n, m]) => [n, [1, m, 2021, 2025, [], '2021-01-01']])), artists: {} },
    similares: (n) => [{ name: `Nuevo de ${n}`, id: 1, puesto: 1 }, { name: 'Rec Tres', id: 2, puesto: 2 }],
  });
  const H = await cargar('src/js/features/rabbit-hole.js');
  const explorar = async (texto) => {
    elementos.clear();
    await H.render(elemento('contenedor'));
    elemento('rabbit-tag-input').value = texto;
    pedidos.length = 0;
    elemento('rabbit-go-btn').onclick();
    for (let i = 0; i < 50 && /spinner/.test(elemento('rabbit-panel').innerHTML); i++) await new Promise((r) => setTimeoutReal(r, 1));
    return plano(elemento('rabbit-panel').innerHTML);
  };
  let t = await explorar('niebla pop');
  ok(/Parecidos a tus artistas de niebla pop/.test(t) && /Nuevo de Rec Uno/.test(t) && !/(?<!de )Rec Tres Parecido/.test(t) && pedidos.length === 0, `los parecidos que no están en tu historial («${t.slice(0, 120)}»)`);
  t = await explorar('vals');
  ok(t === 'No tienes artistas de «vals» en tu historial.', `uno que no tienes: «${t}»`);
  globalThis.__T132.similares = () => { throw new Error('deezer timeout'); };
  t = await explorar('niebla pop');
  ok(/^Deezer no ha contestado\. Vuelve a intentarlo\./.test(t) && /deezer timeout/.test(t) && !/no tiene|ningún/i.test(t), `Deezer caído: se dice, con el error crudo, y nunca «no hay» («${t}»)`);
}

console.log('[4] nadie le pregunta a Last.fm');
{
  ok(aLastfm.length === 0, `en todo lo de arriba, 0 pedidos fuera de MusicBrainz (${aLastfm.join(' ')})`);
  const vistas = ['by-genre', 'dashboard', 'generos', 'rabbit-hole', 'recommendations'];
  const nombran = vistas.filter((f) => /TEXTO_PRO|CODIGO_PRO|pide una cuenta Pro|API key de Last\.fm|getArtistTopTags/.test(leer(`src/js/features/${f}.js`)));
  ok(!nombran.length && !/fetch\(|API_KEY|TEXTO_PRO/.test(leer('src/js/api/lastfm.js')), `ni la frase del 33, ni la clave, ni el ⚙ (${nombran.join(', ') || 'ninguna'})`);
}

console.log(`${bien} asserts OK · ${mal} fallos`);
process.exit(mal ? 1 : 0);
