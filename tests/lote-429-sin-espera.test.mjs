// tests/lote-429-sin-espera.test.mjs — el «Guardar» en lote corta al primer 429, sin esperar (v=382, tanda 146)
//
// POR QUÉ ESTA SUITE EXISTE: hasta v=381 el lote «Guardar» de la barra (`wireLoteGuardar`, `features/discover-common.js`)
// llamaba a `guardarLanzamiento(al)` sin opciones, y un 429 pasaba antes por los 5 reintentos de `spotifyFetch` (5 s cada uno):
// ~25 s de espera para terminar cortando igual. Desde v=382 `spotifyFetch` acepta `_max429` (cuántos 429 reintenta, aparte de
// los 5xx y los cortes de red, que siguen con `_maxRetries`), `saveAlbumsToLibrary`/`albumsInLibrary`/`guardarLanzamiento`
// la pasan, y el lote manda `{ _max429: 0 }`. Nadie más la usa: el «Guardar álbum» de una tarjeta sigue con sus 5 reintentos.
//
// Lo que se afirma: con `_max429: 0` un 429 sale UNA vez, sin ningún temporizador de 5 s, con `status` 429 y el texto nuevo; sin
// la opción, los 6 de siempre y el texto de siempre; un 500 se sigue reintentando; el lote entero con un 429 en el PUT del
// segundo; un 500 pasajero en el lote no corta; un 429 en el `contains` corta igual; y la lectura estática de quién usa `_max429`.
//
// 🔴 Todo INVENTADO (el repo es público). `discover-common.js` y `api.js` REALES en Node; el resto lo dobla `dobles/loader-t110.mjs`
// (sin tocar). `fetch` hace de Spotify. `RAIZ_T146` corre la suite contra otra raíz (una copia de 79152ba, para verla en rojo).

import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { readFileSync, readdirSync, statSync } from 'node:fs';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const raiz = process.env.RAIZ_T146 ? resolve(process.env.RAIZ_T146) : REPO;
const SRC = join(raiz, 'src', 'js');
const url = (rel) => pathToFileURL(join(SRC, rel)).href;

const decir = console.log.bind(console);
let pasaron = 0, fallaron = 0;
function ok(cond, nombre) {
  if (cond) { pasaron++; decir(`  ✓ ${nombre}`); }
  else { fallaron++; decir(`  ✗ ${nombre}`); }
}

// ── El navegador de mentira ─────────────────────────────────────────────────────────────────────
const toasts = [];
const ruta = { vigente: true };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const store = () => {
  const claves = new Set();
  return {
    has: (k) => claves.has(k), get size() { return claves.size; }, values: () => [...claves], get synced() { return true; },
    remember() {}, ready: () => Promise.resolve(), toggle() { return false; },
    add(k) { if (!k || claves.has(k)) return false; claves.add(k); return true; },
    renameKey() { return false; },
  };
};
globalThis.__T110 = {
  valores: { 'util/copia-completa.js:CENSO': [] },
  stubs: {
    'ui/toast.js:showToast': (message, type = 'info') => { toasts.push({ message, type }); },
    'ui/components.js:escapeHtml': esc,
    'ui/components.js:confirmModal': () => Promise.resolve(true),
    'util/vigencia-ruta.js:vigilarRuta': () => ({ vigente: () => ruta.vigente, generacion: 1 }),
    'util/hidden-sync.js:createLocalStore': () => store(),
    'util/discover-key.js:cardKey': (al, artista) => `${al?.id}|${artista}`,
  },
};
globalThis.document = { addEventListener() {}, getElementById: () => null, querySelector: () => null, querySelectorAll: () => [], documentElement: {} };
globalThis.window ??= globalThis;
globalThis.requestAnimationFrame = () => 0;
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
// Cada temporizador queda anotado con su espera (así se ve si hubo una de 5 s); acá no esperan de verdad.
const esperas = [];
const setTimeoutReal = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => { esperas.push(ms ?? 0); return setTimeoutReal(fn, 0, ...a); };
console.warn = () => {};
console.error = () => {};
console.info = () => {};

// ── Spotify de mentira ──────────────────────────────────────────────────────────────────────────
// `red.guion[clave]`: lista de respuestas, una por pedido ('200', '429', '500'); la última se repite.
// clave = `PUT <id>` o `GET <id>`. Sin guion: PUT 200 y contains [true].
const red = { guion: {}, pedidas: [], cuenta: {} };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const idDe = (x) => (decodeURIComponent(x.search).match(/spotify:album:([A-Za-z0-9]+)/) || [])[1];
globalThis.fetch = async (u, opciones = {}) => {
  const x = new URL(String(u));
  const metodo = String(opciones.method || 'GET').toUpperCase();
  red.pedidas.push(`${metodo} ${decodeURIComponent(x.pathname.replace(/^\/v1/, '') + x.search)}`);
  if (x.hostname !== 'api.spotify.com') throw new TypeError('doble t146: host no esperado ' + x.hostname);
  const clave = `${metodo} ${idDe(x)}`;
  const n = red.cuenta[clave] = (red.cuenta[clave] || 0) + 1;
  const g = red.guion[clave];
  const modo = g ? g[Math.min(n, g.length) - 1] : '200';
  if (modo === '429') return new Response('', { status: 429 });
  if (modo === '500') return new Response('error inventado t146', { status: 500 });
  if (metodo === 'PUT' && x.pathname === '/v1/me/library') return new Response('', { status: 200 });
  if (metodo === 'GET' && x.pathname === '/v1/me/library/contains') return json([true]);
  return json({ error: { status: 404, message: 'doble t146: ruta sin simular' } }, 404);
};

register('./dobles/loader-t110.mjs', {
  parentURL: pathToFileURL(import.meta.filename),
  data: { reales: ['/js/features/discover-common.js', '/js/api.js'] },
});
const api = await import(url('api.js'));
const dc = await import(url('features/discover-common.js'));
decir(`src bajo prueba: ${SRC}`);

const ID = (n) => `lanzT146Inventado${String(n).padStart(5, '0')}`;
const ARTISTA = 'Artista Inventado T146';
const AL = (n) => ({ id: ID(n), name: `Lanzamiento Inventado T146 ${n}`, total: 9 });
const PUT = (n) => `PUT /me/library?uris=spotify:album:${ID(n)}`;
const GET = (n) => `GET /me/library/contains?uris=spotify:album:${ID(n)}`;
const TEXTO_429 = 'Spotify ha cortado por exceso de peticiones (429).';
const NO_INTENTADO = 'no lo he intentado: Spotify ha cortado por exceso de peticiones (429). Vuelve a probar en un rato';

function reiniciar(guion = {}) {
  red.guion = guion; red.pedidas = []; red.cuenta = {}; esperas.length = 0; toasts.length = 0; ruta.vigente = true;
}
async function tira(fn) { try { await fn(); return null; } catch (e) { return e; } }

// 1) `_max429: 0` → una sola petición, sin la espera de 5 s.
decir('\n1. saveAlbumsToLibrary con _max429: 0 y un 429 persistente');
{
  reiniciar({ [`PUT ${ID(1)}`]: ['429'] });
  const e = await tira(() => api.saveAlbumsToLibrary([ID(1)], { _max429: 0 }));
  ok(red.pedidas.length === 1, `una sola petición (${red.pedidas.length}: ${red.pedidas.join(' , ')})`);
  ok(!esperas.some((ms) => ms >= 5000), `ningún temporizador de 5 s o más (${esperas.join(', ') || 'ninguno'})`);
  ok(e && e.status === 429, `tira con status 429 (${e?.status})`);
  ok(e && e.message === TEXTO_429, `el texto «${TEXTO_429}» («${e?.message}»)`);
}

// 2) Sin la opción, lo de siempre: 6 PUT y el texto de siempre.
decir('\n2. saveAlbumsToLibrary sin opciones y un 429 persistente (conservación)');
{
  reiniciar({ [`PUT ${ID(1)}`]: ['429'] });
  const e = await tira(() => api.saveAlbumsToLibrary([ID(1)]));
  ok(red.pedidas.length === 6, `seis peticiones: el PUT y 5 reintentos (${red.pedidas.length})`);
  ok(esperas.filter((ms) => ms >= 5000).length === 5, `cinco esperas de 5 s (${esperas.join(', ')})`);
  ok(e && e.status === 429 && /Rate limited después de 5 reintentos/.test(e.message), `el texto de siempre («${e?.message}»)`);
}

// 3) `_max429: 0` no toca los 5xx: un 500 y después 200 sale bien.
decir('\n3. _max429: 0 con un 500 y después un 200');
{
  reiniciar({ [`PUT ${ID(1)}`]: ['500', '200'] });
  const e = await tira(() => api.saveAlbumsToLibrary([ID(1)], { _max429: 0 }));
  ok(e === null, `no tira (${e?.message})`);
  ok(red.pedidas.length === 2, `dos peticiones: el 500 se reintentó (${red.pedidas.length})`);
}

// 4) `guardarLanzamiento(al)` sin opciones (la tarjeta): los 6 PUT de siempre.
decir('\n4. guardarLanzamiento(al) sin opciones: el «Guardar álbum» de una tarjeta');
{
  reiniciar({ [`PUT ${ID(1)}`]: ['429'] });
  const e = await tira(() => dc.guardarLanzamiento(AL(1)));
  ok(red.pedidas.length === 6 && red.pedidas.every((p) => p === PUT(1)), `seis PUT, ningún contains (${red.pedidas.length})`);
  ok(e && /Rate limited después de 5 reintentos/.test(e.message), `el texto de siempre («${e?.message}»)`);
}

// ── El lote ─────────────────────────────────────────────────────────────────────────────────────
function crearBarra(prefix) {
  const btn = (s, texto) => ({ id: `${prefix}-${s}`, textContent: texto, disabled: false, onclick: null });
  const botones = [btn('sel-clear', 'Limpiar selección'), btn('sel-guardar', 'Guardar'), btn('sel-hide', 'Ocultar')];
  const caja = { id: `${prefix}-lote-fallos`, hidden: true, innerHTML: '' };
  const porId = new Map([...botones, caja].map((n) => [`#${n.id}`, n]));
  return {
    content: { querySelector: (s) => porId.get(s) || null, querySelectorAll: (s) => (s === `#${prefix}-actionbar button` ? botones : []) },
    guardar: porId.get(`#${prefix}-sel-guardar`), caja,
  };
}
function escenario(n = 3) {
  const conocidos = new Map();
  for (let i = 1; i <= n; i++) conocidos.set(ID(i), { al: AL(i), artistName: ARTISTA });
  const selection = new Set(conocidos.keys());
  const b = crearBarra('newrel');
  dc.wireLoteGuardar(b.content, { prefix: 'newrel', selection, findEntrada: (id) => conocidos.get(id) || null, onFin: () => {} });
  return { ...b, selection };
}
const cajaTexto = (c) => c.innerHTML.replace(/<[^>]+>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ');

decir('\n5. el lote de 3 con un 429 persistente en el PUT del segundo');
{
  reiniciar({ [`PUT ${ID(2)}`]: ['429'] });
  const e = escenario();
  await e.guardar.onclick();
  decir(`    peticiones: ${red.pedidas.join(' , ')}`);
  ok(JSON.stringify(red.pedidas) === JSON.stringify([PUT(1), GET(1), PUT(2)]), 'PUT 1, contains 1, PUT 2 una sola vez y nada del tercero');
  ok(!esperas.some((ms) => ms >= 5000), `ningún temporizador de 5 s o más (${esperas.join(', ') || 'ninguno'})`);
  const t = cajaTexto(e.caja);
  ok(t.includes(TEXTO_429) && t.includes(NO_INTENTADO), `la caja con el 429 del segundo y «no lo he intentado» del tercero («${t.trim()}»)`);
  ok(e.selection.has(ID(2)) && e.selection.has(ID(3)) && !e.selection.has(ID(1)), 'el segundo y el tercero siguen seleccionados');
}

decir('\n6. el lote con un 500 pasajero en el PUT del segundo: guarda los tres');
{
  reiniciar({ [`PUT ${ID(2)}`]: ['500', '200'] });
  const e = escenario();
  await e.guardar.onclick();
  ok(JSON.stringify(red.pedidas) === JSON.stringify([PUT(1), GET(1), PUT(2), PUT(2), GET(2), PUT(3), GET(3)]), `el 500 se reintenta y siguen los demás (${red.pedidas.length})`);
  ok(e.selection.size === 0, `los tres guardados (${e.selection.size} seleccionados)`);
}

decir('\n7. el lote con un 429 en el contains del segundo: corta igual');
{
  reiniciar({ [`GET ${ID(2)}`]: ['429'] });
  const e = escenario();
  await e.guardar.onclick();
  ok(JSON.stringify(red.pedidas) === JSON.stringify([PUT(1), GET(1), PUT(2), GET(2)]), `el contains una sola vez y nada del tercero (${red.pedidas.join(' , ')})`);
  ok(cajaTexto(e.caja).includes(NO_INTENTADO), 'el tercero, «no lo he intentado»');
  ok(!esperas.some((ms) => ms >= 5000), 'ningún temporizador de 5 s o más');
}

// 8) Lectura estática: `_max429` vive solo en api.js y, en discover-common.js, dentro de guardarLanzamiento/wireLoteGuardar.
decir('\n8. quién usa _max429');
{
  const archivos = [];
  const recorrer = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) recorrer(p); else if (p.endsWith('.js')) archivos.push(p); } };
  recorrer(SRC);
  const conLaOpcion = archivos.filter((p) => readFileSync(p, 'utf8').replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '').includes('_max429'))
    .map((p) => p.slice(SRC.length + 1)).sort();
  ok(JSON.stringify(conLaOpcion) === JSON.stringify(['api.js', 'features/discover-common.js']), `solo api.js y discover-common.js (${conLaOpcion.join(', ') || 'ninguno'})`);
  const dcTexto = readFileSync(join(SRC, 'features/discover-common.js'), 'utf8').replace(/\/\/.*$/gm, '');
  const usos = [...dcTexto.matchAll(/_max429/g)].length;
  ok(usos === 1 && /await guardarLanzamiento\(e\.al, \{ _max429: 0 \}\)/.test(dcTexto), `en discover-common.js, un solo uso: el del lote (${usos})`);
}

decir(`\n${pasaron} OK, ${fallaron} fallos`);
process.exit(fallaron ? 1 : 0);
