// tests/preview-pausa-tarjeta-t147.test.mjs — el ⏸ de una tarjeta PAUSA en vez de parar (tanda 147, v=383).
//
// Hasta v=382, con un preview sonando y fijado, el ▶/⏸ de la tarjeta que lo lanzó llamaba a `stopPreview()`: cerraba el
// pill, perdía el punto de la barra y el ▶ siguiente arrancaba de cero (y volvía a buscar). Desde v=383 lo pausa igual que el
// ⏸ del pill. Con el embed de Spotify, o mientras todavía busca, para como antes.
//
// Se prueba `src/js/ui/preview-player.js` REAL, en Node, con los dobles de la 115 sin cambiarlos (`dobles/loader-t115.mjs`,
// `dobles/preview-t115-doble.mjs`, `dobles/dom-preview-doble.mjs`). Los temporizadores son falsos (`avanzar(ms)`).
//
// `RAIZ_T147` (env) apunta a otra raíz con la misma forma (la de 626e839, en `tmp-t147/`), para ver los rojos. Por defecto,
// este repo.
//
// Lo que se afirma:
//   1. sonando y fijado, tocar la tarjeta: `false`, la MISMA clave, el `<audio>` en pausa, el pill a la vista con `.is-paused`,
//      un `previewchange` con la misma clave y `playing: false` (ninguno con `key: null`), ningún `src=` nuevo;
//   2. tocarla otra vez: `true`, sigue desde el mismo `currentTime` (12), sin `src=` nuevo y sin volver a buscar;
//   3. con el embed fijado: tocarla para, como antes;
//   4. mientras busca: tocarla la fija y da `true` (lo de antes); fijada y todavía buscando, para — también si el `<audio>`
//      conserva el `src` del preview anterior (la búsqueda no lo saca);
//   5. arrancado por hover y tocado: se fija y da `true` (no pausa);
//   6. en pausa por la tarjeta, el ✕ del pill para y cierra;
//   7. en pausa por la tarjeta, otra tarjeta arranca la otra; la primera ya no es la vigente;
//   8. los ocho exports de siempre;
//   9. lectura estática: ningún «Parar preview» / «Parar el preview» / «⏹ Parar» en `src/js` fuera del ✕ del pill, y la
//      pausa escrita una sola vez en `preview-player.js` (un solo `pausadoPorUsuario = true`).
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, resolve, relative } from 'node:path';

register('./dobles/loader-t115.mjs', pathToFileURL(import.meta.filename));

const RAIZ = resolve(process.env.RAIZ_T147 || join(dirname(fileURLToPath(import.meta.url)), '..'));
let ok = 0, fallos = 0;
function comprobar(nombre, cond, detalle = '') {
  if (cond) { ok++; return; }
  fallos++;
  console.error(`  FALLA  ${nombre}${detalle ? '\n         ' + detalle : ''}`);
}
const igual = (n, sale, esperado) => comprobar(n, JSON.stringify(sale) === JSON.stringify(esperado), `sale     ${JSON.stringify(sale)}\n         esperaba ${JSON.stringify(esperado)}`);

// ── Temporizadores falsos ────────────────────────────────────────────────────
let ahora = 0, seq = 0;
const timers = new Map();
globalThis.setTimeout = (fn, ms = 0) => { const id = ++seq; timers.set(id, { fn, en: ahora + ms }); return id; };
globalThis.clearTimeout = (id) => { timers.delete(id); };
function avanzar(ms) {
  const fin = ahora + ms;
  for (;;) {
    const prox = [...timers.entries()].filter(([, t]) => t.en <= fin).sort((a, b) => a[1].en - b[1].en)[0];
    if (!prox) break;
    timers.delete(prox[0]); ahora = prox[1].en; prox[1].fn();
  }
  ahora = fin;
}
const microtareas = () => new Promise((r) => setImmediate(r));

const { instalar, AudioDoble } = await import('./dobles/dom-preview-doble.mjs');
const { body } = instalar();
const eventos = [];
document.addEventListener('previewchange', (e) => eventos.push(e.detail));

const mod = await import(pathToFileURL(join(RAIZ, 'src/js/ui/preview-player.js')).href);
const { togglePreview, stopPreview, playingKey, hoverIn, hoverOut } = mod;
const audio = AudioDoble.instancias[0];

// ── 8. los ocho exports ──────────────────────────────────────────────────────
igual('8 los exports son los ocho de siempre', Object.keys(mod).sort(),
  ['attachHover', 'hoverIn', 'hoverOut', 'isPlayingAudio', 'playingKey', 'playingProvider', 'stopPreview', 'togglePreview']);

const RES = (n, prov = 'itunes') => ({ url: `/t147/audio-${n}.wav`, provider: prov, type: 'audio', label: `Tema t147inventada ${n} — Banda t147inventada` });
const EMBED = (n) => ({ url: `https://open.spotify.com/embed/track/t147inventada00000000${n}`, provider: 'spotify-embed', type: 'embed', label: `Tema t147inventada ${n} — Banda t147inventada` });
// Un getter que cuenta cuántas veces se le pidió el preview.
function getterContado(res) {
  const g = async () => { g.veces++; return res; };
  g.veces = 0;
  return g;
}
async function sonar(key, getter) {
  const p = togglePreview(key, getter);
  await microtareas();
  const r = await p;
  await microtareas();
  audio.emitir('playing');
  return r;
}
const pill = () => body.querySelector('.preview-pill');
const desde = (n) => audio.llamadas.slice(n);

// ── 1. sonando y fijado, tocar la tarjeta: pausa ──────────────────────────────
const gA = getterContado(RES(1));
igual('1 precondición: arranca y da true', await sonar('t147:a', gA), true);
audio.duration = 30; audio.emitir('loadedmetadata');
audio.currentTime = 12; audio.emitir('timeupdate');
const ev1 = eventos.length, ll1 = audio.llamadas.length;
const r1 = await togglePreview('t147:a', gA);
await microtareas();
igual('1a devuelve false', r1, false);
igual('1b la clave sigue siendo la misma', playingKey(), 't147:a');
comprobar('1c el <audio> está en pausa', audio.paused && desde(ll1).includes('pause'), JSON.stringify({ paused: audio.paused, llamadas: desde(ll1) }));
comprobar('1d el pill sigue a la vista, con .is-paused', !!pill() && pill().classList.contains('show') && pill().classList.contains('is-paused'), pill()?.className);
const ev1n = eventos.slice(ev1);
comprobar('1e un previewchange con la misma clave y playing: false, ninguno con key null',
  ev1n.some((d) => d.key === 't147:a' && d.playing === false) && !ev1n.some((d) => d.key === null), JSON.stringify(ev1n));
comprobar('1f ningún src= nuevo ni se saca el src', !desde(ll1).some((l) => l.startsWith('src=') || l === 'removeAttribute(src)') && audio.getAttribute('src') === '/t147/audio-1.wav', JSON.stringify(desde(ll1)));
igual('1g el botón del pill dice «Seguir preview»', pill()?.querySelector('.preview-pill-toggle')?.getAttribute('aria-label') ?? null, 'Seguir preview');
igual('1h la barra se queda donde estaba', pill()?.querySelector('.preview-pill-time-va')?.textContent ?? null, '0:12');

// ── 2. tocarla otra vez: sigue desde ahí ──────────────────────────────────────
const ll2 = audio.llamadas.length, veces2 = gA.veces;
const r2 = await togglePreview('t147:a', gA);
await microtareas();
audio.emitir('playing');
igual('2a devuelve true', r2, true);
igual('2b sigue desde el mismo currentTime, sonando, con la misma clave', [audio.currentTime, audio.paused, playingKey()], [12, false, 't147:a']);
comprobar('2c play() sin src= nuevo y sin volver a buscar', desde(ll2).includes('play') && !desde(ll2).some((l) => l.startsWith('src=')) && gA.veces === veces2, JSON.stringify({ llamadas: desde(ll2), veces: gA.veces - veces2 }));
igual('2d avisa playing: true y el pill sin .is-paused', [eventos.at(-1)?.key, eventos.at(-1)?.playing, pill()?.classList.contains('is-paused')], ['t147:a', true, false]);

// ── 3. con el embed: para, como antes ────────────────────────────────────────
stopPreview();
const rE = await togglePreview('t147:e', async () => EMBED(1));
await microtareas();
igual('3 precondición: el embed arranca y da true', rE, true);
const r3 = await togglePreview('t147:e', async () => EMBED(1));
await microtareas();
igual('3 con el embed, tocar la tarjeta para (false, sin clave, pill cerrado)', [r3, playingKey(), pill()?.classList.contains('show')], [false, null, false]);

// ── 4. mientras busca ────────────────────────────────────────────────────────
// 4a: sin src (venía del embed, que lo saca).
stopPreview();
let soltar4a;
const p4a = togglePreview('t147:b', () => new Promise((r) => { soltar4a = r; }));
await microtareas();
const r4a1 = await togglePreview('t147:b', async () => RES(2));
igual('4a buscando, tocarla la fija y da true (lo de antes)', [r4a1, playingKey()], [true, 't147:b']);
const r4a2 = await togglePreview('t147:b', async () => RES(2));
igual('4b fijada y todavía buscando (sin src), tocarla para', [r4a2, playingKey(), pill()?.classList.contains('show')], [false, null, false]);
soltar4a(RES(2)); await p4a; await microtareas();
igual('4c lo que llega después no arranca nada', playingKey(), null);
// 4d: buscando con el `src` del preview anterior todavía puesto.
await sonar('t147:p', getterContado(RES(3)));
let soltar4d;
const p4d = togglePreview('t147:q', () => new Promise((r) => { soltar4d = r; }));
await microtareas();
// T148 (v=384): hasta v=383 esta precondición afirmaba «buscando, el <audio> conserva el src anterior»
// (`src === '/t147/audio-3.wav'`). Desde la 148 la rama de clave nueva corta el audio anterior al empezar a buscar: sin src.
// La condición del `.loading` de la 147 se queda igual, y 4e/4f siguen afirmando lo mismo.
comprobar('4d precondición: buscando, el <audio> ya soltó el src anterior (T148)', audio.getAttribute('src') === null && playingKey() === 't147:q', JSON.stringify({ src: audio.getAttribute('src'), key: playingKey() }));
const r4d1 = await togglePreview('t147:q', async () => RES(4));
const r4d2 = await togglePreview('t147:q', async () => RES(4));
igual('4e con un src viejo, fijada y buscando: para (no pausa el audio viejo)', [r4d1, r4d2, playingKey(), pill()?.classList.contains('show'), pill()?.classList.contains('is-paused')], [true, false, null, false, false]);
soltar4d(RES(4)); await p4d; await microtareas();
igual('4f lo que llega después no arranca nada', playingKey(), null);

// ── 5. arrancado por hover y tocado: se fija ─────────────────────────────────
hoverIn('t147:h', async () => RES(5), 400);
avanzar(400);
await microtareas(); await microtareas();
audio.emitir('playing');
comprobar('5 precondición: el hover lo arrancó', playingKey() === 't147:h' && !audio.paused, JSON.stringify({ key: playingKey(), paused: audio.paused }));
const ll5 = audio.llamadas.length;
const r5 = await togglePreview('t147:h', async () => RES(5));
await microtareas();
igual('5a tocado: se fija y da true, sin pausar', [r5, playingKey(), audio.paused, desde(ll5).includes('pause')], [true, 't147:h', false, false]);
hoverOut();
igual('5b fijado, sacar el mouse no lo corta', playingKey(), 't147:h');

// ── 6. en pausa por la tarjeta, el ✕ para y cierra ───────────────────────────
const r6 = await togglePreview('t147:h', async () => RES(5));
await microtareas();
comprobar('6 precondición: la tarjeta lo pausó', r6 === false && playingKey() === 't147:h' && audio.paused, JSON.stringify({ r6, key: playingKey(), paused: audio.paused }));
pill()?.querySelector('.preview-pill-close')?.click();
await microtareas();
igual('6 el ✕ para y cierra', [playingKey(), pill()?.classList.contains('show'), audio.getAttribute('src')], [null, false, null]);

// ── 7. en pausa por la tarjeta, otra tarjeta arranca la otra ─────────────────
await sonar('t147:x', getterContado(RES(7)));
const r7p = await togglePreview('t147:x', async () => RES(7));
await microtareas();
comprobar('7 precondición: x en pausa por la tarjeta', r7p === false && playingKey() === 't147:x' && audio.paused);
const gY = getterContado(RES(8));
const r7 = await sonar('t147:y', gY);
igual('7a otra tarjeta arranca la otra', [r7, playingKey(), audio.getAttribute('src'), audio.paused, gY.veces], [true, 't147:y', '/t147/audio-8.wav', false, 1]);
comprobar('7b el pill ya no está en pausa', !!pill() && pill().classList.contains('show') && !pill().classList.contains('is-paused'), pill()?.className);
const gX = getterContado(RES(7));
const ll7 = audio.llamadas.length;
const r7x = await sonar('t147:x', gX);
igual('7c la primera ya no es la vigente: tocarla busca y arranca de cero', [r7x, playingKey(), gX.veces, desde(ll7).includes('src=/t147/audio-7.wav')], [true, 't147:x', 1, true]);
stopPreview();

// ── 9. lectura estática ──────────────────────────────────────────────────────
function archivosJs(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...archivosJs(p));
    else if (n.endsWith('.js')) out.push(p);
  }
  return out;
}
const PARAR = /Parar (el )?preview|⏹ Parar|'Parar' ?:/;
const hallados = [];
for (const f of archivosJs(join(RAIZ, 'src/js'))) {
  readFileSync(f, 'utf8').split('\n').forEach((linea, i) => {
    if (!PARAR.test(linea)) return;
    // El ✕ del pill sí para y cierra: es el único «Parar preview» que queda.
    if (/class="preview-pill-close" title="Parar preview"/.test(linea)) return;
    hallados.push(`${relative(RAIZ, f)}:${i + 1}`);
  });
}
igual('9a ningún «Parar preview» / «Parar el preview» / «⏹ Parar» fuera del ✕ del pill', hallados, []);
const player = readFileSync(join(RAIZ, 'src/js/ui/preview-player.js'), 'utf8');
igual('9b la pausa vive una sola vez (un solo «pausadoPorUsuario = true»)', (player.match(/pausadoPorUsuario = true/g) || []).length, 1);
igual('9c sigue habiendo un solo «audio.pause()» seguido de pintarBotonPausa (la pausa del usuario)', (player.match(/audio\.pause\(\);\s*pintarBotonPausa\(\);/g) || []).length, 1);

console.log(`preview-pausa-tarjeta-t147: ${ok} asserts OK · ${fallos} fallos (de ${ok + fallos})`);
process.exit(fallos ? 1 : 0);
