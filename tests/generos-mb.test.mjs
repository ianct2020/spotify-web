// Los géneros desde MusicBrainz (v=400, tanda 168): de quién son las etiquetas, qué se guarda y a qué ritmo.
//
// `util/generos-mb.js`, `util/generos-escaneo.js`, `util/generos-artista.js` y `util/mapa-escaneo.js` REALES, contra un
// MusicBrainz, un reloj, una IndexedDB y un `navigator.locks` de mentira. Artistas y etiquetas INVENTADOS, sin red.
//
//   1. elegir al artista: nunca el primero a ciegas;     2. qué etiquetas entran, y en qué orden;
//   3. qué se guarda: un vacío no pisa nada;             4. un fallo no se guarda nunca, y a los 8 se pausa;
//   5. a quién le falta;                                 6. el ritmo y el candado de `#mapa`;
//   7. lo que guardó otra pestaña no se pierde.
//
// `RAIZ_T168` corre el código de otra copia con este test: contra v=399 da rojo assert por assert (el escaneo de esa
// versión le habla a Last.fm).

import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const RAIZ = resolve(process.env.RAIZ_T168 || join(dirname(fileURLToPath(import.meta.url)), '..'));
const cargar = async (p) => { try { return await import(pathToFileURL(join(RAIZ, 'src/js', p)).href); } catch (e) { console.log(`  (no se pudo importar ${p}: ${e.message})`); return {}; } };
let bien = 0, mal = 0;
const ok = (c, n) => { console.log(`  ${c ? '✓' : '✗'} ${n}`); c ? bien++ : mal++; };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const B = await cargar('util/generos-mb.js');
const G = await cargar('util/generos-escaneo.js');
const A = await cargar('util/generos-artista.js');
const M = await cargar('util/mapa-escaneo.js');

const UID = 'uid-inventado';
const T = (name, count = 1) => ({ name, count });
const art = (id, name, tags = [], mas = {}) => ({ id, name, 'sort-name': name, tags, ...mas });

// `artistas`, `alias` y `grabaciones`: nombre → lo que contesta (una lista; un número es un status; 'red', un corte;
// `{ cuerpo }`, un 200 raro). Un array de respuestas `[[...], ...]` no hace falta: `vez` permite variarla.
function crearMB({ artistas = {}, alias = {}, grabaciones = {}, vez = null } = {}) {
  const log = [];
  return {
    log,
    async pedir(url, { signal } = {}) {
      const u = new URL(url);
      const q = u.searchParams.get('query') || '';
      const nombre = [...q.matchAll(/artist:"((?:[^"\\]|\\.)*)"/g)][0]?.[1] ?? u.searchParams.get('artist');
      const tipo = u.pathname.endsWith('/recording/') ? 'grabacion' : / OR alias:/.test(q) ? 'alias' : 'busqueda';
      log.push({ tipo, nombre, q });
      if (signal?.aborted) throw Object.assign(new Error('abortado'), { name: 'AbortError' });
      const r = vez?.(log.length, nombre, tipo) ?? { grabacion: grabaciones, alias, busqueda: artistas }[tipo][nombre] ?? [];
      if (r === 'red') throw new TypeError('Failed to fetch');
      if (typeof r === 'number') return { status: r, datos: null };
      if (r.cuerpo !== undefined) return { status: 200, datos: r.cuerpo };
      return { status: 200, datos: tipo === 'grabacion' ? { recordings: r.map((ids) => ({ 'artist-credit': [].concat(ids).map((id) => ({ artist: { id } })) })) } : { artists: r } };
    },
  };
}

const reloj = () => { const r = { t: 0, ahora: () => r.t, esperar: async (ms) => { r.t += ms; } }; return r; };
let fecha = 1000;
async function almacen(regs = {}) {
  const kv = new Map();
  for (const [n, f] of Object.entries(regs)) kv.set(A.claveGeneros(UID, n), reg(n, f));
  const al = A.crearAlmacenGeneros({
    leerRango: async (p) => [...kv].filter(([k]) => k.startsWith(p)), escribir: async (k, v) => { kv.set(k, structuredClone(v)); },
    escribirVarios: async () => {}, leerMarca: async () => ({}), leerBlob: () => ({}), ahora: () => ++fecha, avisar: () => {},
  });
  await al.cargar(UID);
  return { al, kv };
}
const reg = (nombre, f = {}) => ({ uid: UID, nombre: nombre.toLowerCase(), fuentes: { migrado: null, lastfm: null, musicbrainz: null, statsfm: null, ...f } });

/** Corre el escaneo de verdad. `lista`: `[nombre, tema]`. */
async function correr(lista, mbDe, { regs = {}, mapa = null, ...mas } = {}) {
  const { al, kv } = await almacen(regs);
  const mb = crearMB(mbDe), r = reloj(), comienzos = [];
  let fin;
  try {
    fin = await G.escanearGeneros({
      lista: lista.map(([nombre, tema = null]) => ({ nombre, tema })), registro: al.registro, mapa,
      // Lo que pedía v=399, para que ahí dé rojo por lo que hace y no por reventar.
      url: (n) => `https://ws.audioscrobbler.com/2.0/?artist=${encodeURIComponent(n)}`,
      pedir: mb.pedir, reloj: r, guardar: (n, tags, extra) => al.guardar(n, tags, 'musicbrainz', extra && typeof extra === 'object' ? extra : null),
      onPeticion: (p) => comienzos.push(p.comienzo), ...mas,
    });
  } catch (e) { fin = { motivo: `tiró: ${e.message}` }; }
  const de = (n) => kv.get(A.claveGeneros(UID, n))?.fuentes.musicbrainz ?? null;
  return { fin, al, kv, log: mb.log, comienzos, de, tipos: mb.log.map((l) => l.tipo) };
}
const nombres = (f) => f?.tags?.map((t) => t.name) ?? null;

console.log('[1] De quién son las etiquetas');
{
  let r = await correr([['Faro Uno']], { artistas: { 'Faro Uno': [art('a', 'Faro Uno', [T('polka lunar', 3)])] } });
  ok(igual(nombres(r.de('Faro Uno')), ['polka lunar']) && r.de('Faro Uno').clase === 'unico' && r.de('Faro Uno').mbid === 'a' && r.log.length === 1, 'uno solo se llama así: sus etiquetas, con un pedido');

  r = await correr([['Faro Uno']], { artistas: { 'Faro Uno': [art('x', 'Faro Uno y Los Otros', [T('ajena')]), art('a', 'faro uno', [T('polka lunar')])] } });
  ok(igual(nombres(r.de('Faro Uno')), ['polka lunar']) && r.de('Faro Uno').mbid === 'a', 'el primero de la lista es OTRO: se elige al que se llama igual');

  const dos = [art('a', 'Gemelos', [T('ajena', 9)], { country: 'UY' }), art('b', 'Gemelos', [T('vals raro', 2)], { country: 'UY' })];
  r = await correr([['Gemelos', 'Su Tema - En Vivo']], { artistas: { Gemelos: dos }, grabaciones: { Gemelos: [['b'], ['b', 'z']] } });
  ok(igual(nombres(r.de('Gemelos')), ['vals raro']) && r.de('Gemelos').clase === 'desempatado' && igual(r.tipos, ['busqueda', 'grabacion']), 'dos del mismo país: el que firma tu tema');
  ok(/recording:"Su Tema"/.test(r.log[1]?.q ?? ''), 'y el tema se busca limpio, como en #mapa');

  r = await correr([['Gemelos', 'Su Tema']], { artistas: { Gemelos: dos }, grabaciones: { Gemelos: [['a'], ['b']] } });
  ok(r.de('Gemelos')?.clase === 'ambiguo' && igual(r.de('Gemelos').tags, []), 'si lo firman los dos, no se sabe: sin etiquetas y con la marca');

  const sinTema = new Set();
  r = await correr([['Gemelos'], ['Faro Uno']], { artistas: { Gemelos: dos, 'Faro Uno': [art('f', 'Faro Uno', [T('polka')])] } }, { sinTema });
  ok(r.kv.size === 1 && r.de('Faro Uno') && igual([...sinTema], ['Gemelos']) && r.tipos.length === 2, 'dos y ningún tema: no se guarda nada de él, se anota, y se sigue');

  const enMapa = (mas) => ({ v: 1, nombre: 'Gemelos', candidatos: dos.map((d) => ({ ...d, aliases: [], country: d.id === 'a' ? 'UY' : 'CL' })), grabacion: { titulo: 'Otro', ids: ['b'] }, respaldo: null, ...mas });
  r = await correr([['Gemelos']], { artistas: { Gemelos: dos } }, { mapa: { artistas: new Map([['Gemelos', enMapa()]]), areas: new Map() } });
  ok(r.de('Gemelos')?.clase === 'mapa' && r.de('Gemelos').mbid === 'b' && r.log.length === 1, 'sin tema propio, vale el que ya resolvió #mapa');
  r = await correr([['Gemelos', 'Su Tema']], { artistas: { Gemelos: dos } }, { mapa: { artistas: new Map([['Gemelos', enMapa()]]), areas: new Map() } });
  ok(igual(nombres(r.de('Gemelos')), ['vals raro']) && r.de('Gemelos').clase === 'mapa' && r.log.length === 1, 'el que ya resolvió #mapa: sin volver a buscar el tema');

  const solo = { v: 1, nombre: 'Faro Uno', candidatos: [{ ...art('a', 'Faro Uno'), aliases: [], country: 'UY' }], grabacion: { titulo: 'Su Tema', ids: ['otro'] }, respaldo: null };
  r = await correr([['Faro Uno', 'Su Tema']], { artistas: { 'Faro Uno': [art('a', 'Faro Uno', [T('ajena')])] } }, { mapa: { artistas: new Map([['Faro Uno', solo]]), areas: new Map() } });
  ok(r.de('Faro Uno')?.clase === 'sin-confirmar' && igual(r.de('Faro Uno').tags, []) && r.log.length === 0, 'el que #mapa no corroboró no se usa, y no cuesta ningún pedido');

  r = await correr([['Nombre Viejo']], { artistas: { 'Nombre Viejo': [art('q', 'Nombre Viejo Tributo', [T('ajena')])] }, alias: { 'Nombre Viejo': [art('n', 'Nombre Nuevo', [T('jota')], { aliases: [{ name: 'Nombre Viejo' }] })] } });
  ok(igual(nombres(r.de('Nombre Viejo')), ['jota']) && igual(r.tipos, ['busqueda', 'alias']), 'nadie se llama así: se busca por alias, con la misma regla');
  r = await correr([['Nadie Así']], {});
  ok(r.de('Nadie Así')?.clase === 'sin-candidato' && igual(r.tipos, ['busqueda', 'alias']), 'y si tampoco, queda dicho');
}

console.log('[2] Las etiquetas');
{
  const r = await correr([['Faro Uno']], { artistas: { 'Faro Uno': [art('a', 'Faro Uno', [T('Uno', 1), T('Cero', 0), T('Muchos', 7), T('Menos', -2), T('Dos', 2)])] } });
  ok(igual(r.de('Faro Uno')?.tags, [T('muchos', 7), T('dos', 2), T('uno', 1)]), `con un voto o más, en minúsculas y de más a menos (${JSON.stringify(r.de('Faro Uno')?.tags)})`);
}

console.log('[3] Un vacío no pisa nada');
{
  const lastfm = { tags: [T('british', 90)], fecha: 5 };
  const viejo = { tags: [T('canadian', 11)], fecha: 6 };   // del botón a ciegas: sin marca y sin género
  const regs = { 'Faro Uno': { lastfm, musicbrainz: viejo }, Gemelos: { musicbrainz: viejo }, 'Nadie Así': { musicbrainz: viejo } };
  let r = await correr([['Faro Uno'], ['Gemelos', 'Su Tema'], ['Nadie Así']], { artistas: { 'Faro Uno': [art('a', 'Faro Uno')], Gemelos: [art('a', 'Gemelos', [T('x')]), art('b', 'Gemelos')] } }, { regs });
  for (const [n, que] of [['Faro Uno', 'vacía'], ['Gemelos', 'ambigua'], ['Nadie Así', 'sin nadie']]) {
    ok(igual(r.de(n)?.tags, viejo.tags) && r.de(n).regla === 1, `respuesta ${que}: se conservan las que había, con la marca`);
  }
  ok(igual(r.kv.get(A.claveGeneros(UID, 'Faro Uno')).fuentes.lastfm, lastfm) && r.de('Faro Uno')?.regla === 1, 'y lo de Last.fm, igual');
  r = await correr([['Faro Uno']], { artistas: { 'Faro Uno': [art('a', 'Faro Uno', [T('polka')])] } }, { regs });
  ok(igual(nombres(r.de('Faro Uno')), ['polka']) && igual(r.kv.get(A.claveGeneros(UID, 'Faro Uno')).fuentes.lastfm, lastfm), 'con etiquetas, reemplaza lo de MusicBrainz y nada más');
}

console.log('[4] Un fallo no se guarda');
{
  for (const [que, f] of [['503', 503], ['429', 429], ['un corte', 'red'], ['un cuerpo raro', { cuerpo: { error: 'inventado' } }], ['un 200 sin JSON', { cuerpo: null }]]) {
    const r = await correr([['Faro Uno'], ['Faro Dos']], { vez: () => f });
    ok(r.fin.motivo === 'pausa' && r.log.length === 8 && r.kv.size === 0 && r.log.every((l) => l.nombre === 'Faro Uno'), `${que}: el mismo pedido, 8 veces, pausa y nada guardado (${r.fin.motivo}, ${r.log.length}, ${r.kv.size})`);
  }
  let r = await correr([['Faro Uno']], { artistas: { 'Faro Uno': [art('a', 'Faro Uno', [T('polka')])] }, vez: (n) => (n < 3 ? 503 : null) });
  ok(igual(r.comienzos, [0, 10_000, 30_000]) && igual(nombres(r.de('Faro Uno')), ['polka']), `dos 503 y a la tercera contesta: espera 10 y 20 s (${r.comienzos})`);
  r = await correr([['Gemelos', 'Su Tema']], { artistas: { Gemelos: [art('a', 'Gemelos', [T('x')]), art('b', 'Gemelos', [T('y')])] }, vez: (n, _, tipo) => (tipo === 'grabacion' ? 503 : null) });
  ok(r.fin.motivo === 'pausa' && r.kv.size === 0 && r.log.length === 9, 'si lo que falla es el tema, tampoco se guarda nada');
  r = await correr([['Faro Uno'], ['Faro Dos']], { artistas: { 'Faro Dos': [art('b', 'Faro Dos', [T('polka')])] }, vez: (n) => (n === 1 ? 400 : null) });
  ok(r.fin.motivo === 'completo' && igual(r.fin.noSePudo, ['Faro Uno']) && r.kv.size === 1, 'un 400 es del artista: sin guardar, y se sigue');
}

console.log('[5] A quién le falta');
{
  const falta = B.faltaBuscar ?? (() => null);
  const mb = (tags, marca) => ({ musicbrainz: { tags, fecha: 1, ...(marca ? { regla: 1, clase: 'unico', mbid: 'a' } : {}) } });
  ok(falta(reg('X', { lastfm: { tags: [T('polka', 50)], fecha: 1 } }), 'X') === false, 'con un género de Last.fm: no');
  ok(falta(reg('X', { lastfm: { tags: [], fecha: 1 } }), 'X') === true, 'Last.fm no lo conocía: sí');
  ok(falta(null, 'X') === true, 'sin registro: sí');
  ok(falta(reg('X', mb([], false)), 'X') === true && falta(reg('X', mb([T('canadian')], false)), 'X') === true, 'lo del botón viejo, sin género: sí');
  ok(falta(reg('X', mb([T('polka')], false)), 'X') === false, 'lo del botón viejo, con género: no');
  ok(falta(reg('X', mb([], true)), 'X') === false, 'con la marca: no, aunque no tenga nada');
  ok(G.yaBuscado(reg('X', mb([], true))) === true && G.yaBuscado(reg('X', mb([], false))) === false, 'y `yaBuscado` cuenta la marca, no el vacío viejo');
  const conMarca = reg('X', mb([], true)), sinMarca = reg('X', { lastfm: { tags: [], fecha: 1 } });
  ok(G.registroConFrescos(() => sinMarca, () => new Map([['x', conMarca]]))('X') === conMarca, '`registroConFrescos` prefiere el que tiene la marca');
  const r = await correr([['Faro Uno'], ['Faro Dos']], {}, { regs: { 'Faro Uno': mb([], true), 'Faro Dos': { lastfm: { tags: [T('polka', 50)], fecha: 1 } } } });
  ok(r.log.length === 0 && r.fin.motivo === 'completo', 'el escaneo no les pide nada a los que ya están');
}

console.log('[6] El ritmo y el candado');
{
  const lista = Array.from({ length: 6 }, (_, i) => [`Faro ${i}`]);
  const r = await correr(lista, {});
  const saltos = r.comienzos.slice(1).map((t, i) => t - r.comienzos[i]);
  ok(r.comienzos.length === 12 && saltos.every((s) => s === 1200), `1.200 ms entre comienzos, también entre los pedidos de un mismo artista (${[...new Set(saltos)]})`);

  // Los dos a la vez, con un `navigator.locks` que da el candado por NOMBRE: el que llega segundo no corre.
  const tomados = new Set();
  const locks = { async request(nombre, op, fn) { if (tomados.has(nombre)) return fn(null); tomados.add(nombre); try { return await fn({ name: nombre }); } finally { tomados.delete(nombre); } } };
  let soltar;
  const mapa = M.conCandado(locks, () => new Promise((res) => { soltar = res; }));
  const generos = await (G.conCandado ?? M.conCandado)(locks, async () => 'corrió');
  soltar('países');
  ok(generos.candado === 'ocupado' && generos.valor === null && (await mapa).candado === 'propio', `con #mapa buscando, la de géneros no corre (${JSON.stringify(generos)})`);
  ok(G.conCandado === undefined && /países o de géneros/.test(G.TEXTO_OCUPADO ?? ''), 'hay un solo `conCandado`, el de mapa-escaneo.js, y el aviso nombra a las dos');
  ok(G.ritmoGuardado?.({ v: 1, uid: UID, peticiones: 9, n503: 0, artistas: 9, msArtistas: 9, msArtistas2: 9 }, UID).artistas === 0
    && G.ritmoGuardado?.(G.ritmoParaGuardar({ v: 1, peticiones: 9, n503: 0, artistas: 9, msArtistas: 9, msArtistas2: 9 }, UID), UID).artistas === 9, 'el ritmo medido con Last.fm se lee como vacío; el nuevo, no');
}

console.log('[7] Lo que guardó otra pestaña');
{
  const { al, kv } = await almacen({ 'Faro Uno': { statsfm: { tags: [T('british')], fecha: 3 } } });
  const frescos = new Map([['faro uno', reg('Faro Uno', { statsfm: { tags: [T('british')], fecha: 3 }, lastfm: { tags: [], fecha: 7 } })], ['ajeno', { ...reg('Ajeno'), uid: 'otro' }]]);
  al.adoptar?.(frescos);
  await al.guardar('Faro Uno', [T('polka')], 'musicbrainz', { regla: 1 });
  const f = kv.get(A.claveGeneros(UID, 'Faro Uno')).fuentes;
  ok(f.lastfm?.fecha === 7 && f.statsfm?.fecha === 3 && igual(nombres(f.musicbrainz), ['polka']), 'guardar no borra lo que la otra pestaña trajo de otra fuente');
  ok(al.registro('Ajeno') === null, 'y no adopta lo de otro usuario');
}

console.log(`\n${mal ? 'FALLÓ' : 'OK'} generos-mb: ${bien} de ${bien + mal} · ${bien + mal} asserts`);
if (mal) process.exit(1);
