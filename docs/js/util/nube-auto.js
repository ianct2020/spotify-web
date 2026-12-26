// La nube que se guarda sola (tanda 157): lo PURO. Sin red, sin DOM y sin almacenamiento: recibe la copia ya hecha o el
// texto ya leído y decide. Lo enchufa `api/nube-auto.js`; lo vigila `tests/nube-auto.test.mjs`.
//
// 🔴 El peligro que ordena todo: el Worker guarda las 5 copias más nuevas y borra el resto. Un navegador vacío o a medias que
// guardara todos los días borraría en cinco días las copias buenas. Por eso:
//   1. un navegador guarda solo si CONTIENE la última copia de la nube (`contiene`, sobre el plan de «Importar todo»). Un detalle
//      por día más nuevo en la copia también es «falta traer» (T164);
//   2. los me gusta van aparte, porque ese plan no los mira: si la última copia trae me gusta y este navegador no tiene su
//      lista completa, no guarda (`faltanMeGusta`). Con la lista completa sí, aunque tenga menos: se pueden quitar;
//   3. en lo automático, además, si de algo quedó menos de la mitad, no guarda (`faltanCosas`).
//
// (tanda 170) Desde v=404 lo que falta se trae solo. «Contiene» se mira sobre la copia SIN lo que se quitó en este navegador
// (`util/nube-sombra.js`): si no, traer haría volver lo quitado, y guardar pediría traerlo.

import { CENSO, serializar, entradaDe } from './copia-completa.js?v=404';
import { NO_ENTRA, esFoto } from './nube-sombra.js?v=404';

const HORA = 60 * 60 * 1000, DIA = 24 * HORA;
export const CADA_MS = 20 * HORA;        // cada cuánto se guarda, como mucho
export const RENOVAR_MS = 7 * DIA;       // al token propio le queda menos que esto: se renueva
export const AVISAR_MS = 3 * DIA;        // sin estar al día hace más que esto, un fallo se avisa con un toast

// `{ v: 1, url, fecha, alDia, huella, medidas, vista, fallo, foto, quitados }`, con `prefKey()`. `foto` y `quitados` (tanda 170) van en la
// MISMA clave para que se escriban juntos; `foto` es `null` en una base de antes de v=404 y `'no-entra'` si no hubo lugar. En el CENSO, clase 4 y no entra: en otro
// navegador diría «ya estoy al día» de una copia que ese navegador no tiene.
export const NUBE_BASE_KEY = 'fonoteca_nube_base_v1';

const esPlano = (o) => !!o && typeof o === 'object' && !Array.isArray(o);

/** La base guardada, o `null` si no hay, está rota o es de otra dirección: el navegador está «sin unir». */
export function leerBase(texto, url) {
  let b;
  try { b = JSON.parse(texto ?? 'null'); } catch { return null; }
  if (!esPlano(b) || b.v !== 1 || !url || b.url !== url) return null;
  if (typeof b.fecha !== 'string' || Number.isNaN(Date.parse(b.fecha)) || !Number.isFinite(b.alDia)) return null;
  if (typeof b.huella !== 'string' || !esPlano(b.medidas)) return null;
  return {
    v: 1, url: b.url, fecha: b.fecha, alDia: b.alDia, huella: b.huella, medidas: b.medidas,
    vista: typeof b.vista === 'string' ? b.vista : null,
    fallo: esPlano(b.fallo) && typeof b.fallo.texto === 'string' ? b.fallo : null,
    foto: b.foto === NO_ENTRA || esFoto(b.foto) ? b.foto : null,
    quitados: esFoto(b.quitados) ? b.quitados : null,
  };
}

/**
 * sha256 (hex) de lo que la copia lleva de verdad: las claves del navegador y los me gusta, sin los registros (cambian con
 * solo usar la app) ni la fecha, el censo, el léeme y los errores. Da lo mismo con la copia recién hecha que con la bajada
 * de la nube: los binarios pasan por la misma `serializar()`.
 */
export async function huella(copia, censo = CENSO) {
  const elegir = (donde, obj) => Object.keys(obj || {}).sort()
    .filter((k) => entradaDe(donde, k, censo)?.clase !== 'registro')
    .map((k) => [k, obj[k]]);
  const texto = serializar({
    idb: elegir('idb', copia?.navegador?.idb),
    ls: elegir('ls', copia?.navegador?.localStorage),
    likes: copia?.likes?.items || [],
  });
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(h), (b) => b.toString(16).padStart(2, '0')).join('');
}

function elementos(texto) {
  try {
    const v = JSON.parse(texto);
    if (Array.isArray(v)) return v.length;
    if (esPlano(v)) return Object.keys(v).length;
  } catch { /* no es JSON: cuenta como una cosa */ }
  return 1;
}

/** Cuánto hay de cada cosa que vale (clases 1, 2 y 3 del censo) y cuántos me gusta: `{ 'ls:clave': n, …, likes: n }`. */
export function medidas(copia, censo = CENSO) {
  const src = { idb: copia?.navegador?.idb || {}, ls: copia?.navegador?.localStorage || {} };
  const porFila = new Map();
  for (const donde of ['idb', 'ls']) {
    for (const k of Object.keys(src[donde])) {
      const c = entradaDe(donde, k, censo);
      if (!c || !c.entra || ![1, 2, 3].includes(c.clase)) continue;
      if (!porFila.has(c)) porFila.set(c, []);
      porFila.get(c).push(k);
    }
  }
  const out = {};
  for (const [c, claves] of porFila) {
    let n = 1;
    if (c.prefijo || c.porUsuario === 'clave') n = claves.length;
    else if (c.fusion === 'colores') n = src[c.donde][claves[0]]?.value?.ids?.length || 1;   // T170: portadas, no una clave
    else if (c.fusion === 'conjunto' || c.fusion === 'mapa') {
      // La pelada y la prefijada son la misma cosa: vale la que la app lee, la prefijada.
      n = elementos(src[c.donde][claves.find((k) => k !== c.clave) ?? claves[0]]);
    }
    out[`${c.donde}:${c.clave}`] = n;
  }
  out.likes = copia?._likesSource === 'full' && Array.isArray(copia?.likes?.items) ? copia.likes.items.length : 0;
  return out;
}

/** De qué quedó menos de la mitad: `[{ clave, que, antes, ahora }]`. Lo de clase 2 siempre; lo demás, si había 10 o más. */
export function faltanCosas(antes, ahora, censo = CENSO) {
  if (!antes) return [];
  const out = [];
  for (const [clave, a] of Object.entries(antes)) {
    const b = ahora?.[clave] || 0;
    const c = clave === 'likes' ? null : censo.find((x) => `${x.donde}:${x.clave}` === clave);
    if (clave !== 'likes' && !c) continue;   // una fila que esta versión ya no tiene
    if (c?.clase !== 2 && a < 10) continue;
    if (b < a / 2) out.push({ clave, que: c ? c.que : 'tus me gusta', antes: a, ahora: b });
  }
  return out;
}

/** La última copia trae me gusta y este navegador no tiene su lista completa (la caché es entera o nada). */
export function faltanMeGusta(medidasDeLaNube, listaCompleta) {
  return (medidasDeLaNube?.likes || 0) > 0 && !listaCompleta;
}

/** ¿Lo único que falta de la copia es su detalle por día, más nuevo que el de acá? (T164) */
export function soloFaltaElDetalle(plan) {
  const c = plan.resumen.claves;
  return c.reemplazan.length > 0 && c.agregan.length === 0 && c.unen.length === 0;
}

/** ¿El navegador contiene la copia de este plan de «Importar todo»? (Los me gusta, aparte: `faltanMeGusta`.) */
export function contiene(plan) {
  const c = plan?.resumen?.claves;
  return !!c && !plan.rechazo && c.agregan.length === 0 && c.unen.length === 0 && c.reemplazan.length === 0;
}

/** ¿Lo que trajo un import es algo más que registros y uris sueltas? Entre dos navegadores los registros siempre difieren. (T170) */
export function trajoAlgoQueSeVe(resumen, censo = CENSO) {
  const c = resumen?.claves;
  return !!c && [...c.agregan, ...c.unen, ...c.reemplazan].some(({ donde, clave }) => {
    const f = entradaDe(donde, clave, censo);
    return !!f && f.clase !== 'registro' && f.fusion !== 'registro' && !f.clave.endsWith('_uris');
  });
}

/** ¿Toca guardar? Con el reloj cambiado hacia atrás también, para no quedar años sin guardar. */
export function toca(base, ahora) {
  return Math.abs(ahora - base.alDia) >= CADA_MS;
}

// ── Los textos ──────────────────────────────────────────────────────────────────────────────────────
// En castellano de España, de «tú». Las fechas llegan ya escritas.
export const TEXTOS_AUTO = {
  COPIA_NUEVA: 'Hay una copia más nueva en la nube, de otro navegador. Tráela desde el ⚙ del Dashboard → «Nube…».',
  COPIA_NUEVA_SOLA: 'Hay una copia más nueva en la nube, de otro navegador. Se traerá sola cuando recargues la página.',
  FALTA_RECUPERAR: 'En este navegador falta parte de lo que tenía. Recarga la página: se traerá sola desde tu última copia, y después ya podrás guardar.',
  FALTAN_ME_GUSTA: 'La última copia de la nube lleva tus me gusta y en este navegador no están todos. Antes de guardar, trae la copia o carga tus me gusta desde el Dashboard.',
  OCUPADO: 'Ya se está guardando o trayendo una copia, quizá en otra pestaña: prueba otra vez en un momento.',
  OTRA_CUENTA: 'La cuenta de Spotify ha cambiado mientras se hacía la copia: no se ha guardado.',
  SIN_UNIR: 'Este navegador todavía no se guarda solo. Si ya tienes una copia, tráela; si no, guarda la primera.',
  TRAYENDO: 'Trayendo la última copia…',
};
export const textoNoEntro = (motivo) => `No se ha podido traer lo que falta de la última copia (${motivo}). Se volverá a intentar cuando recargues la página.`;
export const textoVuelveLoQuitado = (n) => `Vuelve también lo que habías quitado en este navegador (${n.toLocaleString('es-ES')} ${n === 1 ? 'cosa' : 'cosas'}).`;
export const textoFaltaTraer = (fecha, soloElDetalle = false) => (soloElDetalle
  ? `La copia del ${fecha} trae un detalle por día más nuevo. Tráela primero y después ya podrás guardar.`
  : `La copia del ${fecha} tiene cosas que aquí faltan. Tráela primero: no borra nada, y después ya podrás guardar.`);
export const textoFaltanCosas = (faltan) => `Aquí faltan cosas que estaban en la última copia (${faltan.map((f) => f.que).join('; ')}). Si es lo que querías, guárdala con el botón.`;
export const textoSinLeer = (n) => `No se ha podido leer todo lo de este navegador (${n.toLocaleString('es-ES')} ${n === 1 ? 'clave' : 'claves'}).`;
export const textoAtrasada = (fecha, motivo) => `Tu copia en la nube es del ${fecha}: no se ha podido guardar otra. ${motivo}`;
export const textoVuelvenMeGusta = (n) => (n === 1
  ? 'Tu me gusta también vuelve: este navegador no tiene ninguno.'
  : `Tus ${n.toLocaleString('es-ES')} me gusta también vuelven: este navegador no tiene ninguno.`);

/** Las líneas de «Nube…» debajo de «Conectado como…». `fecha(x)` escribe un instante (ISO o ms). */
export function lineasDeEstado(base, fecha) {
  if (!base) return [TEXTOS_AUTO.SIN_UNIR];
  // T170: con foto, este navegador trae solo. Sin ella (la primera vez, o si no entró), hay que traer a mano.
  const sola = esFoto(base.foto);
  const out = base.vista
    ? [sola ? `Hay una copia más nueva, de otro navegador (${fecha(base.vista)}): se traerá sola cuando recargues la página.` : `Hay una copia más nueva, de otro navegador (${fecha(base.vista)}): tráela y esta volverá a guardarse sola.`]
    : [sola ? `Se guarda y se trae sola. Al día el ${fecha(base.alDia)}.` : `Se guarda sola, como mucho una vez al día. Al día el ${fecha(base.alDia)}.`];
  if (base.fallo) out.push(`El último intento no salió: ${base.fallo.texto}`);
  return out;
}
