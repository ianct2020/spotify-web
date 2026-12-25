// `#recs` con los más escuchados de Spotify y los parecidos de Deezer (v=399, tanda 167).
//
// `features/recommendations.js` y `util/recs-similares.js` REALES, con `dobles/loader-t132.mjs`. Datos INVENTADOS.
//   1. el orden, contra una cuenta a mano;  2. falla 1 de 5 y se dice;  3. fallan 3 seguidos y corta;
//   4. fallan todos y no hay lista;  5. `getMyTop` falla o viene vacío;  6. los ids que ahorran búsquedas.
// `RAIZ_T167` corre el código de otra copia: contra 971085da (v=398), rojo con asserts.

import { register } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

register('./dobles/loader-t132.mjs', pathToFileURL(import.meta.filename));
const RAIZ = resolve(process.env.RAIZ_T167 || join(dirname(fileURLToPath(import.meta.url)), '..'));
let bien = 0, mal = 0;
function ok(cond, nombre) { console.log(`  ${cond ? '✓' : '✗'} ${nombre}`); cond ? bien++ : mal++; }
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const plano = (h) => String(h).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const avisos = [];
console.warn = (...a) => avisos.push(a.map((x) => x?.message ?? String(x)).join(' '));
const setTimeoutReal = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...r) => setTimeoutReal(f, 0, ...r);

const elementos = new Map();
const elemento = (id) => {
  if (!elementos.has(id)) {
    const el = { id, innerHTML: '', textContent: '', style: {}, disabled: false, addEventListener() {}, querySelector: () => ({ textContent: '' }),
      querySelectorAll: (sel) => (sel !== '.art-card-pick' ? [] : (el.picks = [...el.innerHTML.matchAll(/class="art-card-pick" data-idx="(\d+)"/g)].map((m) => ({ dataset: { idx: m[1] } })))) };
    elementos.set(id, el);
  }
  return elementos.get(id);
};
globalThis.document = { getElementById: elemento, querySelectorAll: () => [], addEventListener() {} };

const R = await import(pathToFileURL(join(RAIZ, 'src/js/features/recommendations.js')).href);
const TOP = ['Mio Uno', 'Mio Dos', 'Mio Tres', 'Mio Cuatro', 'Mio Cinco'].map((name) => ({ name, playcount: 1 }));
const par = (...nombres) => nombres.map((name, i) => ({ name, id: `id-${name}`, puesto: i + 1, match: 0.1 }));
const PARECIDOS = {
  'Mio Uno': par('Ya Gusta', 'Uno Solo', 'Doble Bajo'),
  'Mio Dos': par('Mio Uno', 'Triple', 'Doble Alto'),
  'Mio Tres': par('Triple', 'Doble Alto'),
  'Mio Cuatro': par('Triple', 'Doble Bajo'),
  'Mio Cinco': par('Otro Solo'),
};
async function generar({ top = TOP, falla = () => false } = {}) {
  elementos.clear();
  avisos.length = 0;
  const s = globalThis.__T132 = {
    llamadas: [], pedidosTop: [], pedidos: [], top, topTracks: async (...a) => { s.temas = a; return []; },
    likes: [{ track: { uri: 'spotify:track:inventado', artists: [{ name: 'Ya Gusta' }] } }],
    similares: async (n) => { s.pedidos.push(n); if (falla(n)) throw new Error('Deezer 4: inventado'); return PARECIDOS[n]; },
  };
  R.render(elemento('contenedor'));
  await elemento('recs-run-btn').onclick?.();
  const html = elemento('recs-panel').innerHTML;
  return { html, texto: plano(html), s, nombres: [...html.matchAll(/class="smart-card-title"[^>]*>([^<]*)</g)].map((m) => m[1]) };
}

console.log('[1] el orden');
{
  const v = await generar();
  // Cuántos lo tienen y, a igualdad, la suma de (31 − puesto del tuyo) × (21 − puesto del parecido):
  //   Triple      3 · Dos 29×19 + Tres 28×20 + Cuatro 27×20 = 551 + 560 + 540
  //   Doble Bajo  2 · Uno 30×18 + Cuatro 27×19 = 540 + 513 = 1.053
  //   Doble Alto  2 · Dos 29×18 + Tres 28×19 = 522 + 532 = 1.054   ← gana por uno
  //   Uno Solo    1 · 30×19 = 570      Otro Solo 1 · 26×20 = 520
  //   «Ya Gusta» está en los me gusta y «Mio Uno» es uno de los tuyos: afuera.
  ok(igual(v.nombres, ['Triple', 'Doble Alto', 'Doble Bajo', 'Uno Solo', 'Otro Solo']), `el de la cuenta a mano (${v.nombres.join(', ')})`);
  ok(igual(v.s.pedidosTop, [['artists', 'medium_term', 30]]), `un solo getMyTop, de 6 meses y 30 artistas (${JSON.stringify(v.s.pedidosTop)})`);
  ok(!/no ha contestado/.test(v.texto) && avisos.length === 0, 'si contestó por todos, ningún aviso');
  const pick = elemento('recs-panel').picks?.[0];
  await pick?.onclick();
  ok(igual(v.s.temas, ['Triple', 30, 'id-Triple']), `tocar a uno pide sus temas con su id, sin buscarlo (${JSON.stringify(v.s.temas)})`);
  ok(/Deezer no tiene temas de «Triple»\./.test(elemento('recs-tracks').innerHTML), 'sin temas: «Deezer no tiene temas de…»');
  v.s.topTracks = async () => { throw new Error('deezer timeout'); };
  await pick?.onclick();
  ok(/Deezer no ha contestado\. Vuelve a intentarlo\./.test(elemento('recs-tracks').innerHTML) && avisos.some((a) => /deezer timeout/.test(a)), 'si no contesta: lo dice, con el crudo en la consola');
  const cont = elemento('recs-content').innerHTML;
  ok(/Según lo que más has escuchado en Spotify en los últimos 6 meses\./.test(cont) && !/Usuario:|Cambiar usuario/.test(cont), 'arriba dice de dónde sale, y no hay usuario');
}

console.log('[2] falla 1 de 5');
{
  const v = await generar({ falla: (n) => n === 'Mio Tres' });
  ok(/Deezer no ha contestado por 1 de tus 5 artistas\. (?!Se ha parado)/.test(v.texto), `se dice («${v.texto.slice(0, 70)}»)`);
  ok(v.s.pedidos.length === 5 && v.nombres.length === 5 && v.nombres[0] === 'Triple', `y la lista sale con los demás (${v.nombres.join(', ')})`);
  ok(avisos.some((a) => /Mio Tres/.test(a) && /Deezer 4: inventado/.test(a)), 'el crudo, en la consola');
}

console.log('[3] fallan 3 seguidos');
{
  const v = await generar({ falla: (n) => ['Mio Dos', 'Mio Tres', 'Mio Cuatro'].includes(n) });
  ok(v.s.pedidos.length === 4, `corta: no pregunta por el quinto (${v.s.pedidos.length} pedidos)`);
  ok(/por 3 de tus 5 artistas\. Se ha parado ahí: queda 1 sin preguntar\./.test(v.texto) && igual(v.nombres, ['Uno Solo', 'Doble Bajo']), `lo dice y enseña lo que hay (${v.nombres.join(', ')})`);
  const w = await generar({ falla: (n) => ['Mio Uno', 'Mio Dos', 'Mio Cuatro', 'Mio Cinco'].includes(n) });
  ok(w.s.pedidos.length === 5 && /por 4 de tus 5 artistas/.test(w.texto), `con uno bien en el medio no son 3 seguidos (${w.s.pedidos.length} pedidos)`);
  // Contestó por uno, pero sin nadie nuevo: no se puede decir que ya los tienes a todos.
  const guardado = PARECIDOS['Mio Uno'];
  PARECIDOS['Mio Uno'] = par('Ya Gusta');
  const x = await generar({ falla: (n) => n !== 'Mio Uno' });
  PARECIDOS['Mio Uno'] = guardado;
  ok(/por 3 de tus 5/.test(x.texto) && !/ya tienes a todos/.test(x.texto), `sin nadie nuevo entre los que contestaron: «${x.texto}»`);
}

console.log('[4] fallan todos');
{
  const v = await generar({ falla: () => true });
  ok(v.s.pedidos.length === 3 && !v.nombres.length, `3 pedidos y ninguna lista (${v.s.pedidos.length}, ${v.nombres.length})`);
  ok(/Deezer no ha contestado/.test(v.texto) && !/ya tienes a todos/.test(v.texto), `«${v.texto}»`);
  const w = await generar({ top: TOP.slice(0, 2), falla: () => true });
  ok(/Deezer no ha contestado/.test(w.texto) && !/ya tienes a todos/.test(w.texto), 'también con menos de tres artistas');
}

console.log('[5] tus artistas más escuchados');
{
  let v = await generar({ top: () => { throw new Error('Spotify 500: inventado'); } });
  ok(/No se han podido leer tus artistas más escuchados\./.test(v.texto) && /Spotify 500: inventado/.test(v.texto) && !v.s.pedidos.length, `si fallan: «${v.texto}»`);
  v = await generar({ top: [] });
  ok(/Spotify todavía no tiene tus artistas más escuchados\./.test(v.texto) && !v.s.pedidos.length, `si vienen vacíos: «${v.texto}»`);
}

console.log(`${bien} asserts OK · ${mal} fallos`);
process.exit(mal ? 1 : 0);
