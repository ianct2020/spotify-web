// tests/verificar-rehorneado.test.mjs — el control de lo recién horneado (tanda 164)
//
// `scripts/verificar-rehorneado.py` decide si un horneado se publica. Con un export nuevo cambia casi todo, y lo que hay que ver
// es lo que NO puede pasar: que algo de antes falte, baje o cambie, o que vuelva un artista excluido con otro nombre. Un caso por
// cada fila de la tabla de su cabecera, cada uno rojo por SU motivo, más el modo de siempre.
//
// 🔴 Todo inventado, en una carpeta temporal: no lee `src/data/` ni el export.
//   RAIZ_T164=<carpeta> node tests/verificar-rehorneado.test.mjs     contra otra copia del repo (la de antes, en rojo)

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const RAIZ = process.env.RAIZ_T164 || join(dirname(fileURLToPath(import.meta.url)), '..');
let bien = 0, mal = 0;
const ok = (c, m, detalle = '') => { if (c) { bien++; console.log(`  ✓ ${m}`); } else { mal++; console.log(`  ✗ ${m}${detalle ? ` — ${detalle}` : ''}`); } };

// ── El horneado inventado: hasta el 03/02/2026 (la copia) y hasta el 05/02/2026 (el nuevo) ──────────────────────────
const anio = (year, desde, min, extra = {}) => ({ year, min: min.reduce((a, b) => a + b, 0), plays: 9, plays_raw: 12, last_play: `${year}-12-30T10:00:00Z`, days: { from: desde, min }, top_albums: [{ name: 'Disco Uno', artist: 'Banda Vieja', img: null }], ...extra });
const disco = (name, date, min = 20) => ({ name, artist: 'Banda Vieja', date, tracks_that_day: 4, min_that_day: min, img: null });
const copia = () => ({
  'history-stats': { version: 5, generated_at: 'a', totals: { plays_raw: 100, plays_valid: 50, min: 170.5, skip_pct: 40 }, years: [anio(2025, '2025-12-29', [10, 0, 20]), anio(2026, '2026-01-31', [30, 5, 7, 8.5], { last_play: '2026-02-03T22:00:00Z' })] },
  'history-days-local': { version: 1, generated_at: 'a', from: '2025-12-29', min: [10, 0, 20, 30, 5, 7, 8.5] },
  'history-track-plays': { version: 5, generated_at: 'a', tracks: { t1: [10, 2000], t2: [5, 900], corto: [6, 80, 'p'], corto2: [3, 30, 'p'] }, albums: [['Disco Uno', 'Banda Vieja', 10, 2000000, '2025-12-29'], ['Disco Dos', 'Banda Vieja', 5, 900000, '2025-12-31']] },
  'history-artist-tracks': { version: 4, generated_at: 'a', horas: [], artists: {}, totals: { 'Banda Vieja': [12, 40, 2025, 2026, [], '2025-12-29', null, null, null], 'Otra Banda': [3, 9.5, 2026, 2026, [], '2026-01-31', null, null, null] } },
  'history-skip-stats': { version: 5, generated_at: 'a', groups: 2, tracks: { t1: [8, 2, [9000], [], 0, 8, 2], t2: [4, 1, [9000], [], 1, 4, 1] } },
  'history-track-detail': { version: 1, generated_at: 'a', tracks: { t1: { m: { '2025-12': 10 }, f: '2025-12-29', l: '2026-02-01', d: 3, x: 5 } } },
  'history-listened-albums': { version: 2, generated_at: 'a', years: [{ year: 2025, count: 2, albums: [disco('Disco Dos', '2025-12-31'), disco('Disco Uno', '2025-12-31')] }, { year: 2026, count: 1, albums: [disco('Disco Tres', '2026-02-01')] }] },
  'history-records': { version: 3, generated_at: 'a', top_days: [{ date: '2026-01-31', min: 30 }], top_streaks: [{ days: 3 }] },
});
const nuevo = () => {
  const n = copia();
  for (const j of Object.values(n)) j.generated_at = 'b';
  Object.assign(n['history-stats'].totals, { plays_raw: 120, plays_valid: 60, min: 200, skip_pct: 41 });
  Object.assign(n['history-stats'].years[1], { min: 80, plays: 19, last_play: '2026-02-05T22:00:00Z' });
  n['history-stats'].years[1].days.min = [30, 5, 7, 9, 0, 12];
  n['history-days-local'].min = [10, 0, 20, 30, 5, 7, 9, 0, 12];
  const t = n['history-track-plays'];
  t.tracks.t1 = [11, 2200]; t.tracks.t3 = [1, 200]; t.albums[0][2] = 11; t.albums[0][3] = 2200000; t.albums.push(['Disco Nuevo', 'Banda Nueva', 1, 200000, '2026-02-04']);
  t.tracks.corto = [1, 61];   // dejó de tener solo escuchas cortas: se cuenta solo lo válido, y «baja»
  t.tracks.corto2 = [4, 35, 'p'];
  n['history-artist-tracks'].totals['Banda Vieja'][0] = 13;
  n['history-artist-tracks'].totals['Banda Nueva'] = [1, 3.3, 2026, 2026, [], '2026-02-03', null, null, null];   // justo el último día de la copia
  n['history-skip-stats'].tracks.t1 = [9, 2, [9000], [], 5, 9, 2];   // el número de grupo sí se mueve
  n['history-track-detail'].tracks.t2 = { m: {}, f: '', l: '', d: 1, x: 5 };
  n['history-listened-albums'].years[0].albums[0].min_that_day = 20.1;
  n['history-listened-albums'].years[1].albums.unshift(disco('Disco Nuevo', '2026-02-04'));
  n['history-records'].top_streaks = [{ days: 5 }];
  return n;
};

const tmp = mkdtempSync(join(tmpdir(), 't164-verificar-'));
let serie = 0;
const escribir = (jsons) => { const d = join(tmp, String(++serie)); mkdirSync(d); for (const [f, j] of Object.entries(jsons)) if (j !== undefined) writeFileSync(join(d, `${f}.json`), JSON.stringify(j)); return d; };
const exp = join(tmp, 'export'); mkdirSync(exp); writeFileSync(join(exp, 'Streaming_History_Audio_1.json'), '[]');
const correr = (a, b, args) => new Promise((res) => {
  const p = spawn('python3', [join(RAIZ, 'scripts/verificar-rehorneado.py'), '--export', exp, '--respaldo', escribir(a), '--datos', escribir(b), ...args], { env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1', PYTHONIOENCODING: 'utf-8' } });
  let salida = ''; p.stdout.on('data', (x) => { salida += x; }); p.stderr.on('data', (x) => { salida += x; });
  p.on('close', (codigo) => res({ codigo, salida, rojos: salida.split('\n').filter((l) => l.startsWith('  ✗ ')) }));
});
const con = (args, romper = () => {}) => { const a = copia(), b = args.includes('--export-nuevo') ? nuevo() : copia(); romper(b, a); return correr(a, b, args); };

// [qué se rompe, cómo, el motivo que tiene que decir (y el único)]
const N = ['--export-nuevo'];
const ROJOS = [
  ['menos crudas', (b) => { b['history-stats'].totals.plays_raw = 99; }, /totals\.plays_raw no baja \(100 → 99\)/],
  ['menos válidas', (b) => { b['history-stats'].totals.plays_valid = 49; }, /totals\.plays_valid no baja/],
  ['menos minutos', (b) => { b['history-stats'].totals.min = 170.4; }, /totals\.min no baja/],
  ['un año cerrado cambiado', (b) => { b['history-stats'].years[0].plays = 10; }, /1 rutas cambiaron en 2025, un año cerrado: plays/],
  ['un año cerrado que falta', (b) => { b['history-stats'].years.shift(); }, /rutas cambiaron en 2025/],
  ['una tapa de un año cerrado perdida', (b, a) => { a['history-stats'].years[0].top_albums[0].img = 'tapa'; }, /2025, un año cerrado: top_albums\[0\]\.img/],
  ['un día cerrado del último año', (b) => { b['history-stats'].years[1].days.min[1] = 6; }, /1 días cerrados cambiaron en 2026: posición 1: 5 → 6/],
  ['el último día de la copia baja', (b) => { b['history-stats'].years[1].days.min[3] = 8; }, /2026: el último día de la copia no baja \(8\.5 → 8\)/],
  ['menos días en el último año', (b) => { b['history-stats'].years[1].days.min.length = 3; }, /2026: 4 días en la copia, 3 ahora/],
  ['un día local cerrado', (b) => { b['history-days-local'].min[2] = 21; }, /1 días cerrados cambiaron en hora local: posición 2: 20 → 21/],
  ['el último día local baja', (b) => { b['history-days-local'].min[6] = 1; }, /hora local: el último día de la copia no baja/],
  ['otro `from` local', (b) => { b['history-days-local'].from = '2025-12-30'; }, /el mismo `from`/],
  ['menos días locales', (b) => { b['history-days-local'].min.length = 6; }, /hora local: 7 días en la copia, 6 ahora/],
  ['un tema que falta', (b) => { delete b['history-track-plays'].tracks.t2; }, /1 temas de la copia faltan: t2/],
  ['un tema con menos plays', (b) => { b['history-track-plays'].tracks.t2 = [4, 900]; }, /1 temas bajan en plays o en tiempo: t2/],
  ['un tema con menos tiempo', (b) => { b['history-track-plays'].tracks.t2 = [5, 899]; }, /1 temas bajan en plays o en tiempo: t2/],
  ['uno de escuchas cortas que sigue siéndolo y baja', (b) => { b['history-track-plays'].tracks.corto2 = [2, 30, 'p']; }, /1 temas bajan en plays o en tiempo: corto2/],
  ['uno con plays válidas que pasa a escuchas cortas', (b) => { b['history-track-plays'].tracks.t2 = [9, 999, 'p']; }, /1 temas bajan en plays o en tiempo: t2/],
  ['un álbum que falta', (b) => { b['history-track-plays'].albums.splice(1, 1); }, /1 álbumes de la copia faltan: «Disco Dos»/],
  ['un álbum con menos plays', (b) => { b['history-track-plays'].albums[1][2] = 4; }, /1 álbumes bajan/],
  ['un artista que falta', (b) => { delete b['history-artist-tracks'].totals['Otra Banda']; }, /1 artistas de la copia faltan: Otra Banda/],
  ['un artista con menos minutos', (b) => { b['history-artist-tracks'].totals['Otra Banda'][1] = 9.4; }, /1 artistas bajan en plays o en minutos: Otra Banda/],
  ['un artista con otro primer día', (b) => { b['history-artist-tracks'].totals['Otra Banda'][5] = '2026-01-30'; }, /1 artistas cambian su primer día: Otra Banda/],
  ['🔴 un excluido con otro nombre: «nuevo» desde 2021', (b) => { b['history-artist-tracks'].totals['Zutano Quimérico'] = [4, 12, 2021, 2021, [], '2021-03-02', null, null, null]; }, /1 artistas nuevos empiezan ANTES del 2026-02-03 \(¿un excluido con otro nombre\?\): Zutano Quimérico \(desde 2021-03-02\)/],
  ['un artista nuevo sin primer día', (b) => { b['history-artist-tracks'].totals['Sin Fecha'] = [4, 12, 2021, 2021, [], null, null, null, null]; }, /1 artistas nuevos empiezan ANTES/],
  ['un tema que falta en los saltos', (b) => { delete b['history-skip-stats'].tracks.t2; }, /1 temas de la copia faltan: t2/],
  ['menos completas', (b) => { b['history-skip-stats'].tracks.t2[5] = 3; }, /1 conteos de completas o saltos bajan: t2 \[5\] 4 → 3/],
  ['menos saltos', (b) => { b['history-skip-stats'].tracks.t2[6] = 0; }, /1 conteos de completas o saltos bajan: t2 \[6\]/],
  ['un tema que falta en el detalle', (b) => { delete b['history-track-detail'].tracks.t1; }, /1 temas de la copia faltan: t1/],
  ['un disco de un año cerrado con otra fecha', (b) => { b['history-listened-albums'].years[0].albums[1].date = '2025-12-30'; }, /2 diferencias en 2025, un año cerrado: «Disco Uno»/],
  ['los mismos discos en otro orden', (b) => { b['history-listened-albums'].years[0].albums.reverse(); }, /1 diferencias en 2025, un año cerrado: otro orden/],
  ['los récords vacíos', (b) => { b['history-records'].top_days = []; }, /1 récords quedaron vacíos: top_days/],
  ['un archivo que falta', (b) => { b['history-days-local'] = undefined; }, /no pude compararlo: FileNotFoundError/],
];

try {
  console.log('· --export-nuevo: verde');
  const [verde, igual, tapa] = await Promise.all([con(N), correr(copia(), copia(), N), con(N, (b) => { b['history-stats'].years[0].top_albums[0].img = 'tapa'; })]);
  ok(verde.codigo === 0 && !verde.rojos.length, 'un horneado más largo que contiene todo lo de antes: código 0', verde.salida.slice(-600));
  ok(/1 dejaron de tener solo escuchas cortas/.test(verde.salida), 'el tema marcado `p` que deja de serlo y «baja» no es un rojo, y se cuenta');
  ok(/2025: los mismos 2 discos/.test(verde.salida), 'un `min_that_day` distinto en un año cerrado tampoco');
  ok(/los 1 artistas nuevos empiezan el 2026-02-03 o después/.test(verde.salida), 'un artista nuevo que empieza justo el último día de la copia, tampoco');
  ok(/cambiaron 1: top_streaks/.test(verde.salida), 'dice qué récords cambiaron, sin exigir nada');
  ok(tapa.codigo === 0 && /2025: idéntico, salvo 1 tapas que faltaban/.test(tapa.salida), 'una tapa que faltaba en un año cerrado no es un rojo, y se dice', tapa.rojos.join());
  ok(igual.codigo === 0 && /los totales son los MISMOS/.test(igual.salida), 'con el mismo export: verde, pero avisa que los totales no cambiaron');

  console.log('· --export-nuevo: una falla por fila, cada una por su motivo');
  const vistos = await enTandas(ROJOS.map(([, romper]) => () => con(N, romper)));
  ROJOS.forEach(([que, , motivo], i) => { const r = vistos[i]; ok(r.codigo === 1 && r.rojos.length === 1 && motivo.test(r.rojos[0]), que, `código ${r.codigo}; ${r.rojos.join(' | ') || r.salida.slice(-200)}`); });

  console.log('· lo que no va junto');
  const JUNTOS = [['--raw', '120'], ['--valid', '60'], ['--skip', '41'], ['--permitir', 'x'], ['--permitir-en', 'history-records.json', 'x'], ['--raw', '0']];
  const js = await enTandas(JUNTOS.map((a) => () => con([...N, ...a])));
  JUNTOS.forEach((a, i) => ok(js[i].codigo === 2 && js[i].salida.includes(`no se combina con ${a[0]}`), `--export-nuevo ${a.join(' ')}: código 2`, js[i].salida.slice(0, 200)));

  console.log('· el modo de siempre');
  const dia = (b) => { b['history-days-local'].min[2] = 21; };
  const [m0, m1, m2, m3] = await Promise.all([con([]), con([], dia), con(['--permitir-en', 'history-days-local.json', 'min\\[2\\]'], dia), con([], (b) => { b['history-days-local'] = undefined; })]);
  ok(m0.codigo === 0, 'todo igual: verde', m0.salida.slice(-300));
  ok(m1.codigo === 1 && m1.rojos.length === 1 && /history-days-local\.json: 1 diferencias.*min\[2\]/.test(m1.rojos[0]), '🔴 un día local cambiado: rojo', m1.rojos.join() || 'no lo vio');
  ok(m2.codigo === 0, 'y con `--permitir-en` de ese archivo, verde', m2.salida.slice(0, 200));
  ok(m3.codigo === 1 && /history-days-local\.json: no pude leerlo/.test(m3.salida), 'si falta el archivo: rojo');
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
// De a cuatro `python3` por vez.
async function enTandas(fns) {
  const out = [];
  for (let i = 0; i < fns.length; i += 4) out.push(...await Promise.all(fns.slice(i, i + 4).map((f) => f())));
  return out;
}
console.log(`\n${bien} asserts OK · ${mal} fallaron`);
process.exit(mal ? 1 : 0);
