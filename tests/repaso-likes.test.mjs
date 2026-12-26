// «Repaso de me gusta» (tanda 153, v=389): la regla pura y lo que la vista NO hace.
//
// POR QUÉ EXISTE: Ian tiene una playlist propia, «w five», cuya regla es que todo lo que hay dentro tenga like. Hasta v=388 no había
// forma de ver en la app qué canciones de una playlist NO están en tus me gusta. La vista nueva (`#repaso-likes`) se apoya en una regla
// PURA, `src/js/util/repaso-likes.js` (sin red, sin DOM, sin IndexedDB), y esto la prueba con datos INVENTADOS (el repo es público):
//
//   1. `clasificarItems`: qué es repasable (pista con id de 22, no local, no episodio) y qué se salta, contado por motivo.
//   2. `faltantes`: solo las que Spotify no dio por `true`, en el orden de la playlist.
//   3. `conOtraEdicion`: la misma canción en otra edición (un remaster sí, un directo no: la regla de v=371, importada).
//   4. `nombreNormalizado` / `elegirPorDefecto`: «w five» y sus formas, y nada que se le parezca.
//   5. Los textos (singular, plural, las partes en 0 no salen, números con `toLocaleString('es-ES')`).
//   6. Lectura estática: la vista no importa nada que borre, llama a `vigilarRuta`, abrir no repasa, y los módulos de los que depende
//      siguen byte a byte como en 5fed848.
//
// `RAIZ_T153=/otra/copia node tests/repaso-likes.test.mjs` lo corre contra otra copia (así se midió el rojo contra 5fed848).
// Correr con: node tests/repaso-likes.test.mjs

import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const AQUI = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = resolve(process.env.RAIZ_T153 || AQUI);
const BASE = '5fed848';

let ok = 0, fallos = 0;
function comprobar(nombre, cond, detalle = '') {
  if (cond) { ok++; return; }
  fallos++;
  console.error(`  FALLA  ${nombre}${detalle ? '\n         ' + detalle : ''}`);
}
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ── el módulo ────────────────────────────────────────────────────────────────
const RUTA_MOD = join(RAIZ, 'src/js/util/repaso-likes.js');
const RUTA_VISTA = join(RAIZ, 'src/js/features/repaso-likes.js');
comprobar('existe src/js/util/repaso-likes.js (la regla pura)', existsSync(RUTA_MOD), RUTA_MOD);
comprobar('existe src/js/features/repaso-likes.js (la vista)', existsSync(RUTA_VISTA), RUTA_VISTA);

let M = null;
if (existsSync(RUTA_MOD)) {
  try { M = await import(pathToFileURL(RUTA_MOD).href); } catch (e) { comprobar('el módulo se importa en Node', false, e.message); }
}
const NOMBRES = ['pistaDeItem', 'clasificarItems', 'faltantes', 'conOtraEdicion', 'nombreNormalizado', 'elegirPorDefecto', 'textoCabecera', 'textoSaltadas', 'textoRepetidas'];
for (const n of NOMBRES) comprobar(`exporta ${n}`, typeof M?.[n] === 'function');

// ── datos inventados ─────────────────────────────────────────────────────────
// Ids de 22 caracteres [a-zA-Z0-9], como los de Spotify, inventados.
const id = (n) => `T153inventadaPista${String(n).padStart(4, '0')}`;
const ART = { id: 'T153inventadaArtista01', name: 'Artista Inventado Uno' };
const ART2 = { id: 'T153inventadaArtista02', name: 'Artista Inventado Dos' };
const pista = (n, nombre, extra = {}) => ({
  id: id(n), uri: `spotify:track:${id(n)}`, type: 'track', name: nombre, artists: [ART],
  album: { id: `T153inventadaAlbum${String(n).padStart(4, '0')}`, name: `Disco inventado ${n}`, images: [] }, ...extra,
});

if (M && NOMBRES.every((n) => typeof M[n] === 'function')) {
  // ── 1. clasificarItems ─────────────────────────────────────────────────────
  const a = pista(1, 'Canción inventada A');
  const b = pista(2, 'Canción inventada B');
  const items = [
    { added_at: 'x', item: a },                                                     // post-migración
    { added_at: 'x', track: b },                                                    // la forma vieja
    { added_at: 'x', item: { ...pista(3, 'Local inventado'), id: null, is_local: true, uri: 'spotify:local:Artista:Disco:Local+inventado:200' } },
    { added_at: 'x', item: { ...pista(4, 'Local con id'), is_local: true } },       // local aunque traiga id
    { added_at: 'x', item: { ...pista(5, 'Uri local'), uri: 'spotify:local:a:b:c:1' } },
    { added_at: 'x', item: { id: id(6), uri: `spotify:episode:${id(6)}`, type: 'episode', name: 'Episodio inventado' } },
    null,
    { added_at: 'x', item: null },
    { added_at: 'x', item: { ...pista(7, 'Sin id'), id: null } },
    { added_at: 'x', item: { ...pista(8, 'Id corto'), id: 'corto' } },
    { added_at: 'x', item: { ...a } },                                              // repetida
    { added_at: 'x', item: { ...pista(9, 'Sin type'), type: undefined } },          // sin `type`: cuenta como pista
  ];
  comprobar('1a pistaDeItem lee item.item', M.pistaDeItem(items[0])?.id === a.id);
  comprobar('1b pistaDeItem lee item.track', M.pistaDeItem(items[1])?.id === b.id);
  comprobar('1c pistaDeItem(null) es null', M.pistaDeItem(null) === null && M.pistaDeItem({ item: null }) === null);
  const c = M.clasificarItems(items);
  comprobar('1d repasables en orden y una vez por id', igual(c.repasables.map((t) => t.id), [id(1), id(2), id(9)]), JSON.stringify(c.repasables.map((t) => t.id)));
  comprobar('1e saltadas por motivo', igual(c.saltadas, { local: 3, episodio: 1, 'sin-id': 4, repetida: 1 }), JSON.stringify(c.saltadas));
  comprobar('1f la repetida se queda con la PRIMERA aparición', c.repasables[0] === a);
  comprobar('1g sin items: todo en 0', igual(M.clasificarItems([]), { repasables: [], saltadas: { local: 0, episodio: 0, 'sin-id': 0, repetida: 0 } }));
  comprobar('1h un audiolibro/capítulo es «episodio»', M.clasificarItems([{ item: { ...pista(10, 'Cap'), type: 'chapter' } }]).saltadas.episodio === 1);

  // ── 2. faltantes ───────────────────────────────────────────────────────────
  const rep = [pista(11, 'Uno'), pista(12, 'Dos'), pista(13, 'Tres'), pista(14, 'Cuatro')];
  const contiene = new Map([[id(11), true], [id(12), false], [id(14), true]]);   // 13 ausente
  comprobar('2a faltan las que no son true, en orden', igual(M.faltantes(rep, contiene).map((t) => t.id), [id(12), id(13)]));
  comprobar('2b con todo true, nada', M.faltantes(rep.slice(0, 1), contiene).length === 0);
  comprobar('2c un valor que no es true estricto cuenta como falta', M.faltantes([pista(15, 'X')], new Map([[id(15), 'true']])).length === 1);

  // ── 3. conOtraEdicion ──────────────────────────────────────────────────────
  const tema = pista(20, 'Tema inventado');
  const otroTema = pista(21, 'Otro tema inventado');
  const deOtro = pista(22, 'Tercer tema inventado');
  const like = (t) => ({ added_at: '2026-01-01T00:00:00Z', track: t });
  const likes = [
    like({ ...pista(30, 'Tema inventado - Remastered 2011'), album: { id: 'T153inventadaAlbum0030', name: 'Disco remasterizado inventado', images: [] } }),
    like(pista(31, 'Otro tema inventado - Live')),
    like({ ...pista(32, 'Tercer tema inventado'), artists: [ART2] }),
  ];
  const r = M.conOtraEdicion([tema, otroTema, deOtro], likes);
  comprobar('3a devuelve uno por faltante, en orden', r.length === 3 && r[0].pista === tema && r[1].pista === otroTema && r[2].pista === deOtro);
  comprobar('3b el remaster de otra edición marca', igual(r[0].otraEdicion, { id: id(30), album: 'Disco remasterizado inventado' }), JSON.stringify(r[0].otraEdicion));
  comprobar('3c un «- Live» NO es la misma canción (v=371)', r[1].otraEdicion === null, JSON.stringify(r[1].otraEdicion));
  comprobar('3d otro artista NO', r[2].otraEdicion === null, JSON.stringify(r[2].otraEdicion));
  comprobar('3e sin me gusta, todo null', M.conOtraEdicion([tema, otroTema], []).every((x) => x.otraEdicion === null));
  comprobar('3f el mismo id no es «otra edición»', M.conOtraEdicion([tema], [like(tema)])[0].otraEdicion === null);

  // ── 4. nombreNormalizado y elegirPorDefecto ────────────────────────────────
  for (const n of ['w five', 'W Five', 'wfive', 'w-five', 'W  FÍVE']) comprobar(`4a «${n}» → wfive`, M.nombreNormalizado(n) === 'wfive', M.nombreNormalizado(n));
  const pl = (n, nombre) => ({ id: `T153inventadaLista${String(n).padStart(4, '0')}`, name: nombre });
  for (const n of ['w fives', 'w five 2', 'my w five', 'w three']) {
    comprobar(`4b «${n}» NO se elige`, M.elegirPorDefecto([pl(1, n)]) === null);
  }
  comprobar('4c «W Five» se elige', M.elegirPorDefecto([pl(1, 'Otra'), pl(2, 'W Five')])?.id === pl(2, '').id);
  comprobar('4d dos que cumplen: la primera', M.elegirPorDefecto([pl(3, 'w-five'), pl(4, 'w five')])?.id === pl(3, '').id);
  comprobar('4e ninguna: null', M.elegirPorDefecto([pl(5, 'Otra'), pl(6, 'Más')]) === null && M.elegirPorDefecto([]) === null);

  // ── 5. los textos ──────────────────────────────────────────────────────────
  const N = (x) => x.toLocaleString('es-ES');
  comprobar('5a todas, plural', M.textoCabecera('w five', 0, 10) === 'Las 10 canciones de «w five» tienen like.', M.textoCabecera('w five', 0, 10));
  comprobar('5b todas, singular', M.textoCabecera('w five', 0, 1) === 'La canción de «w five» tiene like.', M.textoCabecera('w five', 0, 1));
  comprobar('5c faltan, plural', M.textoCabecera('w five', 3, 10) === 'A 3 de las 10 canciones de «w five» les falta el like.', M.textoCabecera('w five', 3, 10));
  comprobar('5d falta 1 de N', M.textoCabecera('w five', 1, 10) === 'A 1 de las 10 canciones de «w five» le falta el like.', M.textoCabecera('w five', 1, 10));
  comprobar('5e la única falta', M.textoCabecera('w five', 1, 1) === 'A la canción de «w five» le falta el like.', M.textoCabecera('w five', 1, 1));
  comprobar('5f sin repasables', M.textoCabecera('w five', 0, 0) === '«w five» no tiene canciones que se puedan repasar.', M.textoCabecera('w five', 0, 0));
  comprobar('5g el nombre tal cual', M.textoCabecera('W  Five ✦', 0, 2).includes('«W  Five ✦»'));
  comprobar('5h números con toLocaleString(es-ES): 12.345', M.textoCabecera('x', 12345, 23456) === 'A 12.345 de las 23.456 canciones de «x» les falta el like.', M.textoCabecera('x', 12345, 23456));
  // ⚠️ es-ES NO agrupa cuatro cifras (ICU, minimumGroupingDigits 2): 1234 → «1234». El encargo decía «1.234»; se afirma lo que da la regla.
  comprobar('5i cuatro cifras, como las da toLocaleString(es-ES)', M.textoCabecera('x', 0, 1234) === `Las ${N(1234)} canciones de «x» tienen like.`);
  const s = (o) => ({ local: 0, episodio: 0, 'sin-id': 0, repetida: 0, ...o });
  comprobar('5j saltadas: las dos partes', M.textoSaltadas(s({ local: 2, episodio: 3 })) === 'No se repasaron 5: 2 archivos locales y 3 episodios, que no se pueden marcar con like desde aquí.', M.textoSaltadas(s({ local: 2, episodio: 3 })));
  comprobar('5k saltadas: singulares', M.textoSaltadas(s({ local: 1, episodio: 1 })) === 'No se repasaron 2: 1 archivo local y 1 episodio, que no se pueden marcar con like desde aquí.', M.textoSaltadas(s({ local: 1, episodio: 1 })));
  comprobar('5l saltadas: la parte en 0 no sale', M.textoSaltadas(s({ episodio: 4 })) === 'No se repasaron 4: 4 episodios, que no se pueden marcar con like desde aquí.', M.textoSaltadas(s({ episodio: 4 })));
  comprobar('5m saltadas: una sola', M.textoSaltadas(s({ local: 1 })) === 'No se repasó 1: 1 archivo local, que no se puede marcar con like desde aquí.', M.textoSaltadas(s({ local: 1 })));
  comprobar('5n saltadas: sin id', M.textoSaltadas(s({ local: 1, episodio: 1, 'sin-id': 2 })) === 'No se repasaron 4: 1 archivo local, 1 episodio y 2 sin datos de la pista, que no se pueden marcar con like desde aquí.', M.textoSaltadas(s({ local: 1, episodio: 1, 'sin-id': 2 })));
  comprobar('5o saltadas: ninguna (ni las repetidas) = cadena vacía', M.textoSaltadas(s({ repetida: 3 })) === '');
  comprobar('5p repetidas, plural', M.textoRepetidas(3) === '3 estaban repetidas en la playlist y se cuentan una vez.', M.textoRepetidas(3));
  comprobar('5q repetidas, singular', M.textoRepetidas(1) === '1 estaba repetida en la playlist y se cuenta una vez.', M.textoRepetidas(1));
  comprobar('5r repetidas, 0 = cadena vacía', M.textoRepetidas(0) === '');
  comprobar('5s saltadas con números grandes', M.textoSaltadas(s({ local: 12345 })).startsWith('No se repasaron 12.345: 12.345 archivos locales'));
}

// ── 6. lectura estática ──────────────────────────────────────────────────────
const vista = existsSync(RUTA_VISTA) ? readFileSync(RUTA_VISTA, 'utf8') : '';
const sinComentarios = vista.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
for (const prohibido of ['removeLikedTracks', 'borrarLikesVerificado', 'removeTracksFromPlaylist', 'removePlaylistItemsAtPositions', 'DELETE']) {
  comprobar(`6a la vista no usa ${prohibido}`, !!vista && !sinComentarios.includes(prohibido));
}
comprobar('6b la vista llama a vigilarRuta', /vigilarRuta\(\)/.test(sinComentarios));
const cuerpoRender = (sinComentarios.match(/export (?:async )?function render\([^)]*\)\s*\{([\s\S]*?)\n\}/) || [])[1];
comprobar('6c hay un render() exportado', !!cuerpoRender);
comprobar('6d render() no repasa al abrir (ni items ni contains)', !!cuerpoRender && !/getAllPlaylistItems|checkLibraryContains|anadirLikes/.test(cuerpoRender), (cuerpoRender || '').slice(0, 200));
comprobar('6e la regla importa identidadDeCancion, no la copia',
  existsSync(RUTA_MOD) && /import\s*\{[^}]*\bidentidadDeCancion\b[^}]*\}\s*from\s*'\.\/likes-de-la-obra\.js'/.test(readFileSync(RUTA_MOD, 'utf8')) && !/songKey/.test(readFileSync(RUTA_MOD, 'utf8')));
comprobar('6f la regla no toca red, DOM ni IndexedDB',
  existsSync(RUTA_MOD) && !/\b(fetch|document|window|indexedDB|idbGet|idbSet|localStorage|spotifyFetch)\b/.test(readFileSync(RUTA_MOD, 'utf8').replace(/^\s*\/\/.*$/gm, '')));
const app = readFileSync(join(RAIZ, 'src/js/app.js'), 'utf8');
comprobar('6g app.js registra #repaso-likes', /registerRoute\('repaso-likes', renderRepasoLikes\);/.test(app));
comprobar('6h el menú lleva el enlace con data-route igual al hash', app.includes('data-route="repaso-likes" href="#repaso-likes"'));

// Los que la tanda no toca, byte a byte como en 5fed848.
// T169 (v=403): api.js suma SOLO `anadirLikePorId()` (la L del preview) y el parámetro `epoca` de `addToLikesCache()`.
// T169 (v=403): wthree.js suma SOLO reflejar en el modal el me gusta de la L (`likeanadido`), con el pintado del botón extraído.
// T171 (v=405): wthree.js suma SOLO la guarda («¿hay datos?») y la línea de `showSetup()` que dice qué es la lista.
// Esos dos se fijan por su sha256; hasta v=402 eran los de BASE.
// T172 (v=406): api.js suma el tope de 20 s de cada GET, la marca `pasajero` en sus errores y la identidad ya confirmada en `getCurrentUserId()`.
for (const [f, huella] of [['src/js/api.js', 'ab771f599b7b417e78b46c997414df3fbbf00fc0582c9f9c757d56fec5f9fdea'], ['src/js/features/wthree.js', '249e4dab04ad1783fb98e1627f698a03c549491f6947ff0339ebb7148265f508']]) {
  comprobar(`6i ${f}, el sha256 de T169`, createHash('sha256').update(readFileSync(join(RAIZ, f))).digest('hex') === huella, 'cambió');
}
for (const f of ['src/js/util/likes-de-la-obra.js', 'src/js/util/playlist-add.js', 'src/js/ui/components.js', 'src/js/features/sync.js', 'src/js/ui/playlist-picker.js']) {
  let antes = null;
  try { antes = execFileSync('git', ['-C', AQUI, 'show', `${BASE}:${f}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); } catch (e) { antes = null; }
  const ahora = existsSync(join(RAIZ, f)) ? readFileSync(join(RAIZ, f), 'utf8') : null;
  comprobar(`6i ${f} byte a byte como en ${BASE}`, antes != null && ahora === antes, antes == null ? 'git show falló' : 'cambió');
}

console.log(`\n  ${ok} asserts OK, ${fallos} fallos`);
process.exit(fallos ? 1 : 0);
