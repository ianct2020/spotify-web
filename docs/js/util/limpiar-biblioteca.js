// Limpiar la biblioteca (tanda 162): sacar de tus álbumes guardados los que ya escuchaste y en los que ya diste me gusta.
//
// PURO: sin red, sin DOM y sin `localStorage` propio (el almacén y las funciones que hablan con Spotify las pasa quien llama). La pantalla es
// `features/limpiar-biblioteca.js`.
//
// 🔴 Sacar álbumes guardados va SIEMPRE por `sacarConRegistro()`: primero la lista escrita y releída, después el borrado, después la
// comprobación. Si la lista no quedó escrita, no se manda nada.
//
// 🔴 «Ya está en tu registro» (`estaRegistrado()`, la regla de «📚 Por escuchar») alcanza para ENTRAR en la lista, no para salir MARCADO. Esa
// regla junta ediciones a propósito: «X (Acoustic)» cuenta como «X», y dos discos que se llaman igual, como uno. Para no enseñar algo está
// bien; para borrarlo, no. Marcado va solo el mismo disco (`esElMismo`) con algún me gusta.

import { indiceDelRegistro, estaRegistrado } from './registro-escuchados.js?v=406';
import { cruzarConTracklist } from './likes-de-la-obra.js?v=406';
import { normalizarNombre } from './mb-pais.js?v=406';
import { releaseKind } from './release-size.js?v=406';
import { ALBUMES_QUITADOS_LOG_MAX } from './topes-registros.js?v=406';

/** De a cuántos se saca y se comprueba. Es el tope de uris de `/me/library` (`LIBRARY_URIS_POR_REQUEST`, `api.js`): cada lote, una petición. */
export const LOTE = 40;
/** Cuánto se espera antes de volver a preguntar por los que no quedaron como se esperaba. */
export const ESPERA_MS = 2000;
/** La clave del registro, sin el `prefKey()` que le pone quien llama. */
export const REGISTRO_QUITADOS_KEY = 'albumes_quitados_log_v1';

const num = (n) => Number(n).toLocaleString('es-ES');
const anioDe = (x) => { const a = String(x || '').slice(0, 4); return /^\d{4}$/.test(a) && a !== '0000' ? a : ''; };

// ── La regla ────────────────────────────────────────────────────────────────────────────────────────────────────────

// Uno del registro que cruzó por la clave: ¿es el MISMO disco? El mismo nombre y el mismo año, los dos con año. Y si de los dos se sabe qué
// son (`tipo`, que pone la pantalla), que sean lo mismo: un single y el disco al que da nombre suelen llamarse igual y salir el mismo año, y
// haber escuchado el single no es haber escuchado el disco.
function esElMismo(album, reg) {
  const nombre = normalizarNombre(album.name);
  const anio = anioDe(album.release_date);
  if (!nombre || nombre !== normalizarNombre(reg.name) || !anio || anio !== anioDe(reg.year)) return false;
  return !(reg.tipo && album.album_type) || reg.tipo === tipoDe(album);
}

/** Álbum, EP o single, o null si el dato no vino. Los campos van sueltos: el `type` de `/me/albums` es siempre 'album' (tanda 150). */
export function tipoDe(album) {
  return album?.album_type ? releaseKind({ album_type: album.album_type, total_tracks: album.total_tracks }) : null;
}

/**
 * Los álbumes guardados que ya están en el registro, en dos listas: `listos` (van marcados) y `aparte` (sin marcar, con su `motivo`).
 * Es el complemento exacto de `pendientesDeBiblioteca()`: las mismas señales, y un id repetido cuenta una vez.
 *   · `guardados`: `getSavedAlbums()`; `registro`: `groupItemsByAlbum()` (cada uno puede traer `tipo`, de `tipoDe()`);
 *   · `indiceLikes`: `indexarLikes()`; `claveDe`: la `albumKey` de `features/listened-shared.js`.
 * Cada fila: `{ id, nombre, artista, anio, tapa, guardado, n, total, motivo }`, del guardado más nuevo al más viejo.
 */
export function clasificar({ guardados, registro, indiceLikes, claveDe }) {
  const indice = indiceDelRegistro(registro, claveDe);
  // Se busca por id y por clave, no todos contra todos.
  const porClave = new Map();
  for (const r of registro || []) {
    for (const k of new Set([r.artist, ...(r.artistAlts || [])].map((x) => claveDe(r.name, x)))) {
      if (!porClave.has(k)) porClave.set(k, []);
      porClave.get(k).push(r);
    }
  }
  const likePorId = new Map();
  for (const it of indiceLikes?.items || []) if (it.id && !likePorId.has(it.id)) likePorId.set(it.id, it);

  const vistos = new Set();
  const listos = [], aparte = [];
  for (const g of guardados || []) {
    const album = g?.album;
    if (!album?.id || vistos.has(album.id)) continue;
    vistos.add(album.id);
    const artistas = (album.artists || []).map((x) => x?.name).filter(Boolean);
    const claves = artistas.map((n) => claveDe(album.name, n));
    if (!estaRegistrado(indice, { claves, ids: [album.id] })) continue;

    const cruzados = claves.flatMap((k) => porClave.get(k) || []);
    const mismo = indice.ids.has(album.id) || cruzados.some((r) => esElMismo(album, r));
    const { n, otraEdicion } = meGustaDe(album, artistas, indiceLikes, likePorId);
    const fila = {
      id: album.id, nombre: album.name || '(sin nombre)', artista: artistas.join(', '), anio: anioDe(album.release_date),
      tapa: album.images?.length ? album.images[album.images.length - 1].url : null, guardado: g.added_at || '',
      n, total: album.total_tracks || album.tracks?.total || null, motivo: '',
    };
    if (!mismo) fila.motivo = textoOtraEdicion(cruzados[0]);
    else if (!n) fila.motivo = otraEdicion ? 'Las canciones que te gustan son de otra edición.' : 'Sin ningún me gusta.';
    (fila.motivo ? aparte : listos).push(fila);
  }
  const masNuevo = (a, b) => (Date.parse(b.guardado) || 0) - (Date.parse(a.guardado) || 0);
  return { listos: listos.sort(masNuevo), aparte: aparte.sort(masNuevo) };
}

function textoOtraEdicion(r) {
  const anio = anioDe(r.year);
  return `En tus escuchados está otra edición: «${r.name}»${anio ? ` (${anio})` : ''}.`;
}

// Cuántas canciones de ESTE disco te gustan: las que cuenta la ficha de álbum con el tracklist que trajo `/me/albums`, o los me gusta con el id
// de este disco si son más (por si las pistas no vinieron). `otraEdicion`: te gustan canciones de la obra, pero ninguna está en este disco.
function meGustaDe(album, artistas, indiceLikes, likePorId) {
  const pistas = album.tracks?.items || [];
  // `cruzarConTracklist()` recorre `items` dos veces por disco solo para encontrar los likes con el id de una de estas pistas: se le pasan esos,
  // y el resultado es el mismo sin recorrer miles de me gusta por cada álbum.
  const items = pistas.map((t) => likePorId.get(t?.id)).filter(Boolean);
  const cruce = cruzarConTracklist({ ...indiceLikes, items },
    { name: album.name, artist: artistas[0] || '', albumId: album.id, img: album.images?.[0]?.url }, pistas);
  const conSuId = new Set((indiceLikes?.porAlbumId?.get(album.id) || []).map((it) => it.id || it.identidad)).size;
  const n = Math.max(cruce.n, conSuId);
  return { n, otraEdicion: !n && cruce.obra.length > 0 };
}

// ── De a lotes, comprobando cada uno ────────────────────────────────────────────────────────────────────────────────

/**
 * De a `LOTE`: la `accion`, después `preguntar` por esos (un `Map` id → ¿está?), y recién ahí los siguientes. Los que no quedaron como
 * `esperado` se vuelven a preguntar UNA vez, tras `esperar(ESPERA_MS)`. Al primer problema para. Si la acción tira igual se pregunta: pudo
 * haber llegado. Lo que no se pudo preguntar queda «sin comprobar», que no es ni hecho ni fallado.
 * No tira: devuelve `{ hechos, noHechos, sinComprobar, sinTocar, error }`, y los cuatro suman los ids pedidos (sin repetir).
 */
export async function procesarPorLotes(ids, { accion, preguntar, esperado, esperar, alAvanzar = () => {} }) {
  const todos = [...new Set(ids)];
  const r = { hechos: [], noHechos: [], sinComprobar: [], sinTocar: [], error: null };
  for (let i = 0; i < todos.length; i += LOTE) {
    let faltan = todos.slice(i, i + LOTE);
    try { await accion(faltan); } catch (e) { r.error = e; }
    try {
      for (let intento = 0; intento < 2 && faltan.length; intento++) {
        if (intento) await esperar(ESPERA_MS);
        const esta = await preguntar(faltan);
        r.hechos.push(...faltan.filter((id) => esta.get(id) === esperado));
        faltan = faltan.filter((id) => esta.get(id) !== esperado);
      }
      r.noHechos.push(...faltan);
    } catch (e) {
      r.sinComprobar.push(...faltan);
      r.error ||= e;
    }
    if (r.error || r.noHechos.length) { r.sinTocar = todos.slice(i + LOTE); break; }
    alAvanzar(Math.min(i + LOTE, todos.length), todos.length);
  }
  return r;
}

// ── El registro de lo sacado ────────────────────────────────────────────────────────────────────────────────────────

/** Las limpiezas anteriores, la más nueva primero. Sin nada guardado, `[]`. TIRA si lo guardado no se puede leer. */
export function leerQuitados(almacen, clave) {
  const texto = almacen.getItem(clave);
  if (texto == null) return [];
  const lista = JSON.parse(texto);
  if (!Array.isArray(lista)) throw new Error('El registro de lo que has sacado no es una lista.');
  return lista;
}

/** Escribe una limpieza y la vuelve a leer. TIRA si no quedó escrita. Una entrada no se modifica nunca: la copia uniría las dos versiones. */
export function anotarQuitados(almacen, clave, entrada) {
  const texto = JSON.stringify([entrada, ...leerQuitados(almacen, clave)].slice(0, ALBUMES_QUITADOS_LOG_MAX));
  almacen.setItem(clave, texto);
  if (almacen.getItem(clave) !== texto) throw new Error('El navegador no ha guardado la lista.');
}

/**
 * La única puerta para sacar álbumes guardados: escribe la lista, y solo si quedó escrita los saca de a lotes y comprueba.
 * `filas`: las de `clasificar()`. Con `{ sinRegistro: error }` no se mandó NADA; si no, lo que devuelve `procesarPorLotes()`.
 */
export async function sacarConRegistro(filas, { almacen, clave, ahora = new Date(), quitar, preguntar, esperar, alAvanzar }) {
  try {
    anotarQuitados(almacen, clave, {
      fecha: ahora.toISOString(), total: filas.length,
      albumes: filas.map(({ id, nombre, artista, guardado }) => ({ id, nombre, artista, guardado })),
    });
  } catch (e) {
    return { sinRegistro: e };
  }
  return procesarPorLotes(filas.map((f) => f.id), { accion: quitar, preguntar, esperado: false, esperar, alAvanzar });
}

/**
 * Vuelve a guardar los de una limpieza: pregunta cuáles ya están, guarda solo los que faltan y comprueba. TIRA si la primera pregunta falla
 * (no se guardó nada). Devuelve lo de `procesarPorLotes()` y `yaEstaban`.
 */
export async function volverAGuardar(ids, { guardar, preguntar, esperar, alAvanzar }) {
  const unicos = [...new Set(ids)];
  const esta = await preguntar(unicos);
  const faltan = unicos.filter((id) => !esta.get(id));
  const r = await procesarPorLotes(faltan, { accion: guardar, preguntar, esperado: true, esperar, alAvanzar });
  return { ...r, yaEstaban: unicos.length - faltan.length };
}

/** El aviso de un resultado que no salió entero: cada número por separado, sin sumar lo que no se sabe a lo hecho. */
export function textoParcial(r, { volver = false } = {}) {
  const total = r.hechos.length + r.noHechos.length + r.sinComprobar.length + r.sinTocar.length;
  const frase = (n, uno, varios) => (n ? [n === 1 ? uno : `${num(n)} ${varios}`] : []);
  return [
    volver ? `Han vuelto ${num(r.hechos.length)} de ${num(total)}.` : `Han salido ${num(r.hechos.length)} de ${num(total)}.`,
    ...(volver ? frase(r.noHechos.length, '1 todavía no aparece en tu biblioteca.', 'todavía no aparecen en tu biblioteca.')
      : frase(r.noHechos.length, '1 todavía aparece en tu biblioteca.', 'todavía aparecen en tu biblioteca.')),
    ...frase(r.sinComprobar.length, '1 no se ha podido comprobar.', 'no se han podido comprobar.'),
    ...frase(r.sinTocar.length, '1 no se ha tocado.', 'no se han tocado.'),
  ].join(' ');
}
