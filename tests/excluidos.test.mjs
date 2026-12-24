// Los artistas excluidos (tanda 158): `gen-stats.py` los filtra con una lista privada y se niega a hornear sin ella.
//
// Una lista que NO está en este repo (es público) dice qué artistas no cuentan antes de una fecha. Lo que esta suite cuida:
// que salga justo eso, que nada se hornee si la lista falta, está rota o dejó de coincidir (si no, volverían con el próximo
// export sin avisar), que ningún nombre salga por la consola, y los dos modos de `scripts/excluidos.py`.
//
// 🔴 Todo inventado, y NUNCA escribe en `src/data/`: copia los scripts a una raíz temporal con la forma de la de verdad
// (`<tmp>/repo/scripts`, `<tmp>/repo/src/data`, `<tmp>/fonoteca-migracion/excluidos`) y corre `main()` entero ahí. Las rutas de
// los scripts salen de su propia ubicación, así que no hay forma de que lleguen a los datos reales.
//
// `RAIZ_T158=<carpeta>` lo corre contra otra copia del repo (la de antes, para verlo en rojo).

import { spawnSync } from 'node:child_process';
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = process.env.RAIZ_T158 || join(dirname(fileURLToPath(import.meta.url)), '..');
let bien = 0, mal = 0;
const ok = (c, m, detalle = '') => { if (c) { bien++; console.log(`  ✓ ${m}`); } else { mal++; console.log(`  ✗ ${m}${detalle ? ` — ${detalle}` : ''}`); } };
const igual = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m, `esperaba ${JSON.stringify(b)} y vino ${JSON.stringify(a)}`.slice(0, 400));

const FUERA = 'Zutano Quimérico', FUERA2 = 'Conjunto Perengano';                 // en la lista
const PARECIDOS = ['Zutano Quimerico', 'Fulana Quimérico', 'zutano quimérico', 'Zutano Quimérico y su Conjunto'];   // no están
const OTRO = 'Banda de Siempre';
const CORTE = '2022-01-01T00:00:00Z';
const LISTA = { version: 1, antes_de: CORTE, artistas: [FUERA, FUERA2] };

let serie = 0;
const p = (ts, artista, seg = 180, extra = {}) => ({
  ts, ms_played: seg * 1000,
  master_metadata_track_name: `Tema ${++serie}`,
  master_metadata_album_artist_name: artista,
  master_metadata_album_album_name: `Disco de ${artista}`,
  spotify_track_uri: `spotify:track:inventado${serie}`,
  reason_end: 'trackdone', skipped: false, ...extra,
});
const repetida = p('2021-03-02T10:00:00Z', FUERA);
const ARCHIVOS = [
  [p('2019-05-01T10:00:00Z', OTRO), p('2019-05-01T11:00:00Z', FUERA2), p('2020-02-01T10:00:00Z', FUERA, 10)],
  [repetida, p('2021-03-02T11:00:00Z', OTRO), ...PARECIDOS.map((a, i) => p(`2021-04-0${i + 1}T10:00:00Z`, a)),
    { ts: '2021-05-01T10:00:00Z', ms_played: 900000, master_metadata_track_name: null, master_metadata_album_artist_name: null,
      master_metadata_album_album_name: null, spotify_track_uri: null, episode_name: 'Un episodio', reason_end: 'trackdone', skipped: false }],
  // La misma fila en dos archivos (el export los solapa), y los dos lados del corte.
  [repetida, p('2021-12-31T23:59:59Z', FUERA), p(CORTE, FUERA, 60), p('2024-06-01T10:00:00Z', FUERA, 120), p('2024-06-02T10:00:00Z', OTRO)],
];
const esExcluida = (r) => [FUERA, FUERA2].includes(r.master_metadata_album_artist_name) && Date.parse(r.ts) < Date.parse(CORTE);
const CON_URI = 13, EXCLUIDAS = 4;   // a mano, sin la repetida: 3 + 6 + 4; y 1 + 1 + 1 + 1

const tmp = mkdtempSync(join(tmpdir(), 't158-excluidos-'));
const repo = join(tmp, 'repo'), datos = join(repo, 'src/data'), entrada = join(tmp, 'export');
const listaPorDefecto = join(tmp, 'fonoteca-migracion/excluidos/artistas.json');
const leer = (...r) => JSON.parse(readFileSync(join(...r), 'utf8'));
let n = 0;
const nueva = (nombre = 'salida') => { const d = join(tmp, `${nombre}-${++n}`); mkdirSync(d); return d; };
const correr = (script, args = [], env = {}) => {
  const e = { ...process.env, FONOTECA_HISTORY_DIR: entrada, PYTHONDONTWRITEBYTECODE: '1', ...env };
  if (!('FONOTECA_EXCLUIDOS' in env)) delete e.FONOTECA_EXCLUIDOS;
  if (!('FONOTECA_OUT_DIR' in env)) delete e.FONOTECA_OUT_DIR;
  return spawnSync('python3', [join(repo, 'scripts', script), ...args], { cwd: tmp, encoding: 'utf8', timeout: 60000, env: e });
};
const hornear = (env = {}) => { const salida = nueva(); return { salida, r: correr('gen-stats.py', [], { FONOTECA_OUT_DIR: salida, ...env }) }; };
const JSONS = ['history-stats', 'history-track-plays', 'history-listened-albums', 'history-skip-stats', 'history-track-detail',
  'history-records', 'history-artist-tracks', 'history-days-local'];
const horneado = (dir) => JSONS.map((f) => { const ruta = join(dir, `${f}.json`); if (!existsSync(ruta)) return `falta ${f}`; const j = leer(ruta); delete j.generated_at; return j; });
const sinNombres = (r) => ![FUERA, FUERA2].some((x) => `${r.stdout}${r.stderr}`.includes(x));
const listaRota = (contenido) => { const f = join(nueva('lista'), 'l.json'); writeFileSync(f, typeof contenido === 'string' ? contenido : JSON.stringify(contenido)); return f; };

try {
  mkdirSync(join(repo, 'scripts'), { recursive: true }); mkdirSync(datos, { recursive: true });
  mkdirSync(dirname(listaPorDefecto), { recursive: true }); mkdirSync(entrada);
  for (const f of ['gen-stats.py', 'excluidos.py']) if (existsSync(join(RAIZ, 'scripts', f))) copyFileSync(join(RAIZ, 'scripts', f), join(repo, 'scripts', f));
  writeFileSync(listaPorDefecto, JSON.stringify(LISTA));
  for (let i = 0; i < 19; i++) writeFileSync(join(entrada, `Streaming_History_Audio_${String(i).padStart(2, '0')}.json`), JSON.stringify(ARCHIVOS[i] || [], null, 2));
  const original = readdirSync(entrada).sort().map((f) => [f, readFileSync(join(entrada, f), 'utf8')]);

  console.log('\n1. Sale lo anterior al corte; lo del instante exacto y lo de después queda');
  const con = hornear();
  igual(con.r.status, 0, 'hornea con la lista de la ruta por defecto (el repo privado, al lado)');
  const at = existsSync(join(con.salida, 'history-artist-tracks.json')) ? leer(con.salida, 'history-artist-tracks.json').totals : {};
  igual(at[FUERA]?.slice(0, 2), [2, 3], 'del artista quedan 2 plays y 3 min: el instante exacto del corte y 2024');
  igual(at[FUERA]?.[5], '2022-01-01', 'y su primera vez es el día del corte');
  ok(!(FUERA2 in at) && OTRO in at, 'el que solo tenía plays viejos desapareció; el que no está en la lista sigue');
  const totales = existsSync(join(con.salida, 'history-stats.json')) ? leer(con.salida, 'history-stats.json').totals : {};
  igual(totales.plays_raw, CON_URI - EXCLUIDAS, 'las crudas son todas menos las 4 excluidas (la de 10 s también sale)');
  ok(/artistas excluidos: 4 reproducciones afuera, de 2 nombres/.test(con.r.stdout), 'dice cuántas sacó y de cuántos nombres');
  ok(con.r.status === 0 && /artistas excluidos/.test(con.r.stdout) && sinNombres(con.r), 'y no dice cuáles');

  console.log('\n2. Un nombre parecido queda');
  igual(PARECIDOS.map((a) => at[a]?.[0]), [1, 1, 1, 1], 'sin tilde, con el mismo apellido, en minúsculas y con cola: los cuatro siguen');

  console.log('\n3. Sin una lista buena no se hornea');
  const fantasma = 'Mengano Fantasma';
  const casos = [
    ['no está', join(tmp, 'no-existe.json'), /no pude leer la lista/],
    ['no es JSON', listaRota(`{"artistas": ["${FUERA}"`), /no pude leer la lista/],
    ['otra versión', listaRota({ ...LISTA, version: 2 }), /mal formada/],
    ['sin artistas', listaRota({ ...LISTA, artistas: [] }), /mal formada/],
    ['una entrada que no es texto', listaRota({ ...LISTA, artistas: [FUERA, 7] }), /mal formada/],
    ['un nombre repetido', listaRota({ ...LISTA, artistas: [FUERA, FUERA2, FUERA] }), /mal formada/],
    ['la fecha mal escrita', listaRota({ ...LISTA, antes_de: '2022-01-01' }), /mal formada/],
    ['sin fecha', listaRota({ version: 1, artistas: [FUERA] }), /mal formada/],
    ['un nombre que no aparece', listaRota({ ...LISTA, artistas: [FUERA, fantasma, FUERA2] }), /1 nombre\(s\).*Posiciones en la lista \(desde 1\): 2\./],
    ['un nombre que solo aparece después del corte', listaRota({ ...LISTA, antes_de: '2019-06-01T00:00:00Z' }), /1 nombre\(s\).*Posiciones en la lista \(desde 1\): 1\./],
  ];
  for (const [nombre, lista, mensaje] of casos) {
    const { salida, r } = hornear({ FONOTECA_EXCLUIDOS: lista });
    igual([r.status, readdirSync(salida).length], [2, 0], `${nombre}: código 2 y nada escrito`);
    ok(mensaje.test(r.stderr) && /NO se escribió ningún archivo/.test(r.stderr), `${nombre}: lo dice`, r.stderr.slice(0, 200));
    ok(r.status === 2 && sinNombres(r) && !`${r.stdout}${r.stderr}`.includes(fantasma), `${nombre}: sin ningún nombre en la consola`);
  }

  console.log('\n4. `ninguno` hornea entero, y avisa');
  const entero = hornear({ FONOTECA_EXCLUIDOS: 'ninguno' });
  igual(entero.r.status, 0, 'hornea');
  igual(leer(entero.salida, 'history-stats.json').totals.plays_raw, CON_URI, 'con todas las reproducciones');
  ok(/FONOTECA_EXCLUIDOS=ninguno/.test(entero.r.stderr), 'y lo avisa por stderr');

  console.log('\n5. La guarda de «menos reproducciones que las horneadas» mira el export entero');
  writeFileSync(join(datos, 'history-stats.json'), JSON.stringify({ totals: { plays_raw: CON_URI } }));
  const justo = hornear();
  ok(justo.r.status === 0 && /artistas excluidos: 4/.test(justo.r.stdout), 'con tantas horneadas como trae el export entero, filtra y hornea', justo.r.stderr.slice(0, 200));
  writeFileSync(join(datos, 'history-stats.json'), JSON.stringify({ totals: { plays_raw: CON_URI + 1 } }));
  const menos = hornear();
  ok(menos.r.status === 2 && /faltan 1\./.test(menos.r.stderr) && readdirSync(menos.salida).length === 0, 'con una más, la guarda corta, y cuenta sobre el entero');
  rmSync(join(datos, 'history-stats.json'));

  console.log('\n6. La copia limpia del export');
  const limpia = join(tmp, 'limpia');
  const ex = correr('excluidos.py', ['export', limpia]);
  igual(ex.status, 0, 'se escribe');
  const copia = existsSync(limpia) ? readdirSync(limpia).sort() : [];
  igual(copia, original.map(([f]) => f), 'los mismos archivos, con el mismo nombre');
  igual(copia.map((f) => leer(limpia, f)), original.map(([, t]) => JSON.parse(t).filter((r) => !esExcluida(r))), 'las mismas filas y en el mismo orden, sin las excluidas (el podcast y la repetida ajena quedan)');
  ok(copia.length > 0 && original.every(([f, t]) => readFileSync(join(entrada, f), 'utf8') === t), 'el original quedó byte a byte igual');
  ok(ex.status === 0 && sinNombres(ex), 'sin nombres en la consola');
  const negado = (destino, m) => {
    const antes = existsSync(destino) ? readdirSync(destino) : null;
    const r = correr('excluidos.py', ['export', destino]);
    const despues = existsSync(destino) ? readdirSync(destino) : null;
    ok(r.status === 2 && /✗ excluidos\.py: .*(está dentro de|ya tiene algo adentro)/.test(r.stderr) && JSON.stringify(antes) === JSON.stringify(despues), m, r.stderr.slice(0, 200));
  };
  negado(join(repo, 'copia'), 'se niega dentro del repo');
  negado(join(tmp, 'fonoteca-migracion/copia'), 'y dentro del privado');
  negado(entrada, 'y sobre el export');
  negado(limpia, 'y en una carpeta con algo adentro');
  const sinLista = correr('excluidos.py', ['export', join(tmp, 'otra')], { FONOTECA_EXCLUIDOS: join(tmp, 'no-existe.json') });
  ok(sinLista.status === 2 && /no pude leer la lista/.test(sinLista.stderr) && !existsSync(join(tmp, 'otra')), 'y sin la lista');

  console.log('\n7. Hornear la copia limpia entera da lo mismo que hornear el export con la lista');
  const deLaLimpia = hornear({ FONOTECA_HISTORY_DIR: limpia, FONOTECA_EXCLUIDOS: 'ninguno' });
  ok(deLaLimpia.r.status === 0 && JSON.stringify(horneado(deLaLimpia.salida)) === JSON.stringify(horneado(con.salida)), 'los ocho JSON, iguales');
  ok(JSON.stringify(horneado(entero.salida)) !== JSON.stringify(horneado(con.salida)), 'y distintos de los del export sin filtrar (la comparación mira algo)');

  console.log('\n8. `sugerencias` saca solo lo que corresponde');
  cpSync(con.salida, datos, { recursive: true });
  const filas = [
    { a: 'Un disco', ar: OTRO, u: 'x', dt: 4, min: 30, y1: 2024, img: null },
    { a: 'Un disco que se fue', ar: FUERA, u: 'x', dt: 9, min: 80, y1: 2021 },
    { a: `Disco de ${FUERA}`, ar: FUERA, u: 'x', dt: 5, min: 40, y1: 2024 },          // sigue en `albums`
    { a: `Disco de ${FUERA2}`, ar: FUERA2, u: 'x', dt: 5, min: 40, y1: 2019 },
    { a: 'Un disco que ya no está', ar: PARECIDOS[0], u: 'x', dt: 5, min: 40, y1: 2021 },   // no es de la lista
  ];
  const cabeza = { _format: 'inventado', _totalAlbums: 99, minDistinctTracks: 3 };
  const ruta = join(datos, 'listening-history.json');
  writeFileSync(ruta, JSON.stringify({ ...cabeza, albums: filas, coversBaked: 3 }));
  const su = correr('excluidos.py', ['sugerencias']);
  igual(su.status, 0, 'corre');
  igual(readFileSync(ruta, 'utf8'), JSON.stringify({ ...cabeza, albums: [filas[0], filas[2], filas[4]], coversBaked: 3 }), 'quedan las otras tres, idénticas y en orden, y el resto del archivo no cambia');
  ok(su.status === 0 && /2 filas afuera, quedan 3/.test(su.stdout) && sinNombres(su), 'dice cuántas, y no cuáles');
  const conEspacios = JSON.stringify({ albums: filas }, null, 2);
  writeFileSync(ruta, conEspacios);
  const raro = correr('excluidos.py', ['sugerencias']);
  ok(raro.status === 2 && /byte a byte/.test(raro.stderr) && readFileSync(ruta, 'utf8') === conEspacios, 'si el archivo no se puede reescribir igual, no lo toca');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

console.log(`\n  ${bien} asserts OK, ${mal} fallos`);
process.exit(mal ? 1 : 0);
