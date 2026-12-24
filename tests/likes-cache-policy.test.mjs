// tests/likes-cache-policy.test.mjs — la caché de me gusta no caduca ni se
// destruye sola (2026-09-02)
//
// Lo que se protege acá es el círculo que tuvo la app rota tres días:
//
//   caché completa → a las 24 h una vista la BORRA al leerla → resync de ~190
//   peticiones → 429 → queda un parcial → el parcial también caduca a las 24 h
//   → la carga siguiente arranca de offset 0 → 190 peticiones → 429 → …
//
// Tres reglas, y las tres se comprueban sobre el código real, no sobre una
// copia: `idb.js` entero, y las funciones de política de `api.js` extraídas del
// fuente (api.js importa medio navegador, así que no se puede importar aquí).
//
//   1. Escribir sin TTL guarda `expiry: null`, y leer eso NUNCA borra.
//   2. El parcial se lee con `idbGetCachedRaw` (no caduca).
//   3. `clearPartial()` va DESPUÉS de que `saveLikes()` confirme `ok: true`.

import { readFileSync, readdirSync } from 'node:fs';

let pasaron = 0, fallaron = 0;
function ok(cond, nombre) {
  if (cond) { pasaron++; console.log(`  ✓ ${nombre}`); }
  else { fallaron++; console.log(`  ✗ ${nombre}`); }
}

// ── Doble de IndexedDB: lo mínimo que usa idb.js ────────────────────────────
function fakeIDB() {
  const datos = new Map();
  const req = (valor) => {
    const r = { result: valor, onsuccess: null, onerror: null };
    setTimeout(() => r.onsuccess && r.onsuccess(), 0);
    return r;
  };
  const store = {
    get: k => req(datos.get(k)),
    put: (v, k) => { datos.set(k, v); return req(undefined); },
    delete: k => { datos.delete(k); return req(undefined); },
    getAllKeys: () => req([...datos.keys()]),
  };
  const tx = () => {
    const t = { objectStore: () => store, oncomplete: null, onerror: null, onabort: null };
    // ⚠️ Node redondea `setTimeout(…, 0)` a 1 ms, así que dos timers de 0 y 1
    // se disparan en el ORDEN EN QUE SE PROGRAMARON, no por su retardo. `tx()`
    // se programa antes que la petición que hay dentro, de modo que con 1 ms el
    // `oncomplete` llegaba primero y `idb.js` resolvía con `result` sin asignar
    // — todas las lecturas daban undefined. Con holgura, el orden es el real.
    setTimeout(() => t.oncomplete && t.oncomplete(), 10);
    return t;
  };
  globalThis.indexedDB = {
    open: () => {
      const r = { result: { transaction: tx, objectStoreNames: { contains: () => true } }, onsuccess: null, onerror: null, onupgradeneeded: null };
      setTimeout(() => r.onsuccess && r.onsuccess(), 0);
      return r;
    },
  };
  return datos;
}

const datos = fakeIDB();
const { idbSetCached, idbGetCached, idbGetCachedRaw } = await import('../src/js/idb.js');

// ── 1. Sin TTL = sin caducidad, y leer no borra ─────────────────────────────
await idbSetCached('all_liked_tracks', [{ id: 'a' }, { id: 'b' }], null);
const guardado = datos.get('all_liked_tracks');
ok(guardado.expiry === null, 'sin TTL se guarda expiry:null (no NaN por accidente)');
ok(typeof guardado.storedAt === 'number', 'igual deja storedAt para «última sincronización»');

const leidoCached = await idbGetCached('all_liked_tracks');
ok(Array.isArray(leidoCached) && leidoCached.length === 2, 'idbGetCached devuelve la caché sin caducidad');
ok(datos.has('all_liked_tracks'), 'y NO la borra al leerla');

const leidoRaw = await idbGetCachedRaw('all_liked_tracks');
ok(Array.isArray(leidoRaw) && leidoRaw.length === 2, 'idbGetCachedRaw devuelve lo mismo');
ok(datos.has('all_liked_tracks'), 'los dos lectores coinciden: ninguno destruye');

// Contraste: con TTL vencido sí se borra — el comportamiento viejo, que es
// justo el que no queremos para los me gusta.
await idbSetCached('con_ttl', [1], 1);
datos.get('con_ttl').expiry = Date.now() - 1000;
ok((await idbGetCached('con_ttl')) === null, 'con TTL vencido idbGetCached devuelve null');
// El borrado es fire-and-forget dentro de idbGetCached: se le da un respiro.
await new Promise(r => setTimeout(r, 10));
ok(!datos.has('con_ttl'), 'y BORRA la clave — por eso los me gusta van sin TTL');

// ── 2 y 3. Política en api.js, comprobada sobre el fuente ───────────────────
const apiCrudo = readFileSync(new URL('../src/js/api.js', import.meta.url), 'utf8');

// ⚠️ Los comentarios de este repo CITAN el código que se quitó («antes acá había
// un invalidateLikesCache()»). Buscar sobre el fuente con comentarios da
// falsos positivos justo en las comprobaciones que más importan, así que se
// miran sobre el código pelado.
const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '');
const api = sinComentarios(apiCrudo);

const savePartialSrc = api.slice(api.indexOf('async function savePartial'), api.indexOf('async function loadPartial'));
ok(/idbSetCached\(LIKES_PARTIAL_KEY, payload, null\)/.test(savePartialSrc),
  'savePartial guarda el parcial SIN caducidad');

const loadPartialSrc = api.slice(api.indexOf('async function loadPartial'), api.indexOf('async function clearPartial'));
ok(/idbGetCachedRaw\(LIKES_PARTIAL_KEY\)/.test(loadPartialSrc),
  'loadPartial lee el parcial con idbGetCachedRaw (no lo puede borrar)');
ok(!/idbGetCached\(LIKES_PARTIAL_KEY\)/.test(loadPartialSrc),
  'loadPartial ya no usa el lector destructivo');

const saveLikesSrc = api.slice(api.indexOf('async function saveLikes'), api.indexOf('async function saveLikes') + 1200);
ok(/idbSetCached\(LIKES_CACHE_KEY, items, null\)/.test(saveLikesSrc),
  'saveLikes escribe la caché completa SIN caducidad');

// El orden del bug C: dentro de startLikesLoad, clearPartial va después del
// saveLikes y detrás de la comprobación de que salió bien.
const startSrc = api.slice(api.indexOf('function startLikesLoad'), api.indexOf('async function loadLikesShared'));
const iSave = startSrc.indexOf('await saveLikes(');
const iGuard = startSrc.indexOf('!guardado.ok');
// lastIndexOf: al principio de startLikesLoad hay otro clearPartial, el de `force`.
const iClear = startSrc.lastIndexOf('await clearPartial(');
ok(iSave > -1 && iGuard > iSave && iClear > iGuard,
  'clearPartial() va DESPUÉS de saveLikes() y de comprobar ok:true');
ok(/keepPartial: true/.test(startSrc),
  'la carga de me gusta le pide a paginateAll que no suelte el parcial');

// Y que paginateAll respete esa petición.
const pagSrc = api.slice(api.indexOf('async function paginateAll'), api.indexOf('function slimTrack'));
ok(/if \(partialCacheKey && !keepPartial\)/.test(pagSrc),
  'paginateAll solo borra el parcial si no le pidieron conservarlo');

// ── Ningún camino de error puede destruir la caché ──────────────────────────
const removeSrc = api.slice(api.indexOf('async function removeFromLikesCache'), api.indexOf('async function removeFromLikesCache') + 1400);
ok(!/invalidateLikesCache\(\)/.test(removeSrc),
  'removeFromLikesCache ya no borra la caché entera cuando falla');

const syncSrc = api.slice(api.indexOf('async function syncLikesIncremental'), api.indexOf('async function syncLikesIncremental') + 2500);
ok(!/invalidateLikesCache\(\)/.test(syncSrc),
  'syncLikesIncremental reconcilia con force, sin destruir antes de tener el reemplazo');

// ── El techo del 429 ────────────────────────────────────────────────────────
ok(/const MAX_RETRY_WAIT = \d+/.test(api), 'existe un techo para la espera por 429');
const espera = api.slice(api.indexOf('if (response.status === 429)'), api.indexOf('if (response.status === 429)') + 2200);
ok(/Math\.min\(MAX_RETRY_WAIT/.test(espera), 'la espera está acotada por arriba');
ok(/Math\.max\(MIN_RETRY_WAIT/.test(espera), 'y MIN_RETRY_WAIT sigue siendo el piso');
ok(!/parseInt\(retryAfterHeader \|\| '5'\)/.test(espera),
  'ya no se inventa un Retry-After de 5 s cuando el header no llega');
ok(/console\.info\(`\[rate-limit\]/.test(espera),
  'el aviso del 429 sale por console.info (la extensión no captura warn)');
ok(/avisarRateLimit\(/.test(espera), 'y se emite para que la interfaz lo pueda mostrar');

// ── Ninguna vista puede disparar la descarga de likes ───────────────────────
//
// ⚠️ ACÁ VIVÍA UN VERDE QUE CERTIFICABA LO CONTRARIO DE LO QUE PASABA, y vale
// la pena dejar escrito cómo era, porque el error es fácil de repetir:
//
//   const startScreen = dash.slice(dash.indexOf('async function renderStartScreen'),
//                                  dash.indexOf('async function refreshLastSyncLabel'));
//   ok(/getBestAvailableLikes\(\{ allowFetch: false \}\)/.test(startScreen), …);
//
// El corte terminaba EXACTAMENTE en el nombre de la función que tenía el bug.
// `renderStartScreen` no descargaba y el assert pasaba; tres líneas más abajo,
// `refreshLastSyncLabel` —que `render()` llama ANTES— pedía
// `getBestAvailableLikes()` a secas y se bajaba la biblioteca entera. El test
// vigilaba a la vecina. Misma familia que el doble de la API que aceptaba
// `limit=20` (v=252): el verde tapaba justo la parte que fallaba.
//
// Por eso ahora NO se recorta ninguna función. Se barre `src/js` entero y se
// mira cada llamada, venga de donde venga. Una vista nueva entra al barrido por
// el solo hecho de llamar a la función, igual que «Barrer vistas» saca su lista
// de `rutasRegistradas()` en vez de un array a mano.
const raiz = new URL('../src/js/', import.meta.url);
function jsDeSrc(dir = raiz) {
  const fuera = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const u = new URL(e.name + (e.isDirectory() ? '/' : ''), dir);
    if (e.isDirectory()) fuera.push(...jsDeSrc(u));
    else if (e.name.endsWith('.js')) fuera.push([e.name, u]);
  }
  return fuera;
}

// El defecto. Invertirlo es lo único que cierra la clase entera: con
// `allowFetch = true` los 21 llamadores que no pasan nada vuelven a descargar.
const firma = /async function getBestAvailableLikes\(\{[^}]*allowFetch = (true|false)/.exec(api);
ok(!!firma, 'getBestAvailableLikes sigue teniendo el parámetro allowFetch');
ok(firma && firma[1] === 'false',
  'getBestAvailableLikes NO descarga por defecto (allowFetch = false)');

// Y que la lectura del caché vaya por el lector único, no por una cuarta copia.
const gbal = api.slice(api.indexOf('async function getBestAvailableLikes'),
                       api.indexOf('async function getLikesPartialInfo'));
ok(/await leerLikesCacheados\(\)/.test(gbal),
  'getBestAvailableLikes lee el caché por leerLikesCacheados(), no a mano');
ok(!/idbGetCachedRaw\(LIKES_CACHE_KEY\)/.test(gbal),
  'y ya no repite el idbGetCachedRaw() que la volvía la cuarta lectura del caché');

// El barrido: nadie pide la descarga por esta puerta. Quien quiere bajar likes
// de verdad usa getAllLikedTracks() (sync, versions, smart, zombies, orphans,
// recs y los botones del Dashboard / by-genre / by-artist), siempre tras un
// click y con barra de progreso.
let llamadas = 0, archivosConLlamada = 0;
const culpables = [];
for (const [nombre, url] of jsDeSrc()) {
  const src = sinComentarios(readFileSync(url, 'utf8'));
  const aqui = [...src.matchAll(/getBestAvailableLikes\(([^)]*)/g)]
    .filter(m => !/^async function/.test(m[0]));
  if (!aqui.length) continue;
  archivosConLlamada++;
  for (const m of aqui) {
    if (/allowFetch = /.test(m[1])) continue;   // la definición, no una llamada
    llamadas++;
    if (/allowFetch\s*:\s*true/.test(m[1])) culpables.push(`${nombre}: ${m[0].slice(0, 60)}`);
  }
}
ok(culpables.length === 0,
  `ningún llamador de src/js pide allowFetch: true${culpables.length ? ' — ' + culpables.join(' · ') : ''}`);

// ⚠️ Guarda del guarda. Sin esto, el día que alguien "optimice" el barrido a un
// archivo o a un recorte, los asserts de arriba pasan a mirar casi nada y
// siguen dando verde — que es la falla que este bloque vino a corregir.
ok(archivosConLlamada >= 15,
  `el barrido llega a los archivos que llaman (${archivosConLlamada}, se esperan 15 o más)`);
ok(llamadas >= 20,
  `y a las llamadas de verdad (${llamadas}, se esperan 20 o más)`);

// El agujero concreto, nombrado: `render()` de #dashboard llama a
// refreshLastSyncLabel() ANTES de renderStartScreen, así que esa función es la
// que decide si entrar al Dashboard descarga o no.
const dash = sinComentarios(readFileSync(new URL('../src/js/features/dashboard.js', import.meta.url), 'utf8'));
const iRefresh = dash.indexOf('refreshLastSyncLabel()');
const iStart = dash.indexOf('renderStartScreen()');
ok(iRefresh > -1 && iStart > -1 && iRefresh < iStart,
  'render() sigue llamando a refreshLastSyncLabel ANTES que a renderStartScreen');
const etiqueta = dash.slice(dash.indexOf('async function refreshLastSyncLabel'),
                            dash.indexOf('function formatRelativeTime'));
// ⚠️ El `>= 0` no es ruido: sin él, restaurar el bug —volver al
// `if (!ts || items.length === 0)` de después del await— hace que `indexOf`
// devuelva -1, y -1 es MENOR que cualquier posición, así que el assert pasaba
// con el bug puesto. Comprobado restaurándolo. Un orden entre dos posiciones no
// dice nada hasta que las dos existen.
const posTs = etiqueta.indexOf('if (!ts)');
const posLikes = etiqueta.indexOf('getBestAvailableLikes');
ok(posTs >= 0 && posLikes >= 0 && posTs < posLikes,
  'refreshLastSyncLabel corta por el timestamp ANTES de pedir los likes');

// #sin-clasificar era el único llamador cableado para la descarga (le pasaba un
// onProgress), y se carga sola desde render(), sin ningún click detrás.
const sc = sinComentarios(readFileSync(new URL('../src/js/features/sin-clasificar.js', import.meta.url), 'utf8'));
ok(/const \{ items: likes \} = await getBestAvailableLikes\(\);/.test(sc),
  '#sin-clasificar ya no le pide a getBestAvailableLikes que descargue');
ok(/if \(likes\.length === 0\)/.test(sc),
  'y con la caché vacía corta antes del escaneo de todas las playlists propias');

// ── El guarda multiusuario borra las claves QUE EXISTEN ─────────────────────
//
// Tenía una copia a mano de los nombres y se quedó vieja: borraba
// history_track_plays_v2 y history_skip_stats_v1 cuando las reales ya eran la
// v5 y la v2. Resultado: al entrar otra persona en el mismo navegador, el
// historial del owner seguía ahí y lo veía como suyo.
const { OWNER_KEY_LIST, OWNER_KEYS } = await import('../src/js/history-keys.js');
const histData = readFileSync(new URL('../src/js/features/history-data.js', import.meta.url), 'utf8');

ok(/for \(const k of OWNER_KEY_LIST\)/.test(api),
  'el guarda multiusuario recorre la lista compartida, no una copia a mano');
ok(!/'history_track_plays_v2'/.test(api) && !/'history_skip_stats_v1'/.test(api),
  'api.js ya no menciona las versiones viejas de las claves de historial');
ok(!/const OWNER_KEYS = \{/.test(histData),
  'history-data.js ya no define su propia copia de OWNER_KEYS');
ok(/from '\.\.\/history-keys\.js'/.test(histData),
  'history-data.js las toma del módulo compartido');
// v=315 (tanda 64): ocho, con `history_artist_similares_v1` (el mapa de artistas horneado). El guarda
// multiusuario la borra con las otras al cambiar de usuario: es dato de escucha del owner.
// v=358 (tanda 117): nueve, con `history_days_local_v1` (los minutos por día en hora de Mar del Plata, de `#lluvia`).
ok(OWNER_KEY_LIST.length === Object.keys(OWNER_KEYS).length && OWNER_KEY_LIST.length === 9,
  'la lista cubre las nueve claves del owner');
// Tanda 158 (sin los artistas excluidos, mismo formato): todas las del historial suben uno. Los asserts de abajo siguen a la versión.
ok(OWNER_KEY_LIST.includes('history_days_local_v2') && !OWNER_KEY_LIST.includes('history_days_local_v1'), 'incluye history_days_local_v2, el día local de #lluvia (tanda 117)');
// v=316 (tanda 65): `SIMILARES_VERSION` 1 → 2 (el rehorneado con el autocorrect y los sueltos). El assert sigue a la versión.
ok(OWNER_KEY_LIST.includes('history_artist_similares_v4') && !OWNER_KEY_LIST.includes('history_artist_similares_v3') && !OWNER_KEY_LIST.includes('history_artist_similares_v2'),
  'incluye history_artist_similares_v4, el mapa de artistas (tanda 158), y ya no la v3 ni la v2');
// Tanda 84 (export nuevo, mismo formato): plays v5 → v6 y skips v4 → v5 en `history-keys.js`.
// Tanda 90 (`#menos-salteas`): skips v5 → v6 (`tracks[id]` suma completas y saltos desde el corte).
ok(OWNER_KEY_LIST.includes('history_track_plays_v7') && OWNER_KEY_LIST.includes('history_skip_stats_v7') && !OWNER_KEY_LIST.includes('history_skip_stats_v6'),
  'y son las versiones que se escriben de verdad (plays v7, skips v7)');
// v=308 (tanda 56): `ARTIST_TRACKS_VERSION` 2 → 3 (el tema de entrada de `#puertas`).
// El assert sigue a la versión, como el de plays v5 de arriba.
// Tanda 84 (export nuevo, mismo formato): artist_tracks v3 → v4.
ok(OWNER_KEY_LIST.includes('history_artist_tracks_v6'),
  'incluye history_artist_tracks_v6, que la copia vieja se olvidaba');

// ── La identidad sin confirmar no concede acceso al historial ───────────────
//
// Con /me en 429, resolvedUserId() cae a fonoteca_last_user_id, que es el id
// del ÚLTIMO que usó el navegador. Hasta v=189 eso bastaba para que isOwner()
// dijera «sí» y, peor, para que loadOne() sirviera los JSON del owner — las
// vistas piden los datos ANTES de preguntar por el owner, así que el candado
// tiene que estar donde se entregan los datos.
const hd = sinComentarios(readFileSync(new URL('../src/js/features/history-data.js', import.meta.url), 'utf8'));

const isOwnerSrc = hd.slice(hd.indexOf('async function isOwner'), hd.indexOf('async function isOwner') + 400);
ok(/if \(degradado\)/.test(isOwnerSrc) && /return false;/.test(isOwnerSrc),
  'isOwner() devuelve false cuando la identidad viene del fallback');
ok(!/const owner = id === HISTORY_OWNER_ID;[\s\S]{0,120}return owner;/.test(isOwnerSrc),
  'ya no hay un camino que devuelva owner:true con identidad degradada');

const loadOneSrc = hd.slice(hd.indexOf('async function loadOne'), hd.indexOf('async function loadOne') + 900);
const iGuardia = loadOneSrc.indexOf('identidadSinConfirmar()');
const iOwnerChk = loadOneSrc.indexOf('uid === HISTORY_OWNER_ID');
const iLocal = loadOneSrc.indexOf('localKey(uid');
ok(iGuardia > -1, 'loadOne() consulta si la identidad está sin confirmar');
ok(iOwnerChk === -1 || iGuardia < iOwnerChk,
  'y corta ANTES de decidir si sos el owner');
ok(iLocal === -1 || iGuardia < iLocal,
  'y también antes de servir el historial BYOH local del usuario anterior');

ok(/function identidadSinConfirmar/.test(hd) && /identidadSinConfirmar,/.test(hd),
  'identidadSinConfirmar() existe y se exporta');
ok(/if \(identidadSinConfirmar\(\)\) return identityLockedMessage/.test(hd),
  'ownerLockedMessage() explica el caso «no sabemos quién sos» aparte del «sos otro»');
ok(/data-recargar-identidad/.test(hd),
  'el cartel de identidad ofrece volver a intentarlo');

// ── El guarda multiusuario barre también playlists y Stats.fm ───────────────
const guarda = api.slice(api.indexOf('for (const k of OWNER_KEY_LIST)'), api.indexOf('for (const k of OWNER_KEY_LIST)') + 900);
ok(/idbDelByPrefix\('playlist_items_'\)/.test(guarda),
  'borra el CONTENIDO de las playlists, no solo la lista');
ok(/idbDelByPrefix\('statsfm_top_lifetime_v1'\)/.test(guarda),
  'y el top de Stats.fm del usuario anterior');

// (v=300, tanda 48) Y el caché de items de las playlists de OCULTOS (v=299):
// son las canciones de las playlists de la otra persona, igual que
// `playlist_items_`. El prefijo sale de una sola constante, la que usa
// `hidden-sync.js`, y no se escribe otra vez en api.js.
// (v=345) El bloque salió de `getCurrentUserId()` a `revisarCambioDeUsuario()`: se recorta desde ahí.
const iRevision = api.indexOf('async function revisarCambioDeUsuario');
const bloqueUsuario = api.slice(iRevision, api.indexOf('localStorage.setItem(LAST_USER_KEY', iRevision));
ok(/idbDelByPrefix\(OCULTOS_ITEMS_PREFIX\)/.test(bloqueUsuario),
  'al cambiar de usuario borra el caché de items de los ocultos (ocultos_items_v1_), por la constante');
ok(!/ocultos_items_v1_/.test(api), 'api.js no escribe la cadena ocultos_items_v1_');
const hsync = sinComentarios(readFileSync(new URL('../src/js/util/hidden-sync.js', import.meta.url), 'utf8'));
ok(/OCULTOS_ITEMS_PREFIX/.test(hsync) && !/ocultos_items_v1_/.test(hsync),
  'hidden-sync.js usa la MISMA constante (no la vuelve a escribir)');

const statsfm = sinComentarios(readFileSync(new URL('../src/js/api/statsfm.js', import.meta.url), 'utf8'));
ok(/topLifetimeKey = \(u\)/.test(statsfm) && !/idbGetCached\(TOP_LIFETIME_KEY\)/.test(statsfm),
  'la clave de Stats.fm lleva el usuario delante');

const idbSrc = readFileSync(new URL('../src/js/idb.js', import.meta.url), 'utf8');
ok(/async function idbDelByPrefix/.test(idbSrc) && /idbDelByPrefix,/.test(idbSrc),
  'idbDelByPrefix() existe y se exporta');

console.log(`\n  ${pasaron} pasaron, ${fallaron} fallaron`);
process.exit(fallaron ? 1 : 0);
