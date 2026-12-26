// «Repaso de me gusta» (tanda 153, v=389): la REGLA, pura. Sin red, sin DOM, sin IndexedDB.
//
// La vista (`features/repaso-likes.js`) compara UNA playlist tuya contra tus me gusta. Lo que decide qué se pregunta, qué falta y qué
// se dice vive acá, para que el test lo pruebe sin navegador:
//
//   · qué item de la playlist se puede repasar (una pista con id de Spotify, no un archivo local ni un episodio), una vez por id;
//   · cuáles faltan, según lo que contestó `GET /me/library/contains` (solo `true` cuenta como «tiene like»);
//   · si de una que falta ya tienes like en OTRA edición: la misma `identidadDeCancion` (la regla de v=371, importada de
//     `likes-de-la-obra.js`, NO copiada) y otro id;
//   · qué playlist se elige sola al abrir («w five» y sus formas, exactamente);
//   · los textos, en castellano de España y con `toLocaleString('es-ES')` (que NO agrupa cuatro cifras: 1234 → «1234»).

import { identidadDeCancion } from './likes-de-la-obra.js?v=406';

const ID_SPOTIFY = /^[a-zA-Z0-9]{22}$/;
const NO_PISTA = new Set(['episode', 'audiobook', 'chapter', 'show']);

/** La pista de un item de playlist (`item.item` post-migración, `item.track` antes), o `null`. */
export function pistaDeItem(item) {
  return item?.item || item?.track || null;
}

const esLocal = (t) => t.is_local === true || String(t.uri || '').startsWith('spotify:local:');

/**
 * Reparte los items de la playlist: las pistas que se pueden repasar (en el orden de la playlist, una vez por id, la primera
 * aparición) y las que no, contadas por motivo.
 */
export function clasificarItems(items) {
  const repasables = [];
  const saltadas = { local: 0, episodio: 0, 'sin-id': 0, repetida: 0 };
  const vistos = new Set();
  for (const item of Array.isArray(items) ? items : []) {
    const t = pistaDeItem(item);
    if (!t) { saltadas['sin-id']++; continue; }
    if (esLocal(t)) { saltadas.local++; continue; }
    if (t.type && t.type !== 'track') {
      if (NO_PISTA.has(t.type)) saltadas.episodio++;
      else saltadas['sin-id']++;
      continue;
    }
    if (typeof t.id !== 'string' || !ID_SPOTIFY.test(t.id)) { saltadas['sin-id']++; continue; }
    if (vistos.has(t.id)) { saltadas.repetida++; continue; }
    vistos.add(t.id);
    repasables.push(t);
  }
  return { repasables, saltadas };
}

/** Las repasables que Spotify NO dio por `true` (ausente, `false` o cualquier otra cosa), en el orden de la playlist. */
export function faltantes(repasables, contiene) {
  return (repasables || []).filter((t) => contiene?.get(t.id) !== true);
}

const artistaPrincipal = (t) => String(t?.artists?.[0]?.name ?? t?.artists?.[0] ?? '').trim();

/**
 * Para cada faltante, si en la caché de me gusta hay un like de LA MISMA CANCIÓN en otra edición (misma identidad, otro id):
 * `{ pista, otraEdicion: { id, album } }`, o `otraEdicion: null`. Un remaster cuenta; un directo, un acústico o un remix no
 * (los marcadores de versión de la identidad, v=371). Sin me gusta, todo `null`.
 */
export function conOtraEdicion(faltan, likes) {
  const porIdentidad = new Map();
  for (const entrada of Array.isArray(likes) ? likes : []) {
    const t = entrada?.track || entrada;
    if (!t?.id || !t.name) continue;
    const k = identidadDeCancion(t.name, artistaPrincipal(t));
    let l = porIdentidad.get(k);
    if (!l) porIdentidad.set(k, (l = []));
    l.push(t);
  }
  return (faltan || []).map((pista) => {
    const candidatos = porIdentidad.get(identidadDeCancion(pista.name, artistaPrincipal(pista))) || [];
    const otra = candidatos.find((t) => t.id !== pista.id);
    return { pista, otraEdicion: otra ? { id: otra.id, album: otra.album?.name || '' } : null };
  });
}

/** Minúsculas, sin acentos y sin nada que no sea [a-z0-9]: «w five», «W Five», «wfive» y «w-five» dan `wfive`. */
export function nombreNormalizado(nombre) {
  return String(nombre ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** La primera playlist cuyo nombre normalizado es EXACTAMENTE `wfive`, o `null`. */
export function elegirPorDefecto(playlists) {
  return (playlists || []).find((p) => nombreNormalizado(p?.name) === 'wfive') || null;
}

const num = (n) => Number(n).toLocaleString('es-ES');

/** La cabecera del resultado: `faltan` de `total` repasables. */
export function textoCabecera(nombre, faltan, total) {
  const p = `«${nombre}»`;
  if (total === 0) return `${p} no tiene canciones que se puedan repasar.`;
  if (faltan === 0) return total === 1 ? `La canción de ${p} tiene like.` : `Las ${num(total)} canciones de ${p} tienen like.`;
  if (total === 1) return `A la canción de ${p} le falta el like.`;
  return `A ${num(faltan)} de las ${num(total)} canciones de ${p} ${faltan === 1 ? 'le' : 'les'} falta el like.`;
}

/** Lo que no se repasó (locales, episodios, sin datos). Las repetidas van aparte. Sin nada, cadena vacía. */
export function textoSaltadas(saltadas) {
  const s = saltadas || {};
  const partes = [];
  if (s.local) partes.push(`${num(s.local)} ${s.local === 1 ? 'archivo local' : 'archivos locales'}`);
  if (s.episodio) partes.push(`${num(s.episodio)} ${s.episodio === 1 ? 'episodio' : 'episodios'}`);
  if (s['sin-id']) partes.push(`${num(s['sin-id'])} sin datos de la pista`);
  const k = (s.local || 0) + (s.episodio || 0) + (s['sin-id'] || 0);
  if (!k) return '';
  const lista = partes.length === 1 ? partes[0] : `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}`;
  return k === 1
    ? `No se repasó 1: ${lista}, que no se puede marcar con like desde aquí.`
    : `No se repasaron ${num(k)}: ${lista}, que no se pueden marcar con like desde aquí.`;
}

/** Las repetidas en la playlist. Sin ninguna, cadena vacía. */
export function textoRepetidas(n) {
  if (!n) return '';
  return n === 1
    ? '1 estaba repetida en la playlist y se cuenta una vez.'
    : `${num(n)} estaban repetidas en la playlist y se cuentan una vez.`;
}
