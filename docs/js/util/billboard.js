// «Billboard por época» (`#billboard`, tanda 156, v=392): la regla, pura. Sin red, sin DOM y sin nada guardado: todo entra por parámetro.
//
// El dato es el Hot 100 horneado por `scripts/hornear-billboard.mjs` en `src/data/billboard/hot100-<década>.json`: cada tema es
// `[titulo, artista, año de entrada, mejor puesto, semanas]`. La vista resta lo que ya conoces ANTES de buscar en Spotify, porque cada
// búsqueda gasta una cuota que comparte toda la app.
//
// 🔴 Un tema sale si tiene `ESCUCHAS_PARA_SACAR` escuchas o más, o si tiene me gusta. Nada más: tener su disco en «listened albums» no
// dice que hayas escuchado ese tema.
//
// `artistaPrincipal` la usan la regla y el horneado: cambiarla cambia qué filas del Hot 100 se juntan, y hay que volver a hornear.

import { normText, titleMatches, artistMatches, artistIsSame, limpiaParaQuery } from './track-match.js?v=394';
import { songKey } from './song-identity.js?v=394';
import { marcadoresDeVersion } from './likes-de-la-obra.js?v=394';

export const ESCUCHAS_PARA_SACAR = 3;
export const DECADAS = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
export const DECADA_DEFECTO = 1980;
export const RANGOS = {
  joyitas: { min: 51, max: 100, etiqueta: 'Del 51 al 100 · joyitas', corto: 'joyitas' },
  medio: { min: 11, max: 50, etiqueta: 'Del 11 al 50', corto: 'del 11 al 50' },
  top10: { min: 1, max: 10, etiqueta: 'Top 10', corto: 'top 10' },
  todo: { min: 1, max: 100, etiqueta: 'Todos', corto: 'todos' },
};
export const RANGO_DEFECTO = 'joyitas';

// ── Nombres y títulos ────────────────────────────────────────────────────────

const letras = (s) => (String(s).match(/\p{L}/gu) || []).length;

// Palabra entera también con acentos: `\b` es ASCII y partiría «Andén» en «And».
const SEPARADOR = /(?<![\p{L}\p{N}])(?:featuring|feat|ft|duet with|with|and|vs|introducing|presents|starring)(?![\p{L}\p{N}])|[,&+(]/iu;

/** El artista antes de los invitados: «A Featuring B», «A And B», «A, B & C» y «A (Apodo)» dan «A». */
export function artistaPrincipal(performer) {
  const s = String(performer || '').trim();
  let corte = s.search(SEPARADOR);
  // La barra separa solo con 3 letras o más a cada lado: «AC/DC» es un nombre.
  for (let i = s.indexOf('/'); i !== -1 && (corte === -1 || i < corte); i = s.indexOf('/', i + 1)) {
    if (letras(s.slice(0, i)) >= 3 && letras(s.slice(i + 1)) >= 3) { corte = i; break; }
  }
  if (corte === -1) return s;
  const trozo = s.slice(0, corte).trim();
  return normText(trozo).length < 2 ? s : trozo;
}

/** Un sencillo con dos temas («Tema Uno/Tema Dos») da los dos; «24/7» no se parte. */
export function mitades(titulo) {
  const s = String(titulo || '').trim();
  const partes = s.split('/').map((x) => x.trim());
  return partes.length > 1 && partes.every((x) => letras(x) >= 3) ? partes : [s];
}

const titulosDe = (tema) => [...new Set([String(tema[0] || ''), ...mitades(tema[0])])];
const artistasDe = (tema) => [String(tema[1] || ''), artistaPrincipal(tema[1])];

const PARENTESIS_DE_MAS = /\(\s*(?:from|featuring|feat|ft|with)\b[^()]*(?:\([^()]*\)[^()]*)*\)?/gi;

/** La búsqueda de Spotify de un tema: `track:"…" artist:"…"`, sin la parte que quede vacía. */
export function consulta(tema) {
  const titulo = mitades(tema[0])[0]
    .replace(PARENTESIS_DE_MAS, ' ')
    .trim()
    .replace(/^(.*\S)\s*\([^()]*\)$/, '$1')
    .replace(/[()]/g, ' ');
  const t = limpiaParaQuery(titulo);
  const a = limpiaParaQuery(artistaPrincipal(tema[1]));
  return [t && `track:"${t}"`, a && `artist:"${a}"`].filter(Boolean).join(' ');
}

/** La clave de un tema, en lo guardado y en los enviados. */
export const claveDeTema = (tema) => `${tema[0]}|${tema[1]}`.toLowerCase();

// ── Lo que ya conoces ────────────────────────────────────────────────────────

const claveDeTitulo = (titulo) => songKey(titulo, '').split('||')[0];

function sumarEntrada(mapa, titulo, artista, n) {
  const k = claveDeTitulo(titulo);
  if (!k || !artista || !(n > 0)) return;
  if (!mapa.has(k)) mapa.set(k, []);
  mapa.get(k).push([artista, n]);
}

/**
 * Tus escuchas por título. `fuente` dice de dónde salen:
 *   · 'dias': el detalle por día, con TODO lo que sonó 30 s o más. 🔴 Se suma `dias` y nunca `diasLocal`: es lo mismo cortado por otro
 *     día, y sumar los dos cuenta doble.
 *   · 'top': solo los seis temas más escuchados de cada artista (el respaldo).
 *   · 'ninguna'.
 */
export function indiceDeEscuchas(days, artistTracks) {
  const porTitulo = new Map();
  if (Array.isArray(days?.temas) && days.dias) {
    const veces = new Map();
    for (const dia of Object.values(days.dias)) {
      for (const [i, , n] of dia?.temas || []) veces.set(i, (veces.get(i) || 0) + (Number(n) || 0));
    }
    for (const [i, n] of veces) {
      const t = days.temas[i];
      if (t) sumarEntrada(porTitulo, t[1], t[2], n);
    }
    return { fuente: 'dias', porTitulo };
  }
  const artistas = Object.entries(artistTracks?.artists || {});
  for (const [artista, temas] of artistas) for (const t of temas || []) sumarEntrada(porTitulo, t[0], artista, Number(t[1]) || 0);
  return { fuente: artistas.length ? 'top' : 'ninguna', porTitulo };
}

function sumaDe(tema, indice) {
  if (!indice?.porTitulo) return 0;
  const artistas = artistasDe(tema);
  let total = 0;
  for (const k of new Set(titulosDe(tema).map(claveDeTitulo))) {
    for (const [artista, n] of (k && indice.porTitulo.get(k)) || []) if (artistMatches(artistas, artista)) total += n;
  }
  return total;
}

/** Cuántas veces escuchaste un tema, sumando sus ediciones. */
export const veces = (tema, indice) => sumaDe(tema, indice);

/** Tus me gusta por título (en cualquier edición) y por id. `likes` es la caché: `[{ track }]`. */
export function indiceDeLikes(likes) {
  const porTitulo = new Map();
  const ids = new Set();
  for (const x of likes || []) {
    const t = x?.track || x;
    if (!t?.name) continue;
    if (t.id) ids.add(t.id);
    sumarEntrada(porTitulo, t.name, (t.artists || []).map((a) => a?.name).filter(Boolean).join(', '), 1);
  }
  return { ids, porTitulo };
}
export const tieneLike = (tema, indice) => sumaDe(tema, indice) > 0;

// ── Lo que contestó Spotify ──────────────────────────────────────────────────

/**
 * Cuál de los candidatos guardados (`{ id, n, a, al, img }`) es el tema, o `null`. Primero los que no traen una marca de versión que el
 * tema no pedía («- Live», «- Remix»), después los del artista exacto, después el orden de Spotify.
 */
export function elegirCandidato(tema, candidatos) {
  const titulos = titulosDe(tema);
  const artistas = artistasDe(tema);
  const pedidos = new Set(marcadoresDeVersion(tema[0]));
  let mejor = null;
  for (const c of candidatos || []) {
    if (!c?.id || !titulos.some((t) => titleMatches(t, c.n)) || !artistMatches(artistas, (c.a || []).join(', '))) continue;
    const otraVersion = marcadoresDeVersion(c.n).some((m) => !pedidos.has(m));
    const exacto = (c.a || []).some((x) => artistas.some((w) => artistIsSame(w, x)));
    const orden = (otraVersion ? 2 : 0) + (exacto ? 0 : 1);
    if (!mejor || orden < mejor.orden) mejor = { orden, pista: c, otraVersion };
  }
  return mejor && { pista: mejor.pista, otraVersion: mejor.otraVersion };
}

// ── La selección y el plan ───────────────────────────────────────────────────

/** Los temas de un año (o de toda la década, sin `anio`) y de un rango de puestos, en el orden del dato. */
export function seleccionar(temas, { anio = null, rango = RANGO_DEFECTO } = {}) {
  const { min, max } = RANGOS[rango] || RANGOS[RANGO_DEFECTO];
  return (temas || []).filter((t) => t[3] >= min && t[3] <= max && (!anio || t[2] === Number(anio)));
}

/**
 * Reparte los temas en grupos; cada uno cae en UNO solo y la suma de los grupos da `total`.
 *   · `buscados`: Map clave → `{ candidatos }`; `enviados`: Set de claves; `plays`: lo de `loadTrackPlays()`, por id.
 *   · `listos`: `[{ tema, clave, claves, pista, otraVersion }]`. Dos temas que dan la misma pista son una fila con las dos `claves`, y
 *     cuentan una vez: el segundo no suma en `total`.
 */
export function plan(temas, { indice = null, likes = null, buscados = new Map(), enviados = new Set(), plays = null } = {}) {
  const p = { total: 0, escuchados: [], conLike: [], enviados: [], listos: [], noEncontrados: [], porBuscar: [] };
  const elegidos = new Map();
  const idsEnviados = new Set();
  for (const tema of temas || []) {
    const clave = claveDeTema(tema);
    const r = buscados.get(clave);
    const e = r ? elegirCandidato(tema, r.candidatos) : null;
    elegidos.set(clave, e);
    if (e && enviados.has(clave)) idsEnviados.add(e.pista.id);
  }
  const filaDe = new Map();
  for (const tema of temas || []) {
    const clave = claveDeTema(tema);
    const e = elegidos.get(clave);
    if (enviados.has(clave)) p.enviados.push(tema);
    else if (tieneLike(tema, likes)) p.conLike.push(tema);
    else if (veces(tema, indice) >= ESCUCHAS_PARA_SACAR) p.escuchados.push(tema);
    else if (!buscados.has(clave)) p.porBuscar.push(tema);
    else if (!e) p.noEncontrados.push({ tema, clave, candidatos: buscados.get(clave)?.candidatos || [] });
    else if (likes?.ids?.has(e.pista.id)) p.conLike.push(tema);
    else if (escuchadaPorId(e.pista.id, plays)) p.escuchados.push(tema);
    else if (idsEnviados.has(e.pista.id)) continue;
    else if (filaDe.has(e.pista.id)) { filaDe.get(e.pista.id).claves.push(clave); continue; }
    else {
      const fila = { tema, clave, claves: [clave], ...e };
      filaDe.set(e.pista.id, fila);
      p.listos.push(fila);
    }
    p.total++;
  }
  return p;
}

// `tracks[id]` es `[escuchas, segundos]`; con un tercer campo 'p' solo hubo reproducciones cortas, que no son escuchas.
function escuchadaPorId(id, plays) {
  const x = plays?.tracks?.[id];
  return !!x && x[2] !== 'p' && x[0] >= ESCUCHAS_PARA_SACAR;
}

// ── Los textos ───────────────────────────────────────────────────────────────

const N = (n) => Number(n).toLocaleString('es-ES');

export const etiquetaDecada = (d) => (d === 1950 ? 'Años 50 (desde 1958)' : d < 2000 ? `Años ${d % 100}` : `Años ${d}`);
export const claveDeSeleccion = ({ decada, anio, rango }) => `${decada}|${anio || 'todo'}|${rango}`;
export const nombreSugerido = ({ decada, anio, rango }) =>
  `Billboard ${anio || (decada < 2000 ? `${decada % 100}s` : `${decada}s`)} · ${RANGOS[rango].corto}`;

export function textoCuenta(p) {
  const partes = [
    [p.conLike.length, (n) => `${N(n)} con me gusta`],
    [p.escuchados.length, (n) => `${N(n)} ya ${n === 1 ? 'escuchado' : 'escuchados'}`],
    [p.enviados.length, (n) => `${N(n)} ya en una playlist`],
    [p.listos.length, (n) => `${N(n)} ${n === 1 ? 'encontrado' : 'encontrados'}`],
    [p.noEncontrados.length, (n) => `${N(n)} ${n === 1 ? 'no está en Spotify o no se reconoce' : 'no están en Spotify o no se reconocen'}`],
    [p.porBuscar.length, (n) => `${n === 1 ? 'falta' : 'faltan'} ${N(n)} por buscar`],
  ].filter(([n]) => n > 0).map(([n, f]) => f(n));
  return `${[`${N(p.total)} ${p.total === 1 ? 'tema' : 'temas'}`, ...partes].join(' · ')}.`;
}

export const TEXTO_FUENTE = {
  dias: 'Las escuchas salen de tu detalle por día.',
  top: 'Solo miro los seis temas que más escuchas de cada artista: carga el detalle por día en Calendario para filtrar mejor.',
  ninguna: 'Sin tu historial, solo se descartan tus me gusta.',
};
export const TEXTO_COSTE = 'Cada tema es una búsqueda. La última vez Spotify cortó tras unas 600 y no volvió hasta el día siguiente; la cuota la comparte toda la app.';
export const TITULO_COSTE = 'Medido una vez: 591 búsquedas el 23/12/2026. No es un límite publicado por Spotify.';
export const TEXTO_OCUPADO = 'Otra pestaña está buscando temas de Billboard. Espera a que termine.';

export function textoCorte({ tipo, busquedas }) {
  const n = `${N(busquedas)} ${busquedas === 1 ? 'búsqueda' : 'búsquedas'}`;
  if (tipo === 'error') return `Spotify dejó de contestar después de ${n}. Lo encontrado queda guardado: sigue mañana desde aquí.`;
  if (tipo === 'lectura') return `No se ha podido leer en este navegador lo ya buscado, así que la búsqueda ha parado después de ${n}.`;
  if (tipo === 'guardado') return `No se ha podido guardar en este navegador lo que contestó Spotify, así que la búsqueda ha parado después de ${n}.`;
  return `Has parado después de ${n}. Lo encontrado queda guardado.`;
}
export const textoOtraVersion = (nombre) => `Es otra versión: «${nombre}».`;
