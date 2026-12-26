// Las tapas de quien importa su ZIP (tanda 171): lo PURO. Sin red, sin IndexedDB, sin DOM. Quien lee, pide y escribe es
// `features/tapas-propias.js`.
//
// El export de Spotify no trae tapas: `processStreamingHistory()` las deja todas en `null`. Se llenan tres registros de la
// persona, los mismos que ya leen las vistas: `albumes` (T171), `listened` («Mis tapas», W-Three, el mosaico) y `stats` (el
// Wrapped y W-Three). Un disco es la MISMA clave en los tres: `albumKey()`, la que ya deduplica «Mis tapas».

import { albumKey, coverId, coverVariant } from './album-key.js?v=405';
import { coverUrl } from './cover-size.js?v=405';

export const PARTES = ['albumes', 'listened', 'stats'];
export const SEGUNDOS_POR_TAPA = 0.43;   // 0,4 de pausa y lo que tarda oEmbed: una estimación, y el texto dice «unos»

const claveDe = (fila) => ('a' in fila ? albumKey(fila.a, fila.ar) : albumKey(fila.name, fila.artist));

/** Las filas con tapa de un registro, sea cual sea su forma. */
function filasDe(parte, reg) {
  if (!reg) return [];
  if (parte === 'albumes') return reg.albums || [];
  if (parte === 'listened') return (reg.years || []).flatMap((y) => y.albums || []);
  return [...(reg.years || []).flatMap((y) => y.top_albums || []), ...(reg.top_albums_all_time || [])];
}

/** clave → tapa, de lo que los registros ya tienen. */
export function tapasConocidas(regs) {
  const mapa = new Map();
  for (const p of PARTES) for (const f of filasDe(p, regs?.[p])) {
    if (f.img && !mapa.has(claveDe(f))) mapa.set(claveDe(f), f.img);
  }
  return mapa;
}

/** clave → tapa, de los me gusta: con el artista de la pista y con el del álbum (la caché de hoy no trae el segundo). */
export function tapasDeLikes(items) {
  const mapa = new Map();
  for (const it of items || []) {
    const t = it?.track;
    if (!t?.album?.name) continue;
    const url = coverUrl(t.album.images, 'grande');
    if (!url) continue;
    for (const ar of [t.artists?.[0]?.name, t.album.artists?.[0]?.name]) {
      if (ar && !mapa.has(albumKey(t.album.name, ar))) mapa.set(albumKey(t.album.name, ar), url);
    }
  }
  return mapa;
}

/** Las claves que oEmbed ya contestó que no tienen tapa. */
export const marcadasSinTapa = (albumes) => new Set(filasDe('albumes', albumes).filter((f) => f.sinTapa && !f.img).map(claveDe));

/**
 * Pone en `reg` (lo MODIFICA: es la copia recién leída) las tapas de `mapa`, y en `albumes` la marca de las que no existen.
 * Una tapa que ya está no se pisa. Devuelve cuántas filas cambió.
 */
export function aplicarTapas(parte, reg, mapa, sinTapa = new Set()) {
  let n = 0;
  for (const f of filasDe(parte, reg)) {
    if (f.img) continue;
    const k = claveDe(f);
    if (mapa.has(k)) { f.img = mapa.get(k); delete f.sinTapa; n++; }
    else if (parte === 'albumes' && sinTapa.has(k) && !f.sinTapa) { f.sinTapa = true; n++; }
  }
  return n;
}

/**
 * Los discos de `listened` que faltan pedir: `[{ k, u }]`, uno por clave, en el orden de `albumes` (los más escuchados
 * primero). Quedan afuera los que ya tienen tapa en otro registro, los marcados y los que no tienen pista.
 */
export function porBuscar(regs) {
  const conocidas = tapasConocidas(regs);
  const marcadas = marcadasSinTapa(regs?.albumes);
  const faltan = new Set(filasDe('listened', regs?.listened).filter((f) => !f.img).map(claveDe));
  const out = [];
  for (const f of filasDe('albumes', regs?.albumes)) {
    const k = claveDe(f);
    if (!faltan.has(k) || conocidas.has(k) || marcadas.has(k) || !f.u) continue;
    faltan.delete(k);
    out.push({ k, u: f.u });
  }
  return out;
}

const HOST_DE_TAPA = /^https:\/\/([a-z0-9-]+\.)+(scdn\.co|spotifycdn\.com)$/i;
/** La tapa de una respuesta de oEmbed, en 300 px, o `null` si no trae una del CDN de Spotify. */
export function tapaDeOembed(datos) {
  const url = datos?.thumbnail_url;
  if (typeof url !== 'string' || !coverId(url) || !HOST_DE_TAPA.test(url.split('/').slice(0, 3).join('/'))) return null;
  return coverVariant(url, 300);
}

/** «Faltan 1.830 tapas. Se buscan en Spotify…» */
export function textoFaltan(n) {
  const min = Math.round((n * SEGUNDOS_POR_TAPA) / 60);
  const tiempo = min < 1 ? 'menos de un minuto' : min === 1 ? 'un minuto más o menos' : `unos ${min.toLocaleString('es-ES')} minutos`;
  return `${n === 1 ? 'Falta 1 tapa. Se busca' : `Faltan ${n.toLocaleString('es-ES')} tapas. Se buscan`} en Spotify sin gastar tu cupo: ${tiempo}, y puedes parar cuando quieras.`;
}

const deTapas = (n) => (n === 1 ? '1 tapa nueva' : `${n.toLocaleString('es-ES')} tapas nuevas`);
/** Lo que se dice al terminar, según cómo terminó `buscarTapas()`. */
export function textoFin({ estado, puestas = 0, sinTapa = 0 }) {
  if (estado === 'completo') return `Búsqueda terminada: ${deTapas(puestas)}${sinTapa ? `, y ${sinTapa === 1 ? '1 disco que no tiene' : `${sinTapa.toLocaleString('es-ES')} discos que no tienen`} tapa en Spotify` : ''}.`;
  if (estado === 'parado') return `Búsqueda parada: ${deTapas(puestas)}. Puedes seguir cuando quieras.`;
  if (estado === 'cortado') return `Spotify ha dejado de contestar y la búsqueda se ha parado: ${deTapas(puestas)}, ya guardadas. Prueba más tarde.`;
  if (estado === 'sin-guardar') return 'Este navegador no ha podido guardar las tapas, así que la búsqueda se ha parado. Recarga la página y vuelve a probar.';
  return 'La cuenta de Spotify de este navegador ha cambiado, así que la búsqueda se ha parado. Recarga la página.';
}
