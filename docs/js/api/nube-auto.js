// La nube que se guarda sola y se trae desde otro navegador (tanda 157). Lo puro vive en `util/nube-auto.js`; lo que habla
// con el Worker, en `api/nube.js`. Acá, y en ningún otro sitio, viven la REGLA de guardar, el candado y la base.
//
//   guardarEnNube()            el botón: la regla y un `PUT`.
//   cicloDeNube({ uid })       lo automático: lo arranca `app.js`, nunca en el modo degradado. Nunca tira.
//   traerUltimaCopia(cargar)   baja la última y se la pasa a `cargar` (el import de siempre, con su confirmación).
//   lineasDeNube()             lo que dice «Nube…», sin pedir nada.
//
// 🔴 LA REGLA: antes de guardar, este navegador tiene que contener la última copia de la nube. El Worker guarda cinco y borra
// el resto: sin esto, un navegador vacío borraría las buenas en cinco días. No hay forma de forzarlo, a propósito. Si la bajada o
// el plan fallan, tampoco se guarda: nunca «contiene» por descarte.

import { prefKey } from '../storage.js?v=403';
import { exportarCopiaCompleta, importarCopiaCompleta, saveLikes, getBestAvailableLikes, hayCargaDeLikesEnVuelo } from '../api.js?v=403';
import { showToast } from '../ui/toast.js?v=403';
import { fmtDiaCorto } from '../util/fecha.js?v=403';
import { NUBE_URL_KEY, TEXTOS, horaLocal } from '../util/nube.js?v=403';
import { ErrorNube, leerConexion, conectarNube, guardarCopiaEnNube, listarCopiasDeNube, leerCopiaDeNube } from './nube.js?v=403';
import {
  NUBE_BASE_KEY, RENOVAR_MS, AVISAR_MS, TEXTOS_AUTO, leerBase, huella, medidas, faltanCosas, faltanMeGusta, contiene, soloFaltaElDetalle, toca,
  textoFaltaTraer, textoFaltanCosas, textoSinLeer, textoAtrasada, textoVuelvenMeGusta, lineasDeEstado,
} from '../util/nube-auto.js?v=403';

const cuentaAhora = () => localStorage.getItem('fonoteca_last_user_id');
const fechaDe = (x) => { const iso = new Date(x).toISOString(); return `${fmtDiaCorto(iso)}, ${horaLocal(iso)}`; };
const avisar = (que, crudo) => console.warn(`[nube] ${que}`, crudo ?? '');

// Dónde está la base de la cuenta de ahora. La clave se fija al empezar: si la cuenta cambia a mitad, no se escribe en la otra.
function sitio() {
  const uid = cuentaAhora();
  const url = localStorage.getItem(prefKey(NUBE_URL_KEY));
  const clave = prefKey(NUBE_BASE_KEY);
  return { uid, url, clave, leer: () => leerBase(localStorage.getItem(clave), url) };
}
// No poder anotar la base no deshace un `PUT` que salió bien: se avisa y la próxima vuelta la rehace bajando la copia.
function escribirBase(s, base) {
  try { localStorage.setItem(s.clave, JSON.stringify(base)); } catch (e) { avisar('no se pudo anotar la base', e); }
  return base;
}

// Un candado entre pestañas para guardar y traer. Sin `navigator.locks`, sigue sin candado.
function conCandado(fn) {
  const locks = globalThis.navigator?.locks;
  if (!locks) return fn();
  return locks.request('fonoteca-nube', { ifAvailable: true }, (candado) => {
    if (!candado) throw new ErrorNube('ocupado', TEXTOS_AUTO.OCUPADO);
    return fn();
  });
}

// La más nueva que se conoce. KV tarda en listar: si ya vimos una más nueva (`vista`) que la lista no trae, manda esa.
function laMasNueva(lista, base) {
  const nueva = lista[0]?.fecha ?? null;
  return base?.vista && (!nueva || base.vista > nueva) ? base.vista : nueva;
}

/**
 * La regla. Devuelve la base con la que se puede guardar (`null` si la nube está vacía y el navegador, sin unir) o tira. Con
 * `sinRepetir` (lo automático), una copia que ya se comparó y falta traer no se vuelve a bajar.
 */
async function comprobarRegla(s, base, { uid = null, sinRepetir = false } = {}) {
  const lista = await listarCopiasDeNube({ uid, estricta: true });
  const nueva = laMasNueva(lista, base);
  if (!nueva) return base;
  if (base && nueva <= base.fecha) return base.vista ? escribirBase(s, { ...base, vista: null }) : base;
  const falta = (plan) => new ErrorNube('falta-traer', textoFaltaTraer(fechaDe(nueva), !!plan && soloFaltaElDetalle(plan)));
  if (sinRepetir && base?.vista === nueva) throw falta();
  let texto;
  try {
    texto = await leerCopiaDeNube(nueva, { uid });
  } catch (e) {
    // La `vista` que la lista no trae y que tampoco se puede bajar ya no existe: se decide con lo que sí hay.
    if (e?.codigo === 'no-aparece' && base?.vista === nueva && !lista.some((c) => c.fecha === nueva)) {
      return comprobarRegla(s, escribirBase(s, { ...base, vista: null }), { uid, sinRepetir });
    }
    throw e;
  }
  const { plan } = await importarCopiaCompleta(texto);   // no escribe nada
  if (plan.rechazo) throw new ErrorNube('ilegible', plan.rechazo.texto);
  if (!contiene(plan)) {
    if (base) escribirBase(s, { ...base, vista: nueva });
    throw falta(plan);
  }
  const copia = JSON.parse(texto);
  return escribirBase(s, {
    v: 1, url: s.url, fecha: nueva, alDia: base?.alDia ?? Date.parse(nueva), huella: await huella(copia), medidas: medidas(copia), vista: null, fallo: base?.fallo ?? null,
  });
}

// 🔴 Lo que el plan no mira: los me gusta (el import no los trae). Se decide con la MISMA copia que se va a subir.
function comprobarCopia(s, base, x) {
  if (cuentaAhora() !== s.uid || x.copia.spotifyUserId !== s.uid) throw new ErrorNube('otra-cuenta', TEXTOS_AUTO.OTRA_CUENTA);
  if (faltanMeGusta(base?.medidas, x.copia._likesSource === 'full')) throw new ErrorNube('faltan-me-gusta', TEXTOS_AUTO.FALTAN_ME_GUSTA);
}

const baseDe = (s, copia, fecha, ahora, h, m) => ({ v: 1, url: s.url, fecha, alDia: ahora, huella: h, medidas: m, vista: null, fallo: null });

/** «Guardar copia en la nube»: la regla, y guarda como siempre. Devuelve lo de `guardarCopiaEnNube()`. */
export function guardarEnNube({ ahora = Date.now() } = {}) {
  return conCandado(async () => {
    const s = sitio();
    const base = await comprobarRegla(s, s.leer());
    const x = await exportarCopiaCompleta({ ahora: new Date(ahora) });
    comprobarCopia(s, base, x);
    const g = await guardarCopiaEnNube({ ahora: new Date(ahora), copia: x });
    // Con claves sin leer la copia salió incompleta: no se anota como lo que este navegador contiene.
    if (!x.errores.length) escribirBase(s, baseDe(s, x.copia, g.fecha, ahora, await huella(x.copia), medidas(x.copia)));
    carga.fallado = false;
    return g;
  });
}

// ── Lo automático ───────────────────────────────────────────────────────────────────────────────────
// Lo de esta carga de la página: `primera`, el primer ciclo mira la nube aunque no toque guardar; `fallado`, algo falló y no
// se reintenta. No es una caché: `fallado` anota el fallo COMO fallo, no como un resultado.
const carga = { primera: true, fallado: false };
let _enCurso = null;
const _avisados = new Set();
function avisarUnaVez(cual, texto, tipo) {
  if (_avisados.has(cual)) return;
  _avisados.add(cual);
  showToast(texto, tipo);
}

/** Una vuelta. Devuelve una palabra con lo que hizo (para los tests); nunca tira. */
export function cicloDeNube({ uid, ahora = Date.now() } = {}) {
  if (!_enCurso) {
    _enCurso = vuelta(uid, ahora)
      .catch((e) => { if (e?.codigo === 'ocupado') return 'ocupado'; avisar('la vuelta automática falló', e); return 'error'; })
      .finally(() => { _enCurso = null; });
  }
  return _enCurso;
}

async function vuelta(uid, ahora) {
  if (carga.fallado) return 'fallado';
  if (!uid || cuentaAhora() !== uid) return 'otra-cuenta';
  const s = sitio();
  if (!s.leer()) return 'sin-unir';   // 0 peticiones y ni una lectura de IndexedDB
  return conCandado(async () => {
    let base = s.leer();   // otra pestaña pudo cambiarla
    if (!base) return 'sin-unir';
    if (!carga.primera && !toca(base, ahora)) return 'no-toca';
    try {
      if (!(await tokenListo(s, ahora))) return 'sin-token';
      base = await comprobarRegla(s, base, { uid, sinRepetir: true });
      carga.primera = false;
      if (!toca(base, ahora)) return 'no-toca';
      const x = await exportarCopiaCompleta({ ahora: new Date(ahora) });
      if (x.errores.length) { avisar('claves que no se pudieron leer', x.errores); throw new ErrorNube('sin-leer', textoSinLeer(x.errores.length)); }
      comprobarCopia(s, base, x);
      const h = await huella(x.copia), m = medidas(x.copia);
      if (h === base.huella) { escribirBase(s, { ...base, alDia: ahora, fallo: null }); return 'sin-cambios'; }
      const faltan = faltanCosas(base.medidas, m);
      if (faltan.length) throw new ErrorNube('faltan-cosas', textoFaltanCosas(faltan));
      const g = await guardarCopiaEnNube({ ahora: new Date(ahora), copia: x, uid });
      escribirBase(s, baseDe(s, x.copia, g.fecha, ahora, h, m));
      return 'guardada';
    } catch (e) {
      if (e?.codigo === 'falta-traer') {
        carga.primera = false;
        avisarUnaVez('nueva', TEXTOS_AUTO.COPIA_NUEVA, 'info');
        return 'falta-traer';
      }
      carga.fallado = true;
      avisar('no se guardó sola', e);
      const texto = e?.texto || `Ha fallado algo inesperado (${e?.message || e}).`;
      const b = s.leer() || base;
      escribirBase(s, { ...b, fallo: { cuando: ahora, texto } });
      if (ahora - b.alDia > AVISAR_MS) avisarUnaVez('atrasada', textoAtrasada(fechaDe(b.fecha), texto), 'warning');
      return 'fallo';
    }
  });
}

// El token propio dura 30 días y se renueva solo cuando le quedan menos de 7. La base ya garantiza que la dirección es la
// guardada. ⚠️ Solo con la sesión de Spotify vigente: renovarla puede fallar por la red, y `getValidToken()` entonces cierra la
// sesión y recarga la página; algo de fondo no puede hacer eso. Si no está vigente, se deja para otra vuelta.
async function tokenListo(s, ahora) {
  const { conexion } = leerConexion();
  if (conexion && Date.parse(conexion.vence) - ahora >= RENOVAR_MS) return true;
  const margen = 60 * 1000;
  if (Number(localStorage.getItem('sp_token_expiry') || 0) <= Date.now() + margen) return !!conexion;
  await conectarNube(s.url);
  return true;
}

// ── Traer ───────────────────────────────────────────────────────────────────────────────────────────

/**
 * Baja la última copia y llama a `cargar(texto, { nota, alAplicar })`, que es el import de siempre (`cargarCopia`):
 *   nota        la línea que va en la confirmación si los me gusta también vuelven, o `''`;
 *   alAplicar   se llama SOLO si el import salió bien, antes de recargar. Pone los me gusta y la base, y devuelve lo que haya
 *               que decirle al usuario, o `''`.
 */
export function traerUltimaCopia(cargar) {
  const epoca = cuentaAhora();   // antes del primer `await` (v=348): si la cuenta cambia a mitad, los me gusta no se escriben
  return conCandado(async () => {
    const s = sitio();
    const lista = await listarCopiasDeNube({ estricta: true });
    const fecha = laMasNueva(lista, s.leer());
    if (!fecha) throw new ErrorNube('sin-copias', TEXTOS.SIN_COPIAS);
    const texto = await leerCopiaDeNube(fecha);
    let copia = null;
    try { copia = JSON.parse(texto); } catch { /* `cargar` lo dice: «no es un JSON válido» */ }
    const items = await meGustaQueVuelven(copia, epoca);
    const alAplicar = async () => {
      let aviso = '';
      if (items) {
        let r;
        try {
          r = (await sinMeGusta()) ? await saveLikes(items, { complete: true, total: items.length, epoca }) : { ok: false };
        } catch (e) { r = { ok: false, error: e }; }
        if (!r?.ok) {
          avisar('los me gusta de la copia no se guardaron', r);
          aviso = 'Tus me gusta no se han podido guardar: cárgalos desde el Dashboard. El resto de la copia sí ha entrado.';
        }
      }
      if (cuentaAhora() === s.uid) escribirBase(s, baseDe(s, copia, fecha, Date.now(), await huella(copia), medidas(copia)));
      return aviso;
    };
    return cargar(texto, { nota: items ? textoVuelvenMeGusta(items.length) : '', alAplicar });
  });
}

// Sin ninguno guardado y sin una carga en curso que los vaya a escribir.
const sinMeGusta = async () => (await getBestAvailableLikes()).source === 'empty' && !hayCargaDeLikesEnVuelo();

// Los me gusta de la copia, si se pueden poner: son de esta cuenta, están todos y este navegador no tiene ninguno.
async function meGustaQueVuelven(copia, epoca) {
  const items = copia?.likes?.items;
  if (!epoca || copia?.spotifyUserId !== epoca || copia._likesSource !== 'full') return null;
  if (!Array.isArray(items) || !items.length || !items.every((i) => i?.track?.uri)) return null;
  return (await sinMeGusta()) ? items : null;
}

/** Las líneas de «Nube…» debajo de «Conectado como…», sin pedir nada. */
export function lineasDeNube() {
  return lineasDeEstado(sitio().leer(), fechaDe);
}
