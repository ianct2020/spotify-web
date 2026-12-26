// Cadena de proveedores de preview: iTunes → Deezer → Spotify embed.
// - iTunes Search: preview m4a 30s, CORS abierto, sin key. Cache en itunes.js.
// - Deezer: preview mp3 30s, público sin key, PERO NO tiene CORS abierto
//   (probado 2026-08-02: header access-control-allow-origin vacío). Usamos
//   JSONP (`callback=…`), que Deezer soporta oficialmente.
// - Spotify embed iframe: no es audio directo — es un iframe visual. Solo
//   si tenemos el spotifyId del track. Es fallback puro para no dejar el
//   "sin preview" cuando ni iTunes ni Deezer tienen nada.
//
// API: getPreview({ name, artist, spotifyId?, pistaId? }) → { url, provider, type, label, trackName, trackArtist, pista }
//   con provider ∈ 'itunes' | 'deezer' | 'spotify-embed', type ∈ 'audio' | 'embed'.
// Devuelve null si ningún proveedor sirvió.
//
// Cache: guardamos QUÉ proveedor sirvió cada track (localStorage
// `preview_provider_map_v4`). En un miss, el proveedor negativo se re-intenta
// pasado el TTL. Los URLs de audio los cachea cada proveedor por su cuenta
// (itunes.js ya lo hace; Deezer usa el suyo interno más abajo).

import { findTrackPreview } from './itunes.js?v=403';
import { deezerJsonp } from './deezer.js?v=403';
import { pickBestMatch, artistMatches, artistList, preferredQueryArtists } from '../util/track-match.js?v=403';
// El `norm` de acá era una copia, cuerpo por cuerpo, del de iTunes. Desde el
// paso 1 del plan de normalizadores los dos son el mismo.
import { normProveedor as norm } from '../util/texto.js?v=403';

// v5 (v=185): la clave sube otra vez por lo mismo que subió a v4 —cambió
// la COMPARACIÓN de títulos, no el proveedor— así que un 'none' o
// 'spotify-embed' guardado con la regla vieja puede ser un rechazo que hoy no
// se haría: un pedido SIN versión ahora acepta cualquier versión del
// candidato, y «from the motion picture / soundtrack» se trata como ruido, no
// como versión. Sin el bump, esos rechazos viejos seguirían sirviendo embed
// hasta que el TTL de 3 días los reintentara solo. Los caches de URL de
// iTunes y Deezer NO se tocan: el proveedor que sirvió sigue sirviendo.
//
// v4 (v=167): la clave subió porque cambió la COMPARACIÓN de títulos —ahora se
// reconoce la cola de versión escrita de las dos formas («- X Remix» y
// «[X Remix]»)— y de paso se llevó puestas las entradas envenenadas anteriores
// a v=149 (un rate limit de Apple dejaba 'spotify-embed' pegado 30 días).
const PROVIDER_CACHE_KEY = 'preview_provider_map_v5';
// Las versiones viejas no caducan solas: ocupan localStorage para siempre y en
// la app de Ian seguían las tres. Se borran al cargar el cache por primera vez.
const PROVIDER_CACHE_KEYS_VIEJAS = ['preview_provider_map_v1', 'preview_provider_map_v2', 'preview_provider_map_v3', 'preview_provider_map_v4'];
const PROVIDER_CACHE_MAX = 800;
const NEG_TTL = 3 * 24 * 60 * 60 * 1000;      // 3 días para reintentar "sin preview"
const POS_TTL = 30 * 24 * 60 * 60 * 1000;     // 30 días para el proveedor ganador

const DEEZER_URL_CACHE_KEY = 'deezer_preview_url_cache_v3';
const DEEZER_URL_CACHE_MAX = 600;
// Las URLs de Deezer traen `hdnea=exp=…` con TTL de ~30d — dejamos 7d de
// margen y refetcheamos si se pasó.
const DEEZER_URL_TTL = 7 * 24 * 60 * 60 * 1000;

// ── Cache "qué proveedor sirvió" ──

let providerCache = null;
function loadProviderCache() {
  if (providerCache) return providerCache;
  try {
    providerCache = new Map(Object.entries(JSON.parse(localStorage.getItem(PROVIDER_CACHE_KEY)) || {}));
  } catch { providerCache = new Map(); }
  for (const vieja of PROVIDER_CACHE_KEYS_VIEJAS) {
    try { localStorage.removeItem(vieja); } catch { /* ignora */ }
  }
  return providerCache;
}
function saveProviderCache() {
  while (providerCache.size > PROVIDER_CACHE_MAX) providerCache.delete(providerCache.keys().next().value);
  try { localStorage.setItem(PROVIDER_CACHE_KEY, JSON.stringify(Object.fromEntries(providerCache))); } catch { /* full */ }
}
function providerFor(key) {
  const c = loadProviderCache();
  const hit = c.get(key);
  if (!hit) return null;
  const age = Date.now() - (hit.t || 0);
  const ttl = hit.p === 'none' ? NEG_TTL : POS_TTL;
  if (age > ttl) { c.delete(key); return null; }
  return hit.p;
}
function setProvider(key, provider) {
  const c = loadProviderCache();
  c.set(key, { p: provider, t: Date.now() });
  saveProviderCache();
}

// ── Deezer: URL cache + JSONP search ──

let deezerCache = null;
function loadDeezerCache() {
  if (deezerCache) return deezerCache;
  try {
    deezerCache = new Map(Object.entries(JSON.parse(localStorage.getItem(DEEZER_URL_CACHE_KEY)) || {}));
  } catch { deezerCache = new Map(); }
  return deezerCache;
}
function saveDeezerCache() {
  while (deezerCache.size > DEEZER_URL_CACHE_MAX) deezerCache.delete(deezerCache.keys().next().value);
  try { localStorage.setItem(DEEZER_URL_CACHE_KEY, JSON.stringify(Object.fromEntries(deezerCache))); } catch { /* full */ }
}
function deezerCachedUrl(key) {
  const c = loadDeezerCache();
  const hit = c.get(key);
  if (!hit) return null;
  if (Date.now() - hit.t > DEEZER_URL_TTL) { c.delete(key); return null; }
  return hit;
}
function setDeezerCached(key, entry) {
  const c = loadDeezerCache();
  c.set(key, { ...entry, t: Date.now() });
  saveDeezerCache();
}

// v=399 (tanda 167): el JSONP vive en `api/deezer.js`. Va directo, sin el ritmo ni el reintento de
// `pedirDeezer`: un preview no espera turno detrás de «Generar recomendaciones».
const deezerSearchJsonp = (query, limit = 1) => deezerJsonp('/search', { q: query, limit });

// Igual que iTunes: el candidato tiene que coincidir en TÍTULO Y ARTISTA
// (util/track-match.js), y con varios artistas alcanza con que pase uno. Si no,
// devolvemos null y la cadena sigue de largo. Hasta 2 búsquedas: el alias del
// álbum («¥$») no encuentra nada en Deezer, el nombre real sí.
const DEEZER_MAX_QUERIES = 2;

// `estado.caido` se pone en true si Deezer no contestó (timeout, script error).
// Es distinto de "Deezer no tiene el tema": ver el comentario de `getPreview`.
async function tryDeezer(name, artist, estado = {}) {
  const artists = artistList(artist);
  const cacheKey = `d:${artists.map(norm).filter(Boolean).join('/')}|${norm(name)}`;
  const cached = deezerCachedUrl(cacheKey);
  if (cached) return { url: cached.u, artist: cached.a, track: cached.n };

  const queries = preferredQueryArtists(artists).slice(0, DEEZER_MAX_QUERIES);
  if (!queries.length) queries.push('');
  const fallbackArtist = artists[0] || '';

  for (const q of queries) {
    let data;
    try { data = await deezerSearchJsonp(`${q} ${name}`.trim(), 8); }
    catch { estado.caido = true; return null; }
    const items = (data?.data || []).filter(r => r.preview);
    const hit = pickBestMatch(
      { name, artists },
      items,
      r => ({ name: r.title, artist: r.artist?.name }),
    );
    if (!hit || !hit.preview) continue;
    setDeezerCached(cacheKey, { u: hit.preview, a: hit.artist?.name || fallbackArtist, n: hit.title || name });
    return { url: hit.preview, artist: hit.artist?.name || fallbackArtist, track: hit.title || name };
  }
  return null;
}

// ── Spotify embed iframe ──
// Es "visual only" — el iframe reproduce por su cuenta con su propio UI de
// Spotify. No es audio directo que podamos meter en <audio>. Lo devolvemos
// como type:'embed' y preview-player.js lo mete en el pill como iframe.
function spotifyEmbed(spotifyId, name, artist, pista) {
  return {
    url: `https://open.spotify.com/embed/track/${spotifyId}`,
    provider: 'spotify-embed',
    type: 'embed',
    label: `${name || ''}${artist ? ' — ' + artist : ''}`,
    trackName: name,
    trackArtist: artist,
    pista,
  };
}

// ── API pública ──

// getPreview({ name, artist, artists?, spotifyId?, pistaId? }) → resultado o null.
//
// (v=403, tanda 169) `pista: { id, artists }` dice qué canción de Spotify se PIDIÓ, que es la que agrega la letra L. No es
// la del archivo de iTunes o Deezer, que puede ser otra versión. El id es `spotifyId` o, si no vino, `pistaId`: el
// parámetro de las vistas que a propósito no mandan `spotifyId` porque no quieren el embed. 🔴 `pistaId` no entra en la
// clave de caché ni abre el embed. Sin ninguno de los dos, `id: null`: no se busca ni se adivina.
//
// `artist` puede ser un nombre o un array, y `artists` la lista entera del
// track (los dos se juntan). Con varios, el match vale si pasa CUALQUIERA:
// sin eso, un álbum acreditado a un alias («¥$») no matchea en ningún
// proveedor y se va entero al embed de Spotify, que no puede autoarrancar.
//
// Estrategia:
//   1. Si hay cache "provider": ir directo a ese proveedor (menos llamadas).
//   2. Si no: intentar iTunes → Deezer → embed. Guardar el ganador (o 'none').
//
// ⚠️ **Un proveedor que no CONTESTA no es un proveedor que no TIENE el tema.**
// Hasta v=148 los dos caminos terminaban igual —sin resultado— y el veredicto
// se guardaba en el cache: 'none' 3 días, o 'spotify-embed' **30 días** si el
// track traía `spotifyId`. O sea que un rate limit de Apple durante una tanda
// de previews dejaba tracks pegados al embed de Spotify durante un mes, mucho
// después de que iTunes volviera a contestar.
//
// Medido el 2026-08-19 sobre 100 tracks de `#skips`: con 4 búsquedas en
// paralelo, 4 cayeron a "sin proveedor"; repitiéndolas de a una con 1,2 s de
// espera, **2 de esas 4 resolvieron a iTunes al primer intento**. O sea que la
// mitad de los "no hay preview" de esa tanda eran de la propia tanda.
//
// Desde v=149 el veredicto solo se cachea si TODOS los proveedores que se
// probaron contestaron. Si alguno se cayó se sirve lo que haya (el embed, si
// hay `spotifyId`) pero no se guarda nada: la próxima vez se vuelve a probar.
async function getPreview({ name, artist, artists, spotifyId, pistaId } = {}) {
  const lista = artistList({ artist, artists });
  const pista = { id: spotifyId || pistaId || null, artists: lista };
  // Sin nombre no hay nada que buscar. Sin ARTISTA sí: no se puede verificar el
  // match contra iTunes/Deezer (y reproducir la canción equivocada es peor que
  // no reproducir nada), pero el embed de Spotify va por id y no necesita
  // verificar nada. Hasta v=149 este early-return se llevaba puesto también al
  // embed, y el botón quedaba en «sin preview» para tracks que sí tenían: es
  // el otro camino por el que una fila se queda sin ▶ (v=150).
  if (!name) return null;
  if (!lista.length) {
    return spotifyId ? spotifyEmbed(spotifyId, name, '', pista) : null;
  }
  const key = `p:${lista.map(norm).filter(Boolean).join('/')}|${norm(name)}${spotifyId ? '|' + spotifyId : ''}`;
  // El pill muestra SIEMPRE lo que pidió el usuario, nunca el título que
  // devolvió el proveedor: si alguna vez volvemos a servir algo distinto, se
  // nota al toque en vez de disimularse.
  const label = `${name} — ${lista[0]}`;

  const cached = providerFor(key);
  if (cached === 'none') return null;

  // ¿Alguno de los proveedores que probamos se cayó (red, timeout, rate limit)?
  // Si sí, el "no encontré nada" de esta llamada no vale como veredicto.
  let alguienCaido = false;

  if (cached === 'itunes' || !cached) {
    let it = null;
    try {
      it = await findTrackPreview(lista, name);
    } catch (e) {
      alguienCaido = true;
      console.warn(`[preview] iTunes no contestó para «${name}»:`, e.message);
    }
    if (it) {
      setProvider(key, 'itunes');
      return { url: it.url, provider: 'itunes', type: 'audio', label, trackName: name, trackArtist: lista[0], pista };
    }
    if (cached === 'itunes') {
      // Estaba cacheado como iTunes pero ahora falla — dejamos que caigan
      // los siguientes proveedores y actualizamos el cache según ganen.
    }
  }

  if (cached === 'deezer' || !cached) {
    const estado = {};
    const dz = await tryDeezer(name, lista, estado);
    if (estado.caido) alguienCaido = true;
    if (dz) {
      setProvider(key, 'deezer');
      return { url: dz.url, provider: 'deezer', type: 'audio', label, trackName: name, trackArtist: lista[0], pista };
    }
  }

  if ((cached === 'spotify-embed' || !cached) && spotifyId) {
    // Solo se guarda el veredicto si nadie se cayó: si no, el embed queda
    // pegado 30 días por un rate limit que duró unos segundos.
    if (!alguienCaido) setProvider(key, 'spotify-embed');
    return spotifyEmbed(spotifyId, name, lista[0], pista);
  }

  if (!alguienCaido) setProvider(key, 'none');
  return null;
}

// Preview del hit del artista (para hover-play sobre el nombre del artista):
// iTunes con búsqueda solo del artista suele devolver su tema más conocido.
// Fallback: la primera canción de la búsqueda en Deezer.
async function getArtistTopPreview(artist) {
  if (!artist) return null;
  const key = `a:${norm(artist)}`;
  const cached = providerFor(key);
  if (cached === 'none') return null;

  if (cached === 'itunes' || !cached) {
    const { findArtistTopPreview } = await import('./itunes.js?v=403');
    const it = await findArtistTopPreview(artist);
    if (it) {
      setProvider(key, 'itunes');
      return { url: it.url, provider: 'itunes', type: 'audio', label: `${it.track} — ${it.artist}`, trackName: it.track, trackArtist: it.artist };
    }
  }

  if (cached === 'deezer' || !cached) {
    try {
      const data = await deezerSearchJsonp(artist, 3);
      const hit = (data?.data || []).find(r => r.preview && artistMatches(artist, r.artist?.name));
      if (hit) {
        setProvider(key, 'deezer');
        return { url: hit.preview, provider: 'deezer', type: 'audio', label: `${hit.title} — ${hit.artist?.name}`, trackName: hit.title, trackArtist: hit.artist?.name };
      }
    } catch { /* noop */ }
  }

  setProvider(key, 'none');
  return null;
}

export { getPreview, getArtistTopPreview };
