// El escaneo de los géneros contra MusicBrainz (v=400, tanda 168; hasta v=399, contra Last.fm).
//
// Pregunta por cada artista al que le falta (`faltaBuscar()`), de a uno y retomable, y lo guarda en el almacén de
// `util/generos-artista.js`. Es UN bucle para los tres que buscan: `#generos` (el historial, `universo()`), `#genre`
// (tus me gusta) y «Agrupar por estilo» de `#recs`. TODO lo que toca el mundo va inyectado —la red, el reloj, el
// guardado y la señal para parar—: `tests/generos-mb.test.mjs` y `tests/generos-escaneo.test.mjs` lo corren en Node.
// De quién son las etiquetas y qué se guarda NO se decide acá: es `util/generos-mb.js`.
//
// 🔴 El ritmo (1.200 ms entre comienzos), las esperas, la pausa a los 8 fallos y EL CANDADO son los de `#mapa`,
// importados: MusicBrainz cuenta por IP y no le importa cuál de las dos vistas pregunta. Hasta v=399 esto tenía su
// propio candado, y dos pestañas (países y géneros) habrían ido al doble.
//
// Con el buscador saturado, MusicBrainz contesta 503 (`x-ratelimit-who: search-shed`) aunque se respete el ritmo: la
// tanda 168 vio más de la mitad de los pedidos así, una noche. Por eso un fallo se reintenta y nunca se guarda.

import { esperaTrasFallo, FALLOS_PARA_PAUSAR, INTERVALO_MS, duracionCorta, ritmoDesde } from './mapa-escaneo.js?v=402';
import { prefijoGeneros } from './generos-artista.js?v=402';
// v=314: «Cuánto se sabe» decide con la regla del género (ver la cabecera de `generos-regla.js`, que importa
// `yaBuscado` de acá: el import es circular a propósito y ninguno de los dos usa lo del otro al cargarse).
import { generosDeArtista } from './generos-regla.js?v=402';
import { preguntarGeneros, loQueSeGuarda, faltaBuscar, tieneMarca } from './generos-mb.js?v=402';

// La dicen las cuatro vistas que toman el candado (`features/mapa.js` también).
export const TEXTO_OCUPADO = 'Ya hay una búsqueda de países o de géneros en marcha en otra pestaña.';

// Lo medido del ritmo, ACUMULADO entre cargas (el molde de `mapa_ritmo_v1_`): con el uid en la
// clave y dentro del valor. NO está en `CONSERVAR_PREFIJOS`: «Limpiar caché» lo borra (es una
// medición, no un dato).
export const PREFIJO_RITMO = 'generos_ritmo_v1_';
export const claveRitmo = (uid) => `${PREFIJO_RITMO}${uid}`;
// v=400: el valor dice de qué fuente es. Uno sin `fuente` es de Last.fm (otra latencia y otro ritmo) y se lee como
// vacío. No se sube `VERSION_RITMO`: la comparte `#mapa` y le borraría la suya.
const FUENTE_RITMO = 'musicbrainz';
export const ritmoParaGuardar = (ritmo, uid) => ({ ...ritmo, uid, fuente: FUENTE_RITMO });
export const ritmoGuardado = (valor, uid) => ritmoDesde(valor?.uid === uid && valor.fuente === FUENTE_RITMO ? valor : null);

/**
 * ¿Alguien contestó ya por este artista? Sí si `fuentes.lastfm` no es `null` (aunque sea `tags: []`: «pregunté y no
 * hay»), si MusicBrainz tiene la marca de la regla (v=400), o si `fuentes.migrado` trae AL MENOS una etiqueta. Un
 * `migrado` vacío o un `musicbrainz` sin marca no cuentan: salieron de un `limit=1` a ciegas. `statsfm` solo, tampoco.
 * Es para decir la verdad en pantalla («sin buscar» o «no tiene»); a quién se le pregunta lo decide `faltaBuscar()`.
 */
export function yaBuscado(registro) {
  const f = registro?.fuentes;
  if (!f) return false;
  if (tieneMarca(registro)) return true;
  if (f.lastfm && Array.isArray(f.lastfm.tags)) return true;
  return !!(f.migrado && Array.isArray(f.migrado.tags) && f.migrado.tags.length > 0);
}

/**
 * Qué hacer con una respuesta: `ok`, `reintentar` (de MusicBrainz, no del artista) o `del-artista` (un 400: se sigue
 * con el siguiente, sin guardar). Un 200 sin la lista que se pidió no es «no hay»: se reintenta.
 */
export function clasificarMB({ status, datos }, tipo) {
  if (status === 200) return Array.isArray(datos?.[tipo === 'grabacion' ? 'recordings' : 'artists']) ? 'ok' : 'reintentar';
  if (status === 'red' || status === 429 || (typeof status === 'number' && status >= 500)) return 'reintentar';
  return 'del-artista';
}

/**
 * Corre el escaneo hasta terminar, parar o pausarse.
 *
 * @param {object}   o
 * @param {Array}    o.lista       `[{ nombre, tema }]` YA en orden (`universo()` de `mapa-paises.js` sirve tal cual)
 * @param {Function} o.registro    `(nombre) => registro | null` (el del almacén)
 * @param {Function} o.pedir       `async (url, {signal}) => ({status, datos})`; tira si la red falla
 * @param {Function} o.guardar     `async (nombre, tags, extra) => boolean` (false: no se pudo)
 * @param {object}   o.reloj       `{ ahora(): ms, esperar(ms, signal): Promise }`
 * @param {{artistas: Map, areas: Map}} [o.mapa]  lo que `#mapa` ya tiene guardado (solo se lee)
 * @param {AbortSignal} [o.signal]
 * @param {Function} [o.seguir]    `() => boolean`, después de cada `await` (la vigencia de la ruta)
 * @param {Set}      [o.saltar]    nombres que no se piden: los que ya fallaron en la sesión
 * @param {Set}      [o.sinTema]   ídem, los homónimos sin tema para desempatar
 * @param {Function} [o.onPeticion] `({nombre, tipo, status, resultado, comienzo, reintento})`
 * @param {Function} [o.onArtista]  `(nombre, 'resuelto' | 'no-se-pudo' | 'sin-tema', clase | status)`
 * @returns {Promise<{motivo: 'completo'|'parado'|'pausa'|'no-guarda', noSePudo: string[], peticiones: number}>}
 */
export async function escanearGeneros({
  lista, registro, pedir, guardar, reloj, mapa = null,
  signal = null, seguir = () => true, saltar = new Set(), sinTema = new Set(), onPeticion = null, onArtista = null,
}) {
  const sigo = () => !signal?.aborted && seguir();
  const noSePudo = [];
  let ultimoComienzo = -Infinity;
  let fallosSeguidos = 0;
  let peticiones = 0;

  // Un pedido, con sus reintentos. «Fallé al preguntar» no sale de acá como resultado: o se
  // reintenta, o pausa, o para. Nunca llega a guardarse (la regla de `util/cache-solo-exitos.js`).
  async function pedirUno(nombre, url, tipo) {
    let intentosFallidos = 0;
    let listoDesde = -Infinity;
    for (;;) {
      if (!sigo()) return { motivo: 'parado' };
      // UNA espera como mucho, y la sigue un fetch (Chrome espacia los `setTimeout` encadenados
      // de una pestaña oculta: ver la cabecera de `mapa-escaneo.js`).
      const espera = Math.max(ultimoComienzo + INTERVALO_MS, listoDesde) - reloj.ahora();
      if (espera > 0) {
        await reloj.esperar(espera, signal);
        if (!sigo()) return { motivo: 'parado' };
      }
      const comienzo = reloj.ahora();
      ultimoComienzo = comienzo;
      peticiones++;
      let status, datos = null;
      try {
        const r = await pedir(url, { signal });
        status = r.status;
        datos = r.datos ?? null;
      } catch (e) {
        if (signal?.aborted || e?.name === 'AbortError') return { motivo: 'parado' };
        status = 'red';
      }
      const resultado = clasificarMB({ status, datos }, tipo);
      onPeticion?.({ nombre, tipo, status, resultado, comienzo, reintento: intentosFallidos > 0 });
      // Lo que ya llegó se aprovecha aunque hayas salido: si con eso alcanza, se guarda, y no se pide nada más.
      if (resultado === 'ok') { fallosSeguidos = 0; return { ok: datos }; }
      if (!sigo()) return { motivo: 'parado' };
      fallosSeguidos++;
      if (fallosSeguidos >= FALLOS_PARA_PAUSAR) return { motivo: 'pausa' };
      if (resultado === 'del-artista') return { delArtista: status };
      intentosFallidos++;
      listoDesde = reloj.ahora() + esperaTrasFallo(intentosFallidos);
    }
  }

  for (const it of lista) {
    if (!sigo()) return { motivo: 'parado', noSePudo, peticiones };
    if (saltar.has(it.nombre) || sinTema.has(it.nombre)) continue;
    if (!faltaBuscar(registro(it.nombre), it.nombre)) continue;   // 0 peticiones por él

    const r = await preguntarGeneros(it, {
      enMapa: mapa?.artistas.get(it.nombre) ?? null, areas: mapa?.areas,
      pedir: (url, tipo) => pedirUno(it.nombre, url, tipo),
    });
    if (r.corte?.motivo) return { motivo: r.corte.motivo, noSePudo, peticiones };
    if (r.corte) {
      noSePudo.push(it.nombre);
      saltar.add(it.nombre);
      onArtista?.(it.nombre, 'no-se-pudo', r.corte.delArtista);
      continue;
    }
    if (!r.guardar) {
      sinTema.add(it.nombre);
      onArtista?.(it.nombre, 'sin-tema', r.clase);
      continue;
    }

    // Guardar ANTES de la petición siguiente.
    const g = loQueSeGuarda(registro(it.nombre), r);
    const guardado = await guardar(it.nombre, g.tags, g.extra);
    // Si la IndexedDB no escribe, seguir pidiendo sería gastar peticiones para nada.
    if (guardado === false) return { motivo: 'no-guarda', noSePudo, peticiones };
    onArtista?.(it.nombre, 'resuelto', r.clase);
  }
  return { motivo: sigo() ? 'completo' : 'parado', noSePudo, peticiones };
}

// v=380 (tanda 143): lo que relee el que tiene el candado, UNA sola vez para `#generos` y para «Agrupar por
// estilo» de `#recs` (la regla de v=219). Hasta v=379 vivía adentro de `features/generos.js`; `#recs` no releía
// nada y su `Map` (memoizado por uid en `crearAlmacenGeneros`) no veía lo que otra pestaña guardó después.
// Declaraciones aparte: las de arriba no se tocan (`tests/generos-regla.test.mjs` las vigila byte a byte).

/**
 * Lo guardado en este navegador para `uid`, releído de IndexedDB: otra pestaña pudo haber buscado artistas
 * mientras ésta miraba. `entradasEnRango` va inyectado (la vista pasa `idbEntriesEnRango`).
 *
 * @returns {Promise<Map<string, object>>} por `v.nombre`, solo los de este uid, con nombre de texto y `fuentes`
 */
export async function leerFrescos(uid, entradasEnRango) {
  const m = new Map();
  for (const [, v] of await entradasEnRango(prefijoGeneros(uid))) {
    if (v && v.uid === uid && typeof v.nombre === 'string' && v.fuentes) m.set(v.nombre, v);
  }
  return m;
}

/**
 * El registro de un artista: el del almacén de esta pestaña o, si otra ya lo buscó, el releído. `frescosDe`
 * es una FUNCIÓN que devuelve el `Map`, no el `Map`: `#generos` arma el registro al abrir y reasigna sus
 * frescos recién adentro del candado, así que tiene que leerlos en el momento.
 * v=400: antes que nada, el que tenga la marca de MusicBrainz: si no, se volvería a pedir lo que otra pestaña ya trajo.
 */
export function registroConFrescos(registroPropio, frescosDe) {
  return (nombre) => {
    const a = registroPropio(nombre);
    if (tieneMarca(a)) return a;
    const b = frescosDe().get(String(nombre).toLowerCase());
    if (tieneMarca(b)) return b;
    if (yaBuscado(a)) return a;
    return yaBuscado(b) ? b : (a ?? b ?? null);
  };
}

// En décimas de minuto, enteras: así las cinco filas suman EXACTAMENTE el total (la misma cuenta
// que `decimas()` de `mapa-paises.js`, que no está exportada).
const decimas = (min) => Math.round((Number(min) || 0) * 10);

/**
 * «Cuánto se sabe»: cinco filas que suman exactamente los minutos de todo el historial (v=314; hasta
 * v=313 eran cuatro y «con etiquetas» mezclaba a los que no tienen ninguna de género). Decide
 * `generosDeArtista` (`util/generos-regla.js`), la misma regla que pinta los géneros:
 *   · conGeneros: al menos una etiqueta de género (de cualquier fuente: también lo de `#genre` y lo migrado);
 *   · sinGenero: con etiquetas, pero ninguna de género (un país, «female vocalists», basura);
 *   · noTiene: ya contestaron y no hay nada que usar: vacío, varios con ese nombre, o el autocorrect de Last.fm devolvió OTRO;
 *   · sinBuscar: del universo, sin etiquetas y sin buscar todavía;
 *   · menos10: los de menos de 10 min (no se buscan).
 * Cada una `{ artistas, decimas }`. `pendientes` = los del universo que el escaneo pediría (`faltaBuscar`): incluye a
 * los que Last.fm no conocía, que por eso están en «noTiene» y también por pedir.
 */
export function armarCobertura({ totals, lista, registro }) {
  let total = 0, todos = 0;
  for (const t of Object.values(totals || {})) { total += decimas(t?.[1]); todos++; }
  const vacia = () => ({ artistas: 0, decimas: 0 });
  const filas = { conGeneros: vacia(), sinGenero: vacia(), noTiene: vacia(), sinBuscar: vacia(), menos10: vacia() };
  const filaDe = { 'sin-genero': filas.sinGenero, 'no-tiene': filas.noTiene, 'sin-buscar': filas.sinBuscar };
  let enUniverso = 0, pendientes = 0;
  for (const it of lista) {
    enUniverso += it.decimas;
    const reg = registro(it.nombre);
    if (faltaBuscar(reg, it.nombre)) pendientes++;
    const { motivo } = generosDeArtista(reg, it.nombre);
    const fila = motivo === null ? filas.conGeneros : filaDe[motivo];
    fila.artistas++;
    fila.decimas += it.decimas;
  }
  filas.menos10 = { artistas: todos - lista.length, decimas: total - enUniverso };
  return { total, filas, universo: lista.length, pendientes };
}

const fmtEs = (n) => Number(n || 0).toLocaleString('es-ES', { maximumFractionDigits: 0 });

/** La línea de lo que falta, con las dos cotas de `estimarLoQueFalta` (castellano de España). */
export function textoLoQueFalta(est) {
  const bajo = duracionCorta(est.minutosBajo), alto = duracionCorta(est.minutosAlto);
  const rango = bajo === alto ? alto : `entre ${bajo} y ${alto}`;
  return `Quedan ~${fmtEs(est.peticiones)} peticiones: ${rango}, según cuántos fallos dé MusicBrainz.`;
}
