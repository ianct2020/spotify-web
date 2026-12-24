// tests/horario.test.mjs — el horario de cada artista y el mapa de calor en hora argentina (tanda 159).
//
//   1. `util/hora-local.js`: el giro contra una cuenta directa en hora local, celda por celda; el borde del lunes; no muta;
//      lo que no tiene la forma vuelve tal cual.
//   2. Los dos pipelines (`history-processor.js` y `gen-stats.py`) sobre las MISMAS reproducciones inventadas: `[8]` y `horas`
//      idénticos, las sumas exactas, el corte de 20, los ocho campos de antes, y lo mismo con otra `TZ`.
//   3. `util/horario-artista.js`: la ventana de 4 horas, los textos y la escala.
//   4. La ficha REAL (`features/artist-card.js`): con `[8]`, sin `[8]` (byte a byte la de BASE) y sin `horas`.
//   5. El JSON publicado cierra.
//
// `T159_RAIZ` (env) apunta a otra copia de la raíz (`src/` y `scripts/`): el rojo contra BASE, con asserts y no con un `import`
// que revienta. Todo INVENTADO, menos la 5, que lee lo publicado y no imprime ningún nombre.
import { register } from 'node:module';
import { pathToFileURL } from 'node:url';
import { spawnSync, execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdtempSync, cpSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { instalarDom } from './dobles/dom-t119-doble.mjs';

const REPO = resolve(import.meta.dirname, '..');
const RAIZ = process.env.T159_RAIZ ? resolve(process.env.T159_RAIZ) : REPO;
const BASE = 'b4617d09';
let bien = 0, mal = 0;
const ok = (c, m) => { if (c) bien++; else { mal++; console.log(`  ✗ ${m}`); } };
const igual = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), `${m}: esperaba ${JSON.stringify(b)?.slice(0, 200)} y vino ${JSON.stringify(a)?.slice(0, 200)}`);
const traer = (ruta) => import(pathToFileURL(join(RAIZ, ruta)).href).catch(() => ({}));
const probar = (f) => { try { return f(); } catch (e) { return `tiró: ${e.message}`; } };
const suma = (v) => (Array.isArray(v) ? v.reduce((t, n) => t + n, 0) : NaN);

// Los módulos de la cuenta se cargan ANTES del loader de dobles, con su URL de siempre.
const H = await traer('src/js/util/hora-local.js');
const A = await traer('src/js/util/horario-artista.js');
const { processStreamingHistory } = await traer('src/js/history-processor.js');

// Azar con semilla: siempre las mismas fechas.
let semilla = 159;
const azar = () => { semilla = (semilla * 1103515245 + 12345) % 2147483648; return semilla / 2147483648; };

// ── 1. El giro ───────────────────────────────────────────────────────────────
const nueva = () => Array.from({ length: 7 }, () => new Array(24).fill(0));
const enLocal = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'short', hour: '2-digit', hourCycle: 'h23' });
const DIAS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
function local(ms) {
  const p = Object.fromEntries(enLocal.formatToParts(ms).map((x) => [x.type, x.value]));
  return [DIAS.indexOf(p.weekday), +p.hour];
}
const utc = nueva(), directa = nueva(), utcDia = new Array(24).fill(0), directaDia = new Array(24).fill(0);
for (let i = 0; i < 20000; i++) {
  const ms = Date.UTC(2018, 0, 1) + Math.floor(azar() * 9 * 365 * 86400000), d = new Date(ms), peso = 1 + Math.floor(azar() * 300);
  utc[(d.getUTCDay() + 6) % 7][d.getUTCHours()] += peso;
  utcDia[d.getUTCHours()] += peso;
  const [dl, hl] = local(ms);
  directa[dl][hl] += peso;
  directaDia[hl] += peso;
}
const antes = JSON.stringify(utc), antesDia = JSON.stringify(utcDia);
const girada = probar(() => H.semanaEnHoraLocal(utc)), giradoDia = probar(() => H.diaEnHoraLocal(utcDia));
for (let d = 0; d < 7; d++) for (let h = 0; h < 24; h++) ok(girada?.[d]?.[h] === directa[d][h], `1 la celda local (${d}, ${h}): esperaba ${directa[d][h]} y vino ${girada?.[d]?.[h]}`);
igual(giradoDia, directaDia, '1 el día de 24 horas, contra la cuenta directa');
ok(JSON.stringify(utc) === antes && JSON.stringify(utcDia) === antesDia && girada !== utc && giradoDia !== utcDia, '1 la entrada no se muta');
igual(local(Date.UTC(2024, 0, 1, 2, 59)), [6, 23], '1 (control) el lunes a las 02:59 UTC es domingo a las 23');
igual(local(Date.UTC(2024, 0, 1, 3, 0)), [0, 0], '1 (control) el lunes a las 03:00 UTC es lunes a las 0');
for (const [h, donde] of [[2, [6, 23]], [3, [0, 0]]]) {
  const m = nueva(); m[0][h] = 7;
  const g = probar(() => H.semanaEnHoraLocal(m));
  ok(g?.[donde[0]]?.[donde[1]] === 7 && suma(Array.isArray(g) ? g.flat() : null) === 7, `1 lo del lunes a las ${h} UTC cae en (${donde}) y solo ahí`);
}
for (const raro of [[], {}, null, undefined, [[1]], new Array(7).fill([]), 'x']) {
  ok(probar(() => H.semanaEnHoraLocal(raro)) === raro, `1 semana: ${JSON.stringify(raro)} vuelve tal cual`);
  ok(probar(() => H.diaEnHoraLocal(raro)) === raro, `1 día: ${JSON.stringify(raro)} vuelve tal cual`);
}

// ── 2. Los dos pipelines ─────────────────────────────────────────────────────
const PLAYS = [];
function play(ts, artista, tema, seg = 180) {
  PLAYS.push({
    ts, ms_played: seg * 1000, master_metadata_album_artist_name: artista, master_metadata_album_album_name: `Disco de ${artista}`,
    master_metadata_track_name: tema, spotify_track_uri: `spotify:track:${artista.replace(/\W/g, '')}${tema.replace(/\W/g, '')}`, reason_end: 'trackdone', skipped: false,
  });
}
const iso = (ms) => new Date(ms).toISOString().slice(0, 19) + 'Z';
const T0 = Date.UTC(2023, 4, 1);
const esperado = {}, esperadoTodas = new Array(24).fill(0);
for (const [artista, n] of [['Banda Diecinueve', 19], ['Banda Veinte', 20], ['Banda Muchas', 333], ['Banda Una', 1]]) {
  esperado[artista] = new Array(24).fill(0);
  for (let i = 0; i < n; i++) {
    const ms = T0 + Math.floor(azar() * 300) * 86400000 + Math.floor(azar() * 86400) * 1000;
    play(iso(ms), artista, `Tema ${i % 7}`, 60 + (i % 10) * 6); // décimas de minuto justas: Python y JS redondean distinto el medio (de antes)
    const h = new Date(ms).getUTCHours();
    esperado[artista][h]++; esperadoTodas[h]++;
  }
}
// Lo que NO cuenta: menos de 30 s, y la basura funcional.
play('2023-06-01T05:00:00Z', 'Banda Diecinueve', 'Tema Corto', 20);
play('2023-06-01T06:00:00Z', 'Banda Veinte', 'Sonido para sacar agua');

const PY = `
import importlib.util, json, sys
spec = importlib.util.spec_from_file_location("gen_stats", sys.argv[1])
m = importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
r = m.build_stats(json.load(sys.stdin), {})
at = r[-1]
stats = next(x for x in r if isinstance(x, dict) and "heatmap" in x)
print(json.dumps({"version": at["version"], "horas": at.get("horas"), "totals": at["totals"], "artists": at["artists"], "validas": stats["totals"]["plays_valid"]}, ensure_ascii=False))
`;
function py(raiz, tz) {
  const r = spawnSync('python3', ['-c', PY, join(raiz, 'scripts/gen-stats.py')], { input: JSON.stringify(PLAYS), encoding: 'utf8', env: { ...process.env, ...(tz ? { TZ: tz } : {}) } });
  if (r.status !== 0) { ok(false, `2 build_stats salió con ${r.status}: ${r.stderr.slice(-300)}`); return null; }
  return JSON.parse(r.stdout);
}
async function js() {
  const r = await processStreamingHistory([structuredClone(PLAYS)]);
  const { version, horas, totals, artists } = r.artistTracks;
  return JSON.parse(JSON.stringify({ version, horas, totals, artists, validas: r.stats.totals.plays_valid }));
}
const zona = process.env.TZ;
const corridas = { JS: await js(), Python: py(RAIZ) };
process.env.TZ = 'Asia/Tokyo';
corridas['JS en Tokio'] = await js();
corridas['Python en Tokio'] = py(RAIZ, 'Asia/Tokyo');
if (zona === undefined) delete process.env.TZ; else process.env.TZ = zona;
for (const [quien, r] of Object.entries(corridas)) {
  if (!r) continue;
  igual(r.version, 4, `2 ${quien}: la versión del formato`);
  igual(r.horas, esperadoTodas, `2 ${quien}: \`horas\``);
  ok(suma(r.horas) === r.validas && r.validas === 373, `2 ${quien}: \`horas\` suma plays_valid (${suma(r.horas)} y ${r.validas})`);
  for (const [a, n] of [['Banda Veinte', 20], ['Banda Muchas', 333]]) {
    igual(r.totals[a]?.[8], esperado[a], `2 ${quien}: [8] de ${a}`);
    ok(suma(r.totals[a]?.[8]) === n && r.totals[a]?.[0] === n, `2 ${quien}: [8] de ${a} suma [0]`);
  }
  for (const a of ['Banda Diecinueve', 'Banda Una']) ok(r.totals[a]?.length === 9 && r.totals[a][8] === null, `2 ${quien}: ${a}, con menos de 20, va null`);
  igual(r, corridas.JS, `2 ${quien}: todo igual que JS`);
}
// Los ocho campos de antes, contra el `gen-stats.py` de BASE.
const tmp = mkdtempSync(join(tmpdir(), 'horario-'));
process.on('exit', () => rmSync(tmp, { recursive: true, force: true }));
const deBase = (f) => execFileSync('git', ['-C', REPO, 'show', `${BASE}:${f}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
cpSync(join(REPO, 'scripts'), join(tmp, 'scripts'), { recursive: true });
writeFileSync(join(tmp, 'scripts/gen-stats.py'), deBase('scripts/gen-stats.py'));
const vieja = py(tmp);
for (const quien of ['JS', 'Python']) {
  igual(Object.fromEntries(Object.entries(corridas[quien]?.totals || {}).map(([a, t]) => [a, t.slice(0, 8)])), vieja?.totals, `2 ${quien}: los ocho campos de antes`);
  igual(corridas[quien]?.artists, vieja?.artists, `2 ${quien}: \`artists\``);
}
const version = (f) => +(readFileSync(join(RAIZ, f), 'utf8').match(/^(?:const )?ARTIST_TRACKS_VERSION = (\d+)/m) || [])[1];
igual(['scripts/gen-stats.py', 'src/js/history-processor.js', 'src/js/history-keys.js'].map(version), [4, 4, 6], '2 la versión, en los tres sitios');
ok(/^\s*artistTracks: \[\],/m.test(readFileSync(join(RAIZ, 'src/js/features/history-data.js'), 'utf8')), '2 OWNER_PREV_KEYS.artistTracks sigue vacía');

// ── 3. La ventana, los textos y la escala ────────────────────────────────────
/** 24 horas UTC a partir de `{ hora argentina: plays }`. */
const desdeLocal = (o) => { const v = new Array(24).fill(0); for (const [h, n] of Object.entries(o)) v[(+h + 3) % 24] = n; return v; };
const hr = (o, todas) => probar(() => A.horarioDeArtista(desdeLocal(o), todas));
igual(hr({ 19: 27, 20: 30, 21: 30, 22: 30, 3: 61, 10: 61, 15: 61 })?.frase, 'Sobre todo de 19 a 23 h: el 39 % de sus 300 plays.', '3 la frase del encargo');
igual(hr({ 19: 27, 5: 273 })?.barras?.[19]?.title, '19 h: 27 plays (9 %)', '3 el title del encargo');
igual(hr({ 22: 5, 23: 5, 0: 5, 1: 5, 12: 4 })?.frase, 'Sobre todo de 22 a 2 h: el 83 % de sus 24 plays.', '3 a caballo de la medianoche');
igual(hr({ 20: 10, 23: 10, 8: 3 })?.frase, 'Sobre todo de 20 a 0 h: el 87 % de sus 23 plays.', '3 la que termina a medianoche');
igual(hr({ 4: 5, 7: 5, 15: 5, 18: 5 })?.frase, 'Sobre todo de 4 a 8 h: el 50 % de sus 20 plays.', '3 empate: la que empieza antes');
igual(hr({ 12: 20 })?.frase, 'Sobre todo de 9 a 13 h: el 100 % de sus 20 plays.', '3 todo en una hora: la primera ventana que la contiene');
igual(hr({ 1: 20 })?.frase, 'Sobre todo de 0 a 4 h: el 100 % de sus 20 plays.', '3 todo a la 1: también empata la de las 22, y gana la de las 0');
igual(hr({ 12: 12000, 13: 1 })?.barras?.slice(12, 15).map((b) => b.title), ['12 h: 12.000 plays (100 %)', '13 h: 1 play (<1 %)', '14 h: 0 plays (0 %)'], '3 miles, singular, menos del 1 % y cero');
const pareja = hr({ 12: 20, 13: 20 }, desdeLocal({ 12: 1000, 0: 3000 }));
igual([pareja?.titulo, ...[12, 0].flatMap((h) => [pareja?.barras?.[h]?.alto, pareja?.barras?.[h]?.media]).map((x) => x?.toFixed(3))], ['A qué hora lo escuchas · la raya, tu media', '66.667', '33.333', '0.000', '100.000'], '3 la barra y la raya, en la misma escala');
const sinMedia = hr({ 12: 20 });
ok(sinMedia?.titulo === 'A qué hora lo escuchas' && sinMedia.barras.length === 24 && sinMedia.barras.every((b) => b.media === null), '3 sin `horas`: sin raya y sin nombrarla');
for (const h of [pareja, sinMedia, hr({ 12: 20 }, desdeLocal({ 3: 1 }))]) ok(h?.barras?.every((b) => [b.alto, b.media ?? 0].every((x) => Number.isFinite(x) && x >= 0 && x <= 100)) && !JSON.stringify(h).includes('NaN'), '3 ningún NaN y todo entre 0 y 100');
for (const raro of [null, undefined, [], {}, new Array(24).fill(0), new Array(23).fill(1), new Array(24).fill('1'), new Array(24).fill(0.5), [...new Array(23).fill(1), null], [...new Array(23).fill(1), -1]]) {
  ok(probar(() => A.horarioDeArtista(raro, null)) === null, `3 ${JSON.stringify(raro)?.slice(0, 40)} no es un horario`);
  const h = probar(() => A.horarioDeArtista(desdeLocal({ 12: 20 }), raro));
  ok(h?.barras?.every((b) => b.media === null), `3 \`horas\` = ${JSON.stringify(raro)?.slice(0, 40)}: sin raya`);
}

// ── 4. La ficha real ─────────────────────────────────────────────────────────
// La de BASE corre desde una copia de `src/js` con su `artist-card.js` de entonces.
register('./dobles/loader-t110.mjs', pathToFileURL(import.meta.filename), { data: { reales: ['features/artist-card.js', 'util/horario-artista.js', 'util/hora-local.js'] } });
cpSync(join(REPO, 'src/js'), join(tmp, 'src/js'), { recursive: true });
writeFileSync(join(tmp, 'src/js/features/artist-card.js'), deBase('src/js/features/artist-card.js'));
const doc = instalarDom();
globalThis.window = globalThis;
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.requestAnimationFrame = () => 0;
let indice = null;
const horas300 = desdeLocal({ 19: 27, 20: 30, 21: 30, 22: 30, 3: 61, 10: 61, 15: 61 });
const totales = (n, horas) => [n, n * 3, 2023, 2024, [[2024, n * 3, n]], '2023-05-01', ['Uno', 'aaaaaaaaaaaaaaaaaaaaa1'], null, ...(horas === undefined ? [] : [horas])];
const conIndice = (t8, horas) => ({ version: 4, ...(horas ? { horas } : {}), artists: { 'Banda Inventada': [['Uno', 9, 27, 'aaaaaaaaaaaaaaaaaaaaa1']] }, totals: { 'Banda Inventada': totales(300, t8) } });
globalThis.__T110 = { valores: {}, stubs: {
  isOwner: async () => true,
  loadHistoryStats: async () => ({ years: [{ year: 2023, top_artists: [], top_tracks: [] }, { year: 2024, top_artists: [], top_tracks: [] }], top_artists_all_time: [], top_tracks_all_time: [] }),
  loadArtistTracks: async () => indice,
  escapeHtml: (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
  openModal: ({ html }) => { const o = doc.body.appendChild(doc.createElement('div')); o.innerHTML = html; return o; },
  firstArtistName: (x) => x, resolveArtistName: (x) => x, looksLikeArtistChain: () => false, artistNames: () => [],
  skelCardBody: () => '', skelBox: () => '', skelTrackRows: () => '', fmtDia: String, albumsDeArtista: async () => [], pedirYCachear: async () => null,
  hasUsername: () => false, playingKey: () => null, isPlayingAudio: () => false, iconoPlay: () => '', iconoPausa: () => '',
} };
const fichaDe = async (raiz) => (await import(pathToFileURL(join(raiz, 'src/js/features/artist-card.js')).href)).openArtistCard;
const fichaHoy = await fichaDe(RAIZ), fichaBase = await fichaDe(tmp);
async function abrir(ficha, ind) {
  indice = ind; doc.body.hijos = [];
  await ficha({ name: 'Banda Inventada' });
  await new Promise((r) => setTimeout(r, 10));
  const cuerpo = doc.querySelector('#ac-body');
  return { html: cuerpo.innerHTML, n: (s) => cuerpo.querySelectorAll(s).length, uno: (s) => cuerpo.querySelector(s) };
}
const TODAS = desdeLocal({ 9: 500, 20: 500 });
const con = await abrir(fichaHoy, conIndice(horas300, TODAS));
ok(con.n('.ac-col-chart #ac-horario [data-barra]') === 24, `4 con [8], 24 barras dentro de .ac-col-chart (${con.n('#ac-horario [data-barra]')})`);
ok(con.n('#ac-horario [data-raya]') === 24, `4 con [8], 24 rayas (${con.n('#ac-horario [data-raya]')})`);
const FRASE = 'Sobre todo de 19 a 23 h: el 39 % de sus 300 plays.';
igual([con.uno('#ac-horario')?.getAttribute('role'), con.uno('#ac-horario')?.getAttribute('aria-label'), con.uno('#ac-horario-frase')?.textContent], ['img', FRASE, FRASE], '4 role, aria-label y la frase a la vista');
igual(con.uno('#ac-horario [data-hora="19"]')?.getAttribute('title'), '19 h: 27 plays (9 %)', '4 el title de la barra de las 19');
ok(con.html.includes('A qué hora lo escuchas · la raya, tu media'), '4 el título');
ok(con.html.indexOf('id="ac-chart"') > 0 && con.html.indexOf('id="ac-chart"') < con.html.indexOf('id="ac-horario"'), '4 debajo del gráfico por año');
ok(/height:150px"><canvas id="ac-chart"/.test(con.html), '4 el de años, a 150 px');
const sinH = await abrir(fichaHoy, conIndice(horas300));
ok(sinH.n('#ac-horario [data-barra]') === 24 && sinH.n('#ac-horario [data-raya]') === 0 && sinH.html.includes('A qué hora lo escuchas<') && !sinH.html.includes('la raya'), '4 sin `horas`: las barras, sin raya y sin nombrarla');
for (const [nombre, t8] of [['null', null], ['un dato de antes, sin [8]', undefined], ['23 enteros', new Array(23).fill(2)]]) {
  const ind = conIndice(t8, TODAS);
  const hoy = await abrir(fichaHoy, ind), base = await abrir(fichaBase, ind);
  ok(base.html.includes('height:180px"><canvas id="ac-chart"') && hoy.html === base.html, `4 con ${nombre}, la ficha es byte a byte la de BASE`);
}

// ── 5. El JSON publicado ─────────────────────────────────────────────────────
const at = JSON.parse(readFileSync(join(RAIZ, 'src/data/history-artist-tracks.json'), 'utf8'));
const validas = JSON.parse(readFileSync(join(RAIZ, 'src/data/history-stats.json'), 'utf8')).totals.plays_valid;
const filas = Object.values(at.totals);
igual(at.version, 4, '5 la versión');
ok(at.horas?.length === 24 && suma(at.horas) === validas, `5 \`horas\` suma plays_valid (${suma(at.horas)} y ${validas})`);
ok(filas.length > 1000 && filas.every((t) => t.length === 9), '5 nueve campos en todos');
const conDato = filas.filter((t) => t[8]);
igual(filas.filter((t) => (t[0] >= 20) !== Array.isArray(t[8])).length, 0, '5 artistas de 20 o más sin dato, o de menos con dato');
ok(conDato.length > 0 && conDato.every((t) => t[8].length === 24 && t[8].every((n) => Number.isInteger(n) && n >= 0) && suma(t[8]) === t[0]), '5 cada [8] suma su [0]');

console.log(mal ? `${mal} fallos de ${bien + mal}` : `OK — ${bien} asserts (${conDato.length} artistas con horario)`);
process.exit(mal ? 1 : 0);
