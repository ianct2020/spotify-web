// Hornea el año de salida de los discos del historial (tanda 160, `#decadas`), desde MusicBrainz.
//
//   node scripts/hornear-anios.mjs escanear <release-group.tar.xz> <avance.jsonl> [--muestra]
//   node scripts/hornear-anios.mjs hornear  <avance.jsonl>
//
// El molde es `hornear-similares.mjs`: un dato horneado aparte, que nadie corre al cargar la app. Sin red.
// Ni el export ni Spotify dan el año ORIGINAL de un disco; el «release group» de MusicBrainz junta sus
// ediciones y trae `first-release-date`. Los datos de MusicBrainz son CC0.
//
// EL VOLCADO se baja a mano, no lo baja este script: la carpeta que diga `LATEST` en
// https://ftp.musicbrainz.org/pub/musicbrainz/data/json-dumps/ y de ahí `release-group.tar.xz` (1,3 GB; hay que
// comprobarlo con su `SHA256SUMS`). ⚠️ La API no sirve para esto: el 24/12/2026 contestó 10 de 149 discos en 43 pedidos.
//
// ESCANEAR. Los discos con 3 minutos o más (eran 20 hasta la tanda 166): bajar más suma casi 7.000 discos para ganar
// 4 puntos de minutos, y el JSON pasa del tope. Lee el volcado de una pasada, en streaming (son 19 GB sin
// comprimir y no tocan el disco), una línea JSON por release group.
//   · 🔴 El avance guarda los CANDIDATOS, no la decisión: si la regla cambia, se vuelve a decidir sin leer el
//     volcado. Por eso el filtro de acá es más flojo que la regla (`suelto()`: solo letras y números).
//   · Va por CLAVE, nunca por índice: con un export nuevo el orden cambia (la lección de `reindexar`, en
//     `hornear-similares.mjs`). Lo que ya está en el avance no se repite. `--muestra`: uno de cada 22.
//   · El avance NO va a este repo: vive en `fonoteca-migracion/anios-discos/avance-t166.jsonl` (el `avance.jsonl` de
//     al lado es el de la tanda 160, con las claves de antes: no se usa más).
//
// HORNEAR. Decide con `elegirDeMB()` y escribe `src/data/anios-discos.json`. El mismo avance da los mismos
// bytes (la `fecha` es la del volcado, no la de hoy). Al cambiar el archivo, subir `ANIOS_VERSION` (`history-keys.js`).
//
// Con un export nuevo: bajar el volcado, `escanear` (busca solo los discos nuevos), `hornear` y subir `ANIOS_VERSION`.

import { readFileSync, writeFileSync, appendFileSync, existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { filasDeDiscos, claveDeDisco, artistaNormal, elegirDeMB } from '../src/js/util/tu-decada.js';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const SALIDA = join(RAIZ, 'src/data/anios-discos.json');

export const MINIMO_MS = 3 * 60000;
export const TOPE_BYTES = 400 * 1024;
export const VERSION = 1;

export function universo(albums) {
  return filasDeDiscos(albums).filter((d) => d.ms >= MINIMO_MS);
}

/** Uno de cada 22 desde el índice 10: reparte entre los muy escuchados y los del final. */
export const muestra = (discos) => discos.filter((_, i) => i >= 10 && (i - 10) % 22 === 0);

/** Solo letras y números (el texto entero si no queda nada: «÷», «¥$»). Dos nombres iguales para la regla lo son acá. */
export function suelto(s) {
  const t = String(s ?? '');
  return t.replace(/[^\p{L}\p{N}]/gu, '') || t;
}
const tituloSuelto = (titulo) => suelto(claveDeDisco(titulo, ''));
const artistaSuelto = (nombre) => suelto(artistaNormal(nombre));

/** Lo que lee la regla de un release group, y nada más. */
export function recortar(g) {
  return {
    titulo: g.title ?? '',
    fecha: g['first-release-date'] ?? '',
    tipo: g['primary-type'] ?? null,
    secundarios: g['secondary-types'] ?? [],
    credito: (g['artist-credit'] || []).map((a) => (a.name ?? a.artist?.name ?? '') + (a.joinphrase ?? '')).join(''),
    artistas: (g['artist-credit'] || []).map((a) => ({
      nombre: a.artist?.name ?? a.name ?? '',
      alias: [...new Set([a.name, ...(a.artist?.aliases || []).map((x) => x.name)].filter((x) => x && x !== a.artist?.name))],
    })),
  };
}

const TITULO = /"title":"((?:[^"\\]|\\.)*)"/g;

/**
 * Una pasada por el volcado. `lineas`: un iterable (async o no); la primera es la fecha del volcado (`TIMESTAMP`) y
 * las demás, un release group cada una. Devuelve la línea del avance de cada disco que no estaba en `previas`, en el
 * orden de `discos`: los candidatos de su mismo título y artista, y cuántos hay con ese título de otra gente.
 */
export async function escanear({ discos, previas, lineas }) {
  const hechas = new Set(previas.map((p) => p.clave));
  const faltan = discos.filter((d) => !hechas.has(d.clave));
  const porTitulo = new Map();
  const salida = faltan.map((d) => {
    const s = { clave: d.clave, nombre: d.nombre, artista: d.artista, volcado: '', otros: 0, grupos: [] };
    const t = tituloSuelto(d.nombre);
    porTitulo.set(t, [...(porTitulo.get(t) || []), { s, artista: artistaSuelto(d.artista) }]);
    return s;
  });
  let fecha = null, leidos = 0;
  for await (const linea of lineas) {
    if (fecha === null) {
      fecha = /^\d{4}-\d\d-\d\d/.exec(linea)?.[0];
      if (!fecha) throw new Error(`El volcado no empieza por su fecha: «${linea.slice(0, 60)}»`);
      continue;
    }
    if (!linea) continue;
    leidos++;
    // Interpretar 19 GB de JSON es lo caro: primero se mira si algún título de la línea interesa.
    let interesa = false;
    for (const m of linea.matchAll(TITULO)) {
      if (porTitulo.has(tituloSuelto(m[1].includes('\\') ? JSON.parse(`"${m[1]}"`) : m[1]))) { interesa = true; break; }
    }
    if (!interesa) continue;
    const g = JSON.parse(linea);
    const suyos = porTitulo.get(tituloSuelto(g.title));
    if (!suyos) continue;
    const r = recortar(g);
    const nombres = new Set([r.credito, ...r.artistas.flatMap((a) => [a.nombre, ...a.alias])].map(artistaSuelto));
    for (const { s, artista } of suyos) { if (nombres.has(artista)) s.grupos.push(r); else s.otros++; }
  }
  if (!leidos) throw new Error('El volcado no trae ningún release group.');
  for (const s of salida) s.volcado = fecha;
  return { avance: salida, leidos, fecha };
}

/** Las líneas del `.tar.xz`: su fecha y sus release groups. Tira si `tar` falla (un volcado cortado no vale). */
async function* lineasDelVolcado(archivo) {
  const p = spawn('tar', ['-xJOf', archivo, 'TIMESTAMP', 'mbdump/release-group'], { stdio: ['ignore', 'pipe', 'inherit'] });
  const fin = new Promise((ok, mal) => { p.on('error', mal); p.on('close', ok); });
  yield* createInterface({ input: p.stdout, crlfDelay: Infinity });
  const codigo = await fin;
  if (codigo !== 0) throw new Error(`tar salió con ${codigo}: el volcado no se leyó entero.`);
}

export function leerAvance(archivo) {
  if (!existsSync(archivo)) return [];
  return readFileSync(archivo, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
}

/** El JSON horneado, como texto, y cuántos discos cayeron en cada clase. */
export function hornear(discos, avance) {
  const porClave = new Map(avance.map((p) => [p.clave, p]));
  const anios = [], recopilatorios = [], clases = {};
  let fecha = '';
  for (const d of discos) {
    const p = porClave.get(d.clave);
    const r = p ? elegirDeMB(d, p.grupos) : { clase: 'sin-escanear' };
    const c = (clases[r.clase] ||= { discos: 0, ms: 0 });
    c.discos++; c.ms += d.ms;
    if (p && p.volcado > fecha) fecha = p.volcado;
    if (r.clase === 'anio') anios.push([d.clave, r.anio]);
    if (r.clase === 'recopilatorio') recopilatorios.push(d.clave);
  }
  anios.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const texto = JSON.stringify({ version: VERSION, fuente: 'MusicBrainz', fecha, anios: Object.fromEntries(anios), recopilatorios: recopilatorios.sort() });
  if (Buffer.byteLength(texto) > TOPE_BYTES) throw new Error(`El JSON pasa de ${TOPE_BYTES} bytes: no se escribe.`);
  return { texto, clases };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [modo, ...resto] = process.argv.slice(2);
  const archivos = resto.filter((a) => !a.startsWith('--'));
  if (archivos.length !== { escanear: 2, hornear: 1 }[modo]) {
    console.error('uso: hornear-anios.mjs escanear <release-group.tar.xz> <avance.jsonl> [--muestra] | hornear <avance.jsonl>');
    process.exit(2);
  }
  const { albums } = JSON.parse(readFileSync(join(RAIZ, 'src/data/history-track-plays.json'), 'utf8'));
  const discos = universo(albums);
  const avance = archivos.at(-1);
  const previas = leerAvance(avance);
  if (modo === 'escanear') {
    const aBuscar = resto.includes('--muestra') ? muestra(discos) : discos;
    // Se escribe al final, de una: si la lectura se corta, el avance queda como estaba.
    const r = await escanear({ discos: aBuscar, previas, lineas: lineasDelVolcado(archivos[0]) });
    appendFileSync(avance, r.avance.map((l) => JSON.stringify(l) + '\n').join(''));
    console.log(JSON.stringify({ universo: discos.length, pedidos: aBuscar.length, buscados: r.avance.length, conCandidatos: r.avance.filter((l) => l.grupos.length).length, leidos: r.leidos, fecha: r.fecha }));
  } else {
    const { texto, clases } = hornear(discos, previas);
    writeFileSync(SALIDA, texto);
    console.log(JSON.stringify({ universo: discos.length, bytes: Buffer.byteLength(texto), clases }));
  }
}
