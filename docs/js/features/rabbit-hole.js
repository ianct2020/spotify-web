// #rabbit — artistas nuevos a partir de los tuyos (v=400, tanda 168; hasta v=399, el top de Last.fm de un género).
//
// Eliges uno de TUS géneros (los de `#generos`, sin pedir nada) → tus 8 artistas más escuchados de ese género → sus
// parecidos en Deezer que no están en tu historial ni ocultos → los temas de uno, buscados en Spotify → una playlist, o
// «Seguir desde aquí» con los parecidos de ESE. La cuenta es `util/rabbit.js`.
//
// Lo que cuesta: abrir, nada (el `/me` memoizado); elegir un género, hasta 16 a Deezer y la playlist de ocultos una
// vez por carga; un artista, 1 a Deezer y hasta 20 búsquedas en Spotify. Lo de Deezer no va a disco.
// 🔴 Que Deezer no conteste no es que no haya parecidos: se dice cada cosa.

import { createPlaylist, addTracksToPlaylist, invalidatePlaylistsCache, getCurrentUserId } from '../api.js?v=405';
import { cargarEtiquetas, registroEtiquetas } from '../api/lastfm.js?v=405';
import { getSimilarArtists, getArtistTopTracks, TEXTO_DEEZER_NO_CONTESTA } from '../api/deezer.js?v=405';
import { loadArtistTracks, isOwner, ownerLockedMessage } from './history-data.js?v=405';
import { artistasOcultos, artistaEstaOculto } from './artistas-ocultos.js?v=405';
import { showProgress, hideProgress, promptPlaylistName, escapeHtml, pageHeader } from '../ui/components.js?v=405';
import { showToast } from '../ui/toast.js?v=405';
import { vigilarRuta } from '../util/vigencia-ruta.js?v=405';
import { universo } from '../util/mapa-paises.js?v=405';
import { armarGeneros } from '../util/generos-regla.js?v=405';
import { resolverTemaEnSpotify } from '../util/resolver-tema.js?v=405';
import { textoCorte, textoSinResolver } from '../util/recs-estilo.js?v=405';
import { nadieContesto, textoSinContestar, PARECIDOS_POR_ARTISTA } from '../util/recs-similares.js?v=405';
import { elegirGenero, relacionados, juntarParecidos, aLaVista, GENEROS_A_LA_VISTA, MIOS_POR_GENERO } from '../util/rabbit.js?v=405';

const TEMAS_POR_ARTISTA = 20;

let generos = [];        // los tuyos, por minutos (`armarGeneros`)
let historial = [];      // los nombres de TODO tu historial
let niveles = [];        // por dónde vas: el género y los artistas desde los que seguiste, cada uno con su lista
let pedido = 0;          // el último clic: una respuesta de uno anterior no pinta encima
let currentArtistPick = null;
let resolvedTracks = [];
let corte = null;        // si Spotify dejó de contestar al resolver los temas
const pickedUris = new Set();

const chips = (nombres) => `<div style="display:flex;flex-wrap:wrap;gap:6px">${nombres.map((g) => `
  <button class="btn btn-secondary btn-sm rabbit-tag-chip" data-tag="${escapeHtml(g)}" style="font-size:12px;padding:4px 10px">${escapeHtml(g)}</button>`).join('')}</div>`;
const rotulo = (t) => `<div style="font-size:12px;color:var(--color-text-secondary);margin-bottom:6px">${t}</div>`;
const cargando = (t) => `<div class="empty-state"><div class="spinner spinner-lg"></div><div style="margin-top:16px">${t}</div></div>`;
const crudo = (e) => `<p style="font-size:12px;color:var(--color-text-secondary);margin-top:8px;overflow-wrap:anywhere">${escapeHtml(String(e?.message || e))}</p>`;

export async function render(container) {
  const ruta = vigilarRuta();
  niveles = [];
  pedido++;
  container.innerHTML = `
    ${pageHeader({ title: 'Rabbit hole' })}
    <div id="rabbit-content">${cargando('Leyendo tus géneros…')}</div>
  `;
  const datos = await loadArtistTracks();
  if (!ruta.vigente()) return;
  const content = document.getElementById('rabbit-content');
  if (!content) return;
  if (!datos?.totals) {
    const propio = await isOwner();
    if (!ruta.vigente()) return;
    content.innerHTML = propio
      ? '<div class="card"><p>No he podido cargar tu historial. Vuelve a intentarlo.</p></div>'
      : ownerLockedMessage('Rabbit hole');
    return;
  }
  try {
    await cargarEtiquetas(await getCurrentUserId());
  } catch (e) {
    console.warn('[rabbit] no se pudieron leer las etiquetas guardadas:', e);
    if (!ruta.vigente()) return;
    content.innerHTML = `<div class="card" data-rabbit-fallo="etiquetas"><p>No se han podido leer tus géneros, que están guardados en este navegador. Recarga la página para volver a intentarlo.</p>${crudo(e)}</div>`;
    return;
  }
  if (!ruta.vigente()) return;
  historial = Object.keys(datos.totals);
  generos = armarGeneros({ totals: datos.totals, lista: universo(datos.totals, datos.artists), registro: registroEtiquetas }).generos;
  if (!generos.length) {
    content.innerHTML = `<div class="card" data-rabbit-sin-generos><p style="margin-bottom:12px">Primero busca tus géneros: Rabbit hole parte de tus artistas de cada uno.</p>
      <a class="btn btn-primary" href="#generos">Tus géneros</a></div>`;
    return;
  }
  renderTagInput(content);
}

function renderTagInput(content) {
  content.innerHTML = `
    <div class="card" style="max-width:640px;margin-bottom:20px">
      <label for="rabbit-tag-input" style="display:block;margin-bottom:8px;font-weight:500">Género</label>
      <div style="display:flex;gap:8px;margin-bottom:12px">
        <input type="text" id="rabbit-tag-input" placeholder="Escribe uno de tus géneros"
               style="flex:1;min-width:0;padding:10px;background:var(--color-elevated);border:1px solid var(--color-border);border-radius:var(--radius-sm);color:var(--color-text);font-size:14px">
        <button class="btn btn-primary" id="rabbit-go-btn">Explorar</button>
      </div>
      ${rotulo('Los que más escuchas:')}
      ${chips(generos.slice(0, GENEROS_A_LA_VISTA).map((g) => g.genero))}
    </div>
    <div id="rabbit-panel"></div>
  `;
  const input = document.getElementById('rabbit-tag-input');
  const go = () => {
    const t = input.value.trim();
    if (!t) { showToast('Escribe un género', 'error'); return; }
    abrirGenero(t);
  };
  document.getElementById('rabbit-go-btn').onclick = go;
  input.onkeydown = (e) => { if (e.key === 'Enter') go(); };
  conectarChips(content);
  input.focus();
}

function conectarChips(raiz) {
  raiz.querySelectorAll('.rabbit-tag-chip').forEach((el) => {
    el.onclick = () => {
      document.getElementById('rabbit-tag-input').value = el.dataset.tag;
      abrirGenero(el.dataset.tag);
    };
  });
}

function abrirGenero(texto) {
  const { buscado, elegido, contienen } = elegirGenero(generos, texto);
  if (!elegido) {
    pedido++;
    niveles = [];
    const panel = document.getElementById('rabbit-panel');
    panel.innerHTML = `<div class="card" data-rabbit-sin-artistas><p>No tienes artistas de «${escapeHtml(buscado)}» en tu historial.</p>
      ${contienen.length ? `<div style="margin-top:12px">${rotulo('Los tuyos que se le parecen:')}${chips(contienen.map((g) => g.genero))}</div>` : ''}</div>`;
    conectarChips(panel);
    return;
  }
  niveles = [];
  buscarParecidos({
    de: `tus artistas de ${elegido.genero}`, genero: elegido.genero,
    mios: elegido.artistas.slice(0, MIOS_POR_GENERO).map((a) => ({ name: a.nombre })),
    relacionados: relacionados(generos, elegido).map((g) => g.genero),
  });
}

// Un nivel nuevo: los parecidos a `mios`. Solo entra en `niveles` si Deezer contestó por alguno.
async function buscarParecidos(nivel) {
  // Ver util/vigencia-ruta.js: hay que preguntar al volver de cada espera.
  const ruta = vigilarRuta();
  const mio = ++pedido;
  const sigo = () => ruta.vigente() && mio === pedido;
  const panel = document.getElementById('rabbit-panel');
  const n = nivel.mios.length;
  panel.innerHTML = cargando(`Buscando en Deezer los parecidos a ${escapeHtml(nivel.de)}<span id="rabbit-paso"></span>…`);

  // La playlist de ocultos se lee recién acá, no al abrir (como `#similar`): se pinta con lo que hay en este
  // navegador y se repinta cuando llega.
  artistasOcultos.ready().then(() => { if (sigo() && niveles.at(-1) === nivel) renderArtistGrid(); }).catch(() => {});

  const r = await juntarParecidos({
    mios: nivel.mios, historial, seguir: sigo,
    similares: (nombre, id) => getSimilarArtists(nombre, PARECIDOS_POR_ARTISTA, id),
    onPaso: ({ hechos }) => { if (n > 1) document.getElementById('rabbit-paso').textContent = ` (${hechos} de ${n})`; },
  });
  for (const f of r.fallos) console.warn(`[rabbit] Deezer no contestó los parecidos de «${f.nombre}»:`, f.error);
  if (r.parado || !sigo()) return;
  if (nadieContesto(r)) {
    panel.innerHTML = `${volver()}<div class="card" data-rabbit-fallo="deezer"><p>${TEXTO_DEEZER_NO_CONTESTA}</p>${crudo(r.fallos[0].error)}
      <button class="btn btn-secondary btn-sm" id="rabbit-retry-btn" style="margin-top:12px">Reintentar</button></div>`;
    conectarVolver();
    document.getElementById('rabbit-retry-btn').onclick = () => buscarParecidos(nivel);
    return;
  }
  Object.assign(nivel, { lista: r.recomendados, traidos: r.traidos, aviso: textoSinContestar(r) });
  niveles.push(nivel);
  renderArtistGrid();
}

// «← Volver» al nivel de arriba del que se está por enseñar (`niveles` todavía no lo tiene).
const volver = () => (niveles.length ? `<div style="margin-bottom:12px"><button class="btn btn-secondary btn-sm" id="rabbit-up-btn">← Parecidos a ${escapeHtml(niveles.at(-1).de)}</button></div>` : '');
function conectarVolver(antes = () => {}) {
  const b = document.getElementById('rabbit-up-btn');
  if (b) b.onclick = () => { pedido++; antes(); renderArtistGrid(); };
}

function renderArtistGrid() {
  const panel = document.getElementById('rabbit-panel');
  const nivel = niveles.at(-1);
  if (!panel || !nivel) return;
  const vista = aLaVista(nivel.lista, artistaEstaOculto);
  const previo = niveles.length > 1 ? niveles.at(-2) : null;
  const vacio = nivel.traidos
    ? `Entre los parecidos no hay ningún artista nuevo: ya están en tu historial o los has ocultado.`
    : `Deezer no tiene artistas parecidos a ${escapeHtml(nivel.de)}.`;
  panel.innerHTML = `
    ${previo ? `<div style="margin-bottom:12px"><button class="btn btn-secondary btn-sm" id="rabbit-up-btn">← Parecidos a ${escapeHtml(previo.de)}</button></div>` : ''}
    <h2 id="rabbit-titulo" style="margin-bottom:4px;overflow-wrap:anywhere">Parecidos a ${escapeHtml(nivel.de)}</h2>
    <p id="rabbit-origen" style="margin-bottom:12px;color:var(--color-text-secondary);font-size:14px">Según Deezer${nivel.genero ? `, a partir de ${escapeHtml(nivel.mios.map((m) => m.name).join(', '))}` : ''}. Solo los que no están en tu historial.</p>
    ${nivel.aviso ? `<p data-rabbit-sin-contestar style="margin-bottom:12px;color:var(--color-text-secondary);font-size:14px">${escapeHtml(nivel.aviso)}</p>` : ''}
    ${nivel.relacionados?.length ? `<div id="rabbit-related-holder" style="margin-bottom:16px">${rotulo('Géneros relacionados, entre esos artistas tuyos:')}${chips(nivel.relacionados)}</div>` : ''}
    ${vista.length ? `<div class="smart-grid smart-grid-compact">
      ${vista.map((a, i) => `
        <button class="smart-card rabbit-artist-card" data-idx="${i}">
          <div class="smart-card-title" style="font-size:15px">${escapeHtml(a.name)}</div>
          ${nivel.mios.length > 1 ? `<div class="smart-card-meta">Parecido a ${a.sources.length === 1 ? escapeHtml(a.sources[0]) : `${a.sources.length} de los tuyos`}</div>` : ''}
        </button>
      `).join('')}
    </div>` : `<div class="card" data-rabbit-vacio><p>${vacio}</p></div>`}
  `;
  panel.querySelectorAll('.rabbit-artist-card').forEach((el) => {
    el.onclick = () => pickArtist(vista[+el.dataset.idx]);
  });
  conectarVolver(() => niveles.pop());
  conectarChips(panel);
}

async function pickArtist(artist) {
  const ruta = vigilarRuta();
  const mio = ++pedido;
  const sigo = () => ruta.vigente() && mio === pedido;
  currentArtistPick = artist;
  resolvedTracks = [];
  corte = null;
  pickedUris.clear();

  const panel = document.getElementById('rabbit-panel');
  panel.innerHTML = `
    ${volver()}
    <div class="card" style="margin-bottom:16px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">
      <h2 style="overflow-wrap:anywhere">${escapeHtml(artist.name)}</h2>
      <button class="btn btn-secondary" id="rabbit-follow-btn" title="Los parecidos a este artista">Seguir desde aquí</button>
    </div>
    <div id="rabbit-tracks">${cargando('Buscando sus temas en Deezer…')}</div>
  `;
  conectarVolver();
  document.getElementById('rabbit-follow-btn').onclick = () => buscarParecidos({ de: artist.name, mios: [{ name: artist.name, id: artist.id }] });

  let topTracks;
  try {
    topTracks = await getArtistTopTracks(artist.name, TEMAS_POR_ARTISTA, artist.id);
  } catch (e) {
    console.warn(`[rabbit] Deezer no contestó los temas de «${artist.name}»:`, e);
    if (!sigo()) return;
    document.getElementById('rabbit-tracks').innerHTML = `<div class="card" data-rabbit-fallo="temas"><p>${TEXTO_DEEZER_NO_CONTESTA}</p>${crudo(e)}</div>`;
    return;
  }
  if (!sigo()) return;
  if (topTracks.length === 0) {
    document.getElementById('rabbit-tracks').innerHTML = '<div class="card"><p>Deezer no tiene temas de este artista.</p></div>';
    return;
  }
  await resolveTracksOnSpotify(topTracks, sigo);
}

async function resolveTracksOnSpotify(topTracks, sigo) {
  const tracksEl = document.getElementById('rabbit-tracks');
  tracksEl.innerHTML = cargando(`Buscando en Spotify <span id="rabbit-buscando">(0 de ${topTracks.length})</span>…`);
  for (let i = 0; i < topTracks.length; i++) {
    const t = topTracks[i];
    // La búsqueda y su verificación son las de `#recs` (`util/resolver-tema.js`). Un error no es «sin match»: se para
    // en el primero y se dice, como allá (hasta v=399 acá se pintaba como si Spotify no tuviera el tema).
    const r = await resolverTemaEnSpotify(t);
    if (!sigo()) return;
    if (r.estado === 'error') {
      console.warn('[rabbit] Spotify dejó de contestar al resolver los temas:', r.error);
      corte = { tipo: 'error', busquedas: i + 1, error: r.error, sinResolver: topTracks.slice(i).map((x) => x.name) };
      break;
    }
    resolvedTracks.push(r.estado === 'encontrado' ? r.fila : { uri: null, name: t.name, artist: t.artist, matched: false });
    document.getElementById('rabbit-buscando').textContent = `(${i + 1} de ${topTracks.length})`;
  }
  renderResolvedTracks();
}

function renderResolvedTracks() {
  const tracksEl = document.getElementById('rabbit-tracks');
  const matched = resolvedTracks.filter(t => t.matched);
  matched.forEach(t => pickedUris.add(t.uri));

  tracksEl.innerHTML = `
    ${corte ? `<div class="card" data-rabbit-corte style="margin-bottom:16px"><p>${escapeHtml(textoCorte(corte))}</p>${crudo(corte.error)}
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
        <strong id="rabbit-picked-count">${pickedUris.size}</strong> tracks seleccionados
      </div>
      <div style="display:flex;gap:8px">
        <button class="btn btn-secondary btn-sm" id="rabbit-clear-btn">Deseleccionar todo</button>
        <button class="btn btn-primary" id="rabbit-create-btn">Crear playlist</button>
      </div>
    </div>

    ${resolvedTracks.some(t => !t.matched) ? `
      <div style="font-size:12px;color:var(--color-text-muted);margin-bottom:8px">
        "Sin match" = el nombre del track en Deezer no coincide con ningún track de Spotify.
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
  const suggested = `${niveles[0].genero}: ${currentArtistPick.name}`;
  const name = await promptPlaylistName(suggested, { trackCount: uris.length });
  if (!name) return;

  try {
    showProgress(`Creando "${name}"...`, 0, uris.length);
    const playlist = await createPlaylist(name, `Rabbit hole desde ${niveles[0].de}`, false);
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
