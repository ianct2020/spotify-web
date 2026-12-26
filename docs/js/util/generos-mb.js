// Los géneros de un artista según MusicBrainz (v=400, tanda 168): UNA regla para `#generos`, `#genre` y
// «Agrupar por estilo» de `#recs`. PURO: sin red, sin DOM y sin IndexedDB; el pedido llega inyectado.
//
// La búsqueda de artistas de MusicBrainz trae las etiquetas en la misma respuesta (`tags: [{ count, name }]`):
// alcanza con un pedido por artista. Lo que importa es DE QUIÉN son.
//
// 🔴 Nunca el primero a ciegas. El botón viejo de `#genre` pedía `limit=1` y se quedaba con el que viniera. Acá
// quién se llama igual lo decide `coincidentes()` de `mb-pais.js` (la de `#mapa`), y si son varios lo decide un
// tema tuyo: el que lo firma. Si no se sabe, no hay etiquetas. (No se usa `clasificar()`: con varios del mismo
// país contesta el país sin decir cuál es, que acá no sirve.)
//
// 🔴 Lo guardado no se pisa con un vacío. La marca `{ regla, clase, mbid }` en `fuentes.musicbrainz` dice «ya se
// preguntó con esta regla» (lo del botón viejo no la tiene); si la respuesta no trae etiquetas, se guarda la
// marca y se conservan las que hubiera.
//
// Las etiquetas entran con `count >= 1`: en MusicBrainz son votos. El corte de 5 de Last.fm es de una escala
// de 0 a 100 y acá dejaría afuera a casi todos.

import { coincidentes, limpiarTitulo } from './mb-pais.js?v=406';
import { proximoPaso, idsDeGrabacion } from './mapa-paises.js?v=406';
import { urlBusqueda, urlBusquedaConAlias, urlGrabacion } from './mapa-escaneo.js?v=406';
// ⚠️ Import circular a propósito, como el de `generos-regla.js` con `generos-escaneo.js`: nadie usa lo del otro al cargarse.
import { generosDeArtista } from './generos-regla.js?v=406';

export const REGLA_MB = 1;

/** ¿Ya se le preguntó a MusicBrainz por este artista con esta regla? */
export const tieneMarca = (registro) => registro?.fuentes?.musicbrainz?.regla === REGLA_MB;

/** ¿Hay que preguntar por él? Si no tiene ningún género (de ninguna fuente) y no tiene la marca. */
export const faltaBuscar = (registro, nombre) => !tieneMarca(registro) && generosDeArtista(registro, nombre).generos.length === 0;

/** Las etiquetas de un artista de la búsqueda: en minúsculas, con un voto o más, de más a menos votada. */
export function etiquetasMB(artista) {
  return (artista?.tags || [])
    .map((t) => ({ name: String(t?.name ?? '').toLowerCase().trim(), count: Number(t?.count) || 0 }))
    .filter((t) => t.name && t.count >= 1)
    .sort((a, b) => b.count - a.count);
}

/**
 * Pregunta por UN artista. Las clases:
 *   unico          uno solo se llama así
 *   mapa           varios, y `#mapa` ya había resuelto cuál
 *   desempatado    varios, y tu tema lo firma uno solo
 *   ambiguo        varios, y tu tema no dice cuál
 *   sin-confirmar  `#mapa` ya vio que tu tema no es de él
 *   sin-candidato  nadie se llama así, tampoco por alias
 *   sin-tema       varios y ningún tema con el que desempatar: `guardar: false`, desde otra vista puede haberlo
 *
 * @param {{nombre: string, tema: string|null}} item
 * @param {object}   o
 * @param {object|null} [o.enMapa]  lo que `#mapa` guardó de él (solo se lee)
 * @param {Map}      [o.areas]      las áreas de `#mapa`, para `proximoPaso()`
 * @param {Function} o.pedir        `async (url, tipo) => ({ ok: datos })`, o cualquier otra cosa si no contestó
 * @returns {Promise<{ corte: object } | { clase, mbid: string|null, tags: object[], guardar: boolean }>}
 */
export async function preguntarGeneros(item, { enMapa = null, areas = new Map(), pedir }) {
  const nada = (clase, guardar = true) => ({ clase, mbid: null, tags: [], guardar });
  const elegido = (clase, a) => ({ clase, mbid: a.id, tags: etiquetasMB(a), guardar: true });

  const paso = enMapa ? proximoPaso(item, enMapa, areas) : null;
  if (paso?.corroborado === false) return nada('sin-confirmar');

  for (const [tipo, url] of [['busqueda', urlBusqueda], ['respaldo', urlBusquedaConAlias]]) {
    const r = await pedir(url(item.nombre), tipo);
    if (!r.ok) return { corte: r };
    const iguales = coincidentes(item.nombre, r.ok.artists);
    if (iguales.length === 0) continue;
    if (iguales.length === 1) return elegido('unico', iguales[0]);

    const delMapa = paso?.mbid && iguales.find((a) => a.id === paso.mbid);
    if (delMapa) return elegido('mapa', delMapa);
    if (!item.tema) return nada('sin-tema', false);
    // Si `#mapa` ya buscó este mismo tema, no se vuelve a pedir.
    let ids = enMapa?.grabacion?.titulo === limpiarTitulo(item.tema) ? enMapa.grabacion.ids : null;
    if (!Array.isArray(ids)) {
      const g = await pedir(urlGrabacion(item.tema, item.nombre), 'grabacion');
      if (!g.ok) return { corte: g };
      ids = idsDeGrabacion(g.ok);
    }
    const firman = iguales.filter((a) => ids.includes(a.id));
    return firman.length === 1 ? elegido('desempatado', firman[0]) : nada('ambiguo');
  }
  return nada('sin-candidato');
}

/** Lo que va al almacén: las etiquetas nuevas o, si no vino ninguna, las que hubiera; y siempre la marca. */
export function loQueSeGuarda(registro, { clase, mbid, tags }) {
  return {
    tags: tags.length ? tags : registro?.fuentes?.musicbrainz?.tags ?? [],
    extra: { regla: REGLA_MB, clase, mbid },
  };
}
