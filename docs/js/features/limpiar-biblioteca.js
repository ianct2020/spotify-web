// «🧹 Limpiar biblioteca» de `#listened` (tanda 162): el modal. La regla, los lotes y el registro son `util/limpiar-biblioteca.js`.
//
// Costo: abrirlo relee todo, porque de acá sale un borrado: la playlist de escuchados (1 GET de snapshot, y sus páginas si cambió) y la
// biblioteca con `force` (`ceil(guardados/50)`). Sacar M: 1 DELETE y 1 `contains` cada 40, y hasta un `contains` más por lote.
//
// 🔴 Si algo de eso no se pudo leer, no hay lista ni botón de sacar. 🔴 Acá no se manda nunca una uri de pista: los me gusta no se tocan.

import {
  getAllPlaylistItems, getSavedAlbums, getBestAvailableLikes, removeAlbumsFromLibrary, saveAlbumsToLibrary, albumsInLibrary, olvidarBibliotecaGuardada,
} from '../api.js?v=404';
import { escapeHtml, confirmModal, avisoSinLikesHtml } from '../ui/components.js?v=404';
import { openModal } from '../ui/modal-stack.js?v=404';
import { showToast } from '../ui/toast.js?v=404';
import { prefKey } from '../storage.js?v=404';
import { indexarLikes } from '../util/likes-de-la-obra.js?v=404';
import { tapaParaCelda } from '../util/cover-size.js?v=404';
import { clasificar, tipoDe, sacarConRegistro, volverAGuardar, leerQuitados, textoParcial, REGISTRO_QUITADOS_KEY } from '../util/limpiar-biblioteca.js?v=404';
import { groupItemsByAlbum, albumKey } from './listened-shared.js?v=404';

const TOPE_LECTURA = 2000;   // el de `getSavedAlbums()` (40 páginas de 50)
const SECUNDARIO = 'color:var(--color-text-secondary);font-size:13px';
const num = (n) => Number(n).toLocaleString('es-ES');
const albumes = (n) => (n === 1 ? '1 álbum' : `${num(n)} álbumes`);
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
// ⚠️ Con `style.display` y no con `hidden`: el `display` de `.btn` le gana al atributo, y el botón seguía a la vista.
const mostrar = (el, si) => { el.style.display = si ? '' : 'none'; };
const clave = () => prefKey(REGISTRO_QUITADOS_KEY);

// Una sola escritura a la vez, aunque el modal se cierre y se vuelva a abrir a mitad. Se pone en el mismo paso del clic.
let trabajando = false;
// El modal abierto ahora: si se reabrió durante una limpieza, al terminar se vuelve a leer.
let abierto = null;

// El registro de la playlist, con el tipo de cada disco (`groupItemsByAlbum()` no lo guarda): sin él, un single y el disco del mismo nombre y
// año pasan por el mismo.
function registroConTipo(items) {
  const tipos = new Map();
  for (const it of items) { const a = (it.item || it.track)?.album; if (a?.id) tipos.set(a.id, tipoDe(a)); }
  return groupItemsByAlbum(items).map((a) => ({ ...a, tipo: tipos.get(a.id) || null }));
}

// Las tres lecturas. Devuelve `{ listos, aparte, tope }`, `{ sinLikes: true }` o `{ fallo, que }`. Nunca una lista vacía por un fallo.
async function leerTodo(playlistId) {
  let que = 'tu playlist de escuchados';
  try {
    const registro = registroConTipo(await getAllPlaylistItems(playlistId));
    if (!registro.length) throw new Error('La playlist no ha traído ningún álbum.');
    que = 'tu biblioteca de Spotify';
    const guardados = await getSavedAlbums({ force: true });
    if (guardados.length && !guardados.some((g) => g?.album?.id)) throw new Error(`Han llegado ${num(guardados.length)} elementos y ninguno con id de álbum.`);
    que = 'tus me gusta';
    const { items, source } = await getBestAvailableLikes();
    if (source === 'empty') return { sinLikes: true };
    return { ...clasificar({ guardados, registro, indiceLikes: indexarLikes(items), claveDe: albumKey }), tope: guardados.length >= TOPE_LECTURA };
  } catch (fallo) {
    return { fallo, que };
  }
}

// Después de escribir, la lectura guardada ya no vale. Si no se pudo tirar, vence sola a la hora: no cambia lo que pasó en la cuenta.
async function olvidarLectura() {
  try { await olvidarBibliotecaGuardada(); } catch (e) { console.warn('[limpiar] no se pudo tirar la lectura guardada de la biblioteca:', e); }
}

/**
 * Abre el modal. `playlistId`: la de escuchados. `alQuitar(fuera, vueltos)`: los ids que Spotify confirmó fuera de la biblioteca, o de vuelta en
 * ella; se llama también si el modal ya se cerró.
 * «Sacar N» lleva el borde rojo y no `.btn-danger` ni `.btn-primary`: su blanco da 3,76:1 y hasta 1,89:1, y acá no se toca el CSS.
 */
export function openLimpiarBiblioteca({ playlistId, alQuitar = () => {} }) {
  const overlay = openModal({
    id: 'limpiar-biblioteca',
    html: `
    <div class="modal modal-picker" style="max-width:760px">
      <h2 style="margin-bottom:4px">🧹 Limpiar biblioteca</h2>
      <p id="limpiar-estado" role="status" style="${SECUNDARIO};margin:0 0 8px;overflow-wrap:anywhere;flex-shrink:0"></p>
      <div id="limpiar-aviso" role="alert" hidden style="font-size:13px;margin-bottom:8px;overflow-wrap:anywhere;flex-shrink:0"></div>
      <div id="limpiar-lista" class="picker-scroll"></div>
      <div class="modal-actions" style="margin-top:12px;flex-wrap:wrap">
        <button class="btn btn-secondary" id="limpiar-sacado" style="display:none">Lo que has sacado</button>
        <button class="btn btn-secondary" id="limpiar-reintentar" style="display:none">Reintentar</button>
        <button class="btn btn-secondary" data-close-modal>Cerrar</button>
        <button class="btn btn-secondary" id="limpiar-sacar" style="border-color:var(--color-error);display:none" disabled></button>
      </div>
    </div>
  `,
  });
  const $ = (s) => overlay.querySelector(s);
  const estado = $('#limpiar-estado'), aviso = $('#limpiar-aviso'), lista = $('#limpiar-lista'), sacar = $('#limpiar-sacar');
  let listos = [], aparte = [];
  const marcados = new Set();
  let turno = 0;

  const pintarAviso = (texto, error) => {
    aviso.hidden = !texto;
    aviso.innerHTML = texto ? `${escapeHtml(texto)}${error ? `<div style="${SECUNDARIO};font-size:12px">${escapeHtml(String(error?.message || error))}</div>` : ''}` : '';
  };
  const pintarBoton = () => {
    sacar.textContent = `Sacar ${num(marcados.size)} de tu biblioteca`;
    sacar.disabled = trabajando || marcados.size === 0;
  };
  // Un registro que no se puede leer también enseña el botón: adentro se dice.
  const pintarSacado = () => {
    let hay = true;
    try { hay = leerQuitados(localStorage, clave()).length > 0; } catch (e) { console.warn('[limpiar] el registro de lo sacado no se puede leer:', e); }
    mostrar($('#limpiar-sacado'), hay);
  };

  const filaHtml = (f) => `
    <label class="limpiar-fila" data-id="${escapeHtml(f.id)}" style="display:flex;align-items:center;gap:10px;padding:7px 4px;border-bottom:1px solid var(--color-border);cursor:pointer">
      <input type="checkbox" class="limpiar-casilla" data-id="${escapeHtml(f.id)}" ${marcados.has(f.id) ? 'checked' : ''} style="flex-shrink:0">
      ${f.tapa ? `<img src="${escapeHtml(tapaParaCelda(f.tapa, 40))}" loading="lazy" alt="" style="width:40px;height:40px;border-radius:var(--radius-sm);object-fit:cover;flex-shrink:0">`
    : '<span aria-hidden="true" style="width:40px;height:40px;border-radius:var(--radius-sm);background:var(--color-elevated);color:var(--color-text-secondary);display:flex;align-items:center;justify-content:center;flex-shrink:0">♪</span>'}
      <span style="flex:1;min-width:0;overflow-wrap:anywhere">
        <span class="limpiar-nombre" style="display:block;font-size:14px">${escapeHtml(f.nombre)}</span>
        <span class="limpiar-artista" style="display:block;${SECUNDARIO};font-size:12px">${escapeHtml([f.artista, f.anio].filter(Boolean).join(' · '))}</span>
        ${f.motivo ? `<span class="limpiar-motivo" style="display:block;${SECUNDARIO};font-size:12px">${escapeHtml(f.motivo)}</span>` : ''}
      </span>
      <span class="limpiar-likes" style="${SECUNDARIO};white-space:nowrap;flex-shrink:0">♥ ${num(f.n)}${f.total ? ` de ${num(f.total)}` : ''}</span>
    </label>`;
  const bloqueHtml = (id, titulo, texto, filas, botones = '') => (filas.length ? `
    <section id="${id}" style="margin-bottom:18px">
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap"><h3 style="margin:0;font-size:15px;flex:1 1 auto">${titulo} (${num(filas.length)})</h3>${botones}</div>
      <p style="${SECUNDARIO};margin:4px 0 6px">${texto}</p>
      ${filas.map(filaHtml).join('')}
    </section>` : '');

  const pintarLista = () => {
    const vacia = !listos.length && !aparte.length;
    lista.innerHTML = vacia ? '' : bloqueHtml('limpiar-listos', 'Listos para sacar', 'Los has escuchado y tienen canciones en tus me gusta.', listos,
      '<button class="btn btn-secondary btn-sm" id="limpiar-todos">Marcar todos</button><button class="btn btn-secondary btn-sm" id="limpiar-ninguno">Ninguno</button>')
      + bloqueHtml('limpiar-aparte', 'Míralos antes', 'Si acabas de darle me gusta a algo desde Spotify, sincroniza antes en el Dashboard. Si sacas uno de estos, puede volver a salirte en Descubrir y Novedades.', aparte);
    const marcarListos = (si) => {
      for (const f of listos) { if (si) marcados.add(f.id); else marcados.delete(f.id); }
      lista.querySelectorAll('#limpiar-listos .limpiar-casilla').forEach((c) => { c.checked = si; });
      pintarBoton();
    };
    if (listos.length) {
      $('#limpiar-todos').onclick = () => marcarListos(true);
      $('#limpiar-ninguno').onclick = () => marcarListos(false);
    }
    mostrar(sacar, !vacia);
    pintarBoton();
    return vacia;
  };
  lista.addEventListener('change', (e) => {
    const id = e.target.dataset?.id;
    if (!id) return;
    if (e.target.checked) marcados.add(id); else marcados.delete(id);
    pintarBoton();
  });

  const cargar = async () => {
    const mio = ++turno;
    listos = []; aparte = []; marcados.clear();
    lista.innerHTML = '';
    mostrar(sacar, false);
    sacar.disabled = true;
    mostrar($('#limpiar-reintentar'), false);
    pintarAviso('');
    pintarSacado();
    if (trabajando) { estado.textContent = 'Todavía se está terminando lo anterior. La lista sale cuando acabe.'; return; }
    estado.textContent = 'Leyendo tu playlist de escuchados y tu biblioteca…';
    const r = await leerTodo(playlistId);
    if (!overlay.isConnected || mio !== turno) return;
    if (r.fallo || r.sinLikes) {
      mostrar($('#limpiar-reintentar'), true);
      if (r.sinLikes) { estado.innerHTML = avisoSinLikesHtml('no se puede saber qué discos tienen canciones que te gustan'); return; }
      console.warn(`[limpiar] no se pudo leer ${r.que}:`, r.fallo);
      estado.textContent = `No se ha podido leer ${r.que}. No se ha sacado nada.`;
      pintarAviso('Ha contestado esto:', r.fallo);
      return;
    }
    ({ listos, aparte } = r);
    listos.forEach((f) => marcados.add(f.id));
    const vacia = pintarLista();
    estado.textContent = [
      vacia ? 'No hay álbumes para sacar: los que tienes guardados todavía no están en tus escuchados.' : '',
      r.tope ? 'Se han leído los primeros 2.000 álbumes de tu biblioteca; puede haber más.' : '',
    ].filter(Boolean).join(' ');
  };
  // Lo que queda por hacer al terminar una escritura: soltar la marca, y releer si se reabrió el modal a mitad.
  const soltar = () => {
    trabajando = false;
    if (abierto && abierto.overlay !== overlay && abierto.overlay.isConnected) abierto.cargar();
  };

  sacar.onclick = async () => {
    if (trabajando || !marcados.size) return;
    trabajando = true;
    try {
      const filas = [...listos, ...aparte].filter((f) => marcados.has(f.id));
      const si = await confirmModal(`Sacar ${albumes(filas.length)} de tu biblioteca`,
        'Tus me gusta, tu playlist de escuchados y tu historial no cambian. Queda guardada la lista para poder volver a guardarlos.', 'Sacar');
      if (!si) return;
      const bloquear = (b) => lista.querySelectorAll('input, button').forEach((x) => { x.disabled = b; });
      const avanzar = (n) => { if (overlay.isConnected) sacar.textContent = `Sacando… ${num(n)} de ${num(filas.length)}`; };
      pintarAviso('');
      sacar.disabled = true;
      bloquear(true);
      avanzar(0);
      const r = await sacarConRegistro(filas, {
        almacen: localStorage, clave: clave(), quitar: removeAlbumsFromLibrary, preguntar: albumsInLibrary, esperar, alAvanzar: avanzar,
      });
      if (r.sinRegistro) {
        console.warn('[limpiar] la lista no quedó guardada, no se mandó ningún borrado:', r.sinRegistro);
        const texto = 'No se ha podido guardar la lista de lo que se va, así que no se ha sacado nada.';
        if (overlay.isConnected) { bloquear(false); pintarAviso(texto, r.sinRegistro); } else showToast(texto, 'error');
        return;
      }
      if (r.error) console.warn('[limpiar] la limpieza tuvo un error:', r.error);
      await olvidarLectura();
      if (r.hechos.length) alQuitar(r.hechos, []);
      const entera = r.hechos.length === filas.length;
      if (entera) showToast(r.hechos.length === 1 ? '1 álbum fuera de tu biblioteca.' : `${num(r.hechos.length)} álbumes fuera de tu biblioteca.`, 'success');
      if (!overlay.isConnected) { if (!entera) showToast(textoParcial(r), 'error'); return; }
      const fuera = new Set(r.hechos);
      listos = listos.filter((f) => !fuera.has(f.id));
      aparte = aparte.filter((f) => !fuera.has(f.id));
      fuera.forEach((id) => marcados.delete(id));
      // Vaciar la lista acá no es «no hay nada registrado»: es que ya salieron todos.
      if (pintarLista()) estado.textContent = 'No queda ninguno por sacar.';
      pintarSacado();
      if (!entera) pintarAviso(textoParcial(r), r.error);
    } finally {
      soltar();
      if (overlay.isConnected) pintarBoton();
    }
  };

  $('#limpiar-reintentar').onclick = cargar;
  $('#limpiar-sacado').onclick = () => openSacado({ alQuitar, alVolver: () => { if (overlay.isConnected) cargar(); }, soltar });
  abierto = { overlay, cargar };
  cargar();
}

// «Lo que has sacado»: las limpiezas guardadas, y volver a guardarlas. No depende de que la lista de arriba se haya podido leer.
function openSacado({ alQuitar, alVolver, soltar }) {
  let limpiezas = [], fallo = null;
  try { limpiezas = leerQuitados(localStorage, clave()); } catch (e) { fallo = e; }
  const fecha = (iso) => new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const overlay = openModal({
    id: 'limpiar-lo-sacado',
    html: `
    <div class="modal modal-picker" style="max-width:760px">
      <h2 style="margin-bottom:4px">Lo que has sacado</h2>
      <p id="sacado-estado" role="status" style="${SECUNDARIO};margin:0 0 8px;overflow-wrap:anywhere;flex-shrink:0">${fallo
    ? `No se ha podido leer el registro: ${escapeHtml(fallo.message)}`
    : 'Cada lista se guarda justo antes de sacar. Si una limpieza se cortó, alguno puede seguir en tu biblioteca.'}</p>
      <div class="picker-scroll">
        ${limpiezas.map((l, i) => `
        <section class="sacado-limpieza" style="padding:10px 0;border-bottom:1px solid var(--color-border)">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <strong style="flex:1 1 auto;font-size:14px">${escapeHtml(fecha(l.fecha))} · ${albumes(l.total)}</strong>
            <button class="btn btn-secondary btn-sm sacado-volver" data-i="${i}">Volver a guardarlos</button>
          </div>
          <p class="sacado-nombres" style="${SECUNDARIO};margin:4px 0 0;overflow-wrap:anywhere">${(l.albumes || []).map((a) => escapeHtml(a.artista ? `${a.nombre} (${a.artista})` : a.nombre)).join(' · ')}</p>
        </section>`).join('')}
      </div>
      <div class="modal-actions" style="margin-top:12px"><button class="btn btn-secondary" data-close-modal>Cerrar</button></div>
    </div>
  `,
  });
  const estado = overlay.querySelector('#sacado-estado');
  const decir = (texto) => { if (overlay.isConnected) estado.textContent = texto; };

  const volver = async (boton, limpieza) => {
    if (trabajando) { showToast('Todavía se está terminando lo anterior.', 'info'); return; }
    trabajando = true;
    let releer = false;
    const rotulo = boton.textContent;
    try {
      const ids = (limpieza.albumes || []).map((a) => a.id).filter(Boolean);
      if (!await confirmModal(`Volver a guardar ${albumes(ids.length)}`, 'Vuelven con la fecha de hoy.', 'Volver a guardarlos')) return;
      boton.disabled = true;
      boton.textContent = 'Guardando…';
      let r;
      try {
        r = await volverAGuardar(ids, {
          guardar: saveAlbumsToLibrary, preguntar: albumsInLibrary, esperar,
          alAvanzar: (n, total) => { boton.textContent = `Guardando… ${num(n)} de ${num(total)}`; },
        });
      } catch (e) {
        console.warn('[limpiar] no se pudo preguntar cuáles ya están:', e);
        const texto = `No se ha podido mirar cuáles ya están en tu biblioteca, así que no se ha guardado nada. ${e?.message || e}`;
        if (overlay.isConnected) decir(texto); else showToast(texto, 'error');
        return;
      }
      if (r.error) console.warn('[limpiar] volver a guardar tuvo un error:', r.error);
      const pedidos = ids.length - r.yaEstaban;
      if (!pedidos) { showToast('Ya estaban todos en tu biblioteca.', 'info'); return; }
      releer = true;
      await olvidarLectura();
      if (r.hechos.length) alQuitar([], r.hechos);
      if (r.hechos.length === pedidos) {
        showToast(`${albumes(pedidos)} de vuelta en tu biblioteca.`, 'success');
        decir(`${albumes(pedidos)} de vuelta en tu biblioteca.`);
      } else {
        const texto = `${textoParcial(r, { volver: true })}${r.error ? ` ${r.error?.message || r.error}` : ''}`;
        if (overlay.isConnected) decir(texto); else showToast(texto, 'error');
      }
    } finally {
      boton.disabled = false;
      boton.textContent = rotulo;
      soltar();
      if (releer) alVolver();
    }
  };
  overlay.querySelectorAll('.sacado-volver').forEach((b) => { b.onclick = () => volver(b, limpiezas[+b.dataset.i]); });
}
