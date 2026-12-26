// Ocultos sincronizados entre sesiones y máquinas.
//
// Hasta v=129 las tres listas de ocultos (`skips_hidden_tracks`,
// `sin_clasificar_ocultas`, `wthree_hidden_albums`) vivían solo en
// localStorage: borrar el caché del navegador o entrar desde la otra compu
// significaba perder todo el trabajo de ocultar.
//
// Ahora la fuente de verdad es una playlist privada de Spotify por vista, donde
// cada cosa oculta es una pista de esa playlist. Se sincroniza sola entre
// dispositivos y no hace falta servidor. localStorage queda como caché local
// para que la vista pinte al instante sin esperar a la red.
//
// Son tres playlists separadas a propósito: una playlist solo guarda pistas, no
// sabe de qué vista viene cada ocultamiento, y ocultar algo en #skips no tiene
// por qué ocultarlo en #sin-clasificar. Hoy son seis.
//
// Para W-Three la clave es un álbum (`albumKey(name, artist)`), no una pista, así
// que se guarda una pista representativa del álbum y al leer se reconstruye la
// clave desde el álbum de esa pista.

import {
  getAllUserPlaylists,
  getAllPlaylistItems,
  addTracksToPlaylist,
  removeTracksFromPlaylist,
  createPlaylist,
  getCurrentUserId,
  spotifyFetch,
} from '../api.js?v=405';
import { prefKey, migratePrefKey } from '../storage.js?v=405';
import { INCIDENCIAS_OCULTOS_MAX } from './topes-registros.js?v=405';
import { idbGetCached, idbSetCached, idbDel } from '../idb.js?v=405';
import { invalidateOwnPlaylists } from './playlist-add.js?v=405';
import { OCULTOS_ITEMS_PREFIX } from './ocultos-items-clave.js?v=405';
import { MARCA_DESDE_COPIA, leerMarca, clavesDeLaMarca, sacarDeLaMarca, dejarEnLaMarca } from './ocultos-desde-copia.js?v=405';
import { escucharCopiaImportada } from './canal-copia.js?v=405';
import { leerConPrefijo, unirConjuntoEnMemoria, unirMapaEnMemoria } from './union-en-memoria.js?v=405';
import { showToast } from '../ui/toast.js?v=405';

const PLAYLIST_DESC = 'Lista interna de Fonoteca: lo que ocultaste en esta vista. Si la borras, se pierden los ocultos.';

// ── Claves de preferencia por usuario (v=183) ───────────────────────────────
//
// `lsKey` (el caché LOCAL de qué está oculto — no el id de playlist, que ya
// viene prefijado desde v=163 con `idKeyFor`) vivía en una clave global: dos
// cuentas en el mismo navegador se pisaban la lista de ocultos entre sí.
//
// ⚠️ No se puede resolver el prefijo al CREAR el store (`createHiddenStore` /
// `createLocalStore` corren al importar el módulo, mucho antes de que
// `fonoteca_last_user_id` exista). Por eso `keys` se carga PEREZOSO, recién en
// el primer acceso real — para ese momento la app ya arrancó y el id está.
function loadLocal(key) {
  migratePrefKey(key);
  try {
    const arr = JSON.parse(localStorage.getItem(prefKey(key)) || '[]');
    return new Set(Array.isArray(arr) ? arr : []);
  } catch { return new Set(); }
}

function saveLocal(key, set) {
  try { localStorage.setItem(prefKey(key), JSON.stringify([...set])); } catch { /* lleno */ }
}

// ── Las uris PERSISTEN (v=205) ──────────────────────────────────────────────
//
// Hasta v=204 el mapa clave→uri era un `Map` en memoria y nada más: nacía vacío
// en cada carga de página y solo se llenaba cuando algo tocaba esa clave en la
// sesión —al ocultarla, o al leerla de los items reales de la playlist—.
//
// Eso dejaba un hueco por el que un oculto se podía perder ENTERO y en
// silencio. Si una clave estaba en el caché local pero no en la playlist (por
// ejemplo porque el ocultamiento original no llegó a resolver la uri, o porque
// alguien sacó la pista de la playlist desde la app de Spotify), la sesión que
// todavía la tenía no podía re-subirla: no sabía con qué uri representarla, y
// como esa pista ya no era candidata en ninguna vista, nadie se la iba a
// recordar nunca. La clave quedaba dando vueltas en `pendingNoUri` para siempre
// —sin subir y sin avisar— y el día que ese navegador perdiera su caché el
// oculto desaparecía sin dejar rastro en ningún lado.
//
// No había ninguna razón para que el mapa fuera volátil: el `Set` de claves ya
// se guardaba al lado, en la misma clave de localStorage y en el mismo momento.
// Guardar la uri junto a la clave es lo que le permite a `sync()` reconstruir
// la playlist sin depender de que alguien toque la pista en esta sesión.
//
// Va en una clave APARTE (`${lsKey}_uris`) en vez de cambiarle la forma al
// array de claves: el array lo leen y lo escriben las otras máquinas de Ian con
// versiones distintas de la app, y un cambio de formato ahí es exactamente el
// tipo de migración que puede tirar el dato al piso. Sumar una clave nueva no
// puede romper a nadie: quien no la conozca la ignora.
const URIS_SUFIJO = '_uris';

function urisKeyFor(lsKey) {
  return `${lsKey}${URIS_SUFIJO}`;
}

function loadUris(lsKey) {
  const base = urisKeyFor(lsKey);
  migratePrefKey(base);
  try {
    const obj = JSON.parse(localStorage.getItem(prefKey(base)) || '{}');
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return new Map();
    return new Map(Object.entries(obj).filter(([, v]) => typeof v === 'string' && v));
  } catch { return new Map(); }
}

function saveUris(lsKey, map) {
  try {
    localStorage.setItem(prefKey(urisKeyFor(lsKey)), JSON.stringify(Object.fromEntries(map)));
  } catch { /* lleno */ }
}

// ── Lo que trajo una copia en OTRA pestaña (v=339; diseño de la tanda 81) ───
//
// Los dos dueños de este archivo (`createHiddenStore`, los seis almacenes de
// ocultos; `createLocalStore`, «ya escuchado») son los únicos de las filas
// `conjunto` / `mapa` del CENSO que guardan su conjunto ENTERO desde la memoria
// (los demás releen `localStorage` antes de cada escritura: la tabla está en
// `CLAUDE.md`, «💾 La copia completa»). Hasta v=336, si otra pestaña importaba
// una copia y acá se tocaba un almacén ya cargado, se guardaba lo viejo encima de
// lo importado. Ahora cada almacén se apunta acá al crearse y, cuando llega el
// mensaje de `util/canal-copia.js` (la pestaña que importa no lo recibe), los
// que YA cargaron su memoria le unen lo que lee ahora `localStorage`
// (`util/union-en-memoria.js`, escrita una vez). Los que no cargaron, nada: la
// próxima lectura trae lo nuevo. 🔴 Y nada más: no guarda, no sincroniza, no
// avisa, no toca la playlist. Muta el MISMO `Set` y el MISMO `Map`: un `sync()`
// en vuelo que después guarda su `keys` guarda también lo agregado.
const UNIONES_DE_LA_COPIA = new Set();
let escuchandoLaCopia = false;

function alLlegarUnaCopia(unir) {
  UNIONES_DE_LA_COPIA.add(unir);
  if (escuchandoLaCopia) return;
  escuchandoLaCopia = true;
  escucharCopiaImportada(unirLoDeLaCopia);
}

/** El recorrido de arriba. (tanda 170) Exportado: la pestaña que trae la copia sola no se recarga y tampoco recibe su propio mensaje. */
export function unirLoDeLaCopia() {
  for (const u of UNIONES_DE_LA_COPIA) {
    try { u(); } catch (e) { console.warn('[ocultos] no pude unir lo que trajo la copia de otra pestaña:', e); }
  }
}

/** Lo que la app LEERÍA de `base` ahora: la prefijada o, si no hay, la pelada (sin migrar: eso escribe). */
function textoDeAhora(base) {
  try { return leerConPrefijo(base, prefKey(base), (k) => localStorage.getItem(k)); } catch { return null; }
}

// ── El registro de incidencias (v=205) ──────────────────────────────────────
//
// Mismo criterio que `likes_borrados_log_v1` de v=162: si el mecanismo puede
// perder algo, que quede escrito ANTES y que se pueda leer después. Ese
// registro es solo para BORRADOS de me gusta; los ocultos no tenían ninguno, y
// por eso de «La La La» (Naughty Boy / Sam Smith) no quedó ni una línea.
//
// Se guardan las últimas 100 incidencias, las más nuevas primero.
const LOG_KEY = 'ocultos_incidencias_v1';
// El tope (100) vive en `util/topes-registros.js` desde v=334: «Importar todo» lo usa también, importado.
const LOG_MAX = INCIDENCIAS_OCULTOS_MAX;

function anotarIncidencia(entrada) {
  try {
    const k = prefKey(LOG_KEY);
    const prev = JSON.parse(localStorage.getItem(k) || '[]');
    const arr = Array.isArray(prev) ? prev : [];
    arr.unshift({ fecha: new Date().toISOString(), ...entrada });
    localStorage.setItem(k, JSON.stringify(arr.slice(0, LOG_MAX)));
  } catch { /* lleno o sin localStorage: el console.warn ya salió igual */ }
}

// ── Lo que llegó con «Importar todo» (v=335) ─────────────────────────────────
//
// `aplicarPlan` (`api.js`) deja en `ocultos_desde_copia_v1` qué claves agregó a
// cada almacén. Esas claves traen su uri, así que `reconciliar()` las cuenta
// como `perdidas`; con la marca se AVISAN como lo que son («venían de tu
// copia», `desde-copia`) en vez de «habían desaparecido de la playlist». 🔴 La
// marca nunca decide qué se sube: `subir` se arma igual que en v=334. Corrupta
// (`leerMarca` → null) = vacía y no se reescribe. Ver `util/ocultos-desde-copia.js`.
function leerMarcaDesdeCopia() {
  try { return leerMarca(localStorage.getItem(prefKey(MARCA_DESDE_COPIA))); } catch { return null; }
}

function guardarMarcaDesdeCopia(marca) {
  try {
    if (Object.keys(marca).length) localStorage.setItem(prefKey(MARCA_DESDE_COPIA), JSON.stringify(marca));
    else localStorage.removeItem(prefKey(MARCA_DESDE_COPIA));
  } catch { /* lleno: el aviso del próximo sync() diría lo de v=334, y nada más */ }
}

/** Aplica `cambiar(marca)` → `{ marca, cambio }` y guarda si cambió. Sin `await`: leer y escribir van juntos. */
function tocarMarcaDesdeCopia(cambiar) {
  const marca = leerMarcaDesdeCopia();
  if (!marca) return;
  const r = cambiar(marca);
  if (r.cambio) guardarMarcaDesdeCopia(r.marca);
}

export function leerIncidencias() {
  try {
    const arr = JSON.parse(localStorage.getItem(prefKey(LOG_KEY)) || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch { return []; }
}

// ── Las claves que no se pueden representar, entre sesiones (v=205) ─────────
//
// `pendingNoUri` era un `Set` en memoria, o sea que la cuenta de «cuántas están
// atascadas» se reseteaba en cada carga y no había forma de ver que el problema
// venía de hace días. Ahora se guarda: clave → { desde, intentos, ultimoIntento }.
//
// Sirve para dos cosas: para avisar con números reales, y para no gastar una
// búsqueda por clave irrecuperable en CADA carga de página (ver `REINTENTO_MS`).
const SIN_URI_KEY = 'ocultos_sin_uri_v1';
const REINTENTO_MS = 24 * 60 * 60 * 1000;
// (v=252) Los motivos DEFINITIVOS no se reintentan: ver el encabezado de
// `util/hidden-recover.js`, que es donde vive el criterio. Acá solo se obedece.
// Cada entrada de `ocultos_sin_uri_v1` guarda desde v=252 tres campos más:
//   · `definitivo` + `motivo` + `reglas` — el veredicto y con qué reglas se dictó
//   · `avisadoMotivo` + `avisadoEn`      — qué se le dijo a Ian y cuándo
// Los dos pares son independientes a propósito: uno decide si se GASTA una
// búsqueda, el otro si se MOLESTA a Ian. Un huérfano congelado no gasta nada y
// tampoco avisa, pero sigue entero en el panel de `#debug`.
//
// ⚠️ Y por eso hay recordatorio: un definitivo callado para siempre es un oculto
// que vive solo en este navegador y del que Ian se olvida. Cada 7 días se
// reanuncia (sin volver a buscar).
const RECORDATORIO_MS = 7 * 24 * 60 * 60 * 1000;
// Tope de búsquedas de recuperación por sync. Cada una son 1-2 requests, y hay
// que dejar sitio a lo que la vista está pidiendo de verdad.
const MAX_RECUPERACIONES_POR_SYNC = 10;
const PAUSA_ENTRE_BUSQUEDAS = 150;

function leerSinUri() {
  try {
    const obj = JSON.parse(localStorage.getItem(prefKey(SIN_URI_KEY)) || '{}');
    return (obj && typeof obj === 'object' && !Array.isArray(obj)) ? obj : {};
  } catch { return {}; }
}

function guardarSinUri(obj) {
  try { localStorage.setItem(prefKey(SIN_URI_KEY), JSON.stringify(obj)); } catch { /* lleno */ }
}

export function leerSinUriPorStore() {
  const todo = leerSinUri();
  const out = {};
  for (const [id, v] of Object.entries(todo)) {
    const i = id.indexOf('::');
    if (i < 0) continue;
    const store = id.slice(0, i);
    (out[store] ||= []).push({ key: id.slice(i + 2), ...v });
  }
  return out;
}

// Normalizador de NOMBRE DE PLAYLIST. Recorta y baja a minúscula, nada más:
// los nombres los escribe este mismo módulo, así que no hay que defenderse de
// dobles espacios acá adentro.
//
// Se exporta como `normPlaylistName` (paso 2 del plan de normalizadores)
// porque `features/sin-clasificar.js` tenía su propia copia para comparar los
// nombres que ESTE módulo escribe: dos criterios para un solo dato. El de allá
// además colapsa espacios, y ese colapso quedó ENCIMA, no acá dentro — meterlo
// acá cambiaría la salida de `findPlaylist`, que la foto del paso 0 vigila.
function normName(s) {
  return (s || '').trim().toLowerCase();
}

export { normName as normPlaylistName };

// ── El registro de stores, para poder auditarlos todos juntos (v=205) ────────
//
// `#debug` → «Salud de los ocultos» necesita preguntarle a los seis a la vez, y
// nadie tenía la lista: cada vista creaba el suyo y se lo quedaba. Los seis
// módulos de features los importa `app.js` de forma ansiosa, así que para
// cuando se entra a `#debug` están todos registrados.
//
// ⚠️ Y esto existe porque el `console.warn` NO alcanza: la extensión de Chrome
// solo captura INFO/LOG (v=163), o sea que el aviso más importante de este
// archivo es justo el que no se puede leer desde fuera del navegador. Un
// mecanismo que puede perder datos tiene que poder mirarse desde la app.
const REGISTRO = [];

/**
 * Compara, store por store, el caché local contra la playlist de verdad.
 * No escribe nada: es una foto para mirar.
 */
export async function auditarOcultos() {
  const out = [];
  for (const s of REGISTRO) out.push(await s.auditar());
  return out;
}

const TRACK_ID_RE = /^[A-Za-z0-9]{22}$/;

/**
 * Para los stores cuya CLAVE ES el id de la pista (`#skips`, `#zero-plays`,
 * `#sin-clasificar`), la uri no hay que recordarla: se deduce. Es gratis, es
 * exacta y no depende de ninguna sesión anterior.
 *
 * El chequeo del formato no es decorativo: si mañana alguien le cambia la clave
 * a uno de esos stores, esto tiene que devolver null y que la clave caiga por
 * el camino de «no se puede representar, aviso», no fabricar una uri inventada.
 */
export function uriDeTrackId(key) {
  return TRACK_ID_RE.test(String(key || '')) ? `spotify:track:${key}` : null;
}

// ── Qué playlist es la nuestra: POR ID, no por nombre ────────────────────────
//
// Buscar por nombre y quedarse con la PRIMERA coincidencia es lo que dejó dos
// «fonoteca · ocultos (sin clasificar)» en la cuenta: la app leía la de 0 items
// y el oculto que vivía en la otra era invisible. El nombre NO es una clave
// —Spotify deja repetirlo— así que en cuanto sabemos el id lo guardamos y de
// ahí en más buscamos por id. El nombre queda solo como fallback de la primera
// vez, y como red por si el id guardado deja de existir.
//
// ⚠️ La clave va PREFIJADA POR USUARIO con `prefKey()` (v=159): dos cuentas en
// el mismo navegador tienen playlists distintas y el id de una no sirve para la
// otra. `prefKey` lee `fonoteca_last_user_id`, que `getCurrentUserId()` deja
// escrito de forma sincrónica, así que se llama SIEMPRE DESPUÉS de ese await —
// antes devolvería la clave pelada y guardaría el id sin dueño.
//
// No lleva `migratePrefKey()` a propósito: la clave nace prefijada en esta
// versión, no hay ningún valor viejo sin prefijo que mudar.
function idKeyFor(lsKey) {
  return prefKey(`fonoteca_hidden_pl_${lsKey}`);
}

function leerIdGuardado(lsKey) {
  try { return localStorage.getItem(idKeyFor(lsKey)) || null; } catch { return null; }
}

function guardarId(lsKey, id) {
  try { localStorage.setItem(idKeyFor(lsKey), id); } catch { /* lleno */ }
}

function olvidarId(lsKey) {
  try { localStorage.removeItem(idKeyFor(lsKey)); } catch { /* sin localStorage */ }
}

// ── El caché de los items de la playlist espejo (v=299) ─────────────────────
//
// Hasta v=298 `sync()` bajaba la playlist ENTERA en cada carga de página
// (`useCache: false`), en frío y en caliente: con los 900 ocultos de descubrir
// eran 9 páginas por carga aunque no hubiera cambiado nada. El `useCache:false`
// estaba puesto a propósito y la razón sigue en pie: la reconciliación necesita
// el estado REAL de la playlist, porque toda clave local que no aparezca en lo
// bajado se lee como «la playlist perdió un oculto» y se vuelve a subir. Una
// lista vieja no se ve en pantalla: se ve como pistas DUPLICADAS en la cuenta.
//
// Así que el caché vale solo con estas reglas, y cada una tiene su porqué:
//
//   1. El snapshot que valida es SOLO el de la respuesta fresca del
//      `GET /playlists/{id}` que `findPlaylist()` ya hacía con el id guardado
//      (se le suma `snapshot_id` a los `fields`: ninguna petición nueva). Si la
//      playlist se encontró POR NOMBRE no hay snapshot: se baja entera y no se
//      escribe el caché. ⚠️ Nunca el de `getAllUserPlaylists()`: esa lista vive
//      hasta 24 h en localStorage y un snapshot de ayer validaría items de ayer.
//   2. Clave propia (`ocultos_items_v1_<playlistId>`), NO la del caché de
//      `getAllPlaylistItems`: esa la escriben `#sin-clasificar` y los barridos
//      de playlists propias para estas mismas playlists, con su propia forma de
//      pedir el snapshot, y dos dueños de una clave terminan contestando
//      distinto. (Por eso en este archivo no aparece ni esa clave ni la función
//      que la parchea: lo vigila `tests/ocultos-cache.test.mjs`.)
//   3. Antes de CADA escritura en la playlist, el caché se BORRA. No se parchea
//      (al revés que W-Three, v=147): el snapshot que devuelve el POST incluye
//      lo que escribieron OTROS dispositivos y este navegador no vio, así que
//      parchear la lista vieja y sellarla con él deja afuera, hasta que la
//      playlist vuelva a cambiar, lo que ocultaste en la otra compu. Y se borra
//      ANTES y no después, para que una escritura que tira o queda a medias no
//      deje un caché que la contradiga.
//   4. Vence a las 24 h (`guardadoEn`) aunque el snapshot coincida: el snapshot
//      va retrasado tras una escritura y sin cota conocida (CLAUDE.md, «GET
//      /playlists/{id}?fields=snapshot_id»), y sin vencimiento un snapshot que
//      no avanza dejaría una lista vieja para siempre.
//
// `auditar()` NO lo lee ni lo escribe: es la foto del estado real.
//
// (v=300) El prefijo vive en `ocultos-items-clave.js` (sin imports) porque
// `api.js` también lo necesita —lo borra al cambiar de usuario— y no puede
// importar este archivo sin armar un ciclo. Se re-exporta acá.
const ITEMS_CACHE_PREFIX = OCULTOS_ITEMS_PREFIX;
export { OCULTOS_ITEMS_PREFIX };
const ITEMS_CACHE_VIDA_MS = 24 * 60 * 60 * 1000;

function itemsCacheKey(playlistId) {
  return `${ITEMS_CACHE_PREFIX}${playlistId}`;
}

/** Los items guardados, solo si el snapshot coincide y no vencieron; si no, `null`. */
async function leerItemsGuardados(playlistId, snapshot) {
  if (!playlistId || !snapshot) return null;
  try {
    const c = await idbGetCached(itemsCacheKey(playlistId));
    if (!c || c.snapshot !== snapshot || !Array.isArray(c.items)) return null;
    if (!(Date.now() - c.guardadoEn < ITEMS_CACHE_VIDA_MS)) return null;
    return c.items;
  } catch { return null; }   // sin IndexedDB: se baja entera, como hasta v=298
}

async function guardarItems(playlistId, snapshot, items) {
  if (!playlistId || !snapshot) return;
  try {
    // El TTL del envoltorio (24 h) es para que IndexedDB lo limpie solo si la
    // playlist se abandona; la regla que manda es la de `guardadoEn`, arriba.
    await idbSetCached(itemsCacheKey(playlistId), { snapshot, items, guardadoEn: Date.now() }, 24 * 60);
  } catch { /* sin IndexedDB: la carga siguiente baja entera */ }
}

// (v=300) Las escrituras de cada playlist, para TODO el módulo y no por almacén:
// `empezadas` (sube en `antesDeEscribir()`) y `enVuelo` (sube ahí mismo y baja
// cuando la escritura termina, salga bien o tire). Un `sync()` no guarda lo que
// bajó si al empezar o al terminar la bajada había alguna en vuelo, o si empezó
// alguna mientras bajaba. Hasta v=299 era un contador de `empezadas` por
// almacén y nada más: no veía una escritura que había empezado ANTES del
// `sync()` —con el caché ya borrado— y cuyo POST llegaba a Spotify mientras se
// bajaba la lista (el caso C9 de `tests/ocultos-cache.test.mjs`). Va por
// módulo para que dos almacenes de la misma playlist en la misma página se
// vean entre sí. ⚠️ Dos PESTAÑAS no se ven: cada una tiene su módulo.
const escriturasPorPlaylist = new Map();   // playlistId → { empezadas, enVuelo }

function escriturasDe(playlistId) {
  let e = escriturasPorPlaylist.get(playlistId);
  if (!e) { e = { empezadas: 0, enVuelo: 0 }; escriturasPorPlaylist.set(playlistId, e); }
  return e;
}

/** Antes de escribir en la playlist. Ver la regla 3. */
async function borrarItemsGuardados(playlistId) {
  if (!playlistId) return;
  try { await idbDel(itemsCacheKey(playlistId)); } catch { /* sin IndexedDB: no hay caché que borrar */ }
}

// ── «No existe» contra «no pude preguntar» (v=287) ──────────────────────────
//
// EL FALLO QUE CIERRA ESTO. Hasta v=286 `findPlaylist()` tenía UN `catch` para
// todo y el `olvidarId(lsKey)` colgaba FUERA del `try`: se ejecutaba tanto si
// Spotify contestaba «esa playlist no es tuya» como si no contestaba nada. O
// sea que **un corte de red borraba el id guardado de la playlist espejo**, y
// de ahí salía el camino entero: sin id hay que rebuscarla por nombre, y si por
// nombre no aparece —porque la lista venía del caché de 24 h, o porque Ian la
// renombró en Spotify, donde el nombre ya no coincide y el id era el único
// vínculo— `findPlaylist()` devolvía `null`, que es la señal que autoriza a
// `ensurePlaylist()` a CREAR. Un fallo de infraestructura terminaba en una
// playlist espejo DUPLICADA en la cuenta real, con los ocultos repartidos entre
// las dos y la mitad invisible desde la app.
//
// No hizo falta cambiar cómo se guarda el id: la información para distinguir
// los dos casos ya viajaba y nadie la miraba. `api.js` pone `err.status` cuando
// hubo una RESPUESTA HTTP (`api.js:125-131`), y tira un `Error` pelado, SIN
// `status`, cuando no la hubo: fallo de red (`api.js:84`) y 5xx agotado
// (`api.js:107`). Es exactamente la frontera que hace falta.
//
// ⚠️ Solo el **404** confirma. En particular **403 NO**: post-migración un 403
// es la respuesta normal de media docena de endpoints retirados (ver las
// «Decisiones de API» de `CLAUDE.md`), así que leerlo como «la playlist no
// existe» es justo el error que esta función viene a evitar. Un 429 y un 401
// tampoco dicen nada del contenido. Ante la duda, gana lo que preserve el dato.
function esRespuestaDeQueNoExiste(e) {
  return e?.status === 404;
}

/**
 * El fallo que NO se puede traducir a «no existe». Lleva bandera propia porque
 * `ensurePlaylist()` necesita distinguirlo de un error cualquiera para decidir
 * si vale la pena una relectura fresca — y, sobre todo, para NO crear nada.
 */
function errorIndeterminado(label, playlistName, causa) {
  const err = new Error(
    `[ocultos:${label}] no puedo confirmar si «${playlistName}» existe (${causa.message}): ` +
    `no toco el id guardado y NO creo ninguna playlist.`
  );
  err.ocultosIndeterminado = true;
  err.causa = causa;
  return err;
}

/**
 * @param {object} opts
 * @param {string} opts.lsKey          clave de localStorage (caché local)
 * @param {string} opts.playlistName   nombre exacto de la playlist privada
 * @param {(track:object)=>string|null} opts.keyOfTrack  clave a partir de una pista de la playlist
 * @param {string} opts.label          para los logs
 */
/**
 * Store SOLO local, con exactamente la misma superficie que `createHiddenStore`
 * (`has` / `size` / `values` / `synced` / `remember` / `ready` / `toggle` /
 * `clear`). Es para las listas que hoy no necesitan viajar entre máquinas —
 * "ya lo evalué" en #discover-artists — pero que mañana pueden querer hacerlo:
 * el día que se sincronicen, el cambio es reemplazar esta llamada por
 * `createHiddenStore` y darle un `playlistName`, sin tocar el que la usa.
 *
 * Por eso `remember(key, uri)` guarda las uris igual aunque acá no sirvan para
 * nada: son las que haría falta subir a la playlist en esa migración. Y por eso
 * desde v=205 también las PERSISTE: si el día de la migración el mapa está
 * vacío, la migración empieza con el mismo agujero que se acaba de tapar.
 *
 * @param {object} opts
 * @param {string} opts.lsKey  clave de localStorage
 * @param {string} opts.label  para los logs
 */
// Todas las playlists de ocultos se llaman «fonoteca · ocultos (algo)»:
// (sin clasificar), (skips), (descubrir) y (álbumes). Son almacenamiento
// interno de la app, no destinos: no tienen que aparecer en «Añadir a…».
export const HIDDEN_PLAYLIST_PREFIX = 'fonoteca · ocultos';

export function isHiddenPlaylistName(name) {
  return typeof name === 'string'
    && name.trim().toLowerCase().startsWith(HIDDEN_PLAYLIST_PREFIX);
}

export function createLocalStore({ lsKey, label }) {
  let keys = null;   // perezoso — ver el comentario de `loadLocal`
  let uriByKey = null;
  function ensureKeys() { if (!keys) keys = loadLocal(lsKey); return keys; }
  function ensureUris() { if (!uriByKey) uriByKey = loadUris(lsKey); return uriByKey; }
  // (v=339) Lo que trajo una copia en otra pestaña: ver `alLlegarUnaCopia`.
  alLlegarUnaCopia(() => {
    if (keys) unirConjuntoEnMemoria(keys, textoDeAhora(lsKey));
    if (uriByKey) unirMapaEnMemoria(uriByKey, textoDeAhora(urisKeyFor(lsKey)));
  });

  return {
    has(key) { return ensureKeys().has(key); },
    get size() { return ensureKeys().size; },
    values() { return [...ensureKeys()]; },
    // Siempre true: no hay nada remoto con lo que reconciliar, así que la vista
    // nunca tiene que esperar ni repintar por este store.
    get synced() { return true; },
    remember(key, uri) {
      if (!key || !uri) return;
      ensureUris();
      if (uriByKey.has(key)) return;
      uriByKey.set(key, uri);
      saveUris(lsKey, uriByKey);
    },
    /** No-op resuelto, para poder llamarlo igual que al store sincronizado. */
    ready() { return Promise.resolve(); },
    toggle(key, uri) {
      ensureKeys();
      const ahora = !keys.has(key);
      if (uri) this.remember(key, uri);
      if (ahora) keys.add(key); else keys.delete(key);
      saveLocal(lsKey, keys);
      return ahora;
    },
    /**
     * Marca sin togglear. `toggle` sobre algo ya marcado lo DESMARCA, y hay
     * flujos que solo saben «esto pasó a estar resuelto» (guardar un álbum,
     * likear sus pistas) y no pueden depender de en qué estado estaba.
     * @returns {boolean} true si esta llamada lo agregó
     */
    add(key, uri) {
      if (!key) return false;
      ensureKeys();
      if (uri) this.remember(key, uri);
      if (keys.has(key)) return false;
      keys.add(key);
      saveLocal(lsKey, keys);
      return true;
    },
    /**
     * Cambia una clave por otra sin tocar nada más. Local y punto: este store
     * no tiene playlist con la que reconciliar. Ver el `renameKey` del store
     * sincronizado, que es el que tiene la parte delicada.
     * @returns {boolean} true si `from` estaba y quedó como `to`
     */
    renameKey(from, to) {
      if (!from || !to || from === to) return false;
      ensureKeys();
      if (!keys.has(from)) return false;
      ensureUris();
      keys.delete(from);
      keys.add(to);
      saveLocal(lsKey, keys);
      const u = uriByKey.get(from);
      if (uriByKey.delete(from) && u && !uriByKey.has(to)) uriByKey.set(to, u);
      saveUris(lsKey, uriByKey);
      return true;
    },
    async clear() {
      keys = new Set();
      saveLocal(lsKey, keys);
      console.info(`[local:${label}] lista vaciada`);
    },
  };
}

/**
 * @param {object} opts
 * @param {string} opts.lsKey
 * @param {string} opts.playlistName
 * @param {(track:object)=>string|null} opts.keyOfTrack
 * @param {string} opts.label
 * @param {(key:string)=>string|null} [opts.uriFromKey]
 *        Deduce la uri de la propia clave, sin red. Para los stores cuya clave
 *        es el id de la pista: `uriDeTrackId`.
 * @param {(key:string)=>Promise<string|null>} [opts.recoverUri]
 *        Último recurso para las claves cuya uri no se puede deducir (álbumes,
 *        artistas): la busca y la CONFIRMA recalculando la clave. Devuelve null
 *        si no la puede confirmar — ver `util/hidden-recover.js`.
 * @param {number} [opts.reglasRecuperador]
 *        (v=252) Versión de las reglas de ese `recoverUri`. Este módulo congela
 *        las claves cuyo motivo el recuperador declaró definitivo, y las
 *        descongela en cuanto este número se mueve. Va por la puerta de entrada
 *        y no por un `import` a propósito: `hidden-sync` no tiene que saber
 *        QUIÉN recupera, solo con qué reglas se dictó el veredicto que guardó.
 */
export function createHiddenStore({ lsKey, playlistName, keyOfTrack, label, uriFromKey, recoverUri, reglasRecuperador = null }) {
  const reglasDelRecuperador = reglasRecuperador;
  let keys = null;   // perezoso — ver el comentario de `loadLocal`
  let uriByKey = null;   // clave → uri de la pista que la representa (persistido)
  let playlistId = null;
  let syncPromise = null;
  let synced = false;
  function ensureKeys() { if (!keys) keys = loadLocal(lsKey); return keys; }
  function ensureUris() { if (!uriByKey) uriByKey = loadUris(lsKey); return uriByKey; }
  // (v=339) Lo que trajo una copia en otra pestaña: ver `alLlegarUnaCopia`. Sobre
  // el mismo `Set`/`Map` (las únicas reasignaciones son las de `clear()`), así que
  // un `sync()` a mitad de camino no se rompe: ver «El `sync()` en vuelo» en
  // `CLAUDE.md`.
  alLlegarUnaCopia(() => {
    if (keys) unirConjuntoEnMemoria(keys, textoDeAhora(lsKey));
    if (uriByKey) unirMapaEnMemoria(uriByKey, textoDeAhora(urisKeyFor(lsKey)));
  });

  // (v=299) Un `sync()` que estaba bajando la lista cuando arrancó una
  // escritura no guarda lo que bajó: es la foto de ANTES, y guardarla rehace el
  // caché que la escritura acaba de borrar. (v=300) Y tampoco si al empezar o
  // al terminar de bajar había una escritura EN VUELO: ver `escriturasDe()`.

  /** Antes de CADA escritura en la playlist: el caché de items se borra, nunca se parchea. */
  async function antesDeEscribir(id) {
    const e = escriturasDe(id);
    e.empezadas++;
    e.enVuelo++;
    await borrarItemsGuardados(id);
  }

  /** Cuando la escritura terminó, bien o mal. Va siempre en un `finally`. */
  function despuesDeEscribir(id) {
    escriturasDe(id).enVuelo--;
  }

  // Claves que están en local pero todavía no subieron (sin uri conocida). No se
  // pierden NUNCA: se reintenta subirlas en cada sync, se anotan en disco
  // (`ocultos_sin_uri_v1`) y se avisan. Lo que no se hace jamás es descartarlas.
  const pendingNoUri = new Set();
  // Un aviso por MENSAJE y por sesión: `sync()` corre en cada entrada a la
  // vista y tres toasts iguales seguidos son ruido, no información.
  //
  // ⚠️ Hasta v=228 deduplicaba por TIPO (`'warning'`), así que todos los avisos
  // amarillos de este store compartían UN solo cupo por sesión. El de
  // `3vil reflection||osamason` (irrecuperable, sale en cada carga) se lo comía
  // al entrar, y cualquier otro fallo —una resubida, un sync que no llegó a
  // Spotify— quedaba solo en `console.warn`, que la extensión no captura y no ve
  // nadie. El mismo patrón de siempre: un aviso que existe pero no sale da la
  // misma cara que no tener nada que avisar.
  const avisados = new Set();

  function avisar(mensaje, tipo) {
    const clave = `${tipo}\u0000${mensaje}`;
    if (avisados.has(clave)) return;
    avisados.add(clave);
    try { showToast(mensaje, tipo); } catch { /* sin DOM (tests) */ }
  }

  /** La uri con la que se puede representar `key`, sin tocar la red. */
  function uriDe(key) {
    const guardada = ensureUris().get(key);
    if (guardada) return guardada;
    const deducida = uriFromKey ? uriFromKey(key) : null;
    return deducida || null;
  }

  function recordarUri(key, uri) {
    if (!key || !uri) return false;
    ensureUris();
    if (uriByKey.get(key) === uri) return false;
    uriByKey.set(key, uri);
    return true;
  }

  function renombrarLocal(from, to, motivo = null) {
    if (!from || !to || from === to) return false;
    ensureKeys();
    if (!keys.has(from)) return false;
    ensureUris();
    const yaEstaba = keys.has(to);
    keys.delete(from);
    keys.add(to);
    saveLocal(lsKey, keys);

    const u = uriByKey.get(from);
    uriByKey.delete(from);
    if (u && !uriByKey.has(to)) uriByKey.set(to, u);
    saveUris(lsKey, uriByKey);

    // La vieja deja de existir: sacarla del registro de pendientes o quedaría
    // ahí para siempre. La nueva hereda el estado real — si no tiene uri,
    // sigue sin poder subir y el `sync()` la va a reintentar con `recoverUri`.
    olvidarSinUri([from]);
    if (!uriByKey.has(to)) marcarSinUri([to]);

    const nota = motivo || (yaEstaba ? 'la nueva ya existía: la vieja era un duplicado' : null);
    anotarIncidencia({ store: lsKey, label, tipo: 'clave-renombrada', claves: [from, to], nota });
    console.info(`[ocultos:${label}] clave renombrada: «${from}» → «${to}»${nota ? ` (${nota})` : ''}`);
    return true;
  }

  function marcarSinUri(claves) {
    if (!claves.length) return;
    const reg = leerSinUri();
    const ahora = Date.now();
    for (const k of claves) {
      pendingNoUri.add(k);
      const id = `${lsKey}::${k}`;
      reg[id] = reg[id] || { desde: new Date(ahora).toISOString(), intentos: 0, ultimoIntento: null };
    }
    guardarSinUri(reg);
  }

  function olvidarSinUri(claves) {
    const reg = leerSinUri();
    let tocado = false;
    for (const k of claves) {
      pendingNoUri.delete(k);
      const id = `${lsKey}::${k}`;
      if (id in reg) { delete reg[id]; tocado = true; }
    }
    if (tocado) guardarSinUri(reg);
  }

  /** El veredicto guardado de una clave, o `{}` si no tiene ninguno. */
  function veredictoDe(key) {
    return leerSinUri()[`${lsKey}::${key}`] || {};
  }

  /**
   * ¿Está congelada esta clave? Solo si el recuperador dijo «definitivo» Y lo
   * dijo con las MISMAS reglas que corren hoy. En cuanto el recuperador sube su
   * `reglas`, el sello deja de valer y la clave se vuelve a mirar una vez: un
   * arreglo de código puede destrabar lo que Spotify no iba a destrabar nunca.
   */
  function congelada(key) {
    const r = veredictoDe(key);
    return !!(r.definitivo && r.reglas != null && r.reglas === reglasDelRecuperador);
  }

  function tocaReintentar(key) {
    const r = veredictoDe(key);
    if (!r.ultimoIntento) return true;
    if (congelada(key)) return false;
    // Venía congelada, pero con reglas VIEJAS: se reevalúa ya, sin esperar la
    // ventana de 24 h. El sentido del descongelado es que el arreglo se pruebe
    // cuando llega, no al día siguiente. (Sin sello no entra acá: eso cae en la
    // ventana normal, que es el comportamiento de siempre y no gasta de más.)
    if (r.definitivo && r.reglas != null) return true;
    return Date.now() - Date.parse(r.ultimoIntento) > REINTENTO_MS;
  }

  /**
   * El texto con el que se nombra un fracaso, y **el mismo en todas las cargas**.
   *
   * ⚠️ Esto no es cosmética: `tocaAvisar` compara el texto de hoy con el del
   * último aviso, así que si la carga que dicta el veredicto lo escribiera de una
   * forma y las siguientes de otra, cada carga parecería una noticia nueva y el
   * ruido volvería intacto. Por eso el sufijo se decide por el ESTADO guardado, y
   * no por qué rama del `if` estamos.
   */
  function textoDelMotivo(key, motivo) {
    const base = motivo || 'no se pudo confirmar ningún candidato';
    return congelada(key) ? `${base} (motivo definitivo: no se vuelve a buscar)` : base;
  }

  function anotarIntento(key) {
    const reg = leerSinUri();
    const id = `${lsKey}::${key}`;
    const prev = reg[id] || { desde: new Date().toISOString(), intentos: 0 };
    reg[id] = { ...prev, intentos: (prev.intentos || 0) + 1, ultimoIntento: new Date().toISOString() };
    guardarSinUri(reg);
  }

  /**
   * Guarda el veredicto de un intento que no dio uri. `res` es lo que devolvió
   * `recoverUri`: si trae `definitivo` y `reglas`, esta clave queda congelada.
   *
   * ⚠️ Se guarda el `motivo` además del flag porque es lo que el panel de
   * `#debug` va a mostrar en las cargas siguientes, cuando ya no se busque nada:
   * sin él, un huérfano congelado diría «no se pudo» y se callaría el por qué.
   */
  function anotarVeredicto(key, res) {
    if (!res || typeof res !== 'object') return;
    const reg = leerSinUri();
    const id = `${lsKey}::${key}`;
    const prev = reg[id];
    if (!prev) return;
    reg[id] = {
      ...prev,
      motivo: res.motivo || null,
      definitivo: !!res.definitivo,
      reglas: res.definitivo ? (res.reglas ?? null) : null,
    };
    if (res.definitivo && res.reglas == null) {
      // El recuperador dice «definitivo» pero no sella con qué reglas. Sin sello
      // no se congela: es preferible gastar una búsqueda al día que dejar una
      // clave muda para siempre por un descuido de quien la clasificó.
      console.warn(`[ocultos:${label}] «${key}» vino marcada como definitiva SIN \`reglas\`: no la congelo.`);
    }
    guardarSinUri(reg);
  }

  /**
   * ¿Hay que avisarle a Ian de esta clave, o es la misma noticia de ayer?
   *
   * Se avisa cuando el motivo CAMBIA (incluida la primera vez, que es cuando no
   * hay ninguno guardado) y, si no cambió, cada `RECORDATORIO_MS`. Esto es lo
   * que mata el ruido: para una clave congelada el texto del motivo es el MISMO
   * en cada carga, así que no vuelve a avisar. Hasta v=251 el texto alternaba
   * entre el motivo real y «ya se intentó hace menos de 24 h», y por eso
   * `3vil reflection` generó 20 incidencias y 20 toasts.
   */
  function tocaAvisar(key, motivo) {
    const r = veredictoDe(key);
    if (r.avisadoMotivo !== motivo) return true;
    if (!r.avisadoEn) return true;
    return Date.now() - Date.parse(r.avisadoEn) > RECORDATORIO_MS;
  }

  function marcarAvisado(claves, motivos) {
    if (!claves.length) return;
    const reg = leerSinUri();
    const ahora = new Date().toISOString();
    for (const k of claves) {
      const id = `${lsKey}::${k}`;
      if (reg[id]) reg[id] = { ...reg[id], avisadoMotivo: motivos[k] || null, avisadoEn: ahora };
    }
    guardarSinUri(reg);
  }

  /**
   * Total real de items de una playlist. `/me/playlists` NO lo trae fiable
   * desde la migración de la API (el objeto pasó a exponer `items`, no
   * `tracks`), así que se pide aparte. Es 1 request y solo se usa para
   * desempatar duplicadas, que es un caso raro.
   */
  async function totalDeItems(id) {
    try {
      const r = await spotifyFetch(`/playlists/${id}/items?limit=1`);
      return r?.total ?? 0;
    } catch { return 0; }
  }

  async function findPlaylist({ force = false } = {}) {
    // Primero el await del user id: deja `fonoteca_last_user_id` escrito, que es
    // de donde `prefKey()` saca el prefijo.
    const me = await getCurrentUserId();

    const guardado = leerIdGuardado(lsKey);
    // ¿Quedó CONFIRMADO que la playlist guardada no sirve? Es distinto de «no
    // pude preguntar», y de esa distinción depende que no se cree una duplicada.
    let confirmado = false;
    let sinRespuesta = null;
    if (guardado) {
      try {
        const p = await spotifyFetch(`/playlists/${guardado}?fields=id,name,owner(id),snapshot_id`);
        // (v=299) `snapshotFresco` es el ÚNICO snapshot que `sync()` acepta para
        // usar el caché de items: el de esta respuesta, recién pedida por id.
        // El camino por nombre de abajo no lo pone nunca. Ver «El caché de los
        // items de la playlist espejo», arriba.
        if (p?.id && p.owner?.id === me) return { ...p, snapshotFresco: p.snapshot_id || null };
        // Spotify CONTESTÓ y lo que contestó dice que no es tuya. Eso es una
        // respuesta, no un fallo: el id guardado ya no vale y se tira.
        console.warn(`[ocultos:${label}] la playlist guardada ${guardado} ya no es tuya; vuelvo a buscarla por nombre`);
        olvidarId(lsKey);
        confirmado = true;
      } catch (e) {
        if (esRespuestaDeQueNoExiste(e)) {
          console.warn(`[ocultos:${label}] la playlist guardada ${guardado} ya no existe (404); vuelvo a buscarla por nombre`);
          olvidarId(lsKey);
          confirmado = true;
        } else {
          // No hubo respuesta: corte de red, 5xx agotado, 429, 401, 403… El id
          // guardado SE CONSERVA. Es el único atajo a la playlist espejo y la
          // única cosa que la ata cuando el nombre ya no coincide (si Ian la
          // renombró en Spotify, el nombre no la encuentra y el id sí).
          sinRespuesta = e;
          console.warn(`[ocultos:${label}] no pude preguntar por la playlist guardada ${guardado} (${e.message}): CONSERVO el id y pruebo por nombre`);
        }
      }
    }

    const playlists = await getAllUserPlaylists(null, { force });
    const target = normName(playlistName);
    // normName recorta: un nombre con espacios al final sigue coincidiendo.
    const candidatas = playlists.filter(p => p.owner?.id === me && normName(p.name) === target);
    if (!candidatas.length) {
      // ⚠️ `null` significa «CONFIRMO que no existe», y es lo que habilita a
      // `ensurePlaylist()` a crearla. Si el id guardado quedó sin respuesta, no
      // hay ninguna confirmación de nada: puede existir perfectamente y estar
      // inalcanzable, o estar renombrada (y entonces el nombre no la encuentra
      // NUNCA, con red o sin ella). Devolver `null` acá es lo que convertiría un
      // corte de red en una playlist espejo DUPLICADA en la cuenta de Ian.
      if (sinRespuesta) throw errorIndeterminado(label, playlistName, sinRespuesta);
      return null;
    }

    let elegida = candidatas[0];
    if (candidatas.length > 1) {
      const totales = await Promise.all(candidatas.map(p => totalDeItems(p.id)));
      let mejor = 0;
      totales.forEach((t, i) => { if (t > totales[mejor]) mejor = i; });
      elegida = candidatas[mejor];
      console.warn(
        `[ocultos:${label}] hay ${candidatas.length} playlists llamadas «${playlistName}»: ` +
        candidatas.map((p, i) => `${p.id} (${totales[i]} items)`).join(', ') +
        `. Uso la de MÁS items (${elegida.id}) y NO creo ninguna. Hay que fusionarlas a mano: ` +
        `lo que esté en las otras no se ve desde la app.`
      );
    }
    // ⚠️ El id guardado NO se pisa con el que salió del nombre si no se pudo
    // comprobar el guardado. Las dos son playlists reales y tuyas, así que para
    // ESTA sesión da igual cuál se use; lo que no da igual es dejar escrito un
    // puntero nuevo apoyado en que el viejo «no contestó». Si el guardado estaba
    // bien y había dos con el mismo nombre, pisarlo muda el almacén de playlist.
    if (!guardado || confirmado || elegida.id === guardado) {
      guardarId(lsKey, elegida.id);
    } else {
      console.warn(`[ocultos:${label}] encontré «${playlistName}» por nombre (${elegida.id}) pero el id guardado (${guardado}) quedó sin comprobar: lo dejo como está y uso la encontrada solo para esta sesión`);
    }
    return elegida;
  }

  async function ensurePlaylist() {
    if (playlistId) return playlistId;
    let found = null;
    try {
      found = await findPlaylist();
    } catch (e) {
      // Un indeterminado del primer intento no es el final del camino: la
      // relectura fresca de abajo todavía puede confirmar. Lo que no se puede es
      // seguir de largo hasta `createPlaylist` — y eso lo garantiza que el
      // `findPlaylist({ force: true })` de abajo vuelva a tirar si sigue sin saber.
      if (!e?.ocultosIndeterminado) throw e;
    }
    if (found) { playlistId = found.id; return playlistId; }

    // Antes de crear, releer FRESCO. El cache de `getAllUserPlaylists` dura
    // horas: una playlist creada hace un rato (en la otra compu, o a mano en la
    // app de Spotify) no está en la lista cacheada, y crearíamos una SEGUNDA con
    // el mismo nombre. Ese es exactamente el camino por el que aparecieron las
    // duplicadas, así que la relectura no es defensiva de más.
    invalidateOwnPlaylists();
    const otraVez = await findPlaylist({ force: true });
    if (otraVez) { playlistId = otraVez.id; return playlistId; }

    // ⚠️ Solo se llega acá con una CONFIRMACIÓN de que no existe: las dos
    // llamadas de arriba devuelven `null` únicamente cuando pudieron preguntar
    // —el 404 del id guardado o su ausencia, más una lista de playlists leída
    // de verdad (`force: true` saltea el caché de 24 h)— y tiran en cuanto
    // alguna de las dos cosas no se pudo averiguar. Crear una playlist espejo
    // es irreversible desde la app (no se pueden borrar por API) y se ve en la
    // cuenta real de Ian: es el último sitio del módulo donde vale adivinar.
    const created = await createPlaylist(playlistName, PLAYLIST_DESC, false);
    playlistId = created.id;
    guardarId(lsKey, created.id);
    console.info(`[ocultos:${label}] playlist creada: ${playlistName} (${playlistId})`);
    return playlistId;
  }

  /**
   * Reconcilia localStorage con la playlist. La unión gana: nada se pierde ni
   * cuando el navegador está vacío (llega todo de la playlist) ni cuando la
   * playlist todavía no existe (se sube lo que había local — la migración).
   *
   * Y desde v=205 la unión además CUENTA: lo que está solo en local se separa
   * en tres montones —lo que la playlist perdió, lo que nunca llegó a subir y
   * lo que no se puede representar— y cada uno se avisa por su nombre. Antes
   * los tres caían en el mismo silencio.
   */
  async function sync() {
    ensureKeys();
    ensureUris();
    // Foto de lo que YA sabíamos antes de mirar la playlist. Es lo que permite
    // distinguir «esto estuvo en la playlist y ya no está» de «esto nunca
    // llegó a subir»: sin la foto, después de re-aprender las uris de los items
    // remotos los dos casos son indistinguibles.
    const sabidasAlEmpezar = new Set(uriByKey.keys());
    const existing = await findPlaylist();

    if (!existing) {
      // Sin playlist: si no hay nada local tampoco, no creamos nada todavía.
      if (keys.size === 0) { synced = true; return; }
      playlistId = await ensurePlaylist();
      tocarMarcaDesdeCopia(m => dejarEnLaMarca(m, lsKey, new Set(keys)));
      await reconciliar([...keys], sabidasAlEmpezar);
      synced = true;
      return;
    }

    playlistId = existing.id;
    // (v=299) Solo se baja si el snapshot cambió, falta o el caché venció. Sin
    // `snapshotFresco` (encontrada por nombre) se baja entera y NO se guarda.
    const snapshot = existing.snapshotFresco || null;
    let items = await leerItemsGuardados(playlistId, snapshot);
    if (!items) {
      const escrituras = escriturasDe(playlistId);
      const antes = escrituras.empezadas;
      const enVueloAlEmpezar = escrituras.enVuelo;
      items = await getAllPlaylistItems(playlistId, null, { useCache: false });
      if (antes === escrituras.empezadas && enVueloAlEmpezar === 0 && escrituras.enVuelo === 0) {
        await guardarItems(playlistId, snapshot, items);
      }
    }

    const remote = new Set();
    const claveDeUri = new Map();   // uri → la clave que esa pista reconstruye
    let sinClave = 0;
    for (const it of items) {
      const t = it?.item || it?.track;
      if (!t) continue;
      const k = keyOfTrack(t);
      if (!k) { sinClave++; continue; }
      remote.add(k);
      const uri = t.uri || (t.id ? `spotify:track:${t.id}` : null);
      if (uri) { recordarUri(k, uri); if (!claveDeUri.has(uri)) claveDeUri.set(uri, k); }
    }

    // ── Claves viejas: la pista ya está, con OTRO nombre (v=210) ──────────────
    //
    // Si una clave local no está en la playlist pero su uri representativa SÍ
    // —y ahí dentro reconstruye otra clave—, entonces esa clave local está
    // vieja: el oculto ya viaja, solo que bajo el nombre que `keyOfTrack` da
    // hoy. Es la prueba más dura que hay de que dos claves son el mismo disco,
    // porque una pista pertenece a un álbum y a uno solo.
    //
    // ⚠️ Sin esto se re-sube la pista en CADA sync y la playlist acumula
    // duplicados sin fin: `reconciliar` la ve como «la playlist perdió un
    // oculto del que conozco la uri» y la vuelve a añadir, y al sync siguiente
    // la clave vieja sigue sin coincidir. Medido en la playlist de descubrir de
    // Ian al desplegar v=210: 4 pistas duplicadas, una más por sync.
    //
    // Renombrar y no borrar, por la regla de siempre: un oculto no se descarta.
    for (const k of [...ensureKeys()]) {
      if (remote.has(k)) continue;
      const u = uriDe(k);
      if (!u) continue;
      const real = claveDeUri.get(u);
      if (!real || real === k) continue;
      renombrarLocal(k, real, 'su pista ya estaba en la playlist con otra clave');
    }
    if (sinClave) {
      // Una pista en la playlist de la que no sale ninguna clave es un oculto
      // que la app no puede ver. No se toca (borrarla sería descartar dato),
      // pero tiene que decirlo.
      console.warn(`[ocultos:${label}] ${sinClave} pista(s) de «${playlistName}» no dan ninguna clave: están en la playlist pero la vista no las ve como ocultas. No toco nada.`);
    }

    const onlyLocal = [...keys].filter(k => !remote.has(k));
    // (v=335) Lo que ya está en la playlist, o ya no está oculto, sale de la marca de la copia.
    tocarMarcaDesdeCopia(m => dejarEnLaMarca(m, lsKey, new Set(onlyLocal)));

    // La unión es el estado nuevo.
    for (const k of remote) keys.add(k);
    saveLocal(lsKey, keys);
    // Las claves que sí están en la playlist ya no son «pendientes».
    olvidarSinUri([...remote]);
    saveUris(lsKey, uriByKey);

    if (onlyLocal.length) {
      await reconciliar(onlyLocal, sabidasAlEmpezar);
    }
    synced = true;
    console.info(`[ocultos:${label}] ${keys.size} ocultos (${remote.size} de la playlist, ${onlyLocal.length} solo en este navegador)`);
  }

  /**
   * Qué hacer con las claves que están en local y NO en la playlist.
   *
   * Regla dura: de acá no sale ninguna clave descartada. O sube, o queda
   * anotada y avisada. Ante la duda gana lo que preserve el dato.
   */
  async function reconciliar(claves, sabidasAlEmpezar) {
    // Una clave que dejó de estar en el caché local mientras corría el `sync()`
    // ya no es un oculto pendiente: no hay que subirla ni anotarla como
    // «sin uri», o quedaría en el registro para siempre sin que nadie la pueda
    // sacar. Pasa de verdad — la migración de claves de `#discover-artists`
    // (v=210) corre cuando llega la discografía, que es justo mientras el
    // `sync()` de esta vista está a mitad de camino.
    const onlyLocal = claves.filter(k => ensureKeys().has(k));
    // 1. Las que la playlist PERDIÓ: teníamos su uri guardada de antes, o sea
    //    que en algún momento estuvieron representadas, y hoy no están. Este es
    //    el caso de «La La La», el que hasta v=204 no dejaba ninguna huella.
    const perdidas = onlyLocal.filter(k => sabidasAlEmpezar.has(k) && uriDe(k));
    // 2. Las que nunca subieron pero se pueden representar ya (uri deducida de
    //    la clave, o aprendida en esta sesión al ocultarlas).
    const porSubir = onlyLocal.filter(k => !sabidasAlEmpezar.has(k) && uriDe(k));
    // 3. Las que no se pueden representar con lo que hay en el navegador.
    const sinUri = onlyLocal.filter(k => !uriDe(k));
    // (v=335) De las «perdidas», las que llegaron con «Importar todo» nunca
    // estuvieron en la playlist: se avisan aparte, DESPUÉS de subirlas. Solo
    // cambia el aviso: `subir` (abajo) sigue llevando `perdidas` entera. Las de
    // la copia se cuentan abajo, sobre `subir` (v=338).
    const marcadas = clavesDeLaMarca(leerMarcaDesdeCopia(), lsKey);
    const perdidasDeVerdad = perdidas.filter(k => !marcadas.has(k));

    if (perdidasDeVerdad.length) {
      console.warn(
        `[ocultos:${label}] «${playlistName}» perdió ${perdidasDeVerdad.length} oculto(s) que este navegador sí tiene, ` +
        `y de los que ya conocía la uri. Los vuelvo a subir: ${perdidasDeVerdad.join(', ')}`
      );
      anotarIncidencia({ store: lsKey, label, tipo: 'resubida', claves: perdidasDeVerdad });
      avisar(
        perdidasDeVerdad.length === 1
          ? `«${label}»: un oculto había desaparecido de la playlist. Lo he vuelto a subir.`
          : `«${label}»: ${perdidasDeVerdad.length} ocultos habían desaparecido de la playlist. Los he vuelto a subir.`,
        'warning'
      );
    }

    // 4. Recuperación: buscar la uri de las que no la tienen y CONFIRMARLA.
    //    Solo para las claves que no son un id de pista —esas ya cayeron en
    //    `porSubir`— y con tope, que cada una cuesta 1-2 requests.
    const recuperadas = [];
    const irrecuperables = [];
    // El POR QUÉ de cada una que no se pudo. Sin esto el aviso dice «no puedo» y
    // se queda ahí, que es medio silencio: no se sabe si es un fallo de red, un
    // álbum que ya no existe o una clave que no se puede reconciliar nunca.
    const motivos = {};
    if (sinUri.length) {
      marcarSinUri(sinUri);
      let gastadas = 0;
      for (const k of sinUri) {
        if (!recoverUri) { motivos[k] = 'esta vista no sabe reconstruir uris'; irrecuperables.push(k); continue; }
        if (gastadas >= MAX_RECUPERACIONES_POR_SYNC) { motivos[k] = 'sin cupo de búsquedas en este sync, se reintenta en el próximo'; irrecuperables.push(k); continue; }
        if (!tocaReintentar(k)) {
          // (v=252) Dos razones distintas para no buscar, y se dicen distinto:
          // la ventana de 24 h es una espera; un motivo definitivo es un punto
          // final. Y el texto del definitivo es el motivo REAL guardado, no
          // «ya se intentó»: así el panel de `#debug` sigue diciendo por qué, y
          // `tocaAvisar` ve el mismo texto que ayer y se calla.
          motivos[k] = congelada(k)
            ? textoDelMotivo(k, veredictoDe(k).motivo)
            : 'ya se intentó hace menos de 24 h';
          irrecuperables.push(k);
          continue;
        }
        gastadas++;
        anotarIntento(k);
        try {
          if (gastadas > 1) await new Promise(r => setTimeout(r, PAUSA_ENTRE_BUSQUEDAS));
          // `recoverUri` puede devolver `{ uri, motivo, definitivo, reglas }` o
          // una uri suelta.
          const res = await recoverUri(k);
          const uri = (res && typeof res === 'object') ? res.uri : res;
          if (uri) { recordarUri(k, uri); recuperadas.push(k); }
          else {
            // El veredicto PRIMERO: `textoDelMotivo` pregunta por el estado ya
            // guardado, así que el texto de esta carga sale idéntico al de las
            // siguientes y el aviso no se repite.
            anotarVeredicto(k, res);
            motivos[k] = textoDelMotivo(k, res && typeof res === 'object' ? res.motivo : null);
            irrecuperables.push(k);
          }
        } catch (e) {
          console.warn(`[ocultos:${label}] la búsqueda para recuperar «${k}» falló: ${e.message}`);
          // ⚠️ Un fallo de búsqueda NO sella nada: un 429 o un corte de red no
          // dicen nada del catálogo. Si la clave venía congelada de antes, el
          // sello viejo se queda; si no, mañana se reintenta.
          motivos[k] = `la búsqueda falló: ${e.message}`;
          irrecuperables.push(k);
        }
      }
      if (recuperadas.length) {
        console.info(`[ocultos:${label}] uri recuperada y confirmada para ${recuperadas.length} clave(s): ${recuperadas.join(', ')}`);
        anotarIncidencia({ store: lsKey, label, tipo: 'recuperada', claves: recuperadas });
      }
    }

    const subir = [...perdidas, ...porSubir, ...recuperadas];
    // (v=338) Lo de la copia sale de las TRES vías, no solo de `perdidas`: una
    // clave de la copia sin su par en `_uris` entra por `porSubir` (uri deducida
    // del id de pista, o traída por la unión de la otra pestaña mientras este
    // `sync()` bajaba la playlist) y una de álbum o artista sin uri, por
    // `recuperadas`. Hasta v=337 esas subían a la cuenta en silencio. Solo cambia
    // el aviso, la incidencia y la marca: `subir` no se toca.
    const deLaCopia = subir.filter(k => marcadas.has(k));
    if (subir.length) await pushMissing(subir);

    // (v=335) `pushMissing` volvió sin tirar: las de la copia ya están en la
    // playlist. Si tiró, no se llega acá y quedan en la marca para el próximo.
    if (deLaCopia.length) {
      console.info(`[ocultos:${label}] subidos a «${playlistName}» ${deLaCopia.length} oculto(s) que llegaron con «Importar todo»: ${deLaCopia.join(', ')}`);
      anotarIncidencia({ store: lsKey, label, tipo: 'desde-copia', claves: deLaCopia });
      avisar(
        deLaCopia.length === 1
          ? `«${label}»: he subido a tu playlist de Spotify un oculto que venía de tu copia.`
          : `«${label}»: he subido a tu playlist de Spotify ${deLaCopia.length} ocultos que venían de tu copia.`,
        'info'
      );
      tocarMarcaDesdeCopia(m => sacarDeLaMarca(m, lsKey, deLaCopia));
    }

    if (irrecuperables.length) {
      // El `console.warn` lista SIEMPRE los dos grupos: es gratis y es el rastro
      // en papel del mecanismo. Lo que se recorta es la incidencia y el toast.
      const nuevas = irrecuperables.filter(k => tocaAvisar(k, motivos[k]));
      const calladas = irrecuperables.filter(k => !nuevas.includes(k));
      console.warn(
        `[ocultos:${label}] ${irrecuperables.length} oculto(s) siguen SIN poder representarse en la playlist: ` +
        `viven solo en este navegador y se perderían si borras sus datos. ` +
        `Quedan anotados en localStorage['${prefKey(SIN_URI_KEY)}'] y NO se descarta ninguno` +
        (calladas.length ? ` (${calladas.length} sin novedad desde el último aviso: no vuelven a avisar)` : '') + ':\n' +
        irrecuperables.map(k => `  · ${k} — ${motivos[k] || 'sin motivo'}`).join('\n')
      );
      // (v=252) Incidencia y toast SOLO por lo que cambió de estado. Con el
      // registro de Ian del 27/09 esto saca 20 de las 41 incidencias: las de
      // `3vil reflection||osamason`, que decía lo mismo desde el 05/09.
      if (nuevas.length) {
        anotarIncidencia({
          store: lsKey, label, tipo: 'sin-uri', claves: nuevas,
          motivos: Object.fromEntries(nuevas.map(k => [k, motivos[k]])),
          ...(calladas.length ? { silenciados: calladas.length } : {}),
        });
        avisar(
          nuevas.length === 1
            ? `«${label}»: un oculto vive solo en este navegador y no se ha podido subir a la playlist. Míralo en #debug → «Salud de los ocultos»: no se ha descartado.`
            : `«${label}»: ${nuevas.length} ocultos viven solo en este navegador y no se han podido subir a la playlist. Míralos en #debug → «Salud de los ocultos»: no se ha descartado ninguno.`,
          'warning'
        );
        marcarAvisado(nuevas, motivos);
      }
    }
  }

  /**
   * Sube a la playlist las claves que se puedan representar.
   *
   * ⚠️ Hasta v=204 esta función cortaba con `if (!uris.length) return;` ANTES de
   * loguear nada: si ninguna pendiente tenía uri no salía ni un `console.info`.
   * Y el `pendingNoUri.delete(k)` de abajo recorría la lista ENTERA cuando había
   * al menos una uri, así que borraba también las que no habían subido — la
   * única cuenta que existía de lo atascado se limpiaba sola.
   */
  async function pushMissing(list) {
    const uris = [];
    const subidas = [];
    const sin = [];
    for (const k of list) {
      const uri = uriDe(k);
      if (uri) { uris.push(uri); subidas.push(k); recordarUri(k, uri); }
      else sin.push(k);
    }
    if (sin.length) marcarSinUri(sin);

    if (!uris.length) {
      console.warn(`[ocultos:${label}] ninguna de las ${list.length} clave(s) pendientes tiene uri: no subo nada, y tampoco descarto nada.`);
      return;
    }

    const id = await ensurePlaylist();
    await antesDeEscribir(id);
    try { await addTracksToPlaylist(id, uris); } finally { despuesDeEscribir(id); }
    olvidarSinUri(subidas);
    saveUris(lsKey, uriByKey);
    console.info(`[ocultos:${label}] subidas ${uris.length} pistas a ${playlistName}`);
  }

  /**
   * Foto del estado real: qué hay en local, qué hay en la playlist y qué
   * claves están en local y no en la playlist (las huérfanas). Solo lee.
   */
  async function auditar() {
    ensureKeys();
    ensureUris();
    const local = [...keys];
    const fila = {
      label, lsKey, playlistName,
      playlistId: leerIdGuardado(lsKey),
      local: local.length,
      items: 0, enPlaylist: 0, sinClave: 0,
      huerfanas: [], soloRemoto: [], sinUri: [],
      error: null,
    };
    try {
      const p = await findPlaylist();
      if (!p) { fila.playlistId = null; fila.huerfanas = local.slice(); }
      else {
        fila.playlistId = p.id;
        const items = await getAllPlaylistItems(p.id, null, { useCache: false });
        fila.items = items.length;
        const remote = new Set();
        for (const it of items) {
          const t = it?.item || it?.track;
          if (!t) continue;
          const k = keyOfTrack(t);
          if (!k) { fila.sinClave++; continue; }
          remote.add(k);
        }
        fila.enPlaylist = remote.size;
        fila.huerfanas = local.filter(k => !remote.has(k));
        fila.soloRemoto = [...remote].filter(k => !keys.has(k));
      }
    } catch (e) { fila.error = e.message; }
    fila.sinUri = fila.huerfanas.filter(k => !uriDe(k));
    // (v=252) El panel tiene que poder distinguir «esto se sigue intentando» de
    // «esto no se va a poder nunca y ya dejé de intentarlo». Si no se ve la
    // diferencia, congelar en silencio es peor que el ruido que vino a arreglar.
    fila.detalleSinUri = fila.sinUri.map(k => {
      const r = veredictoDe(k);
      return {
        key: k,
        motivo: r.motivo || null,
        definitivo: congelada(k),
        intentos: r.intentos || 0,
        desde: r.desde || null,
      };
    });
    return fila;
  }

  REGISTRO.push({ lsKey, label, auditar });

  function ready() {
    if (!syncPromise) {
      syncPromise = sync().catch(e => {
        console.warn(`[ocultos:${label}] sync falló, sigo con el caché local:`, e.message);
        syncPromise = null;   // que se pueda reintentar
      });
    }
    return syncPromise;
  }

  /**
   * Oculta (o devuelve) varias claves de una, con la acción DICHA y no con
   * `toggle` (v=228).
   *
   * `toggle` invierte: sobre un lote mezclado devolvería unos y ocultaría
   * otros. Acá una clave que ya está en el estado pedido no se toca y sale en
   * `yaEstaban`, así que el lote es idempotente: repetirlo no deshace nada.
   *
   * Y a diferencia de `toggle`, **espera a Spotify y no marca en local lo que no
   * llegó a la playlist**. En un lote el usuario está mirando el resultado: lo
   * que falla se le devuelve con su motivo en vez de quedarse oculto solo en
   * este navegador, que es de donde sale el aviso de «Salud de los ocultos».
   *
   * Las uris van en UN request por tanda de 100 (no uno por clave, como
   * `toggle`). Si una tanda falla, fallan todas las suyas, con el mismo motivo.
   *
   * @param {Array<{key: string, uri?: string|null}>} entradas
   * @param {boolean} ocultar  true = ocultar, false = devolver
   * @returns {Promise<{hechas: string[], yaEstaban: string[], fallidas: Array<{key: string, motivo: string}>}>}
   */
  async function fijarVarios(entradas, ocultar) {
    // Sin el sync, `uriDe` no conoce las uris de lo que ya está en la playlist y
    // «devolver» dejaría la pista allí: volvería en el sync siguiente.
    await ready();
    ensureKeys();
    ensureUris();
    const hechas = [];
    const yaEstaban = [];
    const fallidas = [];
    const conUri = [];   // [{key, uri}]
    const vistas = new Set();

    for (const { key, uri } of entradas) {
      if (!key || vistas.has(key)) continue;
      vistas.add(key);
      if (keys.has(key) === ocultar) { yaEstaban.push(key); continue; }
      const u = ocultar ? (uri || uriDe(key)) : uriDe(key);
      if (u) { conUri.push({ key, uri: u }); continue; }
      if (ocultar) {
        fallidas.push({ key, motivo: 'no hay ninguna pista con la que representarlo en la playlist' });
      } else {
        // Oculto que nunca llegó a la playlist: no hay nada que quitar allí.
        keys.delete(key);
        olvidarSinUri([key]);
        hechas.push(key);
      }
    }
    // (v=339) Guardar ANTES del primer `await`: si entre dos esperas llega una
    // copia de otra pestaña (`alLlegarUnaCopia`), la unión lee `localStorage`, y
    // lo quitado acá tiene que estar ya quitado allí. Es la regla de la unión:
    // después de borrar de `keys`/`uriByKey`, guardar antes del siguiente
    // `await` (y antes de cerrar la vuelta de un bucle con un `await`). La
    // vigila `tests/copia-cada-await.test.mjs` (R, leyendo este archivo; B, con
    // el mensaje inyectado en cada punto de espera).
    if (hechas.length) { saveLocal(lsKey, keys); saveUris(lsKey, uriByKey); }

    if (conUri.length) {
      let id = null;
      try {
        id = await ensurePlaylist();
      } catch (e) {
        for (const { key } of conUri) fallidas.push({ key, motivo: `no he podido abrir «${playlistName}»: ${e.message}` });
      }
      for (let i = 0; id && i < conUri.length; i += 100) {
        const tanda = conUri.slice(i, i + 100);
        const uris = [...new Set(tanda.map(t => t.uri))];
        await antesDeEscribir(id);
        try {
          if (ocultar) await addTracksToPlaylist(id, uris);
          else await removeTracksFromPlaylist(id, uris);
        } catch (e) {
          for (const { key } of tanda) fallidas.push({ key, motivo: e.message });
          continue;
        } finally {
          despuesDeEscribir(id);
        }
        for (const { key, uri } of tanda) {
          if (ocultar) { keys.add(key); recordarUri(key, uri); }
          else { keys.delete(key); uriByKey.delete(key); }
          hechas.push(key);
        }
        olvidarSinUri(tanda.map(t => t.key));
        // (v=339) Cada tanda, guardada al terminar: ver arriba.
        saveLocal(lsKey, keys);
        saveUris(lsKey, uriByKey);
      }
    }

    saveLocal(lsKey, keys);
    saveUris(lsKey, uriByKey);
    if (hechas.length || fallidas.length) {
      anotarIncidencia({
        store: lsKey, label, tipo: ocultar ? 'lote-ocultar' : 'lote-devolver',
        claves: hechas,
        ...(fallidas.length ? { motivos: Object.fromEntries(fallidas.map(f => [f.key, f.motivo])) } : {}),
      });
    }
    console.info(`[ocultos:${label}] lote ${ocultar ? 'ocultar' : 'devolver'}: ${hechas.length} hechas, ${yaEstaban.length} ya estaban, ${fallidas.length} fallidas`);
    return { hechas, yaEstaban, fallidas };
  }

  return {
    /** Lectura instantánea desde el caché local. */
    has(key) { return ensureKeys().has(key); },
    get size() { return ensureKeys().size; },
    values() { return [...ensureKeys()]; },
    get synced() { return synced; },

    /** Registra la uri representativa de una clave (para poder subirla después). */
    remember(key, uri) {
      if (recordarUri(key, uri)) saveUris(lsKey, uriByKey);
    },

    /**
     * Sincroniza con Spotify. Idempotente: llamarla muchas veces reutiliza la
     * misma promesa. Nunca lanza — si Spotify falla, la vista sigue andando con
     * el caché local.
     */
    ready,

    /**
     * La foto de ESTE almacén, la misma que `auditarOcultos()` devuelve para
     * todos juntos. Se expone aparte porque el registro global es acumulativo
     * (un `createHiddenStore` se apunta y no se da de baja), así que no hay
     * forma de preguntarle por un almacén concreto. Solo lee.
     */
    auditar,

    fijarVarios,

    /**
     * Oculta o desoculta. Actualiza local al instante (para que la UI responda)
     * y sincroniza la playlist en segundo plano.
     * @returns {boolean} true si quedó oculto
     */
    toggle(key, uri) {
      ensureKeys();
      ensureUris();
      const nowHidden = !keys.has(key);
      if (uri) recordarUri(key, uri);
      if (nowHidden) keys.add(key); else keys.delete(key);
      saveLocal(lsKey, keys);

      const trackUri = uriDe(key);
      // Al desocultar se olvida la uri: la clave ya no está en la lista, y
      // dejarla haría crecer el mapa sin techo. Si se vuelve a ocultar, la uri
      // llega otra vez por el `remember` del propio toggle.
      if (!nowHidden) { uriByKey.delete(key); olvidarSinUri([key]); }
      saveUris(lsKey, uriByKey);

      (async () => {
        if (!trackUri) {
          // Sin uri no hay forma de representarlo en la playlist: queda local.
          // Avisar ACÁ es lo más barato que hay — es el único momento en el que
          // se sabe de qué pista se trata y el usuario está mirando.
          if (nowHidden) {
            marcarSinUri([key]);
            console.warn(`[ocultos:${label}] «${key}» queda oculto SOLO en este navegador: no pude resolver una pista con la que representarlo en «${playlistName}».`);
            avisar(`«${label}»: esto se ha ocultado solo en este navegador, no en la playlist de Spotify.`, 'warning');
          }
          return;
        }
        const id = await ensurePlaylist();
        await antesDeEscribir(id);
        try {
          if (nowHidden) { await addTracksToPlaylist(id, [trackUri]); olvidarSinUri([key]); }
          else await removeTracksFromPlaylist(id, [trackUri]);
        } finally { despuesDeEscribir(id); }
      })().catch(e => {
        console.warn(`[ocultos:${label}] no pude sincronizar «${key}»:`, e.message);
        if (nowHidden) marcarSinUri([key]);
        avisar(`«${label}»: no he podido sincronizar el cambio con Spotify (${e.message}). Sigue guardado en este navegador.`, 'warning');
      });

      return nowHidden;
    },

    /**
     * Cambia una clave por otra en el caché local, SIN tocar la playlist.
     *
     * Lo necesita la migración de `#discover-artists` (v=210): la vista escribía
     * la clave con el artista explorado y la releía con el del álbum, así que
     * hay claves viejas que ninguna reconciliación puede alcanzar. Renombrarlas
     * es lo único que las devuelve al circuito.
     *
     * ⚠️ **Nunca borra de la playlist, y por eso es seguro.** Un `toggle(vieja)`
     * haría un `removeTracksFromPlaylist` con la uri que tuviera guardada — y si
     * esa misma pista es la que representa a la clave NUEVA (que es justo el
     * caso), el renombrado se llevaría por delante el oculto que venía a salvar.
     * Acá la uri se hereda: pasa de la clave vieja a la nueva y la pista se
     * queda donde está.
     *
     * Si la clave nueva ya existía, la vieja simplemente se descarta (era un
     * duplicado del mismo álbum) y se conserva la uri que ya tuviera la nueva.
     *
     * @returns {boolean} true si `from` estaba en el caché local y quedó como `to`
     */
    renameKey: renombrarLocal,

    /**
     * Vacía la lista, local y en la playlist.
     *
     * ⚠️ Las que no se puedan resolver quedan en la playlist y VUELVEN en el
     * próximo `sync()` por la unión. Eso no es un descuido: la alternativa es
     * borrar de la playlist algo que no sabemos identificar. Se avisa.
     */
    async clear() {
      ensureUris();
      const todas = [...ensureKeys()];
      const uris = [];
      const sinResolver = [];
      for (const k of todas) {
        const u = uriDe(k);
        if (u) uris.push(u); else sinResolver.push(k);
      }
      keys = new Set();
      saveLocal(lsKey, keys);
      uriByKey = new Map();
      saveUris(lsKey, uriByKey);
      olvidarSinUri(todas);
      anotarIncidencia({ store: lsKey, label, tipo: 'vaciada', claves: todas });

      if (uris.length) {
        const id = playlistId || await ensurePlaylist().catch(() => null);
        if (id) {
          await antesDeEscribir(id);
          try {
            await removeTracksFromPlaylist(id, uris).catch(e => console.warn(`[ocultos:${label}] clear:`, e.message));
          } finally { despuesDeEscribir(id); }
        }
      }
      if (sinResolver.length) {
        console.warn(`[ocultos:${label}] al vaciar quedaron ${sinResolver.length} clave(s) sin uri: siguen en «${playlistName}» y van a volver en el próximo sync. ${sinResolver.join(', ')}`);
        avisar(`«${label}»: ${sinResolver.length} de los ocultos no se han podido quitar de la playlist de Spotify y volverán al sincronizar.`, 'warning');
      }
    },
  };
}
