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

import { normText, titleMatches, artistMatches, artistIsSame, limpiaParaQuery, tokensDeVersion, tituloBase, similarity } from './track-match.js?v=402';
import { songKey } from './song-identity.js?v=402';
import { marcadoresDeVersion } from './likes-de-la-obra.js?v=402';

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

const X_QUE_SEPARA = /^(.*?\S)\s+x\s+(?!(?:feat|featuring|ft|with|and|vs|or)(?![\p{L}\p{N}])|[&,])\S/iu;

/**
 * El artista que se BUSCA: el principal, cortado en la « x » que une a dos («Alfa x Beta» da «Alfa»; «Alfa Nas X», entero). 🔴 Va aparte de
 * `artistaPrincipal` a propósito: esa la usa el horneado, y cambiarla cambiaría las claves de lo ya buscado y enviado (T163).
 */
export function artistaDeBusqueda(performer) {
  const s = artistaPrincipal(performer);
  const trozo = s.match(X_QUE_SEPARA)?.[1].trim();
  return trozo && normText(trozo).length ? trozo : s;
}

/** Un sencillo con dos temas («Tema Uno/Tema Dos») da los dos; «24/7» no se parte. */
export function mitades(titulo) {
  const s = String(titulo || '').trim();
  const partes = s.split('/').map((x) => x.trim());
  return partes.length > 1 && partes.every((x) => letras(x) >= 3) ? partes : [s];
}

const titulosDe = (tema) => [...new Set([String(tema[0] || ''), ...mitades(tema[0])])];
const artistasDe = (tema) => [String(tema[1] || ''), artistaPrincipal(tema[1])];

// «&», «'n'» y «and» son la misma palabra (T163).
const Y_INGLESA = /&|(?<![\p{L}\p{N}])(?:['‘’`]\s?n(?:\s?['‘’`])?|n['‘’`])(?![\p{L}\p{N}])/giu;
const conAnd = (s) => String(s || '').replace(Y_INGLESA, ' and ');
const plano = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Solo letras y números, sin espacios: «Tema A.B.» y «Tema (AB)» dan lo mismo. */
const pegado = (s) => plano(s).replace(/[^a-z0-9]/g, '');

const PARENTESIS_DE_MAS = /\(\s*(?:from|featuring|feat|ft|with)\b[^()]*(?:\([^()]*\)[^()]*)*\)?/gi;

/** La búsqueda de Spotify de un tema: `track:"…" artist:"…"`, sin la parte que quede vacía. */
export function consulta(tema) {
  const titulo = mitades(tema[0])[0]
    .replace(PARENTESIS_DE_MAS, ' ')
    .trim()
    .replace(/^(.*\S)\s*\([^()]*\)$/, '$1')
    .replace(/[()]/g, ' ');
  const t = limpiaParaQuery(titulo);
  const a = limpiaParaQuery(artistaDeBusqueda(tema[1]));
  return [t && `track:"${t}"`, a && `artist:"${a}"`].filter(Boolean).join(' ');
}

/** La clave de un tema, en lo guardado y en los enviados. */
export const claveDeTema = (tema) => `${tema[0]}|${tema[1]}`.toLowerCase();

// ── Lo que ya conoces ────────────────────────────────────────────────────────

const claveDeTitulo = (titulo) => songKey(conAnd(titulo), '').split('||')[0].replace(/ /g, '');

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
//
// Un candidato es SEGURO, DUDOSO o ninguno (T163). El dudoso sale sin marcar y con un aviso: por el nombre no hay forma de saber si «Alfa» y
// «Alfa Cosmos» son la misma persona. `track-match.js` no se toca, lo usan los previews, las letras y los me gusta: lo que se acepta de más
// está todo aquí. Un tema trae muchas comparaciones y `plan()` se recalcula en cada búsqueda: las expresiones regulares, una sola vez.

const IMITACION = /(?<![\p{L}\p{N}])(?:karaoke|tributes?|in the style of|made (?:famous|popular) by|originally performed by|backing (?:version|track)s?)(?![\p{L}\p{N}])/iu;
const GRUPOS = /\([^()]*\)|\[[^[\]]*\]/g;
const COLA = /\s[-–—]\s+.*$/;
const NO_TAPADO = /[^a-z0-9*]/g;
const MIN_TAPADO = 4;

// Palabras de una coletilla que no dicen que sea otra grabación.
const INOCUAS = new Set(['remaster', 'remastered', 'digital', 'digitally', 'single', 'album', 'lp', 'ep', 'radio', 'edit', 'version', 'mono',
  'stereo', 'original', 'mix', 'explicit', 'clean', 'main', 'full', 'short', 'long', 'video', 'inch', 'in', 'the', 'bonus', 'track']);

/** «T*ma» y «Tema»: el mismo largo y cada letra igual o tapada en alguno de los dos. Todo tapado no dice nada. */
function igualesTapados(a, b) {
  if (a.length !== b.length || a.length < MIN_TAPADO || !(a.includes('*') || b.includes('*'))) return false;
  let vistas = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] === b[i] && a[i] !== '*') vistas++;
    else if (a[i] !== '*' && b[i] !== '*') return false;
  }
  return vistas > 0;
}
const formasTapadas = (s, sinCola) => {
  const sinGrupos = plano(s).replace(GRUPOS, ' ');
  return [plano(s), sinCola ? sinGrupos.replace(COLA, '') : sinGrupos].map((x) => x.replace(NO_TAPADO, ''));
};

function mismoTitulo(pedido, nombre) {
  if (titleMatches(pedido, nombre)) return true;
  const a = conAnd(pedido), b = conAnd(nombre);
  if (titleMatches(a, b)) return true;
  const na = normText(a), pa = na.replace(/ /g, '');
  if (pa && pa === normText(b).replace(/ /g, '')) return true;
  const ga = pegado(a);
  if (ga && ga === pegado(b)) return true;
  const deVersion = tokensDeVersion(nombre).size > 0 && tokensDeVersion(pedido).size === 0;
  // Una sola palabra con coletilla de versión. «Tema Loco» no lo es: la base tiene que ser la misma.
  if (deVersion && pa && !na.includes(' ') && tituloBase(b).replace(/ /g, '') === pa) return true;
  if (!pedido.includes('*') && !nombre.includes('*')) return false;
  const tb = formasTapadas(b, deVersion);
  return formasTapadas(a, false).some((x, i) => igualesTapados(x, tb[i]));
}

const PARECIDO = 0.8;   // el `ARTIST_MIN` de `track-match.js`, que no se exporta
const sinThe = (s) => String(s || '').trim().replace(/^the\s+/i, '');

/** El mismo nombre como está escrito, o casi. */
const mismoEscrito = (a, b) => plano(a).trim() === plano(b).trim() || artistIsSame(a, b);
/** El mismo artista: eso, o igual sin espacios, puntos ni «The» («'N Alfa» y «*NALFA», «Alfa & Beta» y «Alfa And Beta»). */
function mismoArtista(a, b) {
  if (mismoEscrito(a, b)) return true;
  const x = pegado(sinThe(a));
  return !!x && (x === pegado(sinThe(b)) || pegado(sinThe(conAnd(a))) === pegado(sinThe(conAnd(b))));
}

/** Cómo se parecen dos nombres: 3 = el mismo; 2 = parecido, o uno contenido en otro con dos palabras o más; 1 = por UNA palabra; 0 = nada. */
function parentesco(a, b) {
  if (mismoArtista(a, b)) return 3;
  if (!artistMatches(a, b)) return 0;
  if (similarity(normText(a), normText(b)) >= PARECIDO) return 2;
  return Math.min(...[a, b].map((s) => normText(s).replace(/^the /, '').split(' ').length)) > 1 ? 2 : 1;
}

const SEPARADORES = new RegExp(SEPARADOR.source, 'giu');
const DE_MAS_EN_NOMBRE = /[()"]/g;

/** Los nombres de un tema: el entero, los principales («Alfa/BTA Featuring Gama» tiene dos) y los invitados. */
function nombresDe(tema) {
  const entero = String(tema[1] || '').trim();
  const principal = artistaPrincipal(entero);
  const busqueda = artistaDeBusqueda(entero);
  const corte = entero.search(SEPARADOR);
  const barras = (corte > 0 ? entero.slice(0, corte) : entero).split('/').map((x) => x.trim());
  const principales = [...new Set([busqueda, ...(barras.length > 1 && barras.every((x) => letras(x) >= 3) ? barras : [])])];
  const invitados = entero.split(SEPARADORES).flatMap((x) => x.split(/\/|\s+x\s+/i)).map((x) => x.replace(DE_MAS_EN_NOMBRE, ' ').trim())
    .filter((x) => normText(x).length > 1 && !principales.some((p) => mismoArtista(p, x) || tieneTodas(p, x)));
  return { iguales: [...new Set([entero, principal, ...principales])], principales, invitados, base: [entero, principal] };
}
// Un trozo del propio principal no es un invitado.
function tieneTodas(p, x) {
  const de = new Set(normText(p).split(' '));
  return normText(x).split(' ').every((w) => de.has(w));
}

const INVITADO_EN_TITULO = /(?<![\p{L}\p{N}])(?:feat|ft|featuring)(?![\p{L}\p{N}])\.?\s+([^()[\]]+)/iu;
/** El título anuncia un invitado que el tema no nombra. */
function traeInvitadoAjeno(nombre, performer) {
  const invitado = nombre.match(INVITADO_EN_TITULO)?.[1];
  if (!invitado) return false;
  const suyas = new Set(plano(performer).split(/[^a-z0-9]+/).filter(Boolean));
  return !plano(invitado).split(/[^a-z0-9]+/).some((w) => suyas.has(w));
}

/** `null` si no es suyo; si no, `{ seguro, exacto }`. */
function relacion(nombres, artistas, nombre) {
  if (artistas.some((x) => nombres.iguales.some((n) => mismoEscrito(n, x)))) return { seguro: true, exacto: true };
  if (artistas.some((x) => nombres.iguales.some((n) => mismoArtista(n, x)))) {
    // «A'lfa» y «Alfa» pueden ser dos personas: si además trae un invitado que el tema no tiene, lo decide Ian.
    const seguro = !traeInvitadoAjeno(nombre, nombres.iguales[0]);
    return { seguro, exacto: seguro };
  }
  const p = Math.max(0, ...artistas.flatMap((x) => nombres.principales.map((n) => parentesco(n, x))));
  if (p >= 2) return { seguro: true, exacto: false };
  const invitado = nombres.invitados.some((n) => artistas.some((x) => parentesco(n, x) > 0));
  if (p === 1 && invitado) return { seguro: true, exacto: false };
  // 🔴 Un invitado solo NO alcanza: dos temas homónimos con el mismo invitado son de dos personas distintas.
  return p === 1 || invitado || artistMatches(nombres.base, artistas.join(', ')) ? { seguro: false, exacto: false } : null;
}

/** 0 = el tema tal cual; más = más lejos: 1, solo un marcador («- Radio Edit»); 2, palabras de otra grabación; 3, las dos cosas («- Fulano Remix»). */
function lejania(nombre, pedidos, palabras) {
  const marcador = marcadoresDeVersion(nombre).some((m) => !pedidos.has(m));
  const ajenas = [...tokensDeVersion(nombre)].some((t) => !INOCUAS.has(t) && !palabras.has(t) && !/^\d+$/.test(t));
  return (marcador ? 1 : 0) + (ajenas ? 2 : 0);
}

/**
 * Cuál de los candidatos guardados (`{ id, n, a, al, img }`) es el tema, o `null`. Primero los seguros, después los que no son otra versión
 * («- Live», «- Fulano Soul Version»), después los del artista exacto. Entre los que empatan, la versión menos lejana, el que lo firma primero
 * (un remake que lo trae de invitado no le gana al original) y el orden de Spotify.
 */
export function elegirCandidato(tema, candidatos) {
  const titulos = titulosDe(tema);
  const nombres = nombresDe(tema);
  const pideImitacion = IMITACION.test(tema[0]) || IMITACION.test(tema[1]);
  const pedidos = new Set(marcadoresDeVersion(tema[0]));
  const palabras = new Set(plano(tema[0]).split(/[^a-z0-9]+/));
  let mejor = null;
  for (const c of candidatos || []) {
    if (!c?.id || !titulos.some((t) => mismoTitulo(t, c.n))) continue;
    const artistas = (c.a || []).filter(Boolean);
    if (!pideImitacion && [c.n, ...artistas].some((x) => IMITACION.test(x))) continue;
    const r = relacion(nombres, artistas, c.n);
    if (!r) continue;
    const lejos = lejania(c.n, pedidos, palabras);
    const suyo = artistas.length < 2 || nombres.iguales.some((n) => mismoArtista(n, artistas[0]));
    const orden = (r.seguro ? 0 : 32) + (lejos ? 16 : 0) + (r.exacto ? 0 : 8) + lejos * 2 + (suyo ? 0 : 1);
    if (!mejor || orden < mejor.orden) mejor = { orden, pista: c, otraVersion: lejos > 0, dudoso: !r.seguro };
  }
  return mejor && { pista: mejor.pista, otraVersion: mejor.otraVersion, dudoso: mejor.dudoso };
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
 *   · `listos`: `[{ tema, clave, claves, pista, otraVersion, dudoso }]`. Dos temas que dan la misma pista son una fila con las dos `claves`, y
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

// Con `tema` (la vista no lo pasa si fue un 429, que es la cuota y no el tema) dice cuál falló.
export function textoCorte({ tipo, busquedas, tema = null }) {
  const n = `${N(busquedas)} ${busquedas === 1 ? 'búsqueda' : 'búsquedas'}`;
  if (tipo === 'error' && tema) return `La búsqueda ha fallado con «${tema[0]}», de ${tema[1]}, después de ${n}. Ese tema queda para el final: puedes seguir buscando.`;
  if (tipo === 'error') return `Spotify dejó de contestar después de ${n}. Lo encontrado queda guardado: sigue mañana desde aquí.`;
  if (tipo === 'lectura') return `No se ha podido leer en este navegador lo ya buscado, así que la búsqueda ha parado después de ${n}.`;
  if (tipo === 'guardado') return `No se ha podido guardar en este navegador lo que contestó Spotify, así que la búsqueda ha parado después de ${n}.`;
  return `Has parado después de ${n}. Lo encontrado queda guardado.`;
}
export const textoOtraVersion = (nombre) => `Es otra versión: «${nombre}».`;
export const textoOtroArtista = (artistas) => `Puede ser de otro artista: ${(artistas || []).join(', ')}.`;
