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
import { execFileSync, spawnSync } from 'node:child_process';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = process.env.RAIZ_T157 ? resolve(process.env.RAIZ_T157) : REPO;
const u = (p) => pathToFileURL(join(RAIZ, p)).href;
const fuente = (p) => (existsSync(join(RAIZ, p)) ? readFileSync(join(RAIZ, p), 'utf8') : '');
register('./dobles/loader-copia.mjs', pathToFileURL(import.meta.filename));

const decir = console.log.bind(console);
let pasaron = 0, fallaron = 0;
function ok(cond, nombre) {
  if (cond) { pasaron++; decir(`  ✓ ${nombre}`); } else { fallaron++; decir(`  ✗ ${nombre}`); }
}
const igual = (a, b, nombre) => ok(JSON.stringify(a) === JSON.stringify(b), `${nombre}${JSON.stringify(a) === JSON.stringify(b) ? '' : ` (vino ${JSON.stringify(a)}, se esperaba ${JSON.stringify(b)})`}`);
const fin = () => { decir(`\n${pasaron} asserts OK · ${fallaron} fallaron`); process.exit(fallaron ? 1 : 0); };

const COMO_OWNER = process.env.T164_OWNER === '1';

// ── 8. Lo estático (primero: es lo que se puede mirar también en la versión de antes) ───────────────────────────────
if (!COMO_OWNER) {
  decir('· lo estático');
  const base = (p) => execFileSync('git', ['-C', REPO, 'show', `92a58a7:${p}`], { encoding: 'utf8', maxBuffer: 1 << 26 });
  // T169 (v=403): api.js suma SOLO `anadirLikePorId()` (la L del preview) y el parámetro `epoca` de `addToLikesCache()`. Se fija por su sha256;
  // hasta v=402 era el de 92a58a7.
  ok(createHash('sha256').update(fuente('src/js/api.js')).digest('hex') === '257d595751e6a5f371b0e3dd3f101706e5ba245b5eed14ef3f0c929de1bcdfad', 'src/js/api.js, el sha256 de T169');
  for (const p of ['worker/index.js', 'worker/LEEME.md']) ok(fuente(p) === base(p), `${p}, byte a byte como en 92a58a7`);
  const C = await import(u('src/js/util/copia-completa.js'));
  const fila = C.CENSO.filter((c) => c.clave === 'fonoteca_nube_base_v1');
  ok(fila.length === 1 && fila[0].donde === 'ls' && fila[0].clase === 4 && fila[0].entra === false && fila[0].porUsuario === 'pref', 'la base está en el CENSO, clase 4, por usuario, y no entra');
  const app = fuente('src/js/app.js');
  ok((app.match(/showApp\(profile\);\s*arrancarNube\(profile\.id\);/g) || []).length === 2 && (app.match(/arrancarNube\(/g) || []).length === 3, 'app.js arranca el ciclo en los dos caminos con `/me` contestado');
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
async function cargar(n) { usar(n); n.m = await import(`${u('src/js/api/nube-auto.js')}?carga=${++nCarga}`); globalThis.__DOBLE.toasts = []; return n.m; }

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
  let puts = 0; const hizo = [];
  for (let dia = 1; dia <= 5; dia++) {
    pasar(DIA); await cargar(b); agregarOculto(`b día ${dia}`);
    const c = await contar(ciclo);
    puts += n(c.red, 'PUT /copias'); hizo.push(c.r);
  }
  igual([puts, [...new Set(hizo)]], [0, ['falta-traer']], '🔴 B, con el viejo, cinco días seguidos: 0 PUT');
  const e = await tira(b.m.guardarEnNube());
  ok(e?.codigo === 'falta-traer' && /^La copia del .+ trae un detalle por día más nuevo\. Tráela primero y después ya podrás guardar\.$/.test(e.texto), `y con el botón dice qué falta («${e?.texto}»)`);
  const t = await traer();
  igual([t.r?.ok, cargadoEn(b)], [true, NUEVO.value.generated_at], '🔴 B trae la copia y queda con el nuevo');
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
  ok(c.r === 'fallo' && n(c.red, 'PUT /copias') === 0, 'en automático tampoco');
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
  [...a.idb.kv.keys()].forEach((k, i) => { if (i % 2 === 0) a.idb.kv.delete(k); });
  let puts = 0;
  for (let dia = 1; dia <= 10; dia++) { pasar(DIA); await cargar(a); puts += n((await contar(ciclo)).red, 'PUT /copias'); }
  igual([puts, await peores(primera)], [0, 0], 'uno unido al que se le borra media IndexedDB: 0 PUT en 10 días');
  ok(/^Aquí faltan cosas que estaban en la última copia|me gusta/.test(base().fallo?.texto || ''), `y dice por qué («${(base().fallo?.texto || '').slice(0, 70)}…»)`);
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
  c = await contar(ciclo); const c2 = await contar(ciclo);
  igual([c.r, c.red, c2.r, n(c2.red, 'GET /copias/x')], ['falta-traer', ['GET /copias', 'GET /copias/x'], 'falta-traer', 0], 'una más nueva: se baja una vez, y no se guarda');
  igual(globalThis.__DOBLE.toasts.map((x) => [x.type, x.message]), [['info', P.TEXTOS_AUTO.COPIA_NUEVA]], 'un aviso por carga');
  await cargar(a);
  c = await contar(ciclo);
  igual([base().vista === f, c.red], [true, ['GET /copias']], 'en la carga siguiente no se vuelve a bajar');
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

fin();
