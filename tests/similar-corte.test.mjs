// tests/similar-corte.test.mjs — `#similar`: un corte de Spotify no es «sin match» (tanda 164)
//
// Hasta v=400, si Spotify dejaba de contestar mientras se resolvían los temas, un `catch` vacío los pintaba como «sin match» y
// seguía pidiendo. Ahora para en el primer error, deja lo encontrado y lo dice arriba, como `#rabbit`. Corre el código REAL de
// `features/similar-artists.js` (las funciones, sacadas del fuente) con una Spotify y un DOM de mentira. Todo inventado.
//
//   RAIZ_T164=<carpeta> node tests/similar-corte.test.mjs     contra otra copia (v=400: rojo)

import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const RAIZ = process.env.RAIZ_T164 || join(dirname(fileURLToPath(import.meta.url)), '..');
let bien = 0, mal = 0;
const ok = (c, m) => { console.log(`  ${c ? '✓' : '✗'} ${m}`); c ? bien++ : mal++; };
const src = readFileSync(join(RAIZ, 'src/js/features/similar-artists.js'), 'utf8');
const util = (p) => import(pathToFileURL(join(RAIZ, 'src/js/util', p)).href);
const { limpiaParaQuery, titleMatches, artistMatches } = await util('track-match.js');
const { textoCorte, textoSinResolver } = await util('recs-estilo.js');
const sacar = (f) => (src.match(new RegExp(`(?:async )?function ${f}\\([^\\n]*\\{\\n[\\s\\S]*?\\n}\\n`)) || [''])[0];
const cuerpos = ['resolveTracksOnSpotify', 'renderResolvedTracks', 'filaHtml'].map(sacar);
ok(cuerpos.every((c) => c.length > 200), 'se encontraron las tres funciones');

const TEMAS = ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco'].map((n) => ({ name: `Tema ${n}`, artist: 'Banda Inventada' }));
const hallado = (t, i) => ({ tracks: { items: [{ id: `id${i}`, uri: `spotify:track:id${i}`, name: t.name, artists: [{ name: t.artist }], album: { id: 'al', name: 'Disco', total_tracks: 1, images: [] } }] } });

/** `fallaEn`: el índice que tira. `salirEn`: durante esa búsqueda el usuario se va de la vista. `sinMatch`: ese no está. */
async function correr({ fallaEn = -1, salirEn = -1, sinMatch = -1 } = {}) {
  let vigente = true, busquedas = 0;
  const escrituras = [], avisos = [];
  const nodo = () => ({ textContent: '' });
  const el = { _h: '', get innerHTML() { return this._h; }, set innerHTML(v) { escrituras.push(vigente); this._h = v; }, querySelector: () => ({ set textContent(v) { escrituras.push(vigente); } }), querySelectorAll: () => [], addEventListener: () => {} };
  const deps = {
    limpiaParaQuery, titleMatches, artistMatches, textoCorte, textoSinResolver,
    spotifyFetch: async () => { const i = busquedas++; if (i === salirEn) vigente = false; if (i === fallaEn) throw new Error('429 inventado'); return i === sinMatch ? { tracks: { items: [] } } : hallado(TEMAS[i], i); },
    escapeHtml: (s) => String(s), playingKey: () => null, isPlayingAudio: () => false, iconoPlay: () => '', iconoPausa: () => '', iconoFicha: () => '', iconoDisco: () => '',
    accionesDeFila: () => {}, createPlaylistFromPicks: () => {}, document: { getElementById: (id) => (id === 'similar-tracks' ? el : nodo()) }, console: { warn: (...a) => avisos.push(a) },
  };
  const fn = new Function('d', `const { ${Object.keys(deps).join(', ')} } = d;\nlet resolvedTracks = [], corte = null; const pickedUris = new Set();\n${cuerpos.join('\n')}\nreturn { resolver: resolveTracksOnSpotify, filas: () => resolvedTracks, corte: () => corte, marcados: pickedUris };`)(deps);
  await fn.resolver(TEMAS, el, () => vigente);
  return { busquedas, html: el.innerHTML, filas: fn.filas(), corte: fn.corte(), marcados: fn.marcados.size, tarde: escrituras.filter((v) => !v).length, avisos };
}

console.log('· Spotify deja de contestar en el tercer tema');
let r = await correr({ fallaEn: 2 });
ok(r.busquedas === 3, `🔴 para en el primer error: 3 búsquedas (${r.busquedas})`);
ok(r.filas.length === 2 && r.filas.every((f) => f.matched) && r.marcados === 2, `quedan los dos primeros, elegidos (${r.filas.length})`);
ok(!r.html.includes('sin match en Spotify'), '🔴 ningún «sin match» de más');
ok(r.html.includes('Spotify dejó de contestar después de 3 búsquedas: la lista está incompleta.') && r.html.includes('429 inventado') && r.html.includes('Sin resolver: Tema Tres, Tema Cuatro, Tema Cinco.'), 'arriba: qué pasó, el error crudo y los que faltan');
ok(r.html.indexOf('data-similar-corte') >= 0 && r.html.indexOf('data-similar-corte') < r.html.indexOf('Tema Uno'), 'la tarjeta va antes de los temas');
ok(r.avisos.some((a) => a[1]?.message === '429 inventado'), 'y el error, a la consola');

console.log('· sin errores, como siempre');
r = await correr({ sinMatch: 1 });
ok(r.busquedas === 5 && r.filas.length === 5 && r.corte === null && !r.html.includes('data-similar-corte') && r.html.split('sin match en Spotify').length === 2, 'cinco búsquedas, un «sin match» de verdad y ninguna tarjeta');
ok(r.filas[0].albumTotal === 1, 'la fila sigue trayendo `albumTotal` (avisa que el disco es un single)');

console.log('· salir de la vista en el medio');
for (const [que, o] of [['con la búsqueda bien', { salirEn: 2 }], ['con la búsqueda que falla', { salirEn: 2, fallaEn: 2 }]]) {
  r = await correr(o);
  ok(r.busquedas === 3 && r.tarde === 0 && r.filas.length === 2 && r.corte === null, `${que}: no pide más y no toca nada (${r.busquedas} búsquedas, ${r.tarde} escrituras tarde, ${r.filas.length} filas)`);
}

console.log('· el corte se limpia al elegir a otro');
ok(/resolvedTracks = \[\];\n\s*corte = null;/.test(sacar('pickSimilarArtist')), '`pickSimilarArtist` lo pone en `null`');

console.log(`\n${bien} asserts OK · ${mal} fallaron`);
process.exit(mal ? 1 : 0);
