// `api/deezer.js` (v=399, tanda 167): los parecidos y los temas que `#similar` y `#recs` le pedían a Last.fm.
//
// Artistas INVENTADOS y un `document` de mentira que contesta los `<script>`: nada sale a la red.
//   1. deezerJsonp y los previews;  2. pedirDeezer: errores, cuota y ritmo;  3. buscarArtista;
//   4. getSimilarArtists y getArtistTopTracks;  5. nada se guarda en disco.
// `RAIZ_T167` corre el código de otra copia: contra 971085da (v=398), rojo con asserts.

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const RAIZ = resolve(process.env.RAIZ_T167 || join(dirname(fileURLToPath(import.meta.url)), '..'));
const cargar = (p) => import(pathToFileURL(join(RAIZ, p)).href);
let bien = 0, mal = 0;
function ok(cond, nombre) { console.log(`  ${cond ? '✓' : '✗'} ${nombre}`); cond ? bien++ : mal++; }
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const tira = async (f) => { try { await f(); return null; } catch (e) { return e; } };

// ── El navegador de mentira ──────────────────────────────────────────────────
const escrito = [];
globalThis.localStorage = { getItem: () => null, setItem: (k) => { escrito.push(k); }, removeItem: () => {} };
globalThis.indexedDB = new Proxy({}, { get: (_, k) => { escrito.push(`indexedDB.${String(k)}`); throw new Error('indexedDB prohibida'); } });
globalThis.window = globalThis;
globalThis.fetch = async () => { throw new Error('red prohibida'); };
const scripts = [];
let responder = () => null;    // (url, script) => cuerpo | 'caido' | 'mudo'
globalThis.document = {
  createElement: () => ({ remove() { this.sacado = true; } }),
  body: { appendChild: (s) => {
    s.url = new URL(s.src);
    scripts.push(s);
    const r = responder(s.url, s);
    if (r === 'mudo') return;
    queueMicrotask(() => (r === 'caido' ? s.onerror() : globalThis[s.url.searchParams.get('callback')](r)));
  } },
};

const D = await cargar('src/js/api/deezer.js').catch(() => ({}));
ok(typeof D.crearDeezer === 'function' && typeof D.deezerJsonp === 'function', 'src/js/api/deezer.js existe y exporta crearDeezer y deezerJsonp');
const crear = D.crearDeezer || (() => ({}));

// Un Deezer por tabla, con el reloj inyectado. `rutas`: ruta → cuerpo, Error, o lista de ellos (uno por pedido).
function cliente(rutas) {
  let t = 1000;
  const pedidos = [];
  // Varias esperas a la vez: el tiempo avanza hasta la más próxima, no suma todas.
  const esperas = [];
  const esperar = (ms) => new Promise((res) => {
    esperas.push({ hasta: t + ms, res });
    setImmediate(() => { const e = esperas.sort((a, b) => a.hasta - b.hasta).shift(); t = Math.max(t, e.hasta); e.res(); });
  });
  const c = crear({
    reloj: { ahora: () => t, esperar },
    jsonp: async (ruta, params) => {
      pedidos.push({ ruta, params, t });
      const r = Array.isArray(rutas[ruta]) ? rutas[ruta].shift() : rutas[ruta];
      if (r instanceof Error) throw r;
      return r;
    },
  });
  return { ...c, pedidos };
}
const CUOTA = { error: { type: 'Exception', message: 'Quota limit exceeded', code: 4 } };
const lista = (...data) => ({ data });
const A = (id, name, nb_fan = 1) => ({ id, name, nb_fan });
const BUSCAR = '/search/artist';

console.log('[1] deezerJsonp y los previews');
{
  responder = () => ({ data: [1] });
  const r = await tira(async () => { scripts.r = await D.deezerJsonp('/search', { q: 'Niebla & Cía', limit: 8 }); });
  const s = scripts.at(-1);
  ok(!r && igual(scripts.r, { data: [1] }) && /^https:\/\/api\.deezer\.com\/search\?q=Niebla%20%26%20C%C3%ADa&limit=8&output=jsonp&callback=_dz_cb_\w+$/.test(s?.src), `la dirección de siempre (${s?.src})`);
  ok(s?.sacado && !(s.url.searchParams.get('callback') in globalThis), 'al terminar saca el <script> y su callback');
  responder = () => 'caido';
  ok(/script error/.test((await tira(() => D.deezerJsonp('/search')))?.message), 'un <script> caído tira');
  // Sin respuesta: el tope de 6 s, sin esperarlo de verdad.
  const real = globalThis.setTimeout, topes = [];
  globalThis.setTimeout = (f, ms) => { topes.push(ms); return real(f, 0); };
  responder = () => 'mudo';
  ok(/timeout/.test((await tira(() => D.deezerJsonp('/search')))?.message) && igual(topes, [6000]), `sin respuesta tira, a los 6 s (${topes})`);
  globalThis.setTimeout = real;

  const fuente = readFileSync(join(RAIZ, 'src/js/api/preview-providers.js'), 'utf8');
  ok(!/createElement\('script'\)/.test(fuente) && /deezerJsonp\('\/search'/.test(fuente) && !/pedirDeezer\(/.test(fuente), 'los previews usan ESE JSONP: no quedan dos copias, y no pasan por el ritmo');
  // El ritmo no les toca: con tres pedidos en cola, el del preview sale sin esperar.
  scripts.length = 0;
  responder = (u) => (u.pathname === '/search' ? lista({ title: 'Tema Lunar', preview: 'https://example.invalid/p.mp3', artist: { name: 'Banda Lunar' } }) : lista());
  const cola = [1, 2, 3, 4].map(() => D.pedirDeezer?.('/artist/1/top'));
  const aviso = console.warn; console.warn = () => {};
  const P = await cargar('src/js/api/preview-providers.js');
  const p = await P.getPreview({ name: 'Tema Lunar', artist: 'Banda Lunar' });
  console.warn = aviso;
  const antes = scripts.map((x) => x.url.pathname);
  ok(p?.provider === 'deezer' && antes.includes('/search') && antes.length < 5, `un preview no hace la cola (salieron ${antes.join(', ')})`);
  await Promise.all(cola);
  ok(scripts.length === 5, `y los de la cola salen después (${scripts.length})`);
  escrito.length = 0;   // lo del preview es la caché de siempre, que esta tanda no toca
}

console.log('[2] pedirDeezer');
{
  let c = cliente({ '/x': [CUOTA, lista(7)] });
  const r = await c.pedirDeezer?.('/x').catch((e) => e);
  ok(igual(r, lista(7)) && c.pedidos.length === 2 && c.pedidos[1].t - c.pedidos[0].t >= 5000, `un error 4 espera 5 s y reintenta (${c.pedidos.map((p) => p.t)})`);
  c = cliente({ '/x': [CUOTA, CUOTA, lista(7)] });
  let e = await tira(() => c.pedirDeezer('/x'));
  ok(e?.codigo === 4 && c.pedidos.length === 2, `dos veces 4: tira con su código y no insiste (${e?.codigo}, ${c.pedidos.length})`);
  c = cliente({ '/x': [{ error: { type: 'DataException', message: 'no data', code: 800 } }, lista(7)] });
  e = await tira(() => c.pedirDeezer('/x'));
  ok(e?.codigo === 800 && /no data/.test(e.message) && c.pedidos.length === 1, `otro código tira sin reintentar (${e?.message})`);
  c = cliente({ '/x': [{}, null] });
  ok(/no se entiende/.test((await tira(() => c.pedirDeezer('/x')))?.message) && /no se entiende/.test((await tira(() => c.pedirDeezer('/x')))?.message), 'un cuerpo sin `data[]` tira: no es «no hay»');
  c = cliente({ '/x': lista() });
  await Promise.all([1, 2, 3, 4].map(() => c.pedirDeezer?.('/x')));
  const pasos = c.pedidos.slice(1).map((p, i) => p.t - c.pedidos[i].t);
  ok(pasos.length === 3 && pasos.every((ms) => ms >= 150), `150 ms como mínimo entre comienzos, también a la vez (${pasos})`);
}

console.log('[3] buscarArtista');
{
  let c = cliente({ [BUSCAR]: lista(A(1, 'Otra Banda', 9e6), A(2, 'Banda Lunar', 40), A(3, 'BANDA LUNAR', 900), A(4, 'Banda Lunar Tributo', 5000)) });
  const r = await c.buscarArtista?.('Banda Lunar');
  ok(r?.id === 3, `dos con el mismo nombre: el de más seguidores, y no el primero de la lista (${r?.id})`);
  ok(igual(c.pedidos[0]?.params, { q: 'Banda Lunar', limit: 10 }), 'pide 10');
  await c.buscarArtista?.('banda lunar');
  ok(c.pedidos.length === 1, 'el id se recuerda');
  c = cliente({ [BUSCAR]: lista(A(1, 'Otra Banda'), A(2, null), A(4, 'Banda Lunar Tributo')) });
  ok((await c.buscarArtista?.('Banda Lunar')) === null, 'ninguno igual: null, no el primero');
  c = cliente({ [BUSCAR]: lista(A(5, 'Banda Luna$')) });
  ok((await c.buscarArtista?.('Banda Lunas'))?.id === 5, 'un «$» por una «s» vale');
  for (const [que, fallo] of [['un <script> caído', new Error('deezer script error')], ['sin respuesta', new Error('deezer timeout')], ['un error de Deezer', { error: { code: 500, message: 'x' } }]]) {
    c = cliente({ [BUSCAR]: [fallo, lista(A(6, 'Banda Lunar'))] });
    const e = await tira(() => c.buscarArtista('Banda Lunar'));
    const luego = await c.buscarArtista?.('Banda Lunar').catch(() => null);
    ok(e instanceof Error && !/is not a function/.test(e.message) && luego?.id === 6, `${que}: tira y no se memoiza (después, ${luego?.id})`);
  }
}

console.log('[4] getSimilarArtists y getArtistTopTracks');
{
  const rutas = () => ({
    [BUSCAR]: lista(A(1, 'Banda Lunar')),
    '/artist/1/related': lista(A(10, 'Uno'), A(1, 'Banda Lunar'), A(11, 'Dos'), A(12, 'UNO'), A(13, 'Tres'), A(14, 'banda lunar'), A(15, 'Cuatro')),
    '/artist/1/top': lista({ title: 'Tema 1', artist: { name: 'Otro Dueño' } }, { title: 'Tema 2', artist: { name: 'Banda Lunar' } }),
  });
  let c = cliente(rutas());
  const s = await c.getSimilarArtists?.('Banda Lunar', 3);
  ok(igual(s, [{ name: 'Uno', id: 10, puesto: 1 }, { name: 'Dos', id: 11, puesto: 2 }, { name: 'Tres', id: 13, puesto: 3 }]), `en su orden, sin el propio ni repetidos, y hasta el límite (${JSON.stringify(s)})`);
  const t = await c.getArtistTopTracks?.('Banda Lunar', 30);
  ok(igual(t, [{ name: 'Tema 1', artist: 'Banda Lunar' }, { name: 'Tema 2', artist: 'Banda Lunar' }]), `los temas, con el nombre pedido (${JSON.stringify(t)})`);
  ok(igual(c.pedidos.map((p) => p.ruta), [BUSCAR, '/artist/1/related', '/artist/1/top']), 'una sola búsqueda para las dos cosas');
  c = cliente(rutas());
  await c.getArtistTopTracks?.('Banda Lunar', 5, 1);
  ok(igual(c.pedidos.map((p) => p.ruta), ['/artist/1/top']), 'con `id`, no busca');
  c = cliente({ [BUSCAR]: lista() });
  ok(igual([await c.getSimilarArtists?.('Nadie'), await c.getArtistTopTracks?.('Nadie')], [[], []]) && c.pedidos.length === 1, 'si Deezer no lo tiene, las dos dan [] con un solo pedido');
}

console.log('[5] nada va a disco');
{
  ok(existsSync(join(RAIZ, 'src/js/api/deezer.js')) && escrito.length === 0, `ni localStorage ni IndexedDB (${escrito.join(', ') || 'nada'})`);
}

console.log(`${bien} asserts OK · ${mal} fallos`);
process.exit(mal ? 1 : 0);
