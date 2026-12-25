// Un MusicBrainz de mentira para los bancos que buscan géneros (v=400, tanda 168). TODO INVENTADO; nada sale a `musicbrainz.org`.
//
// `#mapa` y `router-teardown` tienen el suyo (`crearMB` de `mapa-datos.mjs`), con áreas y países; éste contesta etiquetas.

/** Un artista de la búsqueda, con sus etiquetas (`[nombre, votos]`). */
export const artistaMB = (id, name, tags = []) => ({ id, name, 'sort-name': name, tags: tags.map(([t, count]) => ({ name: t, count })) });

/** Qué se está pidiendo: `{ tipo: 'busqueda' | 'alias' | 'grabacion', nombre }`. */
export function leerPedido(url) {
  const u = new URL(url), q = u.searchParams.get('query') || '';
  const nombre = (q.match(/artist:"((?:[^"\\]|\\.)*)"/) || [])[1]?.replace(/\\(.)/g, '$1');
  return { tipo: u.pathname === '/ws/2/recording/' ? 'grabacion' : / OR alias:/.test(q) ? 'alias' : u.pathname === '/ws/2/artist/' ? 'busqueda' : 'otra', nombre };
}

/** El cuerpo de la respuesta. `artistas`: nombre → la lista que da la búsqueda. `firman`: nombre → los ids que firman su tema. */
export function cuerpoMB({ tipo, nombre }, { artistas, firman = {} }) {
  if (tipo === 'grabacion') return JSON.stringify({ recordings: (firman[nombre] || []).map((id) => ({ 'artist-credit': [{ artist: { id } }] })) });
  return JSON.stringify({ artists: tipo === 'busqueda' ? artistas[nombre] || [] : [] });
}

/** Pone `responder(url, { marco, metodo, cabeceras })` → `{ status, cuerpo }` por encima del `fetch` que haya. */
export function instalarMB(responder, marco) {
  const debajo = window.fetch;
  window.fetch = (entrada, opciones = {}) => {
    const abs = new URL(typeof entrada === 'string' ? entrada : entrada.url ?? entrada.href, location.href);
    if (abs.hostname !== 'musicbrainz.org') return debajo(entrada, opciones);
    return new Promise((resolver, rechazar) => {
      const signal = opciones.signal;
      let hecha = false;
      const abortar = () => { if (hecha) return; hecha = true; rechazar(new DOMException('abortado', 'AbortError')); };
      if (signal?.aborted) return abortar();
      signal?.addEventListener('abort', abortar, { once: true });
      responder(abs.href, { marco, metodo: String(opciones.method || 'GET').toUpperCase(), cabeceras: Object.keys(opciones.headers || {}), signal })
        .then((r) => { if (hecha) return; hecha = true; resolver(new Response(r.cuerpo, { status: r.status, headers: { 'content-type': 'application/json' } })); }, rechazar);
    });
  };
}
