// La sombra de la nube (tanda 170): qué tenía este navegador la última vez que quedó igualado con la nube (`foto`), y qué se quitó
// acá desde entonces (`quitados`). PURO: sin red, sin DOM y sin almacenamiento. Lo enchufa `api/nube-auto.js`; lo vigila
// `tests/nube-sombra.test.mjs`, y la simulación de `tests/nube-auto.test.mjs` es la que decide.
//
// Por qué existe: el import de una copia solo AGREGA. Traer solo, sin esto, haría volver lo que quitaste en este navegador desde la
// copia del otro. La cuenta es siempre la misma:
//     quitados = (quitados + lo de la foto) − lo que hay ahora
// y lo que volvés a agregar sale solo. El plan se arma con la copia ya filtrada (`sinLoQuitado`): `planDeImport()` no se entera.
//
// La foto y lo quitado tienen la misma forma, `{ listas, ls, idb }`:
//   listas  { clave del CENSO: [elementos de un `conjunto`, o claves de un `mapa`] }
//   ls      las demás claves de `localStorage` que entran en la copia: solo que están
//   idb     las `local_<uid>_history_*`: solo que están
// Quedan afuera los registros y las `*_uris`. La clave pelada y la prefijada son la misma cosa, y manda la prefijada: acá las dos
// se llaman como en el CENSO.
//
// 🔴 Una lista que falta entera cuenta como vaciada (`listened.js` borra así una). Una ilegible no dice nada: ni quita ni agrega.
// 🔴 Lo quitado acá NO se quita en el otro navegador, y los ocultos además vuelven por su playlist de Spotify: esto no lo toca.

import { CENSO, entradaDe, esDelUsuario } from './copia-completa.js?v=404';

/** El testigo de IndexedDB: `nube_sombra_v1_<uid>`. Si la base de la nube está y él no, IndexedDB se vació. */
export const PREFIJO_TESTIGO = 'nube_sombra_v1_';
/** En lugar de la foto, si no entró en `localStorage`: ese navegador no trae solo. */
export const NO_ENTRA = 'no-entra';

const esPlano = (o) => !!o && typeof o === 'object' && !Array.isArray(o);
const idDe = (x) => `${typeof x}:${x}`;
const esElemento = (x) => typeof x === 'string' || typeof x === 'number';
const vacia = () => ({ listas: {}, ls: [], idb: [] });

const esLista = (c) => (c.fusion === 'conjunto' || c.fusion === 'mapa');
const esUris = (c) => c.clave.endsWith('_uris');
const cuentaLs = (c) => !!c && c.donde === 'ls' && c.entra && c.clase !== 'registro' && !esUris(c);

/** Los elementos de una lista, o `null` si el texto no tiene su forma. */
function elementosDe(c, texto) {
  let v;
  try { v = JSON.parse(texto); } catch { return null; }
  if (c.fusion === 'mapa') return esPlano(v) ? Object.keys(v) : null;
  return Array.isArray(v) && v.every(esElemento) ? v : null;
}

/** ¿Tiene la forma de una foto (o de lo quitado)? */
export function esFoto(f) {
  return esPlano(f) && esPlano(f.listas) && Object.values(f.listas).every(Array.isArray) && Array.isArray(f.ls) && Array.isArray(f.idb);
}

// Las filas del CENSO que cuentan y que están en `ls`, con el texto que la app leería: `Map(fila → texto)`.
function filasDe(ls, uid, censo) {
  const out = new Map();
  for (const k of Object.keys(ls)) {
    const c = entradaDe('ls', k, censo);
    if (!cuentaLs(c) || !esDelUsuario(c, k, uid, uid) || typeof ls[k] !== 'string') continue;
    if (!out.has(c) || k !== c.clave) out.set(c, ls[k]);
  }
  return out;
}

/**
 * La foto de un navegador o de una copia. `ls`: `{ clave: texto }`; `claves`: las claves de IndexedDB. Una lista ilegible no sale
 * en `listas`: su nombre va en `ilegibles`, que no se guarda.
 */
export function foto({ ls = {}, claves = [], uid, censo = CENSO }) {
  const out = { ...vacia(), ilegibles: [] };
  for (const [c, texto] of filasDe(ls, uid, censo)) {
    if (!esLista(c)) { out.ls.push(c.clave); continue; }
    const e = elementosDe(c, texto);
    if (!e) out.ilegibles.push(c.clave);
    else if (e.length) out.listas[c.clave] = e;
  }
  const mio = `local_${uid}_history_`;
  out.idb = claves.filter((k) => typeof k === 'string' && k.startsWith(mio)).sort();
  out.ls.sort();
  return out;
}

/** `a` y `b` juntas, sin repetir. */
export function unirFotos(a, b) {
  if (!esFoto(a)) return esFoto(b) ? b : vacia();
  if (!esFoto(b)) return a;
  const juntar = (x = [], y = []) => {
    const vistos = new Set(x.map(idDe));
    return [...x, ...y.filter((e) => !vistos.has(idDe(e)) && vistos.add(idDe(e)))];
  };
  const listas = { ...a.listas };
  for (const [k, e] of Object.entries(b.listas)) listas[k] = juntar(listas[k], e);
  return { listas, ls: juntar(a.ls, b.ls), idb: juntar(a.idb, b.idb) };
}

/**
 * (quitados + lo de la foto) − lo que hay ahora. `ahora`: lo que devolvió `foto()` de este navegador. `idbPerdida`: falta el
 * testigo, así que lo que no está en IndexedDB se perdió y no se quitó (lo quitado de antes sigue quitado).
 */
export function nuevosQuitados({ quitados, foto: f, ahora, idbPerdida = false }) {
  const antes = unirFotos(quitados, esFoto(f) && idbPerdida ? { ...f, idb: [] } : f);
  const out = vacia();
  const ilegibles = new Set(ahora.ilegibles || []);
  for (const [k, e] of Object.entries(antes.listas)) {
    if (ilegibles.has(k)) { if (quitados?.listas?.[k]) out.listas[k] = quitados.listas[k]; continue; }
    const hay = new Set((ahora.listas[k] || []).map(idDe));
    const faltan = e.filter((x) => !hay.has(idDe(x)));
    if (faltan.length) out.listas[k] = faltan;
  }
  const ls = new Set(ahora.ls), idb = new Set(ahora.idb);
  out.ls = antes.ls.filter((k) => !ls.has(k));
  out.idb = antes.idb.filter((k) => !idb.has(k));
  return out;
}

/** La foto que se guarda: la de ahora. De una lista que ahora no se puede leer, queda lo que decía la de antes. */
export function fotoParaGuardar(ahora, anterior) {
  const listas = { ...ahora.listas };
  for (const k of ahora.ilegibles || []) if (esFoto(anterior) && anterior.listas[k]) listas[k] = anterior.listas[k];
  return { listas, ls: ahora.ls, idb: ahora.idb };
}

/** `{ copia, n }`: la copia sin lo quitado y cuántas cosas se le sacaron. La que recibe no se toca; con `n` 0 devuelve la misma. */
export function sinLoQuitado(copia, quitados, censo = CENSO) {
  const nav = copia?.navegador, uid = copia?.spotifyUserId;
  if (!esFoto(quitados) || !esPlano(nav) || !uid) return { copia, n: 0 };
  const ls = { ...(nav.localStorage || {}) }, idb = { ...(nav.idb || {}) };
  const contadas = new Set();
  let cambio = false;
  // Las `*_uris` acompañan a su lista: una uri suelta no hace nada, pero haría que la copia nunca quedara contenida.
  const uris = Object.fromEntries(Object.entries(quitados.listas).map(([k, e]) => [`${k}_uris`, e]));
  for (const k of Object.keys(ls)) {
    const c = entradaDe('ls', k, censo);
    if (!c || !c.entra || !esDelUsuario(c, k, uid, uid)) continue;
    if (!esLista(c)) {
      if (quitados.ls.includes(c.clave) && cuentaLs(c)) { delete ls[k]; contadas.add(`ls:${c.clave}`); cambio = true; }
      continue;
    }
    const fuera = esUris(c) ? uris[c.clave] : quitados.listas[c.clave];
    if (!fuera?.length) continue;
    const e = elementosDe(c, ls[k]);
    if (!e) continue;
    const sacar = new Set(fuera.map(idDe));
    const quedan = e.filter((x) => !sacar.has(idDe(x)));
    if (quedan.length === e.length) continue;
    cambio = true;
    if (!esUris(c)) for (const x of e) if (sacar.has(idDe(x))) contadas.add(`${c.clave}:${idDe(x)}`);
    if (!quedan.length) delete ls[k];   // vacía por lo quitado: que no «agregue» una lista vacía
    else if (c.fusion === 'mapa') { const v = JSON.parse(ls[k]); ls[k] = JSON.stringify(Object.fromEntries(Object.entries(v).filter(([x]) => !sacar.has(idDe(x))))); }
    else ls[k] = JSON.stringify(quedan);
  }
  for (const k of quitados.idb) if (k in idb) { delete idb[k]; contadas.add(`idb:${k}`); cambio = true; }
  return cambio ? { copia: { ...copia, navegador: { ...nav, idb, localStorage: ls } }, n: contadas.size } : { copia, n: 0 };
}

/** ¿Las listas de este navegador (clases 1 y 3) tienen algo que la copia no tenga? Una ilegible cuenta como que sí. */
export function tienePropio(ahora, deLaCopia, censo = CENSO) {
  const cuentan = new Set(censo.filter((c) => cuentaLs(c) && esLista(c) && (c.clase === 1 || c.clase === 3)).map((c) => c.clave));
  if ((ahora.ilegibles || []).some((k) => cuentan.has(k))) return true;
  return Object.entries(ahora.listas).some(([k, e]) => {
    if (!cuentan.has(k)) return false;
    const suyos = new Set((deLaCopia.listas[k] || []).map(idDe));
    return e.some((x) => !suyos.has(idDe(x)));
  });
}
