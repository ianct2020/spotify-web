// Tanda 160 — `#decadas`: la regla del año de salida, el horneado y el JSON publicado.
//
// Los módulos son los REALES; los discos y los artistas, INVENTADOS. Ni una petición: el script corre con
// un MusicBrainz y un reloj de mentira.
//   1. la clave y las filas · 2. `elegirDeMB`, una por clase · 3. lo del navegador · 4. `armar` y los textos
//   5. el script · 6. el JSON publicado · 7. lectura estática y conservación · 8. la tipografía y el corte (tanda 166)
//
// `RAIZ_T160=/otra/copia node tests/tu-decada.test.mjs` lo corre contra otra copia (así se midió el rojo).

import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const AQUI = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = resolve(process.env.RAIZ_T160 || AQUI);
const BASE = '8b495068';

let bien = 0, mal = 0;
function ok(cond, nombre, detalle = '') {
  if (cond) { bien++; return; }
  mal++;
  console.error(`  FALLA  ${nombre}${detalle ? `\n         ${detalle}` : ''}`);
}
const j = (x) => JSON.stringify(x);
const igual = (a, b, nombre) => ok(j(a) === j(b), nombre, `dio ${j(a)}, se esperaba ${j(b)}`);
// Un caso que tira es un rojo con nombre, no una suite que revienta.
async function caso(nombre, f) { try { await f(); } catch (e) { ok(false, nombre, `tiró ${e.name}: ${e.message}`); } }
const leer = (f) => (existsSync(join(RAIZ, f)) ? readFileSync(join(RAIZ, f), 'utf8') : '');
const modulo = async (f) => (existsSync(join(RAIZ, f)) ? import(pathToFileURL(join(RAIZ, f)).href) : {});

const M = await modulo('src/js/util/tu-decada.js');
const S = await modulo('scripts/hornear-anios.mjs');
ok(typeof M.armar === 'function', 'existe src/js/util/tu-decada.js');
ok(typeof S.escanear === 'function', 'existe scripts/hornear-anios.mjs');

const MIN = 60000;
const fila = (nombre, artista, min, primera = '2020-05-01', plays = 3) => [nombre, artista, plays, Math.round(min * MIN), primera];
const disco = (nombre, artista = 'Banda Inventada', primera = '2020-05-01') => M.filasDeDiscos([fila(nombre, artista, 30, primera)])[0];
const cand = (titulo, fecha, extra = {}) => ({ titulo, fecha, tipo: 'Album', secundarios: [], credito: 'Banda Inventada', artistas: [{ nombre: 'Banda Inventada', alias: [] }], ...extra });

// ── 1. La clave y las filas ─────────────────────────────────────────────────
await caso('1 la clave', () => {
  const k = (n) => M.claveDeDisco(n, 'Banda Inventada');
  igual([k('Faro (Deluxe Edition)'), k('Faro - Remastered')], [k('Faro'), k('Faro')], '1a la deluxe y el remaster son el mismo disco');
  const otros = ['Faro II', 'Faro (LP2)', "Faro (Inventada's Version)", 'Faro (Inventada’s Version)'];
  for (const n of otros) ok(k(n) !== k('Faro'), `1b «${n}» es otro disco`, k(n));
});
await caso('1 las filas', () => {
  const l = M.filasDeDiscos([fila('Faro', 'Banda Inventada', 10, '2021-03-02', 4), fila('Faro (Deluxe Edition)', 'Banda Inventada', 25, '2019-01-09', 6), fila('Muelle', 'Otra Gente', 50)]);
  igual(l.map((d) => [d.nombre, d.plays, d.ms / MIN, d.primera]), [['Muelle', 3, 50, '2020-05-01'], ['Faro (Deluxe Edition)', 10, 35, '2019-01-09']], '1c suma plays y ms, el día más viejo, el nombre de la fila con más ms, por ms');
  igual(M.filasDeDiscos([fila('Beta', 'X', 5), fila('Alfa', 'X', 5)]).map((d) => d.nombre), ['Alfa', 'Beta'], '1d a igualdad de ms, por clave');
});
await caso('1 anioDe', () => {
  igual(['1977', '1977-05', '1977-05-20', '0000', '', null, '1899', '2027'].map((t) => M.anioDe(t, 2026)), [1977, 1977, 1977, null, null, null, null, null], '1e anioDe');
});

// ── 2. elegirDeMB ───────────────────────────────────────────────────────────
await caso('2 elegirDeMB', () => {
  const e = (cs, d = disco('Faro')) => M.elegirDeMB(d, cs);
  igual(e([cand('Faro', '1977-05-20')]), { clase: 'anio', anio: 1977 }, '2a un año');
  igual(e([cand('Faro', '1979'), cand('Faro', '1977')]), { clase: 'anio', anio: 1977 }, '2b dos a 2 años: el más viejo');
  igual(e([cand('Faro', '1980'), cand('Faro', '1977')]), { clase: 'ambiguo' }, '2c dos a 3 años: ambiguo');
  igual(e([cand('Faro', '1976', { tipo: 'Single' }), cand('Faro', '1980')]), { clase: 'anio', anio: 1980 }, '2d álbum y single del mismo nombre: el álbum');
  igual(e([cand('Faro', '1976', { tipo: 'Single' }), cand('Faro', '1980', { tipo: 'EP' })]), { clase: 'anio', anio: 1980 }, '2e EP y single: el EP');
  igual(e([cand('Faro', '1999', { secundarios: ['Compilation'] })]), { clase: 'recopilatorio' }, '2f solo un recopilatorio');
  igual(e([cand('Faro', '1999', { secundarios: ['Compilation'] }), cand('Faro', '1985')]), { clase: 'anio', anio: 1985 }, '2g recopilatorio y álbum: el álbum');
  igual(e([cand('Faro', '1999', { secundarios: ['Live'] }), cand('Faro', '1985')]), { clase: 'anio', anio: 1985 }, '2h en directo y estudio: el estudio');
  igual(e([cand('Faro', '1999', { secundarios: ['Live'] })]), { clase: 'anio', anio: 1999 }, '2i solo en directo: vale');
  igual(e([cand('Faro', '1985', { credito: 'Otra Gente', artistas: [{ nombre: 'Otra Gente', alias: [] }] })]), { clase: 'sin-candidato' }, '2j de otro artista');
  igual(e([cand('Faro', '1985', { credito: 'Nombre Nuevo', artistas: [{ nombre: 'Nombre Nuevo', alias: ['Banda Inventada'] }] })]), { clase: 'anio', anio: 1985 }, '2k por alias');
  igual(e([cand('Faro', '1985', { credito: 'Banda Inventada & Otra Gente', artistas: [{ nombre: 'Banda Inventada', alias: [] }, { nombre: 'Otra Gente', alias: [] }] })]), { clase: 'anio', anio: 1985 }, '2l uno de los del crédito');
  igual(e([cand('Faro Lejano', '1985')]), { clase: 'sin-candidato' }, '2m otro título');
  igual(e([cand('Faro', '')]), { clase: 'sin-fecha' }, '2n sin fecha');
  igual(e([cand('Faro', '2021')]), { clase: 'contradice' }, '2o salió después de la primera escucha');
  igual(e([cand('Faro', '2020')]), { clase: 'anio', anio: 2020 }, '2p el mismo año no contradice');
  igual(e([]), { clase: 'sin-candidato' }, '2q sin respuesta');
  const de = (quien) => cand('Faro', '1993', { credito: quien, artistas: [{ nombre: quien, alias: [] }] });
  igual([e([de('Inventados')], disco('Faro', 'The Inventados')), e([de('The Inventados')], disco('Faro', 'Inventados'))], [{ clase: 'anio', anio: 1993 }, { clase: 'anio', anio: 1993 }], '2r un «The» inicial no cuenta, de ningún lado');
  igual([e([de('Inventados The')], disco('Faro', 'Inventados')), M.artistaNormal('The The'), M.artistaNormal('Therapy')], [{ clase: 'sin-candidato' }, 'the', 'therapy'], '2s solo el inicial, y solo la palabra entera');
});

// ── 3. Lo del navegador ─────────────────────────────────────────────────────
const like = (album, fecha, artista = 'Banda Inventada', tipo = 'album') => ({ track: { artists: [{ name: artista }], album: { name: album, release_date: fecha, album_type: tipo } } });
const base = (...items) => [{ items: items.map(([name, release, type = 'album', artista = 'Banda Inventada']) => ({ name, release, type, artists: [{ name: artista }] })) }];
await caso('3 el navegador', () => {
  const con = (likes, bases, d = disco('Faro')) => M.anioDelNavegador(d, M.indiceDelNavegador(likes, bases).get(d.clave));
  igual(con([like('Faro (Deluxe Edition)', '2012-01-01')], base(['Faro', '2010-03-03'])), { clase: 'anio', anio: 2010 }, '3a la edición sin agregado le gana a la deluxe');
  igual(con([like('Faro (Deluxe Edition)', '2012-01-01')], []), { clase: 'anio', anio: 2012 }, '3b solo la deluxe: vale');
  igual(con([like('Faro (25th Anniversary Edition)', '2012-01-01')], []), { clase: 'sin-candidato' }, '3c solo la del aniversario: sin año');
  igual(con([like('Faro', '0000')], []), { clase: 'sin-fecha' }, '3d «0000»: sin año');
  igual(con([], base(['Faro', '2001', 'compilation'])), { clase: 'recopilatorio' }, '3e un recopilatorio');
  igual(con([like('Faro', '2024')], []), { clase: 'contradice' }, '3f contradice');
  igual(con([like('Faro', '1999', 'Otra Gente')], []), { clase: 'sin-candidato' }, '3g de otro artista');
});

// ── 4. armar y los textos ───────────────────────────────────────────────────
await caso('4 armar', () => {
  const albums = [fila('Uno', 'A', 100.0001), fila('Dos', 'B', 40), fila('Tres', 'C', 30), fila('Cuatro', 'D', 20), fila('Cinco', 'E', 10), fila('Seis', 'F', 5)];
  const discos = M.filasDeDiscos(albums);
  const k = (n, a) => M.claveDeDisco(n, a);
  const horneado = { anios: { [k('Uno', 'A')]: 1999, [k('Dos', 'B')]: 2000, [k('Cuatro', 'D')]: 2024 }, recopilatorios: [k('Tres', 'C')] };
  const indice = M.indiceDelNavegador([like('Uno', '2005', 'A'), like('Cuatro', '2015', 'D'), like('Cinco', '2016', 'E')], []);
  const r = M.armar(discos, horneado, indice);
  igual(r.discosConAnio.map((d) => [d.nombre, d.anio, d.fuente]), [['Uno', 1999, 'horneado'], ['Dos', 2000, 'horneado'], ['Cuatro', 2015, 'navegador'], ['Cinco', 2016, 'navegador']], '4a el horneado manda, y el que contradice cae al navegador');
  igual([r.conAnio.discos, r.recopilatorio.discos, r.sinAnio.discos], [4, 1, 1], '4b cada disco en un solo grupo');
  const ms = albums.reduce((s, a) => s + a[3], 0);
  ok(Number.isInteger(ms) && r.conAnio.ms + r.recopilatorio.ms + r.sinAnio.ms === r.total.ms && r.total.ms === ms, '4c los tres grupos suman lo de `albums`');
  igual(r.fuentes, { horneado: r.discosConAnio[0].ms + 40 * MIN, navegador: 30 * MIN }, '4d cuánto sale de cada fuente');
  igual(r.porDecada.map((g) => [g.decada, g.discos]), [[1990, 1], [2000, 1], [2010, 2]], '4e 1999 y 2000 en décadas distintas');
  ok(!r.porDecada.some((g) => g.lista.some((d) => d.nombre === 'Tres')), '4f un recopilatorio no está en ninguna década');
  igual(r.porDecada[2].anios.map((a) => a.anio), [2015, 2016], '4g los años de cada década');
  igual(M.titular(r), 'Lo tuyo son los años 90: el 59 % de lo que escuchas con año conocido.', '4h el titular');
});
await caso('4 vacíos', () => {
  const sinDiscos = M.armar([], null, new Map());
  const sinAnios = M.armar(M.filasDeDiscos([fila('Uno', 'A', 10)]), null, new Map());
  ok(!/null|NaN/.test(j([sinDiscos.total, sinDiscos.conAnio, sinDiscos.fuentes])) && sinDiscos.porDecada.length === 0, '4i con 0 discos, sin NaN');
  igual([M.titular(sinDiscos), M.titular(sinAnios)], [null, null], '4j sin años no hay titular');
  igual([sinAnios.sinAnio.discos, sinAnios.discosSinAnio.length], [1, 1], '4k sin el JSON, todo sin año');
  igual(M.repartirEnteros([0, 0], 10), [0, 0], '4l repartir nada');
  igual(M.textoEstrenos({ discos: 0, mismoAnio: 0 }), null, '4m sin estrenos no hay línea');
});
await caso('4 textos', () => {
  igual(M.repartirEnteros([1, 1, 1], 1000).reduce((s, n) => s + n, 0), 1000, '4n lo repartido suma exacto');
  igual([1980, 2000, 2010].map(M.nombreDeDecada), ['los años 80', 'los años 2000', 'los años 2010'], '4o el nombre de la década');
  const l = [{ anio: 2018, primera: '2018-09-01' }, { anio: 2019, primera: '2019-02-02' }, { anio: 2020, primera: '2023-02-02' }];
  igual(M.estrenos(l), { discos: 2, mismoAnio: 1 }, '4p los estrenos cuentan desde 2019');
  igual(M.textoEstrenos({ discos: 12, mismoAnio: 5 }), 'De los 12 discos que salieron de 2019 en adelante, escuchaste 5 el mismo año en que salieron.', '4q la línea de los estrenos');
});

// ── 5. El script ────────────────────────────────────────────────────────────
// Un volcado de mentira: la primera línea es su fecha y las demás, un release group cada una.
const FECHA = '2026-01-01 15:27:25.7543+00';
const rg = (titulo, fecha, quien = 'Banda Inventada', alias = ['La Inventada']) => JSON.stringify({ 'first-release-date': fecha, 'secondary-types': [], title: titulo, 'primary-type': 'Album', relations: [], 'artist-credit': [{ name: quien, joinphrase: '', artist: { name: quien, aliases: alias.map((name) => ({ name })) } }] });
const tres = () => M.filasDeDiscos([fila('Faro', 'Banda Inventada', 90), fila('Muelle "9"', 'Banda Inventada', 60), fila('Costa', 'Banda Inventada', 30)]);
const volcado = [FECHA, rg('Faro', '2001'), rg('Muelle "9"', '1980'), rg('Costa', ''), rg('Faro', '1970', 'Otra Gente', []), rg('Nada que ver', '1999')];
await caso('5 escanear', async () => {
  const r = await S.escanear({ discos: tres(), previas: [], lineas: volcado });
  igual(r.avance.map((l) => [l.nombre, l.volcado, l.otros, l.grupos.map((g) => g.fecha)]), [['Faro', '2026-01-01', 1, ['2001']], ['Muelle "9"', '2026-01-01', 0, ['1980']], ['Costa', '2026-01-01', 0, ['']]], '5a cada disco con los candidatos de su título y su artista; los de otra gente solo se cuentan');
  igual([r.leidos, r.fecha], [5, '2026-01-01'], '5b cuántos leyó y de cuándo es el volcado');
  igual(r.avance[0].grupos[0], cand('Faro', '2001', { artistas: [{ nombre: 'Banda Inventada', alias: ['La Inventada'] }] }), '5c el candidato, recortado y con los alias');
});
await caso('5 el filtro es más flojo que la regla', async () => {
  const uno = async (nombre, artista, linea) => (await S.escanear({ discos: [disco(nombre, artista)], previas: [], lineas: [FECHA, linea] })).avance[0].grupos.length;
  igual(await uno('Don\'t Go', 'Banda Inventada', rg('Don’t Go', '2001')), 1, '5d el apóstrofo tipográfico no lo deja afuera');
  igual(await uno('Faro (Deluxe Edition)', 'Banda Inventada', rg('Faro', '2001')), 1, '5e se busca sin el agregado de edición');
  igual(await uno('Faro', 'The Inventados', rg('Faro', '2001', 'Inventados', [])), 1, '5f con el «The» de más');
  igual(await uno('Faro', 'Otro Nombre', rg('Faro', '2001', 'Banda Inventada', ['Otro Nombre'])), 1, '5g por un alias');
  igual([await uno('÷', 'Banda Inventada', rg('÷', '2017')), await uno('÷', 'Banda Inventada', rg('=', '2021'))], [1, 0], '5h un título de puro signo es ese signo');
});
await caso('5 retomar', async () => {
  const uno = await S.escanear({ discos: tres().slice(0, 2), previas: [], lineas: volcado });
  const dos = await S.escanear({ discos: tres().reverse(), previas: uno.avance, lineas: volcado });
  igual(dos.avance.map((l) => l.nombre), ['Costa'], '5i lo que ya está en el avance no se repite, tampoco con el universo en otro orden');
});
await caso('5 un volcado que no sirve', async () => {
  const tira = async (lineas) => { try { await S.escanear({ discos: tres(), previas: [], lineas }); return false; } catch { return true; } };
  igual([await tira([rg('Faro', '2001')]), await tira([FECHA]), await tira([FECHA, '{"title":"Faro"'])], [true, true, true], '5j sin fecha, vacío o cortado: tira, no da un avance a medias');
});
await caso('5 sin red', () => {
  const s = leer('scripts/hornear-anios.mjs').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  ok(s && !/fetch\(|https?:\/\/|node:https?|curl/.test(s), '5k el script no sale a la red');
});
await caso('5 hornear', async () => {
  const { avance } = await S.escanear({ discos: tres(), previas: [], lineas: volcado });
  const a = S.hornear(tres(), avance), b = S.hornear(tres().reverse(), [...avance].reverse());
  ok(a.texto === b.texto, '5m dos horneados, los mismos bytes');
  igual(JSON.parse(a.texto), { version: 1, fuente: 'MusicBrainz', fecha: '2026-01-01', anios: { 'faro||banda inventada': 2001, 'muelle "9"||banda inventada': 1980 }, recopilatorios: [] }, '5n la forma, con las claves ordenadas');
  igual(a.clases['sin-fecha']?.discos, 1, '5o lo que no tiene fecha se cuenta y no se escribe');
  igual(S.hornear(tres(), []).clases, { 'sin-escanear': { discos: 3, ms: 180 * MIN } }, '5p lo que no se escaneó se dice');
});

// ── 6. El JSON publicado ────────────────────────────────────────────────────
await caso('6 el JSON', () => {
  const texto = leer('src/data/anios-discos.json');
  ok(texto.length > 0 && Buffer.byteLength(texto) <= 400 * 1024, '6a existe y pesa 400 KB o menos', `${Buffer.byteLength(texto)} bytes`);
  const d = JSON.parse(texto || '{}');
  const claves = Object.keys(d.anios || {}), rec = d.recopilatorios || [];
  ok(d.version === 1 && d.fuente === 'MusicBrainz' && /^\d{4}-\d\d-\d\d$/.test(d.fecha), '6b version, fuente y fecha');
  ok(claves.length > 0 && Object.values(d.anios).every((a) => Number.isInteger(a) && a >= 1900 && a <= new Date().getFullYear()), '6c años de 1900 al actual');
  const ordenada = (l) => l.every((x, i) => !i || l[i - 1] < x);
  ok(ordenada(claves) && ordenada(rec), '6d claves ordenadas y sin repetir');
  ok(!rec.some((k) => Object.hasOwn(d.anios, k)), '6e ninguna en los dos grupos');
  const hay = new Set(M.filasDeDiscos(JSON.parse(leer('src/data/history-track-plays.json')).albums).map((x) => x.clave));
  const todas = [...claves, ...rec];
  const estan = todas.filter((k) => hay.has(k)).length;
  ok(estan >= todas.length * 0.9, '6f al menos el 90 % está en el historial', `${estan} de ${todas.length}`);
});

// ── 7. Lectura estática ─────────────────────────────────────────────────────
await caso('7 la vista', () => {
  const vista = leer('src/js/features/decadas.js');
  const codigo = vista.replace(/^\s*(\/\/|\*|\/\*).*$/gm, '');
  ok(codigo.length > 0, '7a existe src/js/features/decadas.js');
  const deApi = /import \{([^}]*)\} from '\.\.\/api\.js'/.exec(codigo)?.[1].split(',').map((s) => s.trim()).filter(Boolean).sort();
  igual(deApi, ['getBestAvailableLikes', 'getCurrentUserId'], '7b de api.js, solo la identidad y la caché de me gusta');
  ok(codigo && !/spotifyFetch|musicbrainz\.org\/ws|allowFetch|api\/(lastfm|itunes|deezer)/.test(codigo), '7c no pide nada a Spotify, a MusicBrainz ni a otra API');
  igual((codigo.match(/\bfetch\(/g) || []).length, 1, '7d un solo fetch: el JSON horneado');
  ok(codigo && !/localStorage|sessionStorage|idbSet|idbDel|prefKey/.test(codigo), '7e no guarda nada');
  ok(codigo && !/color-text-muted|color:\s*(white|#fff)/i.test(codigo), '7f ni el muted ni blanco');
  const app = leer('src/js/app.js');
  ok(/registerRoute\('decadas', renderDecadas\)/.test(app) && /data-route="decadas" href="#decadas"/.test(app) && /hash: 'decadas'/.test(app), '7g la ruta, el menú y la tarjeta');
  ok(/^const ANIOS_VERSION = \d+;/m.test(leer('src/js/history-keys.js')) && /anios-discos\.json\?v=\$\{ANIOS_VERSION\}/.test(vista), '7h el JSON se pide con ANIOS_VERSION');
});
// T158: salieron de esta lista `scripts/gen-stats.py` y los tres JSON del historial que se rehornearon sin los artistas
// excluidos (`history-track-plays`, `history-stats` y `history-listened-albums`). Lo demás sigue fijo.
// T159: salió también `src/js/history-processor.js` (el horario por artista: `totals[a][8]` y `horas`).
// T169 (v=403): api.js suma SOLO `anadirLikePorId()` (la L del preview) y el parámetro `epoca` de `addToLikesCache()`. Se fija por su sha256;
// hasta v=402 era el de BASE.
// T172 (v=406): api.js suma el tope de 20 s de cada GET, la marca `pasajero` en sus errores y la identidad ya confirmada en `getCurrentUserId()`.
ok(createHash('sha256').update(leer('src/js/api.js')).digest('hex') === 'ab771f599b7b417e78b46c997414df3fbbf00fc0582c9f9c757d56fec5f9fdea', '7i src/js/api.js, el sha256 de T172', 'cambió');
for (const f of ['src/js/util/album-key.js', 'src/js/util/edition-suffix.js', 'src/js/util/mb-pais.js', 'src/js/util/mapa-escaneo.js']) {
  let antes = null;
  try { antes = execFileSync('git', ['-C', AQUI, 'show', `${BASE}:${f}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); } catch { /* lo dice el assert */ }
  ok(antes !== null && leer(f) === antes, `7i ${f} byte a byte como en ${BASE}`, antes === null ? 'git show falló' : 'cambió');
}

// ── 8. Tanda 166: la tipografía de MusicBrainz y el corte de 3 minutos ──────
// `RAIZ_T160` contra `d79ad568`: 46 rojos; verdes solo los que dicen «sigue» y los 8c que `normalizarNombre` ya igualaba (‘ ’ ʼ …).
const SIGNOS = [["'", '\u2018\u2019\u02BC\u00B4\u0060'], ['"', '\u201C\u201D'], ['-', '\u2010\u2011\u2012\u2013\u2014\u2212'], ['...', '\u2026']];
for (const [teclado, raros] of SIGNOS) for (const raro of raros) {
  const cod = `U+${raro.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
  await caso(`8a ${cod}`, () => {
    const con = (x) => `Fa${x}ro Norte`;
    igual(M.claveDeDisco(con(raro), 'Banda'), M.claveDeDisco(con(teclado), 'Banda'), `8a ${cod} en el nombre es «${teclado}»`);
    igual(M.claveDeDisco('Faro', con(raro)), M.claveDeDisco('Faro', con(teclado)), `8b ${cod} en el artista es «${teclado}»`);
    igual(M.artistaNormal(con(raro)), M.artistaNormal(con(teclado)), `8c ${cod} en artistaNormal es «${teclado}»`);
  });
}
await caso('8 distintos siguen distintos', () => {
  const k = (n, a = 'Banda Inventada') => M.claveDeDisco(n, a);
  const l = [k('Faro'), k("Faro's"), k('Faros'), k('Faro-s'), k('Faro s'), k('Faro...'), k('"Faro"'), k('Faro', 'Banda-Inventada'), k('Faro', "Banda Inventada's")];
  igual(new Set(l).size, l.length, '8d sigue: los signos se igualan entre sí, no se borran');
});
await caso('8 elegirDeMB', () => {
  igual(M.elegirDeMB(disco("Don't Wait"), [cand('Don\u2019t Wait', '1988')]), { clase: 'anio', anio: 1988 }, '8e encuentra un disco escrito con ’');
  const quien = 'Ana\u2010Lía';
  igual(M.elegirDeMB(disco('Faro', 'Ana-Lía'), [cand('Faro', '1991', { credito: quien, artistas: [{ nombre: quien, alias: [] }] })]), { clase: 'anio', anio: 1991 }, '8f encuentra un artista escrito con ‐');
  igual(M.elegirDeMB(disco("Don't Wait"), [cand('Dont Wait', '1988')]), { clase: 'sin-candidato' }, '8g sigue: sin el apóstrofo es otro título');
});
await caso('8 la regrabación', () => {
  const [recta, curva, original] = ["Faro (Alguien's Version)", 'Faro (Alguien\u2019s Version)', 'Faro'].map((n) => M.claveDeDisco(n, 'Banda Inventada'));
  igual(curva, recta, '8h los dos apóstrofos son la misma regrabación');
  ok(recta !== original && curva !== original, '8i sigue: y es otro disco que el original', recta);
});
await caso('8 la edición detrás de un guion tipográfico', () => {
  for (const g of '\u2010\u2011\u2012\u2212') igual(M.claveDeDisco(`Faro ${g} Expanded Edition`, 'Banda Inventada'), M.claveDeDisco('Faro', 'Banda Inventada'), `8j «Faro ${g} Expanded Edition» es «Faro»`);
});
await caso('8 el corte', () => {
  const l = S.universo([['Justo', 'A', 1, 180000, '2020-05-01'], ['Casi', 'B', 1, 179000, '2020-05-01'], ['Mitad', 'C', 1, 100000, '2020-05-01'], ['Mitad (Deluxe Edition)', 'C', 1, 100000, '2020-05-01']]);
  igual(l.map((d) => d.nombre), ['Mitad', 'Justo'], '8k entra uno de 3 minutos (también sumando ediciones) y no uno de 2:59');
});

console.log(`\n  ${bien} asserts OK, ${mal} fallos`);
process.exit(mal ? 1 : 0);
