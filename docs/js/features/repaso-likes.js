// «Repaso de me gusta» (`#repaso-likes`, tanda 153, v=389).
//
// Compara UNA playlist tuya contra tus me gusta y te deja darle like a lo que falta. Pedido 9(c) de Ian: su playlist «w five» (las
// cinco mejores de cada artista) tiene una regla, «sí o sí tienen que tener like», y no había cómo verlo en la app.
//
//   · Abrir = leer tus playlists propias (`getOwnPlaylists()`: `/me` + `/me/playlists`, con su caché) y elegir «w five» si está.
//     Abrir NO repasa nada.
//   · «Repasar» = los items de la playlist (`getAllPlaylistItems`, validados por snapshot) + `GET /me/library/contains` de las que se
//     pueden repasar. Se decide «sin like» con lo que contesta Spotify, NO con la caché de me gusta: la caché puede ir atrasada o estar
//     vacía, y un «te falta el like» falso invitaría a likear dos veces. Si `contains` falla, no se enseña ninguna lista (un repaso a
//     medias se leería como resultado: la lección de v=154).
//   · La caché de me gusta (0 peticiones) solo sirve para avisar de que ya tienes la MISMA canción en otra edición (la regla de v=371):
//     esas filas van sin marcar.
//   · «Dar like a N» = confirmación, `anadirLikes()` (`PUT /me/library` de a 40 + la caché) y, después, `contains` otra vez para ver que
//     quedaron. Lo que no aparece se queda en la lista, marcado, y se dice sin afirmar que falló (`contains` puede ir retrasado).
//
// No borra nada, no saca nada de ninguna playlist y no reordena nada. La regla pura vive en `util/repaso-likes.js`.
// Vigencia de ruta (v=174/v=195): después de cada `await`, si la ruta ya no es esta, no se toca el DOM.

import { getAllPlaylistItems, checkLibraryContains, anadirLikes, getBestAvailableLikes } from '../api.js?v=403';
import { getOwnPlaylists } from '../util/playlist-add.js?v=403';
import { progressController, isCancelled, confirmModal, renderTrackRow, escapeHtml, pageHeader, avisoSinLikesHtml } from '../ui/components.js?v=403';
import { showToast } from '../ui/toast.js?v=403';
import { vigilarRuta } from '../util/vigencia-ruta.js?v=403';
import { clasificarItems, faltantes, conOtraEdicion, elegirPorDefecto, textoCabecera, textoSaltadas, textoRepetidas } from '../util/repaso-likes.js?v=403';

const SECUNDARIO = 'color:var(--color-text-secondary)';

export function render(container) {
  const st = { ruta: vigilarRuta(), playlists: [], resultado: null, repasando: false, escribiendo: false };
  container.innerHTML = `
    ${pageHeader({ title: 'Repaso de me gusta' })}
    <p class="repaso-intro" style="${SECUNDARIO};margin:0 0 20px">Elige una de tus playlists y mira qué canciones no tienen like. No se borra ni se saca nada de ninguna playlist.</p>

    <div class="card" style="margin-bottom:20px">
      <label for="repaso-playlist" style="display:block;font-size:13px;${SECUNDARIO};margin-bottom:6px">Playlist</label>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <select class="input" id="repaso-playlist" disabled style="flex:1 1 220px;min-width:0">
          <option value="">Leyendo tus playlists…</option>
        </select>
        <button class="btn btn-secondary" id="repaso-btn" disabled>Repasar</button>
      </div>
    </div>

    <div id="repaso-resultado"></div>
  `;
  document.getElementById('repaso-playlist').onchange = () => pintarControles(st);
  document.getElementById('repaso-btn').onclick = () => repasar(st);
  cargarPlaylists(st);
}

const $ = (sel) => document.querySelector(sel);

function errorHtml(mensaje, e) {
  return `
    <div class="card repaso-error">
      <p style="margin:0 0 6px">${escapeHtml(mensaje)}</p>
      <p style="margin:0;font-size:13px;${SECUNDARIO};overflow-wrap:anywhere">${escapeHtml(e?.message || String(e))}</p>
    </div>`;
}

// El select y «Repasar»: deshabilitados mientras se lee o se escribe, o sin playlist elegida.
function pintarControles(st) {
  const sel = $('#repaso-playlist');
  const btn = $('#repaso-btn');
  if (!sel || !btn) return;
  const ocupado = st.repasando || st.escribiendo;
  sel.disabled = ocupado || st.playlists.length === 0;
  btn.disabled = ocupado || !sel.value;
  btn.textContent = st.repasando ? 'Repasando…' : 'Repasar';
}

async function cargarPlaylists(st) {
  const { ruta } = st;
  let propias;
  try {
    propias = await getOwnPlaylists();
  } catch (e) {
    console.warn('[repaso] no se pudieron leer tus playlists', e);
    if (!ruta.vigente()) return;
    $('#repaso-playlist').innerHTML = '<option value="">Sin playlists</option>';
    $('#repaso-resultado').innerHTML = errorHtml('No se han podido leer tus playlists de Spotify.', e);
    pintarControles(st);
    return;
  }
  if (!ruta.vigente()) return;
  st.playlists = [...(propias || [])].sort((a, b) => String(a?.name || '').localeCompare(String(b?.name || ''), 'es'));
  const elegida = elegirPorDefecto(st.playlists);
  const sel = $('#repaso-playlist');
  sel.innerHTML = st.playlists.length
    ? `<option value="">Elige una playlist…</option>` +
      st.playlists.map((p) => `<option value="${escapeHtml(p.id)}"${p === elegida ? ' selected' : ''}>${escapeHtml(p.name || '(sin nombre)')}</option>`).join('')
    : '<option value="">No tienes playlists propias</option>';
  pintarControles(st);
}

async function repasar(st) {
  if (st.repasando || st.escribiendo) return;
  const id = $('#repaso-playlist')?.value;
  const playlist = st.playlists.find((p) => p.id === id);
  if (!playlist) return;
  const { ruta } = st;
  // Dos clics = un repaso: la bandera, en el mismo paso del clic.
  st.repasando = true;
  st.resultado = null;
  pintarControles(st);
  const res = $('#repaso-resultado');
  res.innerHTML = '';

  const terminar = () => { st.repasando = false; pintarControles(st); };
  const texto = `Leyendo «${playlist.name}»…`;
  const prog = progressController(texto);
  let items;
  try {
    items = await getAllPlaylistItems(playlist.id, ({ loaded, total }) => {
      if (ruta.vigente()) prog.update(loaded, total, texto);
    }, { signal: prog.signal });
  } catch (e) {
    st.repasando = false;
    if (!ruta.vigente()) return;
    prog.done();
    terminar();
    if (isCancelled(e)) { res.innerHTML = `<p style="${SECUNDARIO}">Repaso detenido. No se ha marcado nada.</p>`; return; }
    console.warn('[repaso] no se pudo leer la playlist', e);
    res.innerHTML = errorHtml('No se ha podido leer la playlist de Spotify.', e);
    return;
  }
  if (!ruta.vigente()) { st.repasando = false; return; }

  const { repasables, saltadas } = clasificarItems(items);
  prog.update(0, 0, 'Preguntando a Spotify qué canciones tienen like…');
  let contiene;
  try {
    contiene = await checkLibraryContains(repasables.map((t) => t.id));
  } catch (e) {
    st.repasando = false;
    console.warn('[repaso] la pregunta de qué tiene like (contains) falló', e);
    if (!ruta.vigente()) return;
    prog.done();
    terminar();
    res.innerHTML = errorHtml('Spotify no ha contestado al preguntar qué canciones tienen like. No se ha marcado nada como «sin like».', e);
    return;
  }
  if (!ruta.vigente()) { st.repasando = false; return; }
  prog.done();

  const faltan = faltantes(repasables, contiene);
  // Solo para la marca de «otra edición»: la caché, 0 peticiones. Si falla, se sigue sin la marca y se dice.
  let likes = [], likesFallo = null, likesVacios = false;
  if (faltan.length) {
    try {
      const r = await getBestAvailableLikes();
      likes = r?.items || [];
      likesVacios = r?.source === 'empty';
    } catch (e) {
      likesFallo = e;
      console.warn('[repaso] no se pudo leer la caché de me gusta', e);
    }
    if (!ruta.vigente()) { st.repasando = false; return; }
  }

  st.resultado = { playlist, total: repasables.length, saltadas, filas: conOtraEdicion(faltan, likes), likesFallo, likesVacios };
  terminar();
  pintarResultado(st);
}

function fila({ pista, otraEdicion }) {
  const extra = otraEdicion
    ? `<div class="repaso-otra-edicion" style="${SECUNDARIO};font-size:12px;padding:0 0 8px 34px">Ya tienes like en otra edición («${escapeHtml(otraEdicion.album || 'otro disco')}»).</div>`
    : '';
  return `
    <label class="repaso-fila" data-id="${escapeHtml(pista.id)}" style="display:block;cursor:pointer">
      <div style="display:flex;align-items:center;gap:12px">
        <input type="checkbox" class="repaso-check" data-id="${escapeHtml(pista.id)}"${otraEdicion ? '' : ' checked'} aria-label="Dar like a ${escapeHtml(pista.name || '')}">
        <div style="flex:1;min-width:0">${renderTrackRow(pista)}</div>
      </div>
      ${extra}
    </label>`;
}

function pintarResultado(st) {
  const res = $('#repaso-resultado');
  const r = st.resultado;
  if (!res || !r) return;
  const saltadas = textoSaltadas(r.saltadas);
  const repetidas = textoRepetidas(r.saltadas.repetida);
  const nota = (txt, cls) => txt ? `<p class="${cls}" style="margin:4px 0 0;font-size:13px;${SECUNDARIO}">${escapeHtml(txt)}</p>` : '';
  let avisoLikes = '';
  if (r.filas.length && r.likesFallo) avisoLikes = nota(`No se ha podido leer la caché de me gusta, así que no se marca lo que ya tienes en otra edición: ${r.likesFallo.message || r.likesFallo}`, 'repaso-aviso-likes');
  else if (r.filas.length && r.likesVacios) avisoLikes = `<div style="margin-top:4px;font-size:13px">${avisoSinLikesHtml('no se marca lo que ya tienes en otra edición')}</div>`;

  res.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <p id="repaso-cabecera" style="margin:0;font-weight:600">${escapeHtml(textoCabecera(r.playlist.name, r.filas.length, r.total))}</p>
      ${nota(saltadas, 'repaso-saltadas')}
      ${nota(repetidas, 'repaso-repetidas')}
      ${avisoLikes}
      ${r.filas.length ? `
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
          <button class="btn btn-secondary btn-sm" id="repaso-todas">Marcar todas</button>
          <button class="btn btn-secondary btn-sm" id="repaso-ninguna">Ninguna</button>
          <button class="btn btn-secondary btn-sm" id="repaso-like-btn" disabled>Dar like</button>
        </div>` : ''}
    </div>
    ${r.filas.length ? `<div class="results-list" id="repaso-lista">${r.filas.map(fila).join('')}</div>` : ''}
  `;
  if (!r.filas.length) return;
  const marcar = (v) => { res.querySelectorAll('.repaso-check').forEach((c) => { c.checked = v; }); pintarBotonLike(st); };
  $('#repaso-todas').onclick = () => marcar(true);
  $('#repaso-ninguna').onclick = () => marcar(false);
  $('#repaso-lista').addEventListener('change', () => pintarBotonLike(st));
  $('#repaso-like-btn').onclick = () => darLike(st);
  pintarBotonLike(st);
}

const marcadas = () => [...document.querySelectorAll('#repaso-lista .repaso-check:checked')].map((c) => c.dataset.id);

function pintarBotonLike(st) {
  const btn = $('#repaso-like-btn');
  if (!btn) return;
  const n = marcadas().length;
  if (st.escribiendo) { btn.disabled = true; btn.textContent = 'Dando like…'; }
  else { btn.disabled = n === 0; btn.textContent = `Dar like a ${n.toLocaleString('es-ES')}`; }
  for (const id of ['#repaso-todas', '#repaso-ninguna']) { const b = $(id); if (b) b.disabled = !!st.escribiendo; }
}

// La forma de la caché de me gusta (`{ added_at, track }`, la pista adelgazada y CON su álbum: sin `album`, las vistas que agrupan
// por disco la verían huérfana).
function adelgazar(t) {
  const al = t.album || {};
  return {
    id: t.id,
    uri: t.uri || `spotify:track:${t.id}`,
    name: t.name,
    artists: (t.artists || []).map((a) => ({ id: a?.id || null, name: a?.name || '' })),
    album: { id: al.id || null, name: al.name || '', images: Array.isArray(al.images) ? al.images : [], release_date: al.release_date, album_type: al.album_type, total_tracks: al.total_tracks },
    duration_ms: t.duration_ms,
    track_number: t.track_number,
    explicit: t.explicit,
    is_playable: t.is_playable,
  };
}

async function darLike(st) {
  if (st.escribiendo || st.repasando || !st.resultado) return;
  const ids = new Set(marcadas());
  const pistas = st.resultado.filas.filter((f) => ids.has(f.pista.id)).map((f) => f.pista);
  const n = pistas.length;
  if (!n) return;
  const { ruta } = st;
  // Dos clics = una escritura: la bandera se pone en el mismo paso del clic, antes de la confirmación.
  st.escribiendo = true;
  pintarBotonLike(st);
  pintarControles(st);
  const soltar = () => { st.escribiendo = false; pintarBotonLike(st); pintarControles(st); };

  const ok = await confirmModal(
    n === 1 ? 'Dar like a 1 canción' : `Dar like a ${n.toLocaleString('es-ES')} canciones`,
    'Se añaden a tus me gusta de Spotify. No se cambia nada de la playlist.',
    'Dar like',
  );
  if (!ok) {
    st.escribiendo = false;
    if (ruta.vigente()) soltar();
    return;
  }

  const ahora = new Date().toISOString();
  try {
    await anadirLikes(pistas.map((t) => ({ added_at: ahora, track: adelgazar(t) })), { origen: '#repaso-likes' });
  } catch (e) {
    st.escribiendo = false;
    console.warn('[repaso] no se pudo dar like', e);
    if (!ruta.vigente()) return;
    showToast('No se pudo dar like: ' + (e?.message || e), 'error');
    soltar();
    return;
  }

  let verificado;
  try {
    verificado = await checkLibraryContains(pistas.map((t) => t.id));
  } catch (e) {
    st.escribiendo = false;
    console.warn('[repaso] no se pudo comprobar el like', e);
    if (!ruta.vigente()) return;
    showToast('No se ha podido comprobar si quedaron con like: ' + (e?.message || e), 'warning');
    soltar();
    return;
  }
  st.escribiendo = false;
  if (!ruta.vigente()) return;

  const quedaron = new Set(pistas.filter((t) => verificado.get(t.id) === true).map((t) => t.id));
  const faltanAun = n - quedaron.size;
  st.resultado.filas = st.resultado.filas.filter((f) => !quedaron.has(f.pista.id));
  if (st.resultado.filas.length === 0) {
    pintarResultado(st);
  } else {
    for (const id of quedaron) document.querySelector(`#repaso-lista .repaso-fila[data-id="${id}"]`)?.remove();
    const cab = $('#repaso-cabecera');
    if (cab) cab.textContent = textoCabecera(st.resultado.playlist.name, st.resultado.filas.length, st.resultado.total);
  }
  soltar();
  if (faltanAun === 0) {
    showToast(n === 1 ? '1 canción con like.' : `${n.toLocaleString('es-ES')} canciones con like.`, 'success');
  } else {
    showToast(`Spotify ha aceptado dar like a ${n.toLocaleString('es-ES')}, pero ${faltanAun.toLocaleString('es-ES')} todavía no ${faltanAun === 1 ? 'aparece' : 'aparecen'}. Vuelve a repasar en un rato.`, 'warning');
  }
}
