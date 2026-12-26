// tests/sesion-y-cortes-t172.test.mjs — un corte de Spotify no te echa ni te deja esperando (tanda 172)
//
// POR QUÉ ESTA SUITE EXISTE: hasta v=405 `getValidToken()` borraba los tokens ante CUALQUIER fallo al renovar (la red, un 503), un
// pedido que no contestaba esperaba para siempre, y con `/me` caído el historial quedaba oculto aunque la sesión ya estuviera
// confirmada.
//
// Módulos REALES: `auth.js`, `api.js`, `features/history-data.js`, `util/sesion-confirmada.js`. La red, IndexedDB, los candados y el
// RELOJ, de mentira: `correr()` salta de temporizador en temporizador. Todo INVENTADO. `T172_RAIZ=<copia>` la corre contra otra versión.

import { register } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const RAIZ = process.env.T172_RAIZ ? resolve(process.env.T172_RAIZ) : resolve(import.meta.dirname, '..');
const SRC = join(RAIZ, 'src/js');
const url = (p) => pathToFileURL(join(SRC, p)).href;
const J = JSON.stringify;
let pasaron = 0, fallaron = 0;
const ok = (c, n) => { if (c) { pasaron++; console.log(`  ✓ ${n}`); } else { fallaron++; console.log(`  ✗ ${n}`); } };
const eq = (a, b, n) => ok(J(a) === J(b), J(a) === J(b) ? n : `${n}: esperaba ${J(b)}, dio ${J(a)}`);

// ── El reloj, el navegador y la red, de mentira ─────────────────────────────
let ahora = 1_800_000_000_000;
let timers = [], nTimer = 0;
Date.now = () => ahora;
globalThis.setTimeout = (fn, ms = 0, ...a) => { timers.push({ id: ++nTimer, en: ahora + ms, fn: () => fn(...a) }); return nTimer; };
globalThis.clearTimeout = (id) => { timers = timers.filter((t) => t.id !== id); };
AbortSignal.timeout = (ms) => { const c = new AbortController(); setTimeout(() => c.abort(new DOMException('tope', 'TimeoutError')), ms); return c.signal; };
const vaciar = async () => { for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r)); };
/** Corre la promesa y adelanta el reloj hasta que termine. `{ valor }`, `{ error }` o `{ colgada: true }`, y `ms` de reloj. */
async function correr(p, limite = 300_000) {
  const t0 = ahora; let r = null;
  p.then((valor) => { r = { valor }; }, (error) => { r = { error }; });
  for (;;) {
    await vaciar();
    if (r) return { ...r, ms: ahora - t0 };
    const t = timers.sort((a, b) => a.en - b.en || a.id - b.id)[0];
    if (!t || t.en - t0 > limite) return { colgada: true, ms: ahora - t0 };
    timers.shift(); ahora = Math.max(ahora, t.en); t.fn();
  }
}
const ls = new Map();
globalThis.localStorage = { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
let recargas = 0;
globalThis.window = globalThis;
globalThis.location = { hash: '#x', search: '', hostname: 'localhost', protocol: 'http:', host: 'localhost', pathname: '/callback.html', reload: () => { recargas++; } };
let cola = Promise.resolve();
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: (_n, fn) => { const p = cola.then(fn); cola = p.catch(() => {}); return p; } } } });
const avisos = [];
console.warn = (...a) => avisos.push(a.map((x) => x?.message || String(x)).join(' '));
console.error = () => {};
console.info = () => {};

let pedidos = [], red = () => new TypeError('t172: sin declarar');
const res = (status, cuerpo = {}) => new Response(status === 204 ? null : typeof cuerpo === 'string' ? cuerpo : J(cuerpo), { status });
const COLGADO = 'colgado';
globalThis.fetch = (u, o = {}) => new Promise((resolver, rechazar) => {
  const p = { url: String(u), metodo: o.method || 'GET', cuerpo: o.body ? String(o.body) : '', signal: o.signal };
  pedidos.push(p);
  o.signal?.addEventListener('abort', () => rechazar(o.signal.reason));
  if (o.signal?.aborted) return rechazar(o.signal.reason);
  Promise.resolve(red(p, pedidos.length)).then((r) => { if (r instanceof Error) rechazar(r); else if (r !== COLGADO) resolver(r); }, rechazar);
});
const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const T = 'sp_access_token', R = 'sp_refresh_token', V = 'sp_token_expiry';
function sesion({ vencida = true, uid = 'cuenta-a' } = {}) {
  ls.clear(); pedidos = []; avisos.length = 0; recargas = 0; timers = []; cola = Promise.resolve(); globalThis.location.hash = '#x';
  ls.set(T, 'viejo'); ls.set(R, 'r1'); ls.set(V, String(ahora + (vencida ? -1 : 3_600_000)));
  ls.set('fonoteca_last_user_id', uid);
}
const NUEVO = { access_token: 'nuevo', refresh_token: 'r2', expires_in: 3600 };
const CADUCADA = () => res(400, { error: 'invalid_grant', error_description: 'Refresh token revoked' });
const tokens = () => [ls.get(T) ?? null, ls.get(R) ?? null];

// ── 1 · Renovar ─────────────────────────────────────────────────────────────
console.log('\n[1] renovar: lo pasajero no borra nada');
const auth = await import(url('auth.js'));
const TEXTO = 'No se ha podido renovar la sesión con Spotify. Revisa tu conexión y vuelve a intentarlo.';
for (const [que, falla, veces, causa] of [
  ['red cortada', () => new TypeError('Failed to fetch'), 3, 'red'],
  ['503', () => res(503, 'mal'), 3, 'servidor'],
  ['429', () => res(429), 3, 'limite'],
  ['200 sin token', () => res(200, '<html>'), 3, 'servidor'],
  ['400 que no es invalid_grant', () => res(400, { error: 'invalid_client' }), 1, 'servidor'],
  ['tope', () => COLGADO, 1, 'tope'],
]) {
  sesion(); red = falla;
  const r = await correr(auth.getValidToken());
  eq([tokens(), recargas], [['viejo', 'r1'], 0], `${que}: los tokens siguen y no recarga`);
  eq([r.error?.message, r.error?.pasajero, r.error?.causa, pedidos.length], [TEXTO, true, causa, veces], `${que}: el error marcado, en castellano, y ${veces} pedido(s)`);
  if (que === 'tope') eq(r.ms, 10_000, 'el tope, a los 10 s');
  if (que === '503') { eq(r.ms, 4000, 'esperas de 1 y 3 s'); ok(avisos.some((a) => /503 mal/.test(a)), 'el crudo, a la consola'); }
}
sesion(); red = (_p, n) => (n === 1 ? new TypeError('Failed to fetch') : res(200, NUEVO));
let r = await correr(auth.getValidToken());
eq([r.valor, tokens(), pedidos.length], ['nuevo', ['nuevo', 'r2'], 2], 'falla una vez y a la segunda sigue');

console.log('\n[2] la sesión de verdad caducada sí va al login');
sesion(); red = CADUCADA; ls.set('sp_sesion', 's'); ls.set('sp_sesion_confirmada', '{}'); ls.set('ajena', '1');
r = await correr(auth.getValidToken());
eq([tokens(), recargas, r.error?.sesionMuerta, pedidos.length], [[null, null], 1, true, 1], 'invalid_grant: borra, recarga, y un solo pedido');
eq([ls.has('sp_sesion'), ls.has('sp_sesion_confirmada'), ls.get('ajena')], [false, false, '1'], 'y se lleva la confirmación, nada más');
sesion(); ls.delete(R);
r = await correr(auth.getValidToken());
eq([tokens(), recargas, pedidos.length], [[null, null], 1, 0], 'sin refresh token: al login, sin pedir nada');

console.log('\n[3] dos pestañas');
const auth2 = await import(url('auth.js') + '?pestana=2');
sesion(); red = async () => { await espera(500); return res(200, NUEVO); };
r = await correr(Promise.all([auth.getValidToken(), auth2.getValidToken()]));
eq([r.valor, pedidos.length], [['nuevo', 'nuevo'], 1], 'las dos con el token vencido: 1 pedido');
sesion({ vencida: false }); red = async () => { await espera(500); return res(200, NUEVO); };
r = await correr(Promise.all([auth.refreshAccessToken('viejo'), auth2.refreshAccessToken('viejo')]));
eq(pedidos.length, 1, 'las dos con un 401 y el mismo token: 1 pedido');
sesion(); red = (p) => { if (/refresh_token=r1/.test(p.cuerpo)) { ls.set(R, 'r9'); return CADUCADA(); } return res(200, NUEVO); };
r = await correr(auth.getValidToken());
eq([r.valor, recargas, pedidos.length], ['nuevo', 0, 2], 'invalid_grant con el refresh ya cambiado por otra: vuelve a empezar con el nuevo');
sesion(); let k = 1; red = () => { ls.set(R, `r${++k}`); return CADUCADA(); };
r = await correr(auth.getValidToken());
eq([recargas, pedidos.length, !!ls.get(R)], [0, 3, true], 'y vuelve a empezar dos veces como mucho, sin borrar');
sesion(); red = async () => { await espera(500); for (const x of [T, R, V]) ls.delete(x); return res(200, NUEVO); };
r = await correr(auth.getValidToken());
eq([tokens(), !!r.error], [[null, null], true], '🔴 cerrar sesión con la renovación en vuelo no la revive');
{
  const nav = globalThis.navigator;
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} });
  sesion(); red = () => res(200, NUEVO);
  eq((await correr(auth.getValidToken())).valor, 'nuevo', 'sin `navigator.locks` también renueva');
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: nav });
}

// ── 4 · La sesión confirmada ────────────────────────────────────────────────
console.log('\n[4] la confirmada');
const S = existsSync(join(SRC, 'util/sesion-confirmada.js')) ? await import(url('util/sesion-confirmada.js')) : null;
ok(!!S, 'el módulo está');
const entrar = async () => { globalThis.location.search = '?code=c'; ls.set('sp_code_verifier', 'v'); red = () => res(200, NUEVO); await correr(auth.handleCallback()); };
if (S) {
  for (const [ses, id, da] of [['s1', 'cuenta-a', 'cuenta-a'], ['s0', 'cuenta-a', null], ['s1', 'cuenta-b', null], ['s0', 'cuenta-b', null]]) {
    sesion(); ls.set('sp_sesion', 's1'); ls.set('sp_sesion_confirmada', J({ id, sesion: ses }));
    eq(S.identidadConfirmada(), da, `sesión ${ses === 's1' ? 'de ahora' : 'de antes'}, id ${id === 'cuenta-a' ? 'el último' : 'otro'} → ${da}`);
  }
  sesion(); ls.set('sp_sesion_confirmada', '{roto');
  eq(S.identidadConfirmada(), null, 'ilegible → null');
  sesion();
  eq([S.confirmarIdentidad('cuenta-a', S.sesionActual()), S.identidadConfirmada()], [true, 'cuenta-a'], 'quien entró antes de esta tanda (sin `sp_sesion`) se confirma con el primer `/me`');
  await entrar();
  const s1 = S.sesionActual();
  eq([s1.length, S.identidadConfirmada()], [32, null], 'una entrada nueva escribe un valor nuevo y la invalida');
  await entrar();
  ok(S.sesionActual() !== s1, 'otro por cada entrada');
  eq([S.confirmarIdentidad('cuenta-a', s1), S.identidadConfirmada()], [false, null], '🔴 un `/me` de la entrada anterior que llega tarde no la escribe');
  for (const que of ['logout', 'entrarConOtraCuenta']) {
    sesion(); ls.set('sp_sesion', 's1'); S.confirmarIdentidad('cuenta-a', 's1');
    await correr(Promise.resolve(auth[que]()));
    eq([ls.has('sp_sesion'), ls.has('sp_sesion_confirmada')], [false, false], `${que}() borra las dos`);
  }
}
const { CENSO, contieneSecreto } = await import(url('util/copia-completa.js'));
eq(['sp_sesion', 'sp_sesion_confirmada'].map((c) => CENSO.filter((x) => x.clave === c).map((x) => [x.clase, x.entra])), [[[4, false]], [[4, false]]], 'en el CENSO, clase 4, y no entran');
eq(contieneSecreto('la copia trae cuenta-a', { sp_sesion_confirmada: 'cuenta-a' }), [], 'y no cuentan como secreto');

// ── 5 · api.js e history-data.js ────────────────────────────────────────────
// Una copia fresca por caso: las dos recuerdan cosas de la carga. `history-data.js` pide `api.js` pelado, que se dobla.
const copias = (p) => Array.from({ length: 30 }, (_, i) => `${p}?c=${i}`);
register('./dobles/loader-t110.mjs', import.meta.url, { data: { reales: [...copias('/js/api.js'), ...copias('features/history-data.js'), '/js/auth.js', '/js/storage.js', 'util/sesion-confirmada.js', 'util/nube.js', 'util/likes-de-otro.js', 'history-keys.js'] } });
const dueno = readFileSync(join(SRC, 'features/history-data.js'), 'utf8').match(/HISTORY_OWNER_ID = '([^']+)'/)[1];
globalThis.__T110 = { valores: { CENSO: [], contadorCuota: { peticion() {}, cortada() {}, pausa() {} } }, stubs: { cuotaDeEndpoint: () => null } };
let nCopia = 0;
const nuevaApi = () => import(url('api.js') + `?c=${nCopia++}`);

console.log('\n[5] el tope de `spotifyFetch`: solo en GET');
sesion({ vencida: false });
let api = await nuevaApi();
red = () => COLGADO;
r = await correr(api.spotifyFetch('/me/playlists'));
eq([r.error?.message, r.error?.causa, pedidos.length, r.ms], ['Spotify no contesta. Vuelve a intentarlo en un rato.', 'tope', 2, 40_000], 'colgado: 20 s, un reintento, y lo dice');
pedidos = []; red = (_p, n) => (n === 1 ? COLGADO : res(200, { bien: 1 }));
eq((await correr(api.spotifyFetch('/x'))).valor, { bien: 1 }, 'si el reintento contesta, sigue');
pedidos = []; red = () => ({ ok: true, status: 200, headers: new Headers(), text: () => new Promise((_, no) => pedidos.at(-1).signal?.addEventListener('abort', () => no(pedidos.at(-1).signal.reason))) });
r = await correr(api.spotifyFetch('/x'));
eq([r.error?.causa, pedidos.length], ['tope', 2], 'cubre también el cuerpo');
for (const metodo of ['POST', 'PUT', 'DELETE']) {
  pedidos = []; red = async () => { await espera(40_000); return res(200, { id: 'n' }); };
  r = await correr(api.spotifyFetch('/me/playlists', { method: metodo, body: '{}' }));
  eq([r.valor, pedidos.length, r.ms, !!pedidos[0].signal], [{ id: 'n' }, 1, 40_000, false], `🔴 un ${metodo} que tarda 40 s termina bien y sale una sola vez`);
}
pedidos = []; red = () => COLGADO;
const ctrl = new AbortController();
setTimeout(() => ctrl.abort(), 3000);
r = await correr(api.spotifyFetch('/x', { signal: ctrl.signal, _maxRetries: 0 }));
eq([r.ms, !!r.error, r.error?.causa === 'tope'], [3000, true, false], 'el aborto del llamador corta al momento y no se confunde con el tope');

console.log('\n[6] 🔴 el candado del historial');
const STATS = { version: 1, years: [{ year: 2020 }] };
globalThis.__T110.stubs['idb.js:idbGetCached'] = async (c) => (/stats/.test(c) ? STATS : null);
const caso = async ({ me, confirmada, degradado = false, uid = dueno, antes }) => {
  sesion({ vencida: false, uid }); ls.set('sp_sesion', 's1');
  if (confirmada) ls.set('sp_sesion_confirmada', J({ id: uid, sesion: 's1' }));
  await antes?.();
  pedidos = [];
  red = me;
  const c = nCopia;
  api = await nuevaApi();
  if (degradado) api.marcarArranqueDegradado?.(true);
  globalThis.__T110.stubs['api.js:getCurrentUserId'] = api.getCurrentUserId;
  const h = await import(url('features/history-data.js') + `?c=${c}`);
  const dueño = await correr(h.isOwner());
  const datos = await correr(h.loadHistoryStats());
  return { api, dueño: dueño.valor, datos: !!datos.valor, ms: dueño.ms + datos.ms, pedidos: pedidos.length };
};
const NO = [false, false], SI = [true, true];
const dos = (x) => [x.dueño, x.datos];
const M503 = () => res(503), M403 = () => res(403, { error: { message: 'x' } }), MRED = () => new TypeError('Failed to fetch');
eq(dos(await caso({ me: M503, confirmada: true })), SI, '503 con la sesión confirmada: se ve');
eq(dos(await caso({ me: MRED, confirmada: true })), SI, 'sin red, confirmada: se ve');
eq(dos(await caso({ me: () => COLGADO, confirmada: true })), SI, 'colgado, confirmada: se ve');
eq(dos(await caso({ me: M503, confirmada: false })), NO, '503 sin confirmar: oculto');
eq(dos(await caso({ me: M403, confirmada: true })), NO, '403, aunque estuviera confirmada: oculto');
eq(dos(await caso({ me: () => res(401), confirmada: true })), NO, '401: oculto');
eq(dos(await caso({ me: M503, confirmada: true, antes: entrar })), NO, 'otra persona entró por callback.html y `/me` da 503: oculto');
let x = await caso({ me: M503, confirmada: true, degradado: true });
eq([dos(x), x.pedidos, x.ms], [SI, 0, 0], 'si el arranque ya fue degradado, 0 pedidos y 0 espera');
x = await caso({ me: M503, confirmada: true, degradado: true, antes: entrar });
eq(dos(x), NO, 'degradado y con otra entrada: oculto');
x = await caso({ me: (p, n) => (n <= 6 ? res(503) : res(200, { id: dueno })), confirmada: true });
pedidos = []; red = () => res(200, { id: dueno });
await correr(x.api.getCurrentUserId()); await correr(x.api.getCurrentUserId());
ok(pedidos.length <= 1, 'lo confirmado no se memoiza y lo de `/me` sí');
if (S) {
  await caso({ me: () => res(200, { id: dueno }), confirmada: false });
  eq(S.identidadConfirmada(), dueno, '`getCurrentUserId()` confirma cuando `/me` contesta');
  await caso({ me: () => { ls.set('sp_sesion', 's2'); return res(200, { id: dueno }); }, confirmada: false });
  eq(S.identidadConfirmada(), null, 'y no, si entró otro mientras contestaba');
}

console.log(`\n${pasaron} asserts OK · ${fallaron} fallaron`);
process.exit(fallaron ? 1 : 0);
