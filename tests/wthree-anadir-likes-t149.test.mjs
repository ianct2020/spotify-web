// tests/wthree-anadir-likes-t149.test.mjs — tanda 149 (v=385): añadir a me gusta desde el modal de un álbum de `#wthree`.
//
// Hasta v=384 la celda ♥ de una pista sin like era un `<span>` vacío: desde el modal se podía QUITAR de me gusta (v=258) pero no añadir.
// Desde v=385 esa celda es un botón (`.wt-like-btn`) que marca la pista, y «Añadir N a me gusta» (`#wt-like`, en el pie) la escribe con
// `anadirLikes()` de `api.js`, después de `confirmModal`.
//
// `features/wthree.js` es el REAL: se lee su fuente (de `RAIZ_T149`, o de este repo) y se carga como `data:` en este proceso con un
// `export` agregado al final para llegar a `openAlbumModal` (no se exporta) y con los imports relativos pasados a rutas absolutas. El
// resto de `src/js/` lo dobla `dobles/loader-t110.mjs` (sin tocar). El DOM es `dobles/dom-mini-t149.mjs` (no hay jsdom y no hay red).
// `anadirLikes` es un doble que registra lo que recibe y después corre el `anadirLikes` REAL de `api.js` (extraído del fuente, como
// `album-anadir-likes.test.mjs`) contra un `spotifyFetch` que anota cada petición: así se cuentan los `PUT /me/library?uris=`.
// La referencia de conservación es el `wthree.js` de 6d453c2, sacado con `git show` del repo de este archivo.
//
// 🔴 Todo INVENTADO (el repo es público): ningún nombre de artista, disco ni id real.
//
//   RAIZ_T149=<raíz de otra copia del repo>   corre la suite contra ella (p. ej. 6d453c2, para verla en rojo).
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { resolve, join, dirname } from 'node:path';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { instalarDom } from './dobles/dom-mini-t149.mjs';

const REPO = resolve(import.meta.dirname, '..');
const RAIZ = process.env.RAIZ_T149 ? resolve(process.env.RAIZ_T149) : REPO;
const BASE = '6d453c2';

let bien = 0, mal = 0;
function ok(c, nombre) { console.log(`  ${c ? '✓' : '✗'} ${nombre}`); c ? bien++ : mal++; }
const sha = (s) => createHash('sha256').update(s).digest('hex');
const plano = (s) => String(s).replace(/\s+/g, ' ').replace(/> </g, '><').trim();
const vueltas = async (n = 20) => { for (let i = 0; i < n; i++) await new Promise((r) => setTimeout(r, 0)); };

// ── Los datos, inventados ───────────────────────────────────────────────────
const ARTISTA = 'Banda Inventada T149';
const DISCO = { id: 'albumInventadoT149', name: 'Disco Inventado T149', img: 'https://ejemplo.invalid/tapa-t149.jpg' };
const pistaApi = (id, name) => ({ id, uri: id ? `spotify:track:${id}` : null, name, track_number: 1, artists: [{ name: ARTISTA }] });
const like = (id, name, album = DISCO) => ({ added_at: '2026-01-01T00:00:00Z', track: { id, uri: `spotify:track:${id}`, name, artists: [{ id: null, name: ARTISTA }], album: { id: album.id, name: album.name, images: [{ url: album.img }] } } });

// Caso 1: las cuatro salidas de la celda.
const T = {
  porId: pistaApi('pistaT149a', 'Tema Uno T149'),          // like de ESTA pista → botón de quitar
  otra: pistaApi('pistaT149b', 'Tema Dos T149'),           // like de OTRA edición (otro id, mismo nombre) → <span> con título
  sinLike: pistaApi('pistaT149c', 'Tema Tres T149'),       // sin like, con id → botón de añadir
  sinId: pistaApi(null, 'Tema Cuatro T149'),               // sin id → <span> vacío
};
const LIKES_1 = [like('pistaT149a', 'Tema Uno T149'), like('pistaOtraEdicionT149', 'Tema Dos T149', { id: 'albumOtraEdicionT149', name: 'Disco Inventado T149 Deluxe', img: '' })];

// ── El estado de los dobles ─────────────────────────────────────────────────
const E = {
  likes: [], tracks: [], confirmar: true, confirmaciones: [], toasts: [], pedidos: [], anadir: [], quitar: [],
  anadirFalla: null, anadirEspera: null, quitarEspera: null,
};
const reiniciar = () => Object.assign(E, { confirmar: true, confirmaciones: [], toasts: [], pedidos: [], anadir: [], quitar: [], anadirFalla: null, anadirEspera: null, quitarEspera: null });

// El `anadirLikes` REAL de `api.js` (el de la copia bajo prueba), sacado del fuente.
const trozo = (txt, desde, hasta) => { const i = txt.indexOf(desde); if (i < 0) return ''; const j = txt.indexOf(hasta, i + 1); return txt.slice(i, j > i ? j : txt.length); };
const apiSrc = readFileSync(join(RAIZ, 'src/js/api.js'), 'utf8');
const apiReal = new Function('spotifyFetch', 'leerLikesCacheados', 'saveLikes', 'showToast', 'console', 'epocaDeLikes', `
  const LIBRARY_URIS_POR_REQUEST = 40;
  ${trozo(apiSrc, 'async function saveToLibrary', '// ── Añadir a me gusta, con la caché al día')}
  ${trozo(apiSrc, 'async function addToLikesCache', '/**')}
  ${trozo(apiSrc, 'async function anadirLikes', '// Guardar un ÁLBUM en la biblioteca')}
  return { anadirLikes };
`)(
  async (url, opt) => { E.pedidos.push(`${opt?.method || 'GET'} ${url}`); return {}; },
  async () => E.likes,
  async () => ({ ok: true }),
  () => {},
  { info() {}, warn() {} },
  () => 'epoca-inventada-t149',
);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
globalThis.__T110 = {
  valores: { 'util/cache-solo-exitos.js:SOLO_CON_CONTENIDO': (r) => Array.isArray(r) && r.length > 0, 'util/hidden-recover.js:REGLAS_VERSION': 1 },
  stubs: {
    'api.js:getBestAvailableLikes': async () => ({ items: E.likes, source: 'full' }),
    'api.js:spotifyFetch': async (url) => {
      E.pedidos.push(`GET ${url}`);
      if (/^\/albums\/[^/]+\/tracks/.test(url)) return { items: E.tracks };
      throw new Error('doble t149: spotifyFetch no esperado ' + url);
    },
    'api.js:anadirLikes': async (entradas, opciones) => {
      E.anadir.push({ entradas: JSON.parse(JSON.stringify(entradas)), opciones });
      if (E.anadirEspera) await E.anadirEspera;
      if (E.anadirFalla) throw new Error(E.anadirFalla);
      return apiReal.anadirLikes(entradas, opciones);
    },
    'util/borrado-verificado.js:borrarLikesVerificado': async (ids, opciones) => {
      E.quitar.push({ ids: [...ids], origen: opciones.origen, guarda: opciones.guarda, motivoSinGuarda: opciones.motivoSinGuarda });
      if (E.quitarEspera) await E.quitarEspera;
    },
    'ui/components.js:escapeHtml': esc,
    'ui/components.js:confirmModal': async (titulo, mensaje, boton) => { E.confirmaciones.push({ titulo, mensaje, boton }); return E.confirmar; },
    'ui/toast.js:showToast': (m, tipo) => { E.toasts.push({ m, tipo }); },
    'ui/modal-stack.js:openModal': ({ id, html }) => {
      const o = document.createElement('div');
      o.className = 'modal-overlay';
      if (id) o.id = id;
      o.innerHTML = html;
      document.body.appendChild(o);
      return o;
    },
    'ui/modal-stack.js:closeById': (id) => { document.getElementById(id)?.remove(); },
    'ui/modal-stack.js:closeModal': (o) => { o?.remove?.(); },
    'util/album-key.js:albumKey': (n, a) => `${String(n || '').toLowerCase()}||${String(a || '').toLowerCase()}`,
    'util/album-id-local.js:indiceIdsDeAlbum': () => new Map(),
    'util/album-id-local.js:idLocalDelAlbum': (a) => a?.albumId || 'albumLocalInventadoT149',
    'util/cache-solo-exitos.js:pedirYCachear': async ({ pedir, esResultado, guardar, siFalla, alFallar }) => {
      try { const r = await pedir(); if (esResultado(r)) { guardar(r); return r; } return siFalla; } catch (e) { alFallar?.(e); return siFalla; }
    },
    'ui/icons.js:iconoPlay': () => '<i>▶</i>',
    'ui/icons.js:iconoPausa': () => '<i>⏸</i>',
    'ui/icons.js:iconoPuntos': () => '<i>…</i>',
    'ui/icons.js:iconoOjo': () => '<i>o</i>',
    'ui/icons.js:iconoOjoTachado': () => '<i>ø</i>',
    'storage.js:prefKey': (k) => `t149:${k}`,
  },
};
instalarDom();
globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.sessionStorage = { getItem: () => null, setItem() {}, removeItem() {} };
console.info = () => {};
console.warn = () => {};

register('./dobles/loader-t110.mjs', { parentURL: pathToFileURL(import.meta.filename), data: { reales: [] } });
console.log(`raíz bajo prueba: ${RAIZ}`);

// Cada carga es un módulo NUEVO (estado de módulo limpio: `likedIndex`, la caché de pistas): el número va en un comentario.
let cargas = 0;
async function cargar(fuente, dirAbs) {
  const abs = fuente.replace(/from '(\.{1,2}\/[^']+)'/g, (m, p) => `from '${pathToFileURL(resolve(dirAbs, p)).href}'`);
  const conExport = `${abs}\nexport { openAlbumModal as __abrirModalT149 };\n// carga ${++cargas}\n`;
  return import('data:text/javascript;base64,' + Buffer.from(conExport).toString('base64'));
}
const fuenteActual = readFileSync(join(RAIZ, 'src/js/features/wthree.js'), 'utf8');
const dirActual = join(RAIZ, 'src/js/features');
let fuenteBase = null;
try { fuenteBase = execFileSync('git', ['-C', REPO, 'show', `${BASE}:src/js/features/wthree.js`], { encoding: 'utf8' }); } catch (e) { console.log(`  (no se pudo sacar wthree.js de ${BASE}: ${e.message})`); }
const dirBase = join(REPO, 'src/js/features');

const MODAL = '#wthree-album-modal';
const $ = (s) => document.querySelector(`${MODAL} ${s}`);
const $$ = (s) => document.querySelectorAll(`${MODAL} ${s}`);
const fila = (id) => document.querySelector(`${MODAL} .wthree-track-check[data-id="${id}"]`)?.closest('.wthree-track') || null;

async function abrir({ likes, tracks, album = {}, fuente = fuenteActual, dir = dirActual }) {
  reiniciar();
  E.likes = likes; E.tracks = tracks;
  document.body.innerHTML = '';
  const mod = await cargar(fuente, dir);
  const a = { name: DISCO.name, artist: ARTISTA, img: DISCO.img, albumId: DISCO.id, plays: 0, min: 0, picks: [], ...album };
  await mod.__abrirModalT149(a);
  E.pedidos.length = 0;
  return a;
}

// ── 1. Las cuatro celdas ────────────────────────────────────────────────────
console.log('\n1. Un álbum con 4 pistas: like por id, otra versión, sin like con id y sin id');
await abrir({ likes: LIKES_1, tracks: [T.porId, T.otra, T.sinLike, T.sinId] });
{
  const celda = (r) => r?.children.find((c) => c.classList.contains('wthree-track-like'));
  const filas = $$('.wthree-track');
  ok(filas.length === 4, `cuatro filas (${filas.length})`);
  const [c1, c2, c3, c4] = filas.map(celda);
  ok(c1?.tagName === 'BUTTON' && c1.classList.contains('wt-unlike-btn') && c1.dataset.unlikeId === 'pistaT149a', 'la pista con like propio: el botón de quitar de siempre');
  ok(c2?.tagName === 'SPAN' && c2.title === 'Tienes otra versión de este tema en me gusta', 'la otra versión: el <span> con su título (no se ofrece añadir)');
  ok(c3?.tagName === 'BUTTON' && c3.classList.contains('wt-like-btn') && c3.dataset.likeId === 'pistaT149c', 'la pista sin like y con id: un botón de añadir (.wt-like-btn)');
  ok(c3?.getAttribute('type') === 'button' && c3?.getAttribute('aria-pressed') === 'false', 'type="button" y aria-pressed="false"');
  ok(/No está en tus me gusta · haz clic para marcarla y añadirla/.test(c3?.title || ''), `con su title («${c3?.title || ''}»)`);
  ok(c3?.getAttribute('aria-label') === 'Marcar «Tema Tres T149» para añadirla a me gusta', `y su aria-label («${c3?.getAttribute('aria-label')}»)`);
  ok(!!c3?.querySelector('svg'), 'con el corazón adentro');
  ok(c4?.tagName === 'SPAN' && c4.getAttribute('aria-hidden') === 'true' && c4.children.length === 0, 'la pista sin id: el <span> vacío de siempre');
  ok(c3?.classList.contains('wthree-track-like'), 'ocupa la misma celda (.wthree-track-like): la fila no cambia de alto');
  const pie = $('.wt-footer');
  const ids = pie?.children.map((b) => b.id) || [];
  ok(JSON.stringify(ids) === JSON.stringify(['wt-unlike', 'wt-like', 'wt-save']), `el pie: #wt-unlike, #wt-like, #wt-save (${ids.join(', ')})`);
  ok($('#wt-like')?.hidden === true, '#wt-like nace escondido');
  ok($('#wt-like')?.classList.contains('btn-secondary'), '#wt-like es btn btn-secondary');
  ok(E.pedidos.length === 0, 'abrir no escribió nada');
}

// ── 2. Marcar y desmarcar ───────────────────────────────────────────────────
console.log('\n2. Marcar la de añadir: aria-pressed, el botón del pie, el pick no se tilda');
{
  const b = $('.wt-like-btn');
  const cb = fila('pistaT149c')?.querySelector('.wthree-track-check');
  ok(cb && cb.checked === false, 'antes: el pick de esa fila sin tildar');
  b?.click();
  ok(b?.getAttribute('aria-pressed') === 'true', 'marcada: aria-pressed="true"');
  ok(fila('pistaT149c')?.classList.contains('wthree-track-sumar'), 'la fila lleva .wthree-track-sumar');
  ok(/Marcada para añadir a me gusta/.test(b?.title || ''), 'el title dice que está marcada');
  ok($('#wt-like')?.hidden === false && $('#wt-like')?.textContent === 'Añadir 1 a me gusta', `el pie: «${$('#wt-like')?.textContent}» a la vista`);
  ok(cb?.checked === false, 'el checkbox del pick NO se tildó (preventDefault)');
  ok(!!b?.querySelector('svg'), 'el corazón sigue (hueco por CSS)');
  b?.click();
  ok(b?.getAttribute('aria-pressed') === 'false' && !fila('pistaT149c')?.classList.contains('wthree-track-sumar'), 'desmarcar la deja como estaba');
  ok($('#wt-like')?.hidden === true, 'y esconde el botón del pie');
  ok(cb?.checked === false, 'el pick sigue sin tildar');
  // Control del DOM de mentira: un clic en el NOMBRE sí tilda el pick (como en el navegador).
  fila('pistaT149c')?.querySelector('.wthree-track-name')?.click();
  ok(cb?.checked === true, 'control: un clic en el nombre de la fila sí tilda el pick (el <label> funciona)');
}

// ── 3. Confirmar ────────────────────────────────────────────────────────────
console.log('\n3. Confirmar: un PUT con ese id, la celda pasa a quitar, el meta suma');
await abrir({ likes: LIKES_1, tracks: [T.porId, T.otra, T.sinLike, T.sinId], album: { picks: [] } });
{
  const meta0 = $('#wt-meta')?.textContent || '';
  ok(/ · ♥ 2 en me gusta/.test(meta0), `antes: el meta cuenta 2 (la propia y la otra versión: «${meta0}»)`);
  $('.wt-like-btn')?.click();
  const pie = $('#wt-like');
  pie?.click();
  pie?.click();   // el segundo clic, en el mismo turno: no abre otra confirmación ni escribe dos veces
  await vueltas();
  ok(E.confirmaciones.length === 1, `una sola confirmación con dos clics (${E.confirmaciones.length})`);
  const c = E.confirmaciones[0] || {};
  ok(c.titulo === 'Añadir a tus me gusta', `el título: «${c.titulo}»`);
  ok(/Vas a añadir <strong>«Tema Tres T149» — Banda Inventada T149<\/strong> a tus me gusta en Spotify\. Esto NO guarda el álbum/.test(c.mensaje || ''), 'el texto dice qué y que NO guarda el álbum');
  ok(c.boton === 'Añadir a me gusta', `el botón: «${c.boton}»`);
  ok(E.anadir.length === 1, `anadirLikes, una vez (${E.anadir.length})`);
  const ent = E.anadir[0]?.entradas || [];
  ok(ent.length === 1 && ent[0].track.id === 'pistaT149c', `con exactamente ese id (${ent.map((x) => x.track.id).join(', ')})`);
  ok(ent[0]?.track.uri === 'spotify:track:pistaT149c' && typeof ent[0]?.added_at === 'string', 'con uri y added_at (la forma de la caché)');
  ok(ent[0]?.track.album?.id === DISCO.id && ent[0]?.track.album?.name === DISCO.name, 'con album.id y album.name');
  ok(JSON.stringify(ent[0]?.track.album?.images) === JSON.stringify([{ url: DISCO.img }]), 'y album.images con la tapa');
  ok(JSON.stringify(ent[0]?.track.artists) === JSON.stringify([{ id: null, name: ARTISTA }]), 'los artistas de la pista');
  ok(E.anadir[0]?.opciones?.origen === '#wthree', `origen '#wthree' (${E.anadir[0]?.opciones?.origen})`);
  ok(JSON.stringify(E.pedidos) === JSON.stringify(['PUT /me/library?uris=spotify%3Atrack%3ApistaT149c']), `exactamente 1 PUT /me/library?uris= y nada más (${E.pedidos.join(' , ')})`);
  ok(!$('.wt-like-btn'), 'la celda ya no es de añadir');
  const nuevo = fila('pistaT149c')?.querySelector('.wt-unlike-btn');
  ok(nuevo?.dataset.unlikeId === 'pistaT149c', 'la celda es el botón de quitar de esa pista');
  ok(!fila('pistaT149c')?.classList.contains('wthree-track-sumar'), 'la fila pierde .wthree-track-sumar');
  ok(($('#wt-meta')?.textContent || '').includes(' · ♥ 3 en me gusta'), `el meta: «${$('#wt-meta')?.textContent}»`);
  ok(E.toasts.some((t) => t.tipo === 'success' && t.m === '«Tema Tres T149» ya está en tus me gusta'), 'toast verde');
  ok(pie?.hidden === true && pie?.disabled === false, 'el botón del pie vuelve a esconderse, habilitado');
  // El botón nuevo de quitar está conectado a wireQuitarLikes.
  nuevo?.click();
  ok(nuevo?.getAttribute('aria-pressed') === 'true' && $('#wt-unlike')?.hidden === false && $('#wt-unlike')?.textContent === 'Quitar 1 de me gusta', `el quitar nuevo está conectado («${$('#wt-unlike')?.textContent}»)`);
}

console.log('\n3b. Un álbum sin ningún me gusta y sin albumId: el meta pasa de no tener ♥ a «♥ 1»; el id sale del caché local');
await abrir({ likes: LIKES_1, tracks: [pistaApi('pistaT149d', 'Tema Cinco T149')], album: { name: 'Disco Sin Likes T149', albumId: undefined, img: '' } });
{
  const meta0 = $('#wt-meta')?.textContent || '';
  ok(!/♥/.test(meta0), `antes: sin ♥ en el meta («${meta0}»)`);
  $('.wt-like-btn')?.click();
  $('#wt-like')?.click();
  await vueltas();
  ok(($('#wt-meta')?.textContent || '') === '1 pista · 0 en w-three · ♥ 1 en me gusta', `después: «${$('#wt-meta')?.textContent}»`);
  ok(E.anadir[0]?.entradas[0]?.track.album?.id === 'albumLocalInventadoT149', `album.id del caché local (${E.anadir[0]?.entradas[0]?.track.album?.id})`);
  ok(JSON.stringify(E.anadir[0]?.entradas[0]?.track.album?.images) === '[]', 'sin tapa: images []');
}

// ── 4. Cancelar ─────────────────────────────────────────────────────────────
console.log('\n4. «Cancelar» (o Escape, o clic afuera: confirmModal da false) = 0 llamadas');
await abrir({ likes: LIKES_1, tracks: [T.porId, T.otra, T.sinLike, T.sinId] });
{
  E.confirmar = false;
  $('.wt-like-btn')?.click();
  $('#wt-like')?.click();
  await vueltas();
  ok(E.confirmaciones.length === 1, 'se preguntó');
  ok(E.anadir.length === 0 && E.pedidos.length === 0, `0 llamadas a anadirLikes y 0 peticiones (${E.anadir.length} · ${E.pedidos.length})`);
  ok($('.wt-like-btn')?.getAttribute('aria-pressed') === 'true', 'la marca se queda');
  ok($('#wt-like')?.textContent === 'Añadir 1 a me gusta' && $('#wt-like')?.disabled === false, 'el botón vuelve a su texto, habilitado');
}

// ── 5. Error ────────────────────────────────────────────────────────────────
console.log('\n5. La escritura falla: las filas no cambian, las marcas siguen, toast rojo');
await abrir({ likes: LIKES_1, tracks: [T.porId, T.otra, T.sinLike, T.sinId] });
{
  const antes = plano($('.wthree-tracklist')?.innerHTML || '');
  E.anadirFalla = 'doble t149: Spotify contesta 500';
  $('.wt-like-btn')?.click();
  const conMarca = plano($('.wthree-tracklist')?.innerHTML || '');
  $('#wt-like')?.click();
  await vueltas();
  ok(E.anadir.length === 1 && E.pedidos.length === 0, `se intentó una vez, sin PUT (${E.anadir.length} · ${E.pedidos.join(' , ')})`);
  ok(plano($('.wthree-tracklist')?.innerHTML || '') === conMarca && conMarca !== antes, 'las filas quedan como estaban (con la marca)');
  ok($('.wt-like-btn')?.getAttribute('aria-pressed') === 'true', 'la marca sigue');
  ok(E.toasts.some((t) => t.tipo === 'error' && t.m === 'No se pudieron añadir a me gusta: doble t149: Spotify contesta 500'), `toast rojo (${E.toasts.map((t) => t.m).join(' | ')})`);
  ok($('#wt-like')?.textContent === 'Añadir 1 a me gusta' && $('#wt-like')?.disabled === false, 'el botón vuelve a su texto');
  ok(!/♥ 3/.test($('#wt-meta')?.textContent || ''), 'el meta no cambió');
}

// ── 6. Las dos marcas a la vez ──────────────────────────────────────────────
console.log('\n6. Quitar y añadir a la vez: cada botón actúa solo sobre sus marcas; mientras uno escribe, el otro no se aprieta');
await abrir({ likes: LIKES_1, tracks: [T.porId, T.otra, T.sinLike, T.sinId] });
{
  $('.wt-unlike-btn')?.click();
  $('.wt-like-btn')?.click();
  ok($('#wt-unlike')?.textContent === 'Quitar 1 de me gusta' && $('#wt-like')?.textContent === 'Añadir 1 a me gusta', 'los dos botones a la vista, cada uno con 1');
  let soltar;
  E.anadirEspera = new Promise((r) => { soltar = r; });
  $('#wt-like')?.click();
  await vueltas();
  ok($('#wt-unlike')?.disabled === true, 'mientras añade, «Quitar» está deshabilitado');
  $('#wt-unlike')?.click();
  await vueltas();
  ok(E.quitar.length === 0, 'y apretarlo no hace nada');
  soltar();
  await vueltas();
  ok(E.anadir.length === 1 && JSON.stringify(E.anadir[0].entradas.map((x) => x.track.id)) === '["pistaT149c"]', 'añadir escribió solo la suya');
  ok(E.quitar.length === 0, 'y no quitó nada');
  ok($('#wt-unlike')?.disabled === false && $('#wt-unlike')?.textContent === 'Quitar 1 de me gusta', 'la marca de quitar sigue, y su botón vuelve');
  let soltarQ;
  E.quitarEspera = new Promise((r) => { soltarQ = r; });
  $('.wt-like-btn') && $('.wt-like-btn').click();   // no hay más de añadir: la recién añadida ya es de quitar
  $('#wt-unlike')?.click();
  await vueltas();
  ok(E.quitar.length === 1 && JSON.stringify(E.quitar[0].ids) === '["pistaT149a"]', `quitar borra solo la suya (${JSON.stringify(E.quitar[0]?.ids)})`);
  soltarQ();
  await vueltas();
  ok(E.anadir.length === 1, 'añadir no volvió a escribir');
}
{
  // Mientras quita, «Añadir» está deshabilitado.
  await abrir({ likes: LIKES_1, tracks: [T.porId, T.otra, T.sinLike, T.sinId] });
  let soltarQ;
  E.quitarEspera = new Promise((r) => { soltarQ = r; });
  $('.wt-unlike-btn')?.click();
  $('.wt-like-btn')?.click();
  $('#wt-unlike')?.click();
  await vueltas();
  ok($('#wt-like')?.disabled === true, 'mientras quita, «Añadir» está deshabilitado');
  $('#wt-like')?.click();
  await vueltas();
  ok(E.anadir.length === 0, 'y apretarlo no hace nada');
  soltarQ();
  await vueltas();
  ok($('#wt-like')?.disabled === false && $('#wt-like')?.textContent === 'Añadir 1 a me gusta', 'al terminar, «Añadir» vuelve con su marca');
}

// ── 6b. El modal se cierra con la escritura en vuelo ───────────────────────
console.log('\n6b. Cerrar el modal con la escritura en vuelo: termina, pero no escribe en el DOM que ya no está');
await abrir({ likes: LIKES_1, tracks: [T.porId, T.otra, T.sinLike, T.sinId] });
{
  let soltar;
  E.anadirEspera = new Promise((r) => { soltar = r; });
  const b = $('.wt-like-btn');
  $('.wt-like-btn')?.click();
  $('#wt-like')?.click();
  await vueltas();
  document.getElementById('wthree-album-modal')?.remove();
  soltar();
  await vueltas();
  ok(E.pedidos.length === 1 && /^PUT \/me\/library\?uris=/.test(E.pedidos[0]), 'la escritura terminó (1 PUT)');
  ok(b && b.isConnected === false && b.getAttribute('aria-pressed') === 'true', 'el botón del modal cerrado no se tocó');
  ok(!E.toasts.length, `sin toasts de un modal que ya no está (${E.toasts.map((t) => t.m).join(' | ')})`);
}

// ── 7. Conservación ─────────────────────────────────────────────────────────
console.log(`\n7. Conservación: con todas las pistas ya likeadas el modal es el de ${BASE}, y quitar hace las mismas llamadas`);
const TODAS = [pistaApi('pistaT149e', 'Tema Seis T149'), pistaApi('pistaT149f', 'Tema Siete T149'), pistaApi('pistaT149g', 'Tema Ocho T149')];
const LIKES_TODAS = TODAS.map((t) => like(t.id, t.name));
async function foto(fuente, dir) {
  await abrir({ likes: LIKES_TODAS, tracks: TODAS, fuente, dir, album: { picks: [{ id: 'pistaT149e', uri: 'spotify:track:pistaT149e', name: 'Tema Seis T149', pos: 3 }] } });
  const cuerpo = plano($('#wt-body')?.innerHTML || '');
  const pie = $('.wt-footer');
  pie?.querySelector('#wt-like')?.remove();
  const pieTxt = plano(pie?.innerHTML || '');
  const meta = $('#wt-meta')?.textContent || '';
  document.querySelector(`${MODAL} .wt-unlike-btn[data-unlike-id="pistaT149f"]`)?.click();
  document.querySelector(`${MODAL} #wt-unlike`)?.click();
  await vueltas();
  const llamadas = JSON.stringify({ confirmaciones: E.confirmaciones, quitar: E.quitar, pedidos: E.pedidos, toasts: E.toasts, meta: $('#wt-meta')?.textContent });
  return { cuerpo, pieTxt, meta, llamadas };
}
if (fuenteBase) {
  const base = await foto(fuenteBase, dirBase);
  const hoy = await foto(fuenteActual, dirActual);
  ok(base.cuerpo.length > 500, `el modal de ${BASE} se abrió (${base.cuerpo.length} caracteres)`);
  ok(sha(hoy.cuerpo) === sha(base.cuerpo), `el cuerpo, idéntico (sha256 ${sha(hoy.cuerpo).slice(0, 12)}… / ${sha(base.cuerpo).slice(0, 12)}…)`);
  ok(sha(hoy.pieTxt) === sha(base.pieTxt), `el pie sin #wt-like, idéntico (sha256 ${sha(hoy.pieTxt).slice(0, 12)}… / ${sha(base.pieTxt).slice(0, 12)}…)`);
  ok(hoy.meta === base.meta, `el meta, igual («${hoy.meta}»)`);
  ok(hoy.llamadas === base.llamadas, 'quitar de me gusta: la misma confirmación, el mismo borrado verificado (ids, origen, guarda, motivo), los mismos toasts y el mismo meta');
  if (hoy.llamadas !== base.llamadas) console.log(`    hoy:  ${hoy.llamadas}\n    base: ${base.llamadas}`);
} else {
  ok(false, `no se pudo sacar el wthree.js de ${BASE} para comparar`);
}

// ── 8. Lectura estática ─────────────────────────────────────────────────────
console.log('\n8. Lectura estática de wthree.js');
{
  const sin = fuenteActual.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\/[^\n'`"]*$/gm, '');
  const deFicha = [...sin.matchAll(/import\s*\{([^}]*)\}\s*from\s*'\.\/album-card\.js'/g)].map((m) => m[1].split(',').map((s) => s.trim()).filter(Boolean));
  ok(deFicha.length === 1 && JSON.stringify(deFicha[0]) === '["openAlbumCard"]', `de album-card.js solo se importa openAlbumCard (${JSON.stringify(deFicha)})`);
  ok(!/wireAnadirLikes\b(?!Wthree)/.test(sin), 'no aparece wireAnadirLikes de la ficha (ni copiada con ese nombre)');
  ok(!/album-modal-like-add/.test(sin), 'no usa la clase .album-modal-like-add');
  ok(/import\s*\{[^}]*\banadirLikes\b[^}]*\}\s*from\s*'\.\.\/api\.js'/.test(sin), 'importa anadirLikes de api.js');
  const fn = trozo(sin, 'function wireAnadirLikesWthree', '\n}\n');
  ok(/await anadirLikes\(entradas, \{ origen: '#wthree' \}\)/.test(fn), 'la escritura va por anadirLikes(entradas, { origen: \'#wthree\' })');
  ok(!/\/me\/library|saveToLibrary|spotifyFetch/.test(fn), 'y no escribe por su cuenta (ni /me/library, ni saveToLibrary, ni spotifyFetch)');
  ok(/e\.preventDefault\(\);\s*e\.stopPropagation\(\);/.test(fn), 'el clic de la fila hace preventDefault y stopPropagation');
  ok(/isConnected/.test(fn), 'pregunta por isConnected después del await');
}

console.log(`\n${bien} asserts OK · ${mal} fallos`);
process.exit(mal ? 1 : 0);
