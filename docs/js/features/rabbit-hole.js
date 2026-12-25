import { spotifyFetch, createPlaylist, addTracksToPlaylist, invalidatePlaylistsCache } from '../api.js?v=399';
import { hasKey, setKey, getTopArtistsByTag, getArtistTopTracks, getArtistTopTags, TEXTO_PRO } from '../api/lastfm.js?v=399';
import { showProgress, hideProgress, promptPlaylistName, escapeHtml, pageHeader } from '../ui/components.js?v=399';
import { showToast } from '../ui/toast.js?v=399';
import { vigilarRuta } from '../util/vigencia-ruta.js?v=399';
import { CODIGO_PRO } from '../util/generos-escaneo.js?v=399';
import { limpiaParaQuery, titleMatches, artistMatches } from '../util/track-match.js?v=399';

const SUGGESTED_TAGS = [
  'rock', 'indie', 'hip-hop', 'electronic', 'pop', 'metal',
  'jazz', 'ambient', 'shoegaze', 'punk', 'house', 'techno',
  'reggaeton', 'trap', 'r&b', 'soul', 'folk', 'post-punk',
];

let currentTag = null;
let artistList = [];
let currentArtistPick = null;
let resolvedTracks = [];
const pickedUris = new Set();

export function render(container) {
  container.innerHTML = `
    ${pageHeader({ title: 'Rabbit hole por género' })}
    <div id="rabbit-content"></div>
  `;

  if (!hasKey()) {
    renderKeySetup();
    return;
  }
  renderTagInput();
}

function renderKeySetup() {
  const content = document.getElementById('rabbit-content');
  content.innerHTML = `
    <div class="card" style="max-width:480px">
      <h3 style="margin-bottom:8px">Configura tu Last.fm API key</h3>
      <p style="color:var(--color-text-secondary);font-size:14px;margin-bottom:16px">
        Sácala en <a href="https://www.last.fm/api/account/create" target="_blank" style="color:var(--color-accent)">last.fm/api/account/create</a>.
      </p>
      <input type="text" id="lastfm-key-input" placeholder="API key" autocomplete="off"
             style="width:100%;padding:10px;background:var(--color-elevated);border:1px solid var(--color-border);border-radius:var(--radius-sm);color:var(--color-text);font-family:monospace;font-size:14px;margin-bottom:12px">
      <button class="btn btn-primary" id="lastfm-key-save" style="width:100%">Guardar</button>
    </div>
  `;
  document.getElementById('lastfm-key-save').onclick = () => {
    const val = document.getElementById('lastfm-key-input').value.trim();
    if (val.length < 20) {
      showToast('Key inválida', 'error');
      return;
    }
    setKey(val);
    renderTagInput();
  };
}

function renderTagInput() {
  currentTag = null;
  artistList = [];
  const content = document.getElementById('rabbit-content');
  content.innerHTML = `
    <div class="card" style="max-width:640px;margin-bottom:20px">
      <label style="display:block;margin-bottom:8px;font-weight:500">Género / tag</label>
      <div style="display:flex;gap:8px;margin-bottom:12px">
        <input type="text" id="rabbit-tag-input" placeholder="Ej: shoegaze, indie rock, trap"
               style="flex:1;padding:10px;background:var(--color-elevated);border:1px solid var(--color-border);border-radius:var(--radius-sm);color:var(--color-text);font-size:14px">
        <button class="btn btn-primary" id="rabbit-go-btn">Explorar</button>
      </div>
      <div style="font-size:12px;color:var(--color-text-secondary);margin-bottom:6px">Sugeridos:</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        ${SUGGESTED_TAGS.map(t => `
          <button class="btn btn-secondary btn-sm rabbit-tag-chip" data-tag="${escapeHtml(t)}" style="font-size:12px;padding:4px 10px">${escapeHtml(t)}</button>
        `).join('')}
      </div>
    </div>
    <div id="rabbit-panel"></div>
  `;

  const input = document.getElementById('rabbit-tag-input');
  const go = () => {
    const t = input.value.trim();
    if (!t) {
      showToast('Escribe un género', 'error');
      return;
    }
    loadTag(t);
  };
  document.getElementById('rabbit-go-btn').onclick = go;
  input.onkeydown = e => { if (e.key === 'Enter') go(); };
  document.querySelectorAll('.rabbit-tag-chip').forEach(el => {
    el.onclick = () => { input.value = el.dataset.tag; loadTag(el.dataset.tag); };
  });
  input.focus();
}

let relatedTags = [];

const RABBIT_NOISE_TAGS = new Set([
  'seen live', 'favorites', 'favorite', 'favourite', 'favourites',
  'awesome', 'love', 'love it', 'best', 'good', 'amazing',
  'usa', 'american', 'british', 'uk', 'canadian', 'australian',
  'male vocalists', 'female vocalists', 'male vocalist', 'female vocalist',
  'my music', 'my favourite', 'mymusic', 'my favorites', 'spotify',
]);

function tagSleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function computeRelatedTags(currentTagName, artists, ruta = vigilarRuta()) {
  const currentLower = currentTagName.toLowerCase();
  const tagCounts = new Map();
  const sample = artists.slice(0, 8);
  for (const a of sample) {
    try {
      const tags = await getArtistTopTags(a.name);
      tags.slice(0, 5).forEach(t => {
        const key = t.name.toLowerCase();
        if (key === currentLower) return;
        if (RABBIT_NOISE_TAGS.has(key)) return;
        tagCounts.set(key, (tagCounts.get(key) || 0) + 1);
      });
    } catch {}
    // Ocho artistas con 200 ms de pausa: corta entre uno y otro, igual que
    // `scanArtists()` de `#discover-artists`.
    if (!ruta.vigente()) return [];
    await tagSleep(200);
  }
  return [...tagCounts.entries()]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 10)
    .map(([name]) => ({ name }));
}

async function loadTag(tag) {
  // Ver util/vigencia-ruta.js: el `teardown` del router no puede interrumpir un
  // `await` en vuelo, hay que preguntar al volver de cada espera.
  const ruta = vigilarRuta();
  currentTag = tag;
  relatedTags = [];
  const panel = document.getElementById('rabbit-panel');
  panel.innerHTML = `<div class="empty-state"><div class="spinner spinner-lg"></div><div style="margin-top:16px">Buscando top artistas de "${escapeHtml(tag)}"...</div></div>`;

  try {
    artistList = await getTopArtistsByTag(tag, 50);
    if (!ruta.vigente()) return;
    if (artistList.length === 0) {
      panel.innerHTML = `<div class="card"><p>Last.fm no tiene artistas para el tag "${escapeHtml(tag)}". Prueba con otro nombre.</p></div>`;
      return;
    }
    renderArtistGrid(ruta);
    computeRelatedTags(tag, artistList, ruta).then(rt => {
      relatedTags = rt;
      if (!ruta.vigente()) return;
      const holder = document.getElementById('rabbit-related-holder');
      if (holder && rt.length > 0) {
        holder.innerHTML = `
          <div style="font-size:12px;color:var(--color-text-secondary);margin-bottom:6px">Géneros parecidos:</div>
          <div style="display:flex;flex-wrap:wrap;gap:6px">
            ${rt.map(t => `
              <button class="btn btn-secondary btn-sm rabbit-related-chip" data-tag="${escapeHtml(t.name)}" style="font-size:12px;padding:4px 10px">${escapeHtml(t.name)}</button>
            `).join('')}
          </div>
        `;
        holder.querySelectorAll('.rabbit-related-chip').forEach(el => {
          el.onclick = () => {
            const input = document.getElementById('rabbit-tag-input');
            if (input) input.value = el.dataset.tag;
            loadTag(el.dataset.tag);
          };
        });
      }
    });
  } catch (e) {
    if (!ruta.vigente()) return;
    if (e.codigo === CODIGO_PRO) {
      console.warn('[rabbit]', e);
      panel.innerHTML = `
        <div class="card" data-rabbit-pro>
          <p style="margin-bottom:12px">${TEXTO_PRO}</p>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <a class="btn btn-secondary btn-sm" href="#similar">Artistas similares</a>
            <a class="btn btn-secondary btn-sm" href="#genre">Por género</a>
          </div>
        </div>`;
      return;
    }
    panel.innerHTML = `<div class="card"><p style="color:var(--color-error)">${escapeHtml(e.message)}</p></div>`;
  }
}

function renderArtistGrid(ruta = vigilarRuta()) {
  if (!ruta.vigente()) return;
  const panel = document.getElementById('rabbit-panel');
  panel.innerHTML = `
    <div style="margin-bottom:8px;color:var(--color-text-secondary);font-size:14px">
      Top ${artistList.length} artistas del género <strong>${escapeHtml(currentTag)}</strong>. Elige uno para ver sus top tracks.
    </div>
    <div id="rabbit-related-holder" style="margin-bottom:16px">
      ${relatedTags.length > 0 ? `
        <div style="font-size:12px;color:var(--color-text-secondary);margin-bottom:6px">Géneros parecidos:</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px">
          ${relatedTags.map(t => `
            <button class="btn btn-secondary btn-sm rabbit-related-chip" data-tag="${escapeHtml(t.name)}" style="font-size:12px;padding:4px 10px">${escapeHtml(t.name)}</button>
          `).join('')}
        </div>
      ` : ''}
    </div>
    <div class="smart-grid smart-grid-compact">
      ${artistList.map((a, i) => `
        <button class="smart-card rabbit-artist-card" data-idx="${i}">
          <div class="smart-card-title" style="font-size:15px">${escapeHtml(a.name)}</div>
          <div class="smart-card-meta">#${i + 1}</div>
        </button>
      `).join('')}
    </div>
  `;
  panel.querySelectorAll('.rabbit-artist-card').forEach(el => {
    el.onclick = () => pickArtist(artistList[parseInt(el.dataset.idx)]);
  });
  panel.querySelectorAll('.rabbit-related-chip').forEach(el => {
    el.onclick = () => {
      const input = document.getElementById('rabbit-tag-input');
      if (input) input.value = el.dataset.tag;
      loadTag(el.dataset.tag);
    };
  });
}

async function pickArtist(artist) {
  const ruta = vigilarRuta();
  currentArtistPick = artist;
  resolvedTracks = [];
  pickedUris.clear();

  const panel = document.getElementById('rabbit-panel');
  panel.innerHTML = `
    <div style="margin-bottom:12px">
      <button class="btn btn-secondary btn-sm" id="rabbit-back-btn">← Volver a artistas</button>
    </div>
    <div class="card" style="margin-bottom:16px">
      <h2 style="margin-bottom:2px">${escapeHtml(artist.name)}</h2>
      <div style="color:var(--color-text-secondary);font-size:14px">Top del género <strong>${escapeHtml(currentTag)}</strong></div>
    </div>
    <div id="rabbit-tracks"><div class="empty-state"><div class="spinner spinner-lg"></div><div style="margin-top:16px">Buscando top tracks...</div></div></div>
  `;
  document.getElementById('rabbit-back-btn').onclick = () => renderArtistGrid();

  try {
    const topTracks = await getArtistTopTracks(artist.name, 20);
    if (!ruta.vigente()) return;
    if (topTracks.length === 0) {
      document.getElementById('rabbit-tracks').innerHTML = `<div class="card"><p>Sin top tracks para este artista.</p></div>`;
      return;
    }
    await resolveTracksOnSpotify(topTracks, ruta);
  } catch (e) {
    if (!ruta.vigente()) return;
    document.getElementById('rabbit-tracks').innerHTML = `<div class="card"><p style="color:var(--color-error)">${escapeHtml(e.message)}</p></div>`;
  }
}

async function resolveTracksOnSpotify(topTracks, ruta = vigilarRuta()) {
  if (!ruta.vigente()) return;
  const tracksEl = document.getElementById('rabbit-tracks');
  tracksEl.innerHTML = `<div class="empty-state"><div class="spinner spinner-lg"></div><div style="margin-top:16px">Buscando en Spotify (0/${topTracks.length})...</div></div>`;

  resolvedTracks = [];
  for (let i = 0; i < topTracks.length; i++) {
    const t = topTracks[i];
    try {
      // ⚠️ La misma limpieza y la misma verificación que `#recs` y `#similar`
      // (v=167): el apóstrofo dentro de las comillas rompe la búsqueda de
      // Spotify (`limpiaParaQuery`, `util/track-match.js`), así que cualquier
      // tema con apóstrofo caía en «sin match», que se lee como «Spotify no lo
      // tiene» y no como un bug. Aquella tanda arregló dos de las TRES vistas
      // con esta forma y esta quedó afuera.
      //
      // Y como la query queda más laxa, el resultado se verifica contra el
      // nombre real antes de darlo por bueno — por eso `limit=5` y no 1, que
      // además era `items[0]` a ciegas: el resolutor que no verificaba nada era
      // el que rompía (v=219). No cuesta ninguna petición más.
      const q = `track:"${limpiaParaQuery(t.name)}" artist:"${limpiaParaQuery(t.artist)}"`;
      const data = await spotifyFetch(`/search?q=${encodeURIComponent(q)}&type=track&limit=5`);
      const hit = (data.tracks?.items || []).find(c =>
        titleMatches(t.name, c.name) && artistMatches(t.artist, (c.artists || []).map(a => a.name).join(', ')));
      if (hit) {
        resolvedTracks.push({
          uri: hit.uri,
          name: hit.name,
          artist: (hit.artists || []).map(a => a.name).join(', '),
          album: hit.album?.name,
          image: hit.album?.images?.[hit.album.images.length - 1]?.url,
          matched: true,
        });
      } else {
        resolvedTracks.push({ uri: null, name: t.name, artist: t.artist, matched: false });
      }
    } catch {
      resolvedTracks.push({ uri: null, name: t.name, artist: t.artist, matched: false });
    }
    // Veinte búsquedas seguidas contra Spotify: el corte va acá, antes de tocar
    // el contador, y no solo al final del bucle.
    if (!ruta.vigente()) return;
    tracksEl.querySelector('.empty-state div:last-child').textContent = `Buscando en Spotify (${i + 1}/${topTracks.length})...`;
  }

  renderResolvedTracks(ruta);
}

function renderResolvedTracks(ruta = vigilarRuta()) {
  if (!ruta.vigente()) return;
  const tracksEl = document.getElementById('rabbit-tracks');
  const matched = resolvedTracks.filter(t => t.matched);
  matched.forEach(t => pickedUris.add(t.uri));

  tracksEl.innerHTML = `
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
        <strong id="rabbit-picked-count">${pickedUris.size}</strong> tracks seleccionados
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-secondary btn-sm" id="rabbit-clear-btn">Deseleccionar todo</button>
        <button class="btn btn-primary" id="rabbit-create-btn">Crear playlist</button>
      </div>
    </div>

    ${resolvedTracks.some(t => !t.matched) ? `
      <div style="font-size:12px;color:var(--color-text-muted);margin-bottom:8px">
        "Sin match" = el nombre del track en Last.fm no coincide con ningún track de Spotify.
      </div>
    ` : ''}

    <div class="card">
      ${resolvedTracks.map(t => t.matched ? `
        <label class="pretty-check-row">
          <input type="checkbox" class="pretty-check rabbit-track-check" data-uri="${t.uri}" checked>
          <span class="pretty-check-box"></span>
          ${t.image ? `<img src="${t.image}" style="width:40px;height:40px;border-radius:var(--radius-sm);object-fit:cover">` : `<div style="width:40px;height:40px;background:var(--color-elevated);border-radius:var(--radius-sm)"></div>`}
          <div style="flex:1;min-width:0">
            <div style="font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(t.name)}</div>
            <div style="font-size:12px;color:var(--color-text-secondary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(t.artist)}${t.album ? ` · ${escapeHtml(t.album)}` : ''}</div>
          </div>
        </label>
      ` : `
        <div class="pretty-check-row" style="opacity:0.5">
          <div style="width:40px;height:40px;background:var(--color-elevated);border-radius:var(--radius-sm);display:flex;align-items:center;justify-content:center;font-size:12px;color:var(--color-text-muted)">?</div>
          <div style="flex:1;min-width:0">
            <div style="font-size:14px">${escapeHtml(t.name)}</div>
            <div style="font-size:12px;color:var(--color-text-muted)">${escapeHtml(t.artist)} — sin match en Spotify</div>
          </div>
        </div>
      `).join('')}
    </div>
  `;

  tracksEl.querySelectorAll('.rabbit-track-check').forEach(box => {
    box.onchange = () => {
      if (box.checked) pickedUris.add(box.dataset.uri);
      else pickedUris.delete(box.dataset.uri);
      document.getElementById('rabbit-picked-count').textContent = pickedUris.size;
    };
  });
  document.getElementById('rabbit-clear-btn').onclick = () => {
    pickedUris.clear();
    tracksEl.querySelectorAll('.rabbit-track-check').forEach(b => { b.checked = false; });
    document.getElementById('rabbit-picked-count').textContent = 0;
  };
  document.getElementById('rabbit-create-btn').onclick = createPlaylistFromPicks;
}

async function createPlaylistFromPicks() {
  if (pickedUris.size === 0) {
    showToast('No seleccionaste ningún track', 'error');
    return;
  }
  const uris = [...pickedUris];
  const suggested = `${currentTag}: ${currentArtistPick.name}`;
  const name = await promptPlaylistName(suggested, { trackCount: uris.length });
  if (!name) return;

  try {
    showProgress(`Creando "${name}"...`, 0, uris.length);
    const playlist = await createPlaylist(name, `Rabbit hole vía Last.fm`, false);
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
