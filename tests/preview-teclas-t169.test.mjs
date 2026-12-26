// tests/preview-teclas-t169.test.mjs — ← → y L sobre el preview que suena (tanda 169, v=403).
//
// Reales: `ui/preview-player.js`, `api/preview-providers.js`, `api.js` (con `anadirLikePorId`) y `features/like-del-preview.js`.
// De mentira: el DOM y el `<audio>` (los dobles de la 115 y la 137), la IndexedDB (el de la 98) y la red (`fetch`, acá abajo).
// Todo INVENTADO: el repo es público.
//
// `RAIZ_T169=/otra/copia node tests/preview-teclas-t169.test.mjs` lo corre contra otra copia (así se midió el rojo contra f0bbee60).
//
//   1. las flechas: 5 s, los topes, en pausa, sin `previewchange`; y cada «no hace nada», uno por uno;
//   2. de quién es el tema: `spotifyId`, `pistaId` o ninguno; `pistaId` no cambia la clave de caché ni abre el embed;
//   3. la L: cada caso con sus pedidos exactos y en orden, y ningún DELETE en ninguno.
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

register('./dobles/loader-t169.mjs', pathToFileURL(import.meta.filename));

const RAIZ = resolve(process.env.RAIZ_T169 || join(dirname(fileURLToPath(import.meta.url)), '..'));
let ok = 0, fallos = 0;
const decir = console.log.bind(console), quejarse = console.error.bind(console);
function comprobar(nombre, cond, detalle = '') {
  if (cond) { ok++; return; }
  fallos++;
  quejarse(`  FALLA  ${nombre}${detalle ? '\n         ' + detalle : ''}`);
}
const igual = (n, sale, esperado) => comprobar(n, JSON.stringify(sale) === JSON.stringify(esperado), `sale     ${JSON.stringify(sale)}\n         esperaba ${JSON.stringify(esperado)}`);

const avisos = [];
console.log = () => {}; console.info = () => {}; console.error = () => {};
console.warn = (...a) => { avisos.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(' ')); };

// Las esperas de la app (reintentos, ritmo) no aportan nada acá.
const setTimeoutReal = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...a) => { const t = setTimeoutReal(f, ms >= 500 && ms < 6000 ? 0 : ms, ...a); if (ms >= 6000) t.unref?.(); return t; };
const turno = () => new Promise((r) => setImmediate(r));
async function quieto() { for (let i = 0; i < 25; i++) await turno(); }

// ── El navegador ─────────────────────────────────────────────────────────────
const ls = new Map();
globalThis.localStorage = {
  getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => { ls.set(k, String(v)); }, removeItem: (k) => { ls.delete(k); },
  key: (i) => [...ls.keys()][i] ?? null, get length() { return ls.size; }, clear: () => ls.clear(),
};
const { instalar, AudioDoble, evento } = await import('./dobles/dom-preview-doble.mjs');
const { body } = instalar();
globalThis.__T115 ??= { toasts: [], animaciones: false, montajes: [] };
const toasts = globalThis.__T115.toasts;
const DESDE = 'fonoteca_last_user_id';
ls.set(DESDE, 't169-cuenta-a');
ls.set('sp_access_token', 't169-token'); ls.set('sp_refresh_token', 't169-refresh'); ls.set('sp_token_expiry', String(Date.now() + 6e6));

// ── La red ───────────────────────────────────────────────────────────────────
const red = { pedidos: [], proveedores: [], enSpotify: new Set(), biblioteca: [], falla: {}, alPedir: null, itunes: true };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } });
globalThis.fetch = async (url, op = {}) => {
  const u = new URL(String(url));
  if (u.host === 'itunes.apple.com') {
    red.proveedores.push('itunes');
    const term = u.searchParams.get('term') || '';
    const n = term.match(/Tema inventado \w+/)?.[0];
    return json({ results: red.itunes && n ? [{ kind: 'song', trackName: n, artistName: 'Banda inventada', previewUrl: `/t169/${encodeURIComponent(n)}.m4a` }] : [] });
  }
  const ruta = u.pathname.replace(/^\/v1/, ''), metodo = (op.method || 'GET').toUpperCase();
  const uris = (u.searchParams.get('uris') || '').split(',').map((x) => x.split(':').pop()).filter(Boolean);
  const pedido = `${metodo} ${ruta}${uris.length ? ' ' + uris : ''}${u.searchParams.has('limit') ? ' limit=' + u.searchParams.get('limit') : ''}`;
  red.pedidos.push(pedido);
  await red.alPedir?.(metodo, ruta, uris);
  if (red.falla[`${metodo} ${ruta}`]) return json({ error: { message: 'error inventado' } }, red.falla[`${metodo} ${ruta}`]);
  if (ruta === '/me/library/contains') return json(uris.map((id) => red.enSpotify.has(id)));
  if (ruta === '/me/library' && metodo === 'PUT') { for (const id of uris) { red.enSpotify.add(id); red.biblioteca.unshift(like(id)); } return new Response('', { status: 200 }); }
  if (ruta === '/me/tracks') return json({ items: red.biblioteca.slice(0, +u.searchParams.get('limit')), total: red.biblioteca.length, next: null });
  return json({}, 404);
};
// Deezer contesta «no tengo nada» por su JSONP.
const colgar = body.appendChild.bind(body);
body.appendChild = (n) => {
  const r = colgar(n);
  if (n.tagName === 'SCRIPT') { red.proveedores.push('deezer'); const cb = /callback=(\w+)/.exec(n.src)[1]; queueMicrotask(() => window[cb]({ data: [] })); }
  return r;
};

const nombre = (id) => `Tema inventado ${id.slice(-1)}`;
function like(id, extra = {}) {
  return { added_at: '2026-01-01T00:00:00Z', track: { id, uri: `spotify:track:${id}`, name: nombre(id), artists: [{ id: 'ar1', name: 'Banda inventada' }], album: { id: `al-${id}`, name: `Disco de ${id}`, album_type: 'album', total_tracks: 9, images: [] }, ...extra } };
}
const idb = () => globalThis.__IDB_OTRA;
const CLAVE = 'all_liked_tracks';
const enCache = () => (idb()?.kv.get(CLAVE)?.value || []).map((x) => x.track.id);
function sembrar(cache, { enSpotify = null } = {}) {
  globalThis.__IDB_OTRA = { kv: new Map() };
  if (cache) idb().kv.set(CLAVE, { value: cache, storedAt: 1, expiry: null });
  red.biblioteca = [...(cache || [])];
  red.enSpotify = new Set(enSpotify || (cache || []).map((x) => x.track.id));
  red.falla = {}; red.alPedir = null; red.pedidos.length = 0; toasts.length = 0; avisos.length = 0;
  ls.set(DESDE, 't169-cuenta-a');
}
sembrar(null);

const url = (r) => pathToFileURL(join(RAIZ, 'src/js', r)).href;
const player = await import(url('ui/preview-player.js'));
const { getPreview, getArtistTopPreview } = await import(url('api/preview-providers.js'));
await import(url('api.js'));
const modulo = await import(url('features/like-del-preview.js')).catch(() => null);
const { togglePreview, stopPreview, playingKey } = player;
const audio = AudioDoble.instancias[0];
const eventos = [], pedidosDeLike = [], anadidos = [];
document.addEventListener('previewchange', (e) => eventos.push(e.detail));
document.addEventListener('previewlike', (e) => pedidosDeLike.push(e.detail));
document.addEventListener('likeanadido', (e) => anadidos.push(e.detail));

const campo = (tag, props = {}) => { const n = document.createElement(tag); for (const [k, v] of Object.entries(props)) Object.defineProperty(n, k, { value: v }); colgar(n); return n; };
function tecla(key, extra = {}, en = body) { const e = evento('keydown', { key, ...extra }); en.dispatchEvent(e); return e; }
const RES = (id, extra = {}) => ({ url: `/t169/${id}.m4a`, provider: 'itunes', type: 'audio', label: `${nombre(id)} — Banda inventada`, trackName: nombre(id), trackArtist: 'Banda inventada', pista: { id, artists: ['Banda inventada'] }, ...extra });
async function sonar(id, res = RES(id), key = `t169:${id}`) {
  if (playingKey()) stopPreview();
  await togglePreview(key, async () => res);
  audio.duration = 30; audio.emitir('loadedmetadata'); audio.emitir('playing');
}

igual('0 los exports del player siguen siendo ocho', Object.keys(player).length, 8);
comprobar('0 existe features/like-del-preview.js', !!modulo);

// ── 1. Las flechas ───────────────────────────────────────────────────────────
await sonar('p1');
const pill = body.querySelector('.preview-pill');
const poner = (t) => { audio.currentTime = t; };
let n0 = eventos.length;
poner(12); let e = tecla('ArrowRight');
igual('1a desde 12, → da 17, con preventDefault', [audio.currentTime, e.defaultPrevented], [17, true]);
poner(12); e = tecla('ArrowLeft');
igual('1b desde 12, ← da 7, con preventDefault', [audio.currentTime, e.defaultPrevented], [7, true]);
poner(2); tecla('ArrowLeft'); igual('1c el tope de abajo, 0', audio.currentTime, 0);
poner(28); tecla('ArrowRight'); igual('1d el tope de arriba, 29,5', audio.currentTime, 29.5);
poner(10); for (let i = 0; i < 3; i++) tecla('ArrowRight', { repeat: i > 0 });
igual('1e apretada, repite', audio.currentTime, 25);
igual('1f ningún previewchange de más', eventos.length - n0, 0);
pill.querySelector('.preview-pill-toggle').click(); poner(12);
const antes = audio.llamadas.length;
tecla('ArrowRight');
igual('1g en pausa se mueve y sigue en pausa', [audio.currentTime, audio.paused, audio.llamadas.length - antes], [17, true, 0]);
pill.querySelector('.preview-pill-toggle').click(); audio.emitir('playing');
poner(12); tecla('ArrowRight', {}, pill.querySelector('.preview-pill-progress'));
igual('1h con la barra enfocada salta 5 y no 10', audio.currentTime, 17);
igual('1i el title de la barra lo cuenta', pill.querySelector('.preview-pill-progress').title, '← y → saltan 5 segundos · L añade a me gusta');

// Los «no hace nada», con las dos teclas. `nada(…)`: el tiempo no se mueve, no hay preventDefault nuevo y no sale `previewlike`.
function nada(que, extra, en, { l = true, flechas = true } = {}) {
  pedidosDeLike.length = 0; poner(12);
  const evs = flechas ? [tecla('ArrowRight', extra, en), tecla('ArrowLeft', extra, en)] : [];
  if (flechas) igual(`1j flechas, ${que}: nada`, [audio.currentTime, evs.some((x) => x.defaultPrevented && !extra?.defaultPrevented)], [12, false]);
  if (l) { tecla('l', extra, en); igual(`3j L, ${que}: nada`, pedidosDeLike.length, 0); }
}
nada('con Ctrl', { ctrlKey: true }); nada('con Alt', { altKey: true }); nada('con Meta', { metaKey: true });
nada('con Mayús', { shiftKey: true }, body, { l: false });
nada('componiendo', { isComposing: true }); nada('ya usada por otro', { defaultPrevented: true });
nada('en un textarea', {}, campo('textarea')); nada('en un select', {}, campo('select'));
nada('en un contenteditable', {}, campo('div', { isContentEditable: true }));
for (const type of ['text', 'search', 'number', 'range', 'radio', 'date', '']) nada(`en un input ${type || 'sin type'}`, {}, campo('input', { type }));
for (const type of ['checkbox', 'button']) {
  poner(12); pedidosDeLike.length = 0; const c = campo('input', { type });
  tecla('ArrowRight', {}, c); igual(`1k en un input ${type} sí salta`, audio.currentTime, 17);
}
for (const k of ['ArrowUp', 'ArrowDown', 'Home', 'End', ' ', 'k']) { poner(12); e = tecla(k); igual(`1l «${k}» fuera de la barra: nada`, [audio.currentTime, e.defaultPrevented], [12, false]); }
globalThis.__medidas = { rect: () => ({ left: 0, top: 0, width: 300, height: 16, right: 300, bottom: 16 }) };
const pista = pill.querySelector('.preview-pill-progress-bar');
const punt = (t, x) => pista.dispatchEvent(evento(t, { button: 0, pointerId: 1, clientX: x }));
poner(12); punt('pointerdown', 150); e = tecla('ArrowRight');
igual('1m a mitad de un arrastre: nada', [audio.currentTime, e.defaultPrevented], [12, false]);
punt('pointercancel', 150); globalThis.__medidas = undefined;
audio.duration = NaN; nada('sin duración', {}, body, { l: false }); audio.duration = 30;
await sonar('p2', RES('p2', { type: 'embed', provider: 'spotify-embed', url: 'https://open.spotify.com/embed/track/p2' }));
nada('con el embed', {}, body, { l: false });
stopPreview(); nada('sin nada en el pill', {});

// ── 2. De quién es el tema ───────────────────────────────────────────────────
const ART = { artist: 'Banda inventada' };
const conId = await getPreview({ name: 'Tema inventado A', ...ART, spotifyId: 't169idA' });
igual('2a con spotifyId', conId.pista, { id: 't169idA', artists: ['Banda inventada'] });
const conPista = await getPreview({ name: 'Tema inventado B', ...ART, pistaId: 't169idB' });
igual('2b con pistaId', conPista.pista, { id: 't169idB', artists: ['Banda inventada'] });
igual('2c sin ninguno, null', (await getPreview({ name: 'Tema inventado C', ...ART })).pista, { id: null, artists: ['Banda inventada'] });
igual('2d con los dos, manda spotifyId', (await getPreview({ name: 'Tema inventado A', ...ART, spotifyId: 'uno', pistaId: 'dos' })).pista?.id, 'uno');
const claves = Object.keys(JSON.parse(ls.get('preview_provider_map_v5'))).filter((k) => /inventado b/i.test(k));
igual('2e pistaId no entra en la clave de caché', claves.map((k) => /t169idB/i.test(k)), [false]);
red.itunes = false; red.proveedores.length = 0;
igual('2f sin audio, pistaId no abre el embed', await getPreview({ name: 'Tema inventado D', ...ART, pistaId: 't169idD' }), null);
igual('2g y probó a los dos proveedores', red.proveedores.includes('itunes') && red.proveedores.includes('deezer'), true);
const embed = await getPreview({ name: 'Tema inventado E', ...ART, spotifyId: 't169idE' });
igual('2h spotifyId sí lo abre, y trae la pista', [embed.type, embed.pista?.id], ['embed', 't169idE']);
igual('2i el embed sin artista también', (await getPreview({ name: 'Tema inventado F', spotifyId: 't169idF' })).pista?.id, 't169idF');
red.itunes = true;
igual('2j el hit de un artista no trae pista', (await getArtistTopPreview('Banda inventada'))?.pista, undefined);

// ── 3. La L ──────────────────────────────────────────────────────────────────
const todos = [];
async function apretar(extra = {}, key = 'l') { tecla(key, extra); await quieto(); todos.push(...red.pedidos); }
const textos = () => toasts.map((t) => `${t.tipo}: ${t.msg}`);
const limpiar = () => { red.pedidos.length = 0; toasts.length = 0; anadidos.length = 0; pedidosDeLike.length = 0; avisos.length = 0; };

// 3a. El caso normal, con la caché cargada.
sembrar([like('v0')]); await sonar('n1'); limpiar();
n0 = eventos.length;
await apretar();
igual('3a contains, PUT y la relectura, en ese orden', red.pedidos, ['GET /me/library/contains n1', 'PUT /me/library n1', 'GET /me/tracks limit=20']);
igual('3a el aviso', textos(), ['success: «Tema inventado 1» ya está en tus me gusta']);
igual('3a en la caché, adelante y con su álbum', [enCache(), idb().kv.get(CLAVE).value[0]?.track?.album?.name], [['n1', 'v0'], 'Disco de n1']);
igual('3a sale likeanadido', anadidos, [{ id: 'n1' }]);
igual('3a ningún previewchange', eventos.length - n0, 0);
igual('3a el evento lleva id, name y artists', pedidosDeLike, [{ id: 'n1', name: 'Tema inventado 1', artists: ['Banda inventada'] }]);
// 3b. Otra L: ya está.
limpiar(); await apretar();
igual('3b otra vez: 0 pedidos y lo dice', [red.pedidos, textos(), anadidos], [[], ['info: «Tema inventado 1» ya estaba en tus me gusta'], []]);
// 3c. Sin la caché: dos pedidos.
sembrar(null); await sonar('n2'); limpiar(); await apretar({}, 'L');
igual('3c sin la caché, dos pedidos (y con la L mayúscula)', [red.pedidos, enCache()], [['GET /me/library/contains n2', 'PUT /me/library n2'], []]);
igual('3c el aviso', textos(), ['success: «Tema inventado 2» ya está en tus me gusta']);
// 3d. Ya estaba en Spotify, la caché no lo sabía.
sembrar([like('v0')], { enSpotify: ['v0', 'n3'] }); await sonar('n3'); limpiar(); await apretar();
igual('3d ya estaba en Spotify: no escribe', [red.pedidos, textos()], [['GET /me/library/contains n3'], ['info: «Tema inventado 3» ya estaba en tus me gusta']]);
// 3e. Sin id.
sembrar([like('v0')]);
await sonar('n4', RES('n4', { pista: { id: null, artists: ['Banda inventada'] } })); limpiar(); await apretar();
const NOSE = 'info: No sé qué canción de Spotify es «Tema inventado 4», así que no la he añadido.';
igual('3e sin id: 0 pedidos y lo dice', [red.pedidos, textos()], [[], [NOSE]]);
await sonar('n4', RES('n4', { pista: undefined })); limpiar(); await apretar();
igual('3e sin pista (el hit de un artista), lo mismo', [red.pedidos, textos()], [[], [NOSE]]);
// 3f. La misma canción de otro disco.
const otro = like('v5', { album: { id: 'alx', name: 'Otro Disco inventado', images: [] } });
sembrar([otro]); await sonar('n5', RES('n5', { pista: { id: 'n5', artists: ['Invitada inventada', 'Banda inventada'] } })); limpiar(); await apretar();
igual('3f la primera L avisa y no agrega', [red.pedidos, textos()], [[], ['info: Ya tienes «Tema inventado 5» en tus me gusta, de «Otro Disco inventado». Pulsa L otra vez para añadir también esta.']]);
pill.querySelector('.preview-pill-toggle').click(); limpiar(); await apretar();
igual('3f la segunda, aun en pausa, sí', [red.pedidos.length, enCache()], [3, ['n5', 'v5']]);
sembrar([otro]); await sonar('n5'); await apretar(); await sonar('n6'); await sonar('n5'); limpiar(); await apretar();
igual('3f si en el medio sonó otro, vuelve a preguntar', [red.pedidos, toasts.length], [[], 1]);
// 3g. El contains que falla no escribe.
sembrar([like('v0')]); await sonar('n7'); limpiar(); red.falla['GET /me/library/contains'] = 403; await apretar();
comprobar('3g falla la pregunta: ningún PUT', red.pedidos.length > 0 && !red.pedidos.some((p) => p.startsWith('PUT')), red.pedidos.join(' · '));
comprobar('3g y lo dice en rojo', toasts.length === 1 && toasts[0].tipo === 'error' && toasts[0].msg.startsWith('No se ha podido añadir «Tema inventado 7» a me gusta: '), textos().join(' · '));
igual('3g ni likeanadido ni la caché', [anadidos, enCache()], [[], ['v0']]);
red.falla = {}; limpiar(); await apretar();
igual('3g y se puede volver a intentar', enCache(), ['n7', 'v0']);
// 3h. El PUT que falla.
sembrar([like('v0')]); await sonar('n8'); limpiar(); red.falla['PUT /me/library'] = 403; await apretar();
igual('3h falla el PUT: rojo, sin relectura', [toasts[0]?.tipo, red.pedidos.some((p) => p.includes('/me/tracks')), enCache()], ['error', false, ['v0']]);
// 3i. La relectura que falla, y la que no lo trae.
sembrar([like('v0')]); await sonar('n9'); limpiar(); red.falla['GET /me/tracks'] = 403; await apretar();
igual('3i falla la relectura: el aviso es verde', [textos(), enCache(), avisos.length], [['success: «Tema inventado 9» ya está en tus me gusta'], ['v0'], 1]);
sembrar([like('v0')]); await sonar('n9'); limpiar(); red.alPedir = (m, r) => { if (r === '/me/tracks') red.biblioteca = [like('v0')]; }; await apretar();
igual('3i no lo trae: no se inventa una entrada', [textos(), enCache(), avisos.length], [['success: «Tema inventado 9» ya está en tus me gusta'], ['v0'], 1]);
// 3k. La cuenta cambia en el medio.
sembrar([like('v0')]); await sonar('na'); limpiar(); red.alPedir = (m, r) => { if (r === '/me/library/contains') ls.set(DESDE, 't169-cuenta-b'); }; await apretar();
igual('3k cambia la cuenta durante la pregunta: no escribe', [red.pedidos, toasts[0]?.tipo, enCache()], [['GET /me/library/contains na'], 'error', ['v0']]);
sembrar([like('v0')]); await sonar('na'); limpiar(); red.alPedir = (m, r) => { if (r === '/me/tracks') ls.set(DESDE, 't169-cuenta-b'); }; await apretar();
igual('3k durante la relectura: la caché no se toca', enCache(), ['v0']);
// 3l. Dos L sobre el mismo mientras vuela, y una sostenida.
sembrar([like('v0')]); await sonar('nb'); limpiar(); tecla('l'); tecla('l'); tecla('l', { repeat: true }); await quieto(); todos.push(...red.pedidos);
igual('3l dos L sobre el mismo en vuelo son una', [red.pedidos.length, toasts.length, enCache()], [3, 1, ['nb', 'v0']]);
sembrar([like('v0')]); await sonar('nc'); limpiar(); tecla('l', { repeat: true }); await quieto();
igual('3l una repetición sola no cuenta', red.pedidos, []);
// 3m. Dos temas seguidos: los dos, en fila.
sembrar([like('v0')]); await sonar('nd'); limpiar(); tecla('l'); await sonar('ne'); tecla('l'); await quieto(); await quieto(); todos.push(...red.pedidos);
igual('3m dos temas seguidos quedan los dos en la caché', enCache(), ['ne', 'nd', 'v0']);
igual('3m y en fila', red.pedidos.map((p) => p.replace(/ limit.*/, '')), ['GET /me/library/contains nd', 'PUT /me/library nd', 'GET /me/tracks', 'GET /me/library/contains ne', 'PUT /me/library ne', 'GET /me/tracks']);
// 3n. En pausa, con el embed, buscando otro, y sin nada.
sembrar([like('v0')]); await sonar('nf', RES('nf', { type: 'embed', provider: 'spotify-embed', url: 'https://open.spotify.com/embed/track/nf' })); limpiar(); await apretar();
igual('3n con el embed también vale', enCache(), ['nf', 'v0']);
sembrar([like('v0')]); await sonar('ng'); limpiar();
let soltar; const buscando = togglePreview('t169:nh', () => new Promise((r) => { soltar = r; })); await turno(); await apretar();
igual('3n buscando otro tema, la L no agrega el anterior', [red.pedidos, pedidosDeLike, toasts.length], [[], [], 0]);
soltar(RES('nh')); await buscando; await apretar();
igual('3n y ya encontrado, agrega el nuevo', enCache(), ['nh', 'v0']);
stopPreview(); limpiar(); await apretar();
igual('3n sin nada en el pill: ni avisa', [red.pedidos, toasts.length], [[], 0]);
igual('3o ningún DELETE en ningún caso', todos.filter((p) => p.startsWith('DELETE')), []);
comprobar('3o (y hubo pedidos que mirar)', todos.length > 20, String(todos.length));

decir(`preview-teclas-t169: ${ok} asserts OK · ${fallos} fallos (de ${ok + fallos})`);
process.exit(fallos ? 1 : 0);
