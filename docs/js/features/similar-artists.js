import { spotifyFetch, createPlaylist, addTracksToPlaylist, invalidatePlaylistsCache } from '../api.js?v=403';
import { buscarArtista, getSimilarArtists, getArtistTopTracks, TEXTO_DEEZER_NO_CONTESTA } from '../api/deezer.js?v=403';
import { showProgress, hideProgress, promptPlaylistName, alertModal, escapeHtml, pageHeader } from '../ui/components.js?v=403';
import { showToast } from '../ui/toast.js?v=403';
import { getPreview } from '../api/preview-providers.js?v=403';
import { togglePreview, playingKey, isPlayingAudio } from '../ui/preview-player.js?v=403';
import { paintPlayingCard } from '../ui/track-card-row.js?v=403';
import { openTrackCard } from './track-card.js?v=403';
import { openAlbumCard } from './album-card.js?v=403';
import { guardarLanzamientoConAviso } from './discover-common.js?v=403';
import { esEPoAlbum } from '../util/release-size.js?v=403';
import { limpiaParaQuery, titleMatches, artistMatches } from '../util/track-match.js?v=403';
import { iconoPlay, iconoPausa, iconoFicha, iconoDisco } from '../ui/icons.js?v=403';
import { textoCorte, textoSinResolver } from '../util/recs-estilo.js?v=403';
import { vigilarRuta } from '../util/vigencia-ruta.js?v=403';
import {
  artistasOcultos, artistaEstaOculto, alternarArtistaOculto,
  botonMenuArtistaHtml, botonArtistasOcultosHtml, conectarMenuArtista, cerrarMenuArtista,
} from './artistas-ocultos.js?v=403';

// Mismo componente que #recs (recommendations.js): preview, ficha y ficha de
// álbum sobre la fila resuelta. Los iconos son idénticos a los de esa vista.

let sourceArtist = null;
let similarList = [];
let currentSimilarPick = null;
let resolvedTracks = [];
let corte = null;   // T164: si Spotify dejó de contestar al resolver los temas (la forma de `#rabbit`)
const pickedUris = new Set();
// Mirando los artistas ocultos en vez de los similares.
let viendoOcultos = false;
// El ⋮ de la rejilla. Se engancha una vez sobre `#similar-panel`, que es el nodo
// que sobrevive a los repintados de la rejilla, y se suelta al salir.
let sueltaMenuArtista = null;

export function render(container) {
  container.innerHTML = `
    ${pageHeader({ title: 'Artistas similares' })}
    <div id="similar-content"></div>
  `;

  if (sueltaMenuArtista) sueltaMenuArtista();
  sueltaMenuArtista = conectarMenuArtista(container, {
    selectorFila: '.art-card-pick-wrap',
    onCambio: async (nombre) => {
      const artista = similarList.find(a => a.name === nombre) || { name: nombre };
      try {
        // ⚠️ Acá la uri NO sale gratis, y es inevitable: un similar
        // es por definición alguien que NO está en tus me gusta, así que no hay
        // ninguna pista suya en memoria. Si ya se resolvieron sus top tracks en
        // esta sesión se reusa el primero; si no, la pieza compartida lo busca.
        const rep = currentSimilarPick?.name === nombre
          ? resolvedTracks.find(t => t.matched && (t.artistList || []).some(n => n.toLowerCase() === nombre.toLowerCase()))
          : null;
        const oculto = await alternarArtistaOculto(artista, { uriSugerida: rep?.uri || null });
        showToast(oculto
          ? `«${nombre}» oculto — no vuelve a aparecer entre los similares`
          : `«${nombre}» vuelve a la lista`, 'success');
      } catch (e) {
        showToast('No se ha podido ocultar: ' + e.message, 'error');
      }
      if (similarList.length && document.getElementById('similar-panel')) renderSimilarGrid();
    },
  });

  const suelta = () => {
    if (sueltaMenuArtista) { sueltaMenuArtista(); sueltaMenuArtista = null; }
    cerrarMenuArtista();
  };

  renderSearch();
  return suelta;
}

function renderSearch() {
  sourceArtist = null;
  similarList = [];
  const content = document.getElementById('similar-content');
  content.innerHTML = `
    <div class="card" style="max-width:520px;margin-bottom:20px">
      <label style="display:block;margin-bottom:8px;font-weight:500">Buscar artista</label>
      <input type="text" id="similar-search-input" placeholder="Ej: Radiohead"
             style="width:100%;padding:10px;background:var(--color-elevated);border:1px solid var(--color-border);border-radius:var(--radius-sm);color:var(--color-text);font-size:14px;margin-bottom:8px">
      <div id="similar-search-results"></div>
    </div>
    <div id="similar-panel"></div>
  `;

  const input = document.getElementById('similar-search-input');
  let debounce;
  input.oninput = () => {
    clearTimeout(debounce);
    debounce = setTimeout(() => searchSpotifyArtist(input.value.trim()), 300);
  };
  input.focus();
}

async function searchSpotifyArtist(query) {
  const results = document.getElementById('similar-search-results');
  if (!query) {
    results.innerHTML = '';
    return;
  }
  try {
    const data = await spotifyFetch(`/search?q=${encodeURIComponent(query)}&type=artist&limit=8`);
    const artists = data.artists?.items || [];
    if (artists.length === 0) {
      results.innerHTML = `<div style="color:var(--color-text-muted);padding:8px 0">Sin resultados</div>`;
      return;
    }
    results.innerHTML = `
      <div style="border-top:1px solid var(--color-border);margin-top:8px;padding-top:8px">
        ${artists.map(a => {
          const genres = (a.genres || []).slice(0, 3).join(' · ');
          return `
            <div class="similar-search-item" data-name="${escapeHtml(a.name)}" data-id="${a.id}"
                 style="padding:10px 12px;border-radius:var(--radius-sm);cursor:pointer">
              <div style="font-weight:500">${escapeHtml(a.name)}</div>
              ${genres ? `<div style="font-size:12px;color:var(--color-text-muted);margin-top:2px">${escapeHtml(genres)}</div>` : ''}
            </div>
          `;
        }).join('')}
      </div>
    `;
    results.querySelectorAll('.similar-search-item').forEach(el => {
      el.onmouseenter = () => { el.style.background = 'var(--color-elevated)'; };
      el.onmouseleave = () => { el.style.background = 'transparent'; };
      el.onclick = () => pickSourceArtist(el.dataset.name);
    });
  } catch (e) {
    results.innerHTML = `<div style="color:var(--color-error);padding:8px 0">${escapeHtml(e.message)}</div>`;
  }
}

// v=399 (tanda 167): Deezer no contestó. No es «no tiene»: se dice, con «Reintentar» y el crudo en la consola.
function pintarSinRespuesta(el, error, reintentar) {
  console.warn('[similar] Deezer no contestó:', error);
  el.innerHTML = `
    <div class="card" data-similar-fallo>
      <p style="margin-bottom:12px">${TEXTO_DEEZER_NO_CONTESTA}</p>
      <button class="btn btn-secondary btn-sm" id="similar-retry-btn">Reintentar</button>
    </div>`;
  document.getElementById('similar-retry-btn').onclick = reintentar;
}

async function pickSourceArtist(name) {
  const ruta = vigilarRuta();
  sourceArtist = name;
  similarList = [];
  // Vigente la ruta, y que mientras tanto no se haya elegido a otro.
  const vale = () => ruta.vigente() && sourceArtist === name;
  document.getElementById('similar-search-input').value = name;
  document.getElementById('similar-search-results').innerHTML = '';

  const panel = document.getElementById('similar-panel');
  panel.innerHTML = `<div class="empty-state"><div class="spinner spinner-lg"></div><div style="margin-top:16px">Buscando artistas parecidos en Deezer...</div></div>`;

  // Los ocultos desde la playlist, recién ACÁ y no en `render()`.
  //
  // ⚠️ Es lo que mantiene a #similar en 0 peticiones al abrirse, que es lo que
  // dice la tabla de costos de CLAUDE.md. Buscar un artista ya es un acto
  // explícito del usuario (y ya cuesta un `/search`), así que es el momento
  // correcto para reconciliar; en `render()` le habría puesto un coste fijo a
  // una vista que hoy es gratis. Mismo criterio que #recs, que lo llama dentro
  // de `run()` y no al pintar.
  artistasOcultos.ready().then(() => {
    if (ruta.vigente() && similarList.length && document.getElementById('similar-panel')) renderSimilarGrid();
  }).catch(() => {});

  let esta, lista;
  try {
    esta = await buscarArtista(name);
    if (!vale()) return;
    lista = esta ? await getSimilarArtists(name, 50) : [];
  } catch (e) {
    if (vale()) pintarSinRespuesta(panel, e, () => pickSourceArtist(name));
    return;
  }
  if (!vale()) return;
  if (!lista.length) {
    panel.innerHTML = `<div class="card"><p>${esta ? 'Deezer no tiene artistas parecidos a' : 'Deezer no encuentra a'} «${escapeHtml(name)}».</p></div>`;
    return;
  }
  similarList = lista;
  renderSimilarGrid();
}

function renderSimilarGrid() {
  const panel = document.getElementById('similar-panel');
  // La poda que Ian pidió (04/10, punto 10): los artistas ocultos no vuelven a
  // salir entre los similares, de ninguna búsqueda. `artistaEstaOculto` lee del
  // caché local, así que filtrar acá cuesta 0 peticiones.
  const visibles = similarList
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => artistaEstaOculto(a.name) === viendoOcultos);

  panel.innerHTML = `
    <div class="similar-grid-head">
      <div style="color:var(--color-text-secondary);font-size:14px">
        ${viendoOcultos
          ? `${visibles.length} de los similares a <strong>${escapeHtml(sourceArtist)}</strong> están ocultos.`
          : `${visibles.length} artistas similares a <strong>${escapeHtml(sourceArtist)}</strong>. Elige uno para ver sus top tracks.`}
      </div>
      ${botonArtistasOcultosHtml('similar-ocultos', { mirando: viendoOcultos })}
    </div>
    ${visibles.length ? `<div class="smart-grid smart-grid-compact">
      ${visibles.map(({ a, i }) => `
        <div class="smart-card art-card-pick-wrap">
          <button type="button" class="art-card-pick" data-idx="${i}" title="Ver top tracks">
            <div class="smart-card-title" style="font-size:15px">${escapeHtml(a.name)}</div>
          </button>
          <div class="art-card-footer">
            <span class="smart-card-meta">Parecido n.º ${a.puesto}</span>
            ${botonMenuArtistaHtml(a.name)}
          </div>
        </div>
      `).join('')}
    </div>` : `<div class="card"><p>${viendoOcultos
      ? 'No has ocultado a ninguno de estos artistas.'
      : 'Has ocultado a todos los similares de este artista. Mira «Artistas ocultos» para devolver a alguno.'}</p></div>`}
  `;
  // ⚠️ La tarjeta ya NO es un <button> suelto: con el ⋮ dentro habría un botón
  // dentro de otro, que es HTML inválido. Son hermanos, igual que en #recs — y
  // comparten su CSS (`.art-card-*`) en vez de copiarlo.
  panel.querySelectorAll('.art-card-pick').forEach(el => {
    el.onclick = () => pickSimilarArtist(similarList[parseInt(el.dataset.idx)]);
  });
  const btnOcultos = panel.querySelector('#similar-ocultos');
  if (btnOcultos) btnOcultos.onclick = () => { viendoOcultos = !viendoOcultos; renderSimilarGrid(); };
}

async function pickSimilarArtist(artist) {
  const ruta = vigilarRuta();
  currentSimilarPick = artist;
  resolvedTracks = [];
  corte = null;
  pickedUris.clear();

  const panel = document.getElementById('similar-panel');
  panel.innerHTML = `
    <div style="margin-bottom:12px">
      <button class="btn btn-secondary btn-sm" id="similar-back-btn">← Volver a similares</button>
    </div>
    <div class="card" style="margin-bottom:16px">
      <h2 style="margin-bottom:2px">${escapeHtml(artist.name)}</h2>
      <div style="color:var(--color-text-secondary);font-size:14px">Parecido n.º ${artist.puesto} de ${escapeHtml(sourceArtist)}</div>
    </div>
    <div id="similar-tracks"><div class="empty-state"><div class="spinner spinner-lg"></div><div style="margin-top:16px">Buscando top tracks...</div></div></div>
  `;
  document.getElementById('similar-back-btn').onclick = renderSimilarGrid;

  // «Volver a similares», tocar a otro o salir de la ruta: este `#similar-tracks` ya no está en la página.
  const tracksEl = document.getElementById('similar-tracks');
  const vale = () => ruta.vigente() && document.getElementById('similar-tracks') === tracksEl;
  let topTracks;
  try {
    topTracks = await getArtistTopTracks(artist.name, 20, artist.id);
  } catch (e) {
    if (vale()) pintarSinRespuesta(tracksEl, e, () => pickSimilarArtist(artist));
    return;
  }
  if (!vale()) return;
  if (topTracks.length === 0) {
    tracksEl.innerHTML = `<div class="card"><p>Deezer no tiene temas de «${escapeHtml(artist.name)}».</p></div>`;
    return;
  }
  await resolveTracksOnSpotify(topTracks, tracksEl, vale);
}

async function resolveTracksOnSpotify(topTracks, tracksEl, vale) {
  tracksEl.innerHTML = `<div class="empty-state"><div class="spinner spinner-lg"></div><div style="margin-top:16px">Buscando en Spotify (0/${topTracks.length})...</div></div>`;

  resolvedTracks = [];
  for (let i = 0; i < topTracks.length; i++) {
    const t = topTracks[i];
    // T164: un error no es «sin match» (hasta v=400 se pintaba así, y se seguía pidiendo): se para en el primero y se dice.
    // La búsqueda no es la de `util/resolver-tema.js` a propósito: esa no trae `albumTotal`, que acá avisa que es un single.
    let hit = null, error = null;
    try {
      // Mismo apóstrofo que rompía #recs: `track:"Can't Feel My Face"` devuelve
      // 0 resultados y el tema caía en «sin match». Se limpia la query y se
      // verifica el candidato contra el nombre real, que es lo que la query
      // laxa deja de garantizar (ver `limpiaParaQuery` en util/track-match.js).
      const q = `track:"${limpiaParaQuery(t.name)}" artist:"${limpiaParaQuery(t.artist)}"`;
      const data = await spotifyFetch(`/search?q=${encodeURIComponent(q)}&type=track&limit=5`);
      hit = (data.tracks?.items || []).find(c =>
        titleMatches(t.name, c.name) && artistMatches(t.artist, (c.artists || []).map(a => a.name).join(', '))) || null;
    } catch (e) {
      error = e || new Error('sin motivo');
    }
    if (!vale()) return;
    if (error) {
      console.warn('[similar] Spotify dejó de contestar al resolver los temas:', error);
      corte = { tipo: 'error', busquedas: i + 1, error, sinResolver: topTracks.slice(i).map((x) => x.name) };
      break;
    }
    if (hit) {
      const artistas = (hit.artists || []).map(a => a.name).filter(Boolean);
      resolvedTracks.push({
        uri: hit.uri,
        trackId: hit.id,
        name: hit.name,
        artist: artistas.join(', '),
        // La lista entera, no el string unido — la cadena de proveedores de
        // preview acepta el match si coincide CUALQUIER artista (v=142).
        artistList: artistas,
        album: hit.album?.name,
        albumId: hit.album?.id,
        albumTotal: hit.album?.total_tracks,
        image: hit.album?.images?.[hit.album.images.length - 1]?.url,
        imageBig: hit.album?.images?.[0]?.url,
        matched: true,
      });
    } else {
      resolvedTracks.push({ uri: null, name: t.name, artist: t.artist, matched: false });
    }
    tracksEl.querySelector('.empty-state div:last-child').textContent = `Buscando en Spotify (${i + 1}/${topTracks.length})...`;
  }

  renderResolvedTracks();
}

function filaPorId(id) {
  return resolvedTracks.find(t => t.matched && t.trackId === id) || null;
}

// ── Preview ──────────────────────────────────────────────────────────────────
// La misma cadena de proveedores que #recs (iTunes → Deezer → embed de
// Spotify), con el mismo componente global de audio.
async function onPlayClick(r) {
  const res = await togglePreview(`similar:${r.trackId}`, () => getPreview({
    name: r.name,
    artists: r.artistList,
    spotifyId: r.trackId || undefined,
  }));
  if (res === null) showToast(`Sin preview disponible de «${r.name}»`, 'info');
}

document.addEventListener('previewchange', (e) => {
  paintPlayingCard(document.getElementById('similar-tracks'), 'similar', e.detail);
});

// Una fila es un `<label>` que ENVUELVE el checkbox, así que un click en
// cualquier descendiente lo tilda aunque el descendiente tenga su propio
// handler. Para las acciones que NO son marcar hace falta `preventDefault()`
// ADEMÁS de `stopPropagation()` (v=164, mismo gotcha que #recs).
function accionesDeFila(tracksEl) {
  tracksEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-accion]');
    if (!btn || !tracksEl.contains(btn)) return;
    e.preventDefault();
    e.stopPropagation();
    const fila = e.target.closest('[data-id]');
    const r = fila && filaPorId(fila.dataset.id);
    if (!r) return;
    if (btn.dataset.accion === 'play') { onPlayClick(r); return; }
    if (btn.dataset.accion === 'ficha') {
      openTrackCard({ id: r.trackId, name: r.name, artists: r.artistList, album: r.album, img: r.imageBig || r.image });
      return;
    }
    if (btn.dataset.accion === 'album') {
      openAlbumCard({
        name: r.album, artist: r.artistList?.[0] || r.artist, albumId: r.albumId, img: r.imageBig || r.image,
        acciones: accionesDeAlbum(r),
      });
    }
  });
}

// «Guardar álbum» dentro de la ficha (v=275). No reimplementa el guardado: llama
// a `guardarLanzamientoConAviso`, el MISMO que usan `#new-releases` y
// `#discover-artists`, así que el destino y los avisos son los de siempre: desde
// v=301, la biblioteca de álbumes para todo, también para un single (hasta v=300
// el single iba a la playlist «fonoteca · sin escuchar»).
//
// A diferencia de esas dos vistas, acá el botón no vive en una tarjeta de la
// grilla —no hay nada que apretar detrás— y es una ESCRITURA en la cuenta de
// Spotify: por eso pide confirmación antes y dice adónde va.
export function accionesDeAlbum(r) {
  if (!r.albumId || !r.album) return [];
  return [{
    label: 'Guardar álbum',
    title: 'Guarda el álbum entero en tu biblioteca de Spotify (no toca tus me gusta)',
    onClick: ({ cerrar }) => guardarAlbumDeFila(r, cerrar),
  }];
}

function textoConfirmarGuardado(r) {
  const nombre = `«${escapeHtml(r.album)}»`;
  const quien = r.artistList?.[0] || r.artist;
  const de = quien ? ` de ${escapeHtml(quien)}` : '';
  const n = Number(r.albumTotal) || 0;
  if (n && !esEPoAlbum(n)) {
    return `Vas a guardar ${nombre}${de} en tu biblioteca de álbumes de Spotify. `
      + `Es un single (${n} ${n === 1 ? 'pista' : 'pistas'}). No toca tus me gusta.`;
  }
  return `Vas a guardar ${nombre}${de} en tu biblioteca de álbumes de Spotify. No toca tus me gusta.`;
}

async function guardarAlbumDeFila(r, cerrar) {
  const ok = await alertModal('Guardar álbum', textoConfirmarGuardado(r), { confirmText: 'Guardar' });
  if (!ok) return;
  try {
    await guardarLanzamientoConAviso({ id: r.albumId, name: r.album, total: Number(r.albumTotal) || 0 });
    cerrar?.();
  } catch (e) {
    showToast('Error al guardar: ' + e.message, 'error');
  }
}

function filaHtml(t) {
  if (!t.matched) {
    return `
      <div class="pretty-check-row" style="opacity:0.5">
        <div style="width:40px;height:40px;background:var(--color-elevated);border-radius:var(--radius-sm);display:flex;align-items:center;justify-content:center;font-size:12px;color:var(--color-text-muted)">?</div>
        <div style="flex:1;min-width:0">
          <div style="font-size:14px">${escapeHtml(t.name)}</div>
          <div style="font-size:12px;color:var(--color-text-muted)">${escapeHtml(t.artist)} — sin match en Spotify</div>
        </div>
      </div>`;
  }
  const sonando = playingKey() === `similar:${t.trackId}`;
  const pausa = sonando && isPlayingAudio();
  return `
    <label class="pretty-check-row" data-id="${escapeHtml(t.trackId)}">
      <input type="checkbox" class="pretty-check similar-track-check" data-uri="${t.uri}" checked>
      <span class="pretty-check-box"></span>
      ${t.image
        ? `<img src="${t.image}" style="width:40px;height:40px;border-radius:var(--radius-sm);object-fit:cover">`
        : `<div style="width:40px;height:40px;background:var(--color-elevated);border-radius:var(--radius-sm)"></div>`}
      <div style="flex:1;min-width:0">
        <div style="font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(t.name)}</div>
        <div style="font-size:12px;color:var(--color-text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(t.artist)}${t.album ? ` · ${escapeHtml(t.album)}` : ''}</div>
      </div>
      <div class="recs-row-actions">
        <button type="button" class="sc-btn sc-play${sonando ? ' playing' : ''}" data-accion="play"
                title="${pausa ? 'Pausar el preview' : 'Preview de 30 s — no suma reproducciones'}"
                aria-label="${pausa ? 'Pausar preview' : 'Preview'}">${pausa ? iconoPausa(14) : iconoPlay(14)}</button>
        <button type="button" class="sc-btn" data-accion="ficha" title="Ver la ficha del tema" aria-label="Ficha del tema">${iconoFicha(14)}</button>
        ${t.album ? `<button type="button" class="sc-btn" data-accion="album" title="Ver la ficha del álbum" aria-label="Ficha del álbum">${iconoDisco(14)}</button>` : ''}
      </div>
    </label>`;
}

function renderResolvedTracks() {
  const tracksEl = document.getElementById('similar-tracks');
  const matched = resolvedTracks.filter(t => t.matched);
  matched.forEach(t => pickedUris.add(t.uri));

  tracksEl.innerHTML = `
    ${corte ? `<div class="card" data-similar-corte style="margin-bottom:16px"><p>${escapeHtml(textoCorte(corte))}</p>
      <p style="font-size:12px;color:var(--color-text-secondary);margin-top:8px;overflow-wrap:anywhere">${escapeHtml(String(corte.error?.message || corte.error))}</p>
      <p style="font-size:13px;color:var(--color-text-secondary);margin-top:8px">${escapeHtml(textoSinResolver(corte.sinResolver))}</p></div>` : ''}
    <div class="results-summary">
      <div class="stat-card">
        <div class="stat-value">${matched.length}</div>
        <div class="stat-label">Tracks en Spotify</div>
      </div>
      <div class="stat-card">
        <div class="stat-value" style="color:var(--color-text-muted)">${resolvedTracks.length - matched.length}</div>
        <div class="stat-label">Sin match</div>
      </div>
    </div>

    <div style="position:sticky;top:0;z-index:50;background:var(--color-surface);border:1px solid var(--color-border);border-radius:var(--radius-md);padding:12px 16px;margin-bottom:16px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;box-shadow:0 2px 8px rgba(0,0,0,0.2)">
      <div style="font-size:13px;color:var(--color-text-secondary)">
        <strong id="similar-picked-count">${pickedUris.size}</strong> tracks seleccionados
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-secondary btn-sm" id="similar-clear-btn">Deseleccionar todo</button>
        <button class="btn btn-primary" id="similar-create-btn">Crear playlist</button>
      </div>
    </div>

    ${resolvedTracks.some(t => !t.matched) ? `
      <div style="font-size:12px;color:var(--color-text-muted);margin-bottom:8px">
        "Sin match" = el nombre del track en Deezer no coincide con ningún track de Spotify (título distinto, no disponible en tu región, o error tipográfico).
      </div>
    ` : ''}

    <div class="card">
      <div class="tracks-grid">
        ${resolvedTracks.map(filaHtml).join('')}
      </div>
    </div>
  `;

  accionesDeFila(tracksEl);

  tracksEl.querySelectorAll('.similar-track-check').forEach(box => {
    box.onchange = () => {
      if (box.checked) pickedUris.add(box.dataset.uri);
      else pickedUris.delete(box.dataset.uri);
      document.getElementById('similar-picked-count').textContent = pickedUris.size;
    };
  });
  document.getElementById('similar-clear-btn').onclick = () => {
    pickedUris.clear();
    tracksEl.querySelectorAll('.similar-track-check').forEach(b => { b.checked = false; });
    document.getElementById('similar-picked-count').textContent = 0;
  };
  document.getElementById('similar-create-btn').onclick = createPlaylistFromPicks;
}

async function createPlaylistFromPicks() {
  if (pickedUris.size === 0) {
    showToast('No seleccionaste ningún track', 'error');
    return;
  }
  const uris = [...pickedUris];
  const suggested = `Similar a ${sourceArtist}: ${currentSimilarPick.name}`;
  const name = await promptPlaylistName(suggested, { trackCount: uris.length });
  if (!name) return;

  try {
    showProgress(`Creando "${name}"...`, 0, uris.length);
    const playlist = await createPlaylist(name, `Descubrimiento por artistas similares`, false);
    showProgress('Agregando tracks...', 0, uris.length);
    await addTracksToPlaylist(playlist.id, uris);
    invalidatePlaylistsCache();
    hideProgress();
    showToast(`Playlist "${name}" creada`, 'success');
  } catch (e) {
    hideProgress();
    showToast('Error: ' + e.message, 'error');
  }
}
