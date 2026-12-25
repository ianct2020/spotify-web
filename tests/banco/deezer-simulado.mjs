// Un Deezer de mentira para los bancos (v=399, tanda 167). TODO INVENTADO; nada sale a `api.deezer.com`.
//
// Deezer va por JSONP, un `<script>`: el `fetch` simulado de `simulado.mjs` no lo ve. Acá se corta en `appendChild`,
// antes de que el navegador lo pida, y se contesta llamando a su callback.

/** `responder(url)` → el cuerpo, `'caido'` (el `<script>` falla), o una promesa de cualquiera de los dos. */
export function instalarDeezer(responder) {
  const original = Node.prototype.appendChild;
  Node.prototype.appendChild = function appendChild(n) {
    if (n?.tagName !== 'SCRIPT' || !/^https:\/\/api\.deezer\.com\//.test(n.src || '')) return original.call(this, n);
    const url = new URL(n.src);
    Promise.resolve(responder(url)).then((r) => (r === 'caido' ? n.onerror?.() : window[url.searchParams.get('callback')]?.(r)));
    return n;
  };
}

/**
 * Un catálogo con las tres rutas que usa `api/deezer.js`. `parecidos` y `temas`: nombre → lista de nombres / de títulos, o
 * `'caido'`. Un artista que no está en ninguno de los dos (ni como parecido) no existe: `/search/artist` contesta otros.
 */
export function crearCatalogo({ parecidos = {}, temas = {} }) {
  const nombres = [...new Set([...Object.keys(parecidos), ...Object.values(parecidos).flatMap((l) => (Array.isArray(l) ? l : [])), ...Object.keys(temas)])];
  const idDe = (n) => 1000 + nombres.indexOf(n);
  const artista = (n) => ({ id: idDe(n), name: n, nb_fan: 100, type: 'artist' });
  /** A quién se le pregunta en esta url (el nombre buscado, o el del id). */
  const quien = (url) => url.searchParams.get('q') ?? nombres[+url.pathname.split('/')[2] - 1000];
  const metodo = (url) => (url.pathname === '/search/artist' ? 'deezer.buscar' : `deezer.${url.pathname.split('/')[3]}`);
  const responder = (url) => {
    const n = quien(url), m = metodo(url), limite = +url.searchParams.get('limit') || 25;
    if (m === 'deezer.buscar') {
      // Un homónimo con menos seguidores, siempre primero: elegir «el primero» daría un id que no existe.
      return { data: nombres.includes(n) ? [{ id: 1, name: n.toUpperCase(), nb_fan: 2 }, artista(n)] : [{ id: 2, name: `${n} Tributo`, nb_fan: 9 }], total: 2 };
    }
    const lista = m === 'deezer.related' ? parecidos[n] : m === 'deezer.top' ? temas[n] : null;
    if (lista === 'caido') return 'caido';
    if (!lista && !nombres.includes(n)) return { error: { type: 'DataException', message: 'no data', code: 800 } };
    return { data: (lista || []).slice(0, limite).map((x) => (m === 'deezer.related' ? artista(x) : { title: x, artist: { name: 'Otro Dueño' } })), total: (lista || []).length };
  };
  return { responder, quien, metodo };
}
