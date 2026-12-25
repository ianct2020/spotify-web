// Loader para `tests/lastfm-pro.test.mjs` (v=399, tanda 167).
//
// REALES: `#genre`, `#rabbit`, «Agrupar por estilo» de `#recs`, `api/lastfm.js` entero (el test pone el `fetch`) y lo puro
// de lo que dependen. IndexedDB, al doble en memoria de la tanda 60. El resto: lo que importa `by-genre.js`, a sus dobles
// de la tanda 86 (menos los me gusta, que pone el test); lo demás, a `t132-doble.mjs`.
const AQUI = new URL('../..', import.meta.url).href.replace(/\/$/, '');
const REALES = ['features/by-genre.js', 'features/rabbit-hole.js', 'features/recommendations.js', 'features/genre-groups.js', 'api/lastfm.js', 'storage.js',
  'util/recs-estilo.js', 'util/recs-similares.js', 'util/resolver-tema.js', 'util/generos-regla.js', 'util/generos-escaneo.js', 'util/generos-artista.js',
  'util/autocorrect-lastfm.js', 'util/mb-pais.js', 'util/mapa-escaneo.js', 'util/mapa-paises.js', 'util/track-match.js',
  'util/genre-reason.js', 'util/cache-solo-exitos.js',
  'util/generos-mb.js', 'util/generos-mb-red.js', 'util/rabbit.js'];   // T168 (v=400)
const doble = (r, n) => ({ ...r, url: `${AQUI}/tests/dobles/${n}`, shortCircuit: true });

export async function resolve(specifier, context, next) {
  const r = await next(specifier, context);
  const i = r.url.indexOf('/src/js/');
  if (i < 0) return r;
  const rel = r.url.slice(i + 8).split('?')[0];
  if (rel === 'idb.js') return doble(r, 'idb-generos-doble.mjs');
  if (REALES.includes(rel)) return r;
  if (context.parentURL?.includes('/features/by-genre.js')) return doble(r, rel === 'api.js' ? 'api-errores-hecho-doble.mjs' : 'vista-genre-doble.mjs');
  return doble(r, 't132-doble.mjs');
}
