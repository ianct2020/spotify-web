// Lo que decide `#rabbit` (v=400, tanda 168). PURO: sin red ni DOM.
//
// Desde un género TUYO: tus artistas más escuchados de ese género y, de cada uno, sus parecidos en Deezer que no
// estén en tu historial. La cuenta (cuántos de los tuyos lo tienen de parecido, el corte a los 3 fallos seguidos,
// quién no contestó) es `juntarRecomendados()` de `#recs`, importada, con todos los tuyos pesando igual.
//
// 🔴 No es «el top del género»: el parecido de un artista de shoegaze puede ser de otra cosa. Por eso los títulos
// dicen «Parecidos a tus artistas de…».

import { claveEscritura } from './autocorrect-lastfm.js?v=405';
import { canonico } from './generos-regla.js?v=405';
import { juntarRecomendados } from './recs-similares.js?v=405';

export const GENEROS_A_LA_VISTA = 18;
export const MIOS_POR_GENERO = 8;
export const NUEVOS_A_LA_VISTA = 30;
export const RELACIONADOS = 10;

const clave = (nombre) => claveEscritura(nombre) || String(nombre).toLowerCase();

/**
 * El género tuyo que se llama así (con la forma canónica: «R&B» es «rnb»), o los tuyos que contienen ese texto.
 * @param {{genero: string, artistas: {nombre: string}[]}[]} generos  los de `armarGeneros()`, por minutos
 */
export function elegirGenero(generos, texto) {
  const buscado = canonico(texto);
  const elegido = generos.find((g) => g.genero === buscado) ?? null;
  return { buscado, elegido, contienen: elegido || !buscado ? [] : generos.filter((g) => g.genero.includes(buscado)).slice(0, GENEROS_A_LA_VISTA) };
}

/** Los géneros que más se repiten entre tus artistas de éste, sin él; a igualdad, el que más escuchas. */
export function relacionados(generos, elegido) {
  const suyos = new Set(elegido.artistas.map((a) => a.nombre));
  return generos
    .filter((g) => g !== elegido)
    .map((g) => ({ genero: g.genero, n: g.artistas.filter((a) => suyos.has(a.nombre)).length }))
    .filter((g) => g.n >= 2)
    .sort((a, b) => b.n - a.n)
    .slice(0, RELACIONADOS);
}

/**
 * Los parecidos a `mios` que no están en tu historial, ordenados. No quita los ocultos ni recorta a 30: eso va al
 * pintar, para que ocultar a uno deje entrar al siguiente.
 *
 * @param {object}   o
 * @param {{name: string, id?: number}[]} o.mios
 * @param {Iterable<string>} o.historial  los nombres de TODO tu historial
 * @param {Function} o.similares  `async (nombre, id) => [{ name, id, puesto }]`; TIRA si no contesta
 * @returns lo de `juntarRecomendados()`, y `traidos`: cuántos parecidos dio Deezer, nuevos o no
 */
export async function juntarParecidos({ mios, historial, similares, seguir, onPaso }) {
  const conocidos = new Set();
  for (const n of historial) conocidos.add(clave(n));
  const ids = new Map(mios.map((m) => [m.name, m.id ?? null]));
  let traidos = 0;
  const r = await juntarRecomendados({
    top: mios, seguir, onPaso, peso: () => 1,
    conocido: (nombre) => conocidos.has(clave(nombre)),
    similares: async (nombre) => { const l = await similares(nombre, ids.get(nombre)); traidos += l.length; return l; },
  });
  return { ...r, traidos };
}

/** Los que se enseñan. `oculto`: `(nombre) => boolean`. */
export const aLaVista = (recomendados, oculto) => recomendados.filter((a) => !oculto(a.name)).slice(0, NUEVOS_A_LA_VISTA);
