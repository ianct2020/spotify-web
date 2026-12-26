// La búsqueda por tandas de `#billboard` (tanda 156). Todo inyectado: aquí no hay red, DOM ni IndexedDB, y se prueba en Node.
//
// La cuota de `/search` la comparte toda la app, así que:
//   · un tema cada vez, `PAUSA_MS` entre búsquedas y ningún reintento automático (`_maxRetries: 0`);
//   · cada respuesta se guarda APENAS llega, antes de pedir la siguiente: cortar no pierde nada de lo pagado;
//   · el primer error (429, la pausa, 5xx, la red, una respuesta que no tiene la forma esperada) para la tanda. Ese tema no se guarda:
//     «Spotify falló» no es «Spotify no lo tiene». El corte dice qué tema fue: si no era la cuota, la vista lo deja para el final (T163);
//   · lo ya guardado no se vuelve a pedir, tampoco si lo buscó otra pestaña después de que se abriera esta (`leer`).
//
// 🔴 Se guarda lo que CONTESTÓ Spotify, no qué candidato se eligió: `elegirCandidato` se recalcula al pintar, así que la regla se puede
// arreglar sin gastar otra búsqueda.

import { claveDeTema, consulta } from './billboard.js?v=403';

export const PREFIJO_TEMA = 'billboard_tema_v1_';
export const CANDADO = 'fonoteca-billboard';
export const PAUSA_MS = 120;
const LIMITE = 10;

export const urlDeBusqueda = (tema) => `/search?q=${encodeURIComponent(consulta(tema))}&type=track&limit=${LIMITE}`;

function tapaChica(imagenes) {
  const con = (imagenes || []).filter((x) => x?.url);
  if (!con.length) return null;
  return con.reduce((a, b) => ((b.width || Infinity) < (a.width || Infinity) ? b : a), con[con.length - 1]).url;
}

/** Lo que se guarda de una respuesta. */
export function registroDe(items, fecha) {
  return {
    fecha,
    candidatos: items.filter((t) => t?.id).slice(0, LIMITE).map((t) => ({
      id: t.id,
      n: t.name || '',
      a: (t.artists || []).map((x) => x?.name).filter(Boolean),
      al: t.album?.name || '',
      img: tapaChica(t.album?.images),
    })),
  };
}

/**
 * Busca hasta `cuantas` de `temas`, en orden.
 *
 * @param {object} o
 * @param {Array} o.temas      lo que falta buscar
 * @param {number} o.cuantas   el tope de búsquedas de esta tanda
 * @param {(url: string, opciones: object) => Promise<any>} o.pedir   `spotifyFetch`
 * @param {(clave: string, registro: object) => Promise<void>} o.guardar
 * @param {(clave: string) => Promise<object|null>} [o.leer]   lo ya guardado de un tema: si está, no se pide
 * @param {(ms: number) => Promise<void>} o.esperar
 * @param {() => boolean} o.seguir   `false` = «Parar» o la ruta cambió
 * @param {(paso: { clave: string, registro: object, busquedas: number }) => void} [o.alGuardar]
 * @param {LockManager} [o.candados]   `navigator.locks`; sin él, no hay candado entre pestañas
 * @returns {Promise<{ ocupado?: true, busquedas: number, corte: null | { tipo: 'error'|'lectura'|'guardado'|'parada', busquedas: number, error?: Error, tema?: Array } }>}
 *   `busquedas` cuenta también la que falló.
 */
export async function buscarTanda(o) {
  if (!o.candados?.request) return recorrer(o);
  return o.candados.request(CANDADO, { ifAvailable: true }, (candado) => (candado ? recorrer(o) : { ocupado: true, busquedas: 0, corte: null }));
}

async function recorrer({ temas, cuantas = temas.length, pedir, guardar, leer = null, esperar, seguir, alGuardar = () => {}, ahora = () => new Date() }) {
  let busquedas = 0;
  const cortar = (tipo, error, tema) => ({ busquedas, corte: { tipo, busquedas, ...(error ? { error } : {}), ...(tema ? { tema } : {}) } });
  for (const tema of temas) {
    if (busquedas >= cuantas) break;
    if (!seguir()) return cortar('parada');
    const clave = claveDeTema(tema);
    if (leer) {
      let previo;
      try { previo = await leer(clave); } catch (error) { return cortar('lectura', error); }
      if (previo) { alGuardar({ clave, registro: previo, busquedas }); continue; }
    }
    if (busquedas) await esperar(PAUSA_MS);
    if (!seguir()) return cortar('parada');

    busquedas++;
    let items;
    try {
      items = (await pedir(urlDeBusqueda(tema), { _maxRetries: 0 }))?.tracks?.items;
      if (!Array.isArray(items)) throw new Error('Spotify ha contestado algo que no se entiende.');
    } catch (error) {
      return cortar('error', error, tema);
    }
    const registro = registroDe(items, ahora().toISOString());
    try { await guardar(clave, registro); } catch (error) { return cortar('guardado', error); }
    alGuardar({ clave, registro, busquedas });
  }
  return { busquedas, corte: null };
}
