// tests/preview-pill-t144.test.mjs — el pill de previews: el fallo se queda a la vista y «cargando…» hasta que suena
// (tanda 144, v=381).
//
// Se prueba `src/js/ui/preview-player.js` REAL, en Node, con el molde de `preview-player-t115.test.mjs`: los vecinos los
// cambia `dobles/loader-t115.mjs` por `dobles/preview-t115-doble.mjs` (que anota los toasts) y el DOM y el `<audio>` son
// `dobles/dom-preview-doble.mjs`. Los dobles NO se tocaron: lo que este test necesita del `<audio>` (un `play()` que rechaza
// con un `DOMException` de un `name` dado, que se queda pendiente o que dispara `error` antes de rechazar) se lo pone el caso
// al objeto, reemplazando su `play` y devolviéndole el del prototipo al terminar. Los temporizadores son falsos (`avanzar(ms)`).
//
// `RAIZ_T144` (env) apunta a otra raíz con la misma forma (la copia de e29048b), para ver los rojos. Por defecto, este repo.
// El `preview-player.js` de e29048b se saca con `git show` del repo de este test y se carga en el mismo proceso (caso 5 y 7).
//
// Lo que se afirma (los datos son inventados):
//   1. `play()` rechaza con NotSupportedError, sin evento `error`: el pill a la vista con `.preview-pill-error` y «no se pudo
//      reproducir — …», UN toast y `previewchange` con `{ key: null, provider: null, playing: false }` (lo que emite `fail()`).
//      Lo mismo desde el ▶ del pill en pausa (`reanudar()`).
//   2. el evento `error` antes del rechazo: lo mismo, un toast.
//   3. el rechazo antes del evento `error`: lo mismo, un toast.
//   4. el rechazo viejo: A, B antes de que A resuelva, y el `play()` de A rechaza (AbortError y, aparte, NotSupportedError): el
//      pill sigue con B, sin error, sin toast, y `playingKey()` sigue siendo B.
//   5. NotAllowedError, un rechazo cualquiera y el AbortError de la pausa del usuario, con la clave vigente: lo mismo que e29048b.
//   6. «cargando…» hasta el primer `playing`, «vía iTunes» / «vía Deezer» después; un `waiting` no vuelve a «cargando…»; pausar
//      antes del primer `playing` deja «cargando…» y después, la del proveedor.
//   7. lo que no cambia: los ocho exports, la forma y la secuencia de `previewchange` (contra e29048b), el `title` y el texto de la
//      etiqueta, y el pill de error se va con ✕ y con el preview siguiente, y no se va solo en 30 s.
//   8. lectura estática: `main.css`, `theme.css` y `api/preview-providers.js` byte a byte como en e29048b; `components.css`
//      igual salvo UNA regla (el color del motivo del fallo, autorizada por Ian el 29/11); `MOTIVO_MEDIA` y `STALL_TIMEOUT_MS`
//      con el mismo texto.
import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';

register('./dobles/loader-t115.mjs', pathToFileURL(import.meta.filename));

const BASE = 'e29048b';
const REPO = resolve(join(dirname(fileURLToPath(import.meta.url)), '..'));
const RAIZ = resolve(process.env.RAIZ_T144 || REPO);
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
const audio = AudioDoble.instancias[0];
globalThis.__T115.animaciones = false;   // el doble de los vecinos lo crea al cargarse
const toasts = globalThis.__T115.toasts;

const RES = (n, prov = 'itunes') => ({ url: `/t144/audio-${n}.wav`, provider: prov, type: 'audio', label: `Tema t144inventada ${n} — Banda t144inventada` });
const dom = (name) => new DOMException(`t144: ${name}`, name);
const PARADO = { key: null, provider: null, playing: false };

// Arranca un preview con el ▶ de una tarjeta (togglePreview) y deja correr las microtareas: el `catch` del `play()` ya corrió.
async function arrancar(m, key, res) {
  const p = m.togglePreview(key, async () => res);
  await microtareas();
  const r = await p;
  await microtareas();
  return r;
}
// Cada caso empieza de cero: nada sonando, ningún toast, el `play()` y el `error` del doble como vienen.
function limpiar(aud = audio, m = mod) {
  m.stopPreview();
  delete aud.play; aud.error = null; aud.rechazarPlay = null; aud.colgarPlay = false;
  toasts.length = 0;
}
const pillDe = (i) => body.querySelectorAll('.preview-pill')[i] || null;
const fuente = (p) => p?.querySelector('.preview-pill-provider')?.textContent ?? null;
const visto = (p) => ({
  show: !!p?.classList.contains('show'),
  error: !!p?.classList.contains('preview-pill-error'),
  fuente: fuente(p),
});
// `play()` que rechaza con `err`; con `antes`, corre eso primero (por ejemplo, disparar `error`).
function playQueRechaza(aud, err, antes) {
  aud.play = () => { aud.llamadas.push('play'); if (antes) antes(); return Promise.reject(err); };
}

// Lo que tiene que quedar tras un fallo: el pill a la vista con su error, un toast y el evento de `fail()`.
function afirmarFallo(caso, p, motivo) {
  const v = visto(p);
  comprobar(`${caso} el pill sigue a la vista`, v.show, JSON.stringify(v));
  comprobar(`${caso} con .preview-pill-error`, v.error, JSON.stringify(v));
  igual(`${caso} la fuente dice por qué`, v.fuente, `no se pudo reproducir — ${motivo}`);
  igual(`${caso} un solo toast`, toasts.length, 1);
  comprobar(`${caso} el toast nombra el tema`, /No se pudo reproducir «Tema t144inventada/.test(toasts[0]?.msg || ''), JSON.stringify(toasts));
  igual(`${caso} previewchange con lo que emite fail()`, eventos.at(-1), PARADO);
  igual(`${caso} no queda ninguna clave`, mod.playingKey(), null);
  igual(`${caso} el <audio> sin src`, audio.getAttribute('src'), null);
}

const MOTIVO_4 = 'el formato no se puede reproducir o la URL ya no existe';

// ── 1. NotSupportedError sin evento `error` ──────────────────────────────────
await arrancar(mod, 't144:prep', RES(0));   // el pill nace acá
const pill = pillDe(0);
limpiar();
playQueRechaza(audio, dom('NotSupportedError'));
await arrancar(mod, 't144:1', RES(1));
afirmarFallo('1a', pill, 'motivo desconocido');
limpiar();
// con el error ya puesto en el <audio> (sin que llegue el evento): el motivo es el del código
playQueRechaza(audio, dom('NotSupportedError'), () => { audio.error = { code: 4 }; });
await arrancar(mod, 't144:1b', RES(1));
afirmarFallo('1b', pill, MOTIVO_4);
limpiar();
// desde el ▶ del pill en pausa (`reanudar()`)
await arrancar(mod, 't144:1c', RES(1));
audio.emitir('playing');
pill.querySelector('.preview-pill-toggle').click();
await microtareas();
playQueRechaza(audio, dom('NotSupportedError'), () => { audio.error = { code: 4 }; });
pill.querySelector('.preview-pill-toggle').click();
await microtareas(); await microtareas();
afirmarFallo('1c (reanudar)', pill, MOTIVO_4);
limpiar();

// ── 2. el evento `error` antes del rechazo ───────────────────────────────────
playQueRechaza(audio, dom('NotSupportedError'), () => { audio.error = { code: 4 }; audio.emitir('error'); });
await arrancar(mod, 't144:2', RES(2));
afirmarFallo('2', pill, MOTIVO_4);
limpiar();

// ── 3. el rechazo antes del evento `error` ───────────────────────────────────
playQueRechaza(audio, dom('NotSupportedError'), () => { audio.error = { code: 4 }; });
await arrancar(mod, 't144:3', RES(3));
audio.emitir('error');   // llega después: el <audio> ya no tiene src
await microtareas();
afirmarFallo('3', pill, MOTIVO_4);
limpiar();

// ── 4. el rechazo viejo no toca el preview nuevo ─────────────────────────────
for (const nombre of ['AbortError', 'NotSupportedError']) {
  let rechazarA = null;
  audio.play = () => { audio.llamadas.push('play'); return new Promise((_, r) => { rechazarA = r; }); };
  await arrancar(mod, 't144:4a', RES(4));
  delete audio.play;
  await arrancar(mod, 't144:4b', RES(5));
  audio.emitir('playing');
  const antes = eventos.length;
  audio.error = nombre === 'NotSupportedError' ? { code: 4 } : null;
  rechazarA(dom(nombre));
  await microtareas(); await microtareas();
  const v = visto(pill);
  igual(`4 (${nombre}) sigue B`, mod.playingKey(), 't144:4b');
  comprobar(`4 (${nombre}) el pill a la vista, sin error`, v.show && !v.error, JSON.stringify(v));
  igual(`4 (${nombre}) la fuente de B`, v.fuente, 'vía iTunes');
  igual(`4 (${nombre}) ningún toast`, toasts.length, 0);
  igual(`4 (${nombre}) ningún previewchange`, eventos.length - antes, 0);
  igual(`4 (${nombre}) el src de B`, audio.getAttribute('src'), RES(5).url);
  limpiar();
}

// ── 5. conservación contra e29048b: NotAllowedError, un rechazo cualquiera y la pausa del usuario ──
// El de e29048b, con sus imports relativos pasados a la raíz de este test (los vecinos los sigue doblando el loader).
let fuenteBase = execFileSync('git', ['-C', REPO, 'show', `${BASE}:src/js/ui/preview-player.js`], { encoding: 'utf8' });
fuenteBase = fuenteBase.replace(/from '\.\/([\w-]+\.js)'/g, (_, f) => `from '${pathToFileURL(join(RAIZ, 'src/js/ui', f)).href}'`);
const viejo = await import('data:text/javascript;base64,' + Buffer.from(fuenteBase).toString('base64'));
const audioViejo = AudioDoble.instancias[1];
comprobar('5 hay dos <audio>: el de hoy y el de e29048b', AudioDoble.instancias.length === 2 && !!audioViejo);
await arrancar(viejo, 't144:prepv', RES(0));
const pillViejo = pillDe(1);
comprobar('5 el pill de e29048b es otro nodo', !!pillViejo && pillViejo !== pill);
limpiar(audioViejo, viejo);

async function escenario(m, aud, p, como) {
  limpiar(aud, m);
  const ev0 = eventos.length;
  if (como === 'pausa') {
    aud.colgarPlay = true;
    await arrancar(m, 't144:5', RES(6));
    p.querySelector('.preview-pill-toggle').click();
    await microtareas(); await microtareas();
  } else if (como === 'reanudar-NotAllowedError') {
    await arrancar(m, 't144:5', RES(6));
    aud.emitir('playing');
    p.querySelector('.preview-pill-toggle').click();
    await microtareas();
    aud.rechazarPlay = dom('NotAllowedError');
    p.querySelector('.preview-pill-toggle').click();
    await microtareas(); await microtareas();
  } else {
    aud.rechazarPlay = como === 'Error' ? new Error('t144: un rechazo cualquiera') : dom(como);
    await arrancar(m, 't144:5', RES(6));
  }
  // La fuente queda afuera a propósito: «cargando…» en vez de «vía iTunes» antes del `playing` es el cambio (caso 6).
  const { fuente: _f, ...v } = visto(p);
  const r = { key: m.playingKey(), ...v, toasts: toasts.map((t) => t.msg), src: aud.getAttribute('src'), eventos: eventos.slice(ev0) };
  limpiar(aud, m);
  return r;
}
for (const como of ['NotAllowedError', 'Error', 'pausa', 'reanudar-NotAllowedError']) {
  mod.stopPreview(); viejo.stopPreview();
  const hoy = await escenario(mod, audio, pill, como);
  const antes = await escenario(viejo, audioViejo, pillViejo, como);
  igual(`5 (${como}) lo mismo que ${BASE}`, hoy, antes);
}

// ── 6. «cargando…» hasta que suena ───────────────────────────────────────────
await arrancar(mod, 't144:6', RES(7));
igual('6a al asignar el src, «cargando…»', fuente(pill), 'cargando…');
audio.emitir('play');   // el `play` del navegador no es el `playing`: sigue «cargando…»
igual('6b tras el evento play, sigue «cargando…»', fuente(pill), 'cargando…');
audio.emitir('playing');
igual('6c con el primer playing, «vía iTunes»', fuente(pill), 'vía iTunes');
audio.emitir('waiting');
igual('6d un waiting después no vuelve a «cargando…»', fuente(pill), 'vía iTunes');
limpiar();
await arrancar(mod, 't144:6d', RES(8, 'deezer'));
igual('6e con Deezer, «cargando…»', fuente(pill), 'cargando…');
audio.emitir('playing');
igual('6f y «vía Deezer» al sonar', fuente(pill), 'vía Deezer');
limpiar();
await arrancar(mod, 't144:6p', RES(9));
pill.querySelector('.preview-pill-toggle').click();
await microtareas();
igual('6g pausar antes del primer playing deja «cargando…»', fuente(pill), 'cargando…');
limpiar();
await arrancar(mod, 't144:6q', RES(10));
audio.emitir('playing');
pill.querySelector('.preview-pill-toggle').click();
await microtareas();
igual('6h pausar después deja la del proveedor', fuente(pill), 'vía iTunes');
pill.querySelector('.preview-pill-toggle').click();   // seguir
await microtareas();
audio.emitir('playing');
igual('6i al seguir, la del proveedor', fuente(pill), 'vía iTunes');
limpiar();

// ── 7. lo que no cambia ──────────────────────────────────────────────────────
igual('7a los exports son los ocho de siempre', Object.keys(mod).sort(),
  ['attachHover', 'hoverIn', 'hoverOut', 'isPlayingAudio', 'playingKey', 'playingProvider', 'stopPreview', 'togglePreview']);
async function secuencia(m, aud, p) {
  limpiar(aud, m);
  const ev0 = eventos.length;
  await arrancar(m, 't144:7', RES(11));
  aud.emitir('playing');
  p.querySelector('.preview-pill-toggle').click();
  await microtareas();
  p.querySelector('.preview-pill-close').click();
  await microtareas();
  return eventos.slice(ev0);
}
const secHoy = await secuencia(mod, audio, pill);
const secAntes = await secuencia(viejo, audioViejo, pillViejo);
comprobar('7b cada previewchange trae exactamente { key, provider, playing }', secHoy.length > 0 && secHoy.every((d) => JSON.stringify(Object.keys(d).sort()) === '["key","playing","provider"]'), JSON.stringify(secHoy));
igual(`7c suena, se pausa y se cierra: los mismos previewchange que ${BASE}`, secHoy, secAntes);
await arrancar(mod, 't144:7l', RES(12));
const etiqueta = pill.querySelector('.preview-pill-label');
igual('7d el texto de la etiqueta es el nombre', etiqueta.textContent, RES(12).label);
igual('7e el title de la etiqueta es el nombre', etiqueta.getAttribute('title'), RES(12).label);
limpiar();
// el pill de error: se va con ✕, con el preview siguiente, y no se va solo
playQueRechaza(audio, dom('NotSupportedError'), () => { audio.error = { code: 4 }; });
await arrancar(mod, 't144:7f', RES(13));
avanzar(30000);
await microtareas();
const v30 = visto(pill);
comprobar('7f pasados 30 s, el pill de error sigue a la vista', v30.show && v30.error, JSON.stringify(v30));
pill.querySelector('.preview-pill-close').click();
comprobar('7g con ✕ se va', !pill.classList.contains('show'));
limpiar();
playQueRechaza(audio, dom('NotSupportedError'), () => { audio.error = { code: 4 }; });
await arrancar(mod, 't144:7h', RES(14));
delete audio.play;
await arrancar(mod, 't144:7i', RES(15));
const vSig = visto(pill);
comprobar('7h con el preview siguiente se va el error', vSig.show && !vSig.error, JSON.stringify(vSig));
igual('7i y el siguiente dice «cargando…»', vSig.fuente, 'cargando…');
limpiar();

// ── 8. lectura estática ──────────────────────────────────────────────────────
const sha = (b) => createHash('sha256').update(b).digest('hex');
const deBase = (rel) => execFileSync('git', ['-C', REPO, 'show', `${BASE}:${rel}`]);
// `components.css` cambia en UNA regla, autorizada por Ian el 29/11 (el motivo del fallo no llegaba a 4,5:1): sin su bloque
// (el comentario y la regla), byte a byte como en e29048b. Las otras hojas, enteras.
const BLOQUE_T144 = /\/\* \(v=381, tanda 144\) El motivo del fallo en el pill de error\.[\s\S]*?\*\/\n\.preview-pill\.preview-pill-error \.preview-pill-main \.preview-pill-provider \{[^}]*\}\n/;
for (const f of readdirSync(join(RAIZ, 'src/css')).filter((n) => n.endsWith('.css')).sort()) {
  let hoy = readFileSync(join(RAIZ, 'src/css', f), 'utf8');
  if (f === 'components.css') {
    // T155 (v=391): components.css suma SOLO el bloque `.modal-nube`, al final. Se compara sin él.
    const sinT155 = (s) => s.replace(/\n\/\* ── «Nube…» del ⚙ del Dashboard \(tanda 123\)[\s\S]*$/, '');
    hoy = sinT155(hoy);
    const reglas = hoy.match(new RegExp(BLOQUE_T144.source, 'g')) || [];
    comprobar('8 components.css trae la regla del motivo del fallo, una sola vez', reglas.length === 1, `trae ${reglas.length}`);
    comprobar('8 la regla mezcla --color-error con --color-text y nada más', /\{ color: color-mix\(in srgb, var\(--color-error\) 75%, var\(--color-text\)\); \}/.test(reglas[0] || ''));
    hoy = hoy.replace(BLOQUE_T144, '');
    // T150 (v=386): components.css suma SOLO el bloque de los chips de tipo de «📚 Por escuchar», al final. Se compara sin ese
    // bloque: lo demás, byte a byte (con el hash de antes de la T150, este assert daba igual sin quitar nada).
    hoy = hoy.replace(/\/\* ── Los chips de tipo de «📚 Por escuchar» \(v=386, tanda 150\)[\s\S]*?\.porescuchar-tipos \.porescuchar-chip\.is-on \{[^}]*\}\n/, '');
    // T152 (v=388): components.css cambia además la regla `.sort-btn.sort-active` (el botón de orden elegido con el anillo). Se vuelve a
    // la de antes. (El comentario de los chips de «📚 Por escuchar» que la T152 corrigió se va con el bloque T150 de arriba.)
    hoy = hoy.replace(/\/\* T152 \(v=388\): [\s\S]*?\*\/\n\.sort-btn\.sort-active \{[^}]*\}/, '.sort-btn.sort-active {\n  background: var(--color-accent);\n  color: white;\n  border-color: var(--color-accent);\n}');
  }
  // T149 (v=385): main.css suma SOLO el bloque de `.wt-like-btn` y `.wthree-track-sumar` (añadir a me gusta desde el modal de
  // W-Three). Se compara sin ese bloque: lo demás, byte a byte.
  if (f === 'main.css') hoy = hoy.replace(/\n\/\* T149 \(v=385\): el ♥[\s\S]*?\.wthree-track-sumar \{[^}]*\}\n/, '');
  // T151 (v=387): main.css cambia además la regla `.disco-chip.is-on` (el elegido con el tinte y el anillo por dentro). Se vuelve a la
  // de antes: el bloque `/* T151 (v=387): …` y su regla pasan a ser la línea de siempre.
  if (f === 'main.css') hoy = hoy.replace(/\/\* T151 \(v=387\): [\s\S]*?\*\/\n\.disco-chip\.is-on \{[^}]*\}/, '.disco-chip.is-on { background: var(--color-accent); color: white; }');
  // T154 (v=390): main.css cambia además la regla `.wthree-track-like` (el ♥ lleno del modal de W-Three, a 3:1). Se vuelve a la de antes.
  const sinT154 = (t) => t.replace(/\/\* T154 \(v=390\): [\s\S]*?\*\/\n\.wthree-track-like \{[^}]*\}/, '.wthree-track-like { display: inline-flex; align-items: center; justify-content: center; color: var(--color-accent); }');
  if (f === 'main.css') hoy = sinT154(hoy);
  igual(`8 src/css/${f} como en ${BASE}${f === 'components.css' ? ' (sin la regla de la T144)' : f === 'main.css' ? ' (sin el bloque de la T149 y con las reglas de antes de la T151 y la T154)' : ' byte a byte'}`, sha(hoy), sha(deBase(`src/css/${f}`)));
}
// T167 (v=399): el JSONP de Deezer se mudó a `api/deezer.js`; hasta v=398 era el archivo de e29048b (685a323e…).
// T169 (v=403): `getPreview()` devuelve además `pista` (el id y los artistas) y acepta `pistaId`. El de T167 era
// 25e36f09c7008f50cefe01b5abaa46c6277858fbffa6764237216fae9a7b2fd9.
igual('8 api/preview-providers.js byte a byte (T169)', sha(readFileSync(join(RAIZ, 'src/js/api/preview-providers.js'))), '55ae148d2fd3e2466214b5223a3981e0e88d8920f91b57bf8d13d2a6484cfa07');
const textoHoy = readFileSync(join(RAIZ, 'src/js/ui/preview-player.js'), 'utf8');
const textoBase = deBase('src/js/ui/preview-player.js').toString('utf8');
const motivo = (t) => t.match(/const MOTIVO_MEDIA = \{[^}]*\};/)?.[0] ?? null;
const corte = (t) => t.match(/const STALL_TIMEOUT_MS = [^;]*;/)?.[0] ?? null;
comprobar('8 MOTIVO_MEDIA con el mismo texto', !!motivo(textoHoy) && motivo(textoHoy) === motivo(textoBase));
comprobar('8 STALL_TIMEOUT_MS con el mismo texto', !!corte(textoHoy) && corte(textoHoy) === corte(textoBase));

console.log(`preview-pill-t144: ${ok} asserts OK · ${fallos} fallos (de ${ok + fallos})`);
process.exit(fallos ? 1 : 0);
