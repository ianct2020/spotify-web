// tests/guardar-lote.test.mjs — «Guardar» en la barra de selección de descubrir (v=379, tanda 142)
//
// POR QUÉ ESTA SUITE EXISTE: hasta v=378, para guardar varios lanzamientos de `#new-releases` o `#discover-artists` había que
// ir tarjeta por tarjeta. Desde v=379 la barra de selección tiene «Guardar»: `wireLoteGuardar()` (`features/discover-common.js`)
// guarda los marcados de a uno, con `guardarLanzamiento()` de siempre, después de una confirmación, y se para en el primer 429.
//
// Lo que se afirma: la confirmación (y que «Cancelar» no pide nada), las peticiones exactas y en orden, la selección al
// terminar, la caja de fallos, los toasts, el tope de 50, el doble clic, la ruta que deja de estar vigente, que las funciones
// de siempre no cambiaron (sha256 de su texto contra 838d963) y que las dos vistas tienen el botón y llaman a la función.
//
// ⚠️ El 429: desde v=382 (tanda 146) el lote llama a `guardarLanzamiento(al, { _max429: 0 })`, así que un 429 NO se
// reintenta: el caso 4 simula un 429 persistente en el PUT del segundo y afirma UN PUT y nada más después. (Hasta v=381
// eran el PUT + los 5 reintentos de `spotifyFetch`, ~25 s.) Lo que espera de verdad lo mide `lote-429-sin-espera.test.mjs`.
//
// 🔴 Todo INVENTADO (el repo es público). `discover-common.js` y `api.js` REALES en Node; el resto de `src/js/` lo dobla
// `dobles/loader-t110.mjs` (sin tocar). `fetch` hace de Spotify. `RAIZ_T142` corre la suite contra otra raíz (una copia de
// 838d963, para verla en rojo); el `git show` de la conservación sale siempre del repo de este archivo.

import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const raiz = process.env.RAIZ_T142 ? resolve(process.env.RAIZ_T142) : REPO;
const SRC = join(raiz, 'src', 'js');
const url = (rel) => pathToFileURL(join(SRC, rel)).href;
const BASE = '838d963';

const decir = console.log.bind(console);
let pasaron = 0, fallaron = 0;
function ok(cond, nombre) {
  if (cond) { pasaron++; decir(`  ✓ ${nombre}`); }
  else { fallaron++; decir(`  ✗ ${nombre}`); }
}

// ── El navegador de mentira ─────────────────────────────────────────────────────────────────────
const toasts = [];
const confirmaciones = [];
const resueltos = [];
const ruta = { vigente: true };
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const red = { put: {}, contains: {}, pedidas: [], confirmar: true, alPedir: null };
const store = () => {
  const claves = new Set();
  return {
    has: (k) => claves.has(k), get size() { return claves.size; }, values: () => [...claves], get synced() { return true; },
    remember() {}, ready: () => Promise.resolve(), toggle() { return false; },
    // Registra CADA llamada (el store vive entre casos: lo de un caso anterior ya está adentro).
    add(k) { resueltos.push(k); if (!k || claves.has(k)) return false; claves.add(k); return true; },
    renameKey() { return false; },
  };
};
globalThis.__T110 = {
  valores: { 'util/copia-completa.js:CENSO': [] },
  stubs: {
    'ui/toast.js:showToast': (message, type = 'info') => { toasts.push({ message, type }); },
    'ui/components.js:escapeHtml': esc,
    'ui/components.js:confirmModal': (title, message, confirmText) => { confirmaciones.push({ title, message, confirmText }); return Promise.resolve(red.confirmar); },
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
// Los reintentos de `spotifyFetch` (429, 500 y cortes) duermen con `setTimeout`: acá no esperan de verdad.
const setTimeoutReal = globalThis.setTimeout;
globalThis.setTimeout = (fn, _ms, ...a) => setTimeoutReal(fn, 0, ...a);
console.warn = () => {};
console.error = () => {};
console.info = () => {};

// ── Spotify de mentira ──────────────────────────────────────────────────────────────────────────
// `red.put[id]`: '200' (por defecto) | '403' | '429' (siempre) | '500' (siempre). `red.contains[id]`: '[true]' (por defecto) | '[false]'.
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
const idDe = (x) => (decodeURIComponent(x.search).match(/spotify:album:([A-Za-z0-9]+)/) || [])[1];
globalThis.fetch = async (u, opciones = {}) => {
  const x = new URL(String(u));
  const metodo = String(opciones.method || 'GET').toUpperCase();
  const rutaPedida = decodeURIComponent(x.pathname.replace(/^\/v1/, '') + x.search);
  red.pedidas.push(`${metodo} ${rutaPedida}`);
  if (x.hostname !== 'api.spotify.com') throw new TypeError('doble t142: host no esperado ' + x.hostname);
  const id = idDe(x);
  let r;
  if (metodo === 'PUT' && x.pathname === '/v1/me/library') {
    const modo = red.put[id] || '200';
    if (modo === '403') r = json({ error: { status: 403, message: 'Forbidden (inventado t142)' } }, 403);
    else if (modo === '429') r = new Response('', { status: 429 });
    else if (modo === '500') r = new Response('error inventado t142', { status: 500 });
    else r = new Response('', { status: 200 });
  } else if (metodo === 'GET' && x.pathname === '/v1/me/library/contains') {
    r = json(JSON.parse(red.contains[id] || '[true]'));
  } else {
    r = json({ error: { status: 404, message: `doble t142: ruta sin simular (${metodo} ${rutaPedida})` } }, 404);
  }
  red.alPedir?.(metodo, id);
  return r;
};

register('./dobles/loader-t110.mjs', {
  parentURL: pathToFileURL(import.meta.filename),
  data: { reales: ['/js/features/discover-common.js', '/js/api.js'] },
});
const dc = await import(url('features/discover-common.js'));
decir(`src bajo prueba: ${SRC}`);
const W = typeof dc.wireLoteGuardar === 'function' ? dc.wireLoteGuardar : null;
ok(!!W, 'discover-common.js exporta wireLoteGuardar');
ok(dc.GUARDAR_LOTE_MAX === 50, `GUARDAR_LOTE_MAX = 50, exportada (${dc.GUARDAR_LOTE_MAX})`);

// ── La barra de mentira: registra cada escritura en sus nodos ───────────────────────────────────
function crearBarra(prefix) {
  const escrituras = [];
  const vigilar = (o) => new Proxy(o, { set(t, k, v) { escrituras.push(`${t.id}.${String(k)}`); t[k] = v; return true; } });
  const btn = (s, texto) => vigilar({ id: `${prefix}-${s}`, textContent: texto, disabled: false, onclick: null });
  const botones = [btn('sel-clear', 'Limpiar selección'), btn('sel-addpl', 'Añadir a playlist…'), btn('sel-playlist', 'Crear playlist con lo seleccionado'),
    btn('sel-guardar', 'Guardar'), btn('sel-hide', 'Ocultar')];
  const caja = vigilar({ id: `${prefix}-lote-fallos`, hidden: true, innerHTML: '' });
  const porId = new Map([...botones, caja].map((n) => [`#${n.id}`, n]));
  const content = {
    querySelector: (s) => porId.get(s) || null,
    querySelectorAll: (s) => (s === `#${prefix}-actionbar button` ? botones : []),
  };
  return { content, botones, guardar: porId.get(`#${prefix}-sel-guardar`), caja, escrituras };
}

const ID = (n) => `lanzT142Inventado${String(n).padStart(5, '0')}`;   // 22 caracteres, como los de verdad
const ARTISTA = 'Artista Inventado T142';
const AL = (n) => ({ id: ID(n), name: `Lanzamiento Inventado ${n}`, total: 9 });
const PUT = (n) => `PUT /me/library?uris=spotify:album:${ID(n)}`;
const GET = (n) => `GET /me/library/contains?uris=spotify:album:${ID(n)}`;
const TEXTO_NO_APARECE = (n) => `Spotify ha aceptado guardar «${n}», pero todavía no aparece en tu biblioteca de álbumes. Compruébalo en Spotify antes de volver a intentarlo.`;
const NO_INTENTADO = 'no lo he intentado: Spotify ha cortado por exceso de peticiones (429). Vuelve a probar en un rato';

/** Arma un escenario: los lanzamientos 1..n conocidos (más `perdidos`), la selección en ese orden y el botón cableado. */
function escenario({ n = 3, perdidos = [], prefix = 'newrel' } = {}) {
  const conocidos = new Map();
  for (let i = 1; i <= n; i++) conocidos.set(ID(i), { al: AL(i), artistName: ARTISTA });
  const selection = new Set([...conocidos.keys(), ...perdidos]);
  const barra = crearBarra(prefix);
  let fines = 0;
  W(barra.content, { prefix, selection, findEntrada: (id) => conocidos.get(id) || null, onFin: () => { fines++; } });
  barra.escrituras.length = 0;   // el `onclick` que cablea W no cuenta: se mira lo que pasa al apretar
  return { ...barra, selection, fines: () => fines };
}
function reiniciar({ put = {}, contains = {}, confirmar = true } = {}) {
  red.put = put; red.contains = contains; red.pedidas = []; red.confirmar = confirmar; red.alPedir = null;
  toasts.length = 0; confirmaciones.length = 0; resueltos.length = 0; ruta.vigente = true;
}
const verToasts = () => toasts.map((t) => `[${t.type}] ${t.message}`).join(' || ') || '(ninguno)';
const sin = (nombre) => ok(false, `${nombre}: no existe wireLoteGuardar`);

// 1) Tres seleccionados, todo bien.
decir('\n1. tres seleccionados, todo bien');
if (!W) sin('1'); else {
  reiniciar();
  const e = escenario();
  let alPrimerPut = null;
  red.alPedir = (m) => { if (m === 'PUT' && !alPrimerPut) alPrimerPut = { deshabilitados: e.botones.every((b) => b.disabled), texto: e.guardar.textContent }; };
  await e.guardar.onclick();
  decir(`    peticiones: ${red.pedidas.join(' , ')}`);
  ok(confirmaciones.length === 1, 'una confirmación');
  const c = confirmaciones[0] || {};
  ok(c.title === 'Guardar en tu biblioteca' && c.confirmText === 'Guardar', `título «Guardar en tu biblioteca» y botón «Guardar» (${c.title} / ${c.confirmText})`);
  ok(c.message === 'Vas a guardar 3 lanzamientos en tu biblioteca de Spotify. Son 6 peticiones, de una en una.', `el mensaje con «3 lanzamientos» y «6 peticiones» («${c.message}»)`);
  const esperadas = [PUT(1), GET(1), PUT(2), GET(2), PUT(3), GET(3)];
  ok(JSON.stringify(red.pedidas) === JSON.stringify(esperadas), 'exactamente 3 PUT y 3 contains, en orden, de a uno');
  ok(e.selection.size === 0, `los tres salen de la selección (${e.selection.size})`);
  ok(JSON.stringify(resueltos) === JSON.stringify([1, 2, 3].map((i) => `${ID(i)}|${ARTISTA}`)), `markAlbumResolved para los tres (${resueltos.length})`);
  ok(toasts.length === 1 && toasts[0].type === 'success' && toasts[0].message === '3 guardados en tu biblioteca.', `un toast success «3 guardados en tu biblioteca.» (${verToasts()})`);
  ok(e.caja.hidden === true && e.caja.innerHTML === '', 'la caja de fallos vacía y escondida');
  ok(e.fines() === 1, `onFin una vez (${e.fines()})`);
  ok(alPrimerPut?.deshabilitados === true, 'durante el lote, todos los botones de la barra deshabilitados');
  ok(alPrimerPut?.texto === 'Guardando 1/3…', `durante el lote, el botón dice «Guardando 1/3…» («${alPrimerPut?.texto}»)`);
  ok(e.botones.every((b) => !b.disabled) && e.guardar.textContent === 'Guardar', 'al terminar, los botones habilitados y «Guardar» otra vez');
}
{
  decir('\n1b. uno solo: el singular');
  if (!W) sin('1b'); else {
    reiniciar();
    const e = escenario({ n: 1 });
    await e.guardar.onclick();
    ok(confirmaciones[0]?.message === 'Vas a guardar 1 lanzamiento en tu biblioteca de Spotify. Son 2 peticiones, de una en una.', `singular («${confirmaciones[0]?.message}»)`);
    ok(toasts.length === 1 && toasts[0].message === '1 guardado en tu biblioteca.', `«1 guardado en tu biblioteca.» (${verToasts()})`);
  }
}

// 2) «Cancelar».
decir('\n2. «Cancelar»');
if (!W) sin('2'); else {
  reiniciar({ confirmar: false });
  const e = escenario();
  const antes = [...e.selection];
  await e.guardar.onclick();
  ok(confirmaciones.length === 1, 'se preguntó');
  ok(red.pedidas.length === 0, `0 peticiones (${red.pedidas.length})`);
  ok(JSON.stringify([...e.selection]) === JSON.stringify(antes), 'la selección igual');
  ok(toasts.length === 0, `ningún toast (${verToasts()})`);
  ok(e.escrituras.length === 0 && e.fines() === 0, `nada cambia en la barra (${e.escrituras.join(' ') || 'nada'}) y no hay onFin`);
}

// 3) El segundo con contains [false].
decir('\n3. el segundo con contains [false]');
if (!W) sin('3'); else {
  reiniciar({ contains: { [ID(2)]: '[false]' } });
  const e = escenario();
  await e.guardar.onclick();
  ok(JSON.stringify(red.pedidas) === JSON.stringify([PUT(1), GET(1), PUT(2), GET(2), PUT(3), GET(3)]), `se sigue con el tercero (${red.pedidas.length} peticiones)`);
  ok(JSON.stringify([...e.selection]) === JSON.stringify([ID(2)]), `el segundo sigue seleccionado, y solo él ([${[...e.selection].join(' ')}])`);
  ok(resueltos.length === 2 && !resueltos.includes(`${ID(2)}|${ARTISTA}`), 'el primero y el tercero, resueltos; el segundo no');
  ok(e.caja.hidden === false && e.caja.innerHTML.includes(esc(TEXTO_NO_APARECE(AL(2).name))) && e.caja.innerHTML.includes(AL(2).name), 'la caja lo nombra con el texto de guardarLanzamiento');
  ok(/class="disco-lote-fallos-titulo"/.test(e.caja.innerHTML) && /<ul><li>/.test(e.caja.innerHTML), 'con la estructura de wireLoteOcultos (título y <ul>)');
  ok(toasts.length === 2 && toasts[0].type === 'success' && toasts[0].message === '2 guardados en tu biblioteca.', `toast de resumen (2) (${verToasts()})`);
  ok(toasts[1]?.type === 'warning' && toasts[1].message === '1 de 3 no se ha podido guardar. Siguen seleccionados y el motivo está en la barra.', `y el de advertencia (1 de 3) (${verToasts()})`);
  ok(e.fines() === 1, 'onFin una vez');
}

// 4) El segundo con un 429 en el PUT.
decir('\n4. el segundo con un 429 (persistente) en el PUT');
if (!W) sin('4'); else {
  reiniciar({ put: { [ID(2)]: '429' } });
  const e = escenario();
  await e.guardar.onclick();
  decir(`    peticiones: ${red.pedidas.join(' , ')}`);
  const i2 = red.pedidas.indexOf(PUT(2));
  const despues = red.pedidas.slice(i2);
  ok(JSON.stringify(red.pedidas.slice(0, 2)) === JSON.stringify([PUT(1), GET(1)]), '1 guardado antes (PUT + contains del primero)');
  ok(i2 === 2 && despues.length === 1 && despues.every((p) => p === PUT(2)),
    `el PUT del segundo, UNA vez: el lote no reintenta el 429 (T146; hasta v=381, 6) (${despues.length})`);
  ok(!red.pedidas.some((p) => p.includes(ID(3))), '0 peticiones después del 429 que llega al lote: nada del tercero');
  ok(JSON.stringify([...e.selection]) === JSON.stringify([ID(2), ID(3)]), `el segundo y el tercero siguen seleccionados ([${[...e.selection].join(' ')}])`);
  ok(e.caja.innerHTML.includes(`${AL(2).name}</strong> · ${ARTISTA} — Spotify ha cortado por exceso de peticiones (429).`), 'el segundo, con su error (el 429 sin reintentos, T146)');
  ok(e.caja.innerHTML.includes(`${AL(3).name}</strong> · ${ARTISTA} — ${NO_INTENTADO}`), 'el tercero, con «no lo he intentado: …(429)…»');
  ok(toasts.length === 2 && toasts[0].message === '1 guardado en tu biblioteca.' && toasts[1].message.startsWith('2 de 3 no se han podido guardar.'), `toasts (${verToasts()})`);
}
{
  decir('\n4b. el segundo con 403 y 500 agotado: se sigue');
  if (!W) sin('4b'); else {
    reiniciar({ put: { [ID(2)]: '403', [ID(3)]: '500' } });
    const e = escenario({ n: 4 });
    await e.guardar.onclick();
    ok(red.pedidas.filter((p) => p === PUT(4)).length === 1 && red.pedidas.includes(GET(4)), 'con 403 y 500 (de un lanzamiento) se sigue hasta el cuarto');
    ok(JSON.stringify([...e.selection]) === JSON.stringify([ID(2), ID(3)]), `el 403 y el 500 siguen seleccionados ([${[...e.selection].join(' ')}])`);
    ok(/Spotify 403/.test(e.caja.innerHTML) && /Spotify 500/.test(e.caja.innerHTML) && !e.caja.innerHTML.includes(NO_INTENTADO), 'cada uno con su mensaje, sin «no lo he intentado»');
  }
}

// 5) Un id que findEntrada no encuentra.
decir('\n5. un id que findEntrada no encuentra');
if (!W) sin('5'); else {
  const PERDIDO = 'perdidoT142Inventado01';
  reiniciar();
  const e = escenario({ n: 2, perdidos: [PERDIDO] });
  await e.guardar.onclick();
  ok(!red.pedidas.some((p) => p.includes(PERDIDO)), 'no se pide nada por él');
  ok(confirmaciones[0]?.message.startsWith('Vas a guardar 2 lanzamientos'), 'la confirmación cuenta solo los que se van a pedir');
  ok(e.caja.innerHTML.includes(`${PERDIDO}</strong> — ya no está en la discografía escaneada`), 'va a la caja con el motivo de wireLoteOcultos');
  ok(JSON.stringify([...e.selection]) === JSON.stringify([PERDIDO]), 'y sigue seleccionado');
  ok(toasts[1]?.message === '1 de 3 no se ha podido guardar. Siguen seleccionados y el motivo está en la barra.', `advertencia 1 de 3 (${verToasts()})`);
}

// 6) 60 seleccionados: el tope de 50.
decir('\n6. 60 seleccionados');
if (!W) sin('6'); else {
  reiniciar();
  const e = escenario({ n: 60 });
  await e.guardar.onclick();
  ok(confirmaciones[0]?.message === 'Vas a guardar 50 lanzamientos en tu biblioteca de Spotify. Son 100 peticiones, de una en una. Los otros 10 siguen seleccionados para otra vez.',
    `la confirmación con el tope («${confirmaciones[0]?.message}»)`);
  ok(red.pedidas.length === 100 && red.pedidas.filter((p) => p.startsWith('PUT')).length === 50, `se guardan 50 (${red.pedidas.length} peticiones)`);
  ok(red.pedidas[98] === PUT(50) && !red.pedidas.some((p) => p.includes(ID(51))), 'los primeros 50 en el orden de la selección');
  const quedan = [...e.selection];
  ok(quedan.length === 10 && quedan.every((id, k) => id === ID(51 + k)), `quedan los 10 de después, seleccionados y sin tocar (${quedan.length})`);
  ok(toasts.length === 1 && toasts[0].message === '50 guardados en tu biblioteca.', `un toast de resumen, sin advertencia (${verToasts()})`);
}

// 7) Dos clics seguidos.
decir('\n7. dos clics seguidos');
if (!W) sin('7'); else {
  reiniciar();
  const e = escenario();
  const a = e.guardar.onclick();
  const b = e.guardar.onclick();
  await Promise.all([a, b]);
  ok(confirmaciones.length === 1, `una confirmación (${confirmaciones.length})`);
  ok(red.pedidas.length === 6, `las peticiones de UN lote (${red.pedidas.length})`);
  ok(toasts.length === 1, `un toast (${verToasts()})`);
}

// 8) La ruta deja de estar vigente después del primero.
decir('\n8. la ruta deja de estar vigente después del primero');
if (!W) sin('8'); else {
  reiniciar();
  const e = escenario();
  let marca = -1;
  red.alPedir = (m, id) => { if (m === 'GET' && id === ID(1)) { ruta.vigente = false; marca = e.escrituras.length; } };
  await e.guardar.onclick();
  ok(JSON.stringify(red.pedidas) === JSON.stringify([PUT(1), GET(1)]), `termina el que estaba en vuelo y no pide el segundo (${red.pedidas.join(' , ')})`);
  ok(marca >= 0 && e.escrituras.length === marca, `no escribe en el DOM después (${e.escrituras.slice(marca).join(' ') || 'nada'})`);
  ok(toasts.length === 0 && e.fines() === 0, `ni toasts ni onFin (${verToasts()})`);
  ok(resueltos.length === 1 && !e.selection.has(ID(1)), 'el que sí quedó, marcado resuelto y fuera de la selección');
}
{
  decir('\n8b. la ruta deja de estar vigente con la confirmación abierta');
  if (!W) sin('8b'); else {
    reiniciar();
    const e = escenario();
    const confirmarReal = globalThis.__T110.stubs['ui/components.js:confirmModal'];
    globalThis.__T110.stubs['ui/components.js:confirmModal'] = (...x) => { ruta.vigente = false; return confirmarReal(...x); };
    await e.guardar.onclick();
    globalThis.__T110.stubs['ui/components.js:confirmModal'] = confirmarReal;
    ok(red.pedidas.length === 0 && e.escrituras.length === 0, 'confirmado en una ruta que ya no está: 0 peticiones y nada en el DOM');
  }
}

// 9) Conservación: el texto de las funciones de siempre, el mismo sha256 que en 838d963.
// T146 (v=382): `guardarLanzamiento` (acepta `opciones` y se las pasa a las dos peticiones) y `api.js` (`_max429`) cambiaron
// a propósito: se fijan a su sha256 nuevo. Los de 838d963 eran guardarLanzamiento c0e30506aa22… y api.js el de ese commit; el de
// 79152ba, igual al de 838d963. Las otras tres funciones siguen byte a byte las de 838d963.
decir('\n9. conservación');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const texto = (fuente, nombre) => {
  const m = fuente.match(new RegExp(`^export (?:async )?function ${nombre}\\(`, 'm'));
  if (!m) return null;
  const i = m.index;
  return fuente.slice(i, fuente.indexOf('\n}\n', i) + 2);
};
const comun = readFileSync(join(SRC, 'features', 'discover-common.js'), 'utf8');
let comunBase = '';
try { comunBase = execFileSync('git', ['-C', REPO, 'show', `${BASE}:src/js/features/discover-common.js`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); } catch { /* lo dice el assert */ }
for (const nombre of ['guardarLanzamientoConAviso', 'wireLoteOcultos', 'fijarOcultosDeAlbumes']) {
  const hoy = texto(comun, nombre), antes = texto(comunBase, nombre);
  ok(!!hoy && !!antes && sha(hoy) === sha(antes), `${nombre}: el mismo sha256 de texto que en ${BASE} (${hoy ? sha(hoy).slice(0, 12) : 'no está'}…)`);
}
let apiBase = '';
try { apiBase = execFileSync('git', ['-C', REPO, 'show', `${BASE}:src/js/api.js`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); } catch { /* lo dice el assert */ }
ok(!!apiBase, `api.js de ${BASE} legible`);
const SHA_GL_T146 = '04c194f5a96b7c932bc1fc9944f8a4e7c38d2a6de9a5ddb26ddddbf7d917f0e0';
// T169 (v=403): api.js suma SOLO `anadirLikePorId()` (la L del preview) y el parámetro `epoca` de `addToLikesCache()`. El de T146 era
// 4ea01665114bfb037a8d847a746b6b5d672a8249740865cf48b150d598caf902.
// T172 (v=406): api.js suma el tope de 20 s de cada GET, la marca `pasajero` en sus errores y la identidad ya confirmada en `getCurrentUserId()`.
const SHA_API_T172 = 'ab771f599b7b417e78b46c997414df3fbbf00fc0582c9f9c757d56fec5f9fdea';
{ const gl = texto(comun, 'guardarLanzamiento'); ok(!!gl && sha(gl) === SHA_GL_T146, `guardarLanzamiento: el sha256 de T146 (${gl ? sha(gl).slice(0, 12) : 'no está'}…)`); }
ok(sha(readFileSync(join(SRC, 'api.js'), 'utf8')) === SHA_API_T172, 'api.js: el sha256 de T172');

// 10) Lectura estática de las dos vistas y de la función.
decir('\n10. lectura estática');
const TITLE = 'Guarda los lanzamientos seleccionados en tu biblioteca de Spotify (álbumes y singles). Cuesta 2 peticiones por cada uno.';
for (const [archivo, prefix] of [['new-releases.js', 'newrel'], ['discover-artists.js', 'disco']]) {
  const v = readFileSync(join(SRC, 'features', archivo), 'utf8');
  const iG = v.indexOf(`<button class="btn btn-secondary btn-sm" id="${prefix}-sel-guardar" title="${TITLE}">Guardar</button>`);
  const iH = v.indexOf(`id="${prefix}-sel-hide"`), iP = v.indexOf(`id="${prefix}-sel-playlist"`);
  const iHboton = v.lastIndexOf('<button', iH);
  ok(iG > iP && iG < iH && v.lastIndexOf('<button', iHboton - 1) === iG, `${archivo}: el botón #${prefix}-sel-guardar, con su texto y su title, justo antes de -sel-hide`);
  ok(new RegExp(`wireLoteGuardar\\(content, \\{\\s*prefix: '${prefix}',\\s*selection: state\\.selection,\\s*findEntrada,\\s*onFin: \\(\\) => \\{ updateSelectionUi\\(content\\); refreshList\\(content\\); \\},\\s*\\}\\);`).test(v),
    `${archivo}: llama a wireLoteGuardar con '${prefix}', su selección, findEntrada y el mismo onFin que wireLoteOcultos`);
  ok(/^\s*wireLoteGuardar,$/m.test(v) && !/function wireLoteGuardar/.test(v), `${archivo}: la importa de discover-common.js (no tiene una copia)`);
}
const cuerpo = texto(comun, 'wireLoteGuardar') || '';
ok(/await guardarLanzamiento\(e\.al, \{ _max429: 0 \}\)/.test(cuerpo) && !/ConAviso/.test(cuerpo), 'wireLoteGuardar usa guardarLanzamiento, sin ConAviso');
ok(/await confirmModal\(/.test(cuerpo) && cuerpo.indexOf('await confirmModal(') < cuerpo.indexOf('await guardarLanzamiento('), 'la confirmación va antes de pedir nada');
ok(!/setTimeout|sleep\(/.test(cuerpo), 'sin esperas nuevas');

decir(`\n${pasaron} asserts OK · ${fallaron} fallaron`);
process.exit(fallaron ? 1 : 0);
