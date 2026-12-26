// La nube que se guarda sola y se trae desde otro navegador (tanda 157), y que trae sola lo que falta (tanda 170). Lo puro vive en
// `util/nube-auto.js` y `util/nube-sombra.js`; lo que habla con el Worker, en `api/nube.js`. Acá, y en ningún otro sitio, viven la
// REGLA de guardar, el candado y la base.
//
//   guardarEnNube()            el botón: la regla y un `PUT`.
//   cicloDeNube({ uid })       lo automático: lo arranca `app.js`, nunca en el modo degradado. Nunca tira.
//   traerUltimaCopia(cargar)   baja la última y se la pasa a `cargar` (el import de siempre): el botón «Traer» y «Conectar».
//   lineasDeNube()             lo que dice «Nube…», sin pedir nada.
//
// 🔴 LA REGLA: antes de guardar, este navegador tiene que contener la última copia de la nube, menos lo que se quitó en él. El Worker
// guarda cinco y borra el resto: sin esto, un navegador vacío borraría las buenas en cinco días. No hay forma de forzarlo, a
// propósito. Si la bajada o el plan fallan, tampoco se guarda: nunca «contiene» por descarte.
//
// 🔴 TRAER SOLO (tanda 170), en la primera vuelta de cada carga y con el navegador unido: si hay una copia más nueva, si IndexedDB se
// vació (falta el testigo) o si había me gusta y no queda ninguno. Solo agrega, con `aplicarPlan()`, y sobre la copia SIN lo que se
// quitó acá. Un fallo no se sella: queda anotado y no se reintenta hasta recargar.
//
// 🔴 TODA escritura de la base conserva `foto` y `quitados` (lo hace `escribirBase()`): si se pierden, lo quitado vuelve.

import { prefKey } from '../storage.js?v=406';
import { exportarCopiaCompleta, importarCopiaCompleta, aplicarPlan, saveLikes, getBestAvailableLikes, hayCargaDeLikesEnVuelo } from '../api.js?v=406';
import { idbGet, idbSet, idbAllKeys } from '../idb.js?v=406';
import { showToast } from '../ui/toast.js?v=406';
import { mostrarAvisoDeCopia, DE_LA_NUBE } from '../ui/aviso-copia.js?v=406';
import { unirLoDeLaCopia } from '../util/hidden-sync.js?v=406';
import { importEscribio } from '../util/copia-importar.js?v=406';
import { PREFIJO_TESTIGO, NO_ENTRA, esFoto, foto, unirFotos, nuevosQuitados, fotoParaGuardar, sinLoQuitado, tienePropio } from '../util/nube-sombra.js?v=406';
import { fmtDiaCorto } from '../util/fecha.js?v=406';
import { NUBE_URL_KEY, TEXTOS, horaLocal } from '../util/nube.js?v=406';
import { ErrorNube, leerConexion, conectarNube, guardarCopiaEnNube, listarCopiasDeNube, leerCopiaDeNube } from './nube.js?v=406';
import {
  NUBE_BASE_KEY, RENOVAR_MS, AVISAR_MS, TEXTOS_AUTO, leerBase, huella, medidas, faltanCosas, faltanMeGusta, contiene, soloFaltaElDetalle, toca, trajoAlgoQueSeVe,
  textoFaltaTraer, textoFaltanCosas, textoSinLeer, textoAtrasada, textoVuelvenMeGusta, textoVuelveLoQuitado, textoNoEntro, lineasDeEstado,
} from '../util/nube-auto.js?v=406';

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
// 🔴 La única escritura de la base. Si `base` no trae `foto` y `quitados`, van los que ya estaban (T170). Si con la foto no entra en
// `localStorage`, se guarda sin ella y anotado así: ese navegador no trae solo, pero tampoco baja la copia en cada carga.
// No poder anotar la base no deshace un `PUT` que salió bien: se avisa y la próxima vuelta la rehace bajando la copia.
function escribirBase(s, base) {
  const previa = 'foto' in base ? null : s.leer();
  const entera = 'foto' in base ? base : { ...base, foto: previa?.foto ?? null, quitados: previa?.quitados ?? null };
  const intentos = [entera];
  if (esFoto(entera.foto)) intentos.push({ ...entera, foto: NO_ENTRA }, { ...entera, foto: NO_ENTRA, quitados: null });
  for (const b of intentos) {
    try { localStorage.setItem(s.clave, JSON.stringify(b)); return b; } catch (e) { avisar('no se pudo anotar la base', e); }
  }
  return entera;
}

// ── La foto, lo quitado y el testigo (T170) ─────────────────────────────────────────────────────────
function lsAhora() {
  const out = {};
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i), v = localStorage.getItem(k); if (v != null) out[k] = v; }
  return out;
}
const fotoDeAqui = (s, claves) => foto({ ls: lsAhora(), claves, uid: s.uid });   // sincrónica: nada cambia entre leer y decidir
const fotoDeCopia = (s, copia) => foto({ ls: copia?.navegador?.localStorage || {}, uid: s.uid });   // sin lo de IndexedDB
const testigoDe = (s) => PREFIJO_TESTIGO + s.uid;
const faltaElTestigo = async (s, base) => esFoto(base?.foto) && (await idbGet(testigoDe(s))) == null;

/**
 * Este navegador quedó igualado con `copia` (la que se subió, la que se trajo o la que ya contenía): anota la base, la foto de lo
 * que hay AHORA y lo quitado. Lo que estaba en la copia y ya no está se quitó mientras tanto. `vaciar`: después de traer a mano,
 * que trae también lo quitado.
 */
async function sellar(s, anterior, { copia, fecha, alDia, huella: h, medidas: m, fallo = null, quitados = anterior?.quitados, vaciar = false }) {
  const idbPerdida = await faltaElTestigo(s, anterior);
  if (cuentaAhora() !== s.uid) throw otraCuenta();
  await idbSet(testigoDe(s), { uid: s.uid, fecha });
  const claves = await idbAllKeys();
  if (cuentaAhora() !== s.uid) throw otraCuenta();
  const ahora = fotoDeAqui(s, claves);   // de acá a `escribirBase`, ni un `await`
  const antes = unirFotos(vaciar ? null : anterior?.foto, fotoDeCopia(s, copia));
  return escribirBase(s, {
    v: 1, url: s.url, fecha, alDia, huella: h, medidas: m, vista: null, fallo,
    foto: anterior?.foto === NO_ENTRA && !vaciar ? NO_ENTRA : fotoParaGuardar(ahora, anterior?.foto),
    quitados: nuevosQuitados({ quitados: vaciar ? null : quitados, foto: antes, ahora, idbPerdida }),
  });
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
 * `sinRepetir` (lo automático), una copia que ya se comparó y falta traer a mano no se vuelve a bajar. Con `traer` (la primera vuelta
 * de la carga), lo que falta se trae. `lista`: UNA por vuelta; con dos, Cloudflare puede contestar distinto cada vez.
 */
async function comprobarRegla(s, base, { uid = null, sinRepetir = false, traer = false, lista = null } = {}) {
  lista ??= await listarCopiasDeNube({ uid, estricta: true });
  const nueva = laMasNueva(lista, base);
  if (!nueva) return base;
  const conocida = !!base && nueva <= base.fecha;
  const perdida = await faltaElTestigo(s, base);   // IndexedDB se vació
  const sinLikes = traer && esFoto(base?.foto) && base.medidas.likes > 0 && await sinMeGusta();
  // Una base de antes de v=404 y la última copia es la suya: lo que está en sus listas y acá no, se quitó acá. Si es de otro
  // navegador no se puede saber, y se trae a mano una vez.
  const primerDia = conocida && base.foto === null;
  if (conocida && !perdida && !sinLikes && !primerDia) return base.vista ? escribirBase(s, { ...base, vista: null }) : base;

  const sola = traer && (esFoto(base?.foto) || primerDia);
  const recuperar = perdida || primerDia;   // lo que falta es de este mismo navegador
  const falta = (plan) => new ErrorNube('falta-traer', textoFaltaTraer(fechaDe(nueva), !!plan && soloFaltaElDetalle(plan)));
  if (sinRepetir && !sola && !recuperar && base?.vista === nueva) throw falta();
  if (sola && await construyendoColores()) throw masTarde();

  // Con IndexedDB vacía, primero la suya: la más nueva puede ser de un navegador que todavía no conocía lo de este.
  const cual = conocida || (perdida && lista.some((c) => c.fecha === base.fecha)) ? base.fecha : nueva;
  let texto;
  try {
    texto = await leerCopiaDeNube(cual, { uid });
  } catch (e) {
    // La `vista` que la lista no trae y que tampoco se puede bajar ya no existe: se decide con lo que sí hay.
    if (e?.codigo === 'no-aparece' && base?.vista === cual && !lista.some((c) => c.fecha === cual)) {
      return comprobarRegla(s, escribirBase(s, { ...base, vista: null }), { uid, sinRepetir, traer, lista });
    }
    throw e;
  }
  let entera = null;
  try { entera = JSON.parse(texto); } catch { /* el plan la rechaza: «no es un JSON válido» */ }
  const quitadosAhora = (claves) => {
    if (!esFoto(base?.foto) && !primerDia) return base?.quitados ?? null;
    return nuevosQuitados({ quitados: base.quitados, foto: primerDia ? fotoDeCopia(s, entera) : base.foto, ahora: fotoDeAqui(s, claves), idbPerdida: perdida });
  };
  const quitados = quitadosAhora(await idbAllKeys());
  const { copia: filtrada, n } = sinLoQuitado(entera, quitados);
  const { plan } = await importarCopiaCompleta(n ? JSON.stringify(filtrada) : texto);   // no escribe nada
  if (plan.rechazo) throw new ErrorNube('ilegible', plan.rechazo.texto);
  if (!contiene(plan) && !sola) {
    if (recuperar) throw new ErrorNube('falta-recuperar', TEXTOS_AUTO.FALTA_RECUPERAR);
    if (base) escribirBase(s, { ...base, vista: nueva });
    throw falta(plan);
  }
  // La huella es de la copia entera (es lo que hay en la nube); las medidas, sin lo quitado: que no se lea como «faltan cosas».
  const datos = { copia: filtrada, fecha: cual, huella: await huella(entera), medidas: medidas(filtrada), alDia: base?.alDia ?? Date.parse(cual), fallo: base?.fallo ?? null, quitados };
  if (sola) await traerSola(s, { entera, plan, quitadosAhora });
  const sellada = await sellar(s, base, datos);
  return cual < nueva ? comprobarRegla(s, sellada, { uid, sinRepetir, traer, lista }) : sellada;
}

// Pone en este navegador lo que falta de la copia, sin preguntar: el plan de siempre con `aplicarPlan()`, y los me gusta solo si no
// hay ninguno. Tira si algo no entró, y entonces no se sella nada. No recarga la página.
async function traerSola(s, { entera, plan, quitadosAhora }) {
  const items = await meGustaQueVuelven(entera, s.uid);
  if (await construyendoColores()) throw masTarde();
  let seVe = false;
  if (!contiene(plan)) {
    const claves = await idbAllKeys();
    // `aplicarPlan()` relee y vuelve a decidir justo antes de escribir, con `entrada.copia`. Como getter, lo que se quite mientras
    // tanto tampoco vuelve.
    const { copia: _c, ...entrada } = plan.entrada;
    Object.defineProperty(entrada, 'copia', { enumerable: true, get: () => sinLoQuitado(entera, quitadosAhora(claves)).copia });
    const r = await aplicarPlan({ ...plan, entrada });
    // Los almacenes de ocultos ya cargados guardan su lista ENTERA desde la memoria: suman lo que llegó antes de cualquier otra cosa.
    if (importEscribio(r)) unirLoDeLaCopia();
    if (!r.ok) throw new ErrorNube('no-entro', textoNoEntro(r.texto || r.error || r.motivo));
    seVe = trajoAlgoQueSeVe(r.resumen);
  }
  if (items && await sinMeGusta()) {
    const r = await saveLikes(items, { complete: true, total: items.length, epoca: s.uid });
    if (!r?.ok) { avisar('los me gusta de la copia no se guardaron', r); throw new ErrorNube('no-entro', textoNoEntro('tus me gusta')); }
    seVe = true;
  }
  if (seVe) mostrarAvisoDeCopia(DE_LA_NUBE);
}

// El mosaico guarda su base ENTERA desde la memoria mientras la arma: traer en ese rato se perdería. Se deja para la próxima carga.
const construyendoColores = async () => (await import('../features/mosaico-colores.js?v=406')).construyendo();
const masTarde = () => new ErrorNube('mas-tarde', TEXTOS_AUTO.OCUPADO);
const otraCuenta = () => new ErrorNube('otra-cuenta', TEXTOS_AUTO.OTRA_CUENTA);

// 🔴 Lo que el plan no mira: los me gusta (el import no los trae). Se decide con la MISMA copia que se va a subir.
function comprobarCopia(s, base, x) {
  if (cuentaAhora() !== s.uid || x.copia.spotifyUserId !== s.uid) throw otraCuenta();
  if (faltanMeGusta(base?.medidas, x.copia._likesSource === 'full')) throw new ErrorNube('faltan-me-gusta', TEXTOS_AUTO.FALTAN_ME_GUSTA);
}

/** «Guardar copia en la nube»: la regla, y guarda como siempre. Devuelve lo de `guardarCopiaEnNube()`. */
export function guardarEnNube({ ahora = Date.now() } = {}) {
  return conCandado(async () => {
    const s = sitio();
    const base = await comprobarRegla(s, s.leer());
    const x = await exportarCopiaCompleta({ ahora: new Date(ahora) });
    comprobarCopia(s, base, x);
    const g = await guardarCopiaEnNube({ ahora: new Date(ahora), copia: x });
    // Con claves sin leer la copia salió incompleta: no se anota como lo que este navegador contiene.
    if (!x.errores.length) await sellar(s, base, { copia: x.copia, fecha: g.fecha, alDia: ahora, huella: await huella(x.copia), medidas: medidas(x.copia) });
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
      base = await comprobarRegla(s, base, { uid, sinRepetir: true, traer: carga.primera });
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
      await sellar(s, base, { copia: x.copia, fecha: g.fecha, alDia: ahora, huella: h, medidas: m });
      return 'guardada';
    } catch (e) {
      if (e?.codigo === 'falta-traer') {
        carga.primera = false;
        avisarUnaVez('nueva', esFoto(s.leer()?.foto) ? TEXTOS_AUTO.COPIA_NUEVA_SOLA : TEXTOS_AUTO.COPIA_NUEVA, 'info');
        return 'falta-traer';
      }
      carga.fallado = true;
      if (e?.codigo === 'mas-tarde') return 'mas-tarde';
      if (cuentaAhora() !== s.uid) return 'otra-cuenta';   // la base es de la otra: no se le anota nada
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
// guardada. ⚠️ Solo con la sesión de Spotify vigente: si Spotify la da por caducada al renovarla, `getValidToken()` borra los
// tokens y recarga la página; algo de fondo no puede hacer eso. (T172: un fallo pasajero ya no lo hace.) Si no está vigente, otra vuelta.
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
 * Baja la última copia y llama a `cargar(texto, { nota, alAplicar, sinPreguntar })`, que es el import de siempre (`cargarCopia`):
 *   nota          lo que va en la confirmación si vuelven también los me gusta o lo que se había quitado acá, o `''`;
 *   alAplicar     se llama SOLO si el import salió bien, antes de recargar. Pone los me gusta y la base, y devuelve lo que haya
 *                 que decirle al usuario, o `''`;
 *   sinPreguntar  (T170) con `alConectar`, si las listas de este navegador no tienen nada que la copia no tenga.
 * Trae TODO, también lo que se quitó en este navegador: es la forma de recuperarlo.
 * `alConectar`: lo llama «Conectar». Ya unido o sin copias en la nube no hay nada que traer, y devuelve `false`.
 */
export function traerUltimaCopia(cargar, { alConectar = false } = {}) {
  const epoca = cuentaAhora();   // antes del primer `await` (v=348): si la cuenta cambia a mitad, los me gusta no se escriben
  return conCandado(async () => {
    const s = sitio();
    const base = s.leer();
    if (alConectar && base) return false;
    const lista = await listarCopiasDeNube({ estricta: true });
    const fecha = laMasNueva(lista, base);
    if (!fecha && alConectar) return false;
    if (!fecha) throw new ErrorNube('sin-copias', TEXTOS.SIN_COPIAS);
    const texto = await leerCopiaDeNube(fecha);
    let copia = null;
    try { copia = JSON.parse(texto); } catch { /* `cargar` lo dice: «no es un JSON válido» */ }
    const items = await meGustaQueVuelven(copia, epoca);
    const idbPerdida = await faltaElTestigo(s, base);
    const aqui = fotoDeAqui(s, await idbAllKeys());
    const { n } = sinLoQuitado(copia, base && nuevosQuitados({ quitados: base.quitados, foto: base.foto, ahora: aqui, idbPerdida }));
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
      if (cuentaAhora() === s.uid) await sellar(s, base, { copia, fecha, alDia: Date.now(), huella: await huella(copia), medidas: medidas(copia), vaciar: true });
      return aviso;
    };
    const nota = [items ? textoVuelvenMeGusta(items.length) : '', n ? textoVuelveLoQuitado(n) : ''].filter(Boolean).join(' ');
    await cargar(texto, { nota, alAplicar, sinPreguntar: alConectar && !!copia && !tienePropio(aqui, fotoDeCopia(s, copia)) });
    return true;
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
