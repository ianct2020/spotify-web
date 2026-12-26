// W-Three helper: cruza tu historial con la playlist "w three" (mejores 3 tracks
// por álbum). Muestra qué álbumes ya tienen picks, cuántos, y cuáles te faltan.
// Ordenado por álbumes más escuchados primero para priorizar tu tiempo.

import { spotifyFetch, getAllPlaylistItems, getAllUserPlaylists, addTracksToPlaylist, removeTracksFromPlaylist, reorderPlaylistItems, getCachedPlaylistItems, updatePlaylistItemsCache, getBestAvailableLikes, removeLikedTracks, checkLibraryContains, anadirLikes } from '../api.js?v=405';
import { vigilarRuta } from '../util/vigencia-ruta.js?v=405';
import { patchPlaylistItems, buildCachedItem } from '../util/playlist-cache-patch.js?v=405';
import { loadHistoryStats, loadListenedAlbums, isOwner, ownerLockedMessage, falloDeLecturaDelHistorial, avisoHistorialIlegibleHtml } from './history-data.js?v=405';
import { escapeHtml, pageHeader, confirmModal } from '../ui/components.js?v=405';
import { showToast } from '../ui/toast.js?v=405';
import { wireHoverMarquee, hoverMarqueeSpan } from '../ui/hover-marquee.js?v=405';
import { openModal, closeById, closeModal } from '../ui/modal-stack.js?v=405';
import { getPreview } from '../api/preview-providers.js?v=405';
import { togglePreview, playingKey } from '../ui/preview-player.js?v=405';
import { openAlbumCard } from './album-card.js?v=405';
import { albumKey } from '../util/album-key.js?v=405';
import { resolveAlbumId } from '../util/album-resolver.js?v=405';
import { computeUpdatedPickPositions } from '../util/reorder-shifts.js?v=405';
import { createHiddenStore } from '../util/hidden-sync.js?v=405';
import { recuperarUriDeAlbumKey, REGLAS_VERSION } from '../util/hidden-recover.js?v=405';
import { mountBottom } from '../ui/bottom-layer.js?v=405';
import { coverUrl } from '../util/cover-size.js?v=405';
import { insercionPorPuntero, moverA, indicadorPara } from '../util/reorder-drop.js?v=405';
import { prefKey, migratePrefKey } from '../storage.js?v=405';
import { iconoPlay, iconoPausa, iconoPuntos, iconoOjo, iconoOjoTachado } from '../ui/icons.js?v=405';
import { pedirYCachear, SOLO_CON_CONTENIDO } from '../util/cache-solo-exitos.js?v=405';
import { indiceIdsDeAlbum, idLocalDelAlbum } from '../util/album-id-local.js?v=405';
import { openPlaylistPicker } from '../ui/playlist-picker.js?v=405';
import { getOwnPlaylists, addUrisToPlaylists, toastAddResult, listaNombres } from '../util/playlist-add.js?v=405';
import { borrarLikesVerificado } from '../util/borrado-verificado.js?v=405';

const LS_KEY_ID = 'wthree_playlist_id';
const LS_KEY_NAME = 'wthree_playlist_name';
const LS_KEY_HIDDEN = 'wthree_hidden_albums';

// ── Estado ──
let playlistId = null;
let playlistName = null;
let picksByAlbum = null;   // Map<key, {name, artist, img, picks:[{name,id,uri,pos}]}>
let albumsList = null;     // [{name, artist, img, min, plays, picks[]}] cross de historial vs playlist
let historyStats = null;
let listenedAlbums = null; // { years: [{ year, albums: [{name, artist, img, date}] }] }
let falloHistorialEscuchas = false;
// (v=353) `loadHistoryStats()` dio `null` porque su lectura FALLÓ (el registro de la tanda 109).
let falloHistorialStats = false;
let albumTracksCache = new Map(); // key → tracks fetched from Spotify
let selectedBucket = null; // null = all, o '0'/'1'/'2'/'3'/'4+'
let hiddenSet = null;      // store de álbumes marcados como "ya está, no me interesa"
let lastTrackDataUri = null;  // pista representativa del último álbum abierto en el modal
let hiddenSyncStarted = false;
let showingHidden = false; // vista invertida (mostrar SOLO los ocultos para restaurarlos)
// v=151: los álbumes sin NINGÚN like quedan fuera de la lista por defecto,
// detrás de un toggle. Son 638 de 2.497 (25,6 % — medido el 2026-08-22 con los
// likes exportados el 2026-07-17): demasiados para pedir 3 picks de cada uno,
// y demasiados para borrarlos sin más. Diez de ellos YA tienen picks, así que
// esconderlos del todo taparía trabajo hecho: por eso toggle y no borrado.
let showNoLikes = false;
let likesFilterStarted = false;

// ¿Este álbum no tiene NI UN like? Mientras el índice no esté cargado devuelve
// false para todo: la lista se ve entera y nunca se esconde nada por una carga
// a medias. Lo mismo si el índice llegó vacío (likes caídos).
function sinLikes(a) {
  const ak = likedIndex?.albumKeys;
  if (!ak || ak.size === 0) return false;
  return !ak.has(albumKey(a.name, a.artist));
}
// Snapshot de la última escritura exitosa desde este cliente. Sirve para que
// el segundo guardado sepa que las posiciones de picksByAlbum son confiables
// (nadie más editó entre medio), sin depender del cache de items que fue
// invalidado post-save. Sin esto, cada guardado forzaría un refetch de 18s.
let lastLocalSnapshot = null;

// ── Likes, para marcar con ♥ las pistas de la tracklist (v=127) ──────────────
//
// Elegir los 3 picks a ciegas era adivinar: ahora se ve de un vistazo cuáles ya
// están en "me gusta". Se indexa por id de track y también por nombre+artista
// normalizados, porque un like puede venir de otra edición del disco (deluxe,
// remaster) y ahí el id no coincide aunque sea la misma canción.
// `albumKeys` (v=151) es el conjunto de álbumes con AL MENOS UN like. Lo usa el
// filtro «sin likes» de la lista: si Ian no likeó ni una canción del disco, lo
// escuchó y no le gustó, y pedirle 3 picks no tiene sentido. Ver `sinLikes()`.
let likedIndex = null;      // { ids:Set, nameKeys:Set, albumKeys:Set } | null
let likedIndexPromise = null;

// Minúsculas y sin el agregado entre paréntesis o corchetes: «Tema (Live)» y
// «Tema» caen en la misma clave. Estaba escrito CUATRO veces en este archivo
// (paso 3 del plan de normalizadores)… pero no eran cuatro copias: eran DOS
// regex distintos, y el informe los daba por iguales.
//
//   el que quedó  → /\s*\(.*?\)|\s*\[.*?\]/   exige delimitadores que COINCIDEN
//   el que se fue → /\s*[([].*?[)\]]/           aceptaba «(Live]» y «[Live)»
//
// ⚠️ **El mezclado estaba MAL, y había un caso real en la biblioteca.** Como
// abre con `(` y puede cerrar con `]`, en «Body (Remix) [feat. ArrDee, E1 (3x3),
// ZT (3x3), Bugzy Malone, Buni, Fivio Foreign & Darkoo]» (Tion Wayne) el primer
// match se come desde el `(` de «(Remix)» hasta el `]` de «E1 (3x3]»… y la clave
// quedaba «body, zt, bugzy malone, buni, fivio foreign & darkoo]»: un corchete
// de cierre suelto incluido. O sea que el ♥ de ese tema NO se encendía aunque
// estuviera likeado. Es la misma familia que el corte de feat que se llevaba el
// «)» por delante (`util/track-match.js`, v=270).
//
// Desde v=272 `likeNameKey` usa el de delimitadores que coinciden, que lo deja
// en «body», y el mezclado se borró: era su único llamador. Cambiar esto CAMBIA
// una clave de ♥, así que fue con contrato escrito antes y la foto regenerada en
// un commit aparte. Lo que se paga: tres casos a mano de la foto con
// delimitadores a propósito desbalanceados («Tema (Live]») dejan de perder su
// cola. En el corpus real de 39.247 pares ese caso aparece UNA vez, y es
// justamente el de arriba, donde recortar era el error.
//
// ⚠️ `likeNameKey` no persiste NADA: alimenta el `Set` en memoria de
// `ensureLikedIndex()` y se consulta en el mismo render. `wthree.js` no escribe
// en IndexedDB (0 llamadas) y lo único que pone en localStorage es el id y el
// nombre de la playlist. Verificado antes de tocarlo.
const sinParentesis = (s) => (s || '').toLowerCase().replace(/\s*\(.*?\)|\s*\[.*?\]/g, '').trim();

function likeNameKey(name, artist) {
  const n = sinParentesis(name);
  const ar = (artist || '').toLowerCase().trim();
  return `${n}||${ar}`;
}

// (v=403, tanda 169) Una pista entró en me gusta por la letra L (`features/like-del-preview.js`). El índice queda viejo haya o no
// un modal abierto; el modal abierto (hay uno solo) la refleja como si la hubiera añadido su botón. Cerrado, no hace nada.
let reflejarLikeAnadido = null;
document.addEventListener('likeanadido', (e) => {
  const habia = likedIndex || likedIndexPromise;
  likedIndex = null;
  likedIndexPromise = null;
  if (reflejarLikeAnadido) {
    reflejarLikeAnadido([e.detail?.id]).catch(err => console.warn('[wthree] no pude reflejar el me gusta:', err));
  } else if (habia) {
    ensureLikedIndex();   // la vista lo pide una sola vez por sesión: en `null`, la lista saldría sin filtrar
  }
});

function ensureLikedIndex() {
  if (likedIndex) return Promise.resolve(likedIndex);
  if (likedIndexPromise) return likedIndexPromise;
  likedIndexPromise = (async () => {
    const ids = new Set();
    const nameKeys = new Set();
    const albumKeys = new Set();
    let albumIds = new Map();
    try {
      const { items } = await getBestAvailableLikes();
      // albumKey → id de Spotify: lo que evita `/search` al abrir un álbum sin
      // picks (ver util/album-id-local.js).
      albumIds = indiceIdsDeAlbum(items);
      for (const it of (items || [])) {
        const t = it?.track;
        if (!t) continue;
        if (t.id) ids.add(t.id);
        nameKeys.add(likeNameKey(t.name, t.artists?.[0]?.name));
        if (t.album?.name) albumKeys.add(albumKey(t.album.name, t.artists?.[0]?.name || ''));
      }
      console.info(`[wthree] índice de likes: ${ids.size} pistas · ${albumKeys.size} álbumes con al menos un like`);
    } catch (e) {
      console.warn('[wthree] no pude cargar likes para marcar la tracklist:', e.message);
    }
    // Un índice vacío NO se memoiza: si el caché de likes todavía no estaba, la
    // primera llamada dejaba el modal sin corazones para toda la sesión aunque
    // los likes llegaran un segundo después. Era el motivo real de que Ian no
    // los viera nunca.
    if (ids.size === 0) {
      likedIndexPromise = null;
      return { ids, nameKeys, albumKeys, albumIds };
    }
    likedIndex = { ids, nameKeys, albumKeys, albumIds };
    return likedIndex;
  })();
  return likedIndexPromise;
}

// «Sin preview» dicho con todas las letras (v=150): el «—» de antes se leía
// como un botón roto, no como una respuesta.
const SIN_PREVIEW_HTML = '<span class="sin-preview-txt">Sin preview</span>';
const HEART_SVG = '<svg viewBox="0 0 24 24" width="11" height="11" fill="currentColor" aria-hidden="true"><path d="M12 21s-7.5-4.6-9.5-9A5 5 0 0 1 12 6.5 5 5 0 0 1 21.5 12c-2 4.4-9.5 9-9.5 9z"/></svg>';

// Los álbumes ocultos se sincronizan por playlist privada. Como una playlist
// solo guarda pistas, de cada álbum oculto se guarda UNA pista representativa y
// al leer se reconstruye la clave desde el álbum de esa pista.
const hiddenStore = createHiddenStore({
  lsKey: LS_KEY_HIDDEN,
  playlistName: 'fonoteca · ocultos (álbumes)',
  label: 'wthree',
  keyOfTrack: (t) => {
    const albumName = t?.album?.name;
    if (!albumName) return null;
    return albumKey(albumName, t.artists?.[0]?.name || '');
  },
  // La clave es un álbum normalizado, así que la uri NO se puede deducir de
  // ella: se busca y se confirma recalculando la clave (v=205).
  recoverUri: recuperarUriDeAlbumKey,
  reglasRecuperador: REGLAS_VERSION,
});

function loadHidden() {
  hiddenSet = hiddenStore;
}
function toggleHidden(key, uri) {
  if (!hiddenSet) loadHidden();
  hiddenStore.toggle(key, uri);
}


// Cuando el preview global cambia, resetear los ▶/⏸ de la tracklist abierta.
// Los que corresponden al key sonando quedan como ⏸, el resto vuelve a ▶.
//
// ⚠️ `.wt-play-btn` es la clase de ESTE módulo y de ninguno más. Hasta v=218 la
// ficha de álbum (`features/album-card.js`) la llevaba puesta para heredar el
// look del botón, así que este bucle le pisaba el icono: sus claves son
// `alb:${id}`, nunca matchean el `wt:${id}` de acá, y cada evento del <audio>
// le devolvía el ▶ a una pista que seguía sonando. Desde v=219 la ficha tiene
// su propia clase y su propio listener, y el look se comparte en `main.css`.
// Si algún día otro módulo quiere este botón, que copie el CSS, no la clase.
document.addEventListener('previewchange', (e) => {
  const key = e.detail?.key || '';
  document.querySelectorAll('.wt-play-btn').forEach(btn => {
    if (btn.disabled) return;
    btn.innerHTML = (key === `wt:${btn.dataset.playId}`) ? iconoPausa(12) : iconoPlay(12);
  });
});

export async function render(container) {
  migratePrefKey(LS_KEY_ID);
  migratePrefKey(LS_KEY_NAME);
  playlistId = localStorage.getItem(prefKey(LS_KEY_ID));
  playlistName = localStorage.getItem(prefKey(LS_KEY_NAME));

  container.innerHTML = `
    ${pageHeader({ title: 'W-Three helper' })}
    <div id="wthree-content"><div class="empty-state"><div class="spinner spinner-lg"></div></div></div>
  `;

  const content = document.getElementById('wthree-content');
  // Ver util/vigencia-ruta.js: 86 renders huérfanos en la prueba de zapeo.
  const ruta = vigilarRuta();

  // (T171) Quien importó su ZIP la abre con lo suyo. Al dueño se le abre siempre, y por eso se pregunta primero quién es: con los
  // datos primero, una lectura caída le pedía `history-stats.json` dos veces.
  const entra = (await isOwner()) || !!(await loadHistoryStats());
  if (!ruta.vigente()) return;
  if (!entra) {
    content.innerHTML = ownerLockedMessage('W-Three helper');
    return;
  }

  if (!playlistId) {
    await showSetup(content, ruta);
  } else {
    await loadAndRender(content, ruta);
  }
}

async function showSetup(content, ruta = vigilarRuta()) {
  content.innerHTML = `
    <div class="card"><div class="empty-state"><div class="spinner"></div><div style="margin-top:10px">Buscando tus playlists…</div></div></div>
  `;
  let playlists = [];
  try {
    playlists = await getAllUserPlaylists();
  } catch (e) {
    if (!ruta.vigente()) return;
    content.innerHTML = `<div class="card"><p style="color:var(--color-error)">No pude cargar tus playlists: ${escapeHtml(e.message)}</p></div>`;
    return;
  }
  if (!ruta.vigente()) return;

  const guessRe = /(^|[^a-z])(w[\s\-_]*three|w3|wthree)([^a-z]|$)/i;
  const guessed = playlists.filter(p => guessRe.test(p.name)).sort((a, b) => (b.tracks?.total || 0) - (a.tracks?.total || 0));

  content.innerHTML = `
    <div class="card">
      <h3 style="margin:0 0 6px;font-size:16px">Elige tu playlist "w three"</h3>
      <p style="color:var(--color-text-muted);font-size:13px;margin:0 0 14px">La que usas para juntar las mejores 3 canciones de cada álbum. Se guarda local — puedes cambiarla después.</p>
      ${guessed.length ? '' : `<p data-wthree-que-es style="color:var(--color-text-secondary);font-size:13px;margin:0 0 14px">Es una lista con tus tres canciones preferidas de cada álbum. Si no tienes una, créala vacía en Spotify y vuelve.</p>`}
      ${guessed.length ? `
        <div style="font-size:11px;color:var(--color-text-muted);text-transform:uppercase;letter-spacing:0.06em;margin-bottom:8px">Sugerencias</div>
        <div class="wthree-choice-list">
          ${guessed.slice(0, 4).map(p => `
            <button class="wthree-choice" data-id="${p.id}" data-name="${escapeHtml(p.name)}">
              <div class="wthree-choice-name">${escapeHtml(p.name)}</div>
              <div class="wthree-choice-meta">${p.owner?.display_name || 'tú'}${p.public === false ? ' · privada' : ''}${p.collaborative ? ' · colaborativa' : ''}</div>
            </button>
          `).join('')}
        </div>
        <div style="border-top:1px solid var(--color-border);margin:14px 0"></div>
      ` : ''}
      <details>
        <summary style="cursor:pointer;font-size:13px;color:var(--color-text-secondary);margin-bottom:10px">Ver todas mis playlists (${playlists.length})</summary>
        <div class="wthree-choice-list" style="max-height:300px;overflow-y:auto">
          ${playlists.map(p => `
            <button class="wthree-choice" data-id="${p.id}" data-name="${escapeHtml(p.name)}">
              <div class="wthree-choice-name">${escapeHtml(p.name)}</div>
              <div class="wthree-choice-meta">${p.owner?.display_name || 'tú'}${p.public === false ? ' · privada' : ''}${p.collaborative ? ' · colaborativa' : ''}</div>
            </button>
          `).join('')}
        </div>
      </details>
    </div>
  `;

  content.querySelectorAll('.wthree-choice').forEach(btn => {
    btn.onclick = () => {
      playlistId = btn.dataset.id;
      playlistName = btn.dataset.name;
      localStorage.setItem(prefKey(LS_KEY_ID), playlistId);
      localStorage.setItem(prefKey(LS_KEY_NAME), playlistName);
      loadAndRender(content);
    };
  });
}

async function loadAndRender(content, ruta = vigilarRuta()) {
  content.innerHTML = `<div class="card"><div class="empty-state"><div class="spinner"></div><div style="margin-top:10px">Cargando "${escapeHtml(playlistName || 'playlist')}" y tu historial…</div></div></div>`;

  try {
    let falloListened = false;
    const [items, stats, listened] = await Promise.all([
      getAllPlaylistItems(playlistId),
      loadHistoryStats(),
      loadListenedAlbums({ tirarSiFalla: true }).catch(e => {
        console.warn('[wthree] no pude leer los álbumes escuchados:', e);
        falloListened = true;
        return null;
      }),
    ]);
    // Una playlist grande son ~93 requests: de sobra para irse de la vista.
    if (!ruta.vigente()) return;
    historyStats = stats;
    listenedAlbums = listened;
    falloHistorialEscuchas = falloListened;
    falloHistorialStats = !stats && !!falloDeLecturaDelHistorial('stats');
    buildAlbumIndex(items);
    crossWithHistory(stats, listened);
    renderBuckets(content);
  } catch (e) {
    if (!ruta.vigente()) return;
    content.innerHTML = `<div class="card"><p style="color:var(--color-error)">Error: ${escapeHtml(e.message)}</p><button class="btn btn-secondary btn-sm" id="wthree-reset" style="margin-top:8px">Elegir otra playlist</button></div>`;
    document.getElementById('wthree-reset')?.addEventListener('click', reset);
  }
}

function reset() {
  localStorage.removeItem(prefKey(LS_KEY_ID));
  localStorage.removeItem(prefKey(LS_KEY_NAME));
  playlistId = null;
  playlistName = null;
  const content = document.getElementById('wthree-content');
  if (content) showSetup(content);
}

function buildAlbumIndex(items) {
  picksByAlbum = new Map();
  items.forEach((it, i) => {
    const t = it.item || it.track;
    if (!t || !t.album) return;
    const artistName = t.artists?.[0]?.name || '';
    const key = albumKey(t.album.name, artistName);
    if (!picksByAlbum.has(key)) {
      picksByAlbum.set(key, {
        name: t.album.name,
        artist: artistName,
        img: coverUrl(t.album.images, 'grande') || '',
        albumId: t.album.id,
        picks: [],
      });
    }
    // pos = índice 0-based en la playlist. Sirve para insertar la nueva
    // canción del mismo álbum en (maxPos + 1), no al final.
    picksByAlbum.get(key).picks.push({ name: t.name, id: t.id, uri: t.uri, pos: i });
  });
}

function crossWithHistory(stats, listened) {
  const albums = [];
  const seen = new Set();

  // 1. Álbumes del top historial (con minutos + plays)
  for (const a of (stats?.top_albums_all_time || [])) {
    const key = albumKey(a.name, a.artist);
    seen.add(key);
    const info = picksByAlbum.get(key);
    albums.push({
      name: a.name,
      artist: a.artist,
      img: a.img,
      min: a.min || 0,
      plays: a.plays || 0,
      picks: info ? info.picks : [],
      albumId: info?.albumId,
      source: 'history',
    });
  }

  // 2. Álbumes escuchados detectados (listened_albums) que no estén en el top
  //    (te dan una lista más amplia — no solo los más escuchados)
  if (listened?.years) {
    for (const y of listened.years) {
      for (const a of (y.albums || [])) {
        const key = albumKey(a.name, a.artist);
        if (seen.has(key)) continue;
        seen.add(key);
        const info = picksByAlbum.get(key);
        albums.push({
          name: a.name,
          artist: a.artist,
          img: a.img || info?.img,
          min: 0,
          plays: 0,
          detectedIn: y.year,
          picks: info ? info.picks : [],
          albumId: info?.albumId,
          source: 'listened',
        });
      }
    }
  }

  // 3. Álbumes que solo están en la playlist (ni en top ni en listened)
  for (const [key, info] of picksByAlbum) {
    if (seen.has(key)) continue;
    albums.push({
      name: info.name,
      artist: info.artist,
      img: info.img,
      min: 0,
      plays: 0,
      picks: info.picks,
      albumId: info.albumId,
      source: 'playlist',
    });
  }

  // Ordenar: primero picks ASC (menos picks = más prioridad),
  // luego minutos DESC, luego año detectado DESC (más reciente primero)
  albums.sort((a, b) =>
    a.picks.length - b.picks.length
    || b.min - a.min
    || (b.detectedIn || 0) - (a.detectedIn || 0)
  );
  albumsList = albums;
}

function renderBuckets(content) {
  if (!hiddenSet) loadHidden();
  // Trae los ocultos de la playlist privada y repinta cuando llegan. No bloquea.
  // Un solo intento por sesión: si falla, `synced` queda en false y sin esta
  // bandera el .then() volvería a llamarse en bucle.
  if (!hiddenSyncStarted) {
    hiddenSyncStarted = true;
    hiddenStore.ready().then(() => {
      const content = document.getElementById('wthree-content');
      if (content) renderBuckets(content);
    });
  }

  // El índice de likes llega asincrónico igual que los ocultos: se pide una vez
  // y se repinta cuando está. Hasta que llegue, `sinLikes()` da false para todo
  // y la lista se ve entera — nunca al revés (esconder 638 álbumes porque los
  // likes todavía no cargaron sería el peor fallo posible de esta vista).
  // Un solo intento por sesión, con bandera: sin ella, si los likes fallan
  // `likedIndex` queda en null, el .then() vuelve a llamar a renderBuckets y
  // esto se convierte en un bucle infinito (el mismo motivo por el que
  // `hiddenSyncStarted` existe unas líneas más arriba).
  if (!likesFilterStarted) {
    likesFilterStarted = true;
    ensureLikedIndex().then(() => {
      const content = document.getElementById('wthree-content');
      if (content) renderBuckets(content);
    });
  }

  // "Ocultos" NO cuentan en los buckets normales — desaparecen de la vista y
  // de los contadores. En la vista invertida (showingHidden) mostramos SOLO
  // esos, con el botón invertido para restaurarlos.
  const noOcultos = showingHidden
    ? albumsList.filter(a => hiddenSet.has(albumKey(a.name, a.artist)))
    : albumsList.filter(a => !hiddenSet.has(albumKey(a.name, a.artist)));

  // Los «sin ningún like» salen de la lista y de TODOS los contadores de
  // buckets, igual que los ocultos. El toggle los vuelve a meter. En la vista
  // de ocultos no se filtra: ahí se va a restaurar cosas puntuales y esconder
  // más todavía sería desorientador.
  const sinLikesCount = showingHidden ? 0 : noOcultos.filter(sinLikes).length;
  const visible = (showingHidden || showNoLikes)
    ? noOcultos
    : noOcultos.filter(a => !sinLikes(a));

  const buckets = { '0': [], '1': [], '2': [], '3': [], '4+': [] };
  for (const a of visible) {
    const n = a.picks.length;
    if (n === 0) buckets['0'].push(a);
    else if (n === 1) buckets['1'].push(a);
    else if (n === 2) buckets['2'].push(a);
    else if (n === 3) buckets['3'].push(a);
    else buckets['4+'].push(a);
  }

  // Meta info: fuentes de datos (sobre el conjunto visible)
  const historyCount = visible.filter(a => a.source === 'history').length;
  const listenedCount = visible.filter(a => a.source === 'listened').length;
  const hiddenCount = hiddenSet.size;
  // (v=355) Con `history-stats.json` sin leer (la anotación de la tanda 109), no hay tiempo escuchado: el orden cae
  // a los años de los escuchados y a la playlist, así que el título no nombra criterio, y el pie no dice «0 álbumes
  // del top historial» (no es un cero, es que no se pudo leer). Los escuchados salen de su propio JSON y la playlist,
  // de Spotify: esos números sí quedan. Sin la anotación, los dos textos de siempre.
  const tituloSinPicks = falloHistorialStats ? '🔴 Sin picks' : '🔴 Sin picks — priorizados por tiempo escuchado';
  const pieFuentes = falloHistorialStats
    ? `${listenedCount ? `${listenedCount} detectados en tu historial de escucha · ` : ''}${picksByAlbum.size} álbumes en la playlist`
    : `${historyCount} álbumes del top historial${listenedCount ? ` · ${listenedCount} más detectados en tu historial de escucha` : ''} · ${picksByAlbum.size} álbumes en la playlist`;

  const isSel = (k) => selectedBucket === k;
  const bucketDef = [
    { key: '0', label: '🔴 sin picks', cls: 'wthree-stat-danger', count: buckets['0'].length },
    { key: '1', label: '🟠 con 1', cls: '', count: buckets['1'].length },
    { key: '2', label: '🟡 con 2', cls: '', count: buckets['2'].length },
    { key: '3', label: '✅ completos', cls: 'wthree-stat-ok', count: buckets['3'].length },
    { key: '4+', label: '⚠️ más de 3', cls: 'wthree-stat-warn', count: buckets['4+'].length },
  ];

  const hiddenToggle = (hiddenCount > 0 && !showingHidden)
    ? `<button class="btn btn-secondary btn-sm" id="wthree-show-hidden" title="Ver los que ocultaste">👁️‍🗨️ Ocultos (${hiddenCount})</button>`
    : '';

  const noLikesToggle = (!showingHidden && (sinLikesCount > 0 || showNoLikes))
    ? `<button class="btn btn-secondary btn-sm ${showNoLikes ? 'is-on' : ''}" id="wthree-toggle-nolikes" aria-pressed="${showNoLikes}"
         title="Álbumes de los que no tienes ninguna canción en tus me gusta: los escuchaste y no te gustaron">
         ${showNoLikes ? 'Ocultar los que no tienen likes' : `Mostrar los que no tienen likes (${sinLikesCount})`}
       </button>`
    : '';

  content.innerHTML = `
    <div class="wthree-header">
      <div class="wthree-header-name">
        <div class="wthree-header-label">Playlist activa</div>
        <div class="wthree-header-title">${escapeHtml(playlistName || 'w three')}</div>
      </div>
      <div style="display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end">
        ${noLikesToggle}
        ${hiddenToggle}
        <button class="btn btn-secondary btn-sm" id="wthree-change">Cambiar</button>
      </div>
    </div>

    ${falloHistorialStats ? avisoHistorialIlegibleHtml('margin:0 0 10px') : ''}${falloHistorialEscuchas ? '<p style="color: var(--color-text-secondary)">No se han podido leer tus álbumes escuchados: la vista sigue sin ellos.</p>' : ''}

    ${showingHidden ? `
      <div class="wthree-filter-active">
        <span class="wthree-filter-texto">Mostrando <strong>solo los ocultos</strong> (${hiddenCount})</span>
        <button class="wthree-clear-filter" id="wthree-back-to-all">✕ Volver a la lista</button>
      </div>
    ` : ''}

    <div class="wthree-summary">
      ${bucketDef.map(b => `
        <button class="wthree-stat ${b.cls} ${isSel(b.key) ? 'wthree-stat-active' : ''}" data-bucket="${b.key}">
          <div class="wthree-stat-v">${b.count}</div>
          <div class="wthree-stat-l">${b.label}</div>
        </button>
      `).join('')}
    </div>

    ${selectedBucket ? `
      <div class="wthree-filter-active">
        <span class="wthree-filter-texto">Mostrando solo: <strong>${bucketDef.find(b => b.key === selectedBucket)?.label}</strong></span>
        <button class="wthree-clear-filter" id="wthree-clear-filter">✕ Ver todos</button>
      </div>
    ` : ''}

    ${!selectedBucket || selectedBucket === '0' ? renderBucket(tituloSinPicks, buckets['0'], 'danger', selectedBucket === '0' ? 999 : 20, '0') : ''}
    ${!selectedBucket || selectedBucket === '1' ? renderBucket('🟠 Con 1 pick — completar', buckets['1'], '', selectedBucket === '1' ? 999 : 15, '1') : ''}
    ${!selectedBucket || selectedBucket === '2' ? renderBucket('🟡 Con 2 picks — falta uno', buckets['2'], '', selectedBucket === '2' ? 999 : 15, '2') : ''}
    ${!selectedBucket || selectedBucket === '3' ? renderBucket('✅ Ya con 3', buckets['3'], 'ok', selectedBucket === '3' ? 999 : 10, '3') : ''}
    ${buckets['4+'].length && (!selectedBucket || selectedBucket === '4+') ? renderBucket('⚠️ Más de 3 picks — sacar alguno?', buckets['4+'], 'warn', selectedBucket === '4+' ? 999 : 10, '4+') : ''}

    <div style="font-size:11px;color:var(--color-text-muted);margin-top:14px;text-align:center">
      ${pieFuentes}${hiddenCount && !showingHidden ? ` · ${hiddenCount} oculto${hiddenCount === 1 ? '' : 's'}` : ''}${sinLikesCount && !showNoLikes ? ` · ${sinLikesCount} sin ningún like, fuera de la lista` : ''}
    </div>
  `;

  document.getElementById('wthree-change')?.addEventListener('click', reset);
  document.getElementById('wthree-clear-filter')?.addEventListener('click', () => {
    selectedBucket = null;
    renderBuckets(content);
  });
  document.getElementById('wthree-toggle-nolikes')?.addEventListener('click', () => {
    showNoLikes = !showNoLikes;
    selectedBucket = null;
    renderBuckets(content);
  });
  document.getElementById('wthree-show-hidden')?.addEventListener('click', () => {
    showingHidden = true;
    selectedBucket = null;
    renderBuckets(content);
  });
  document.getElementById('wthree-back-to-all')?.addEventListener('click', () => {
    showingHidden = false;
    selectedBucket = null;
    renderBuckets(content);
  });
  content.querySelectorAll('[data-bucket]').forEach(btn => {
    btn.onclick = () => {
      selectedBucket = selectedBucket === btn.dataset.bucket ? null : btn.dataset.bucket;
      renderBuckets(content);
      // Scroll al primer bucket después del cambio
      if (selectedBucket) content.querySelector('.wthree-bucket')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  });
  wireAlbumClicks(content);
  // La marquesina se mide en el hover de cada fila, no acá: ver
  // `ui/hover-marquee.js`. Medir `scrollWidth` sobre cientos de filas × 2
  // líneas al pintar es justo lo que esta vista no puede pagar.
  wireHoverMarquee(content, '.wthree-album-row');
}

function renderBucket(title, albums, kind, limit, bucketKey) {
  if (!albums.length) return '';
  const items = albums.slice(0, limit);
  const rest = albums.length - items.length;
  return `
    <div class="card wthree-bucket wthree-bucket-${kind}">
      <div class="wthree-bucket-head">
        <h3>${title}</h3>
        <span class="wthree-bucket-count">${albums.length}</span>
      </div>
      <div class="wthree-album-list">
        ${items.map((a, i) => renderAlbumRow(a, kind)).join('')}
      </div>
      ${rest > 0 ? `<button class="wthree-ver-mas" data-more-bucket="${bucketKey}">Ver ${rest} más</button>` : ''}
    </div>
  `;
}

function renderAlbumRow(a, kind) {
  const key = albumKey(a.name, a.artist);
  const isHidden = hiddenSet && hiddenSet.has(key);
  const badge = a.picks.length === 0
    ? `<span class="wthree-pill wthree-pill-danger">0 / 3</span>`
    : a.picks.length === 3
      ? `<span class="wthree-pill wthree-pill-ok">✓ 3 / 3</span>`
      : a.picks.length > 3
        ? `<span class="wthree-pill wthree-pill-warn">${a.picks.length} / 3</span>`
        : `<span class="wthree-pill">${a.picks.length} / 3</span>`;

  // Ojo tachado = ocultar; ojo normal = mostrar de vuelta (en la vista invertida).
  // La pista representativa que va a la playlist de ocultos. Los álbumes sin
  // ningún pick todavía no tienen ninguna: esos quedan ocultos solo en local
  // hasta que se los abra en el modal, donde sí hay tracklist.
  const hideUri = a.picks?.[0]?.uri || '';
  // La fila tiene DOS líneas: nombre, y artista + tiempo + plays juntos. Hasta
  // v=214 el tiempo iba en un tercer renglón propio (`.wthree-album-meta`); con
  // cinco columnas y la tapa a 18px no hay alto para un tercero.
  //
  // v=266: las filas débiles (sin minutos ni plays) llevaban «escuchado en 2026 ·
  // fuera del top 1000», que es casi todo lo que se corta por la derecha (48 de las
  // 60 primeras) y mientras se clasifica no aporta: lo que se lee es artista y
  // álbum. En el renglón queda solo el año; el texto entero va al `title` de la fila.
  const detalleDebil = a.detectedIn
    ? `escuchado en ${a.detectedIn} · fuera del top 1000`
    : 'fuera del top / de la playlist';
  const meta = a.min > 0
    ? `${fmtMinutesShort(a.min)} · ${a.plays}`
    : (a.detectedIn ? escapeHtml(a.detectedIn) : detalleDebil);
  const tituloFila = a.min > 0 ? '' : ` title="${escapeHtml(`${a.artist} · ${detalleDebil}`)}"`;

  const hideBtn = `<button class="wthree-hide-btn" data-hide-key="${escapeHtml(key)}" data-hide-uri="${escapeHtml(hideUri)}" title="${isHidden ? 'Restaurar en la lista' : 'Ocultar este álbum'}" aria-label="${isHidden ? 'Restaurar' : 'Ocultar'}">${isHidden ? iconoOjo(16) : iconoOjoTachado(16)}</button>`;

  return `
    <div class="wthree-album-row" data-album-key="${escapeHtml(key)}"${tituloFila}>
      ${a.img
        ? `<img src="${a.img}" alt="" class="wthree-album-cover" loading="lazy">`
        : `<div class="wthree-album-cover wthree-album-cover-empty">♪</div>`}
      <div class="wthree-album-info">
        <div class="wthree-album-name">${hoverMarqueeSpan(escapeHtml(a.name))}</div>
        <div class="wthree-album-artist${a.min > 0 ? '' : ' is-weak'}">${hoverMarqueeSpan(escapeHtml(a.artist) + ' · ' + meta)}</div>
      </div>
      ${badge}
      ${hideBtn}
    </div>
  `;
}

// Formato del boceto elegido: `20h47`, sin espacio ni la `m`. La columna deja
// ~164 px de texto (medido en la app, 1366×768, DPR 1) y el subtítulo va a
// 10 px desde v=265, así que cada carácter cuenta; al lado del número de plays
// la «h» ya dice qué es cada mitad.
function fmtMinutesShort(min) {
  if (min >= 60) return `${Math.floor(min / 60)}h${Math.round(min % 60)}`;
  return `${Math.round(min)}m`;
}

function wireAlbumClicks(root) {
  root.querySelectorAll('.wthree-album-row').forEach(el => {
    el.onclick = () => {
      const key = el.dataset.albumKey;
      const a = albumsList.find(x => albumKey(x.name, x.artist) === key);
      if (a) openAlbumModal(a);
    };
  });
  // Botón "ocultar / restaurar" por fila — stopPropagation para no abrir el modal.
  root.querySelectorAll('.wthree-hide-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const key = btn.dataset.hideKey;
      const wasHidden = hiddenSet.has(key);
      toggleHidden(key, btn.dataset.hideUri || null);
      // Si estábamos en la vista invertida y ya no quedan ocultos, volvemos a la
      // vista normal para no dejar al usuario mirando una lista vacía.
      if (showingHidden && hiddenSet.size === 0) showingHidden = false;
      showToast(wasHidden ? 'Álbum restaurado en la lista' : 'Álbum ocultado', 'info');
      renderBuckets(root);
    });
  });
  // "Ver N más" — el mismo mecanismo que los chips de arriba: seleccionar ESE
  // bucket muestra sus 999 (todos) en vez del recorte de la vista con todos
  // juntos. No hace falta paginar de verdad: `renderBucket` ya sabe mostrar el
  // bucket entero cuando `selectedBucket` coincide con su clave.
  root.querySelectorAll('[data-more-bucket]').forEach(btn => {
    btn.onclick = () => {
      selectedBucket = btn.dataset.moreBucket;
      renderBuckets(root);
      root.querySelector('.wthree-bucket')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
  });
}

// ── Modal por álbum: lista tracks del álbum con picks marcados y sugerencias ──

async function openAlbumModal(a) {
  const modalId = 'wthree-album-modal';
  closeById(modalId);

  // Estructura v=114: modal ancho (760px) ≤85vh con 3 zonas verticales:
  // 1. Header full-width (chip w-three · álbum + tapa chica + nombre/artista + meta).
  // 2. Body en 2 columnas grid:
  //    · IZQUIERDA: tracklist con scroll interno. El botón «Añadir los N
  //      sugeridos» se sacó en v=170: con que la meta diga cuántos hay alcanza,
  //      y sus ~40 px eran justo los que le faltaban a la tracklist para meter
  //      20 pistas sin scroll en 1366×768 cuando el álbum tenía sugerencias.
  //      Los sugeridos se siguen viendo: van con fondo violeta
  //      (.wthree-track-suggested) y se marcan con su propio checkbox.
  //    · DERECHA: panel de orden con scroll interno.
  //    Debajo de 900px se apilan.
  // 3. Footer full-width con "Guardar cambios" — cruza las 2 columnas.
  // El .wt-modal en sí NUNCA se scrollea — todo el scroll vive DENTRO de cada
  // columna. El panel de orden queda visible SIN scrollear el modal.
  const coverImg = a.img
    ? `<img src="${a.img}" alt="" class="wt-cover">`
    : `<div class="wt-cover wt-cover-empty">♪</div>`;

  const overlay = openModal({
    id: modalId,
    onClose: () => { reflejarLikeAnadido = null; },
    html: `
    <div class="modal wt-modal">
      <div class="wt-head">
        <div class="wt-head-top">
          <div class="card-modal-eyebrow">W-Three · álbum</div>
          <div style="display:flex;gap:6px;align-items:center">
            <button class="btn btn-secondary btn-sm" id="wt-hide-album" title="Ocultar este álbum de la lista" aria-label="Ocultar álbum">
              ${iconoOjoTachado(14)}
            </button>
            <button class="btn btn-secondary btn-sm card-modal-close" data-close-modal>✕</button>
          </div>
        </div>
        <div class="wt-head-body">
          <button class="wt-cover-btn" id="wt-open-album" type="button" title="Ver ficha del álbum">${coverImg}</button>
          <div class="wt-head-info">
            <button class="wt-title-btn" id="wt-open-album-name" type="button">${escapeHtml(a.name)}</button>
            <div class="wt-artist">${escapeHtml(a.artist)}</div>
            <div class="wt-meta" id="wt-meta">Cargando…</div>
          </div>
        </div>
      </div>
      <div class="wt-body" id="wt-body">
        <div style="text-align:center;padding:24px;grid-column:1/-1"><div class="spinner"></div></div>
      </div>
      <div class="wt-footer">
        <button class="btn btn-danger" id="wt-unlike" hidden></button>
        <button class="btn btn-secondary" id="wt-like" hidden></button>
        <button class="btn btn-primary" id="wt-save" disabled>Cargando…</button>
      </div>
    </div>
  `,
  });

  // C1: clic en tapa o nombre del álbum → ficha de álbum APILADA encima.
  // El `albumId` se pasa cuando lo tenemos (v=219): cuando el álbum tiene picks
  // en la playlist, `a.albumId` está a mano acá y no se estaba mandando, así que
  // la ficha se comía una búsqueda entera de `/search` para averiguar un id que
  // el llamador ya sabía. Es gratis y ahorra ~600-780 ms por apertura.
  const openAlbumFicha = () => openAlbumCard({
    name: a.name, artist: a.artist, img: a.img, albumId: a.albumId || null,
    plays: a.plays || 0, min: a.min || 0,
  });
  overlay.querySelector('#wt-open-album').onclick = openAlbumFicha;
  overlay.querySelector('#wt-open-album-name').onclick = openAlbumFicha;

  overlay.querySelector('#wt-hide-album').onclick = () => {
    const key = albumKey(a.name, a.artist);
    const wasHidden = hiddenSet.has(key);
    // Acá sí hay tracklist cargada: sirve cualquier pista del álbum como
    // representante en la playlist de ocultos.
    toggleHidden(key, a.picks?.[0]?.uri || lastTrackDataUri || null);
    if (showingHidden && hiddenSet.size === 0) showingHidden = false;
    showToast(wasHidden ? 'Álbum restaurado en la lista' : 'Álbum ocultado', 'info');
    closeById(modalId);
    const content = document.getElementById('wthree-content');
    if (content) renderBuckets(content);
  };

  const body = overlay.querySelector('#wt-body');
  const saveBtn = overlay.querySelector('#wt-save');
  const metaEl = overlay.querySelector('#wt-meta');

  const { tracks, motivo } = await fetchAlbumTracks(a);
  if (!tracks.length) {
    metaEl.textContent = `${a.picks.length} en w-three`;
    // El motivo va EN PANTALLA, con el error crudo: la extensión de Chrome no
    // captura `console.warn` y un «no pude» a secas no se puede diagnosticar.
    body.innerHTML = `<p style="color:var(--color-text-muted);text-align:center;padding:16px;grid-column:1/-1">No pude cargar las pistas del álbum: ${escapeHtml(motivo || 'sin motivo')}. Ya está: ${a.picks.length} pick${a.picks.length === 1 ? '' : 's'}.</p>`;
    saveBtn.textContent = 'Cerrar';
    saveBtn.disabled = false;
    saveBtn.onclick = () => closeById(modalId);
    return;
  }

  // Cruzar con historial: cuántas plays de cada track (aproximado — de top_tracks_all_time)
  const playsByTrackName = new Map();
  for (const t of (historyStats?.top_tracks_all_time || [])) {
    if ((t.artist || '').toLowerCase() === (a.artist || '').toLowerCase()) {
      const norm = sinParentesis(t.name);
      playsByTrackName.set(norm, (playsByTrackName.get(norm) || 0) + (t.plays || 0));
    }
  }
  for (const y of (historyStats?.years || [])) {
    for (const t of (y.top_tracks || [])) {
      if ((t.artist || '').toLowerCase() !== (a.artist || '').toLowerCase()) continue;
      const norm = sinParentesis(t.name);
      if (!playsByTrackName.has(norm)) playsByTrackName.set(norm, t.plays || 0);
    }
  }

  // Los likes ya suelen estar en caché (IDB); si no, esto no bloquea el modal
  // más de lo que ya tardó el fetch del álbum.
  const liked = await ensureLikedIndex();

  // Primera pista del álbum: la usa el botón "ocultar" del modal como
  // representante en la playlist de ocultos cuando el álbum no tiene picks.
  lastTrackDataUri = tracks.find(t => t?.uri)?.uri || null;

  const pickIds = new Set(a.picks.map(p => p.id));
  const trackData = tracks.map(t => {
    const norm = sinParentesis(t.name);
    return {
      id: t.id,
      uri: t.uri,
      name: t.name,
      plays: playsByTrackName.get(norm) || 0,
      picked: pickIds.has(t.id),
      liked: liked.ids.has(t.id) || liked.nameKeys.has(likeNameKey(t.name, t.artists?.[0]?.name || a.artist)),
      // Solo ESTE id se puede quitar de me gusta. El ♥ de arriba también se
      // enciende cuando lo likeado es otra versión del tema (cruce por nombre),
      // y borrar este id ahí no borraría nada: el DELETE pasa, la verificación
      // dice «no está» y el like de verdad sigue en la cuenta.
      likedById: liked.ids.has(t.id),
      artists: (t.artists || []).map(x => x?.name).filter(Boolean),
    };
  });
  const likedCount = trackData.filter(t => t.liked).length;

  const missingSlots = Math.max(0, 3 - a.picks.length);
  const suggestions = trackData
    .filter(t => !t.picked && t.plays > 0)
    .sort((x, y) => y.plays - x.plays)
    .slice(0, missingSlots)
    .map(t => t.id);
  const suggestedSet = new Set(suggestions);

  const origOrder = [...a.picks].sort((x, y) => (x.pos ?? 0) - (y.pos ?? 0));
  let orderedPicks = origOrder.map(p => ({ id: p.id, uri: p.uri, name: p.name }));

  metaEl.textContent = `${tracks.length} pista${tracks.length === 1 ? '' : 's'} · ${a.picks.length} en w-three${likedCount ? ` · ♥ ${likedCount} en me gusta` : ''}${suggestions.length ? ` · 💡 ${suggestions.length} sugerido${suggestions.length === 1 ? '' : 's'}` : ''}`;

  // Tracklist en 2 columnas cuando hay ≥6 pistas (con <6 no vale la pena).
  // grid-auto-flow: column necesita saber cuántas filas por columna → ceil(N/2).
  const useCols = trackData.length >= 6;
  const rowsPerCol = Math.ceil(trackData.length / 2);
  body.innerHTML = `
    <div class="wt-col wt-col-left">
      <div class="wt-section-title">Pistas del álbum</div>
      <div class="wthree-tracklist wt-tracklist ${useCols ? 'wt-tracklist-cols' : ''}" style="--wt-track-rows:${rowsPerCol}">
        ${trackData.map((t, i) => `
          <label class="wthree-track ${t.picked ? 'wthree-track-picked' : ''} ${suggestedSet.has(t.id) ? 'wthree-track-suggested' : ''}">
            <input type="checkbox" class="wthree-track-check" data-id="${t.id}" data-uri="${t.uri}" data-name="${escapeHtml(t.name)}" ${t.picked ? 'checked' : ''}>
            <span class="wthree-track-num">${i + 1}</span>
            <span class="wthree-track-name">${escapeHtml(t.name)}</span>
            ${celdaCorazon(t)}
            <span class="wthree-track-plays">${t.plays > 0 ? t.plays : ''}</span>
            <button type="button" class="wt-play-btn" data-play-id="${t.id}" data-play-name="${escapeHtml(t.name)}" title="Preview 30s" aria-label="Preview de ${escapeHtml(t.name)}">${iconoPlay(12)}</button>
            <button type="button" class="wt-add-btn" data-add-id="${t.id}" title="Añadir a una playlist" aria-label="Añadir «${escapeHtml(t.name)}» a una playlist">+</button>
          </label>
        `).join('')}
      </div>
    </div>
    <div class="wt-col wt-col-right">
      <div class="wt-section-title">Orden dentro del álbum</div>
      <div class="wthree-order-panel" id="wt-order-panel"></div>
    </div>
  `;

  saveBtn.textContent = 'Guardar cambios';
  saveBtn.disabled = false;

  wireAnadirAPlaylist(body, trackData, a);
  // T149 (v=385): quitar y añadir a me gusta comparten `escritura`: mientras uno
  // escribe en Spotify, el botón del otro queda deshabilitado.
  const escritura = { activa: null, repintar: () => {} };
  const quitar = wireQuitarLikes(overlay, body, trackData, a, metaEl, escritura);
  const anadir = wireAnadirLikesWthree(overlay, body, trackData, a, metaEl, escritura, quitar);
  escritura.repintar = () => { quitar.pintarBoton(); anadir?.pintarBoton(); };
  if (overlay.isConnected) reflejarLikeAnadido = anadir?.reflejar || null;

  const orderPanel = overlay.querySelector('#wt-order-panel');

  function renderOrderPanel() {
    if (orderedPicks.length === 0) {
      orderPanel.innerHTML = `<div class="wt-order-empty">Marca pistas a la izquierda para elegir el orden.</div>`;
      return;
    }
    // ⬆⬇ solo en mobile (touch, drag HTML5 no anda). En desktop se arrastra.
    orderPanel.innerHTML = `
      <div class="wthree-order-hint">1.ª = la que más te gusta · <span class="wt-order-hint-desktop">arrastra para reordenar</span><span class="wt-order-hint-mobile">usa ▲▼</span> · ✕ la saca</div>
      <div class="wthree-order-list wt-order-scroll" id="wt-order-list">
        ${orderedPicks.map((p, i) => `
          <div class="wthree-order-item" data-id="${p.id}" data-i="${i}" draggable="true">
            <span class="wthree-order-drag" aria-hidden="true" title="Arrastra para reordenar">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>
            </span>
            <span class="wthree-order-rank">${i + 1}</span>
            <span class="wthree-order-name">${escapeHtml(p.name || '')}</span>
            <button class="wthree-order-btn wthree-order-mobile-only" data-move="up" data-i="${i}" title="Subir" ${i === 0 ? 'disabled' : ''}>▲</button>
            <button class="wthree-order-btn wthree-order-mobile-only" data-move="down" data-i="${i}" title="Bajar" ${i === orderedPicks.length - 1 ? 'disabled' : ''}>▼</button>
            <button class="wthree-order-remove" data-remove="${escapeHtml(p.id || '')}" draggable="false" title="Quitar del orden" aria-label="Quitar «${escapeHtml(p.name || '')}» del orden">✕</button>
          </div>
        `).join('')}
      </div>
    `;
    // ✕ = sacar del orden (v=144). NO toca orderedPicks por su cuenta: destilda
    // el checkbox de la izquierda y deja que su `change` haga el trabajo, así
    // "elegida" sigue siendo UN SOLO estado y no hay forma de que las dos
    // columnas se desincronicen. Las posiciones absolutas en la playlist las
    // recalcula computeUpdatedPickPositions() al guardar, como con cualquier
    // otro destildado: la ✕ no abre ningún camino nuevo hacia la API.
    orderPanel.querySelectorAll('[data-remove]').forEach(btn => {
      btn.onclick = (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = btn.dataset.remove;
        const cb = body.querySelector(`.wthree-track-check[data-id="${id}"]`);
        if (cb) {
          cb.checked = false;
          cb.dispatchEvent(new Event('change'));
          return;
        }
        // Sin checkbox: el pick está en la playlist pero no en la tracklist del
        // álbum (otra edición del disco, otro id). Es la única rama que puede
        // tocar orderedPicks directo, y existe porque si no esos picks serían
        // imposibles de sacar desde acá.
        orderedPicks = orderedPicks.filter(p => p.id !== id);
        updateMeta();
        renderOrderPanel();
      };
    });
    orderPanel.querySelectorAll('[data-move]').forEach(btn => {
      btn.onclick = () => {
        const i = +btn.dataset.i;
        const dir = btn.dataset.move === 'up' ? -1 : 1;
        const j = i + dir;
        if (j < 0 || j >= orderedPicks.length) return;
        [orderedPicks[i], orderedPicks[j]] = [orderedPicks[j], orderedPicks[i]];
        renderOrderPanel();
      };
    });
    wireOrderDragDrop();
  }

  // ── Drag & drop del panel de orden ─────────────────────────────────────────
  //
  // ⚠️ **El área de drop es LA LISTA ENTERA, no cada fila.** Hasta v=169 los
  // `dragover` / `drop` vivían en cada `.wthree-order-item`, así que todo lo que
  // no fuera una fila —el padding de la lista, los 4 px de hueco entre filas y,
  // sobre todo, **la franja de arriba de la primera fila**— era zona muerta: sin
  // `preventDefault()` en un `dragover`, el navegador rechaza el drop y la fila
  // vuelve sola a su sitio. Ese es el síntoma que reportó Ian arrastrando la
  // última al primer lugar: al llevar el puntero al tope del panel se sale de la
  // fila 1 y el drop se pierde. Con la lista entera como zona, cualquier punto
  // del panel es un destino válido y el índice sale de comparar el puntero con
  // el centro de cada fila.
  //
  // ⚠️ Y el indicador de «va arriba de todo» caía FUERA de la caja: la línea
  // verde es un `::before` en `top: -3px` de la fila, y sin relleno arriba la
  // primera fila empieza justo en el borde del contenedor, así que los 3 px
  // quedaban **enteros por fuera** (medido: 0 de 3 px dentro de la caja).
  // Mientras la lista no desborda, Chrome los pinta igual —pegados al borde—,
  // pero en cuanto hay más picks de los que entran, `overflow-y: auto` los
  // clipea y no queda ninguna señal. Se arregla con `padding: 4px 2px 4px 0`
  // en `.wt-order-scroll` (main.css): medido después, los 3 px dentro.
  //
  // Los ▲▼ siguen siendo la vía de respaldo y no se tocan.
  function wireOrderDragDrop() {
    const list = orderPanel.querySelector('#wt-order-list');
    if (!list) return;
    let draggingFrom = -1;

    const items = () => [...list.querySelectorAll('.wthree-order-item')];

    const clearIndicators = () => {
      list.querySelectorAll('.wthree-order-item.drop-above, .wthree-order-item.drop-below')
        .forEach(el => el.classList.remove('drop-above', 'drop-below'));
    };

    // La cuenta vive en util/reorder-drop.js y está testeada ahí: acá solo se
    // miden los rectángulos.
    const insercionPara = (clientY) =>
      insercionPorPuntero(items().map(el => el.getBoundingClientRect()), clientY);

    const pintarIndicador = (insertAt) => {
      clearIndicators();
      const filas = items();
      const ind = indicadorPara(insertAt, filas.length);
      if (ind) filas[ind.fila].classList.add(ind.lado === 'above' ? 'drop-above' : 'drop-below');
    };

    list.querySelectorAll('.wthree-order-item').forEach(item => {
      item.addEventListener('dragstart', (e) => {
        draggingFrom = +item.dataset.i;
        item.classList.add('is-dragging');
        e.dataTransfer.effectAllowed = 'move';
        try { e.dataTransfer.setData('text/plain', String(draggingFrom)); } catch { /* Safari */ }
      });
      item.addEventListener('dragend', () => {
        item.classList.remove('is-dragging');
        clearIndicators();
        draggingFrom = -1;
      });
    });

    // Un solo par de handlers, en la LISTA. `dragover` tiene que llamar a
    // `preventDefault()` en CADA evento: es lo que declara la zona como destino
    // válido, y el navegador lo vuelve a preguntar todo el tiempo.
    list.addEventListener('dragover', (e) => {
      if (draggingFrom < 0) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      pintarIndicador(insercionPara(e.clientY));
    });

    // Sale del panel entero (no de una fila a otra: eso lo filtra el
    // `relatedTarget`, que sigue dentro de la lista).
    list.addEventListener('dragleave', (e) => {
      if (e.relatedTarget && list.contains(e.relatedTarget)) return;
      clearIndicators();
    });

    list.addEventListener('drop', (e) => {
      e.preventDefault();
      if (draggingFrom < 0) return;
      const insertAt = insercionPara(e.clientY);
      clearIndicators();
      const nuevo = moverA(orderedPicks, draggingFrom, insertAt);
      if (nuevo === orderedPicks) return;
      // `moverA` devuelve el MISMO contenido si el movimiento no cambia nada
      // (soltar sobre uno mismo o en el hueco de justo debajo): repintar ahí es
      // gratis pero hace parpadear la lista, así que se compara.
      if (nuevo.every((p, i) => p === orderedPicks[i])) return;
      orderedPicks = nuevo;
      renderOrderPanel();
    });
  }

  renderOrderPanel();

  // Toggle checkbox → actualizar orderedPicks + meta.
  const updateMeta = () => {
    metaEl.textContent = `${tracks.length} pista${tracks.length === 1 ? '' : 's'} · ${orderedPicks.length} en w-three${suggestions.length ? ` · 💡 ${suggestions.length} sugerido${suggestions.length === 1 ? '' : 's'}` : ''}`;
  };
  body.querySelectorAll('.wthree-track-check').forEach(cb => {
    cb.addEventListener('change', () => {
      const id = cb.dataset.id;
      const uri = cb.dataset.uri;
      const name = cb.dataset.name;
      if (cb.checked) {
        if (!orderedPicks.some(p => p.id === id)) orderedPicks.push({ id, uri, name });
      } else {
        orderedPicks = orderedPicks.filter(p => p.id !== id);
      }
      updateMeta();
      renderOrderPanel();
    });
  });

  // C2: ▶ preview por track (cadena de proveedores). stopPropagation para
  // que el click en el botón NO togglee el checkbox del <label> padre.
  body.querySelectorAll('.wt-play-btn').forEach(btn => {
    const id = btn.dataset.playId;
    const name = btn.dataset.playName;
    const setLabel = () => {
      btn.innerHTML = playingKey() === `wt:${id}` ? iconoPausa(12) : iconoPlay(12);
    };
    setLabel();
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      btn.innerHTML = iconoPuntos(12);
      const res = await togglePreview(`wt:${id}`, async () => {
        return await getPreview({ name, artist: a.artist, spotifyId: id });
      });
      if (res === true) btn.innerHTML = iconoPausa(12);
      // Sin preview: LO DICE. Hasta v=149 esto ponía un «—» pelado y gris, que
      // desde la fila se lee como «a esta canción le falta el ▶» — fue el
      // reporte de Ian sobre «Love$ick (feat. A$AP Rocky)».
      else if (res === null) { btn.innerHTML = SIN_PREVIEW_HTML; btn.classList.add('sin-preview'); btn.title = 'Sin preview en iTunes ni en Deezer'; btn.disabled = true; }
      else btn.innerHTML = iconoPlay(12);
    });
  });

  // Cierra el modal al toque y deja el guardado corriendo solo. Si no hay nada
  // que guardar, el modal se queda abierto y solo avisa.
  saveBtn.onclick = () => {
    if (computeDiff(orderedPicks, origOrder).noChanges) {
      showToast('No hay cambios', 'info');
      return;
    }
    // El modal se cierra acá y el guardado sigue solo. Igual le pasamos el
    // handle: si algún día el cierre deja de ser inmediato, el guardado tiene
    // que cerrar EL SUYO y no el álbum que el usuario abrió mientras tanto.
    closeModal(overlay);
    saveInBackground(a, orderedPicks, origOrder, overlay);
  };
}

// ── Filas del tracklist: añadir a playlist y quitar de me gusta (v=258) ─────

// El ♥ de la fila. Hasta v=257 era un <span> que solo pintaba el SVG: no
// escribía nada. Ahora, si el like es de ESTA pista, es un botón que la MARCA
// para quitarla; el borrado se confirma al final, en lote, con el número en el
// cartel. No es un toggle instantáneo a propósito: esto borra el like de la
// cuenta de Spotify y no hay papelera.
function celdaCorazon(t) {
  if (t.likedById) {
    return `<button type="button" class="wthree-track-like wt-unlike-btn" data-unlike-id="${t.id}" title="En tus me gusta · haz clic para marcarla y quitarla" aria-label="Marcar «${escapeHtml(t.name)}» para quitarla de me gusta" aria-pressed="false">${HEART_SVG}</button>`;
  }
  if (t.liked) {
    return `<span class="wthree-track-like" title="Tienes otra versión de este tema en me gusta" aria-label="Otra versión en me gusta">${HEART_SVG}</span>`;
  }
  // T149 (v=385): sin like y con id, el ♥ HUECO es un botón que la marca para
  // AÑADIRLA; se confirma en el pie («Añadir N a me gusta»). Clase propia
  // (`wt-like-btn`), no la de la ficha de álbum (v=219). Sin id no hay nada que
  // likear: queda la celda vacía de siempre. La «otra versión» de arriba no se
  // ofrece: sería un duplicado de otra edición (la regla de v=371).
  if (t.id) {
    return `<button type="button" class="wthree-track-like wt-like-btn" data-like-id="${t.id}" title="No está en tus me gusta · haz clic para marcarla y añadirla" aria-label="Marcar «${escapeHtml(t.name)}» para añadirla a me gusta" aria-pressed="false">${HEART_SVG}</button>`;
  }
  return '<span class="wthree-track-like" aria-hidden="true"></span>';
}

// «+» → el picker compartido (`ui/playlist-picker.js`), el mismo de
// #zero-plays, #sin-clasificar, #versions y descubrir. NO se escribe otro:
// cuando este repo duplica algo, diverge en silencio.
function wireAnadirAPlaylist(body, trackData, a) {
  body.querySelectorAll('.wt-add-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      // La fila es un <label>: sin preventDefault el clic tilda el pick (v=164).
      e.preventDefault();
      e.stopPropagation();
      const t = trackData.find(x => x.id === btn.dataset.addId);
      if (!t?.uri) { showToast('Esta pista no tiene URI de Spotify', 'error'); return; }
      getOwnPlaylists().then(todas => {
        // La playlist de picks NO se ofrece: un pick entra por la casilla y
        // «Guardar cambios», que es quien sabe de posiciones y de orden. Por el
        // picker entraría al final, sin orden, y el modal no se enteraría.
        const playlists = todas.filter(p => p.id !== playlistId);
        openPlaylistPicker({
          id: 'wt-add-picker',
          subtitle: `${t.name} — ${a.artist}`,
          playlists,
          onReload: async () => (await getOwnPlaylists({ force: true })).filter(p => p.id !== playlistId),
          onConfirm: async (elegidas, { setStatus } = {}) => {
            const res = await addUrisToPlaylists([t.uri], elegidas, {
              appendItems: [{ id: t.id, uri: t.uri, name: t.name, artists: t.artists.map(name => ({ name })) }],
              namesByUri: new Map([[t.uri, t.name]]),
              onStatus: setStatus,
            });
            toastAddResult(res, { what: `«${t.name}»` });
            marcarAnadida(btn, t, res);
          },
        });
      }).catch(err => showToast('No se pudieron cargar tus playlists: ' + err.message, 'error'));
    });
  });
}

// La fila dice dónde está, sin recargar nada: lo que entró y lo que ya estaba
// cuentan igual (la canción ESTÁ en esa playlist); lo que falló, no.
function marcarAnadida(btn, t, res) {
  if (!btn.isConnected) return;
  const nombres = [...(res.ok || []), ...(res.skipped || []).map(x => x.playlist)]
    .map(p => p?.name).filter(Boolean);
  if (!nombres.length) return;
  t.anadidaA = [...new Set([...(t.anadidaA || []), ...nombres])];
  btn.classList.add('is-anadida');
  btn.textContent = '✓';
  btn.title = `En ${listaNombres(t.anadidaA)} · añadir a otra playlist`;
  btn.closest('.wthree-track')?.classList.add('wthree-track-anadida');
}

// T149: devuelve `{ pintarBoton, conectar }`. `conectar(btn)` engancha un botón
// de quitar que nace DESPUÉS de abrir el modal (el de una pista recién añadida
// a me gusta); se reconecta ese botón y no se pasó a delegación, para que los
// de siempre se conecten exactamente como hasta v=384.
function wireQuitarLikes(overlay, body, trackData, a, metaEl, escritura = { activa: null, repintar() {} }) {
  const boton = overlay.querySelector('#wt-unlike');
  const marcadas = new Set();

  const pintarBoton = () => {
    const n = marcadas.size;
    boton.hidden = n === 0;
    boton.disabled = !!escritura.activa;
    boton.textContent = n === 1 ? 'Quitar 1 de me gusta' : `Quitar ${n} de me gusta`;
  };

  const conectar = (btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = btn.dataset.unlikeId;
      if (marcadas.has(id)) marcadas.delete(id); else marcadas.add(id);
      const on = marcadas.has(id);
      btn.setAttribute('aria-pressed', String(on));
      btn.title = on
        ? 'Marcada para quitar de me gusta · haz clic para desmarcarla'
        : 'En tus me gusta · haz clic para marcarla y quitarla';
      btn.closest('.wthree-track')?.classList.toggle('wthree-track-sacar', on);
      pintarBoton();
    });
  };
  body.querySelectorAll('.wt-unlike-btn').forEach(conectar);

  boton.onclick = async () => {
    if (escritura.activa) return;
    const filas = trackData.filter(t => marcadas.has(t.id));
    const n = filas.length;
    if (!n) return;
    const detalle = n === 1
      ? `«${escapeHtml(filas[0].name)}» — ${escapeHtml(a.artist)}`
      : `${n} canciones de «${escapeHtml(a.name)}»`;
    const ok = await confirmModal(
      'Quitar de tus me gusta',
      `Vas a quitar <strong>${detalle}</strong> de tus me gusta en Spotify. Esto BORRA el like: para recuperarlo hay que volver a darle al corazón a mano.`,
      n === 1 ? 'Quitar de me gusta' : `Quitar las ${n}`,
    );
    if (!ok) return;
    if (escritura.activa) return;
    escritura.activa = 'quitar';
    escritura.repintar();
    boton.disabled = true;
    boton.textContent = 'Quitando…';
    const ids = filas.map(t => t.id);
    try {
      // Borra Y verifica contra Spotify; si no se puede verificar, tira y no se
      // dice «hecho» (util/borrado-verificado.js).
      await borrarLikesVerificado(ids, {
        origen: '#wthree',
        removeLikedTracks,
        checkLibraryContains,
        guarda: 'ninguna',
        motivoSinGuarda: 'no es un dedup: Ian quita de me gusta pistas concretas de un álbum que está clasificando, y quedarse sin ninguna copia es lo pedido',
      });
    } catch (err) {
      escritura.activa = null;
      showToast('No se pudieron quitar de me gusta: ' + err.message, 'error');
      escritura.repintar();
      pintarBoton();
      return;
    }
    escritura.activa = null;
    escritura.repintar();
    showToast(n === 1 ? `«${filas[0].name}» ya no está en tus me gusta` : `${n} canciones fuera de tus me gusta`, 'success');

    // La fila lo refleja al instante: sin corazón y sin botón.
    for (const t of filas) {
      t.liked = false;
      t.likedById = false;
      marcadas.delete(t.id);
      const btn = body.querySelector(`.wt-unlike-btn[data-unlike-id="${t.id}"]`);
      const fila = btn?.closest('.wthree-track');
      fila?.classList.remove('wthree-track-sacar');
      btn?.replaceWith(Object.assign(document.createElement('span'), { className: 'wthree-track-like' }));
    }
    pintarBoton();
    const quedan = trackData.filter(t => t.liked).length;
    metaEl.textContent = metaEl.textContent.replace(/ · ♥ \d+ en me gusta/, quedan ? ` · ♥ ${quedan} en me gusta` : '');

    // `removeLikedTracks` ya sacó los ids del caché de likes; el índice en
    // memoria se rearma desde ahí (sin red) y la lista de atrás se repinta:
    // un álbum que se queda sin ningún like sale de la lista, como manda el
    // filtro de siempre.
    likedIndex = null;
    likedIndexPromise = null;
    await ensureLikedIndex();
    const content = document.getElementById('wthree-content');
    if (content) renderBuckets(content);
  };

  return { pintarBoton, conectar };
}

// ── Añadir a me gusta desde el modal (tanda 149, v=385) ────────────────────
//
// La simétrica de `wireQuitarLikes`: el ♥ hueco de una pista sin like la MARCA,
// y «Añadir N a me gusta» del pie las escribe en lote, después de confirmar.
// 🔴 No es `wireAnadirLikes` de `album-card.js` (otra UI, otra fila): lo que se
// reusa es la REGLA, `anadirLikes()` de `api.js` (`PUT /me/library?uris=` de a
// 40 y la caché de me gusta al día, con la marca y la época de v=345/v=348).
function wireAnadirLikesWthree(overlay, body, trackData, a, metaEl, escritura, quitar) {
  const boton = overlay.querySelector('#wt-like');
  if (!boton) return null;
  const marcadas = new Set();

  const pintarBoton = () => {
    const n = marcadas.size;
    boton.hidden = n === 0;
    boton.disabled = !!escritura.activa;
    boton.textContent = n === 1 ? 'Añadir 1 a me gusta' : `Añadir ${n} a me gusta`;
  };

  body.querySelectorAll('.wt-like-btn').forEach(btn => {
    btn.addEventListener('click', (e) => {
      // La fila es un <label>: sin preventDefault el clic tilda el pick (v=164).
      e.preventDefault();
      e.stopPropagation();
      if (escritura.activa === 'anadir') return;
      const id = btn.dataset.likeId;
      if (!id) return;
      if (marcadas.has(id)) marcadas.delete(id); else marcadas.add(id);
      const on = marcadas.has(id);
      // Marcada: el corazón sigue HUECO (todavía no es tuya), en el acento.
      btn.setAttribute('aria-pressed', String(on));
      btn.title = on
        ? 'Marcada para añadir a me gusta · haz clic para desmarcarla'
        : 'No está en tus me gusta · haz clic para marcarla y añadirla';
      btn.closest('.wthree-track')?.classList.toggle('wthree-track-sumar', on);
      pintarBoton();
    });
  });

  boton.onclick = async () => {
    if (escritura.activa) return;
    const filas = trackData.filter(t => t.id && marcadas.has(t.id));
    const n = filas.length;
    if (!n) return;
    // Dos clics = una escritura: la bandera se pone en el mismo paso del clic.
    escritura.activa = 'anadir';
    escritura.repintar();
    const detalle = n === 1
      ? `«${escapeHtml(filas[0].name)}» — ${escapeHtml(a.artist)}`
      : `${n} canciones de «${escapeHtml(a.name)}»`;
    const ok = await confirmModal(
      'Añadir a tus me gusta',
      `Vas a añadir <strong>${detalle}</strong> a tus me gusta en Spotify. Esto NO guarda el álbum: te deja las canciones sueltas entre tus likes, y para deshacerlo hay que quitarles el corazón.`,
      n === 1 ? 'Añadir a me gusta' : `Añadir las ${n}`,
    );
    if (!ok) {
      escritura.activa = null;
      if (boton.isConnected) escritura.repintar();
      return;
    }
    boton.disabled = true;
    boton.textContent = 'Añadiendo…';
    // La forma de la caché de me gusta, con el álbum adentro: sin `album` las
    // vistas que agrupan por disco lo verían huérfano. `a.albumId` falta en los
    // álbumes sin picks: el id sale entonces del caché de me gusta, como en
    // `fetchAlbumTracks` (0 peticiones).
    const albumId = a.albumId || (likedIndex?.albumIds ? idLocalDelAlbum(a, likedIndex.albumIds) : null) || null;
    const entradas = filas.map(t => ({
      added_at: new Date().toISOString(),
      track: {
        id: t.id,
        uri: t.uri || `spotify:track:${t.id}`,
        name: t.name,
        artists: (t.artists && t.artists.length ? t.artists : [a.artist || ''])
          .filter(Boolean).map(nombre => ({ id: null, name: nombre })),
        album: { id: albumId, name: a.name, images: a.img ? [{ url: a.img }] : [] },
      },
    }));
    try {
      await anadirLikes(entradas, { origen: '#wthree' });
    } catch (err) {
      escritura.activa = null;
      // El modal ya no está (cerrado o fuera de la ruta): no se toca su DOM (v=174).
      if (!boton.isConnected) return;
      showToast('No se pudieron añadir a me gusta: ' + err.message, 'error');
      escritura.repintar();
      return;
    }
    escritura.activa = null;
    // Lo escrito es estado en Spotify y en la caché: el índice se rehace aunque
    // el modal ya no esté.
    likedIndex = null;
    likedIndexPromise = null;
    if (boton.isConnected) {
      showToast(n === 1 ? `«${filas[0].name}» ya está en tus me gusta` : `${n} canciones añadidas a tus me gusta`, 'success');
    }
    await reflejar(filas.map(t => t.id));
  };

  // Lo que se ve después de añadir. (v=403) En una función: la usan el botón y la letra L (que puede dar con una fila sin botón
  // de añadir: la «otra versión», o una recién quitada). Con el modal cerrado no toca su DOM; el índice se rehace igual.
  async function reflejar(ids) {
    const filas = trackData.filter(t => t.id && ids.includes(t.id) && !t.likedById);
    if (boton.isConnected && filas.length) {
      // La fila pasa al MISMO botón de quitar que pinta `celdaCorazon` para un
      // like de esta pista, conectado a `wireQuitarLikes`.
      for (const t of filas) {
        t.liked = true;
        t.likedById = true;
        marcadas.delete(t.id);
        const fila = body.querySelector(`.wthree-track-check[data-id="${t.id}"]`)?.closest('.wthree-track');
        fila?.classList.remove('wthree-track-sumar');
        const celda = fila?.querySelector('.wthree-track-like');
        if (!celda) continue;
        const caja = document.createElement('div');
        caja.innerHTML = celdaCorazon(t);
        const nuevo = caja.firstElementChild;
        celda.replaceWith(nuevo);
        quitar?.conectar(nuevo);
      }
      escritura.repintar();
      // El «♥ N en me gusta» de la cabecera, también cuando antes era 0 (ahí no
      // había nada que reemplazar: va detrás de «en w-three»).
      const ahora = trackData.filter(t => t.liked).length;
      const txt = metaEl.textContent;
      metaEl.textContent = / · ♥ \d+ en me gusta/.test(txt)
        ? txt.replace(/ · ♥ \d+ en me gusta/, ` · ♥ ${ahora} en me gusta`)
        : txt.replace(/ en w-three/, ` en w-three · ♥ ${ahora} en me gusta`);
    }
    await ensureLikedIndex();
    const content = document.getElementById('wthree-content');
    if (content) renderBuckets(content);
  }

  pintarBoton();
  return { pintarBoton, reflejar };
}

// Devuelve `{ tracks, motivo }`. `motivo` es null si hay pistas; si no, dice POR
// QUÉ con el error crudo adentro, y el modal lo enseña (v=258). Hasta v=257 el
// motivo del resolutor se tiraba en la desestructuración y el modal decía
// «No pude cargar las pistas» a secas: un fallo de cuota y un «Spotify no tiene
// ese disco» se veían idénticos.
async function fetchAlbumTracks(a) {
  const key = albumKey(a.name, a.artist);
  if (albumTracksCache.has(key)) return { tracks: albumTracksCache.get(key), motivo: null };

  // ⚠️ El id se busca PRIMERO en local (v=258). Los álbumes «Sin picks» no
  // traen `albumId` y hasta v=257 iban siempre a `resolveAlbumId()`, o sea a
  // `/search`: con esa cuota agotada —la de Ian, 24-27/09— el modal se quedaba
  // 12-30 s en «Cargando…», gastaba 6 peticiones más de la cuota agotada y
  // terminaba sin pistas. Todo álbum visible en la lista tiene al menos un me
  // gusta (los que no, se esconden por defecto), y el me gusta trae el id.
  // Ver util/album-id-local.js.
  const liked = await ensureLikedIndex();
  let albumId = idLocalDelAlbum(a, liked.albumIds);
  let motivo = null;

  // Si no está en local (un álbum sin likes, con el toggle «Mostrar los que no
  // tienen likes» encendido), lo resuelve `util/album-resolver.js` — EL
  // resolutor, el mismo que usa la ficha de álbum. Acá había un gemelo suyo
  // mucho peor (`limit=1`, `items[0]` a ciegas): dos resolutores del mismo
  // problema, y el que no verificaba era el que rompía (v=219).
  // Un fracaso de resolución NO se cachea: cachearlo lo convierte en «este
  // álbum no tiene pistas» para el resto de la sesión.
  if (!albumId) ({ id: albumId, motivo } = await resolveAlbumId(a));
  if (!albumId) return { tracks: [], motivo: `no encontré el álbum en Spotify: ${motivo}` };

  // ⚠️ Un fallo del tracklist tampoco se cachea (v=256): el `catch` de este
  // `fetch` hacía `albumTracksCache.set(key, [])`, así que un 429 o un corte de
  // red dejaba el modal sin pistas el resto de la sesión. (Era una caché EN
  // MEMORIA: nunca vivió en IndexedDB, así que recargar la página la vaciaba.)
  //
  // Un `[]` que Spotify conteste con un 200 tampoco se guarda: un álbum sin
  // pistas no existe, y volver a preguntarlo cuesta una petición como mucho,
  // una vez por álbum y por sesión.
  let fallo = null;
  const tracks = await pedirYCachear({
    pedir: async () => {
      const res = await spotifyFetch(`/albums/${albumId}/tracks?limit=50`);
      return res?.items || [];
    },
    esResultado: SOLO_CON_CONTENIDO,
    guardar: items => albumTracksCache.set(key, items),
    siFalla: [],
    alFallar: e => {
      fallo = e.message;
      console.warn(`[wthree] no pude bajar el tracklist de «${a?.name}»:`, e.message);
    },
  });
  if (tracks.length) return { tracks, motivo: null };
  return {
    tracks,
    motivo: fallo ? `Spotify no devolvió las pistas (${fallo})` : 'Spotify devolvió el álbum sin ninguna pista',
  };
}

// Reorder mínimo (v=112): en vez de borrar todos los picks y re-insertar el
// orden nuevo, calculamos la mínima secuencia de PUT /playlists/{id}/items
// para mover pick-por-pick al lugar correcto. Cada PUT trae snapshot_id que
// encadenamos. Las posiciones son ABSOLUTAS en la playlist entera —
// recalculamos entre movimientos porque los items intermedios shiftean.
//
// Algoritmo (greedy, óptimo para permutaciones): para cada índice target
// en orden ascendente, si el track deseado no está ya en su lugar, lo
// movemos desde su posición actual a la target. Simulamos el nuevo estado
// para saber las posiciones absolutas del siguiente pick a mover.
//
// Devuelve `working` con posiciones absolutas post-reorder — el caller lo
// necesita para verify y para no ensuciar picksByAlbum con posiciones stale.
async function reorderPicksMinimal(picks, targetOrder, initialSnapshot, reloj = null) {
  const working = picks.map(p => ({ ...p }));
  let snapshot = initialSnapshot;
  let moveCount = 0;
  // La secuencia exacta de PUT que emitimos, para replicarla sobre el array
  // cacheado de items y no tener que borrar el cache (v=147).
  const moves = [];

  console.info('[wthree] reorder start · picks:', working.map(p => `${shortId(p.id)}@${p.pos}`).join(' | '),
    '· target:', targetOrder.map(id => shortId(id)).join(' | '),
    '· snapshot:', shortSnap(snapshot));

  for (let target = 0; target < targetOrder.length; target++) {
    const wantedId = targetOrder[target];
    const currentIdx = working.findIndex((p, i) => i >= target && p.id === wantedId);
    if (currentIdx === -1 || currentIdx === target) continue;

    const fromPos = working[currentIdx].pos;
    const toPos = working[target].pos;
    // insert_before es exclusivo: para bajar (fromPos<toPos) hay que apuntar
    // a toPos+1; para subir, a toPos directo.
    const insert_before = fromPos < toPos ? toPos + 1 : toPos;

    const body = { range_start: fromPos, insert_before, range_length: 1, snapshot_id: snapshot };
    console.info(`[wthree] PUT #${moveCount + 1} · move "${working[currentIdx].name}" (${shortId(wantedId)}) from ${fromPos} → before ${insert_before} · snapshot in: ${shortSnap(snapshot)}`);

    const llamada = () => reorderPlaylistItems(playlistId, body);
    const newSnap = reloj
      ? await reloj.medir('PUT reorder', `${fromPos} → antes de ${insert_before}`, llamada)
      : await llamada();
    console.info(`[wthree] PUT #${moveCount + 1} done · snapshot out: ${shortSnap(newSnap)}`);
    snapshot = newSnap;
    moveCount++;
    moves.push({ range_start: fromPos, insert_before, range_length: 1 });

    // Simular el nuevo estado. Los picks entre fromPos y toPos shiftean.
    const [moved] = working.splice(currentIdx, 1);
    working.splice(target, 0, moved);
    if (fromPos < toPos) {
      working.forEach(p => { if (p !== moved && p.pos > fromPos && p.pos <= toPos) p.pos -= 1; });
    } else {
      working.forEach(p => { if (p !== moved && p.pos >= toPos && p.pos < fromPos) p.pos += 1; });
    }
    moved.pos = toPos;

    console.info(`[wthree] simulated state: ${working.map(p => `${shortId(p.id)}@${p.pos}`).join(' | ')}`);
  }

  return { snapshot, moveCount, workingPicks: working, moves };
}

function shortId(id) { return id ? String(id).slice(0, 6) : '??'; }
function shortSnap(s) { return s ? String(s).slice(0, 8) + '…' : 'null'; }
function shortUri(u) { return u ? String(u).split(':').pop().slice(0, 6) : '??'; }

// Dada la playlist entera (freshItems) y las URIs de los picks de este álbum,
// devuelve los picks con sus posiciones absolutas ordenados por posición.
function locatePicksInPlaylist(freshItems, pickUris) {
  const set = new Set(pickUris);
  const found = [];
  freshItems.forEach((it, i) => {
    const t = it.item || it.track;
    if (t && set.has(t.uri)) found.push({ id: t.id, uri: t.uri, name: t.name, pos: i });
  });
  found.sort((x, y) => x.pos - y.pos);
  return found;
}

// Pre-flight (v=147). Reemplaza al `GET /playlists/{id}?fields=snapshot_id` con
// el que arrancaba el guardado. Ese snapshot es JUSTO el dato que sabemos
// retrasado respecto a nuestras propias escrituras —medido el 2026-08-16:
// seguía devolviendo el valor anterior 40 s después del PUT— así que no
// coincidía con nada y disparaba el refetch entero de 39 s.
//
// Por el mismo precio (~600 ms, un GET dirigido igual al del verify) preguntamos
// lo que de verdad nos importa: ¿los picks siguen en las posiciones que dice
// picksByAlbum? Si sí, las posiciones locales valen. Si no, editó otro cliente y
// ahí sí hace falta el refetch.
const PREFLIGHT_MAX_RANGE = 50;
async function pickPositionsStillValid(playlistId, picks) {
  if (!picks.length) return { ok: true, reason: 'sin picks previos' };
  const minPos = Math.min(...picks.map(p => p.pos));
  const maxPos = Math.max(...picks.map(p => p.pos));
  if (!(minPos >= 0)) return { ok: false, reason: 'posiciones locales incompletas' };
  const len = (maxPos - minPos) + 1;
  // Picks muy desperdigados: no vale la pena, el GET dirigido dejaría de ser
  // barato. Caemos al refetch, como antes.
  if (len > PREFLIGHT_MAX_RANGE) return { ok: false, reason: `rango de ${len} items` };
  const data = await spotifyFetch(`/playlists/${playlistId}/items?offset=${minPos}&limit=${len}`);
  const got = (data?.items || []).map(it => (it.item || it.track)?.uri || null);
  for (const p of picks) {
    if (got[p.pos - minPos] !== p.uri) {
      return { ok: false, reason: `«${p.name}» ya no está en ${p.pos}` };
    }
  }
  return { ok: true, reason: `${picks.length} picks en su lugar` };
}

// Verificación honesta post-guardado: un GET dirigido al rango donde deberían
// estar los picks. Barato (1 request, hasta 50 items) vs refetchear los ~2000
// tracks de la playlist. Confirma que Spotify quedó como esperamos antes de
// decirle al user "guardado".
async function verifyAlbumOrderAtRange(playlistId, expectedUris, offset, limit) {
  const data = await spotifyFetch(`/playlists/${playlistId}/items?offset=${offset}&limit=${limit}`);
  const items = (data?.items || []);
  const expected = new Set(expectedUris);
  const gotInOrder = items
    .map(it => (it.item || it.track)?.uri)
    .filter(u => u && expected.has(u));
  if (gotInOrder.length !== expectedUris.length) return { ok: false, got: gotInOrder };
  for (let i = 0; i < expectedUris.length; i++) {
    if (gotInOrder[i] !== expectedUris[i]) return { ok: false, got: gotInOrder };
  }
  return { ok: true, got: gotInOrder };
}

// ── Guardado en segundo plano (v=127) ────────────────────────────────────────
//
// Guardar tarda 30-40s (snapshot + add + remove + un reorder por pick + verify)
// y hasta ahora se hacía con el modal abierto y el botón en "Guardando…": la
// app quedaba clavada todo ese rato. Ahora el modal se cierra al instante y el
// guardado sigue solo, con un pill fijo abajo a la izquierda como señal de que
// hay algo en curso. Al terminar, el toast (sticky por tipo, ver ui/toast.js)
// dice si salió bien o mal.
//
// Ojo: NO se toca applyChanges por dentro. Esto es solo cómo se la invoca y
// cómo se muestra el progreso.
let savingCount = 0;

function updateSavingPill(label) {
  let pill = document.getElementById('wt-saving-pill');
  if (savingCount <= 0) {
    pill?.remove();
    return;
  }
  if (!pill) {
    pill = document.createElement('div');
    pill.id = 'wt-saving-pill';
    pill.className = 'wt-saving-pill';
    pill.setAttribute('role', 'status');
    // Zona izquierda de la capa de abajo: alineada a la columna de contenido y
    // apilada con lo que haya ahí, en vez de `fixed` por su cuenta.
    mountBottom('left', pill);
  }
  const texto = savingCount > 1 ? `Guardando ${savingCount} álbumes en w three…` : `Guardando «${label}» en w three…`;
  pill.innerHTML = `<span class="wt-saving-spinner" aria-hidden="true"></span><span>${escapeHtml(texto)}</span>`;
}

function saveInBackground(a, orderedPicks, origOrder, modalOverlay = null) {
  savingCount++;
  updateSavingPill(a.name);
  applyChanges(a, null, orderedPicks, origOrder, modalOverlay)
    .then(async (ok) => {
      if (ok) return;
      // Falló: el estado del servidor puede haber quedado a medias (por ejemplo
      // el add entró y el reorder no). Tiramos la caché de items y recargamos
      // para que el álbum vuelva a la lista con lo que hay DE VERDAD en la
      // playlist, no con lo que creíamos antes de guardar.
      try {
        await updatePlaylistItemsCache(playlistId, null, null);
        const content = document.getElementById('wthree-content');
        if (content) await loadAndRender(content);
      } catch (e) {
        console.warn('[wthree] no pude refrescar tras el fallo:', e.message);
      }
    })
    .catch(e => {
      console.error('[wthree] guardado en segundo plano rompió:', e);
      showToast('No se pudo guardar: ' + (e.message || 'error desconocido'), 'error');
    })
    .finally(() => {
      savingCount--;
      updateSavingPill(a.name);
    });
}

// Diff entre el orden original y el elegido. Se extrajo de applyChanges (sin
// cambiarlo) para que el handler del botón pueda saber si hay algo que guardar
// ANTES de cerrar el modal y mandar el guardado a segundo plano.
function computeDiff(orderedPicks, origOrder) {
  const origIds = origOrder.map(p => p.id);
  const newIds = orderedPicks.map(p => p.id);

  const toRemoveUris = origOrder.filter(p => !newIds.includes(p.id)).map(p => p.uri);
  const toAddUris = orderedPicks.filter(p => !origIds.includes(p.id)).map(p => p.uri);

  const keptOrig = origIds.filter(id => newIds.includes(id));
  const keptNew = newIds.filter(id => origIds.includes(id));
  const orderChanged = keptOrig.length > 0 && keptOrig.some((id, i) => id !== keptNew[i]);

  const noChanges = toAddUris.length === 0 && toRemoveUris.length === 0 && !orderChanged;
  return { origIds, newIds, toAddUris, toRemoveUris, orderChanged, noChanges };
}

// `saveBtn` puede venir en null: cuando el guardado corre en segundo plano el
// modal ya está cerrado y no hay botón que actualizar. Devuelve true/false para
// que quien la invoque sepa si terminó bien (la lógica de dentro no cambió).
//
// `modalOverlay` es el handle del modal que disparó ESTE guardado. Al terminar
// se cierra ese y nada más: antes se hacía `closeById('wthree-album-modal')`,
// que es el id compartido por el modal de cualquier álbum, así que si el
// usuario abría otro álbum mientras guardaba, al terminar se le cerraba ese.
// ── Instrumentación del guardado (v=144, SOLO diagnóstico) ───────────────────
//
// El guardado tarda ~60 s y hasta ahora el único número era el total. Esto
// cronometra cada paso por separado para saber DÓNDE se van los segundos antes
// de tocar nada. No cambia ninguna decisión ni ningún request: solo mide.
//
// Al terminar deja el desglose en `window.__wtSaveLog` (últimos 10 guardados) y
// lo imprime con console.table.
function crono() {
  const pasos = [];
  const t0 = performance.now();
  return {
    async medir(tipo, detalle, fn) {
      const inicio = performance.now();
      try {
        return await fn();
      } finally {
        pasos.push({ tipo, detalle, ms: Math.round(performance.now() - inicio) });
      }
    },
    get pasos() { return pasos; },
    get totalMs() { return Math.round(performance.now() - t0); },
    volcar(album) {
      const porTipo = new Map();
      for (const p of pasos) {
        const acc = porTipo.get(p.tipo) || { tipo: p.tipo, n: 0, ms: 0 };
        acc.n++; acc.ms += p.ms;
        porTipo.set(p.tipo, acc);
      }
      const resumen = [...porTipo.values()].sort((x, y) => y.ms - x.ms);
      const total = this.totalMs;
      const medido = resumen.reduce((s, r) => s + r.ms, 0);
      console.info(`[wthree] ⏱ desglose de «${album}» · ${total} ms totales · ${pasos.length} requests · ${total - medido} ms fuera de red`);
      console.table(resumen.map(r => ({ ...r, '% del total': ((r.ms / total) * 100).toFixed(1) })));
      console.table(pasos);
      const log = (window.__wtSaveLog ||= []);
      log.push({ album, totalMs: total, requests: pasos.length, resumen, pasos });
      if (log.length > 10) log.shift();
    },
  };
}

async function applyChanges(a, saveBtn, orderedPicks, origOrder, modalOverlay = null) {
  const { toAddUris, toRemoveUris, orderChanged, noChanges } = computeDiff(orderedPicks, origOrder);
  if (noChanges) {
    showToast('No hay cambios', 'info');
    return true;
  }
  const reloj = crono();

  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Guardando…';
  }
  const t0 = performance.now();
  let apiCalls = 0;
  let moveCount = 0;

  console.info(`[wthree] applyChanges · álbum "${a.name}" · origOrder:`,
    origOrder.map(p => `${shortId(p.id)}@${p.pos} (${p.name})`).join(' | '));
  console.info('[wthree] target orderedPicks:',
    orderedPicks.map(p => `${shortId(p.id)} (${p.name})`).join(' | '));
  console.info(`[wthree] diff · +${toAddUris.length} · -${toRemoveUris.length} · orderChanged=${orderChanged}`);

  try {
    // 0. Pre-flight dirigido (v=147). NO le preguntamos el snapshot al server:
    //    va retrasado respecto a nuestras propias escrituras y era justo lo que
    //    disparaba el refetch de 39 s. Comprobamos las posiciones de los picks
    //    con un GET al rango, que además detecta que editó otro cliente.
    let workingPicks = origOrder.map(p => ({ id: p.id, uri: p.uri, name: p.name, pos: p.pos }));
    // El cache de items lo vamos a parchear al final en vez de borrarlo.
    let cached = await getCachedPlaylistItems(playlistId);
    // Se pone en true si el array que tenemos ya viene del server con el add y
    // el remove aplicados (el refetch de fallback), para no sumárselos dos veces.
    let yaAplicadoEnCache = false;
    // Arrancamos SIN snapshot_id en el primer PUT: el único que tenemos a mano
    // puede estar viejo, y mandar uno viejo es peor que no mandar ninguno. La
    // cadena de snapshots se arma con lo que devuelven las escrituras.
    let snapshot = null;

    const pre = await reloj.medir('GET preflight', `picks de «${a.name}»`, () => pickPositionsStillValid(playlistId, workingPicks));
    apiCalls++;
    console.info(`[wthree] preflight ${pre.ok ? 'OK' : 'FALLÓ'}: ${pre.reason} · cache de items: ${cached ? cached.items.length + ' items' : 'no hay'}`);
    if (!pre.ok) {
      console.info('[wthree] posiciones locales no válidas — refetch para posiciones reales');
      const fresh = await reloj.medir('REFETCH items (paginado)', 'preflight falló', () => getAllPlaylistItems(playlistId, null, { useCache: false }));
      apiCalls += Math.ceil(fresh.length / 100);
      workingPicks = locatePicksInPlaylist(fresh, origOrder.map(p => p.uri));
      // El refetch acaba de traer la verdad: ese es el array a parchear. El
      // snapshot lo pondrá la primera escritura.
      cached = { items: fresh, snapshot: null };
      console.info('[wthree] refetch · picks localizados:',
        workingPicks.map(p => `${shortId(p.id)}@${p.pos}`).join(' | '));
    } else {
      console.info('[wthree] posiciones locales confiables — sin refetch');
    }

    // 1. Add — siempre en maxPos+1 (contiguo con los picks originales).
    let addInsertPos = null;
    if (toAddUris.length) {
      const maxPos = workingPicks.length ? Math.max(...workingPicks.map(p => p.pos)) : -1;
      addInsertPos = maxPos >= 0 ? maxPos + 1 : null;
      // Álbum sin picks previos: antes esto dejaba pos=null y forzaba el
      // refetch de 39 s justo en el caso más común (1.189 álbumes sin picks).
      // Con el cache sabemos dónde termina la playlist, así que el append tiene
      // posición conocida. Si estuviera mal, el verify de después lo caza.
      if (addInsertPos == null && cached) addInsertPos = cached.items.length;
      const sn = await reloj.medir('POST add', `${toAddUris.length} uris en pos ${addInsertPos}`, () => addTracksToPlaylist(playlistId, toAddUris, addInsertPos != null ? { position: addInsertPos } : {}));
      apiCalls++;
      if (sn) snapshot = sn;
      console.info(`[wthree] add · ${toAddUris.length} tracks en pos ${addInsertPos} · snapshot: ${shortSnap(snapshot)}`);
    }

    // 2. Remove por URI. Los que quedan se shiftean local.
    if (toRemoveUris.length) {
      const sn = await reloj.medir('DELETE remove', `${toRemoveUris.length} uris`, () => removeTracksFromPlaylist(playlistId, toRemoveUris));
      apiCalls++;
      if (sn) snapshot = sn;
      console.info(`[wthree] remove · ${toRemoveUris.length} tracks · snapshot: ${shortSnap(snapshot)}`);
    }

    // Reconstruir workingPicks con posiciones absolutas actualizadas (puro,
    // determinístico — testeado en util/reorder-shifts.test.js).
    workingPicks = computeUpdatedPickPositions(
      workingPicks, orderedPicks,
      { toAddUris, toRemoveUris, addInsertPos },
    );

    // Si algún pick quedó con pos=null (add al inicio, sin picks previos),
    // fallback a refetch para tener posiciones reales.
    if (workingPicks.some(p => p.pos == null)) {
      console.info('[wthree] posiciones locales incompletas — refetch para reorder');
      const fresh = await reloj.medir('REFETCH items (paginado)', 'posiciones incompletas', () => getAllPlaylistItems(playlistId, null, { useCache: false }));
      apiCalls += Math.ceil(fresh.length / 100);
      workingPicks = locatePicksInPlaylist(fresh, orderedPicks.map(p => p.uri));
      // OJO: este refetch pasa DESPUÉS del add y del remove, así que `fresh` ya
      // los tiene aplicados. Si después le volviéramos a sumar el diff al
      // parchear, quedarían duplicados. Desde acá el cache arranca de `fresh` y
      // solo le faltan los movimientos del reorder.
      cached = { items: fresh, snapshot };
      yaAplicadoEnCache = true;
    }

    // 3. Reorder si difiere del target.
    const targetOrder = orderedPicks.map(p => p.id);
    const currentOrder = workingPicks.map(p => p.id);
    const orderDiffers = currentOrder.length === targetOrder.length
      && currentOrder.some((id, i) => id !== targetOrder[i]);
    let reorderMoves = [];
    if (orderDiffers) {
      const res = await reorderPicksMinimal(workingPicks, targetOrder, snapshot, reloj);
      snapshot = res.snapshot || snapshot;
      moveCount = res.moveCount;
      reorderMoves = res.moves;
      apiCalls += moveCount;
      // CRÍTICO: usar el working post-reorder con posiciones actualizadas
      // — sino picksByAlbum queda con posiciones stale y el siguiente guardado
      // arranca con estado equivocado. (bug v=119)
      workingPicks = res.workingPicks;
    }

    // 4. Verificación: un GET dirigido al rango donde deberían estar los picks.
    //    Confirma que Spotify quedó como esperamos antes de decir "guardado".
    //    Si algún request falló silencioso o Spotify aplicó algo raro, acá se cae.
    if (workingPicks.length > 0) {
      // Rango centrado en las nuevas posiciones absolutas de los picks. Usar
      // el min/max reales del post-reorder — con margen para tolerar picks no
      // contiguos (ej. el álbum ocupa 5 slots pero solo 3 son picks).
      const minPos = Math.min(...workingPicks.map(p => p.pos));
      const maxPos = Math.max(...workingPicks.map(p => p.pos));
      const rangeLen = Math.min(50, (maxPos - minPos) + 5);
      const targetUris = orderedPicks.map(p => p.uri);
      console.info(`[wthree] verify range · offset=${minPos} · len=${rangeLen} · expected order:`,
        targetUris.map(u => shortUri(u)).join(' | '));
      const verify = await reloj.medir('GET verify', `offset=${Math.max(0, minPos)} len=${rangeLen}`, () => verifyAlbumOrderAtRange(playlistId, targetUris, Math.max(0, minPos), rangeLen));
      apiCalls++;
      if (!verify.ok) {
        console.warn('[wthree] verificación falló · esperado:',
          targetUris.map(u => shortUri(u)).join(' | '),
          '· encontrado:', verify.got.map(u => shortUri(u)).join(' | '));
        throw new Error('Spotify no aplicó el orden como esperábamos');
      }
      console.info('[wthree] verify OK · got:', verify.got.map(u => shortUri(u)).join(' | '));
    }

    // 5. Parchear el cache de items EN EL LUGAR (v=147) en vez de borrarlo.
    //    Sabemos exactamente qué cambió, así que le aplicamos el mismo diff que
    //    le mandamos a Spotify —add en addInsertPos, remove por URI, y la
    //    secuencia exacta de PUT del reorder— y lo guardamos con el snapshot que
    //    devolvió la ÚLTIMA escritura. NUNCA se relee del server: releerlo trae
    //    el snapshot viejo (va 5-40 s retrasado) y guardarlo junto a los items
    //    nuevos es justo lo que corrompe el cache.
    if (cached && snapshot) {
      const albumTracks = albumTracksCache.get(albumKey(a.name, a.artist)) || [];
      const byUri = new Map(albumTracks.map(t => [t.uri, t]));
      const addItems = toAddUris.map(uri => buildCachedItem(
        byUri.get(uri) || orderedPicks.find(p => p.uri === uri) || { uri }, a,
      ));
      const patched = yaAplicadoEnCache
        ? patchPlaylistItems(cached.items, { moves: reorderMoves })
        : patchPlaylistItems(cached.items, {
          addItems, addInsertPos, removeUris: toRemoveUris, moves: reorderMoves,
        });
      await updatePlaylistItemsCache(playlistId, patched, snapshot);
      console.info(`[wthree] cache parcheado en el lugar · ${cached.items.length} → ${patched.length} items · snapshot ${shortSnap(snapshot)}`);
    } else {
      // Sin cache previo (o sin snapshot de vuelta): no hay nada fiable que
      // parchear, así que lo borramos como antes.
      await updatePlaylistItemsCache(playlistId, null, null);
      console.info('[wthree] sin cache que parchear — invalidado');
    }
    lastLocalSnapshot = snapshot;

    const elapsed = Math.round(performance.now() - t0);
    console.info(`[wthree] guardado OK en ${elapsed}ms · ${apiCalls} API calls · +${toAddUris.length} · -${toRemoveUris.length} · ${moveCount} reorders`);
    reloj.volcar(a.name);

    const msg = moveCount > 0
      ? `Orden actualizado (${moveCount} movimiento${moveCount === 1 ? '' : 's'}, ${(elapsed / 1000).toFixed(1)}s)`
      : `Playlist actualizada: +${toAddUris.length} · -${toRemoveUris.length} (${(elapsed / 1000).toFixed(1)}s)`;
    showToast(msg, 'success');
    // Solo el modal de ESTE álbum. Si ya lo cerró el usuario (o el propio
    // handler del botón, que es lo normal), no hace nada.
    closeModal(modalOverlay);

    // Rerender local optimista: actualizamos picksByAlbum y albumsList del
    // álbum tocado, sin refetch bloqueante. Refleja el nuevo estado al toque.
    const key = albumKey(a.name, a.artist);
    const newPicks = workingPicks.map((p, i) => ({
      id: p.id, uri: p.uri, name: p.name, pos: p.pos ?? i,
    }));
    if (newPicks.length === 0) {
      picksByAlbum.delete(key);
    } else if (picksByAlbum.has(key)) {
      picksByAlbum.get(key).picks = newPicks;
    } else {
      picksByAlbum.set(key, {
        name: a.name, artist: a.artist, img: a.img, albumId: a.albumId,
        picks: newPicks,
      });
    }
    const albumEntry = albumsList?.find(x => albumKey(x.name, x.artist) === key);
    if (albumEntry) albumEntry.picks = newPicks;
    const content = document.getElementById('wthree-content');
    if (content) renderBuckets(content);
    return true;

  } catch (e) {
    const elapsed = Math.round(performance.now() - t0);
    console.error(`[wthree] guardado FALLÓ en ${elapsed}ms · ${apiCalls} API calls:`, e);
    reloj.volcar(`${a.name} (FALLÓ)`);
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Guardar cambios';
    }
    showToast('No se pudo guardar: ' + (e.message || 'error desconocido'), 'error');
    return false;
    // No refetch bloqueante: si algo raro pasó, al próximo abrir el modal
    // (o al reabrir la vista) se refresca. Preferible que el usuario lo
    // decida a que la app se cuelgue otros 30s.
  }
}
