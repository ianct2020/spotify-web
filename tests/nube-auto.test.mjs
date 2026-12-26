// tests/nube-auto.test.mjs — la nube que se guarda sola y se trae desde otro navegador (tanda 157)
//
// POR QUÉ ESTA SUITE EXISTE: el Worker guarda las 5 copias más nuevas y borra el resto. Un navegador vacío que guardara solo
// todos los días borraría en cinco días las copias buenas, que son el único respaldo del usuario. Acá corren los módulos REALES
// (`util/nube-auto.js`, `api/nube-auto.js`, `api/nube.js`, `api.js`) contra el Worker REAL (`worker/index.js`) sobre un KV
// doblado, con varios navegadores de mentira y un reloj que se adelanta.
//
//   node tests/nube-auto.test.mjs                    esta copia
//   RAIZ_T157=<carpeta> node tests/nube-auto.test.mjs   otra (contra 92a58a7, rojo)
//
// El detalle por día (tanda 164) solo se reemplaza en la cuenta del owner, y la app memoiza quién es: ese caso corre en OTRO
// proceso de este mismo archivo (`T164_OWNER=1`), con el id leído del fuente. Con «usuario-a» iría por la rama de los amigos.
//
// 🔴 Todo INVENTADO.

import { createHash } from 'node:crypto';
import { register } from 'node:module';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = process.env.RAIZ_T157 ? resolve(process.env.RAIZ_T157) : REPO;
const u = (p) => pathToFileURL(join(RAIZ, p)).href;
const fuente = (p) => (existsSync(join(RAIZ, p)) ? readFileSync(join(RAIZ, p), 'utf8') : '');
register('./dobles/loader-copia.mjs', pathToFileURL(import.meta.filename));
// El control de la simulación (T170): la misma, con `sinLoQuitado()` devolviendo la copia entera.
if (process.env.T170_CONTROL === '1') {
  register(`data:text/javascript,${encodeURIComponent(`export async function load(url, ctx, next) {
    const r = await next(url, ctx);
    if (!url.endsWith('/util/nube-sombra.js')) return r;
    return { ...r, source: String(r.source).replace('export function sinLoQuitado(copia, quitados, censo = CENSO) {', '$& return { copia, n: 0 };') };
  }`)}`);
}

const decir = console.log.bind(console);
let pasaron = 0, fallaron = 0;
function ok(cond, nombre) {
  if (cond) { pasaron++; decir(`  ✓ ${nombre}`); } else { fallaron++; decir(`  ✗ ${nombre}`); }
}
const igual = (a, b, nombre) => ok(JSON.stringify(a) === JSON.stringify(b), `${nombre}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (vino ${JSON.stringify(a)}, se esperaba ${JSON.stringify(b)})`}`);
const fin = () => { decir(`\n${pasaron} asserts OK · ${fallaron} fallaron`); process.exit(fallaron ? 1 : 0); };

const COMO_OWNER = process.env.T164_OWNER === '1';

// ── 8. Lo estático (primero: es lo que se puede mirar también en la versión de antes) ───────────────────────────────
if (!COMO_OWNER && !process.env.T170_SIM) {
  decir('· lo estático');
  const base = (p) => execFileSync('git', ['-C', REPO, 'show', `92a58a7:${p}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
  // T169 (v=403): api.js suma SOLO `anadirLikePorId()` (la L del preview) y el parámetro `epoca` de `addToLikesCache()`. Se fija por su sha256;
  // hasta v=402 era el de 92a58a7.
  // T172 (v=406): api.js suma el tope de 20 s de cada GET, la marca `pasajero` en sus errores y la identidad ya confirmada en `getCurrentUserId()`.
  ok(createHash('sha256').update(fuente('src/js/api.js')).digest('hex') === 'ab771f599b7b417e78b46c997414df3fbbf00fc0582c9f9c757d56fec5f9fdea', 'src/js/api.js, el sha256 de T172');
  for (const p of ['worker/index.js', 'worker/LEEME.md']) ok(fuente(p) === base(p), `${p}, byte a byte como en 92a58a7`);
  const C = await import(u('src/js/util/copia-completa.js'));
  const fila = C.CENSO.filter((c) => c.clave === 'fonoteca_nube_base_v1');
  ok(fila.length === 1 && fila[0].donde === 'ls' && fila[0].clase === 4 && fila[0].entra === false && fila[0].porUsuario === 'pref', 'la base está en el CENSO, clase 4, por usuario, y no entra');
  const app = fuente('src/js/app.js');
  // T172 (v=406): suma un tercero, cuando Spotify vuelve después de abrir en modo degradado. Hasta v=405 esa carga no guardaba nunca.
  ok((app.match(/showApp\(profile\);\s*arrancarNube\(profile\.id\);/g) || []).length === 2 && (app.match(/arrancarNube\(/g) || []).length === 4, 'app.js arranca el ciclo en los dos caminos con `/me` contestado');
  ok(/mostrarBannerDegradado\(causa, async \(profile, entrada\) => \{[\s\S]{0,900}confirmarIdentidad\(profile\.id, entrada\);[\s\S]{0,600}arrancarNube\(profile\.id\);/.test(app), 'y al volver Spotify, con la identidad ya confirmada');
  ok(/showApp\(deEmergencia\);(?![\s\S]{0,700}arrancarNube)/.test(app.slice(0, app.indexOf('return;', app.indexOf('showApp(deEmergencia)')))) && !/^import[^\n]*nube-auto/m.test(app), 'el modo degradado no lo arranca, y el módulo se carga recién ahí (`import()`)');
  const todos = ['features/calendario.js', 'features/lluvia.js', 'features/import-history.js'].map((f) => fuente(`src/js/${f}`));
  ok(!todos.some((t) => /nunca sale de tu ordenador|no viaja a ninguna parte/.test(t)), 'ningún texto dice que el detalle por día no sale del navegador');
  ok(todos.every((t) => t.includes('«Exportar todo» y «Nube…»')), 'los tres dicen en qué copias sale');
  ok(!/fonoteca_nube_base_v1|NUBE_BASE_KEY/.test(fuente('src/js/auth.js')), '«Cerrar sesión» no nombra la base: no la borra');
}
const hayModulos = existsSync(join(RAIZ, 'src/js/util/nube-auto.js')) && existsSync(join(RAIZ, 'src/js/api/nube-auto.js'));
ok(hayModulos, 'existen util/nube-auto.js y api/nube-auto.js');
if (!hayModulos) fin();

// ── El reloj, que se adelanta ───────────────────────────────────────────────────────────────────────────────────────
const Fecha = Date, HORA = 3600000, DIA = 24 * HORA;
let corrido = 0;
globalThis.Date = class extends Fecha {
  constructor(...a) { if (a.length) super(...a); else super(Fecha.now() + corrido); }
  static now() { return Fecha.now() + corrido; }
};
const pasar = (ms) => { corrido += ms; };

// ── Los navegadores: cada uno con su `localStorage` y su IndexedDB; `usar(n)` pone el de turno ──────────────────────
class KvContado extends Map { lecturas = 0; get(k) { this.lecturas++; return super.get(k); } keys() { this.lecturas++; return super.keys(); } }
let nav = null;
globalThis.localStorage = {
  getItem: (k) => (nav.ls.has(k) ? nav.ls.get(k) : null),
  setItem: (k, v) => { nav.escriturasLs.push(k); nav.ls.set(k, String(v)); },
  removeItem: (k) => { nav.ls.delete(k); },
  key: (i) => [...nav.ls.keys()][i] ?? null,
  get length() { return nav.ls.size; },
};
globalThis.window ??= globalThis;
// La franja de «se ha traído lo que faltaba» (T170, `ui/aviso-copia.js`): un DOM de juguete que anota su texto. La recarga la quita.
let franjas = [];
globalThis.document ??= {
  getElementById: (id) => (id === 'aviso-copia' && franjas.length ? {} : null),
  createElement: () => ({ setAttribute() {}, querySelector: () => ({}), innerHTML: '' }),
  body: { appendChild: (e) => { franjas.push(e.innerHTML.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()); }, classList: { add() {} } },
};
globalThis.__DOBLE = { toasts: [] };
const avisos = [];
console.warn = (...a) => avisos.push(a.map((x) => String(x?.message ?? x)).join(' '));
console.error = () => {};

const UID = COMO_OWNER ? fuente('src/js/features/history-data.js').match(/const HISTORY_OWNER_ID = '([^']+)';/)[1] : 'usuario-a';
const DB = await import(pathToFileURL(join(REPO, 'tests/banco/nube-datos.mjs')).href);
const { sembrarPerfil } = await import(pathToFileURL(join(REPO, 'tests/banco/copia-completa-datos.mjs')).href);
const C = await import(u('src/js/util/copia-completa.js'));
const P = await import(u('src/js/util/nube-auto.js'));
const api = await import(u('src/js/api.js'));
const nube = await import(u('src/js/api/nube.js'));
const W = (await import(u('worker/index.js'))).default;
const URL_W = DB.DIRECCION, BASE = `fonoteca_nube_base_v1__${UID}`, LIKES = 'all_liked_tracks';

function navegador({ lleno = false } = {}) {
  const n = { ls: new Map(), escriturasLs: [], idb: { kv: new KvContado(), escrituras: [], fallar: new Set() }, m: null };
  n.ls.set('fonoteca_last_user_id', UID);
  if (lleno) {
    const { idbPares, lsPares } = sembrarPerfil({ C, uid: UID, otro: 'usuario-b' });
    for (const [k, v] of lsPares) if (!k.startsWith('fonoteca_nube_')) n.ls.set(k, v);
    for (const [k, v] of idbPares) n.idb.kv.set(k, v);
    // La siembra le pone a la base de discografías una forma inventada, y el import (con razón) no la deja entrar.
    n.idb.kv.set('discover_disco_base_v1_muestra', { value: { fuente: 'nativo', cortada: false, items: [{ id: 'r'.repeat(22), name: 'Lanzamiento inventado', album_type: 'album', release_date: '2020-01-01', total_tracks: 9, images: [], artists: [] }], reciente: 1 }, storedAt: 1, expiry: null });
  }
  return n;
}
function usar(n) { nav = n; globalThis.__IDB_COPIA = n.idb; nav.ls.set('sp_access_token', 'tok-inventado-de-spotify'); nav.ls.set('sp_token_expiry', String(Date.now() + HORA)); }
let nCarga = 0;
/** Una carga de la página en ese navegador: el estado del módulo empieza de cero. */
async function cargar(n) { usar(n); n.m = await import(`${u('src/js/api/nube-auto.js')}?carga=${++nCarga}`); globalThis.__DOBLE.toasts = []; franjas = []; return n.m; }

// ── La red: el Worker REAL y el `/me` ───────────────────────────────────────────────────────────────────────────────
let env = null, enWorker = false, romper = null;
const red = [];
const nuevaNube = (opciones) => { env = { COPIAS: DB.crearKV(opciones), FIRMA: DB.FIRMA, PERMITIDOS: `${UID},usuario-b`, ORIGENES: DB.ORIGENES_FIJOS }; red.length = 0; romper = null; };
globalThis.fetch = async (entrada, o = {}) => {
  const url = new URL(typeof entrada === 'string' ? entrada : entrada.url);
  const metodo = (o.method || 'GET').toUpperCase();
  if (url.host === 'api.spotify.com') {
    red.push(`${enWorker ? 'worker→' : ''}spotify ${metodo} ${url.pathname}`);
    return new Response(JSON.stringify({ id: UID }), { status: 200, headers: { 'content-type': 'application/json' } });
  }
  if (url.origin !== URL_W) { red.push(`AFUERA ${url.href}`); return new Response('{}', { status: 599 }); }
  const ruta = url.pathname.startsWith('/copias/') ? '/copias/x' : url.pathname;
  red.push(`${metodo} ${ruta}`);
  const roto = romper?.(metodo, ruta);
  if (roto) return roto;
  const body = o.body ? await new Response(o.body).arrayBuffer() : null;
  enWorker = true;
  try {
    const r = await DB.atender(W, env, { url: url.href, method: metodo, headers: [...new Headers(o.headers || {}), ['origin', 'https://ejemplo.github.io']], body });
    return new Response(r.body, { status: r.status, headers: r.headers });
  } finally { enWorker = false; }
};
const contar = async (fn) => { const i = red.length; const r = await fn(); return { r, red: red.slice(i) }; };
const n = (lista, que) => lista.filter((x) => x === que).length;
const tira = async (p) => { try { await p; return null; } catch (e) { return e; } };
const base = (x = nav) => JSON.parse(x.ls.get(BASE) ?? 'null');
const ponerBase = (cambios, x = nav) => x.ls.set(BASE, JSON.stringify({ ...base(x), ...cambios }));
const enNube = async () => {
  const out = [];
  for (const [k, d] of [...env.COPIAS.datos].sort(([a], [b]) => (a < b ? -1 : 1))) out.push([k.split('/').pop(), JSON.parse(await new Response(new Blob([d.bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).text())]);
  return out;
};
const ponerEnNube = async (copia, fecha = new Date().toISOString()) => {
  const b = new Uint8Array(await new Response(new Blob([typeof copia === 'string' ? copia : JSON.stringify(copia)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  env.COPIAS.datos.set(`copia/${UID}/${fecha}`, { bytes: b, metadata: { bytes: b.length, fecha } });
  return fecha;
};
const conectar = () => nube.conectarNube(URL_W);
const ciclo = () => nav.m.cicloDeNube({ uid: UID });
const agregarOculto = (x) => { const k = `discover_ocultos__${UID}`; nav.ls.set(k, JSON.stringify([...JSON.parse(nav.ls.get(k) || '[]'), x])); };
const ocultos = (ls) => JSON.parse(ls || '[]');
const likes = () => nav.idb.kv.get(LIKES)?.value || [];
const ponerLikes = (items) => { if (items.length) nav.idb.kv.set(LIKES, { value: items, storedAt: 1, expiry: null }); else nav.idb.kv.delete(LIKES); };
/** «Traer», con el import REAL y sin la pantalla: `cancelar`, o `romperPlan` para que salga a medias. */
async function traer({ cancelar = false, alConfirmar = null } = {}) {
  let nota = null, r = null, aviso = null;
  await nav.m.traerUltimaCopia(async (texto, op) => {
    nota = op.nota;
    const { plan } = await api.importarCopiaCompleta(texto);
    if (plan.rechazo || cancelar) return;
    alConfirmar?.();
    r = await api.aplicarPlan(plan);
    if (r.ok) aviso = await op.alAplicar();
  });
  return { nota, r, aviso };
}
/** Un navegador lleno, conectado y unido: guardó la primera con el botón. */
async function unido() { const x = navegador({ lleno: true }); await cargar(x); await conectar(); await x.m.guardarEnNube(); return x; }

// ── 9. 🔴 El detalle por día nuevo, con dos navegadores (tanda 164). En su propio proceso: ver la cabecera ───────────
if (COMO_OWNER) {
  const DETALLE = `local_${UID}_history_days`;
  const detalle = (cargado, hasta) => ({ value: { version: 1, generated_at: cargado, temas: [], dias: { '2026-01-02': { min: 1 }, [hasta]: { min: 2 } } }, storedAt: 1, expiry: null });
  const VIEJO = detalle('2026-10-24T20:00:00.000Z', '2026-10-22'), NUEVO = detalle('2027-01-15T20:00:00.000Z', '2027-01-09');
  const cargadoEn = (x) => x.idb.kv.get(DETALLE)?.value.generated_at;
  nuevaNube();
  const a = navegador({ lleno: true }), b = navegador({ lleno: true });
  for (const x of [a, b]) { x.idb.kv.set(DETALLE, structuredClone(VIEJO)); await cargar(x); await conectar(); await x.m.guardarEnNube(); pasar(1000); }
  ok(!!base(a) && !!base(b), 'A y B, unidos, los dos con el detalle viejo');
  pasar(21 * HORA); await cargar(a);
  a.idb.kv.set(DETALLE, structuredClone(NUEVO));
  igual(await ciclo(), 'guardada', 'A carga el nuevo y su copia se guarda sola');
  const deA = (await enNube()).at(-1)[0];
  // T170: hasta v=403, B no guardaba nada en esos cinco días hasta que se trajera a mano. Ahora lo trae el primero.
  const hizo = [], tiene = [];
  for (let dia = 1; dia <= 5; dia++) {
    pasar(DIA); await cargar(b); agregarOculto(`b día ${dia}`);
    hizo.push(await ciclo()); tiene.push(cargadoEn(b));
  }
  igual([[...new Set(hizo)], [...new Set(tiene)]], [['guardada'], [NUEVO.value.generated_at]], '🔴 B, con el viejo: el primer día trae el nuevo solo, y guarda los cinco');
  igual((await enNube()).filter(([f, c]) => f >= deA && c.navegador.idb[DETALLE]?.value.generated_at !== NUEVO.value.generated_at).length, 0, '🔴 y ninguna copia suya lleva el viejo');
  // Uno sin unir, con el viejo: el botón sigue sin dejar, y dice qué falta.
  const c0 = navegador({ lleno: true });
  c0.idb.kv.set(DETALLE, structuredClone(VIEJO)); c0.ls.set(`discover_ocultos__${UID}`, b.ls.get(`discover_ocultos__${UID}`));
  await cargar(c0); await conectar();
  const e = await tira(c0.m.guardarEnNube());
  ok(e?.codigo === 'falta-traer' && /^La copia del .+ trae un detalle por día más nuevo\. Tráela primero y después ya podrás guardar\.$/.test(e.texto), `y con el botón dice qué falta («${e?.texto}»)`);
  const t = await traer();
  igual([t.r?.ok, cargadoEn(c0)], [true, NUEVO.value.generated_at], '🔴 trae la copia y queda con el nuevo');
  ok(ocultos(b.ls.get(`discover_ocultos__${UID}`)).includes('b día 5'), 'sin perder lo suyo');
  pasar(21 * HORA); await cargar(b); agregarOculto('b después');
  igual(await ciclo(), 'guardada', 'y B vuelve a guardarse solo');
  const despues = (await enNube()).filter(([f]) => f >= deA);
  const conViejo = despues.filter(([, c]) => c.navegador.idb[DETALLE]?.value.generated_at !== NUEVO.value.generated_at).length;
  igual([despues.length >= 2, conViejo], [true, 0], `🔴 en ninguna copia desde la de A está el viejo (${despues.length} copias)`);
  // Al revés: la copia tiene el viejo y este navegador el nuevo. La contiene, y guarda el suyo.
  const copiaVieja = JSON.parse(JSON.stringify((await enNube()).at(-1)[1]));
  copiaVieja.navegador.idb[DETALLE] = VIEJO;
  pasar(1000); await ponerEnNube(copiaVieja); pasar(1000);
  const c = await contar(() => tira(b.m.guardarEnNube()));
  ok(n(c.red, 'PUT /copias') === 1 && cargadoEn(b) === NUEVO.value.generated_at, 'una copia con uno más viejo no frena ni pisa');
  ok(!red.some((x) => x.startsWith('AFUERA')), 'nada fuera del Worker y de `/me`');
  fin();
}
// ── 10. 🔴 La simulación (tanda 170): tres navegadores, pasos al azar con semilla fija. Es la que decide ─────────────
// En su propio proceso (`T170_SIM=<semillas>`), para que el reloj y la nube no se mezclen con lo demás. `T170_PASOS`, cuántos;
// `T170_ATRASADA=1`, 4 de cada 10 `GET /copias` no traen la última; `T170_CONTROL=1`, sin la regla de lo quitado (tiene que dar ROJO).
if (process.env.T170_SIM) {
  const PASOS = Number(process.env.T170_PASOS || 400), ATRASADA = process.env.T170_ATRASADA === '1';
  const LISTAS = ['discover_ocultos', 'discover_escuchados', 'genre_hidden_tags', 'listened_dupes_dismissed'].map((k) => `${k}__${UID}`);
  const MAPA = `billboard_playlists_v1__${UID}`;
  const total = { vueltas: 0, volvio: 0, falta: 0, enNube: 0, idb: 0, trajo: 0, puts: 0, fallos: {} };
  for (const semilla of process.env.T170_SIM.split(',').map(Number)) {
    let x = semilla >>> 0;
    const azar = () => { x = (x + 0x6D2B79F5) | 0; let t = Math.imul(x ^ (x >>> 15), 1 | x); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const uno = (l) => l[Math.floor(azar() * l.length)];
    nuevaNube();
    const a = await unido();
    const b = navegador(), c = navegador();
    for (const y of [b, c]) { pasar(HORA); await cargar(y); await conectar(); await traer(); }
    const navs = [a, b, c];
    let calma = false;
    const deLaRed = globalThis.fetch;
    globalThis.fetch = async (e, o = {}) => {
      const r = await deLaRed(e, o);
      if (!ATRASADA || calma || (o.method || 'GET') !== 'GET' || !String(e).endsWith('/copias') || azar() >= 0.4) return r;
      return new Response(JSON.stringify((await r.json()).slice(1)), { status: 200, headers: r.headers });
    };
    const leer = (y, k) => { try { const v = JSON.parse(y.ls.get(k) || (k === MAPA ? '{}' : '[]')); return Array.isArray(v) ? v : k === MAPA ? Object.keys(v) : []; } catch { return []; } };
    const poner = (y, k, e) => { if (k === MAPA) y.ls.set(k, JSON.stringify({ ...(Array.isArray(JSON.parse(y.ls.get(k) || '{}')) ? {} : JSON.parse(y.ls.get(k) || '{}')), [e]: 'una' })); else y.ls.set(k, JSON.stringify([...new Set([...leer(y, k), e])])); };
    const sacar = (y, k, e) => {
      const quedan = leer(y, k).filter((z) => z !== e);
      if (!quedan.length && azar() < 0.5) y.ls.delete(k);   // como `listened.js`: la lista vacía se borra entera
      else y.ls.set(k, JSON.stringify(k === MAPA ? Object.fromEntries(quedan.map((z) => [z, 'una'])) : quedan));
    };
    const quitado = new Map(navs.map((y) => [y, new Set()])), algunaVez = new Set(), vivos = new Set();
    for (const k of [...LISTAS, MAPA]) for (const e of leer(a, k)) vivos.add(`${k}\n${e}`);
    // `generos_artista_migrado_v1` no entra, con razón: la siembra trae el blob viejo de etiquetas.
    const idbViva = new Set([...a.idb.kv.keys()].filter((k) => C.entradaDe('idb', k)?.entra && !k.includes('usuario-b') && k !== 'generos_artista_migrado_v1'));
    let num = 0;
    const mirar = () => { for (const y of navs) for (const q of quitado.get(y)) { const [k, e] = q.split('\n'); if (leer(y, k).includes(e)) total.volvio++; } };
    const abrir = async (y) => {
      await cargar(y);
      const { r, red: pedidos } = await contar(ciclo);
      total.trajo += n(pedidos, 'GET /copias/x'); total.puts += n(pedidos, 'PUT /copias');
      if (r === 'fallo') { const t = base(y).fallo?.texto.slice(0, 60); total.fallos[t] = (total.fallos[t] || 0) + 1; }
    };
    for (let i = 0; i < PASOS; i++) {
      pasar(azar() * 30 * HORA);
      const y = uno(navs), que = azar();
      usar(y);
      if (que < 0.1) {
        // Lo que solo estaba acá y nunca llegó a la nube se pierde de verdad: esa clave no se cuenta.
        const enLaNube = new Set((await enNube()).flatMap(([, z]) => Object.keys(z.navegador.idb)));
        for (const k of idbViva) if (!enLaNube.has(k) && !navs.some((z) => z !== y && z.idb.kv.has(k))) idbViva.delete(k);
        y.idb.kv.clear();
      }
      else if (que < 0.5) await abrir(y);
      else if (que < 0.6) { await cargar(y); const e = await tira(y.m.guardarEnNube()); if (e && !e.codigo) throw e; } else if (que < 0.8) {
        const k = uno([...LISTAS, MAPA]);
        const vuelve = [...quitado.get(y)];
        const [kk, e] = vuelve.length && azar() < 0.2 ? uno(vuelve).split('\n') : [k, `cosa ${semilla}-${++num}`];
        poner(y, kk, e); quitado.get(y).delete(`${kk}\n${e}`); vivos.add(`${kk}\n${e}`);
        if (y.idb.kv.has(LIKES) && azar() < 0.3) { const z = `mapa_area_v1_sim-${semilla}-${num}`; y.idb.kv.set(z, { value: { id: z }, storedAt: 1, expiry: null }); idbViva.add(z); }
      } else {
        const k = uno([...LISTAS, MAPA]), hay = leer(y, k);
        if (hay.length) { const e = uno(hay); sacar(y, k, e); quitado.get(y).add(`${k}\n${e}`); algunaVez.add(`${k}\n${e}`); }
      }
      total.vueltas++;
      mirar();
    }
    calma = true;
    for (let v = 0; v < 4; v++) for (const y of navs) { pasar(21 * HORA); await abrir(y); mirar(); }
    const ultima = (await enNube()).at(-1)[1].navegador;
    const comoNav = { ls: new Map(Object.entries(ultima.localStorage)) };
    for (const q of vivos) {
      if (algunaVez.has(q)) continue;
      const [k, e] = q.split('\n');
      for (const y of navs) if (!leer(y, k).includes(e)) total.falta++;
      if (!leer(comoNav, k).includes(e)) total.enNube++;
    }
    for (const y of navs) { for (const k of idbViva) if (!y.idb.kv.has(k)) { total.idb++; } if (y.idb.kv.get(LIKES)?.value.length !== 40) total.idb++; }
    globalThis.fetch = deLaRed;
  }
  decir(`  · ${total.vueltas} vueltas · ${total.trajo} copias bajadas · ${total.puts} guardadas solas · fallos ${JSON.stringify(total.fallos)}`);
  igual(total.volvio, 0, '🔴 lo quitado en un navegador nunca vuelve a él');
  igual([total.falta, total.enNube], [0, 0], '🔴 lo que nadie quitó está en los tres y en la última copia');
  igual(total.idb, 0, '🔴 ninguna clave de IndexedDB que entra falta al final');
  ok(total.trajo > 0 && total.puts > 0, 'y hubo qué traer y qué guardar');
  fin();
}
decir('· 🔴 el detalle por día nuevo, con dos navegadores (cuenta del owner, en otro proceso)');
{
  const r = spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, T164_OWNER: '1' }, encoding: 'utf8', timeout: 120000 });
  const lineas = (r.stdout || '').split('\n').filter((l) => /^  [✓✗] /.test(l));
  for (const l of lineas) ok(l.startsWith('  ✓'), l.slice(4));
  ok(lineas.length >= 8 && /asserts OK/.test(r.stdout || ''), `el proceso terminó (${lineas.length} asserts${r.stderr ? `; ${r.stderr.trim().split('\n').at(-1).slice(0, 200)}` : ''})`);
}

// ── 1. Lo puro ──────────────────────────────────────────────────────────────────────────────────────────────────────
decir('· huella, medidas y faltanCosas');
{
  usar(navegador({ lleno: true }));
  const { copia: a } = await api.exportarCopiaCompleta({ ahora: new Date('2026-01-01T00:00:00Z') });
  const { copia: b, texto } = await api.exportarCopiaCompleta({ ahora: new Date('2026-02-02T00:00:00Z') });
  const h = await P.huella(a);
  ok(/^[0-9a-f]{64}$/.test(h) && h === await P.huella(b), 'dos copias seguidas sin cambios, con otra `_exportedAt`: la misma huella');
  ok(h === await P.huella(JSON.parse(texto)), 'la bajada de la nube (el JSON) da la misma huella, binarios incluidos');
  const otra = (f) => { const c = JSON.parse(texto); f(c); return P.huella(c); };
  const reg = C.CENSO.find((c) => c.clase === 'registro' && c.donde === 'ls');
  const claveReg = Object.keys(b.navegador.localStorage).find((k) => k.startsWith(reg.clave));
  ok(!!claveReg && h === await otra((c) => { c.navegador.localStorage[claveReg] = '["otro registro"]'; }), 'un registro distinto no la cambia');
  ok(h !== await otra((c) => { c.navegador.localStorage[`discover_ocultos__${UID}`] = '["x"]'; }), 'una clave cambiada, sí');
  ok(h !== await otra((c) => { c.likes.items.pop(); }), 'un me gusta menos, sí');
  ok(h !== await otra((c) => { const d = c.navegador.idb.mosaico_colores_v1.value.datos; d.base64 = (d.base64[0] === 'A' ? 'B' : 'A') + d.base64.slice(1); }), 'un byte de un binario, sí');

  const m = P.medidas(a);
  ok(m.likes === 40 && m['ls:discover_ocultos'] === 2 && m['idb:discover_disco_base_v1_'] === 1, `medidas: elementos, claves y me gusta (${m.likes}, ${m['ls:discover_ocultos']}, ${m['idb:discover_disco_base_v1_']})`);
  ok(!Object.keys(m).some((k) => C.CENSO.find((c) => `${c.donde}:${c.clave}` === k)?.clase === 'registro'), 'sin los registros');
  const f = (x, y) => P.faltanCosas(x, y).map((z) => z.clave);
  const de1 = C.CENSO.find((c) => c.clase === 1 && c.entra), de2 = C.CENSO.find((c) => c.clase === 2 && c.entra);
  const k1 = `${de1.donde}:${de1.clave}`, k2 = `${de2.donde}:${de2.clave}`;
  igual(f({ [k1]: 20 }, { [k1]: 10 }), [], 'la mitad justa no falta');
  igual(f({ [k1]: 20 }, { [k1]: 9 }), [k1], 'menos de la mitad, sí');
  igual([f({ [k1]: 9 }, {}), f({ [k1]: 10 }, {})], [[], [k1]], 'con 9 elementos no se mira; con 10, sí');
  igual(f({ [k2]: 1 }, {}), [k2], 'una fila de clase 2 que pasa de 1 a 0, sí');
  igual([f({ likes: 40 }, { likes: 19 }), f({ likes: 40 }, { likes: 20 }), f(null, m)], [['likes'], [], []], 'los me gusta, y con `antes` en null, nada');
  // T164: los planes armados a mano llevan `reemplazan`, como los de verdad.
  const claves = { agregan: [], unen: [], reemplazan: [] };
  ok(P.contiene(null) === false && P.contiene({ rechazo: {}, resumen: { claves } }) === false && P.contiene({ resumen: { claves } }) === true, 'contiene(): sin plan o con rechazo, nunca');
  ok(P.contiene({ resumen: { claves: { ...claves, reemplazan: [{}] } } }) === false, 'T164: con un detalle por día más nuevo en la copia, tampoco');
  const T0 = 1_800_000_000_000;
  igual([P.toca({ alDia: T0 }, T0 + 20 * HORA - 1), P.toca({ alDia: T0 }, T0 + 20 * HORA)], [false, true], 'toca(): a las 20 h');
}

// ── 2. La regla ─────────────────────────────────────────────────────────────────────────────────────────────────────
decir('· la regla de guardar');
{
  nuevaNube();
  const a = navegador({ lleno: true });
  await cargar(a); await conectar();
  let c = await contar(() => a.m.guardarEnNube());
  igual(c.red.filter((x) => !x.startsWith('spotify')), ['GET /copias', 'PUT /copias'], 'sin copias: guarda, 1 GET y 1 PUT');
  ok(base().fecha === c.r.fecha && base().url === URL_W && base().fallo === null && base().medidas.likes === 40, 'y la base queda en esa copia');
  pasar(1000); agregarOculto('uno');
  c = await contar(() => a.m.guardarEnNube());
  igual(c.red, ['GET /copias', 'PUT /copias'], 'la más nueva es la de la base: no se baja');
  const listada = base().fecha;
  ponerBase({ fecha: new Date(Date.now() + 5000).toISOString() });
  c = await contar(() => a.m.guardarEnNube());
  igual(c.red, ['GET /copias', 'PUT /copias'], 'la lista atrasada de KV (una anterior a la base): tampoco');

  pasar(10000);
  const { copia } = await api.exportarCopiaCompleta();
  const contenida = await ponerEnNube(copia);
  pasar(1000);
  c = await contar(() => a.m.guardarEnNube());
  ok(n(c.red, 'GET /copias/x') === 1 && n(c.red, 'PUT /copias') === 1 && base().fecha > contenida && contenida > listada, 'una más nueva que este navegador contiene: se baja, y guarda');

  pasar(1000);
  const mas = JSON.parse(JSON.stringify(copia)); mas.navegador.localStorage[`discover_ocultos__${UID}`] = '["solo en el otro"]';
  const nueva = await ponerEnNube(mas);
  const antes = env.COPIAS.datos.size;
  c = await contar(() => tira(a.m.guardarEnNube()));
  ok(c.r?.codigo === 'falta-traer' && n(c.red, 'PUT /copias') === 0 && env.COPIAS.datos.size === antes, 'una más nueva que NO contiene: 0 PUT y «falta-traer»');
  ok(/^La copia del .+ tiene cosas que aquí faltan\. Tráela primero: no borra nada, y después ya podrás guardar\.$/.test(c.r.texto) && base().vista === nueva, 'con su texto, y anotada como vista');

  const b = navegador({ lleno: true });
  await cargar(b); await conectar();
  c = await contar(() => tira(b.m.guardarEnNube()));
  ok(c.r?.codigo === 'falta-traer' && n(c.red, 'PUT /copias') === 0 && !b.ls.has(BASE), 'sin unir y sin contenerla: 0 PUT y sigue sin unir');

  for (const [que, r] of [['500', () => new Response('{}', { status: 500 })], ['HTML', () => new Response('<!doctype html>', { status: 200 })], ['un gzip roto', () => new Response(new Uint8Array([31, 139, 8, 0, 1, 2, 3]), { status: 200 })]]) {
    romper = (m, ruta) => (ruta === '/copias/x' ? r() : null);
    c = await contar(() => tira(b.m.guardarEnNube()));
    ok(c.r?.codigo && c.r.codigo !== 'falta-traer' && n(c.red, 'PUT /copias') === 0, `la bajada con ${que}: 0 PUT (${c.r?.codigo})`);
  }
  romper = (m, ruta) => (ruta === '/copias' && m === 'GET' ? new Response('[{"fecha":"cualquiera"}]', { status: 200 }) : null);
  c = await contar(() => tira(b.m.guardarEnNube()));
  ok(c.r?.codigo === 'red' && n(c.red, 'PUT /copias') === 0, 'una lista que no se entiende no es «sin copias»: 0 PUT');
  romper = null;
  pasar(1000);
  await ponerEnNube({ ...copia, spotifyUserId: 'usuario-b' });
  c = await contar(() => tira(b.m.guardarEnNube()));
  ok(c.r?.codigo === 'ilegible' && n(c.red, 'PUT /copias') === 0, `una copia de otra cuenta: 0 PUT (${c.r?.codigo})`);
}

// ── 2 bis. Los me gusta: el plan no los mira (el desvío aprobado del §3.3) ──────────────────────────────────────────
decir('· los me gusta');
{
  nuevaNube();
  const a = await unido();
  const todos = likes();
  ponerLikes([]);
  pasar(1000);
  let c = await contar(() => tira(a.m.guardarEnNube()));
  ok(c.r?.codigo === 'faltan-me-gusta' && n(c.red, 'PUT /copias') === 0, '🔴 unido y sin me gusta, con el botón: no guarda');
  ok(/trae la copia o carga tus me gusta/.test(c.r.texto), 'y dice qué hacer');
  pasar(21 * HORA); await cargar(a);
  c = await contar(ciclo);
  // T170: hasta v=403 acá no guardaba y mandaba a traerlos a mano. Ahora los recupera, y lo que haya en la nube los lleva.
  igual([c.r, likes().length, (await enNube()).at(-1)[1].likes.items.length], ['sin-cambios', 40, 40], '🔴 en automático, los me gusta se recuperan solos de la copia');
  ok(c.red.every((x) => !x.startsWith('spotify')), 'sin pedirle nada a Spotify');
  ponerLikes(todos.slice(0, 15));
  c = await contar(() => a.m.guardarEnNube());
  ok(n(c.red, 'PUT /copias') === 1 && (await enNube()).at(-1)[1].likes.items.length === 15, 'con la lista completa y menos cantidad, el botón guarda');
  pasar(21 * HORA); usar(a); ponerLikes(todos.slice(0, 7)); await cargar(a);
  c = await contar(ciclo);
  ok(c.r === 'fallo' && /tus me gusta/.test(base().fallo.texto) && n(c.red, 'PUT /copias') === 0, 'en automático sigue valiendo `faltanCosas` (15 → 7)');

  // Otro navegador con todo menos los me gusta: el plan sale vacío, y aun así no guarda.
  const b = navegador({ lleno: true });
  await cargar(b); await conectar(); agregarOculto('de b'); ponerLikes([]);
  c = await contar(() => tira(b.m.guardarEnNube()));
  ok(c.r?.codigo === 'faltan-me-gusta' && n(c.red, 'PUT /copias') === 0, '🔴 sin unir, con todo menos los me gusta: no guarda');
  ponerLikes(todos);
  c = await contar(() => b.m.guardarEnNube());
  ok(n(c.red, 'PUT /copias') === 1, 'con sus me gusta cargados, sí');

  nuevaNube();
  const s = navegador({ lleno: true });
  await cargar(s); await conectar(); ponerLikes([]);
  await s.m.guardarEnNube(); pasar(1000);
  agregarOculto('otra cosa');
  c = await contar(() => s.m.guardarEnNube());
  ok(n(c.red, 'PUT /copias') === 1 && (await enNube())[0][1]._likesSource === 'empty', 'una copia sin me gusta no bloquea a nadie');
}

// ── 3. 🔴 El peligro, entero ────────────────────────────────────────────────────────────────────────────────────────
decir('· 🔴 diez días con un navegador vacío');
const peores = async (primera) => (await enNube()).filter(([, c]) => { const m = P.medidas(c); return Object.entries(primera).some(([k, v]) => (m[k] || 0) < v); }).length;
{
  nuevaNube();
  const a = await unido();
  const primera = P.medidas((await enNube())[0][1]);
  const vacio = navegador();
  await cargar(vacio); await conectar();
  let putsVacio = 0, putsLleno = 0, malas = 0;
  for (let dia = 1; dia <= 10; dia++) {
    pasar(12 * HORA);
    await cargar(vacio);
    let c = await contar(async () => { await ciclo(); await ciclo(); await tira(vacio.m.guardarEnNube()); });
    putsVacio += n(c.red, 'PUT /copias');
    pasar(12 * HORA);
    await cargar(a); agregarOculto(`día ${dia}`);
    c = await contar(ciclo);
    putsLleno += n(c.red, 'PUT /copias');
    malas += await peores(primera);
  }
  igual([putsVacio, putsLleno, malas], [0, 10, 0], 'en 10 días: PUT del vacío, PUT del lleno, copias con menos que la primera');
  ok(env.COPIAS.datos.size === 5, 'quedan las 5 últimas, todas enteras');
  ok(!vacio.ls.has(BASE), 'el vacío sigue sin unir');
}
{
  nuevaNube();
  const a = await unido();
  const primera = P.medidas((await enNube())[0][1]);
  const entran = [...a.idb.kv.keys()].filter((k) => C.entradaDe('idb', k)?.entra && !k.includes('usuario-b') && k !== 'generos_artista_migrado_v1');
  [...a.idb.kv.keys()].forEach((k, i) => { if (i % 2 === 0) a.idb.kv.delete(k); });
  let puts = 0;
  for (let dia = 1; dia <= 10; dia++) { pasar(DIA); await cargar(a); puts += n((await contar(ciclo)).red, 'PUT /copias'); }
  // T170: antes no guardaba y lo decía; ahora vuelve lo que faltaba, y lo que se sube está entero.
  igual([puts, await peores(primera)], [0, 0], 'uno unido al que se le borra media IndexedDB: 0 PUT en 10 días (no cambió nada) y la copia, entera');
  igual([entran.filter((k) => !a.idb.kv.has(k)), likes().length, base().fallo], [[], 40, null], '🔴 y la media IndexedDB vuelve sola, me gusta incluidos');
}

// ── 4. Dos navegadores que cambian cosas distintas ──────────────────────────────────────────────────────────────────
decir('· dos navegadores unidos');
{
  nuevaNube();
  const a = await unido();
  const b = navegador();
  await cargar(b); await conectar();
  await traer();
  const hoy = (x) => ocultos(x.ls.get(`discover_ocultos__${UID}`));
  for (let i = 0; i < 4; i++) {
    for (const [x, quien] of [[a, 'a'], [b, 'b']]) {
      pasar(21 * HORA); await cargar(x); agregarOculto(`${quien}${i}`);
      if (await ciclo() === 'falta-traer') { await traer(); pasar(21 * HORA); await cargar(x); await ciclo(); }
    }
  }
  pasar(21 * HORA); await cargar(a); if (await ciclo() === 'falta-traer') await traer();
  const quiero = ['a0', 'a1', 'a2', 'a3', 'b0', 'b1', 'b2', 'b3'];
  const ultima = ocultos((await enNube()).at(-1)[1].navegador.localStorage[`discover_ocultos__${UID}`]);
  igual([a, b].map((x) => quiero.filter((q) => !hoy(x).includes(q))), [[], []], 'los dos terminan con lo de los dos');
  igual(quiero.filter((q) => !ultima.includes(q)), [], 'y la última copia también');
}

// ── 5. El ciclo ─────────────────────────────────────────────────────────────────────────────────────────────────────
decir('· el ciclo');
{
  nuevaNube();
  const s = navegador({ lleno: true });
  await cargar(s); await conectar(); s.idb.kv.lecturas = 0;
  let c = await contar(ciclo);
  igual([c.r, c.red.length, s.idb.kv.lecturas], ['sin-unir', 0, 0], 'sin unir: 0 peticiones y 0 lecturas de IndexedDB');

  const a = await unido();
  pasar(2 * HORA); await cargar(a); agregarOculto('x');
  c = await contar(ciclo);
  igual([c.r, c.red], ['no-toca', ['GET /copias']], 'antes de las 20 h, el primero de la carga: 1 GET');
  c = await contar(ciclo);
  igual([c.r, c.red], ['no-toca', []], 'el segundo: 0');
  pasar(20 * HORA); usar(a);
  c = await contar(ciclo);
  igual([c.r, c.red], ['guardada', ['GET /copias', 'PUT /copias']], 'a las 20 h, con cambios: 1 GET y 1 PUT, 0 a Spotify');
  ok(globalThis.__DOBLE.toasts.length === 0, 'sin toast');
  const antes = base();
  pasar(21 * HORA); await cargar(a);
  c = await contar(ciclo);
  igual([c.r, c.red], ['sin-cambios', ['GET /copias']], 'sin cambios: 0 PUT');
  ok(base().alDia > antes.alDia && base().fecha === antes.fecha, 'y «al día» avanza');

  // Con claves que no se leen, o un secreto: no se guarda.
  pasar(21 * HORA); await cargar(a); agregarOculto('y');
  a.idb.fallar.add('mapa_area_v1_muestra');
  c = await contar(ciclo);
  a.idb.fallar.clear();
  ok(c.r === 'fallo' && n(c.red, 'PUT /copias') === 0 && /No se ha podido leer todo/.test(base().fallo.texto), 'con claves sin leer: 0 PUT');
  a.ls.set(`listened_sort_mode__${UID}`, JSON.stringify('tok-inventado-de-spotify'));
  await cargar(a);
  c = await contar(ciclo);
  ok(c.r === 'fallo' && n(c.red, 'PUT /copias') === 0 && /dato de tu sesión/.test(base().fallo.texto), 'con un secreto en la copia: 0 PUT');
  a.ls.delete(`listened_sort_mode__${UID}`);

  // El PUT que falla.
  await cargar(a); ponerBase({ fallo: null });
  const b0 = base();
  romper = (m) => (m === 'PUT' ? new Response('{}', { status: 500 }) : null);
  c = await contar(ciclo);
  const { fallo, ...resto } = base(), { fallo: _f, ...resto0 } = b0;
  ok(c.r === 'fallo' && fallo?.texto && JSON.stringify(resto) === JSON.stringify(resto0), 'un PUT que falla deja la base igual, salvo `fallo`');
  c = await contar(ciclo);
  igual([c.r, c.red], ['fallado', []], 'y no se reintenta en esa carga');
  ok(avisos.some((x) => x.startsWith('[nube]')), 'el error crudo, a la consola');
  pasar(3 * DIA); await cargar(a);
  await ciclo(); await ciclo();
  const t = globalThis.__DOBLE.toasts;
  ok(t.length === 1 && t[0].type === 'warning' && /^Tu copia en la nube es del .+: no se ha podido guardar otra\. /.test(t[0].message), `a los 3 días, un aviso y uno solo («${t[0]?.message}»)`);
  romper = null;

  // Una más nueva de otro navegador.
  await cargar(a);
  const { copia } = await api.exportarCopiaCompleta();
  copia.navegador.localStorage[`discover_ocultos__${UID}`] = '["del otro"]';
  const f = await ponerEnNube(copia);
  const mios = ocultos(a.ls.get(`discover_ocultos__${UID}`));
  c = await contar(ciclo); const c2 = await contar(ciclo);
  // T170: hasta v=403 se bajaba, no se guardaba y un toast mandaba a traerla a mano.
  igual([c.r, c.red, c2.r, c2.red], ['guardada', ['GET /copias', 'GET /copias/x', 'PUT /copias'], 'no-toca', []], '🔴 una más nueva: la trae sola, con UNA lista, y guarda');
  igual(ocultos((await enNube()).at(-1)[1].navegador.localStorage[`discover_ocultos__${UID}`]), [...mios, 'del otro'], '🔴 y lo que sube está completo: lo suyo y lo del otro');
  igual([globalThis.__DOBLE.toasts.length, franjas.length, /^Se ha traído lo que faltaba de tu otro navegador\. /.test(franjas[0])], [0, 1, true], 'sin toast, y una franja');
  await cargar(a);
  c = await contar(ciclo);
  igual([base().fecha > f, c.red, franjas.length], [true, ['GET /copias'], 0], 'en la carga siguiente no se vuelve a bajar');

  // Con la página abierta (la segunda vuelta de esa carga) no trae: avisa una vez que lo hará al recargar.
  pasar(21 * HORA); usar(a);
  copia.navegador.localStorage[`discover_ocultos__${UID}`] = '["otro más"]';
  await ponerEnNube(copia);
  c = await contar(ciclo); await ciclo();
  igual([c.r, n(c.red, 'PUT /copias'), globalThis.__DOBLE.toasts.map((x) => x.message)], ['falta-traer', 0, [P.TEXTOS_AUTO.COPIA_NUEVA_SOLA]], 'en una vuelta que no es la primera: ni trae ni guarda, y lo dice una vez');
}

// ── 6. El token propio ──────────────────────────────────────────────────────────────────────────────────────────────
decir('· el token propio');
{
  const TOKEN = `fonoteca_nube_token_v1__${UID}`;
  for (const [que, dias, posts] of [['a 8 días de vencer', 22, 0], ['a 6 días', 24, 1], ['vencido', 31, 1]]) {
    nuevaNube();
    const a = await unido();
    pasar(dias * DIA); await cargar(a);
    const c = await contar(ciclo);
    ok(n(c.red, 'POST /sesion') === posts && c.r === 'sin-cambios', `${que}: ${posts} POST (${c.r})`);
  }
  nuevaNube();
  const a = await unido();
  a.ls.delete(TOKEN); pasar(DIA); await cargar(a);
  let c = await contar(ciclo);
  ok(n(c.red, 'POST /sesion') === 1 && a.ls.has(TOKEN), 'sin token: 1 POST y vuelve a estar');
  a.ls.delete(TOKEN); pasar(DIA); await cargar(a); a.ls.set('sp_token_expiry', '0');
  c = await contar(ciclo);
  igual([c.r, c.red], ['sin-token', []], 'con la sesión de Spotify vencida no se renueva: 0 peticiones, y la sesión sigue');
  ok(a.ls.has('sp_access_token') && base().fallo === null, 'ni se anota como fallo');
  usar(a); a.ls.set(`fonoteca_nube_url_v1__${UID}`, 'https://otra-direccion.ejemplo.workers.dev');
  c = await contar(ciclo);
  igual([c.r, c.red], ['sin-unir', []], 'con otra dirección guardada: 0 POST');
  a.ls.set(`fonoteca_nube_url_v1__${UID}`, URL_W); a.ls.set('fonoteca_last_user_id', 'usuario-b');
  c = await contar(ciclo);
  igual([c.r, c.red], ['otra-cuenta', []], 'con otra cuenta en este navegador: nada');
}

// ── 7. Traer ────────────────────────────────────────────────────────────────────────────────────────────────────────
decir('· traer');
{
  nuevaNube();
  const a = await unido();
  const suyos = likes();
  const nuevo = async () => { const x = navegador(); await cargar(x); await conectar(); return x; };

  let b = await nuevo();
  let esc = [b.escriturasLs.length, b.idb.escrituras.length];
  let r = await traer({ cancelar: true });
  igual([b.escriturasLs.length, b.idb.escrituras.length, b.ls.has(BASE)], [...esc, false], '«Cancelar»: 0 escrituras');
  ok(r.nota === 'Tus 40 me gusta también vuelven: este navegador no tiene ninguno.', `la confirmación lo dice («${r.nota}»)`);
  let c = await contar(() => traer());
  r = c.r;
  ok(r.r.ok && r.aviso === '' && JSON.stringify(likes()) === JSON.stringify(suyos), 'los me gusta vuelven, iguales');
  ok(!c.red.some((x) => x.startsWith('spotify') || x.startsWith('PUT')), 'sin pedir nada a Spotify ni escribir en la nube');
  ok(base().fecha === (await enNube()).at(-1)[0] && base().medidas.likes === 40, 'y la base queda en esa copia');
  const distintas = [...a.ls].filter(([k, v]) => C.entradaDe('ls', k)?.entra && !k.includes('usuario-b') && b.ls.get(k) !== v && !k.startsWith('fonoteca_nube_'));
  igual(distintas.map(([k]) => k), [], 'cada clave de localStorage que entra, igual a la del primero');
  pasar(21 * HORA); await cargar(b); agregarOculto('de b');
  igual(await ciclo(), 'guardada', 'y desde ahí se guarda sola');

  b = await nuevo(); ponerLikes(suyos.slice(0, 1));
  r = await traer();
  ok(r.nota === '' && r.r.ok && likes().length === 1, 'con uno solo ya puesto, no se tocan');

  b = await nuevo();
  const marca = C.CENSO.find((x) => x.clave === 'fonoteca_likes_de_otro_v1');
  // Al leer con la marca puesta, la app borra la caché ajena y la quita; acá ese borrado falla, así que la marca sigue.
  r = await traer({ alConfirmar: () => { nav.ls.set(marca.clave, 'usuario-b'); nav.idb.kv.delete = () => { throw new Error('banco: no se puede borrar'); }; } });
  ok(r.r.ok && likes().length === 0 && /no se han podido guardar/.test(r.aviso), 'con la marca de otra cuenta: no se escriben, y se dice');
  b = await nuevo();
  r = await traer({ alConfirmar: () => nav.ls.set('fonoteca_last_user_id', 'usuario-b') });
  ok(likes().length === 0 && ![...b.ls.keys()].some((k) => k.startsWith('fonoteca_nube_base')), 'si la cuenta cambia a mitad: ni me gusta ni base');

  b = await nuevo(); b.idb.fallarEscritura = true;
  r = await traer();
  ok(r.r.ok === false && !b.ls.has(BASE) && likes().length === 0, 'si el import no sale, la base no cambia y los me gusta no se escriben');

  b = await nuevo();
  const texto = JSON.stringify((await enNube()).at(-1)[1]);
  const { plan } = await api.importarCopiaCompleta(texto);
  await api.aplicarPlan(plan);
  ok(likes().length === 0 && !b.ls.has(BASE), '«Importar todo» desde un archivo sigue sin restaurarlos y no une el navegador');

  nuevaNube();
  b = await nuevo();
  const e = await tira(traer());
  ok(e?.codigo === 'sin-copias', 'sin copias en la nube, lo dice');
  ok(!red.some((x) => x.startsWith('AFUERA')), 'en toda la suite, nada fuera del Worker y de `/me`');
}

// ── 11. Traer solo (tanda 170) ──────────────────────────────────────────────────────────────────────────────────────
decir('· traer solo');
{
  const OC = `discover_ocultos__${UID}`, TESTIGO = `nube_sombra_v1_${UID}`;
  const quitar = (x) => nav.ls.set(OC, JSON.stringify(ocultos(nav.ls.get(OC)).filter((y) => y !== x)));
  const deV403 = (x = nav) => { const { foto: _f, quitados: _q, ...b } = base(x); x.ls.set(BASE, JSON.stringify(b)); x.idb.kv.delete(TESTIGO); };
  const otraCopia = async (cambiar) => { pasar(1000); const copia = structuredClone((await enNube()).at(-1)[1]); cambiar(copia.navegador, copia); return ponerEnNube(copia); };

  // IndexedDB entera, vacía.
  nuevaNube();
  let a = await unido();
  const entran = [...a.idb.kv.keys()].filter((k) => C.entradaDe('idb', k)?.entra && !k.includes('usuario-b') && k !== 'generos_artista_migrado_v1');
  const valores = JSON.stringify(entran.map((k) => a.idb.kv.get(k)));
  a.idb.kv.clear();
  await cargar(a);
  const e = await tira(a.m.guardarEnNube());
  igual([e?.codigo, env.COPIAS.datos.size], ['falta-recuperar', 1], '🔴 con IndexedDB vacía, el botón no guarda');
  await cargar(a);
  let c = await contar(ciclo);
  igual([c.r, c.red], ['no-toca', ['GET /copias', 'GET /copias/x']], 'al abrir la recupera, con 0 pedidos a Spotify');
  igual([JSON.stringify(entran.map((k) => a.idb.kv.get(k))) === valores, likes().length, a.idb.kv.has(TESTIGO), franjas.length], [true, 40, true, 1], '🔴 entera e igual, me gusta incluidos');
  await cargar(a);
  c = await contar(ciclo);
  igual(c.red, ['GET /copias'], 'y en la carga siguiente no se baja nada');

  // Vacía, y la última copia es de otro que todavía no tenía algo de este: se recupera primero de la suya.
  a.idb.kv.set('mapa_area_v1_solo-de-a', { value: { id: 'solo-de-a' }, storedAt: 1, expiry: null });
  pasar(1000); await a.m.guardarEnNube();
  await otraCopia((x) => { delete x.idb['mapa_area_v1_solo-de-a']; x.localStorage[OC] = '["de b"]'; });
  a.idb.kv.clear(); await cargar(a); await ciclo();
  ok(a.idb.kv.has('mapa_area_v1_solo-de-a') && ocultos(a.ls.get(OC)).includes('de b'), '🔴 vacía y con una más nueva de otro: vuelve lo suyo y llega lo del otro');

  // Quitar, y que la copia del otro lo traiga.
  usar(a); agregarOculto('x'); agregarOculto('y'); pasar(1000); await a.m.guardarEnNube();
  quitar('x');
  await otraCopia((x) => { x.localStorage[OC] = JSON.stringify([...ocultos(x.localStorage[OC]), 'z']); });
  c = await contar(() => tira(a.m.guardarEnNube()));
  ok(c.r?.codigo === 'falta-traer' && base().quitados !== undefined && Array.isArray(base().foto?.ls), 'el botón pide traer lo del otro, y anotar la vista no pierde ni la foto ni lo quitado');
  await cargar(a); await ciclo();
  ok(!ocultos(a.ls.get(OC)).includes('x') && ocultos(a.ls.get(OC)).includes('z') && ocultos(a.ls.get(OC)).includes('y'), '🔴 llega lo nuevo y lo quitado no vuelve');
  igual(base().quitados.listas.discover_ocultos, ['x'], 'queda anotado');
  pasar(1000);
  c = await contar(() => a.m.guardarEnNube());
  ok(n(c.red, 'PUT /copias') === 1 && base().quitados.listas.discover_ocultos[0] === 'x', '«Guardar» no pide traer lo que se quitó, y el `PUT` lo conserva');
  await otraCopia((x) => { x.localStorage[OC] = JSON.stringify([...ocultos(x.localStorage[OC]), 'x']); });
  c = await contar(() => a.m.guardarEnNube());
  ok(n(c.red, 'PUT /copias') === 1, 'tampoco si lo único que la copia tiene de más es lo quitado');
  await otraCopia((x) => { x.localStorage[OC] = JSON.stringify([...ocultos(x.localStorage[OC]), 'x']); });
  await cargar(a);
  let r = await traer();
  ok(r.nota === 'Vuelve también lo que habías quitado en este navegador (1 cosa).' && ocultos(a.ls.get(OC)).includes('x'), `«Traer» a mano trae todo, y lo avisa («${r.nota}»)`);
  igual(base().quitados.listas, {}, 'y vacía lo quitado');

  // Solo registros: sin franja.
  const reg = [...a.ls.keys()].find((k) => k.startsWith('ocultos_incidencias_v1'));
  await otraCopia((x) => { x.localStorage[reg] = JSON.stringify([{ fecha: '2026-01-01T00:00:00Z', que: 'del otro' }]); });
  a.ls.set(reg, '[]'); await cargar(a);
  c = await contar(ciclo);
  ok(n(c.red, 'GET /copias/x') === 1 && a.ls.get(reg).includes('del otro') && franjas.length === 0, 'si solo llegaron registros, no sale la franja');

  // Un almacén de ocultos ya cargado en esta pestaña une lo que llegó, sin recargar.
  const H = await import(u('src/js/util/hidden-sync.js'));
  const almacen = H.createLocalStore({ lsKey: 'discover_escuchados', label: 'x' });
  almacen.has('nada');
  await otraCopia((x) => { x.localStorage[`discover_escuchados__${UID}`] = JSON.stringify(['llegó solo']); });
  await cargar(a); await ciclo();
  ok(almacen.has('llegó solo'), '🔴 el almacén que ya estaba en memoria tiene lo que llegó');

  // Lo que se quita MIENTRAS se baja tampoco vuelve.
  await otraCopia((x) => { x.localStorage[OC] = JSON.stringify([...ocultos(x.localStorage[OC]), 'w']); });
  romper = (m, ruta) => { if (ruta === '/copias/x') quitar('y'); return null; };
  await cargar(a); await ciclo(); romper = null;
  ok(!ocultos(a.ls.get(OC)).includes('y') && ocultos(a.ls.get(OC)).includes('w'), '🔴 lo que se quita mientras se baja la copia no vuelve');

  // `aplicarPlan()` que falla.
  const f0 = base().fecha;
  await otraCopia((x) => { x.localStorage[OC] = JSON.stringify([...ocultos(x.localStorage[OC]), 'v']); x.idb['mapa_area_v1_nueva'] = { value: 1, storedAt: 1, expiry: null }; });
  pasar(21 * HORA); a.idb.fallarEscritura = true; await cargar(a);
  c = await contar(ciclo); const c2 = await contar(ciclo);
  igual([c.r, n(c.red, 'PUT /copias'), base().fecha === f0, c2.r, c2.red.length], ['fallo', 0, true, 'fallado', 0], '🔴 si el import falla: no se sella, 0 PUT y no se reintenta en esa carga');
  ok(/^No se ha podido traer lo que falta/.test(base().fallo.texto), `y queda dicho («${base().fallo.texto}»)`);
  a.idb.fallarEscritura = false; await cargar(a);
  igual([await ciclo(), base().fallo, ocultos(a.ls.get(OC)).includes('v')], ['guardada', null, true], 'al recargar, entra');

  // La cuenta cambia a mitad.
  await otraCopia((x) => { x.localStorage[OC] = JSON.stringify([...ocultos(x.localStorage[OC]), 'u']); });
  await cargar(a);
  romper = (m, ruta) => { if (ruta === '/copias/x') nav.ls.set('fonoteca_last_user_id', 'usuario-b'); return null; };
  const antesLs = JSON.stringify([...a.ls].filter(([k]) => k !== 'fonoteca_last_user_id')), antesIdb = a.idb.escrituras.length;
  c = await contar(ciclo); romper = null;
  igual([c.r, JSON.stringify([...a.ls].filter(([k]) => k !== 'fonoteca_last_user_id')) === antesLs, a.idb.escrituras.length - antesIdb], ['otra-cuenta', true, 0], '🔴 con la cuenta cambiada a mitad, nada se escribe');
  a.ls.set('fonoteca_last_user_id', UID);

  // El primer día con la tanda: la base de v=403 no tiene foto.
  nuevaNube(); a = await unido();
  agregarOculto('p'); agregarOculto('q'); pasar(1000); await a.m.guardarEnNube();
  quitar('p'); deV403(); await cargar(a);
  c = await contar(ciclo);
  igual([c.red, ocultos(a.ls.get(OC)).includes('p'), base().quitados.listas.discover_ocultos], [['GET /copias', 'GET /copias/x'], false, ['p']], '🔴 el primer día, si la última es la suya: se baja una vez y lo que falta de sus listas se anota como quitado');
  await cargar(a); c = await contar(ciclo);
  igual(c.red, ['GET /copias'], 'y una sola vez');
  await otraCopia((x) => { x.localStorage[OC] = JSON.stringify(['p', 'q', 'del otro']); });
  deV403(); await cargar(a);
  c = await contar(ciclo);
  igual([c.r, ocultos(a.ls.get(OC)).includes('del otro'), globalThis.__DOBLE.toasts.map((x) => x.message)], ['falta-traer', false, [P.TEXTOS_AUTO.COPIA_NUEVA]], '🔴 si la última es de otro: no trae, y avisa que se traiga a mano');
  await traer(); await otraCopia((x) => { x.localStorage[OC] = JSON.stringify([...ocultos(x.localStorage[OC]), 'después']); });
  await cargar(a); await ciclo();
  ok(ocultos(a.ls.get(OC)).includes('después'), 'y desde ahí ya es solo');

  // La foto no entra en `localStorage`.
  nuevaNube(); a = navegador({ lleno: true }); await cargar(a); await conectar();
  const ponerDeVerdad = globalThis.localStorage.setItem;
  globalThis.localStorage.setItem = (k, v) => { if (k === BASE && v.length > 1500 && !v.includes('"foto":"no-entra"')) throw new Error('QuotaExceededError (doble)'); ponerDeVerdad(k, v); };
  await a.m.guardarEnNube();
  igual(base().foto, 'no-entra', 'si la foto no entra, la base se guarda sin ella y anotada así');
  const f2 = await otraCopia((x) => { x.localStorage[OC] = JSON.stringify(['del otro']); });
  await cargar(a); const g1 = await contar(ciclo); await cargar(a); const g2 = await contar(ciclo);
  igual([g1.r, g2.red, base().vista === f2, base().foto], ['falta-traer', ['GET /copias'], true, 'no-entra'], '🔴 ese navegador sigue como antes: avisa, y no baja la copia en cada carga');
  globalThis.localStorage.setItem = ponerDeVerdad;

  // Una pasada con el mosaico a medio armar no se puede fingir acá (`construyendo()` es del módulo real): se mira el fuente.
  const fuenteAuto = fuente('src/js/api/nube-auto.js');
  igual((fuenteAuto.match(/if \((?:sola && )?await construyendoColores\(\)\) throw masTarde\(\);/g) || []).length, 2, 'con el mosaico armándose no se trae: antes de bajar y antes de escribir');
  igual((fuenteAuto.match(/setItem\(s\.clave/g) || []).length, 1, '🔴 la base se escribe en un solo sitio, el que conserva `foto` y `quitados`');

  // «Conectar» en uno sin unir.
  const conectarYTraer = async (x) => { await cargar(x); await conectar(); let op = null; const hubo = await x.m.traerUltimaCopia(async (_t, o) => { op = o; }, { alConectar: true }); return { hubo, op }; };
  let k = await conectarYTraer(navegador());
  igual([k.hubo, k.op?.sinPreguntar], [true, true], 'nuevo: trae sin preguntar');
  let v = navegador(); v.ls.set(OC, '["del otro"]'); k = await conectarYTraer(v);
  igual(k.op?.sinPreguntar, true, 'con listas que la copia ya tiene, tampoco pregunta');
  v = navegador(); v.ls.set(OC, '["solo acá"]'); k = await conectarYTraer(v);
  igual(k.op?.sinPreguntar, false, '🔴 con algo propio, pregunta');
  k = await conectarYTraer(a);
  igual([k.hubo, k.op], [false, null], 'ya unido: nada');
  nuevaNube(); k = await conectarYTraer(navegador());
  igual([k.hubo, k.op], [false, null], 'sin copias: nada, como siempre');

  // Los colores: el navegador nuevo que coloreó tres tapas antes de traer.
  nuevaNube(); a = await unido();
  const COL = 'mosaico_colores_v1', buena = a.idb.kv.get(COL).value;
  v = navegador(); await cargar(v);
  v.idb.kv.set(COL, { value: { formato: buena.formato, hosts: ['otro.host.inventado'], ids: ['t1', 't2', 't3'], host: new Uint8Array(3), datos: new Uint8Array(81).fill(7), fallidas: {}, rarasUrl: {} }, storedAt: 1, expiry: null });
  await conectar(); await traer();
  const unida = v.idb.kv.get(COL).value;
  ok(unida.ids.length === buena.ids.length + 3 && buena.ids.every((id) => unida.ids.includes(id)) && unida.datos.length === unida.ids.length * 27, '🔴 los colores: tres tapas propias no tapan la base buena');
  igual(P.medidas({ navegador: { idb: { [COL]: v.idb.kv.get(COL) } } })[`idb:${COL}`], unida.ids.length, 'y las medidas cuentan portadas');
}

// ── 10, desde acá: las corridas de la simulación, cada una en su proceso y a la vez ─────────────────────────────────
decir('· 🔴 la simulación con tres navegadores');
{
  const correr = (extra) => new Promise((res) => {
    const p = spawn(process.execPath, [fileURLToPath(import.meta.url)], { env: { ...process.env, ...extra }, stdio: ['ignore', 'pipe', 'ignore'] });
    let s = ''; p.stdout.on('data', (d) => { s += d; }); p.on('close', (codigo) => res({ codigo, s }));
  });
  const [alDia, atrasada, control] = await Promise.all([
    correr({ T170_SIM: '1,2', T170_PASOS: '400' }), correr({ T170_SIM: '1,2', T170_PASOS: '400', T170_ATRASADA: '1' }), correr({ T170_SIM: '1', T170_PASOS: '150', T170_CONTROL: '1' }),
  ]);
  for (const [que, r] of [['con la lista al día', alDia], ['con 4 de cada 10 listas atrasadas', atrasada]]) {
    const lineas = r.s.split('\n').filter((l) => /^  [✓✗] (🔴|y hubo)/u.test(l));
    for (const l of lineas) ok(l.startsWith('  ✓'), `${que}: ${l.slice(4)}`);
    ok(r.codigo === 0 && lineas.length === 4, `${que}: terminó (${(r.s.match(/· (\d+ vueltas.*)/) || [])[1]})`);
  }
  ok(control.codigo !== 0 && /✗ 🔴 lo quitado en un navegador nunca vuelve/u.test(control.s), 'el control: sin la regla de lo quitado, ROJA');
}

fin();
