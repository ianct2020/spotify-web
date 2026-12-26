// Las tapas de quien importa su ZIP (tanda 171): lo que lee, pide y escribe. La regla pura está en `util/tapas-propias.js`.
//
// Dos fuentes, y ninguna gasta cupo de la API: los me gusta ya cargados (0 pedidos) y `open.spotify.com/oembed`, el mismo que
// usa la ficha de canción, con un botón de «Mis tapas».
//
// 🔴 CON EL DUEÑO ESTE MÓDULO NO HACE NADA: ni lee, ni escribe, ni pide. Sus tapas vienen horneadas, y una clave `local_` suya
//    le ganaría a los JSON del repo en `loadOne()`. La puerta es `motivoSinImportCompleto()`, la misma del import.
// ⚠️ `history-data.js` NO puede importar este archivo (ni el de `util/`): varias suites lo cargan con un loader que reemplaza
//    todo lo que no conoce.

import { idbGetCached, idbSetCached } from '../idb.js?v=405';
import { getBestAvailableLikes, getCurrentUserId } from '../api.js?v=405';
import { hayLikesDeOtro } from '../util/likes-de-otro.js?v=405';
import { localKey, motivoSinImportCompleto, esCuentaDelDueno, olvidarHistorialEnMemoria, LOCAL_TTL_MIN } from './history-data.js?v=405';
import { PARTES, tapasConocidas, tapasDeLikes, marcadasSinTapa, aplicarTapas, porBuscar, tapaDeOembed } from '../util/tapas-propias.js?v=405';

const PAUSA_MS = 400;        // el ritmo de `scripts/bake-covers.py`
const GUARDAR_CADA = 25;
const TOPE_PEDIDO_MS = 20000;

// La cuenta que este navegador tiene por vigente. Es la clave que usa `epocaDeLikes()` (api.js, que no la exporta): la escribe
// `revisarCambioDeUsuario()` en cada cambio, también desde OTRA pestaña, que es lo que el memo de `getCurrentUserId()` no ve.
function cuentaVigente() {
  try { return localStorage.getItem('fonoteca_last_user_id'); } catch { return null; }
}
const sigueSiendo = (uid) => cuentaVigente() === uid;

/** El uid de quien puede tener tapas propias, o `null`: el dueño, o la identidad sin confirmar. */
async function cuentaConTapas() {
  if (await motivoSinImportCompleto()) return null;
  return (await getCurrentUserId()) || null;
}

async function leerRegistros(uid) {
  const vs = await Promise.all(PARTES.map((p) => idbGetCached(localKey(uid, p))));
  return Object.fromEntries(PARTES.map((p, i) => [p, vs[i]]));
}

/** Escribe en los tres. Cada uno se relee justo antes, y la cuenta se mira antes de cada escritura. `false` si cambió. */
async function escribir(uid, mapa, sinTapa) {
  for (const parte of PARTES) {
    const clave = localKey(uid, parte);
    const reg = await idbGetCached(clave);
    if (!sigueSiendo(uid)) return false;
    if (reg && aplicarTapas(parte, reg, mapa, sinTapa)) await idbSetCached(clave, reg, LOCAL_TTL_MIN);
  }
  return true;
}

/**
 * Pone las tapas que ya están en este navegador: las de los me gusta y las que otro registro ya tenía. 0 pedidos.
 * Devuelve `{ puestas, faltan }` (`puestas`: filas cambiadas; `faltan`: discos que oEmbed todavía puede traer), o `null` si no
 * hay nada que hacer acá (el dueño, sin historial propio, o la cuenta cambió).
 */
export async function tapasDeLosLikes() {
  const uid = await cuentaConTapas();
  if (!uid) return null;
  const regs = await leerRegistros(uid);
  if (!regs.listened) return null;
  const mapa = tapasConocidas(regs);
  if (!hayLikesDeOtro()) {
    const epoca = cuentaVigente();
    const { items } = await getBestAvailableLikes();
    if (hayLikesDeOtro() || epoca !== cuentaVigente()) return null;
    for (const [k, url] of tapasDeLikes(items)) if (!mapa.has(k)) mapa.set(k, url);
  }
  // Sobre la copia leída, para saber si hay algo que escribir y qué queda faltando.
  let puestas = 0;
  for (const p of PARTES) puestas += aplicarTapas(p, regs[p], mapa);
  if (puestas) {
    if (!(await escribir(uid, mapa))) return null;
    olvidarHistorialEnMemoria();
  }
  return { puestas, faltan: porBuscar(regs).length };
}

/** Cuántas faltan pedir, con el uid que el inicio ya sabe: 0 pedidos. Tira si IndexedDB falla. */
export async function cuantasFaltan(uid) {
  if (!uid || esCuentaDelDueno(uid)) return 0;
  return porBuscar(await leerRegistros(uid)).length;
}

/**
 * Antes de guardar un import: las tapas (y los «no tiene») del registro viejo pasan a `nuevo`, lo que devolvió
 * `processStreamingHistory()`. Lo MODIFICA. Si leer lo viejo falla, tira: guardar encima las perdería.
 */
export async function conservarTapas(nuevo) {
  const uid = await cuentaConTapas();
  if (!uid) return;
  const viejos = await leerRegistros(uid);
  const mapa = tapasConocidas(viejos);
  const marcas = marcadasSinTapa(viejos.albumes);
  for (const p of PARTES) aplicarTapas(p, nuevo[p], mapa, marcas);
}

function dormirDe(ms, signal) {
  return new Promise((res) => {
    if (signal?.aborted) { res(); return; }
    const t = setTimeout(res, ms);
    signal?.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true });
  });
}

/** Una tapa: la url, `null` si no tiene (404 o respuesta sin tapa), o TIRA si hay que parar (429, 5xx, red, otra cosa). */
async function pedirTapa(u, signal, pedir) {
  const ctrl = new AbortController();
  const cortar = () => ctrl.abort();
  signal?.addEventListener('abort', cortar, { once: true });
  const reloj = setTimeout(cortar, TOPE_PEDIDO_MS);
  try {
    const res = await pedir(`https://open.spotify.com/oembed?url=${u}`, { signal: ctrl.signal });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`oEmbed contestó ${res.status}`);
    return tapaDeOembed(await res.json());
  } finally {
    clearTimeout(reloj);
    signal?.removeEventListener('abort', cortar);
  }
}

let _enCurso = null;
/**
 * Busca en oEmbed lo que falta: de a una, con 400 ms entre pedidos, guardando cada 25 y al terminar. Devuelve
 * `{ estado, hechas, total, puestas, sinTapa }`; `estado`: 'completo', 'parado' (el `signal`), 'cortado' (el primer 429, 5xx o
 * corte de red), 'sin-guardar' u 'otra-cuenta'. Lo encontrado hasta ahí queda guardado, salvo en los dos últimos.
 */
export async function buscarTapas(opciones = {}) {
  while (_enCurso) await _enCurso.catch(() => {});   // la de la vista que se dejó puede estar guardando lo último
  _enCurso = buscar(opciones);
  try { return await _enCurso; } finally { _enCurso = null; }
}

async function buscar({ signal, onAvance, pedir = (...a) => fetch(...a), dormir = dormirDe }) {
  const uid = await cuentaConTapas();
  if (!uid) return { estado: 'completo', hechas: 0, total: 0, puestas: 0, sinTapa: 0 };
  const cola = porBuscar(await leerRegistros(uid));
  const r = { estado: 'completo', hechas: 0, total: cola.length, puestas: 0, sinTapa: 0 };
  let mapa = new Map(), marcas = new Set();
  const guardar = async () => {
    if (!mapa.size && !marcas.size) return true;
    let bien;
    try { bien = await escribir(uid, mapa, marcas); }
    catch (e) { console.warn('[tapas] no se pudieron guardar:', e); r.estado = 'sin-guardar'; return false; }
    if (!bien) { r.estado = 'otra-cuenta'; return false; }
    mapa = new Map(); marcas = new Set();
    return true;
  };
  onAvance?.(r);
  for (const { k, u } of cola) {
    if (r.hechas) await dormir(PAUSA_MS, signal);
    if (signal?.aborted) { r.estado = 'parado'; break; }
    if (!sigueSiendo(uid)) { r.estado = 'otra-cuenta'; break; }
    let url;
    try { url = await pedirTapa(u, signal, pedir); }
    catch (e) {
      if (signal?.aborted) { r.estado = 'parado'; break; }
      console.warn('[tapas] la búsqueda se corta:', e);
      r.estado = 'cortado';
      break;
    }
    if (url) { mapa.set(k, url); r.puestas++; } else { marcas.add(k); r.sinTapa++; }
    r.hechas++;
    onAvance?.(r);
    if (r.hechas % GUARDAR_CADA === 0 && !(await guardar())) break;
  }
  if (r.estado !== 'sin-guardar' && r.estado !== 'otra-cuenta') await guardar();
  olvidarHistorialEnMemoria();
  return r;
}
