// La regla de `#decadas` (tanda 160): de qué año es cada disco que escuchas y cómo se reparten tus
// minutos por década de SALIDA. Pura: sin red, sin DOM y sin IndexedDB. La usan la vista
// (`features/decadas.js`) y el horneado (`scripts/hornear-anios.mjs`); se prueba en
// `tests/tu-decada.test.mjs`.
//
// El año sale de dos sitios, en este orden:
//   1. el horneado (`src/data/anios-discos.json`): el `first-release-date` del «release group» de
//      MusicBrainz, que junta las ediciones de un disco, o sea el año ORIGINAL;
//   2. lo que ya tiene el navegador: los me gusta y las discografías escaneadas. Es el año de ESA
//      edición, por eso va segundo.
//
// 🔴 Lo que no se sabe NO se reparte entre las décadas: va en su propia fila. Un recopilatorio
// tampoco va a ninguna: su año no es el de los temas.
// 🔴 `contradice`: nadie escucha un disco antes de que salga. Si el año elegido es posterior al de la
// primera escucha, se eligió otro disco y el dato no vale.

import { albumKey } from './album-key.js?v=405';
import { baseDeEdicion, tieneAgregadoDeEdicion } from './edition-suffix.js?v=405';
import { normalizarNombre } from './mb-pais.js?v=405';

// MusicBrainz escribe ’ y ‐ donde Spotify pone ' y - (tanda 166). Se igualan acá y no en `album-key.js`,
// `edition-suffix.js` ni `mb-pais.js`: los usan otras vistas y hay claves guardadas con ellos.
const TIPOGRAFIA = [
  [/[\u2018\u2019\u02BC\u00B4\u0060]/g, "'"],                   // ‘ ’ ʼ ´ `
  [/[\u201C\u201D]/g, '"'],                                      // “ ”
  [/[\u2010\u2011\u2012\u2013\u2014\u2212]/g, '-'],              // ‐ ‑ ‒ – — −
  [/\u2026/g, '...'],                                            // …
];

/** El mismo texto con los signos tipográficos escritos como los de teclado. Nada más: ni mayúsculas ni acentos. */
export function igualarTipografia(texto) {
  return TIPOGRAFIA.reduce((s, [signos, teclado]) => s.replace(signos, teclado), String(texto ?? ''));
}

// Una regrabación («Disco (Alguien's Version)») es otro disco, con otro año. `baseDeEdicion` se la
// come, así que estos nombres no pasan por ella.
const VERSION_DE_ALGUIEN = /'s\s+version\b/i;

/** El nombre con el que se busca y se compara: sin su agregado de edición, salvo una regrabación. */
export function nombreSinEdicion(nombre) {
  const n = igualarTipografia(nombre);
  return VERSION_DE_ALGUIEN.test(n) ? n : baseDeEdicion(n);
}

export function claveDeDisco(nombre, artista) {
  return albumKey(nombreSinEdicion(nombre), igualarTipografia(artista));
}

/**
 * Las filas `[disco, artista, plays, ms, primer día]` de `history-track-plays.json`, juntas por clave.
 * El nombre y el artista son los de la fila con más ms; `primera`, el día más viejo.
 */
export function filasDeDiscos(albums) {
  const porClave = new Map();
  for (const [nombre, artista, plays, ms, primera] of albums || []) {
    const clave = claveDeDisco(nombre, artista);
    const d = porClave.get(clave);
    if (!d) {
      porClave.set(clave, { clave, nombre, artista, plays: plays || 0, ms: ms || 0, primera: primera || null, _max: ms || 0 });
      continue;
    }
    d.plays += plays || 0;
    d.ms += ms || 0;
    if ((ms || 0) > d._max) { d._max = ms; d.nombre = nombre; d.artista = artista; }
    if (primera && (!d.primera || primera < d.primera)) d.primera = primera;
  }
  return [...porClave.values()]
    .map(({ _max, ...d }) => d)
    .sort((a, b) => b.ms - a.ms || (a.clave < b.clave ? -1 : a.clave > b.clave ? 1 : 0));
}

/** El año de una fecha de disco («1977», «1977-05», «1977-05-20»), o `null`. */
export function anioDe(texto, hasta = new Date().getFullYear()) {
  const m = /^(\d{4})/.exec(String(texto ?? ''));
  const a = m ? Number(m[1]) : 0;
  return a >= 1900 && a <= hasta ? a : null;
}

const MARGEN_ANIOS = 2;

// El año de unos candidatos que ya se sabe que son el disco: el más viejo, si no se alejan entre sí.
function decidirAnio(disco, anios) {
  const con = anios.filter((a) => a !== null);
  if (!con.length) return { clase: 'sin-fecha' };
  const viejo = Math.min(...con);
  if (Math.max(...con) - viejo > MARGEN_ANIOS) return { clase: 'ambiguo' };
  const primera = anioDe(disco.primera);
  if (primera !== null && viejo > primera) return { clase: 'contradice' };
  return { clase: 'anio', anio: viejo };
}

/** El nombre de un artista para compararlo: sin el «The» inicial («The Smashing Pumpkins» firma discos como «Smashing Pumpkins»). */
export const artistaNormal = (nombre) => normalizarNombre(igualarTipografia(nombre)).replace(/^the (?=.)/, '');

/**
 * El año de un disco con los candidatos de MusicBrainz, recortados: `{ titulo, fecha, tipo, secundarios,
 * credito, artistas: [{ nombre, alias }] }`. Igualdad de título y de artista, nunca `score` ni parecidos.
 * Las clases: `anio` (con `anio`) · `recopilatorio` · `ambiguo` · `sin-fecha` · `sin-candidato` · `contradice`.
 */
export function elegirDeMB(disco, candidatos) {
  const artista = artistaNormal(disco.artista);
  const esSuyo = (c) => artistaNormal(c.credito) === artista
    || (c.artistas || []).some((a) => artistaNormal(a.nombre) === artista || (a.alias || []).some((x) => artistaNormal(x) === artista));
  let c = (candidatos || []).filter((x) => claveDeDisco(x.titulo, disco.artista) === disco.clave && esSuyo(x));
  if (!c.length) return { clase: 'sin-candidato' };

  const es = (x, tipo) => (x.secundarios || []).includes(tipo);
  c = c.filter((x) => !es(x, 'Compilation'));
  if (!c.length) return { clase: 'recopilatorio' };
  if (c.some((x) => !es(x, 'Live'))) c = c.filter((x) => !es(x, 'Live'));

  const grupo = [(x) => x.tipo === 'Album', (x) => x.tipo === 'EP', () => true].map((f) => c.filter(f)).find((l) => l.length);
  return decidirAnio(disco, grupo.map((x) => anioDe(x.fecha)));
}

// Una reedición con fecha propia: su año no es el del disco.
const REEDICION = /remaster|anniversary|aniversario|legacy|reissue/i;

/**
 * Lo que el navegador sabe del año de cada disco: clave → `[{ anio, recopilatorio, edicion, reedicion }]`.
 * `likes`: la caché de me gusta (`[{ track }]`). `bases`: las discografías escaneadas (`[{ items }]`).
 */
export function indiceDelNavegador(likes, bases) {
  const indice = new Map();
  const poner = (nombre, artistas, fecha, tipo) => {
    if (!nombre) return;
    const entrada = { anio: anioDe(fecha), recopilatorio: tipo === 'compilation', edicion: tieneAgregadoDeEdicion(nombre), reedicion: REEDICION.test(nombre) };
    for (const clave of new Set((artistas || []).filter((a) => a?.name).map((a) => claveDeDisco(nombre, a.name)))) {
      const l = indice.get(clave);
      if (l) l.push(entrada); else indice.set(clave, [entrada]);
    }
  };
  for (const base of bases || []) for (const al of base?.items || []) if (al) poner(al.name, al.artists, al.release, al.type);
  for (const it of likes || []) {
    const t = it?.track;
    if (t?.album) poner(t.album.name, t.artists, t.album.release_date, t.album.album_type);
  }
  return indice;
}

/** El año de un disco con lo del navegador. Las mismas clases que `elegirDeMB`. */
export function anioDelNavegador(disco, entradas) {
  let c = (entradas || []).filter((e) => !e.edicion);
  if (!c.length) c = (entradas || []).filter((e) => !e.reedicion);
  if (!c.length) return { clase: 'sin-candidato' };
  c = c.filter((e) => !e.recopilatorio);
  if (!c.length) return { clase: 'recopilatorio' };
  return decidirAnio(disco, c.map((e) => e.anio));
}

export const decadaDe = (anio) => Math.floor(anio / 10) * 10;

const grupoVacio = () => ({ ms: 0, plays: 0, discos: 0 });
const sumar = (g, d) => { g.ms += d.ms; g.plays += d.plays; g.discos++; };

/**
 * Cada disco en UN grupo: con año, recopilatorio o sin año. `discos` sale de `filasDeDiscos()`;
 * `horneado` es el JSON (o `null` si no se pudo leer); `indice`, el de `indiceDelNavegador()`.
 */
export function armar(discos, horneado, indice) {
  const anios = horneado?.anios || {};
  const recopilatorios = new Set(horneado?.recopilatorios || []);
  const r = {
    total: grupoVacio(), conAnio: grupoVacio(), recopilatorio: grupoVacio(), sinAnio: grupoVacio(),
    fuentes: { horneado: 0, navegador: 0 }, porDecada: [], porAnio: [], discosConAnio: [], discosSinAnio: [],
  };
  const porAnio = new Map(), porDecada = new Map();
  for (const d of discos) {
    sumar(r.total, d);
    let fuente = 'horneado', res = { clase: 'sin-candidato' };
    if (recopilatorios.has(d.clave)) res = { clase: 'recopilatorio' };
    // Se vuelve a mirar `contradice` acá: el historial de un amigo tiene otra primera escucha.
    else if (Object.hasOwn(anios, d.clave)) res = decidirAnio(d, [anios[d.clave]]);
    if (res.clase !== 'anio' && res.clase !== 'recopilatorio') {
      fuente = 'navegador';
      res = anioDelNavegador(d, indice?.get(d.clave));
    }
    if (res.clase === 'recopilatorio') { sumar(r.recopilatorio, d); continue; }
    if (res.clase !== 'anio') { sumar(r.sinAnio, d); r.discosSinAnio.push(d); continue; }
    const con = { ...d, anio: res.anio, fuente };
    sumar(r.conAnio, d);
    r.fuentes[fuente] += d.ms;
    r.discosConAnio.push(con);
    const decada = decadaDe(res.anio);
    if (!porAnio.has(res.anio)) porAnio.set(res.anio, { anio: res.anio, ...grupoVacio() });
    sumar(porAnio.get(res.anio), d);
    if (!porDecada.has(decada)) porDecada.set(decada, { decada, ...grupoVacio(), lista: [] });
    const g = porDecada.get(decada);
    sumar(g, d);
    g.lista.push(con);
  }
  r.porAnio = [...porAnio.values()].sort((a, b) => a.anio - b.anio);
  r.porDecada = [...porDecada.values()].sort((a, b) => a.decada - b.decada)
    .map((g) => ({ ...g, anios: r.porAnio.filter((a) => decadaDe(a.anio) === g.decada) }));
  return r;
}

export const ESTRENOS_DESDE = 2019;   // el historial de Ian arranca en agosto de 2018

/** De los discos con año desde `ESTRENOS_DESDE`, cuántos sonaron por primera vez el año en que salieron. */
export function estrenos(discosConAnio) {
  const l = discosConAnio.filter((d) => d.anio >= ESTRENOS_DESDE);
  return { discos: l.length, mismoAnio: l.filter((d) => anioDe(d.primera) === d.anio).length };
}

// ── Los números y los textos (castellano de España) ─────────────────────────────────────────────

const num = (n, decimales = 0) => Number(n).toLocaleString('es-ES', { minimumFractionDigits: decimales, maximumFractionDigits: decimales });

/**
 * Reparte `objetivo` (un entero) en proporción a `valores`, en enteros que suman EXACTO: lo que se
 * enseña redondeado tiene que cuadrar a la vista. Todo en cero si no hay nada que repartir.
 */
export function repartirEnteros(valores, objetivo) {
  const total = valores.reduce((s, v) => s + v, 0);
  if (!total) return valores.map(() => 0);
  const partes = valores.map((v, i) => { const x = (v * objetivo) / total; return { i, n: Math.floor(x), resto: x - Math.floor(x) }; });
  let faltan = objetivo - partes.reduce((s, p) => s + p.n, 0);
  for (const p of [...partes].sort((a, b) => b.resto - a.resto || a.i - b.i)) { if (faltan <= 0) break; p.n++; faltan--; }
  return partes.map((p) => p.n);
}

export const minutosDe = (ms) => Math.round(ms / 60000);
export const textoMinutos = (min) => `${num(min)} min`;
export const textoDiscos = (n) => (n === 1 ? '1 disco' : `${num(n)} discos`);
/** De décimas de punto a texto: 412 → «41,2 %». */
export const textoPct = (decimas) => `${num(decimas / 10, 1)} %`;

export function nombreDeDecada(decada) {
  return decada > 1900 && decada < 2000 ? `los años ${String(decada).slice(2)}` : `los años ${decada}`;
}

/** «Lo tuyo son los años 2010: el 41 % de lo que escuchas con año conocido.», o `null` sin nada con año. */
export function titular(r) {
  if (!r.conAnio.ms) return null;
  const g = r.porDecada.reduce((a, b) => (b.ms > a.ms ? b : a));
  return `Lo tuyo son ${nombreDeDecada(g.decada)}: el ${num(Math.round((100 * g.ms) / r.conAnio.ms))} % de lo que escuchas con año conocido.`;
}

export function textoEstrenos({ discos, mismoAnio }) {
  if (!discos) return null;
  if (discos === 1) return `Del único disco que salió de ${ESTRENOS_DESDE} en adelante, ${mismoAnio ? 'escuchaste algo' : 'no escuchaste nada'} el mismo año en que salió.`;
  return `De los ${num(discos)} discos que salieron de ${ESTRENOS_DESDE} en adelante, escuchaste ${num(mismoAnio)} el mismo año en que salieron.`;
}
