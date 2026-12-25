// El error 33 de Last.fm (v=399, tanda 167): desde el 1/12/2026 pide una cuenta Pro y contesta 403 con `{"error": 33}`.
//
// `api/lastfm.js` REAL con un `fetch` de mentira, y las vistas REALES con `dobles/loader-t167.mjs`. Datos INVENTADOS.
//   1. el escaneo de `#generos`: 1 pedido y 0 guardados; el 29 y el 6, como siempre;
//   2. `#genre`, «Analizar 5»: 1 pedido, no dice «Listo», cuenta los que faltan y nombra los dos botones;
//   3. `#recs`, «Agrupar por estilo»: 1 pedido y agrupa con lo guardado; con un 10, sigue sin agrupar;
//   4. `#rabbit`: la frase, los dos botones y 1 pedido;  5. los textos de `#generos` y del ⚙ (lectura estática).
// `RAIZ_T167` corre el código de otra copia: contra 971085da (v=398), rojo con asserts.

import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

register('./dobles/loader-t167.mjs', pathToFileURL(import.meta.filename));
const RAIZ = resolve(process.env.RAIZ_T167 || join(dirname(fileURLToPath(import.meta.url)), '..'));
const cargar = (p) => import(pathToFileURL(join(RAIZ, p)).href);
const leer = (p) => readFileSync(join(RAIZ, p), 'utf8');
let bien = 0, mal = 0;
function ok(cond, nombre) { console.log(`  ${cond ? '✓' : '✗'} ${nombre}`); cond ? bien++ : mal++; }
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plano = (h) => String(h).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

console.warn = () => {};
const ls = new Map();
globalThis.localStorage = { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => { ls.set(k, String(v)); }, removeItem: (k) => { ls.delete(k); } };
const setTimeoutReal = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...r) => setTimeoutReal(f, 0, ...r);
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true, writable: true });
const elementos = new Map();
const elemento = (id) => {
  if (!elementos.has(id)) elementos.set(id, { id, innerHTML: '', textContent: '', value: '', style: {}, dataset: {}, disabled: false, focus() {}, addEventListener() {}, querySelector: () => ({ textContent: '' }), querySelectorAll: () => [] });
  return elementos.get(id);
};
globalThis.document = { getElementById: elemento, querySelectorAll: () => [], addEventListener() {}, body: {} };

// ── El Last.fm de mentira ────────────────────────────────────────────────────
const PRO = [403, { error: 33, message: 'This API requires a Pro account' }];
const FRASE = 'Last.fm ya no da estos datos gratis: desde diciembre de 2026 pide una cuenta Pro.';
const pedidos = [];
let contesta = () => PRO;
globalThis.fetch = async (u) => {
  const q = new URL(u).searchParams;
  pedidos.push(`${q.get('method')} ${q.get('artist') || q.get('tag')}`);
  const [status, cuerpo] = contesta(q.get('artist') || q.get('tag'));
  return new Response(JSON.stringify(cuerpo), { status });
};
const UID = 'uid-inventado-t132';   // el de `getCurrentUserId` de t132-doble
const etiquetas = (n, tag) => [200, { toptags: { tag: [{ name: tag, count: 100 }], '@attr': { artist: n } } }];
const kv = new Map();
globalThis.__IDB_GENEROS = { kv, escrituras: [] };
const escrituras = () => globalThis.__IDB_GENEROS.escrituras.length;

const GE = await cargar('src/js/util/generos-escaneo.js');
const GA = await cargar('src/js/util/generos-artista.js');
const guardado = (uid, n, tag) => kv.set(GA.claveGeneros(uid, n.toLowerCase()), { uid, nombre: n.toLowerCase(), fuentes: { migrado: null, lastfm: { tags: [{ name: tag, count: 100 }], fecha: 1, artista: n }, musicbrainz: null, statsfm: null } });
for (const n of ['Rec Uno', 'Rec Dos', 'Rec Tres']) guardado(UID, n, 'niebla pop');
const foto = JSON.stringify([...kv]);

console.log('[1] el escaneo de #generos');
{
  const lista = ['Uno', 'Dos', 'Tres', 'Cuatro', 'Cinco', 'Seis', 'Siete', 'Ocho', 'Nueve', 'Diez'].map((nombre) => ({ nombre }));
  const escanear = async (codigos) => {
    let t = 0, n = 0;
    const g = [];
    const r = await GE.escanearGeneros({
      lista, registro: () => null, url: (x) => x,
      pedir: async () => { const c = codigos[Math.min(n++, codigos.length - 1)]; return { status: c === 33 ? 403 : 200, datos: { error: c, message: 'x' } }; },
      guardar: async (x, tags) => { g.push([x, tags]); return true; },
      reloj: { ahora: () => t, esperar: async (ms) => { t += ms; } },
    });
    return { r, n, g };
  };
  const p = await escanear([33]);
  ok(p.n === 1 && p.g.length === 0 && p.r.motivo === 'key' && p.r.codigo === 33, `un 33: 1 pedido, 0 guardados, y para por la clave (${p.n}, ${p.g.length}, ${p.r.motivo} ${p.r.codigo ?? ''})`);
  const c = await escanear([29]);
  ok(c.r.motivo === 'pausa' && c.g.length === 0 && c.n > 1, `un 29 sigue reintentando y pausando (${c.n} pedidos, ${c.r.motivo})`);
  const s = await escanear([6]);
  ok(s.r.motivo === 'completo' && s.n === 10 && s.g.every(([, tags]) => igual(tags, [])), `un 6 sigue siendo «no encontrado»: se guarda [] (${s.g.length})`);
}

console.log('[2] #genre, «Analizar»');
{
  const nombres = ['Gen Uno', 'Gen Dos', 'Gen Tres', 'Gen Cuatro', 'Gen Cinco'];
  globalThis.__T86 = { me: UID, likes: nombres.map((n, i) => ({ track: { uri: `spotify:track:inventado${i}`, name: 'x', artists: [{ name: n }] } })), llamadas: [], etiquetas: 0 };
  const G = await cargar('src/js/features/by-genre.js');
  const L = await cargar('src/js/api/lastfm.js');
  await L.cargarEtiquetas(UID);
  const analizar = async () => {
    elementos.clear();
    elemento('genre-statsfm-btn').textContent = 'Conectar Stats.fm';
    elemento('genre-mb-btn').textContent = 'Enriquecer sin clasificar (MusicBrainz)';
    G.render(elemento('contenedor'));
    for (let i = 0; i < 20 && !elemento('genre-begin-btn').onclick; i++) await new Promise((r) => setTimeoutReal(r, 1));
    await elemento('genre-begin-btn').onclick();
    pedidos.length = 0;
    await elemento('genre-fetch-btn').onclick();
    return plano(elemento('genre-progress-text').innerHTML);
  };
  const e0 = escrituras();
  contesta = () => PRO;
  let texto = await analizar();
  ok(pedidos.length === 1, `con 5 artistas, 1 pedido (${pedidos.length})`);
  ok(!/Listo/.test(texto) && texto.startsWith(FRASE), `no dice «Listo»: «${texto}»`);
  ok(/Se han quedado 5 artistas sin analizar/.test(texto), 'cuenta los que quedaron sin analizar');
  ok(texto.includes('«Conectar Stats.fm»') && texto.includes('«Enriquecer sin clasificar (MusicBrainz)»'), 'y nombra los dos botones, como se llaman ahora');
  ok(escrituras() === e0, 'no guardó nada');
  contesta = (n) => (n === 'Gen Uno' ? [200, { error: 29, message: 'x' }] : n === 'Gen Dos' ? etiquetas(n, 'vals') : PRO);
  texto = await analizar();
  ok(pedidos.length === 3 && /Se han quedado 4 artistas/.test(texto), `si para a mitad (un fallo, uno bien, el 33): 4 sin analizar («${texto.slice(80, 130)}»)`);
  contesta = () => [200, { error: 29, message: 'x' }];
  texto = await analizar();
  ok(pedidos.length === 4 && /^Listo — 4 artistas procesados, 4 errores\.$/.test(texto), `un 29 sigue recorriendo a todos, como siempre («${texto}»)`);
}

console.log('[3] #recs, «Agrupar por estilo»');
{
  const nombres = ['Rec Uno', 'Rec Dos', 'Rec Tres', 'Rec Cuatro', 'Rec Cinco'];
  globalThis.__T132 = { llamadas: [], likes: [], similares: nombres.map((name, i) => ({ name, id: i + 1, puesto: i + 1, match: 1 - i / 10 })) };
  // Este `lastfm.js` es el de verdad: el doble t132 solo pone lo demás.
  const R = await cargar('src/js/features/recommendations.js');
  const agrupar = async () => {
    elementos.clear();
    ls.set('lastfm_username', 'inventado');
    R.render(elemento('contenedor'));
    await elemento('recs-run-btn').onclick?.();
    pedidos.length = 0;
    await elemento('recs-estilo-btn').onclick?.();
    return elemento('recs-panel').innerHTML;
  };
  // En la copia de antes, los más escuchados y los parecidos todavía salen de Last.fm.
  const viejo = { 'user.gettopartists': { topartists: { artist: [{ name: 'Fuente Inventada', playcount: 1 }] } }, 'artist.getsimilar': { similarartists: { artist: nombres.map((name) => ({ name, match: '1' })) } } };
  const conViejo = (f) => { const base = globalThis.fetch; globalThis.fetch = async (u) => { const m = viejo[new URL(u).searchParams.get('method')]; return m ? new Response(JSON.stringify(m)) : base(u); }; return f().finally(() => { globalThis.fetch = base; }); };
  contesta = () => PRO;
  let html = await conViejo(agrupar);
  const estilos = [...html.matchAll(/data-estilo="([^"]+)" aria-pressed="[^"]*">[^<]*<span class="recs-estilo-cuenta">(\d+)</g)].map((m) => [m[1], +m[2]]);
  ok(pedidos.length === 1, `1 pedido (${pedidos.join(', ')})`);
  ok(igual(estilos, [['niebla pop', 3]]), `agrupa con lo guardado (${JSON.stringify(estilos)})`);
  ok(plano(html).includes(FRASE), 'con la frase arriba');
  ok(/2 sin estilo: 2 sin buscar\./.test(plano(html)) && !/paraste/.test(html), 'los que faltan, «sin buscar», sin decir que paraste');
  ok(foto === JSON.stringify([...kv].slice(0, 3)), 'lo que ya estaba guardado queda byte a byte igual');
  // Sin nada guardado: lo dice, sin afirmar que no comparten ninguno.
  globalThis.__T132.similares = nombres.slice(3).map((name, i) => ({ name, id: i + 1, puesto: i + 1, match: 1 }));
  viejo['artist.getsimilar'].similarartists.artist = nombres.slice(3).map((name) => ({ name, match: '1' }));
  html = await conViejo(agrupar);
  ok(plano(html).includes('Con las etiquetas que ya tienes guardadas no sale ningún estilo.'), 'si no sale ningún estilo, lo dice');
  contesta = () => [403, { error: 10, message: 'Invalid API key' }];
  html = await conViejo(agrupar);
  ok(/data-recs-estilo="fallo"/.test(html) && /no acepta la clave de la API \(error 10\)/.test(html), 'un 10 sigue con su texto y sin agrupar');
}

console.log('[4] #rabbit');
{
  const H = await cargar('src/js/features/rabbit-hole.js');
  const explorar = async () => {
    elementos.clear();
    H.render(elemento('contenedor'));
    elemento('rabbit-tag-input').value = 'niebla pop';
    pedidos.length = 0;
    elemento('rabbit-go-btn').onclick();
    for (let i = 0; i < 50 && /spinner/.test(elemento('rabbit-panel').innerHTML); i++) await new Promise((r) => setTimeoutReal(r, 1));
    return elemento('rabbit-panel').innerHTML;
  };
  contesta = () => PRO;
  let html = await explorar();
  ok(igual(pedidos, ['tag.gettopartists niebla pop']) && plano(html).startsWith(FRASE), `la frase, con 1 pedido («${plano(html)}»)`);
  ok(/href="#similar">Artistas similares</.test(html) && /href="#genre">Por género</.test(html), 'y los dos botones');
  contesta = () => [403, { error: 26, message: 'API Key Suspended' }];
  html = await explorar();
  ok(/Last\.fm 26: API Key Suspended/.test(html) && !/href="#similar"/.test(html), 'un 26 sigue con su error de siempre');
}

console.log('[5] una sola frase');
{
  const con = ['by-genre', 'dashboard', 'generos', 'rabbit-hole', 'recommendations'].filter((f) => !/TEXTO_PRO/.test(leer(`src/js/features/${f}.js`)));
  const copiada = ['by-genre', 'dashboard', 'generos', 'rabbit-hole', 'recommendations'].filter((f) => leer(`src/js/features/${f}.js`).includes('pide una cuenta Pro'));
  ok(leer('src/js/api/lastfm.js').includes(`export const TEXTO_PRO = '${FRASE}'`) && !con.length && !copiada.length, `vive en api/lastfm.js y la importan las cinco vistas (sin ella: ${con.join(', ') || 'ninguna'})`);
  ok(/codigoKey === CODIGO_PRO[\s\S]{0,140}Tus géneros ya buscados siguen aquí\./.test(leer('src/js/features/generos.js')), '#generos no manda a intentarlo más tarde');
  ok(!/no hace falta configurar nada/.test(leer('src/js/features/dashboard.js')), 'el ⚙ ya no dice que no hace falta configurar nada');
}

console.log(`${bien} asserts OK · ${mal} fallos`);
process.exit(mal ? 1 : 0);
