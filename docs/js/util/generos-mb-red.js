// Lo de verdad que se le enchufa a `escanearGeneros()` en las tres vistas que buscan géneros (v=400, tanda 168):
// el `fetch` a MusicBrainz, el reloj, el candado de `#mapa` y la relectura de lo guardado. La regla y el bucle son
// puros (`util/generos-mb.js` y `util/generos-escaneo.js`); esto es lo único que toca el navegador, escrito una vez.

import { registroEtiquetas, setCachedTags, adoptarEtiquetas } from '../api/lastfm.js?v=403';
import { idbEntriesEnRango } from '../idb.js?v=403';
import { conCandado } from './mapa-escaneo.js?v=403';
import { PREFIJO_ARTISTA, PREFIJO_AREA } from './mapa-paises.js?v=403';
import { escanearGeneros, leerFrescos, registroConFrescos } from './generos-escaneo.js?v=403';

// Una espera que se corta si se para la búsqueda.
const reloj = {
  ahora: () => Date.now(),
  esperar: (ms, signal) => new Promise((res) => {
    const t = setTimeout(res, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true });
  }),
};

// SIN ninguna cabecera propia, como `#mapa`: una que no sea de las simples agrega una petición OPTIONS por pedido.
async function pedirMB(url, { signal } = {}) {
  const res = await fetch(url, { signal });
  let datos = null;
  if (res.status === 200) {
    try { datos = await res.json(); } catch (e) { if (signal?.aborted) throw e; }
  }
  return { status: res.status, datos };
}

// Lo que `#mapa` ya resolvió, solo para leerlo. Si no se puede leer, se busca sin él: cuesta algún pedido de más.
async function leerMapa(uid) {
  const artistas = new Map(), areas = new Map();
  try {
    for (const [, w] of await idbEntriesEnRango(`${PREFIJO_ARTISTA}${uid}_`)) {
      const v = w?.value;
      if (v && v.v === 1 && v.uid === uid && typeof v.nombre === 'string') artistas.set(v.nombre, v);
    }
    for (const [k, w] of await idbEntriesEnRango(PREFIJO_AREA)) if (w?.value) areas.set(k.slice(PREFIJO_AREA.length), w.value);
  } catch (e) {
    console.warn('[géneros] no se pudo leer lo de #mapa (se busca sin eso):', e?.message || e);
  }
  return { artistas, areas };
}

// La búsqueda en curso de ESTA pestaña: al volver mientras la anterior termina de abortar, se espera a que suelte
// el candado antes de pedirlo (si no, se diría «hay otra búsqueda en otra pestaña»).
let enCurso = null;

/**
 * Busca los géneros de `lista` con el candado tomado. El almacén de etiquetas de `uid` tiene que estar cargado.
 * `alEmpezar(registro)`, con el candado en la mano y lo de otras pestañas ya releído, antes del primer pedido.
 *
 * @returns {Promise<{candado: 'propio'|'ocupado'|'sin-soporte', valor: {motivo, noSePudo, peticiones} | null}>}
 */
export async function buscarGeneros({ uid, lista, signal, seguir, saltar, sinTema, onPeticion, onArtista, alEmpezar = null }) {
  while (enCurso) await enCurso;
  const parado = { motivo: 'parado', noSePudo: [], peticiones: 0 };
  if (signal?.aborted || !seguir()) return { candado: 'propio', valor: parado };
  const corrida = conCandado(globalThis.navigator?.locks, async () => {
    // Otra pestaña pudo haber buscado mientras ésta miraba, y el `Map` del almacén no lo sabe.
    const frescos = await leerFrescos(uid, idbEntriesEnRango);
    adoptarEtiquetas(frescos);
    const mapa = await leerMapa(uid);
    if (signal?.aborted || !seguir()) return parado;
    const registro = registroConFrescos(registroEtiquetas, () => frescos);
    await alEmpezar?.(registro);
    if (signal?.aborted || !seguir()) return parado;
    return escanearGeneros({
      lista, registro, mapa, pedir: pedirMB, reloj, signal, seguir, saltar, sinTema, onPeticion, onArtista,
      guardar: (nombre, tags, extra) => setCachedTags(nombre, tags, 'musicbrainz', extra),
    });
  });
  enCurso = corrida.then(() => {}, () => {}).finally(() => { enCurso = null; });
  return corrida;
}
