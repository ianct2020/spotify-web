// Loader compartido de los agregados del Extended Streaming History.
// DOS FUENTES:
//   1. Local del user: si el user subió su propio ZIP, los agregados quedan
//      en IDB bajo claves local_<uid>_history_*. Se prioriza esta fuente.
//   2. Owner (Ian): si no hay local Y el user logueado es el owner, se baja
//      del repo (los JSONs precomputados por scripts/gen-stats.py).
//
// Otro user cualquiera sin historial local ve el ownerLockedMessage que
// invita a subir su ZIP.

import { idbGetCached, idbSetCached, idbDel } from '../idb.js?v=405';
import { getCurrentUserId } from '../api.js?v=405';
import { OWNER_KEYS, LOCAL_HISTORY_PREFIX, STATS_VERSION, PLAYS_VERSION, LISTENED_VERSION, SKIP_VERSION, DETAIL_VERSION, RECORDS_VERSION, ARTIST_TRACKS_VERSION, SIMILARES_VERSION, DAYS_LOCAL_VERSION } from '../history-keys.js?v=405';
import { mostrarBannerDegradadoVista } from '../ui/degraded-banner.js?v=405';

const HISTORY_OWNER_ID = 'orhs6wu5ykk7ql80u92ujn74o';

// Mismo literal que `LAST_USER_KEY` en api.js/app.js (no se exporta desde
// ninguno de los dos, así que se repite — es lo que ya hace app.js).
const LAST_USER_KEY = 'fonoteca_last_user_id';

function idGuardado() {
  try { return localStorage.getItem(LAST_USER_KEY) || null; }
  catch { return null; }
}

// [v178] Si `/me` falla (429, red, token), `getCurrentUserId()` agota sus
// reintentos y tira. Antes eso hacía caer todo lo que depende de saber quién
// sos —incluida la carga de los JSON precomputados del owner, no solo
// `isOwner()`— aunque ninguno de los dos necesite el PERFIL, solo el id. Acá
// se cae a `fonoteca_last_user_id`, que `getCurrentUserId()` ya escribe de
// forma SÍNCRONA la primera vez que resuelve — el mismo atajo del arranque
// degradado de `app.js` (v=173). Nunca tira: en el peor caso (navegador que
// nunca vio sesión) devuelve `id: null`.
//
// [v180] Lo de arriba no alcanzaba: `getCurrentUserId()` memoiza el ÉXITO
// (`_cachedUserId`, api.js) pero NUNCA el fracaso, así que cada vista que
// llama a `isOwner()`/`ensureFreshMem()` volvía a pagar la batería completa de
// `spotifyFetch` contra `/me` (hasta 6 requests, ~25-30s de backoff) antes de
// caer al mismo fallback de siempre. Con Wrapped + Récords + #covers en la
// misma sesión eran hasta 18 requests de más contra el endpoint YA bloqueado.
//
// `meFalloEnEstaCarga` es memoria de ESTA carga de página, nada más: variable
// de módulo, nunca `localStorage`. Tiene que morir con la pestaña — si
// Spotify se destraba, un F5 vuelve a intentar desde cero, no arrastra un
// fracaso viejo. Con `/me` sano no cambia nada: `getCurrentUserId()` responde
// y esta bandera ni se toca.
let meFalloEnEstaCarga = false;

async function resolvedUserId() {
  if (meFalloEnEstaCarga) return { id: idGuardado(), degradado: true };
  try {
    return { id: await getCurrentUserId(), degradado: false };
  } catch {
    meFalloEnEstaCarga = true;
    return { id: idGuardado(), degradado: true };
  }
}

/**
 * ¿La identidad de esta carga vino del fallback en vez de `/me`?
 *
 * Vale para toda la carga de página, igual que `meFalloEnEstaCarga`. Se usa
 * para decidir si se puede servir historial y para explicar por qué no.
 */
function identidadSinConfirmar() {
  return meFalloEnEstaCarga;
}

// ⚠️ REGLA (v=190): CON LA IDENTIDAD SIN CONFIRMAR, `isOwner()` DICE QUE NO.
//
// Hasta v=189 el fallback podía decir «sí sos el owner»: si `/me` daba 429,
// `resolvedUserId()` caía a `fonoteca_last_user_id`, que es el id del ÚLTIMO
// que usó este navegador. O sea que la persona siguiente heredaba la identidad
// de la anterior mientras durase el bloqueo —y hay precedente de `/me` en 429
// más de diez horas (28/08)—, y veía Wrapped, Récords, #covers, #skips y
// #zeroplays con el historial de escuchas ajeno presentado como suyo.
//
// El fallback se hizo en v=178/v=180 para que el owner no se quedara fuera de
// su propia app con `/me` caído. Se conserva para todo lo que NO depende de ser
// owner (arrancar, la biblioteca, las playlists, las preferencias); lo único
// que pierde es el poder de CONCEDER acceso al historial. El intercambio es
// deliberado: es preferible no ver el historial propio con Spotify caído que
// arriesgarse a enseñárselo a otro.
async function isOwner() {
  const { id, degradado } = await resolvedUserId();
  if (degradado) {
    // Se avisa siempre, no solo cuando el id guardado coincide: la persona
    // tiene que saber por qué la vista no le muestra lo de siempre.
    mostrarBannerDegradadoVista();
    return false;
  }
  return id === HISTORY_OWNER_ID;
}

/**
 * (T171) ¿Este id es el del dueño? La CUARTA comparación, y solo para MOSTRAR u OCULTAR: la tarjeta «Primeros pasos» y las dos
 * vistas que solo tienen datos suyos («Cuando llueve» y «Mapa de artistas»). Recibe el id que el arranque ya tiene y no
 * pregunta nada: con `/me` caído ese id es el GUARDADO, sin confirmar.
 * 🔴 Por eso NUNCA decide si se entrega un dato: para eso están `isOwner()` y el candado de `loadOne()`.
 */
function esCuentaDelDueno(id) {
  return id === HISTORY_OWNER_ID;
}

// ════════════════════════════════════════════════════════════════════════════
// LA GUARDA DEL IMPORT COMPLETO (v=298)
// ════════════════════════════════════════════════════════════════════════════
//
// ⚠️ **EL OWNER NO PUEDE CORRER EL IMPORT COMPLETO.** `saveMyHistory()` escribe
// las ocho claves `local_{uid}_history_*` y `loadOne()` las lee ANTES que los
// JSON horneados del repo: a Ian le pisaría las siete vistas de historial con un
// cálculo del navegador, sin las correcciones a mano de los JSON («Birds In The
// Trap Sing McKnight», v=151) ni las tapas de `bake-covers.py`. Sin fallar y sin
// avisar. Hasta v=297 ningún paso del camino lo impedía.
//
// La regla vive ACÁ y en ningún otro lado. La usan tres capas, y las tres
// llaman a esta función en vez de comparar contra `HISTORY_OWNER_ID` por su
// cuenta (la lección de v=219: el criterio escrito dos veces diverge):
//   1. `saveMyHistory()`, antes de la primera escritura — la última línea de
//      defensa, la que importa;
//   2. `handleFiles()` (import-history.js), antes de leer o descomprimir nada;
//   3. `openImportHistory()` (import-history.js), que enseña una explicación en
//      vez del selector de archivos.
// Y desde v=309 un cuarto punto, que no es del import pero borra lo mismo:
//   4. `clearMyHistory()`, antes del primer borrado (con el owner se llevaría
//      `local_<owner>_history_days`, el detalle por día).
//
// ⚠️ **Con la identidad sin confirmar también bloquea.** El id guardado
// (`fonoteca_last_user_id`) puede ser el del owner, y con `/me` caído
// `saveMyHistory()` no podría guardar de todos modos: a un amigo no se le quita
// nada. Es la misma postura que `isOwner()` (v=190), del otro lado: allá la
// identidad sin confirmar no CONCEDE, acá no DEJA ESCRIBIR.
//
// La importación «solo el detalle» (`guardarSoloDias()`) NO pasa por acá: es
// justamente el camino del owner, y escribe una sola clave.
//
// Devuelve `null` si se puede, `'owner'` o `'identidad'` si no. No suma ningún
// `/me`: `resolvedUserId()` va por el memo de `getCurrentUserId()`.
async function motivoSinImportCompleto() {
  const { id, degradado } = await resolvedUserId();
  if (degradado) return 'identidad';
  if (id === HISTORY_OWNER_ID) return 'owner';
  return null;
}

/** El error que tiran `saveMyHistory()` y `clearMyHistory()` (v=309) cuando la guarda dice que no. */
function errorImportBloqueado(motivo) {
  const err = new Error(motivo === 'owner'
    ? 'En esta cuenta la importación completa está desactivada: tu historial ya está en la app.'
    : 'No hemos podido confirmar tu identidad, así que la importación no se puede guardar.');
  err.importBloqueado = motivo;
  if (motivo === 'owner') err.importDelOwner = true;
  else err.identidadSinConfirmar = true;
  return err;
}

// Las versiones y las claves viven en `history-keys.js`, que no importa nada.
// Ahí está el porqué: `api.js` también las necesita para el guarda multiusuario
// y tenía una copia a mano que se quedó vieja (v=188).

// Claves para historial local por user (BYOH). No usan TTL porque los subió el
// user a mano — se borran solo cuando pide "borrar mi historial".
const LOCAL_TTL_MIN = 100 * 365 * 24 * 60; // ~100 años

function localKey(uid, kind) {
  return `${LOCAL_HISTORY_PREFIX}${uid}_history_${kind}`;
}

// Caches en memoria (por sesión de página). Se resetean al cambiar de user.
let memCache = { uid: null, stats: null, plays: null, listened: null, skip: null, detail: null, records: null, artistTracks: null, similares: null, days: null, daysLocal: null };

// ── El registro de los fallos de lectura (v=352, tanda 109) ─────────────────
//
// Tres `catch` de este archivo convierten un FALLO de lectura en el mismo `null` / `false`
// que «no hay historial»: la lectura BYOH de `loadOne()`, la de IndexedDB de
// `hasLocalHistory()` y el `catch` final del `fetch` del owner. Lo que devuelven NO cambia
// (de ese `null` dependen 9 cargadores y sus llamadores); lo que cambia es que el fallo queda
// ANOTADO acá, y `ownerLockedMessage()` —el único que lo lee— deja de ofrecer «importar» a
// quien ya importó y no se le pudo leer.
//
//   · Se anota por `kind`: `{ uid, kind, origen, error }`. `origen` dice de qué `catch` vino
//     (`'byoh'`, `'hasLocalHistory'`, `'fetch-owner'`).
//   · Una lectura de ese mismo `kind` y ese uid que sale BIEN (aunque no traiga datos: «no hay»
//     es un resultado) borra su anotación. Un cambio de uid (`ensureFreshMem`) vacía todo.
//   · Memoria de esta carga, nada más (como `meFalloEnEstaCarga`). Nada se memoiza: `memCache`
//     sigue guardando solo éxitos.
//   · ⚠️ `loadDays()` NO anota: su `fetchUrlForOwner` tira a propósito (`days` no tiene URL).
//     Eso no es un fallo de lectura, es que no hay fuente; si lo anotara, el owner vería «no se
//     ha podido leer tu historial» en `#calendario`. Ver `loadOne()`.
let fallosDeLectura = { uid: null, porKind: {} };

function anotarFalloDeLectura(uid, kind, origen, error) {
  if (fallosDeLectura.uid !== uid) fallosDeLectura = { uid, porKind: {} };
  fallosDeLectura.porKind[kind] = { uid, kind, origen, error };
}
function borrarFalloDeLectura(uid, kind) {
  if (fallosDeLectura.uid === uid) delete fallosDeLectura.porKind[kind];
}

/**
 * El fallo de lectura del historial anotado para el uid de ahora, o `null`. Sincrónica.
 * Sin argumento, si hay varios, el primero que se anotó (lo de v=352, que usa el candado).
 * Con `kind` (v=353), la anotación de ESE `kind` o `null`: es lo que preguntan las vistas que
 * pinta el owner, después del `await` del cargador y antes de pintar.
 */
function falloDeLecturaDelHistorial(kind) {
  const { uid, porKind } = fallosDeLectura;
  if (memCache.uid !== null && memCache.uid !== uid) return null;
  if (kind !== undefined) return porKind[kind] || null;
  const kinds = Object.keys(porKind);
  return kinds.length ? porKind[kinds[0]] : null;
}

// (v=353) El texto ÚNICO de las vistas que siguen sin una parte del historial porque su lectura
// falló (ver «El registro de los fallos de lectura», arriba). Lo pintan con
// `avisoHistorialIlegibleHtml()`, en `--color-text-secondary`; ningún sitio lo escribe a mano.
// La ficha de canción tiene su propia frase (dice qué es lo que no sabe), no esta.
const AVISO_HISTORIAL_ILEGIBLE = 'No se ha podido leer tu historial, así que esta parte sale sin él. Recarga la página para volver a intentarlo.';
function avisoHistorialIlegibleHtml(estiloExtra = '') {
  return `<p class="aviso-historial-ilegible" style="color:var(--color-text-secondary);font-size:13px;margin:0${estiloExtra ? ';' + estiloExtra : ''}">${AVISO_HISTORIAL_ILEGIBLE}</p>`;
}

async function ensureFreshMem() {
  // [v178] Mismo fallback que `isOwner()`: sin esto, con `/me` caído el uid
  // quedaba en `null`, el chequeo `uid === HISTORY_OWNER_ID` de más abajo
  // fallaba igual que antes, y `isOwner()` podía decir "sí sos el owner"
  // mientras `loadOne()` seguía sirviendo `null` — banner sin contenido atrás.
  const { id: uid } = await resolvedUserId();
  if (memCache.uid !== uid) memCache = { uid, stats: null, plays: null, listened: null, skip: null, detail: null, records: null, artistTracks: null, similares: null, days: null, daysLocal: null };
  if (fallosDeLectura.uid !== uid) fallosDeLectura = { uid, porKind: {} };
  return uid;
}

// Chequeo rápido: ¿el user actual tiene historial cargado localmente?
//
// (v=352) Si la lectura de IndexedDB falla, sigue devolviendo `false`, pero lo anota y lo avisa.
// El `.catch(() => null)` de `getCurrentUserId()` NO anota: con `/me` caído el candado ya
// enseña la tarjeta de identidad (`identidadSinConfirmar()`), que va primero.
// (T171) `uidSabido`: el del `/me` del arranque, para que el inicio pregunte sin pedir otro.
async function hasLocalHistory(uidSabido = null) {
  const uid = uidSabido || await getCurrentUserId().catch(() => null);
  if (!uid) return false;
  try {
    const s = await idbGetCached(localKey(uid, 'stats'));
    borrarFalloDeLectura(uid, 'stats');
    return !!(s && s.years);
  } catch (e) {
    console.warn('[history-data] no se pudo leer el historial importado (stats) de IndexedDB:', e);
    anotarFalloDeLectura(uid, 'stats', 'hasLocalHistory', e);
    return false;
  }
}

// Claves de versiones anteriores por kind — si aparecen en IDB y la nueva
// versión no está en cache, las usamos como fallback y migramos la data.
// Evita el re-fetch cuando bumpeamos una _VERSION del pipeline pero el JSON
// remoto no cambió estructuralmente.
const OWNER_PREV_KEYS = {
  // Vacía A PROPÓSITO desde v3 (2026-09-04). El bump a v3 existía SOLO para que
  // el navegador volviera a bajar el JSON con las tapas horneadas por
  // `scripts/bake-covers.py`; migrar el v2 —o peor, el v1— desde IDB
  // devolvería exactamente el archivo sin tapas que el bump quiere reemplazar,
  // y la vista se pintaría igual que antes sin fallar, o sea EN SILENCIO.
  //
  // ⚠️ SIGUE VACÍA EN v4 (2026-09-13), y acá la regla de v=208 se aplica en su
  // forma más peligrosa. La pregunta no es «¿cambió el formato?» —no cambió:
  // `years[].days` es un campo AÑADIDO— sino **¿el contenido viejo PASA el
  // `sanityCheck` de hoy?**. El de stats es `d => !!d.years`, y el v3 trae
  // `years` igual de bien que el v4. O sea que listar `history_stats_v3` acá
  // haría que un navegador con el JSON viejo en IDB lo migrara a la clave v4 y
  // pintara la apertura SIN el paso del calendario: sin fetch, sin fallar y sin
  // un solo aviso. Es literalmente el caso de `history_records_v1` de v=208.
  // Que refetchee: son 26 KB una vez.
  //
  // ⚠️ Y SIGUE VACÍA EN v5 (v=291, 2026-10-11), por lo mismo: el v4 trae `years` y
  // pasa el `sanityCheck`, pero sus `years[].skip_pct` son los de la fórmula vieja
  // (34,7 en 2023, donde hay 74,9). Migrarlo pintaría el número que el bump viene a
  // reemplazar, sin fallar.
  //
  // ⚠️ Y SIGUE VACÍA EN v6 (v=295, 2026-10-11), otra vez por lo mismo: el v5 pasa el
  // `sanityCheck`, pero su `skip_pct` todavía tiene la basura funcional en el divisor (64,1
  // donde hay 64,2) y no trae `plays_junk`.
  stats: [],
  // Ninguna versión anterior sirve: v1/v2 no traen `albums`, v3 lo trae sin
  // plays ni ms (que es lo que necesita la ficha de álbum) y v4 sin el día de
  // la primera play (v=157). Lista vacía a propósito, para forzar el refetch
  // del JSON nuevo.
  plays: [],
  // Vacía A PROPÓSITO desde v3, por el mismo motivo que `stats`: cualquier
  // versión anterior es el JSON con los 91 `img` en null.
  listened: [],
  // Vacía A PROPÓSITO, igual que `plays` en v=140: v1 era {id: [ok, skip]} y v2
  // es {id: [ok, skip, fwd_ms, close_ms, gid]}. Un v1 reciclado dejaría a
  // skips.js sin los ms de cada play y sin el agrupado, y los tres toggles
  // nuevos no harían nada en silencio. Que refetchee.
  skip: [],
  detail: [],
  // Vacía A PROPÓSITO desde v3 (2026-09-05), por el mismo motivo que `stats` y
  // `listened`. Acá estaba armada la trampa exacta que describe PENDIENTES:
  // el v1 pasa el `sanityCheck` de records (`!!d.top_days`, que v1 ya traía),
  // así que un navegador con `history_records_v1` en IDB habría MIGRADO ese
  // JSON a la clave v3 y pintado Récords con los seis récords nuevos
  // ausentes — sin fallar, sin fetch y sin un solo aviso. El bump del JSON no
  // habría llegado nunca. Que refetchee.
  records: [],
  // Vacía por el mismo motivo: el v1 de `totals` no trae el día de la primera
  // play y la ficha de artista se quedaría sin «primera vez», en silencio.
  // ⚠️ Y SIGUE VACÍA EN v3 (v=308, tanda 56): el v2 pasa el `sanityCheck`
  // (`d => !!d.artists`) pero su `totals` no trae el tema de entrada ([6]) ni el
  // día del segundo tema ([7]). Migrarlo dejaría `#puertas` sin los campos, sin
  // fallar y sin avisar. Que refetchee.
  artistTracks: [],
  // Vacía desde que nació (v=315): no hay versión anterior. Cuando el horneado cambie, se sube
  // `SIMILARES_VERSION` y esta lista sigue vacía: un mapa viejo pasa el `sanityCheck` igual que
  // uno nuevo, y migrarlo pintaría las posiciones de antes sin fallar y sin avisar.
  // ⚠️ Y SIGUE VACÍA EN v2 (v=316, tanda 65): la v1 se publicó con v=315 y quedó en IndexedDB.
  similares: [],
  // `days` no tiene versiones anteriores porque no tiene versiones: nació en
  // v=289 y **el owner no tiene URL** de donde bajarlo (ver `loadDays`).
  days: [],
  // Vacía desde que nació (v=358): no hay versión anterior. Si el formato cambia se sube
  // `DAYS_LOCAL_VERSION` y esta lista sigue vacía: uno viejo pasaría el `sanityCheck` igual.
  daysLocal: [],
};

// `opciones.tirarSiFalla` (v=351, tanda 108): con `true`, el `catch` FINAL del `fetch`
// del owner hace su `console.warn` de siempre y re-tira el mismo error en vez de
// devolver `null`. Es lo ÚNICO que cambia: la identidad sin confirmar, el «no es
// owner y no tiene historial» y las lecturas de IndexedDB que fallan siguen en `null`
// o ignoradas, y el fracaso no se memoiza (`memCache` solo guarda éxitos).
//
// ⚠️ Es opt-in a propósito. Sin la opción, `loadOne()` sigue devolviendo `null` ante
// cualquier fallo, y de ese `null` dependen hoy los 9 cargadores y los 8 llamadores de
// `loadListenedAlbums()`; `loadDays()`, además, depende de este `catch` (su
// `fetchUrlForOwner` tira a propósito: `days` es privado). Solo la pasan los dos que
// tienen un aviso para el fallo: `armarCatalogo()` (#debug, 94A) y `loadAndRender()`
// de W-Three (92B). Hasta v=350 los dos avisos eran código muerto.
async function loadOne(kind, cacheField, sanityCheck, fetchUrlForOwner, opciones = {}) {
  const uid = await ensureFreshMem();

  // ⚠️ Y ACÁ ESTÁ LA MITAD QUE IMPORTA DE LA REGLA DE `isOwner()`.
  //
  // Arreglar solo `isOwner()` no cerraba nada: las vistas piden los datos
  // PRIMERO y preguntan por el owner solo si vienen vacíos (mirá `records.js`:
  // `const r = await loadRecords(); if (!r || !r.top_days?.length) { …
  // isOwner() … }`). Como el `owner` de más abajo se decidía con el MISMO uid
  // del fallback, `loadOne()` servía los JSON del owner igual y la vista los
  // pintaba sin llegar a preguntar. El candado tiene que estar donde se
  // entregan los datos, no donde se dibuja el cartel.
  //
  // Sin identidad confirmada no se sirve historial de NADIE: ni el del owner ni
  // el BYOH local, que también se busca por `localKey(uid, …)` y sería el del
  // usuario anterior.
  if (identidadSinConfirmar()) return null;

  if (memCache[cacheField]) return memCache[cacheField];

  // 1) local del user (cualquier user — owner o no)
  // (v=352) Si la lectura TIRA, sigue el camino de siempre (para un amigo, `null`), pero el
  // fallo queda anotado y se avisa con el error crudo. Una lectura que no tira, traiga lo que
  // traiga, borra la anotación de este `kind`.
  if (uid) {
    try {
      const cached = await idbGetCached(localKey(uid, kind));
      borrarFalloDeLectura(uid, kind);
      if (cached && sanityCheck(cached)) {
        console.log(`[history-data] ${kind}: hit local BYOH (${uid})`);
        memCache[cacheField] = cached; return cached;
      }
    } catch (e) {
      console.warn(`[history-data] no se pudo leer el historial importado (${kind}) de IndexedDB:`, e);
      anotarFalloDeLectura(uid, kind, 'byoh', e);
    }
  }

  // 2) cache del owner (histórico) — el resto de los users cae acá si son Ian,
  //    o sale por null si no lo son.
  const owner = uid === HISTORY_OWNER_ID;
  if (!owner) return null;

  try {
    const cached = await idbGetCached(OWNER_KEYS[kind]);
    if (cached && sanityCheck(cached)) {
      console.log(`[history-data] ${kind}: hit IDB owner (${OWNER_KEYS[kind]})`);
      borrarFalloDeLectura(uid, kind);
      memCache[cacheField] = cached; return cached;
    }
  } catch { /* ignora */ }

  // 2b) fallback a versión anterior si existe — migra a la nueva key.
  for (const prevKey of (OWNER_PREV_KEYS[kind] || [])) {
    try {
      const prev = await idbGetCached(prevKey);
      if (prev && sanityCheck(prev)) {
        console.log(`[history-data] ${kind}: migrando ${prevKey} → ${OWNER_KEYS[kind]}`);
        memCache[cacheField] = prev;
        borrarFalloDeLectura(uid, kind);
        try { await idbSetCached(OWNER_KEYS[kind], prev, 365 * 24 * 60); } catch { /* ignora */ }
        return prev;
      }
    } catch { /* ignora */ }
  }

  // (v=352) La URL se pide APARTE del `fetch`, y es como se distingue `loadDays()`: su
  // `fetchUrlForOwner` tira a propósito (`days` no tiene URL). Eso no es una lectura que
  // falló —no hay de dónde leer—, así que sale como hasta v=351 (el mismo `console.warn`, el
  // mismo `null` o, con `tirarSiFalla`, el mismo error) SIN anotar nada.
  let url;
  try {
    url = fetchUrlForOwner();
  } catch (e) {
    console.warn(`No se pudo cargar ${kind}:`, e.message);
    if (opciones.tirarSiFalla === true) throw e;
    return null;
  }

  try {
    console.log(`[history-data] ${kind}: FETCH ${url.toString ? url.toString() : url}`);
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    borrarFalloDeLectura(uid, kind);
    memCache[cacheField] = data;
    // TTL 1 año: los JSON del owner casi nunca cambian (solo cuando bumpeo el
    // pipeline y subo _VERSION — ahí la key cambia y esta entrada queda
    // huérfana igual, así que el TTL corto no ayuda a nada). El único costo
    // real del cache viejo es un fetch inútil por 365 días.
    try { await idbSetCached(OWNER_KEYS[kind], data, 365 * 24 * 60); } catch { /* ignora */ }
    return data;
  } catch (e) {
    console.warn(`No se pudo cargar ${kind}:`, e.message);
    // (v=352) Con la opción o sin ella: el fallo queda anotado para el candado.
    anotarFalloDeLectura(uid, kind, 'fetch-owner', e);
    if (opciones.tirarSiFalla === true) throw e;
    return null;
  }
}

const dataUrl = (name, v) => new URL(`../../data/${name}?v=${v}`, import.meta.url);

async function loadHistoryStats() {
  return loadOne('stats', 'stats', d => !!d.years, () => dataUrl('history-stats.json', STATS_VERSION));
}
async function loadTrackPlays() {
  // requerimos `albums` para invalidar cualquier v2 stale (v2 solo traía tracks).
  return loadOne('plays', 'plays', d => !!d.tracks && Array.isArray(d.albums), () => dataUrl('history-track-plays.json', PLAYS_VERSION));
}
async function loadListenedAlbums(opciones = {}) {
  return loadOne('listened', 'listened', d => !!d.years, () => dataUrl('history-listened-albums.json', LISTENED_VERSION), opciones);
}
async function loadSkipStats() {
  // Exijo `version >= 4`: un BYOH viejo guardado en IDB (que no lleva versión en
  // la key, a diferencia del cache del owner) traería el formato v1 y pasaría
  // el `!!d.tracks` de antes. Así se descarta y el user reimporta su ZIP.
  //
  // ⚠️ Este número hay que subirlo CADA VEZ que se re-hornea el `gid`, y es un
  // chequeo APARTE de `SKIP_VERSION`: la clave del owner lleva la versión en el
  // nombre, pero la del BYOH no, así que lo único que descarta un BYOH viejo es
  // esta comparación. v2, v3 y v4 tienen el MISMO formato —solo cambió cómo se
  // calcula el `gid`—, así que un BYOH de la versión anterior pasa cualquier
  // guarda más floja sin chistar y se pinta con el agrupado viejo: sin fallar y
  // sin aviso, que es el modo exacto que PENDIENTES viene marcando desde v=208.
  //
  // 2→3 en v=270 (el corte de feat/ft/with con `\b`); 3→4 en v=271 (la cola de
  // versión tras el guion: «- Sped Up», «- Piano», «- reimagined»…). En v=270
  // se descubrió que este chequeo existía aparte y que un BYOH viejo pasaba sin
  // avisar; si volvés a tocar el `gid`, subí los DOS números.
  return loadOne('skip', 'skip', d => !!d.tracks && (d.version || 1) >= 4, () => dataUrl('history-skip-stats.json', SKIP_VERSION));
}
async function loadTrackDetail() {
  return loadOne('detail', 'detail', d => !!d.tracks, () => dataUrl('history-track-detail.json', DETAIL_VERSION));
}
// v=126 — top de tracks por artista sacado del historial COMPLETO. Se carga
// bajo demanda (solo lo abre la ficha de artista): ~930 KB.
async function loadArtistTracks() {
  return loadOne('artistTracks', 'artistTracks', d => !!d.artists, () => dataUrl('history-artist-tracks.json', ARTIST_TRACKS_VERSION));
}
// El mapa de artistas (v=315): horneado aparte por `scripts/hornear-similares.mjs`, como las tapas
// de `bake-covers.py`. Es solo del owner: `gen-stats.py` y el import BYOH no lo producen, así que
// un amigo no tiene `local_<uid>_history_similares` y le llega `null` (la vista lo dice en una línea).
async function loadArtistSimilares() {
  return loadOne('similares', 'similares', d => Array.isArray(d.nombres) && Array.isArray(d.pos), () => dataUrl('history-artist-similares.json', SIMILARES_VERSION));
}
async function loadRecords() {
  return loadOne('records', 'records', d => !!d.top_days, () => dataUrl('history-records.json', RECORDS_VERSION));
}
// Los minutos por día en hora de Mar del Plata (v=358, `#lluvia`). Lo emite `gen-stats.py`; el import
// BYOH no lo produce, así que un amigo no tiene `local_<uid>_history_daysLocal` y le llega `null`.
async function loadDaysLocal() {
  return loadOne('daysLocal', 'daysLocal', d => typeof d.from === 'string' && Array.isArray(d.min), () => dataUrl('history-days-local.json', DAYS_LOCAL_VERSION));
}

/**
 * El detalle por día (`days`, el octavo payload) — v=289.
 *
 * ⚠️ **PARA EL OWNER NO HAY URL, Y ES LA DECISIÓN CENTRAL DE ESTA FEATURE.**
 * No existe `src/data/history-days.json` y no se busca: todo lo que viva en
 * `src/data/` se publica en GitHub Pages **y en un repo PÚBLICO**, y este dato
 * es el diario de escucha de Ian día por día, con los temas de cada día. Es la
 * única pieza del historial que no se hornea. `gen-stats.py` no lo emite.
 *
 * Así que el único camino es local: `localKey(uid, 'days')` en IndexedDB.
 *  · un amigo con BYOH lo obtiene solo, porque `saveMyHistory()` lo guarda;
 *  · el owner lo carga con la importación «solo el detalle» de
 *    `features/import-history.js`, que NO corre `processStreamingHistory()`
 *    (si lo corriera, las claves `local_…` le ganarían a sus JSON horneados en
 *    `loadOne()` y le pisarían las siete vistas de historial).
 *
 * Sin dato local devuelve `null` y la vista lo dice. Pasa por `loadOne()`, así
 * que respeta el candado: con la identidad sin confirmar devuelve `null` igual
 * que los otros siete.
 *
 * El `fetchUrlForOwner` nunca se llama —`loadOne()` sale por el `return null`
 * del `if (!owner)` o, siendo owner, por el `catch` del fetch—, pero igual
 * tira en vez de devolver una URL inventada: si algún día alguien mete
 * `history-days.json` en `src/data/`, que se note acá y no en producción.
 */
async function loadDays() {
  return loadOne('days', 'days', d => !!d && !!d.dias, () => {
    throw new Error('`days` es privado: no se publica en src/data/ ni se baja del repo');
  });
}

// Guarda el historial procesado (BYOH) en IDB del user actual.
// payload = lo que devuelve `processStreamingHistory()`: nueve partes (la novena, `albumes`, desde la T171)
async function saveMyHistory(payload) {
  // La guarda, ANTES de la primera escritura: si dice que no, no se escribe
  // ninguna de las nueve claves (ver `motivoSinImportCompleto`).
  const bloqueo = await motivoSinImportCompleto();
  if (bloqueo) throw errorImportBloqueado(bloqueo);
  const uid = await getCurrentUserId();
  if (!uid) throw new Error('No se pudo detectar tu user de Spotify');
  await Promise.all([
    idbSetCached(localKey(uid, 'stats'), payload.stats, LOCAL_TTL_MIN),
    idbSetCached(localKey(uid, 'plays'), payload.trackPlays, LOCAL_TTL_MIN),
    idbSetCached(localKey(uid, 'listened'), payload.listened, LOCAL_TTL_MIN),
    idbSetCached(localKey(uid, 'skip'), payload.skipStats, LOCAL_TTL_MIN),
    idbSetCached(localKey(uid, 'detail'), payload.detail, LOCAL_TTL_MIN),
    idbSetCached(localKey(uid, 'records'), payload.records, LOCAL_TTL_MIN),
    idbSetCached(localKey(uid, 'artistTracks'), payload.artistTracks, LOCAL_TTL_MIN),
    // El octavo (v=289). Un amigo que importa su ZIP lo obtiene solo.
    idbSetCached(localKey(uid, 'days'), payload.days, LOCAL_TTL_MIN),
    // El noveno (T171): de acá salen las tapas (`features/tapas-propias.js`).
    idbSetCached(localKey(uid, 'albumes'), payload.albumes, LOCAL_TTL_MIN),
  ]);
  // Invalido memoria para que la próxima carga vaya al IDB fresco
  memCache = { uid: null, stats: null, plays: null, listened: null, skip: null, detail: null, records: null, artistTracks: null, similares: null, days: null, daysLocal: null };
}

/**
 * Guarda ÚNICAMENTE el detalle por día — la importación del owner (v=289).
 *
 * ⚠️ **No puede pasar por `saveMyHistory()`, y el motivo es el orden de
 * `loadOne()`**: la clave `local_{uid}_history_{kind}` se consulta ANTES que
 * los JSON horneados del owner. Guardarle a Ian las ocho claves le pisaría las
 * siete vistas de historial con datos recalculados en el navegador, sin las
 * correcciones a mano que llevan los JSON del repo («Birds In The Trap Sing
 * McKnight», v=151) ni las tapas horneadas por `bake-covers.py`. Y pasaría sin
 * fallar, que es el modo que este repo viene marcando desde v=208.
 *
 * Así que esta función escribe UNA clave y ninguna más.
 */
async function guardarSoloDias(days) {
  const uid = await getCurrentUserId();
  if (!uid) throw new Error('No se pudo detectar tu user de Spotify');
  if (!days || !days.dias) throw new Error('El detalle por día vino vacío');
  await idbSetCached(localKey(uid, 'days'), days, LOCAL_TTL_MIN);
  memCache.days = null;
}

// v=309 (tanda 57): la CUARTA puerta del candado del import. Hasta v=308 no
// preguntaba nada: con el owner se llevaba `local_<owner>_history_days` (el
// detalle por día, lo único que guarda la importación «solo el detalle», y que
// se rehace solo volviendo a pasar el ZIP), y sin uid volvía en silencio, así
// que «Borrarlo» anunciaba un borrado que no había hecho. Ahora tira en los dos
// casos, con la MISMA guarda que `saveMyHistory()` (no una segunda regla), y el
// handler de `#ih-clear` lo atrapa.
//
// v=próxima (tanda 86): hasta acá cada `idbDel` llevaba su `.catch(() => {})`, así que
// una clave que no se borraba no se enteraba nadie y «Borrarlo» anunciaba «Historial
// local borrado» con la clave todavía ahí (la lección de v=154). Ahora se intentan las
// ocho igual (que una falle no frena a las otras) y, si alguna falló, TIRA diciendo
// cuántas, con el error crudo de cada una en `err.fallos` y en `console.warn`. El
// handler de `#ih-clear` ya pinta en rojo lo que se tire, sin recargar.
async function clearMyHistory() {
  const bloqueo = await motivoSinImportCompleto();
  if (bloqueo) throw errorImportBloqueado(bloqueo);
  const uid = await getCurrentUserId().catch(() => null);
  if (!uid) throw new Error('No se ha podido detectar tu usuario de Spotify, así que no se ha borrado nada.');
  const kinds = ['stats', 'plays', 'listened', 'skip', 'detail', 'records', 'artistTracks', 'days', 'albumes'];
  const resultados = await Promise.allSettled(kinds.map(k => idbDel(localKey(uid, k))));
  // La memoria se vacía igual: algunas sí se borraron, y lo que quede se relee de IndexedDB.
  memCache = { uid: null, stats: null, plays: null, listened: null, skip: null, detail: null, records: null, artistTracks: null, similares: null, days: null, daysLocal: null };
  const fallos = resultados
    .map((r, i) => (r.status === 'rejected' ? { clave: localKey(uid, kinds[i]), error: r.reason } : null))
    .filter(Boolean);
  if (fallos.length) {
    for (const f of fallos) console.warn('[history] no se pudo borrar', f.clave, f.error?.message || f.error);
    const err = new Error(fallos.length === 1
      ? `No se ha podido borrar 1 de las ${kinds.length} partes de tu historial local. Vuelve a intentarlo.`
      : `No se han podido borrar ${fallos.length} de las ${kinds.length} partes de tu historial local. Vuelve a intentarlo.`);
    err.fallos = fallos;
    throw err;
  }
}

/** (T171) Suelta lo cargado, para releerlo de IndexedDB: la llama quien escribió tapas en los registros de esta persona. */
function olvidarHistorialEnMemoria() {
  memCache = { uid: null, stats: null, plays: null, listened: null, skip: null, detail: null, records: null, artistTracks: null, similares: null, days: null, daysLocal: null };
}

function trackIdOf(uri) {
  return (uri || '').startsWith('spotify:track:') ? uri.slice(14) : null;
}

function playsFor(uri, index) {
  if (!index || !index.tracks) return null;
  const id = trackIdOf(uri);
  if (!id) return null;
  return index.tracks[id] || null;
}

// HTML para el estado "el user no tiene historial disponible". Antes solo mostraba
// el mensaje "esto es de Ian"; ahora ofrece subir el propio ZIP como alternativa.
/**
 * Por qué esta vista no muestra el historial cuando NO se pudo confirmar quién
 * sos. Es un caso distinto del de «sos otra persona»: acá puede que seas el
 * owner, así que decirte «necesito tu historial» y ofrecerte importarlo sería
 * mentira — el historial está, lo que falta es la confirmación de identidad.
 */
function identityLockedMessage(featureName = 'esta vista') {
  return `<div class="olm-card">
    <div class="olm-header">
      <div class="olm-header-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="20" height="20">
          <rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>
        </svg>
      </div>
      <div style="flex:1;min-width:0">
        <h3 style="margin:0;font-size:16px">No hemos podido confirmar tu identidad</h3>
        <div style="color:var(--color-text-muted);font-size:12px;margin-top:2px">${escapeHtmlLite(featureName)} necesita saber de quién es el historial</div>
      </div>
    </div>
    <div style="padding:14px 16px;font-size:13px;line-height:1.5;color:var(--color-text-secondary)">
      <p style="margin:0 0 10px">
        Spotify está limitando las peticiones (429) y no responde a quién
        corresponde esta sesión. Este navegador recuerda al último usuario que
        entró, pero <strong>no basta</strong>: si el historial no es tuyo, se lo
        estaríamos enseñando a quien no es.
      </p>
      <p style="margin:0 0 12px">
        Por eso queda oculto hasta que Spotify vuelva a responder. No se ha
        perdido nada: sigue guardado en este navegador.
      </p>
      <button class="btn btn-secondary btn-sm" data-recargar-identidad>Volver a intentarlo</button>
    </div>
  </div>`;
}

/** La tarjeta del candado cuando falló una lectura del historial (v=352, tanda 109). */
function falloLecturaMessage(featureName = 'esta vista') {
  return `<div class="olm-card" data-fallo-lectura>
    <div class="olm-header">
      <div class="olm-header-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="20" height="20">
          <circle cx="12" cy="12" r="9"/><line x1="12" y1="7.5" x2="12" y2="12.5"/><line x1="12" y1="16" x2="12" y2="16.5"/>
        </svg>
      </div>
      <div style="flex:1;min-width:0">
        <h3 style="margin:0;font-size:16px">No se ha podido leer tu historial</h3>
        <div style="color:var(--color-text-muted);font-size:12px;margin-top:2px">${escapeHtmlLite(featureName)} necesita tu historial</div>
      </div>
    </div>
    <div style="padding:14px 16px;font-size:13px;line-height:1.5;color:var(--color-text-secondary)">
      <p style="margin:0">Ha fallado una lectura de este navegador, así que no podemos saber si tienes historial guardado. Recarga la página para volver a intentarlo.</p>
    </div>
  </div>`;
}

function ownerLockedMessage(featureName = 'esta vista') {
  // Dos motivos muy distintos para no enseñar el historial, y confundirlos
  // manda al usuario a hacer algo que no le sirve: si sos el owner y lo que
  // falla es `/me`, importar un historial que ya tenés no arregla nada.
  if (identidadSinConfirmar()) return identityLockedMessage(featureName);
  // (v=352) Un tercer motivo: una lectura del historial FALLÓ (ver «El registro de los fallos
  // de lectura»). Ofrecer importar encima de un historial que no se pudo leer es justo lo que
  // no hay que hacer, así que esta tarjeta no lleva el botón. Sin fallo anotado, lo de siempre.
  if (falloDeLecturaDelHistorial()) return falloLecturaMessage(featureName);
  return `<div class="olm-card">
    <div class="olm-header">
      <div class="olm-header-icon">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" width="20" height="20">
          <path d="M3 3v18h18"/><path d="M18.7 8L14 12.7l-3-3L8 13l-2-2"/>
        </svg>
      </div>
      <div style="flex:1;min-width:0">
        <h3 style="margin:0;font-size:16px">Necesito tu historial</h3>
        <div style="color:var(--color-text-muted);font-size:12px;margin-top:2px">${escapeHtmlLite(featureName)} se calcula con tu historial de Spotify</div>
      </div>
    </div>
    <div class="olm-options">
      <button class="olm-option olm-option-primary" data-open-import>
        <div class="olm-option-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="20" height="20">
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
            <polyline points="17 8 12 3 7 8"/>
            <line x1="12" y1="3" x2="12" y2="15"/>
          </svg>
        </div>
        <div class="olm-option-body">
          <div class="olm-option-title">Ya tengo mi ZIP</div>
          <div class="olm-option-sub">Súbelo y en ~5s tienes todo funcionando</div>
        </div>
      </button>
      <button class="olm-option" data-open-spotify-privacy>
        <div class="olm-option-icon">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="20" height="20">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>
            <polyline points="14 2 14 8 20 8"/>
            <line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/>
          </svg>
        </div>
        <div class="olm-option-body">
          <div class="olm-option-title">Todavía no lo tengo</div>
          <div class="olm-option-sub">Pídele el historial a Spotify (tarda unos días)</div>
        </div>
      </button>
    </div>
    <p class="olm-note">Se procesa <strong>en tu navegador</strong>. Solo sale en las copias que guardas tú.</p>
    </div>`;
}

// Micro-escape para no tener que importar escapeHtml acá y evitar el ciclo con components
function escapeHtmlLite(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Bootstrap: engancha los botones del ownerLockedMessage globalmente (una vez).
// Los delego a través del document para que sirvan en cualquier feature que
// haya insertado el mensaje.
let _boundLockedButtons = false;
function bindOwnerLockedButtons(openImportFn) {
  if (_boundLockedButtons) return;
  _boundLockedButtons = true;
  document.addEventListener('click', (e) => {
    const importBtn = e.target.closest('[data-open-import]');
    if (importBtn) { e.preventDefault(); openImportFn(); return; }
    // Botón del cartel de identidad sin confirmar: `meFalloEnEstaCarga` muere
    // con la pestaña a propósito, así que recargar es exactamente lo que hay
    // que hacer para volver a preguntarle a `/me`.
    const idBtn = e.target.closest('[data-recargar-identidad]');
    if (idBtn) { e.preventDefault(); location.reload(); return; }
    const privBtn = e.target.closest('[data-open-spotify-privacy]');
    if (privBtn) {
      e.preventDefault();
      const w = Math.round(screen.width * 0.67);
      const h = Math.round(screen.height * 0.85);
      window.open('https://www.spotify.com/account/privacy/', 'sp_privacy', `width=${w},height=${h},left=${Math.round(screen.width * 0.16)}`);
    }
  });
}

export {
  loadHistoryStats, loadTrackPlays, loadListenedAlbums, loadSkipStats, loadTrackDetail, loadRecords, loadArtistTracks,
  loadArtistSimilares, loadDays, loadDaysLocal, guardarSoloDias, localKey,
  playsFor, trackIdOf, isOwner, HISTORY_OWNER_ID, ownerLockedMessage,
  hasLocalHistory, saveMyHistory, clearMyHistory, bindOwnerLockedButtons,
  esCuentaDelDueno, olvidarHistorialEnMemoria, LOCAL_TTL_MIN,
  identidadSinConfirmar, motivoSinImportCompleto, identityLockedMessage,
  falloDeLecturaDelHistorial, AVISO_HISTORIAL_ILEGIBLE, avisoHistorialIlegibleHtml,
};
