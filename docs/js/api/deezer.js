// Deezer: los artistas parecidos y los temas más escuchados (v=399, tanda 167).
//
// POR QUÉ: desde el 1/12/2026 Last.fm solo deja leer su API con una cuenta Pro (403 con `{"error": 33}`).
// `#similar` y `#recs` sacan de acá lo que antes le pedían. Deezer no pide clave; no manda CORS, pero
// contesta JSONP, que es como ya le hablaban los previews (`preview-providers.js`).
//
// 🔴 NADA de lo que contesta va a disco: ni localStorage, ni IndexedDB, ni JSON horneado. Sus términos
// (https://developers.deezer.com/termsofuse) piden uso no comercial y privado, así que se consulta en
// vivo. Lo único que se recuerda es el id de cada artista, en memoria, mientras dure la carga.
//
// 🔴 Un fallo TIRA siempre (con `codigo` si Deezer mandó uno) y no se memoiza. `null` y `[]` quieren
// decir «contestó, y no hay». Quien llama no los puede confundir.
//
// Medido con curl el 24/12/2026, con 8 artistas: `/artist/{id}/related` dio 20 a los ocho aunque se le
// pidan 50, y `/artist/{id}/top?limit=30` dio 30. El límite de 50 pedidos cada 5 s por IP es el de su
// documentación; no se midió. Al pasarse contesta 200 con `{"error": {"code": 4}}`.

import { mismoArtistaAutocorregido } from '../util/autocorrect-lastfm.js?v=405';

const BASE = 'https://api.deezer.com';
const TIEMPO_MAX_MS = 6000;
export const INTERVALO_DEEZER_MS = 150;
export const ESPERA_CUOTA_MS = 5000;
const CODIGO_CUOTA = 4;

/**
 * Un pedido por JSONP, sin ritmo ni reintentos: resuelve con el cuerpo tal cual (también si trae
 * `error`) y tira si el `<script>` falla o no contesta en 6 segundos. Es el que vivía en
 * `preview-providers.js`; los previews lo siguen usando directo.
 */
export function deezerJsonp(ruta, params = {}) {
  return new Promise((resolve, reject) => {
    const cb = '_dz_cb_' + Math.random().toString(36).slice(2);
    const script = document.createElement('script');
    let done = false;
    const timeout = setTimeout(() => finish(new Error('deezer timeout'), null), TIEMPO_MAX_MS);
    function finish(err, data) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      try { delete window[cb]; } catch { window[cb] = undefined; }
      script.remove();
      if (err) reject(err); else resolve(data);
    }
    window[cb] = (data) => finish(null, data);
    script.onerror = () => finish(new Error('deezer script error'), null);
    const qs = Object.entries(params).map(([k, v]) => `${k}=${encodeURIComponent(v)}&`).join('');
    script.src = `${BASE}${ruta}?${qs}output=jsonp&callback=${cb}`;
    document.body.appendChild(script);
  });
}

const relojReal = {
  // `performance.now()` y no `Date.now()`: si se corrige la hora del sistema, el ritmo no se cuelga.
  ahora: () => performance.now(),
  esperar: (ms) => new Promise((r) => setTimeout(r, ms)),
};

/** El cliente, con la red y el reloj inyectables (los tests). La app usa el de abajo. */
export function crearDeezer({ jsonp = deezerJsonp, reloj = relojReal } = {}) {
  let proximo = -Infinity;      // antes de este momento no arranca ningún pedido
  const ids = new Map();        // nombre en minúsculas → { id, name } | null (contestó y no está)

  async function turno() {
    const inicio = Math.max(reloj.ahora(), proximo);
    proximo = inicio + INTERVALO_DEEZER_MS;
    for (let falta; (falta = inicio - reloj.ahora()) > 0;) await reloj.esperar(falta);
  }

  async function pedirDeezer(ruta, params = {}) {
    for (let intento = 0; ; intento++) {
      await turno();
      const cuerpo = await jsonp(ruta, params);
      if (cuerpo?.error) {
        const codigo = cuerpo.error.code ?? null;
        if (codigo === CODIGO_CUOTA && intento === 0) {
          // Se frena a todos, no solo a este: la cuota es de la IP.
          proximo = Math.max(proximo, reloj.ahora() + ESPERA_CUOTA_MS);
          continue;
        }
        throw Object.assign(new Error(`Deezer ${codigo}: ${cuerpo.error.message || 'error sin mensaje'}`), { codigo });
      }
      // Un cuerpo que no es una lista tampoco es «no hay».
      if (!Array.isArray(cuerpo?.data)) throw new Error('Deezer ha contestado algo que no se entiende');
      return cuerpo;
    }
  }

  /**
   * El artista de Deezer que se llama así, `{ id, name }`, o `null` si no está. Nunca el primero a
   * ciegas: tiene que ser la misma escritura del nombre. Entre homónimos gana el de más seguidores, que
   * puede no ser el tuyo (se acepta: Deezer no da con qué distinguirlos).
   */
  async function buscarArtista(nombre) {
    const k = String(nombre).toLowerCase();
    if (ids.has(k)) return ids.get(k);
    const { data } = await pedirDeezer('/search/artist', { q: nombre, limit: 10 });
    let mejor = null;
    for (const a of data) {
      if (!a?.id || !a.name || !mismoArtistaAutocorregido(nombre, a.name)) continue;
      if (!mejor || (a.nb_fan || 0) > (mejor.nb_fan || 0)) mejor = a;
    }
    const r = mejor && { id: mejor.id, name: mejor.name };
    ids.set(k, r);
    return r;
  }

  /**
   * `[{ name, id, puesto }]` en el orden de Deezer (no da ningún porcentaje), sin el propio ni repetidos. Con `id`
   * se ahorra la búsqueda y no puede salir un homónimo (v=400).
   */
  async function getSimilarArtists(nombre, limit = 50, id = null) {
    const propio = id ? { id, name: nombre } : await buscarArtista(nombre);
    if (!propio) return [];
    const { data } = await pedirDeezer(`/artist/${propio.id}/related`, { limit });
    const vistos = new Set([propio.name.toLowerCase(), String(nombre).toLowerCase()]);
    const out = [];
    for (const a of data) {
      const k = a?.name?.toLowerCase();
      if (!k || a.id === propio.id || vistos.has(k)) continue;
      vistos.add(k);
      out.push({ name: a.name, id: a.id, puesto: out.length + 1 });
    }
    return out.slice(0, limit);
  }

  /**
   * `[{ name, artist }]`, lo que espera `resolverTemaEnSpotify()`. `artist` es el nombre PEDIDO: el de
   * Deezer es el del dueño del disco, que en una colaboración es otro. Con `id` se ahorra la búsqueda.
   */
  async function getArtistTopTracks(nombre, limit = 20, id = null) {
    const suId = id ?? (await buscarArtista(nombre))?.id;
    if (!suId) return [];
    const { data } = await pedirDeezer(`/artist/${suId}/top`, { limit });
    return data.filter((t) => t?.title).map((t) => ({ name: t.title, artist: nombre }));
  }

  return { pedirDeezer, buscarArtista, getSimilarArtists, getArtistTopTracks };
}

export const { pedirDeezer, buscarArtista, getSimilarArtists, getArtistTopTracks } = crearDeezer();
export const TEXTO_DEEZER_NO_CONTESTA = 'Deezer no ha contestado. Vuelve a intentarlo.';
