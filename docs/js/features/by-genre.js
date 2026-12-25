import { getAllLikedTracks, createPlaylist, addTracksToPlaylist, invalidatePlaylistsCache, exportAllData, importAllData, TEXTOS_LIKES_SIN_IMPORTAR, getCurrentUserId, getBestAvailableLikes } from '../api.js?v=399';
import { hasKey, setKey, getArtistTopTags, getCachedTags, setCachedTags, mergeCachedTags, cargarEtiquetas, contarEtiquetasGuardadas, TEXTO_PRO } from '../api/lastfm.js?v=399';
import { CODIGO_PRO } from '../util/generos-escaneo.js?v=399';
import * as statsfm from '../api/statsfm.js?v=399';
import { getGenresForArtist as mbGetGenres } from '../api/musicbrainz.js?v=399';
import { showProgress, hideProgress, progressController, isCancelled, promptPlaylistName, alertModal, confirmModal, escapeHtml, pageHeader } from '../ui/components.js?v=399';
import { showToast } from '../ui/toast.js?v=399';
import { openModal, closeTop } from '../ui/modal-stack.js?v=399';
import { bucketFor } from '../util/genre-reason.js?v=399';
import { openGenreAudit } from './genre-detail.js?v=399';
import { prefKey, migratePrefKey } from '../storage.js?v=399';
import { pedirYCachear, CUALQUIER_RESPUESTA } from '../util/cache-solo-exitos.js?v=399';

const NOISE_TAGS = new Set([
  'seen live', 'favorites', 'favorite', 'favourite', 'favourites',
  'awesome', 'love', 'love it', 'best', 'good', 'amazing', 'good music',
  'usa', 'american', 'british', 'uk', 'canadian', 'australian',
  'male vocalists', 'female vocalists', 'male vocalist', 'female vocalist',
  'my music', 'my favourite', 'mymusic', 'my favorites',
  'my favourite artists', 'spotify', 'my top songs', 'x factor',
  'racism', 'racist', 'woman beater', 'wife beater', 'misogyny',
  'misogynistic', 'sexist', 'sexism', 'homophobic', 'homophobia',
  'nazi', 'fascist', 'edgy', 'problematic',
  'overrated', 'underrated', 'guilty pleasure',
  'cool', 'chill', 'vibes', 'mood', 'nostalgia', 'nostalgic',
  'legend', 'legends', 'goat', 'king', 'queen',
  'catchy', 'smooth', 'dreamy', 'mellow', 'romantic', 'sexy', 'sweet',
  'ass', 'scat', 'swag', 'peak', 'hard', 'burger', 'sleazepop',
  'live', 'cover', 'covers', 'to tag', 'love at first listen',
  'under 500 listeners', 'disney', 'boyband', 'boybands', 'girl groups',
  'rutracker', 'us',
  'biracial', 'white rapper', 'white boi', 'bald', 'pelado', 'calvo',
  'boliche', 'previa', 'fiesta', 'joda', 'que paso tan asustado',
  'rich parents', 'chetocore', 'palermo', 'palermitano', 'rally house',
  'oway', 'peak', '4et', 'six20', 'stepteam', 'troop', 'bald', 'ovo',
  'ysl', 'ofwgkta', 'homixide gang', 'rip gang', 'steezemusik',
  'kanye west', 'travis scott', 'chris brown', 'ariana grande',
  'one direction', '5 seconds of summer', 'jason derulo', 'demi lovato',
  'kid rock', 'young thug', 'quavo', 'leo larregui', 'lil yachty',
  'mf doom', 'lucki', 'whitney houston', 'jay-z', 'rihanna',
  'justin bieber', 'the intruders', 'mint condition', 'slowsilver03',
  'glo', 'pimmie',
  'argentina', 'canada', 'spain', 'puerto rico', 'atlanta', 'new york',
  'texas', 'chile', 'brazil', 'colombia', 'venezuela', 'uruguay',
  'mexico', 'los angeles', 'compton', 'philadelphia', 'california',
  'houston', 'chicago', 'detroit', 'arizona', 'north carolina',
  'new zealand', 'ohio', 'indiana', 'florida', 'georgia', 'virginia',
  'west coast', 'east coast', 'pittsburgh', 'new jersey', 'sweden',
  'swedish', 'japan', 'japanese', 'korea', 'korean', 'france', 'french',
  'germany', 'german', 'italy', 'italian', 'russia', 'russian',
  'india', 'indian', 'irish', 'scottish', 'polish', 'norwegian',
  'danish', 'icelandic', 'dutch', 'nigeria', 'nigerian', 'kenyan',
  'congolese', 'zimbabwe', 'mexican', 'jamaican', 'jamaica', 'cuba',
  'cuban', 'puerto rican', 'united states', 'united kingdom', 'australia',
  'brazilian', 'latino', 'latin american', 'world', 'baltimore rap',
  'malianteo', 'los patos feos', 'neoperreo',
]);

const TOP_TAGS_PER_ARTIST = 5;
const MIN_TRACKS_PER_GENRE = 5;

let likes = [];
let artistToTags = new Map();
let genreMap = new Map();
let selectedTags = new Set();
let genreFilter = '';
// Claves de preferencia por usuario (v=183): con `prefKey()`, migradas la
// primera vez que se leen — ver storage.js.
const GROUPS_KEY = 'genre_groups_mode';
let groupsMode = false;
function migrarPrefsGenre() {
  migratePrefKey(GROUPS_KEY);
  migratePrefKey(SORT_KEY);
  migratePrefKey(HIDDEN_KEY);
  groupsMode = localStorage.getItem(prefKey(GROUPS_KEY)) === '1';
}
const SORT_KEY = 'genre_sort_mode';
const VALID_SORTS = new Set(['count-desc', 'count-asc', 'name-asc']);
function getSortMode() {
  const v = localStorage.getItem(prefKey(SORT_KEY));
  return VALID_SORTS.has(v) ? v : 'count-desc';
}
function setSortMode(v) {
  if (VALID_SORTS.has(v)) localStorage.setItem(prefKey(SORT_KEY), v);
}

// Tags ocultos a mano por el usuario (además de NOISE_TAGS hardcodeado):
// para tapar basura nueva sin esperar un deploy. Persiste en localStorage.
const HIDDEN_KEY = 'genre_hidden_tags';
function getHiddenTags() {
  try { return new Set(JSON.parse(localStorage.getItem(prefKey(HIDDEN_KEY)) || '[]')); } catch { return new Set(); }
}
function saveHiddenTags(set) {
  try { localStorage.setItem(prefKey(HIDDEN_KEY), JSON.stringify([...set])); } catch { /* ignora */ }
}

export function render(container) {
  likes = [];
  artistToTags = new Map();
  genreMap = new Map();
  selectedTags = new Set();
  migrarPrefsGenre();

  container.innerHTML = `
    ${pageHeader({ title: 'Clasificar por género' })}
    <div id="genre-content"></div>
  `;

  if (!hasKey()) {
    renderKeySetup();
    return;
  }
  renderStartScreen();
}

async function renderStartScreen() {
  const content = document.getElementById('genre-content');
  content.innerHTML = `<div class="empty-state"><div class="spinner spinner-lg"></div><div style="margin-top:16px">Leyendo caché local...</div></div>`;

  // v=312: las etiquetas viven en IndexedDB, por usuario y sin caducidad; se traen
  // una vez a memoria y de ahí en adelante se leen sincrónicas. Cuesta el `/me` de
  // `getCurrentUserId()` (memoizado): abrir `#genre` pasó de 0 a 1 `/me`.
  //
  // v=próxima (tanda 86): si `cargarEtiquetas()` falla, la pantalla LO DICE y no ofrece
  // analizar, como `#generos`. Hasta acá el `catch` solo avisaba por consola y la pantalla
  // seguía con «0 artistas con tags» y «Ver mis géneros»: con el almacén sin cargar
  // `guardar()` no escribe, así que analizar gastaba peticiones a Last.fm que no quedaban
  // guardadas (un resultado de dominio tapando un error de la app, v=154).
  let sinAlmacen = false;
  try {
    await cargarEtiquetas(await getCurrentUserId());
  } catch (e) {
    console.warn('[genre] no se pudieron leer las etiquetas guardadas:', e?.message || e);
    sinAlmacen = true;
  }
  const cachedTagsCount = contarEtiquetasGuardadas();
  const { items: cachedLikes } = await getBestAvailableLikes();
  const hasLikes = cachedLikes.length > 0;

  if (sinAlmacen) {
    renderStartScreenSinAlmacen(content, hasLikes);
    return;
  }

  const intro = hasLikes
    ? `Tienes <strong>${cachedLikes.length.toLocaleString('es-ES')}</strong> likes y <strong>${cachedTagsCount.toLocaleString('es-ES')}</strong> artistas con tags cacheados. Ya puedes ver tus géneros.`
    : `Tienes <strong>${cachedTagsCount.toLocaleString('es-ES')}</strong> artistas con tags pero <strong>0 likes</strong> cacheados. Carga los likes desde Spotify o importa un JSON previo que los tenga.`;

  const primaryLabel = hasLikes ? 'Ver mis géneros' : 'Cargar mis likes desde Spotify';

  content.innerHTML = `
    <div class="card" style="max-width:640px">
      <h3 style="margin-bottom:8px">¿Cómo quieres arrancar?</h3>
      <p style="color:var(--color-text-secondary);font-size:13px;margin-bottom:16px">${intro}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-primary" id="genre-begin-btn">${primaryLabel}</button>
        <button class="btn btn-secondary" id="genre-preimport-btn">${hasLikes ? 'Importar otro JSON' : 'Importar cache primero'}</button>
        <input type="file" id="genre-preimport-input" accept=".json,application/json" style="display:none">
      </div>
    </div>
  `;

  document.getElementById('genre-begin-btn').onclick = start;
  const preInput = document.getElementById('genre-preimport-input');
  document.getElementById('genre-preimport-btn').onclick = () => preInput.click();
  preInput.onchange = async (e) => {
    const result = await handleImport(e, { skipRefresh: true, returnResult: true });
    if (result && result.likesImported > 0) {
      start();
    } else {
      renderStartScreen();
    }
  };
}

// La pantalla de inicio con el almacén de etiquetas sin cargar (tanda 86). Sin el número de
// artistas con tags (no se sabe) y sin «Ver mis géneros» (lleva a analizar). Importar un JSON
// no depende de las etiquetas y se queda, pero al terminar vuelve a esta pantalla en vez de
// `start()`: `renderStartScreen()` reintenta `cargarEtiquetas()` y, si ahora sale, enseña la de siempre.
function renderStartScreenSinAlmacen(content, hasLikes) {
  content.innerHTML = `
    <div class="card" style="max-width:640px" data-estado="sin-almacen">
      <h3 style="margin-bottom:8px">¿Cómo quieres arrancar?</h3>
      <p style="color:var(--color-text-secondary);font-size:13px;margin-bottom:8px">No se han podido leer las etiquetas de género que ya están guardadas en este navegador.</p>
      <p style="color:var(--color-text-secondary);font-size:13px;margin-bottom:16px">Sin ellas no se puede analizar: se volvería a pedir lo que ya está y no se guardaría. Recarga la página para volver a intentarlo.</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-secondary" id="genre-preimport-btn">${hasLikes ? 'Importar otro JSON' : 'Importar cache primero'}</button>
        <input type="file" id="genre-preimport-input" accept=".json,application/json" style="display:none">
      </div>
    </div>
  `;
  const preInput = document.getElementById('genre-preimport-input');
  document.getElementById('genre-preimport-btn').onclick = () => preInput.click();
  preInput.onchange = async (e) => {
    await handleImport(e, { skipRefresh: true, returnResult: true });
    renderStartScreen();
  };
}

function renderKeySetup() {
  const content = document.getElementById('genre-content');
  content.innerHTML = `
    <div class="card" style="max-width:480px">
      <h3 style="margin-bottom:8px">Configura tu Last.fm API key</h3>
      <input type="text" id="lastfm-key-input" placeholder="API key"
             style="width:100%;padding:10px;background:var(--color-elevated);border:1px solid var(--color-border);border-radius:var(--radius-sm);color:var(--color-text);font-family:monospace;font-size:14px;margin-bottom:12px">
      <button class="btn btn-primary" id="lastfm-key-save" style="width:100%">Guardar</button>
    </div>
  `;
  document.getElementById('lastfm-key-save').onclick = () => {
    const val = document.getElementById('lastfm-key-input').value.trim();
    if (val.length < 20) { showToast('Key inválida', 'error'); return; }
    setKey(val);
    renderStartScreen();
  };
}

// Cuántos artistas tienen etiquetas guardadas, de cualquier fuente.
//
// Hasta v=311 esto contaba las claves del blob crudo, sin mirar el TTL, y no era lo
// mismo que `cachedCount` (los artistas de tus likes con etiquetas frescas): el botón
// «Exportar cache» estuvo atado a ese otro número y quedaba DESHABILITADO con 2.260
// artistas guardados, ninguno vigente. Desde v=312 no hay TTL y los dos miden lo mismo
// salvo que este cuenta a todos, no solo a los de tus likes.
function entradasEnCacheDeTags() {
  return contarEtiquetasGuardadas();
}

async function start() {
  const content = document.getElementById('genre-content');
  content.innerHTML = `<div class="empty-state"><div class="spinner spinner-lg"></div><div style="margin-top:16px">Cargando Liked Songs...</div></div>`;

  const prog = progressController('Cargando likes...');
  try {
    likes = await getAllLikedTracks(({ loaded, total }) => prog.update(loaded, total), { signal: prog.signal });
    prog.done();

    const artistNames = extractUniqueArtists(likes);
    const uncached = artistNames.filter(a => !getCachedTags(a));

    const cachedCount = artistNames.length - uncached.length;
    content.innerHTML = `
      <div class="card" style="margin-bottom:16px">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
          <div>
            <div style="font-size:14px;margin-bottom:4px">${likes.length.toLocaleString('es-ES')} likes · ${artistNames.length} artistas únicos</div>
            <div style="font-size:12px;color:var(--color-text-secondary)">${cachedCount.toLocaleString('es-ES')} ya cacheados · ${uncached.length.toLocaleString('es-ES')} por analizar</div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            ${uncached.length > 0 ? `<button class="btn btn-primary" id="genre-fetch-btn">Analizar ${uncached.length}</button>` : ''}
            <button class="btn btn-secondary" id="genre-show-btn">Ver géneros</button>
          </div>
        </div>
        <div style="display:flex;gap:8px;margin-top:12px;padding-top:12px;border-top:1px solid var(--color-border);flex-wrap:wrap;align-items:center">
          <button class="btn btn-secondary btn-sm" id="genre-export-btn" ${entradasEnCacheDeTags() === 0 && likes.length === 0 ? 'disabled' : ''} title="Baja un JSON con tus likes y todos los tags guardados, también los vencidos">Exportar cache</button>
          <button class="btn btn-secondary btn-sm" id="genre-import-btn">Importar cache</button>
          <input type="file" id="genre-import-input" accept=".json,application/json" style="display:none">
          <button class="btn btn-secondary btn-sm" id="genre-statsfm-btn">${statsfm.hasUsername() ? 'Sync desde Stats.fm' : 'Conectar Stats.fm'}</button>
          <button class="btn btn-secondary btn-sm" id="genre-mb-btn" title="Consulta MusicBrainz para artistas sin género. Rate limit 1 req/seg — tarda ~1 min cada 60 artistas.">Enriquecer sin clasificar (MusicBrainz)</button>
          <span style="font-size:11px;color:var(--color-text-secondary);align-self:center;margin-left:4px">
            Exporta la caché cada tanto. Stats.fm agrega géneros de Spotify sin gastar Last.fm. MusicBrainz completa los que ni Last.fm ni Stats.fm reconocen.
          </span>
        </div>
      </div>
      <div id="genre-progress"></div>
      <div id="genre-results"></div>
    `;

    document.getElementById('genre-show-btn').onclick = showGenres;
    if (uncached.length > 0) {
      document.getElementById('genre-fetch-btn').onclick = () => fetchAllTags(uncached);
    }
    document.getElementById('genre-export-btn').onclick = handleExport;
    const importInput = document.getElementById('genre-import-input');
    document.getElementById('genre-import-btn').onclick = () => importInput.click();
    importInput.onchange = handleImport;
    document.getElementById('genre-statsfm-btn').onclick = handleStatsfm;
    document.getElementById('genre-mb-btn').onclick = handleMusicBrainz;

    if (uncached.length === 0) showGenres();
  } catch (e) {
    hideProgress();
    const msg = isCancelled(e)
      ? 'Carga detenida. Lo que se bajó quedó guardado — entra de nuevo para retomar.'
      : escapeHtml(e.message);
    content.innerHTML = `<div class="card"><p style="color:var(--color-${isCancelled(e) ? 'warning' : 'error'})">${msg}</p></div>`;
  }
}

async function handleExport() {
  let userId = null;
  try { userId = await getCurrentUserId(); } catch {}
  const data = await exportAllData(userId);
  const likesCount = data.likes.items.length;
  const tagsCount = Object.keys(data.tags.entries).length;
  if (likesCount === 0 && tagsCount === 0) {
    showToast('No hay datos para exportar', 'error');
    return;
  }
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const today = new Date().toISOString().slice(0, 10);
  const filename = userId ? `user-${userId}.json` : `spotify-tools-data-${today}.json`;
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`Exportado: ${likesCount.toLocaleString('es-ES')} likes + ${tagsCount.toLocaleString('es-ES')} artistas`, 'success');
}

async function handleMusicBrainz() {
  cachedUnclassified = computeUnclassified();
  const artistsToProcess = new Set();
  cachedUnclassified.forEach(t => {
    const a = t.artists?.[0]?.name;
    if (a) artistsToProcess.add(a);
  });
  const artistList = [...artistsToProcess];

  if (artistList.length === 0) {
    showToast('No hay artistas sin clasificar para consultar en MusicBrainz', 'info');
    return;
  }

  const etaMin = Math.ceil(artistList.length * 1.1 / 60);
  const ok = await alertModal(
    'Enriquecer con MusicBrainz',
    `<p>Se van a consultar <strong>${artistList.length}</strong> artistas sin género en MusicBrainz.</p>
     <p>Rate limit: <strong>1 request/seg</strong>. Tiempo estimado: <strong>~${etaMin} min</strong>.</p>
     <p>Puedes cerrar esta pestaña — el proceso se corta solo. Los resultados se van guardando cada 10 artistas.</p>`,
    { variant: 'info', confirmText: 'Empezar', cancelText: 'Cancelar' }
  );
  if (!ok) return;

  const progressEl = document.getElementById('genre-progress');
  progressEl.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <div id="mb-progress-text" style="margin-bottom:8px;font-size:14px">Empezando...</div>
      <div style="height:8px;background:var(--color-elevated);border-radius:4px;overflow:hidden">
        <div id="mb-progress-bar" style="height:100%;background:var(--color-accent);width:0%;transition:width 0.2s"></div>
      </div>
    </div>
  `;
  const textEl = document.getElementById('mb-progress-text');
  const barEl = document.getElementById('mb-progress-bar');

  let done = 0;
  let hits = 0;
  let notFound = 0;
  let errors = 0;
  const start = Date.now();

  for (const name of artistList) {
    try {
      const r = await mbGetGenres(name);
      if (r.notFound || r.tags.length === 0) {
        notFound++;
        setCachedTags(name, [], 'musicbrainz');
      } else {
        hits++;
        mergeCachedTags(name, r.tags, 'musicbrainz');
      }
    } catch (e) {
      errors++;
      console.warn('MB error', name, e.message);
    }
    done++;
    const pct = ((done / artistList.length) * 100).toFixed(1);
    const elapsed = (Date.now() - start) / 1000;
    const rate = done / elapsed;
    const eta = rate > 0 ? Math.round((artistList.length - done) / rate) : 0;
    textEl.textContent = `${done}/${artistList.length} · ${hits} hits · ${notFound} no encontrados · ${errors} errores · ETA ${formatTime(eta)}`;
    barEl.style.width = `${pct}%`;
  }

  textEl.innerHTML = `<strong>Listo</strong> — ${hits} artistas enriquecidos, ${notFound} sin match en MusicBrainz.`;
  showToast(`MusicBrainz: ${hits} artistas enriquecidos`, 'success');
  refreshHeaderAndGenres();
}

async function handleStatsfm() {
  let username = statsfm.getUsername();
  if (!username) {
    username = await promptStatsfmUsername();
    if (!username) return;
  }

  const progressEl = document.getElementById('genre-progress');
  progressEl.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <div id="statsfm-progress-text" style="font-size:14px">Consultando Stats.fm (${escapeHtml(username)})...</div>
    </div>
  `;
  const textEl = document.getElementById('statsfm-progress-text');

  try {
    const artists = await statsfm.getTopArtists(username, { range: 'lifetime', limit: 1000 });
    if (artists.length === 0) {
      textEl.innerHTML = '<span style="color:var(--color-warning)">Stats.fm no devolvió artistas. ¿El perfil es público?</span>';
      return;
    }

    textEl.textContent = `Mergeando ${artists.length} artistas con la caché local...`;

    let merged = 0;
    let skipped = 0;
    for (const a of artists) {
      const tags = a.genres.map(g => ({ name: g, count: 100 }));
      if (tags.length === 0) { skipped++; continue; }
      mergeCachedTags(a.name, tags, 'statsfm');
      merged++;
    }

    textEl.innerHTML = `<strong>Sync listo</strong> — ${merged} artistas mergeados desde Stats.fm (${skipped} sin géneros).`;
    showToast(`Stats.fm: ${merged} artistas mergeados`, 'success');
    refreshHeaderAndGenres();
  } catch (e) {
    textEl.innerHTML = `<span style="color:var(--color-error)">Error: ${escapeHtml(e.message)}</span>`;
    showToast('Stats.fm falló: ' + e.message, 'error');
  }
}

function promptStatsfmUsername() {
  return new Promise(resolve => {
    let resolved = false;
    const done = val => { if (resolved) return; resolved = true; resolve(val); closeTop(); };
    const overlay = openModal({
      onClose: () => { if (!resolved) { resolved = true; resolve(null); } },
      html: `
      <div class="modal" style="max-width:480px">
        <h3 style="margin-bottom:8px">Conectar Stats.fm</h3>
        <p style="color:var(--color-text-secondary);font-size:13px;margin-bottom:12px">
          Introduce tu username de Stats.fm (el slug de tu URL de perfil, ej: <code>i.an.iam</code> si tu perfil es <code>stats.fm/i.an.iam</code>). No hace falta API key.
        </p>
        <input type="text" id="statsfm-user-input" placeholder="username"
               style="width:100%;padding:10px;background:var(--color-elevated);border:1px solid var(--color-border);border-radius:var(--radius-sm);color:var(--color-text);font-family:monospace;font-size:14px;margin-bottom:12px">
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button class="btn btn-secondary" id="statsfm-cancel">Cancelar</button>
          <button class="btn btn-primary" id="statsfm-save">Guardar</button>
        </div>
      </div>
    `,
    });
    const input = overlay.querySelector('#statsfm-user-input');
    setTimeout(() => input.focus(), 20);

    overlay.querySelector('#statsfm-cancel').onclick = () => done(null);
    overlay.querySelector('#statsfm-save').onclick = () => {
      const v = input.value.trim();
      if (v.length < 2) { showToast('Username inválido', 'error'); return; }
      statsfm.setUsername(v);
      done(v);
    };
    input.onkeydown = e => { if (e.key === 'Enter') overlay.querySelector('#statsfm-save').click(); };
  });
}

function inspectImportPayload(parsed) {
  const likesItems = parsed?.likes?.items;
  const oldFormatItems = parsed?._format === 'spotify-tools-likes' && Array.isArray(parsed?.items) ? parsed.items : null;
  const items = Array.isArray(likesItems) ? likesItems : oldFormatItems;
  const tagsEntries = parsed?.tags?.entries || (parsed?._format === 'spotify-tools-genres' ? parsed.entries : null);
  return {
    hasLikes: Array.isArray(items) && items.length > 0,
    likesCount: Array.isArray(items) ? items.length : 0,
    hasTags: !!tagsEntries && Object.keys(tagsEntries).length > 0,
    tagsCount: tagsEntries ? Object.keys(tagsEntries).length : 0,
  };
}

async function handleImport(e, { skipRefresh = false, returnResult = false } = {}) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return null;

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const inspection = inspectImportPayload(parsed);
    if (!inspection.hasLikes && !inspection.hasTags) {
      showToast('El archivo no tiene ni likes ni tags reconocibles', 'error');
      return null;
    }
    if (!inspection.hasLikes && inspection.hasTags) {
      const ok = await alertModal(
        'Este archivo no tiene likes',
        `<p>El JSON trae <strong>0 tracks</strong> pero sí <strong>${inspection.tagsCount.toLocaleString('es-ES')} artistas con tags</strong>.</p>
         <p>Los tags sirven para clasificar en Por género. Los likes vas a tener que cargarlos aparte desde el Dashboard.</p>`,
        { variant: 'warning', confirmText: 'Importar solo tags', cancelText: 'Cancelar' }
      );
      if (!ok) return null;
    }

    const result = await importAllData(parsed);
    const parts = [];
    if (result.likesImported > 0) parts.push(`${result.likesImported.toLocaleString('es-ES')} likes`);
    if (result.tagsImported > 0) parts.push(`${result.tagsImported} artistas nuevos`);
    if (result.tagsUpdated > 0) parts.push(`${result.tagsUpdated} actualizados`);
    // (v=346) Los me gusta del archivo no entraron: el toast lo dice, y si no entró ninguna otra cosa, en rojo.
    if (result.likesSkipped) {
      const aviso = TEXTOS_LIKES_SIN_IMPORTAR[result.likesSkipped] || 'Los me gusta del archivo no se han importado.';
      showToast(parts.length > 0 ? `${aviso} Importado: ${parts.join(' · ')}` : aviso, parts.length > 0 ? 'info' : 'error');
    } else {
      showToast(parts.length > 0 ? `Importado: ${parts.join(' · ')}` : 'Sin cambios', 'success');
    }
    if (!skipRefresh) refreshHeaderAndGenres();
    return returnResult ? result : null;
  } catch (err) {
    showToast('Error importando: ' + err.message, 'error');
    return null;
  }
}

function refreshHeaderAndGenres() {
  if (likes.length === 0) return;
  const artistNames = extractUniqueArtists(likes);
  const uncached = artistNames.filter(a => !getCachedTags(a));
  const cachedCount = artistNames.length - uncached.length;

  const header = document.querySelector('#genre-content .card');
  if (header) {
    const statusLine = header.querySelector('div > div > div:nth-child(2)');
    if (statusLine) {
      statusLine.innerHTML = `${cachedCount.toLocaleString('es-ES')} ya cacheados · ${uncached.length.toLocaleString('es-ES')} por analizar`;
    }
    const fetchBtn = document.getElementById('genre-fetch-btn');
    if (fetchBtn) {
      if (uncached.length > 0) fetchBtn.textContent = `Analizar ${uncached.length}`;
      else fetchBtn.remove();
    }
    const exportBtn = document.getElementById('genre-export-btn');
    if (exportBtn) exportBtn.disabled = entradasEnCacheDeTags() === 0 && likes.length === 0;
  }
  showGenres();
}

function extractUniqueArtists(items) {
  const set = new Set();
  items.forEach(i => {
    const name = i.track?.artists?.[0]?.name;
    if (name) set.add(name);
  });
  return [...set];
}

async function fetchAllTags(artistNames) {
  const progressEl = document.getElementById('genre-progress');
  const btn = document.getElementById('genre-fetch-btn');
  if (btn) btn.disabled = true;

  progressEl.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <div id="genre-progress-text" style="margin-bottom:8px;font-size:14px">Empezando...</div>
      <div style="height:8px;background:var(--color-elevated);border-radius:4px;overflow:hidden">
        <div id="genre-progress-bar" style="height:100%;background:var(--color-accent);width:0%;transition:width 0.2s"></div>
      </div>
    </div>
  `;
  const textEl = document.getElementById('genre-progress-text');
  const barEl = document.getElementById('genre-progress-bar');

  let done = 0;
  let errors = 0;
  let pidePro = false;
  const start = Date.now();

  for (const name of artistNames) {
    // Un 429 o un corte de red NO se cachea (v=256). Antes el `catch` escribía
    // `setCachedTags(name, [])`, y la caché de etiquetas tenía **30 días de
    // TTL**: un corte a mitad del barrido dejaba a todo el resto de los
    // artistas en «Sin género» por un mes, sin forma de distinguirlo de un
    // artista que de verdad no tiene etiquetas. Desde v=312 no caduca: sería
    // para siempre.
    //
    // Una lista VACÍA sí se cachea, y es correcto: `getArtistTopTags` tira si
    // Last.fm no pudo contestar (`lastfmFetch` mira `data.error`), así que un
    // `[]` solo puede querer decir «este artista no tiene etiquetas con 5 usos
    // o más». Eso es un resultado.
    await pedirYCachear({
      pedir: () => getArtistTopTags(name),
      esResultado: CUALQUIER_RESPUESTA,
      guardar: tags => setCachedTags(name, tags, 'lastfm'),
      alFallar: e => {
        errors++;
        pidePro = e.codigo === CODIGO_PRO;
        console.warn(`[genre] etiquetas de «${name}»:`, e.message);
      },
    });
    // v=399 (tanda 167): el 33 no es de este artista: va a contestar lo mismo por todos. Se para en el
    // primero y no se dice «Listo». Los dos botones que se nombran son los de arriba, con su texto de ahora.
    if (pidePro) {
      const sinAnalizar = artistNames.length - (done - (errors - 1));
      const boton = (id) => `«${escapeHtml(document.getElementById(id)?.textContent || '')}»`;
      textEl.innerHTML = `${TEXTO_PRO} ${sinAnalizar === 1 ? 'Se ha quedado 1 artista' : `Se han quedado ${sinAnalizar.toLocaleString('es-ES')} artistas`} sin analizar.
        Para buscar sus géneros sin Last.fm tienes arriba ${boton('genre-statsfm-btn')} y ${boton('genre-mb-btn')}.`;
      return;
    }
    done++;
    const pct = ((done / artistNames.length) * 100).toFixed(1);
    const elapsed = (Date.now() - start) / 1000;
    const rate = done / elapsed;
    const eta = rate > 0 ? Math.round((artistNames.length - done) / rate) : 0;
    textEl.textContent = `${done}/${artistNames.length} artistas · ${errors} errores · ETA ${formatTime(eta)}`;
    barEl.style.width = `${pct}%`;
    await sleep(200);
  }

  textEl.innerHTML = `<strong>Listo</strong> — ${done} artistas procesados, ${errors} errores.`;
  showGenres();
}

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }
function formatTime(s) {
  const m = Math.floor(s / 60);
  const sec = s % 60;
  return m > 0 ? `${m}m ${sec}s` : `${sec}s`;
}

function buildGenreMap() {
  const map = new Map();
  artistToTags = new Map();

  likes.forEach(item => {
    const track = item.track;
    if (!track?.uri) return;
    const artistName = track.artists?.[0]?.name;
    if (!artistName) return;

    let tags = artistToTags.get(artistName);
    if (tags === undefined) {
      const cached = getCachedTags(artistName) || [];
      tags = cached
        .filter(t => !NOISE_TAGS.has(String(t.name).toLowerCase()))
        .slice(0, TOP_TAGS_PER_ARTIST)
        .map(t => t.name);
      artistToTags.set(artistName, tags);
    }

    const buckets = new Set();
    tags.forEach(tag => {
      // El criterio de reparto vive en util/genre-reason.js, que es el mismo
      // que usa la auditoría para reconstruir por qué entró cada track. Estaba
      // escrito acá a mano; se movió sin cambiarlo (v=222).
      const bucket = bucketFor(tag, groupsMode);
      if (buckets.has(bucket)) return;
      buckets.add(bucket);
      if (!map.has(bucket)) map.set(bucket, []);
      map.get(bucket).push(track);
    });
  });

  return map;
}

function sortGenres(entries) {
  const mode = getSortMode();
  const copy = [...entries];
  if (mode === 'count-asc') copy.sort((a, b) => a[1].length - b[1].length);
  else if (mode === 'name-asc') copy.sort((a, b) => a[0].localeCompare(b[0]));
  else copy.sort((a, b) => b[1].length - a[1].length);
  return copy;
}

let cachedUnclassified = [];

function showGenres() {
  genreMap = buildGenreMap();
  selectedTags = new Set();
  genreFilter = '';
  cachedUnclassified = computeUnclassified();
  const results = document.getElementById('genre-results');

  const allGenres = [...genreMap.entries()].filter(([, tracks]) => tracks.length >= MIN_TRACKS_PER_GENRE);

  if (allGenres.length === 0 && cachedUnclassified.length === 0) {
    results.innerHTML = `<div class="card"><p>No hay géneros con suficientes tracks (mín ${MIN_TRACKS_PER_GENRE}). Puede que necesites correr "Analizar" primero.</p></div>`;
    return;
  }

  const mode = getSortMode();
  results.innerHTML = `
    <div style="display:flex;gap:12px;align-items:center;margin-bottom:12px;flex-wrap:wrap">
      <div style="flex:1;min-width:240px;position:relative">
        <input type="text" id="genre-search-input" placeholder="Buscar género... (ej: rock, hip)"
               style="width:100%;padding:9px 34px 9px 12px;background:var(--color-elevated);border:1px solid var(--color-border);border-radius:var(--radius-sm);color:var(--color-text);font-size:14px">
        <button id="genre-search-clear" title="Limpiar"
                style="position:absolute;right:6px;top:50%;transform:translateY(-50%);background:transparent;border:none;color:var(--color-text-muted);font-size:18px;cursor:pointer;padding:4px 8px;display:none">×</button>
      </div>
      <label class="pill-toggle ${groupsMode ? 'active' : ''}" title="Colapsa géneros parecidos (indie rock + rock argentino + classic rock → 'Rock')">
        <input type="checkbox" id="genre-groups-toggle" ${groupsMode ? 'checked' : ''}>
        <span class="pill-toggle-icon">${groupsMode ? '⚫' : '⚪'}</span>
        <span>Agrupar parecidos</span>
      </label>
      <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
        <span style="font-size:12px;color:var(--color-text-muted);margin-right:4px">Ordenar por:</span>
        <button class="btn btn-secondary btn-sm sort-btn ${mode === 'count-desc' ? 'sort-active' : ''}" data-sort="count-desc" title="Géneros con más canciones arriba">Más canciones</button>
        <button class="btn btn-secondary btn-sm sort-btn ${mode === 'count-asc' ? 'sort-active' : ''}" data-sort="count-asc" title="Géneros con menos canciones arriba">Menos canciones</button>
        <button class="btn btn-secondary btn-sm sort-btn ${mode === 'name-asc' ? 'sort-active' : ''}" data-sort="name-asc" title="Alfabético">A-Z</button>
      </div>
    </div>
    <div id="genre-summary" style="margin-bottom:8px;color:var(--color-text-secondary);font-size:14px"></div>
    <div id="genre-grid-holder"></div>
    <div id="genre-action-bar"></div>
  `;

  const searchInput = document.getElementById('genre-search-input');
  const clearBtn = document.getElementById('genre-search-clear');
  searchInput.addEventListener('input', () => {
    genreFilter = searchInput.value.trim().toLowerCase();
    clearBtn.style.display = genreFilter ? 'block' : 'none';
    renderGrid();
  });
  clearBtn.onclick = () => {
    searchInput.value = '';
    genreFilter = '';
    clearBtn.style.display = 'none';
    renderGrid();
    searchInput.focus();
  };
  results.querySelectorAll('.sort-btn').forEach(btn => {
    btn.onclick = () => {
      setSortMode(btn.dataset.sort);
      results.querySelectorAll('.sort-btn').forEach(b => b.classList.toggle('sort-active', b === btn));
      renderGrid();
    };
  });

  const groupsToggle = document.getElementById('genre-groups-toggle');
  groupsToggle.onchange = (e) => {
    groupsMode = e.target.checked;
    localStorage.setItem(prefKey(GROUPS_KEY), groupsMode ? '1' : '0');
    selectedTags = new Set();
    showGenres();
  };

  renderGrid();
}

function renderGrid() {
  const holder = document.getElementById('genre-grid-holder');
  const summary = document.getElementById('genre-summary');
  if (!holder || !summary) return;

  const hidden = getHiddenTags();
  const allGenres = [...genreMap.entries()].filter(([tag, tracks]) => tracks.length >= MIN_TRACKS_PER_GENRE && !hidden.has(tag));
  const filtered = genreFilter
    ? allGenres.filter(([tag]) => tag.toLowerCase().includes(genreFilter))
    : allGenres;
  const sorted = sortGenres(filtered);
  const showUnclassified = !genreFilter && cachedUnclassified.length > 0;

  const noun = groupsMode ? 'grupos' : 'géneros';
  const hiddenLink = hidden.size
    ? ` · <a href="#" id="genre-hidden-link" style="color:var(--color-accent)">${hidden.size} oculto${hidden.size === 1 ? '' : 's'} (restaurar)</a>`
    : '';
  if (genreFilter) {
    summary.innerHTML = `${sorted.length} de ${allGenres.length} ${noun} coinciden con "${escapeHtml(genreFilter)}"${hiddenLink}`;
  } else {
    summary.innerHTML = (groupsMode
      ? `${allGenres.length} grupos + subgéneros sin agrupar (mín ${MIN_TRACKS_PER_GENRE} tracks). Un track cuenta 1 vez por grupo.`
      : `${allGenres.length} géneros con ${MIN_TRACKS_PER_GENRE}+ tracks. Click para seleccionar uno o varios, después "Crear playlist". El ✕ de cada card lo oculta para siempre.`) + hiddenLink;
  }
  const hiddenLinkEl = document.getElementById('genre-hidden-link');
  if (hiddenLinkEl) hiddenLinkEl.onclick = async (e) => {
    e.preventDefault();
    const ok = await confirmModal(
      'Restaurar géneros ocultos',
      `Vas a volver a mostrar: <strong>${[...hidden].map(escapeHtml).join('</strong>, <strong>')}</strong>`,
      'Restaurar todos'
    );
    if (!ok) return;
    saveHiddenTags(new Set());
    renderGrid();
  };

  if (sorted.length === 0 && !showUnclassified) {
    holder.innerHTML = `<div class="card"><p>Ningún género coincide con "${escapeHtml(genreFilter)}".</p></div>`;
    return;
  }

  holder.innerHTML = `
    <div class="smart-grid" style="padding-bottom:80px">
      ${sorted.map(([tag, tracks]) => `
        <button class="smart-card genre-card ${selectedTags.has(tag) ? 'selected' : ''}" data-tag="${escapeHtml(tag)}">
          <span class="genre-hide-btn" title="Ocultar este género para siempre">✕</span>
          <div class="smart-card-title" style="font-size:15px;text-transform:capitalize">${escapeHtml(tag)}</div>
          <div class="smart-card-meta">${tracks.length.toLocaleString('es-ES')} tracks · <span class="genre-audit-btn" title="Ver qué canciones metió adentro y por qué">auditar</span></div>
        </button>
      `).join('')}
      ${showUnclassified ? `
        <button class="smart-card genre-card" id="unclassified-card" style="border-color:var(--color-warning);border-style:dashed">
          <div class="smart-card-title" style="font-size:15px;color:var(--color-warning)">Sin clasificar</div>
          <div class="smart-card-meta">${cachedUnclassified.length.toLocaleString('es-ES')} tracks</div>
        </button>
      ` : ''}
    </div>
  `;

  holder.querySelectorAll('.genre-card:not(#unclassified-card)').forEach(el => {
    el.onclick = () => toggleTag(el);
  });
  // «auditar» vive DENTRO de la tarjeta, que ya es un botón de selección: el
  // click se para acá antes de llegar a `toggleTag`. Mismo trato que el ✕ de
  // ocultar. Va siempre visible y no en hover porque es la acción nueva y la
  // tarjeta no da ninguna otra pista de que se pueda abrir.
  holder.querySelectorAll('.genre-audit-btn').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const tag = btn.closest('.genre-card').dataset.tag;
      openGenreAudit({
        bucket: tag,
        tracks: genreMap.get(tag) || [],
        artistToTags,
        groupsMode,
      });
    };
  });
  holder.querySelectorAll('.genre-hide-btn').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const tag = btn.closest('.genre-card').dataset.tag;
      const h = getHiddenTags();
      h.add(tag);
      saveHiddenTags(h);
      selectedTags.delete(tag);
      showToast(`"${tag}" oculto — lo restauras desde el link de arriba`, 'info');
      renderGrid();
      updateActionBar();
    };
  });
  const uncEl = document.getElementById('unclassified-card');
  if (uncEl) uncEl.onclick = () => createPlaylistForUnclassified(cachedUnclassified);
}

function computeUnclassified() {
  const uris = new Set();
  const classifiedUris = new Set();
  genreMap.forEach(tracks => tracks.forEach(t => classifiedUris.add(t.uri)));
  const result = [];
  likes.forEach(item => {
    const track = item.track;
    if (!track?.uri) return;
    if (classifiedUris.has(track.uri)) return;
    if (uris.has(track.uri)) return;
    uris.add(track.uri);
    result.push(track);
  });
  return result;
}

async function createPlaylistForUnclassified(tracks) {
  const uris = [...new Set(tracks.map(t => t.uri))];
  const suggested = `Sin clasificar (${uris.length})`;
  const name = await promptPlaylistName(suggested, {
    trackCount: uris.length,
    subtitle: 'Tracks cuyos artistas no aparecen en la caché de tags. Puedes clasificarlos manual desde aquí.',
  });
  if (!name) return;

  try {
    showProgress(`Creando "${name}"...`, 0, uris.length);
    const playlist = await createPlaylist(name, 'Tracks sin género detectado', false);
    showProgress('Agregando tracks...', 0, uris.length);
    await addTracksToPlaylist(playlist.id, uris);
    invalidatePlaylistsCache();
    hideProgress();
    showToast(`"${name}" creada con ${uris.length} tracks`, 'success');
  } catch (e) {
    hideProgress();
    showToast('Error: ' + e.message, 'error');
  }
}

function toggleTag(el) {
  const tag = el.dataset.tag;
  if (selectedTags.has(tag)) {
    selectedTags.delete(tag);
    el.classList.remove('selected');
  } else {
    selectedTags.add(tag);
    el.classList.add('selected');
  }
  updateActionBar();
}

function updateActionBar() {
  const bar = document.getElementById('genre-action-bar');
  if (!bar) return;

  if (selectedTags.size === 0) {
    bar.innerHTML = '';
    return;
  }

  const uniqueUris = new Set();
  selectedTags.forEach(tag => {
    (genreMap.get(tag) || []).forEach(t => uniqueUris.add(t.uri));
  });

  const label = selectedTags.size === 1
    ? [...selectedTags][0]
    : `${selectedTags.size} géneros`;

  bar.innerHTML = `
    <div class="action-bar">
      <div class="action-bar-info">
        <strong>${escapeHtml(label)}</strong> — ${uniqueUris.size.toLocaleString('es-ES')} tracks únicos
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-secondary" id="genre-clear-btn">Limpiar</button>
        <button class="btn btn-primary" id="genre-create-btn">Crear playlist</button>
      </div>
    </div>
  `;

  document.getElementById('genre-clear-btn').onclick = clearSelection;
  document.getElementById('genre-create-btn').onclick = createPlaylistForSelected;
}

function clearSelection() {
  selectedTags.clear();
  document.querySelectorAll('.genre-card.selected').forEach(el => el.classList.remove('selected'));
  updateActionBar();
}

async function createPlaylistForSelected() {
  const tags = [...selectedTags];
  if (tags.length === 0) return;

  const uniqueUris = new Set();
  tags.forEach(tag => {
    (genreMap.get(tag) || []).forEach(t => uniqueUris.add(t.uri));
  });
  const uris = [...uniqueUris];
  if (uris.length === 0) return;

  const capitalize = s => s.replace(/\b\w/g, c => c.toUpperCase());
  const nameSuffix = tags.map(capitalize).join(' + ');
  const suggested = `Género: ${nameSuffix}`;

  const subtitle = tags.length === 1
    ? `Likes con "${tags[0]}" entre los top tags del artista.`
    : `Unión de likes cuyos artistas tienen alguno de: ${tags.join(', ')}.`;

  const name = await promptPlaylistName(suggested, {
    trackCount: uris.length,
    subtitle,
  });
  if (!name) return;

  try {
    showProgress(`Creando "${name}"...`, 0, uris.length);
    const playlist = await createPlaylist(name, 'Clasificado por Last.fm tags', false);
    showProgress('Agregando tracks...', 0, uris.length);
    await addTracksToPlaylist(playlist.id, uris);
    invalidatePlaylistsCache();
    hideProgress();
    showToast(`"${name}" creada con ${uris.length} tracks`, 'success');
    clearSelection();
  } catch (e) {
    hideProgress();
    showToast('Error: ' + e.message, 'error');
  }
}
