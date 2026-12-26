// tests/otra-persona-t171.test.mjs — otra persona entra y usa lo suyo (v=405, tanda 171)
//
// POR QUÉ ESTA SUITE EXISTE: hasta v=404 quien importaba su ZIP tenía todas las tapas en `null` (el export no las trae), y
// «Mis tapas» y W-Three le ponían el candado del dueño aunque tuviera datos. Desde v=405 el import guarda `albumes` y
// `features/tapas-propias.js` pone las tapas: de los me gusta (0 pedidos) y de oEmbed (con un botón).
//
// Módulos REALES: el procesador, `history-data.js`, `tapas-propias.js` (los dos) y sus reglas. IndexedDB, `/me` y oEmbed, de
// mentira (`dobles/loader-t110.mjs`). Todo INVENTADO. `T171_RAIZ=<copia del repo>` la corre contra otra versión.

import { register } from 'node:module';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const RAIZ = process.env.T171_RAIZ ? resolve(process.env.T171_RAIZ) : resolve(import.meta.dirname, '..');
const SRC = join(RAIZ, 'src/js');
const url = (p) => pathToFileURL(join(SRC, p)).href;
const leer = (p) => (existsSync(join(SRC, p)) ? readFileSync(join(SRC, p), 'utf8') : '');
const sha = (s) => createHash('sha256').update(s).digest('hex');
const J = JSON.stringify;

let pasaron = 0, fallaron = 0;
const ok = (c, n) => { if (c) { pasaron++; console.log(`  ✓ ${n}`); } else { fallaron++; console.log(`  ✗ ${n}`); } };
const eq = (a, b, n) => ok(J(a) === J(b), J(a) === J(b) ? n : `${n}: esperaba ${J(b)}, dio ${J(a)}`);

// ── El navegador de mentira ─────────────────────────────────────────────────
const YO = 't171-cuenta-inventada', OTRO = 't171-otra-inventada';
const ls = new Map();
globalThis.localStorage = { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
globalThis.document = { addEventListener() {} };
globalThis.window = globalThis;
const idb = { kv: new Map(), lecturas: [], escrituras: [], alEscribir: null };
const copia = (v) => (v == null ? null : structuredClone(v));
const E = { me: YO, likes: [], meLlamadas: 0 };
let red = [];
globalThis.fetch = async (u) => { red.push(String(u)); throw new TypeError('t171: red de verdad prohibida'); };
globalThis.__T110 = {
  valores: {},
  stubs: {
    'api.js:getCurrentUserId': async () => { E.meLlamadas++; return E.me; },
    'api.js:getBestAvailableLikes': async () => ({ items: E.likes, source: E.likes.length ? 'full' : 'empty' }),
    'idb.js:idbGetCached': async (k) => { idb.lecturas.push(k); return copia(idb.kv.get(k)); },
    'idb.js:idbSetCached': async (k, v) => { idb.alEscribir?.(k); idb.escrituras.push(k); idb.kv.set(k, copia(v)); },
    'idb.js:idbDel': async (k) => { idb.kv.delete(k); },
  },
};
const avisos = [];
console.warn = (...a) => { avisos.push(a.map((x) => x?.message || String(x)).join(' ')); };

// ── 1 · `albumes`, desde el procesador real ─────────────────────────────────
console.log('\n[1] processStreamingHistory(): el noveno, `albumes`');
const play = (ts, artista, disco, tema, uri, ms) => ({
  ts, ms_played: ms, spotify_track_uri: `spotify:track:${uri}`, reason_end: 'trackdone', skipped: false,
  master_metadata_track_name: tema, master_metadata_album_artist_name: artista, master_metadata_album_album_name: disco,
});
const MIN = 60000;
const HISTORIAL = [
  // «Alfa»: tres temas. La pista con más tiempo es la b (4 + 3), no la primera ni la más repetida.
  play('2020-03-01T10:00:00Z', 'Grupo Uno', 'Alfa', 'T1', 'a1', 2 * MIN),
  play('2020-03-01T10:05:00Z', 'Grupo Uno', 'Alfa', 'T2', 'b1', 4 * MIN),
  play('2020-03-02T10:00:00Z', 'Grupo Uno', 'Alfa', 'T3', 'c1', 2 * MIN),
  play('2021-05-02T10:00:00Z', 'Grupo Uno', 'Alfa', 'T2', 'b1', 3 * MIN),
  play('2021-05-02T11:00:00Z', 'Grupo Uno', 'Alfa', 'T1', 'a1', 2 * MIN),
  play('2021-05-02T12:00:00Z', 'Grupo Uno', 'Alfa', 'T1', 'a1', 2 * MIN),
  // «Beta»: empate de tiempo entre z9 y m5: gana la menor. La de 10 s no cuenta como tema.
  play('2019-01-01T10:00:00Z', 'Grupo Dos', 'Beta', 'B1', 'z9', 5 * MIN),
  play('2019-01-01T10:10:00Z', 'Grupo Dos', 'Beta', 'B2', 'm5', 5 * MIN),
  play('2019-01-01T10:20:00Z', 'Grupo Dos', 'Beta', 'B3', 'n1', 1 * MIN),
  play('2019-01-01T10:30:00Z', 'Grupo Dos', 'Beta', 'B4', 'a0', 10000),
  // «Gama»: dos temas y poco tiempo → no entra ni acá ni en `listened`.
  play('2022-01-01T10:00:00Z', 'Grupo Tres', 'Gama', 'G1', 'g1', 1 * MIN),
  play('2022-01-01T10:10:00Z', 'Grupo Tres', 'Gama', 'G2', 'g2', 1 * MIN),
  // «Delta»: UN tema, pero con tantas vueltas que es de los `listened`.
  ...Array.from({ length: 40 }, (_, i) => play(`2023-02-01T12:${String(i).padStart(2, '0')}:00Z`, 'Grupo Cuatro', 'Delta', 'D1', 'd1', 4 * MIN)),
];
const { processStreamingHistory } = await import(url('history-processor.js'));
const procesar = async (h) => processStreamingHistory(h);
const res = await procesar([HISTORIAL]);
const alb = res.albumes?.albums || [];
ok(res.albumes?.version === 1 && res.albumes?.generated_at === res.stats.generated_at, 'version 1 y el mismo generated_at que los demás');
const de = (n) => alb.find((x) => x.a === n);
eq(de('Alfa'), { a: 'Alfa', ar: 'Grupo Uno', u: 'spotify:track:b1', dt: 3, min: 15, y1: 2020, img: null }, 'Alfa: la pista con más tiempo, 3 temas, 15 min, 2020');
eq(de('Beta')?.u, 'spotify:track:m5', 'Beta: a igual tiempo, la uri menor');
eq(de('Beta')?.dt, 3, 'Beta: la de 10 s no cuenta como tema');
const alReves = await procesar([[...HISTORIAL].reverse()]);
eq(alReves.albumes?.albums, res.albumes?.albums, 'con las plays al revés, lo mismo');
ok(alb.length > 0 && !de('Gama'), 'Gama (2 temas y no está en los escuchados) no entra');
const escuchados = res.listened.years.flatMap((y) => y.albums).map((a) => a.name);
ok(escuchados.includes('Delta') && de('Delta')?.dt === 1, 'Delta (1 tema, pero de los escuchados) sí');
ok(alb.length > 0 && escuchados.every((n) => de(n)), 'están TODOS los de `listened`');
ok(alb.length > 0 && alb.every((x, i) => !i || alb[i - 1].dt > x.dt || (alb[i - 1].dt === x.dt && alb[i - 1].min >= x.min)), 'orden: más temas primero, después minutos');
const { albumes: _fuera, ...ocho } = res;
const shaOcho = sha(J(ocho, (k, v) => (k === 'generated_at' ? undefined : v)));
// Medido con este mismo historial contra a881914e (v=404).
const SHA_404 = '0545d904b9ee0fa67e6df497b735b3790bdeeb012c7915367151f5f47242defd';
ok(shaOcho === SHA_404, `los otros ocho, byte a byte los de a881914e (${shaOcho.slice(0, 12)}…)`);

// ── 2 · las tapas ───────────────────────────────────────────────────────────
register('./dobles/loader-t110.mjs', import.meta.url, { data: { reales: [
  'features/tapas-propias.js', 'features/history-data.js', 'util/tapas-propias.js', 'util/album-key.js', 'util/cover-size.js', 'util/likes-de-otro.js', 'storage.js', 'history-keys.js',
] } });
const T = await import(url('features/tapas-propias.js')).catch(() => null);
const P = await import(url('util/tapas-propias.js')).catch(() => null);
const hd = await import(url('features/history-data.js'));
ok(!!T && !!P, 'los dos módulos de las tapas están');

const hash = (n) => String(n).padStart(24, '0');
const cdn = (n, pref = 'ab67616d00001e02') => `https://i.scdn.co/image/${pref}${hash(n)}`;
const N = 60;
// N discos de `listened` y `albumes`; el top del año trae los tres primeros.
const nombre = (i) => `Disco ${String(i).padStart(2, '0')}`;
const registros = () => ({
  albumes: { version: 1, generated_at: 'g', albums: Array.from({ length: N }, (_, i) => ({ a: nombre(i), ar: 'Banda', u: `spotify:track:p${i}`, dt: 99 - i, min: 10, y1: 2020, img: null })) },
  listened: { version: 1, generated_at: 'g', years: [{ year: 2020, albums: Array.from({ length: N }, (_, i) => ({ name: nombre(i), artist: 'Banda', img: null })) }] },
  stats: { version: 1, generated_at: 'g', years: [{ year: 2020, top_albums: [0, 1, 2].map((i) => ({ name: nombre(i), artist: 'Banda', img: null })) }], top_albums_all_time: [{ name: nombre(0), artist: 'Banda', img: null }] },
});
const clave = (uid, p) => `local_${uid}_history_${p}`;
function sembrar(uid, regs = registros()) {
  idb.kv.clear(); idb.lecturas = []; idb.escrituras = []; idb.alEscribir = null;
  for (const p of ['albumes', 'listened', 'stats']) idb.kv.set(clave(uid, p), copia(regs[p]));
  E.me = uid; E.likes = []; E.meLlamadas = 0; red = []; avisos.length = 0;
  ls.clear(); ls.set('fonoteca_last_user_id', uid);
}
const reg = (p, uid = YO) => idb.kv.get(clave(uid, p));
const conTapa = (p) => (p === 'albumes' ? reg(p).albums : reg(p).years.flatMap((y) => y.albums || y.top_albums)).filter((x) => x.img).length;
const like = (disco, artista, img, artistaDelAlbum) => ({ track: { name: 'x', artists: [{ name: artista }], album: { name: disco, images: [{ url: img, width: 300 }], ...(artistaDelAlbum ? { artists: [{ name: artistaDelAlbum }] } : {}) } } });

const pedidos = [];
let enVuelo = 0, maxEnVuelo = 0, pausas = [];
const oembed = (responder) => async (u) => {
  pedidos.push(u); enVuelo++; maxEnVuelo = Math.max(maxEnVuelo, enVuelo);
  await new Promise((r) => setTimeout(r, 0));
  enVuelo--;
  const r = responder(u.match(/track:p(\d+)$/)?.[1], pedidos.length);
  if (r instanceof Error) throw r;
  return { status: r.status ?? 200, ok: (r.status ?? 200) < 300, json: async () => r.body };
};
const bien = (i) => ({ body: { thumbnail_url: `https://image-cdn-ak.spotifycdn.com/image/ab67616d00001e02${hash(i)}` } });
const buscar = (responder, extra = {}) => { pedidos.length = 0; pausas = []; maxEnVuelo = 0; return T.buscarTapas({ pedir: oembed(responder), dormir: async (ms) => { pausas.push(ms); }, ...extra }); };

if (T && P) {
  console.log('\n[2] las tapas de los me gusta: 0 pedidos');
  sembrar(YO);
  E.likes = [like(nombre(0), 'Banda', cdn(900)), like(nombre(1), 'Invitado', cdn(901), 'Banda'), like('Uno que no escuché', 'Banda', cdn(902))];
  const r = await T.tapasDeLosLikes();
  eq([reg('listened').years[0].albums[0].img, reg('albumes').albums[0].img, reg('stats').years[0].top_albums[0].img, reg('stats').top_albums_all_time[0].img], Array(4).fill(cdn(900)), 'la del primero, en los tres registros (y en el top de siempre)');
  eq(reg('listened').years[0].albums[1].img, cdn(901), 'también por el artista del ÁLBUM');
  eq(r?.faltan, N - 2, 'faltan las otras');
  eq(red, [], '0 pedidos a la red');
  idb.escrituras = [];
  await T.tapasDeLosLikes();
  eq(idb.escrituras, [], 'sin nada nuevo, 0 escrituras');
  sembrar(YO);
  E.likes = [like(nombre(0), 'Banda', cdn(900))];
  ls.set('fonoteca_likes_de_otro_v1', '1');
  const marca = (await import(url('util/likes-de-otro.js')));
  if (!marca.hayLikesDeOtro()) for (const k of [...leer('util/likes-de-otro.js').matchAll(/'(fonoteca_[a-z0-9_]+)'/g)].map((m) => m[1])) ls.set(k, OTRO);
  ok(marca.hayLikesDeOtro(), '(la marca de los me gusta de otra cuenta está puesta)');
  await T.tapasDeLosLikes();
  eq(conTapa('listened'), 0, 'con los me gusta de OTRA cuenta en la caché, no se usan');

  console.log('\n[3] oEmbed: en orden, de a uno, con pausa');
  sembrar(YO);
  reg('listened').years[0].albums[4].img = cdn(777);
  let b = await buscar(bien);
  eq([b.estado, b.total, b.puestas], ['completo', N - 1, N - 1], 'completo: todas menos la que ya tenía');
  eq(pedidos.slice(0, 5).map((u) => u.split('track:')[1]), ['p0', 'p1', 'p2', 'p3', 'p5'], 'en el orden de `albumes`, sin pedir la que ya está');
  eq(pedidos[0], 'https://open.spotify.com/oembed?url=spotify:track:p0', 'la dirección de siempre');
  eq(maxEnVuelo, 1, 'nunca dos a la vez');
  ok(pausas.length === N - 2 && pausas.every((ms) => ms === 400), '400 ms entre pedido y pedido');
  eq(reg('listened').years[0].albums[4].img, cdn(777), 'una tapa puesta no se pisa');
  eq([conTapa('listened'), conTapa('stats')], [N, 3], 'y quedan en `listened` y en `stats`');
  eq(idb.escrituras.filter((k) => k === clave(YO, 'albumes')).length, 3, 'guarda cada 25 y al terminar');
  eq(red, [], 'y nada más salió a la red');

  console.log('\n[4] el 404 no se repite');
  sembrar(YO);
  b = await buscar((i) => (i === '3' ? { status: 404 } : i === '5' ? { body: { title: 'sin tapa' } } : bien(i)));
  eq([b.estado, b.puestas, b.sinTapa], ['completo', N - 2, 2], 'un 404 y una respuesta sin tapa: se anotan y sigue');
  b = await buscar(bien);
  eq([b.total, pedidos.length], [0, 0], 'la segunda vez, 0 pedidos');

  console.log('\n[5] 429, 5xx y corte de red: para, guarda y se puede seguir');
  for (const [que, falla] of [['429', { status: 429 }], ['503', { status: 503 }], ['corte de red', new TypeError('Failed to fetch')]]) {
    sembrar(YO);
    b = await buscar((i, n) => (n === 8 ? falla : bien(i)));
    eq([b.estado, pedidos.length, conTapa('listened')], ['cortado', 8, 7], `${que}: corta en el octavo y las 7 de antes quedan`);
    ok(avisos.some((a) => a.startsWith('[tapas]')), `${que}: el error crudo a la consola`);
    ok(!reg('albumes').albums.some((a) => a.sinTapa), `${que}: no lo anota como «no tiene tapa»`);
    b = await buscar(bien);
    eq([b.estado, pedidos.length, conTapa('listened')], ['completo', N - 7, N], `${que}: al volver a tocar, sigue por las que faltan`);
  }

  console.log('\n[6] parar, y retomar');
  sembrar(YO);
  const ctrl = new AbortController();
  b = await buscar(bien, { signal: ctrl.signal, onAvance: ({ hechas }) => { if (hechas === 10) ctrl.abort(); } });
  eq([b.estado, pedidos.length, conTapa('listened')], ['parado', 10, 10], 'para en 10 y las 10 quedan guardadas');
  b = await buscar(bien);
  eq([b.total, conTapa('listened')], [N - 10, N], 'y sigue por las otras');

  console.log('\n[7] reimportar conserva');
  const nuevo = registros();
  reg('albumes').albums[7].img = null; reg('albumes').albums[7].sinTapa = true; reg('listened').years[0].albums[7].img = null;
  await T.conservarTapas(nuevo);
  eq([nuevo.listened.years[0].albums.filter((x) => x.img).length, nuevo.stats.years[0].top_albums.filter((x) => x.img).length], [N - 1, 3], 'las tapas pasan al registro nuevo');
  eq(nuevo.albumes.albums[7].sinTapa, true, 'y los «no tiene tapa» también');

  console.log('\n[8] la cuenta cambia a mitad de camino');
  sembrar(YO);
  b = await buscar((i, n) => { if (n === 6) ls.set('fonoteca_last_user_id', OTRO); return bien(i); });
  eq([b.estado, idb.escrituras], ['otra-cuenta', []], 'para, con 0 escrituras');
  sembrar(YO);
  idb.alEscribir = () => { throw new Error('t171: disco lleno'); };
  b = await buscar(bien);
  eq([b.estado, pedidos.length], ['sin-guardar', 25], 'si no se puede guardar, para en la primera tanda y lo dice');

  console.log('\n[9] 🔴 con el dueño: 0 lecturas, 0 escrituras, 0 pedidos');
  sembrar(hd.HISTORY_OWNER_ID);
  E.likes = [like(nombre(0), 'Banda', cdn(900))];
  const antes = J([...idb.kv]);
  eq(await T.tapasDeLosLikes(), null, 'tapasDeLosLikes() → null');
  await buscar(bien);
  await T.conservarTapas(registros());
  eq(await T.cuantasFaltan(hd.HISTORY_OWNER_ID), 0, 'cuantasFaltan() → 0');
  eq([idb.lecturas, idb.escrituras, pedidos, red], [[], [], [], []], 'ni una lectura, ni una escritura, ni un pedido');
  eq(J([...idb.kv]), antes, 'y lo guardado, igual');

  console.log('\n[10] los textos');
  // `toLocaleString('es-ES')` separa los miles desde cinco cifras, como en toda la app: «1830», y no el «1.830» del encargo.
  eq(P.textoFaltan(1830), 'Faltan 1830 tapas. Se buscan en Spotify sin gastar tu cupo: unos 13 minutos, y puedes parar cuando quieras.', 'la línea del encargo');
  eq(P.textoFaltan(1), 'Falta 1 tapa. Se busca en Spotify sin gastar tu cupo: menos de un minuto, y puedes parar cuando quieras.', 'con una');
  eq([P.tapaDeOembed({ thumbnail_url: 'https://ejemplo.com/image/ab67616d00001e02' + hash(1) }), P.tapaDeOembed(null)], [null, null], 'una tapa de otro host no se usa');
}

// ── 11 · lectura estática ───────────────────────────────────────────────────
console.log('\n[11] lo estático');
const pelar = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
const archivos = [];
(function barrer(d) { for (const n of readdirSync(join(SRC, d))) { const p = d ? `${d}/${n}` : n; if (statSync(join(SRC, p)).isDirectory()) barrer(p); else if (p.endsWith('.js')) archivos.push(p); } })('');
const quienes = archivos.filter((p) => /esCuentaDelDueno/.test(pelar(leer(p)))).sort();
eq(quienes, ['app.js', 'features/history-data.js', 'features/primeros-pasos.js', 'features/tapas-propias.js'], '`esCuentaDelDueno` se usa solo donde se muestra u oculta');
const hdata = pelar(leer('features/history-data.js'));
eq((hdata.match(/esCuentaDelDueno/g) || []).length, 2, 'en history-data.js: la definición y el export. Ningún camino que entregue datos la llama');
eq((pelar(leer('features/tapas-propias.js')).match(/esCuentaDelDueno\(/g) || []).length, 1, 'en tapas-propias.js: una, en `cuantasFaltan()`');
ok(!/tapas-propias/.test(hdata), 'history-data.js no importa el módulo de las tapas');
const loadOne = (s) => { const i = s.indexOf('async function loadOne('); return i < 0 ? '' : s.slice(i, s.indexOf('\n}\n', i)); };
eq(sha(loadOne(leer('features/history-data.js'))), 'cad26911fc33c3cbe1c6c7647a8b8f9aafa788de1aefb75e875822b182e554cd', '🔴 el candado de `loadOne()`, letra por letra el de a881914e');
ok(/\['primeros_pasos_oculto_v1', 'features\/primeros-pasos\.js'/.test(leer('util/copia-completa.js')), 'la clave de «Ocultar» está en el CENSO');
ok(!/'local_[^']*albumes|history_albumes/.test(pelar(leer('util/copia-completa.js')) + pelar(leer('util/limpiar-cache.js'))) && /p\('idb', 'local_'/.test(leer('util/copia-completa.js')), '`local_<uid>_history_albumes` la cubre el prefijo `local_`, sin fila propia');
ok(!/~190 (de|peticiones)/.test(pelar(leer('features/dashboard.js'))), 'el Dashboard no dice «~190»');

const L = leer('util/limpiar-cache.js');
ok(/CONSERVAR_PREFIJOS\s*=\s*[\s\S]{0,200}LOCAL_HISTORY_PREFIX/.test(L) && /LOCAL_HISTORY_PREFIX = 'local_';/.test(leer('history-keys.js')), '«Limpiar caché» conserva todo lo de `local_`');

console.log(`\n${pasaron} asserts OK · ${fallaron} fallaron`);
if (fallaron) process.exit(1);
