// A quién recomienda `#recs` (v=399, tanda 167). PURO: sin red ni DOM; los parecidos los trae `similares`.
//
// Se recomienda a los parecidos de tus artistas más escuchados que no estén en tus me gusta ni sean uno
// de ellos. El orden es CUÁNTOS de tus artistas lo tienen de parecido; a igualdad, la suma de
// `(31 − puesto del tuyo) × (21 − puesto del parecido)`: Spotify no da reproducciones y Deezer no da un
// porcentaje, así que el puesto en cada lista ocupa su lugar.
//
// 🔴 Que Deezer no conteste por un artista no es que no tenga parecidos: se cuenta aparte y se dice.

export const TOP_ARTISTAS = 30;
export const PARECIDOS_POR_ARTISTA = 20;
export const FALLOS_SEGUIDOS_PARA_CORTAR = 3;

/**
 * @param {object}   o
 * @param {{name: string}[]} o.top   tus artistas más escuchados, en orden
 * @param {Function} o.conocido      `(nombreEnMinusculas) => boolean`: ya está en tus me gusta
 * @param {Function} o.similares     `async (nombre) => [{ name, id, puesto }]`; TIRA si no contesta
 * @param {Function} [o.seguir]      `() => boolean`, después de cada respuesta (la vigencia de la ruta)
 * @param {Function} [o.onPaso]      `({ hechos, total })`
 * @param {Function} [o.peso]        cuánto pesa cada uno de los tuyos (v=400: en `#rabbit`, todos igual)
 * @returns {Promise<{ parado: boolean, recomendados: {name, id, score, sources: string[]}[], total: number,
 *   fallos: {nombre: string, error: Error}[], sinPreguntar: number }>}
 */
export async function juntarRecomendados({ top, conocido, similares, seguir = () => true, onPaso = null, peso = (hechos) => TOP_ARTISTAS - hechos }) {
  const mios = new Set(top.map((t) => t.name.toLowerCase()));
  const porNombre = new Map();
  const fallos = [];
  let seguidos = 0;
  let hechos = 0;
  const salida = (parado) => ({
    parado, total: top.length, fallos, sinPreguntar: top.length - hechos,
    recomendados: [...porNombre.values()].sort((a, b) => b.sources.length - a.sources.length || b.score - a.score),
  });
  for (const mio of top) {
    let lista = null;
    try {
      lista = await similares(mio.name);
      seguidos = 0;
    } catch (error) {
      fallos.push({ nombre: mio.name, error });
      seguidos++;
    }
    if (!seguir()) return salida(true);
    for (const s of lista || []) {
      const k = s.name.toLowerCase();
      if (conocido(k) || mios.has(k)) continue;
      const r = porNombre.get(k) || { name: s.name, id: s.id, score: 0, sources: [] };
      r.score += peso(hechos) * (PARECIDOS_POR_ARTISTA + 1 - s.puesto);   // `hechos` es el puesto − 1
      r.sources.push(mio.name);
      porNombre.set(k, r);
    }
    hechos++;
    onPaso?.({ hechos, total: top.length });
    if (seguidos >= FALLOS_SEGUIDOS_PARA_CORTAR) break;
  }
  return salida(false);
}

/** ¿No contestó por ninguno? Entonces no hay lista, ni se puede decir que ya los tienes a todos. */
export const nadieContesto = (r) => r.fallos.length > 0 && r.fallos.length === r.total - r.sinPreguntar;

/** Lo que no se pudo preguntar, dicho ('' si contestó por todos). */
export function textoSinContestar(r) {
  if (!r.fallos.length) return '';
  const base = `Deezer no ha contestado por ${r.fallos.length} de tus ${r.total} artistas.`;
  return r.sinPreguntar ? `${base} Se ha parado ahí: ${r.sinPreguntar === 1 ? 'queda 1' : `quedan ${r.sinPreguntar}`} sin preguntar.` : base;
}
