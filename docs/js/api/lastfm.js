// El almacén de las etiquetas de género por artista. Hasta v=399 acá vivía también el cliente de Last.fm, que desde el
// 1/12/2026 solo contesta a cuentas Pro: los parecidos y los temas salen de `api/deezer.js` (v=399) y las etiquetas
// nuevas, de MusicBrainz (v=400, tanda 168: `util/generos-mb.js`). El archivo no se mudó porque lo importa media app.
// La clave y el usuario de Last.fm que alguien haya cargado siguen en su `localStorage`: nadie los lee.

import { idbGet, idbSet, idbSetVarios, idbEntriesEnRango } from '../idb.js?v=403';
import { crearAlmacenGeneros, CLAVE_MIGRADO } from '../util/generos-artista.js?v=403';

// ── Las etiquetas de género por artista (v=312, tanda 60) ─────────────────────
//
// Hasta v=311: un blob en `localStorage` con TTL de 30 días al leer. Ahora: IndexedDB,
// una clave por artista y por usuario, sin caducidad, lo que contestó cada fuente por
// separado y la decisión al leer (ver `util/generos-artista.js`). Los lectores siguen
// siendo sincrónicos: `cargarEtiquetas(uid)` trae una vez todo el prefijo del usuario
// a un `Map` y `getCachedTags`/`setCachedTags`/`mergeCachedTags` trabajan sobre él.
//
// El blob viejo NO se borra (si hay que volver atrás, sigue ahí): se lee una sola vez,
// para migrarlo.
const TAGS_CACHE_KEY = 'lastfm_artist_tags_cache';

function loadTagsCache() {
  try {
    return JSON.parse(localStorage.getItem(TAGS_CACHE_KEY) || '{}');
  } catch {
    return {};
  }
}

const etiquetas = crearAlmacenGeneros({
  leerRango: idbEntriesEnRango,
  escribir: idbSet,
  escribirVarios: idbSetVarios,
  leerMarca: () => idbGet(CLAVE_MIGRADO),
  leerBlob: loadTagsCache,
});

// Hay que llamarla (con el uid de `getCurrentUserId()`) antes de leer o escribir.
// La segunda vez, con el mismo uid, no lee nada.
function cargarEtiquetas(uid) {
  return etiquetas.cargar(uid);
}

function getCachedTags(artistName) {
  return etiquetas.leer(artistName);
}

// Guarda la respuesta entera de una fuente y no toca las otras. Devuelve la promesa de la escritura (`false` si no se
// pudo). `extra`: campos de más para el registro de esa fuente (la marca de MusicBrainz, v=400).
function setCachedTags(artistName, tags, fuente = 'lastfm', extra = null) {
  return etiquetas.guardar(artistName, tags, fuente, extra);
}

// v=313: lo que contestó cada fuente por ese artista, sin decidir nada (o `null`).
function registroEtiquetas(artistName) {
  return etiquetas.registro(artistName);
}

// Hasta v=311 mezclaba DENTRO de la entrada; desde v=312 guarda lo que contestó la
// fuente y la mezcla se hace al leer (`decidirEtiquetas`). Sin fuente, stats.fm, que
// es quien la llama sin decir nada más.
function mergeCachedTags(artistName, incomingTags, fuente = 'statsfm') {
  return etiquetas.guardar(artistName, incomingTags, fuente);
}

// v=400: suma lo que otra pestaña guardó después de cargar (ver `adoptar` en `util/generos-artista.js`).
function adoptarEtiquetas(frescos) {
  etiquetas.adoptar(frescos);
}

// Cuántos artistas tienen etiquetas guardadas (alguna fuente contestó, aunque sea `[]`).
function contarEtiquetasGuardadas() {
  return etiquetas.contar();
}

// El `tags.entries` del archivo de `exportAllData`, con el formato de siempre.
async function exportarEtiquetas(uid) {
  await etiquetas.cargar(uid);
  return etiquetas.exportar();
}

async function importarEtiquetas(uid, entries) {
  await etiquetas.cargar(uid);
  return etiquetas.importar(entries);
}

export {
  getCachedTags,
  setCachedTags,
  mergeCachedTags,
  adoptarEtiquetas,
  cargarEtiquetas,
  registroEtiquetas,
  contarEtiquetasGuardadas,
  exportarEtiquetas,
  importarEtiquetas,
};
