// Rabbit hole sin Last.fm (v=400, tanda 168): `util/rabbit.js` y `util/recs-similares.js` REALES, con artistas INVENTADOS y
// un Deezer de mentira. La vista entera, en el banco `rabbit`.
//
// `RAIZ_T168` corre el código de otra copia: contra v=399 (sin `util/rabbit.js`) da rojo assert por assert.

import { pathToFileURL, fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const RAIZ = resolve(process.env.RAIZ_T168 || join(dirname(fileURLToPath(import.meta.url)), '..'));
const cargar = async (p) => { try { return await import(pathToFileURL(join(RAIZ, 'src/js', p)).href); } catch (e) { console.log(`  (no se pudo importar ${p}: ${e.message})`); return {}; } };
let bien = 0, mal = 0;
const ok = (c, n) => { console.log(`  ${c ? '✓' : '✗'} ${n}`); c ? bien++ : mal++; };
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const R = await cargar('util/rabbit.js');
const S = await cargar('util/recs-similares.js');

const g = (genero, ...artistas) => ({ genero, decimas: 1, artistas: artistas.map((nombre) => ({ nombre, decimas: 1 })) });
const GENEROS = [g('hip hop', 'A', 'B', 'C'), g('niebla pop', 'A', 'B', 'D'), g('rnb', 'A', 'B', 'C'), g('niebla rock', 'E'), g('vals', 'C')];

console.log('[1] El género');
{
  const e = R.elegirGenero ?? (() => ({}));
  ok(e(GENEROS, ' Hip-Hop ').elegido === GENEROS[0] && e(GENEROS, 'R&B').elegido === GENEROS[2], 'pasa por la forma canónica: «Hip-Hop» y «R&B» son los tuyos');
  const no = e(GENEROS, 'Niebla');
  ok(no.elegido === null && no.buscado === 'niebla' && igual(no.contienen?.map((x) => x.genero), ['niebla pop', 'niebla rock']), 'uno que no tienes: los tuyos que contienen ese texto');
  ok(igual(e(GENEROS, 'xyz').contienen, []), 'y si no hay ninguno, ninguno');
  ok(igual(R.relacionados?.(GENEROS, GENEROS[0]), [{ genero: 'rnb', n: 3 }, { genero: 'niebla pop', n: 2 }]), 'los relacionados: los que más se repiten entre esos artistas tuyos (2 o más), sin él');
}

const DZ = {
  'Mío Uno': ['Nuevo A', 'Nuevo B', 'Mío Dos', 'Lunare$ Inventado', 'Oculta'],
  'Mío Dos': ['Nuevo C', 'Nuevo B', 'Nuevo A'],
  'Mío Tres': ['Nuevo B', 'Nuevo D'],
};
const HISTORIAL = ['Mío Uno', 'Mío Dos', 'Mío Tres', 'Lunares Inventado'];
const correr = async (mios, caidos = [], dz = DZ) => {
  const pedidos = [];
  const r = R.juntarParecidos ? await R.juntarParecidos({
    mios: mios.map((name) => ({ name })), historial: HISTORIAL, seguir: () => true,
    similares: async (n) => { pedidos.push(n); if (caidos === true || caidos.includes(n)) throw new Error('deezer timeout'); return (dz[n] || []).map((name, i) => ({ name, id: name, puesto: i + 1 })); },
  }) : { recomendados: [], fallos: [], total: 0, sinPreguntar: 0 };
  return { r, pedidos };
};

console.log('[2] Los artistas nuevos');
{
  const { r, pedidos } = await correr(['Mío Uno', 'Mío Dos', 'Mío Tres']);
  // A mano, con 21 − puesto: B = 3 de los míos (19 + 19 + 20 = 58) · A = 2 (20 + 18 = 38) · C = 1 (20) · D = 1 (19) · Oculta = 1 (16).
  ok(igual(r.recomendados.map((x) => [x.name, x.sources.length, x.score]), [['Nuevo B', 3, 58], ['Nuevo A', 2, 38], ['Nuevo C', 1, 20], ['Nuevo D', 1, 19], ['Oculta', 1, 16]]),
    `por cuántos de los tuyos y a igualdad por puesto, contra la cuenta a mano (${JSON.stringify(r.recomendados.map((x) => [x.name, x.score]))})`);
  ok(r.recomendados.length > 0 && !r.recomendados.some((x) => ['Mío Dos', 'Lunare$ Inventado'].includes(x.name)), 'no sale nadie de tu historial, tampoco escrito de otra forma');
  ok(igual(R.aLaVista?.(r.recomendados, (n) => n === 'Oculta').map((x) => x.name), ['Nuevo B', 'Nuevo A', 'Nuevo C', 'Nuevo D']), 'ni los ocultos');
  const muchos = Array.from({ length: 40 }, (_, i) => ({ name: `N${i}` }));
  ok(R.aLaVista?.(muchos, (n) => n === 'N0').length === 30 && R.aLaVista?.(muchos, (n) => n === 'N0').at(-1).name === 'N30', '30 como mucho, y ocultar a uno deja entrar al siguiente');
  ok(igual(pedidos, ['Mío Uno', 'Mío Dos', 'Mío Tres']) && r.traidos === 10, 'una vez por cada uno de los tuyos');
}

console.log('[3] Deezer que no contesta');
{
  const ocho = Array.from({ length: 8 }, (_, i) => `M${i}`);
  const dz = Object.fromEntries(ocho.map((n) => [n, [`De ${n}`]]));
  let { r } = await correr(ocho, ['M3'], dz);
  ok(S.textoSinContestar(r) === 'Deezer no ha contestado por 1 de tus 8 artistas.' && r.recomendados.length === 7 && !S.nadieContesto(r), 'uno de ocho: se dice, y la lista sale con los demás');
  let c = await correr(ocho, ['M2', 'M3', 'M4'], dz);
  ok(c.pedidos.length === 5 && /Se ha parado ahí: quedan 3 sin preguntar/.test(S.textoSinContestar(c.r)), `tres seguidos: corta (${c.pedidos.length} pedidos)`);
  c = await correr(ocho, true, dz);
  ok(c.pedidos.length === 3 && S.nadieContesto(c.r) && c.r.traidos === 0, 'todos: son 3 pedidos y se sabe que no contestó nadie');
  const vista = readFileSync(join(RAIZ, 'src/js/features/rabbit-hole.js'), 'utf8');
  ok(vista.indexOf('if (nadieContesto(r))') > 0 && vista.indexOf('if (nadieContesto(r))') < vista.indexOf('niveles.push(nivel)') && !/lastfmFetch|getTopArtistsByTag|audioscrobbler/.test(vista), 'la vista lo mira antes de armar una lista, y no le pide nada a Last.fm');
}

console.log(`\n${mal ? 'FALLÓ' : 'OK'} rabbit: ${bien} de ${bien + mal} · ${bien + mal} asserts`);
if (mal) process.exit(1);
