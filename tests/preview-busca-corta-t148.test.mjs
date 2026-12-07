// tests/preview-busca-corta-t148.test.mjs — mientras busca el preview nuevo, el anterior se calla (tanda 148, v=384).
//
// Hasta v=383, al tocar el ▶ de OTRA tarjeta, la rama de clave nueva de `togglePreview` no tocaba el `<audio>`: el preview
// anterior seguía sonando mientras se buscaba el nuevo (lo que tarde iTunes, Deezer o la caché), y como `audioPlaying` seguía
// en `true`, el `emit()` de la búsqueda avisaba `{ key: NUEVA, playing: true }`: la tarjeta nueva pintaba ⏸ sin tener nada.
// Con el anterior en PAUSA no volvía a sonar (`showPillAudio` ya bajaba `pausadoPorUsuario`), pero el `<audio>` conservaba su
// `src` mientras buscaba. Desde v=384 el anterior se corta al empezar a buscar (`cortarAudioAnterior()`, interna): en pausa y
// sin `src`, y la búsqueda emite `{ key: NUEVA, playing: false }`.
//
// Se prueba `src/js/ui/preview-player.js` REAL, en Node, con los dobles de la 115 sin cambiarlos (`dobles/loader-t115.mjs`,
// `dobles/preview-t115-doble.mjs`, `dobles/dom-preview-doble.mjs`). Los temporizadores son falsos.
//
// `RAIZ_T148` (env) apunta a otra raíz con la misma forma (la de fe1a8a0, en `tmp-t148/`), para ver los rojos. Por defecto,
// este repo.
//
// Lo que se afirma:
//   1. A fijada y sonando; tocar B con la búsqueda sin resolver: el `<audio>` en pausa y sin `src`; un `previewchange` con
//      `key: B` y `playing: false`; ninguno con `playing: true` hasta que B suene; ninguno con la clave de A;
//   2. A en pausa por el ⏸ de la tarjeta; tocar B y, mientras busca, otra vez: `true` (se fija), el `<audio>` en pausa y sin
//      `src`, y ningún `play()` (el «ningún play» también vale contra fe1a8a0: es conservación);
//   3. lo mismo con A en pausa por el ⏸ del pill;
//   4. B resuelve: suena B (su `src`, un `play()`) y `playing: true` llega con el `play` del audio, como siempre;
//   5. B resuelve `null`: para y devuelve `null` (pill escondido, `key: null`), como hoy;
//   6. mientras B busca, tocar C: cuando B resuelve tarde, no suena B (`false`) y C sigue su camino;
//   7. conservación de la 147 (misma tarjeta: sonando → pausa; en pausa → sigue desde el mismo `currentTime`; embed → para),
//      más el ✕, el `ended` y el fallo;
//   8. los ocho exports;
//   9. lectura estática: la rama de clave nueva llama al corte antes de `showPillAudio`, y el corte no llama a `emit()` ni a
//      `hidePill()`.
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

register('./dobles/loader-t115.mjs', pathToFileURL(import.meta.filename));

const RAIZ = resolve(process.env.RAIZ_T148 || join(dirname(fileURLToPath(import.meta.url)), '..'));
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
const microtareas = () => new Promise((r) => setImmediate(r));

const { instalar, AudioDoble } = await import('./dobles/dom-preview-doble.mjs');
const { body } = instalar();
// Cada `previewchange`, con cuántas llamadas llevaba el `<audio>` en ese momento (para saber si llegó antes o después del `play()`).
const eventos = [];
document.addEventListener('previewchange', (e) => eventos.push({ ...e.detail, n: AudioDoble.instancias[0]?.llamadas.length ?? 0 }));

const mod = await import(pathToFileURL(join(RAIZ, 'src/js/ui/preview-player.js')).href);
const { togglePreview, stopPreview, playingKey, isPlayingAudio } = mod;
const audio = AudioDoble.instancias[0];

// ── 8. los ocho exports ──────────────────────────────────────────────────────
igual('8 los exports son los ocho de siempre', Object.keys(mod).sort(),
  ['attachHover', 'hoverIn', 'hoverOut', 'isPlayingAudio', 'playingKey', 'playingProvider', 'stopPreview', 'togglePreview']);

const RES = (n, prov = 'itunes') => ({ url: `/t148/audio-${n}.wav`, provider: prov, type: 'audio', label: `Tema t148inventada ${n} — Banda t148inventada` });
const EMBED = (n) => ({ url: `https://open.spotify.com/embed/track/t148inventada00000000${n}`, provider: 'spotify-embed', type: 'embed', label: `Tema t148inventada ${n} — Banda t148inventada` });
async function sonar(key, res) {
  const p = togglePreview(key, async () => res);
  await microtareas();
  const r = await p;
  await microtareas();
  audio.emitir('playing');
  return r;
}
// Un getter que no contesta hasta que se lo suelta.
function retenido() {
  let soltar;
  const g = () => new Promise((r) => { soltar = r; });
  return { g, soltar: (v) => soltar(v) };
}
const pill = () => body.querySelector('.preview-pill');
const desde = (n) => audio.llamadas.slice(n);

// ── 1. A sonando y fijada; tocar B con la búsqueda sin resolver ──────────────
igual('1 precondición: A arranca y da true', await sonar('t148:a', RES(1)), true);
comprobar('1 precondición: A sonando', !audio.paused && isPlayingAudio() && audio.getAttribute('src') === '/t148/audio-1.wav', JSON.stringify({ paused: audio.paused, playing: isPlayingAudio(), src: audio.getAttribute('src') }));
const ev1 = eventos.length, ll1 = audio.llamadas.length;
const B1 = retenido();
const pB1 = togglePreview('t148:b', B1.g);
await microtareas();
comprobar('1a el <audio> en pausa y sin src mientras busca B', audio.paused && audio.getAttribute('src') === null && desde(ll1).includes('pause') && desde(ll1).includes('removeAttribute(src)'),
  JSON.stringify({ paused: audio.paused, src: audio.getAttribute('src'), llamadas: desde(ll1) }));
const ev1n = eventos.slice(ev1);
comprobar('1b un previewchange con key B y playing: false', ev1n.some((d) => d.key === 't148:b' && d.playing === false), JSON.stringify(ev1n));
comprobar('1c ningún playing: true mientras busca', !ev1n.some((d) => d.playing === true), JSON.stringify(ev1n));
comprobar('1d ningún previewchange con la clave de A al cortarla', !ev1n.some((d) => d.key === 't148:a'), JSON.stringify(ev1n));
igual('1e isPlayingAudio() es false y el pill dice que busca', [isPlayingAudio(), playingKey(), !!pill()?.classList.contains('loading')], [false, 't148:b', true]);

// ── 4. B resuelve: suena B ───────────────────────────────────────────────────
const ll4 = audio.llamadas.length;
B1.soltar(RES(2));
const r4 = await pB1;
await microtareas();
igual('4a B resuelve y da true', r4, true);
comprobar('4b suena B: su src y un play()', audio.getAttribute('src') === '/t148/audio-2.wav' && desde(ll4).includes('src=/t148/audio-2.wav') && desde(ll4).includes('play') && !audio.paused,
  JSON.stringify({ src: audio.getAttribute('src'), llamadas: desde(ll4), paused: audio.paused }));
const posPlay = ll4 + desde(ll4).indexOf('play') + 1;   // cuántas llamadas había justo después del play()
const ev4n = eventos.slice(ev1);
const primerTrue = ev4n.find((d) => d.playing === true);
comprobar('4c el primer playing: true llega con el play() del audio y con la clave de B (1: ninguno antes)', !!primerTrue && primerTrue.key === 't148:b' && primerTrue.n >= posPlay,
  JSON.stringify({ posPlay, eventos: ev4n }));
audio.emitir('playing');
igual('4d con playing, sonando', [isPlayingAudio(), playingKey()], [true, 't148:b']);

// ── 2. A en pausa por el ⏸ de la tarjeta; B, y B otra vez mientras busca ─────
stopPreview();
await sonar('t148:c', RES(3));
const r2p = await togglePreview('t148:c', async () => RES(3));
await microtareas();
comprobar('2 precondición: C en pausa por la tarjeta', r2p === false && audio.paused && !!pill()?.classList.contains('is-paused') && audio.getAttribute('src') === '/t148/audio-3.wav');
const ll2 = audio.llamadas.length;
const D2 = retenido();
const pD2 = togglePreview('t148:d', D2.g);
await microtareas();
const r2 = await togglePreview('t148:d', async () => RES(4));
await microtareas();
igual('2a tocar D otra vez mientras busca: true (se fija)', [r2, playingKey()], [true, 't148:d']);
comprobar('2b el <audio> en pausa y sin src', audio.paused && audio.getAttribute('src') === null, JSON.stringify({ paused: audio.paused, src: audio.getAttribute('src') }));
comprobar('2c ningún play() mientras busca (conservación: tampoco en fe1a8a0)', !desde(ll2).includes('play'), JSON.stringify(desde(ll2)));
D2.soltar(RES(4)); await pD2; await microtareas();
igual('2d cuando D resuelve, suena D', [playingKey(), audio.getAttribute('src'), audio.paused], ['t148:d', '/t148/audio-4.wav', false]);

// ── 3. lo mismo, con A en pausa por el ⏸ del pill ────────────────────────────
stopPreview();
await sonar('t148:e', RES(5));
pill()?.querySelector('.preview-pill-toggle')?.click();
await microtareas();
comprobar('3 precondición: E en pausa por el pill', audio.paused && !!pill()?.classList.contains('is-paused') && playingKey() === 't148:e' && audio.getAttribute('src') === '/t148/audio-5.wav');
const ll3 = audio.llamadas.length;
const F3 = retenido();
const pF3 = togglePreview('t148:f', F3.g);
await microtareas();
const r3 = await togglePreview('t148:f', async () => RES(6));
await microtareas();
igual('3a tocar F otra vez mientras busca: true (se fija)', [r3, playingKey()], [true, 't148:f']);
comprobar('3b el <audio> en pausa y sin src', audio.paused && audio.getAttribute('src') === null, JSON.stringify({ paused: audio.paused, src: audio.getAttribute('src') }));
comprobar('3c ningún play() mientras busca (conservación: tampoco en fe1a8a0)', !desde(ll3).includes('play'), JSON.stringify(desde(ll3)));
F3.soltar(RES(6)); await pF3; await microtareas();
igual('3d cuando F resuelve, suena F', [playingKey(), audio.getAttribute('src')], ['t148:f', '/t148/audio-6.wav']);

// ── 5. B resuelve null: para, como hoy ───────────────────────────────────────
audio.emitir('playing');
const N5 = retenido();
const pN5 = togglePreview('t148:n', N5.g);
await microtareas();
N5.soltar(null);
const r5 = await pN5;
await microtareas();
igual('5 sin preview: null, sin clave, pill escondido, último aviso key null', [r5, playingKey(), !!pill()?.classList.contains('show'), (eventos.length ? eventos.at(-1).key : 'sin evento')], [null, null, false, null]);

// ── 6. mientras B busca, tocar C: B tarde no suena ───────────────────────────
await sonar('t148:g', RES(7));
const B6 = retenido(), C6 = retenido();
const pB6 = togglePreview('t148:h', B6.g);
await microtareas();
const pC6 = togglePreview('t148:i', C6.g);
await microtareas();
const ll6 = audio.llamadas.length;
B6.soltar(RES(8));
const r6b = await pB6;
await microtareas();
igual('6a B resuelve tarde: false, la clave sigue siendo C', [r6b, playingKey()], [false, 't148:i']);
comprobar('6b no suena B (ningún src ni play)', !desde(ll6).some((l) => l === 'play' || l.startsWith('src=')), JSON.stringify(desde(ll6)));
C6.soltar(RES(9));
const r6c = await pC6;
await microtareas();
igual('6c C sigue su camino: suena C', [r6c, playingKey(), audio.getAttribute('src')], [true, 't148:i', '/t148/audio-9.wav']);

// ── 7. conservación ──────────────────────────────────────────────────────────
stopPreview();
await sonar('t148:j', RES(10));
audio.duration = 30; audio.emitir('loadedmetadata');
audio.currentTime = 12; audio.emitir('timeupdate');
const ll7 = audio.llamadas.length;
const r7a = await togglePreview('t148:j', async () => RES(10));
await microtareas();
comprobar('7a misma tarjeta sonando y fijada: pausa (false, misma clave, .is-paused, sin src nuevo)',
  r7a === false && playingKey() === 't148:j' && !!pill()?.classList.contains('is-paused') && !desde(ll7).some((l) => l.startsWith('src=') || l === 'removeAttribute(src)'),
  JSON.stringify({ r7a, key: playingKey(), clase: pill()?.className, llamadas: desde(ll7) }));
const r7b = await togglePreview('t148:j', async () => RES(10));
await microtareas();
igual('7b en pausa: sigue desde el mismo currentTime', [r7b, audio.currentTime, audio.paused, playingKey(), audio.getAttribute('src')], [true, 12, false, 't148:j', '/t148/audio-10.wav']);
pill()?.querySelector('.preview-pill-close')?.click();
await microtareas();
igual('7c el ✕ para y cierra', [playingKey(), !!pill()?.classList.contains('show'), audio.getAttribute('src')], [null, false, null]);
const rE = await togglePreview('t148:k', async () => EMBED(1));
await microtareas();
const r7d = await togglePreview('t148:k', async () => EMBED(1));
await microtareas();
igual('7d con el embed, tocarla para', [rE, r7d, playingKey(), !!pill()?.classList.contains('show')], [true, false, null, false]);
await sonar('t148:l', RES(11));
audio.emitir('ended');
igual('7e ended: sin clave, último aviso key null', [playingKey(), (eventos.length ? eventos.at(-1).key : 'sin evento')], [null, null]);
await sonar('t148:m', RES(12));
audio.error = { code: 4 };
audio.emitir('error');
audio.error = null;
igual('7f el fallo: pill de error a la vista, sin clave', [playingKey(), !!pill()?.classList.contains('preview-pill-error'), !!pill()?.classList.contains('show')], [null, true, true]);
stopPreview();

// ── 9. lectura estática ──────────────────────────────────────────────────────
const player = readFileSync(join(RAIZ, 'src/js/ui/preview-player.js'), 'utf8');
const toggle = player.slice(player.indexOf('async function togglePreview('), player.indexOf('function hoverIn('));
const iCorte = toggle.indexOf('cortarAudioAnterior();');
const iBusca = toggle.indexOf("showPillAudio('Buscando preview…'");
comprobar('9a la rama de clave nueva llama a cortarAudioAnterior() antes de showPillAudio', iCorte > 0 && iBusca > 0 && iCorte < iBusca, JSON.stringify({ iCorte, iBusca }));
const m = player.match(/function cortarAudioAnterior\(\) \{([\s\S]*?)\n\}/);
comprobar('9b el corte existe y no llama a emit() ni a hidePill()', !!m && !/emit\(\)|hidePill\(\)|stopPreview\(\)/.test(m[1]), m ? m[1] : 'no está');
comprobar('9c el corte no se exporta', !/export \{[^}]*cortarAudioAnterior/.test(player));

console.log(`preview-busca-corta-t148: ${ok} asserts OK · ${fallos} fallos (de ${ok + fallos})`);
process.exit(fallos ? 1 : 0);
