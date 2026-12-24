import { getAllLikedTracks, hayCargaDeLikesEnVuelo, getLikesPartialInfo, exportAllData, exportarCopiaCompleta, importarCopiaCompleta, aplicarPlan, importAllData, TEXTOS_LIKES_SIN_IMPORTAR, getCurrentUserId, syncLikesIncremental, getLikesCacheTimestamp, getBestAvailableLikes, getAllPlaylistItems } from '../api.js?v=396';
import { showProgress, hideProgress, alertModal, infoModal, escapeHtml, pageHeader } from '../ui/components.js?v=396';
import { openModal, closeTop } from '../ui/modal-stack.js?v=396';
import { showToast } from '../ui/toast.js?v=396';
import { openListenedAlbumsPicker, getListenedPlaylist } from './listened-shared.js?v=396';
import { loadHistoryStats, loadListenedAlbums, falloDeLecturaDelHistorial, avisoHistorialIlegibleHtml } from './history-data.js?v=396';
import { getArtistLikePreview } from '../util/artist-preview.js?v=396';
import { hoverIn, hoverOut } from '../ui/preview-player.js?v=396';
import { armRevealAll } from '../ui/reveal.js?v=396';
import { hasUsername, getUsername, setUsername } from '../api/statsfm.js?v=396';
import { getKey as getLastfmKey, setKey as setLastfmKey, clearKey as clearLastfmKey, isDefaultKey as lastfmIsDefaultKey } from '../api/lastfm.js?v=396';
import { prefKey, migratePrefKey } from '../storage.js?v=396';
import { alpha } from '../ui/theme-panel.js?v=396';

// Tres estados posibles, no dos: puede haber una key propia, la del código, o
// —si algún día la constante queda vacía— ninguna. El hint del ⚙ tiene que
// distinguirlos, si no dice «propia» cuando no hay ninguna cargada.
function estadoLastfm() {
  migratePrefKey('lastfm_api_key');
  if (localStorage.getItem(prefKey('lastfm_api_key'))) return 'propia';
  return lastfmIsDefaultKey() ? 'la del código' : 'sin configurar';
}
import { loadHistoryStats as _loadStatsForCounter } from './history-data.js?v=396';
import { openArtistCard } from './artist-card.js?v=396';
import { openAlbumCard } from './album-card.js?v=396';
import { activateMarquee, marqueeSpan } from '../ui/marquee.js?v=396';
import { isJunkTrack } from '../util/junk.js?v=396';
import { AVISO_MEZCLA } from '../util/corte-saltos.js?v=396';
import { nombreArchivo } from '../util/copia-completa.js?v=396';
import { resumenEnPalabras, importEscribio } from '../util/copia-importar.js?v=396';
import { diferenciaDeLikes, urisDeLikes, textoConfirmacionRehacer, textoFinalRehacer } from '../util/likes-diferencia.js?v=396';
import { vigilarRuta } from '../util/vigencia-ruta.js?v=396';
import { leerConexion, conectarNube, listarCopiasDeNube, bajarCopiaDeNube } from '../api/nube.js?v=396';
import { guardarEnNube, traerUltimaCopia, lineasDeNube } from '../api/nube-auto.js?v=396';
import { TEXTOS_AUTO } from '../util/nube-auto.js?v=396';
import { TEXTOS as TEXTOS_NUBE, validarDireccion, textoConectado, textoTodaviaNoAparece, textoTamano, textoGuardada, textoDescargada, horaLocal } from '../util/nube.js?v=396';
import { fmtDiaCorto } from '../util/fecha.js?v=396';
import { semanaEnHoraLocal } from '../util/hora-local.js?v=396';

let charts = [];
let _loadController = null;
// Lo último que se pintó, para repintar al cambiar de paleta (v=236) sin
// recalcular `computeStats()` ni volver a leer el historial: el dato no
// cambió, solo el color.
let _lastStats = null;
let _lastContainer = null;
let _lastHistory = null;

// v=239: repinta SOLO lo que resuelve el color en JS (los 7 gráficos y el
// heatmap) y con lo que ya está en memoria. Hasta v=238 llamaba a
// `renderDashboard()` entero, y eso rehacía también la tarjeta «Álbumes
// escuchados», que valida su caché con `GET /playlists/{id}?fields=snapshot_id`
// (api.js, `getAllPlaylistItems`). Medido en producción el 2026-09-23: 1
// request por click en un preset y 109 en un arrastre de ~5 s del selector de
// color, que dispara `input` ~20 veces por segundo. Acá no hay ningún `await`
// ni ninguna llamada a la red: el resto de la vista ya sigue la paleta solo,
// por CSS.
//
// Y como mucho un repintado cada REPINTE_MIN_MS. Medido el mismo día en v=239:
// cada repintado cuesta ~55 ms de hilo principal y el arrastre manda un evento
// cada ~38 ms, así que repintar en cada uno saturaba el hilo y la vista se
// colgaba mientras durara el arrastre. El repintado lee el color en el momento
// en que corre (`coloresAcento()`), así que el último siempre sale con el
// color final aunque se hayan salteado los intermedios.
const REPINTE_MIN_MS = 150;
let _repintePendiente = null;
let _ultimoRepinte = 0;

function onThemeChange() {
  if (_repintePendiente) return;
  const espera = Math.max(0, _ultimoRepinte + REPINTE_MIN_MS - performance.now());
  _repintePendiente = setTimeout(() => {
    _repintePendiente = null;
    _ultimoRepinte = performance.now();
    repintarColores();
  }, espera);
}

function repintarColores() {
  if (!_lastStats || !_lastContainer || !_lastContainer.isConnected) return;
  charts.forEach(c => c.destroy());
  charts = [];
  buildCharts(_lastStats);
  // Si el historial todavía no llegó, `hydrateHistorySection` lo pinta al
  // llegar con el color de ese momento: lee el acento después del `await`.
  if (_lastHistory) pintarGraficosHistorial(_lastHistory);
}

export function render(container) {
  // Header nuevo (v=108): título + pill del contador Stats.fm inline, botón ⚙
  // a la derecha con dropdown (Exportar JSON/CSV, Importar, Actualizar).
  // "Última sync" salió del header y ahora vive centrada al pie de la página.
  const headerRight = `
    <div id="dash-statsfm-ticker" class="statsfm-ticker" style="display:none"></div>
    <div class="dash-actions-wrap">
      <button class="btn btn-secondary btn-sm dash-cog-btn" id="dash-cog-btn" title="Acciones" aria-haspopup="menu" aria-expanded="false" aria-label="Acciones">⚙</button>
      <div id="dash-cog-menu" class="dash-cog-menu" role="menu" hidden>
        <button class="dash-cog-item" data-act="export-json" role="menuitem">Exportar JSON <span class="dash-cog-hint">likes + tags</span></button>
        <button class="dash-cog-item" data-act="export-todo" role="menuitem">Exportar todo <span class="dash-cog-hint">copia de seguridad</span></button>
        <button class="dash-cog-item" data-act="import-todo" role="menuitem">Importar todo <span class="dash-cog-hint">cargar una copia</span></button>
        <button class="dash-cog-item" data-act="nube" role="menuitem">Nube… <span class="dash-cog-hint">copia en Cloudflare</span></button>
        <button class="dash-cog-item" data-act="export-csv" role="menuitem">Exportar CSV <span class="dash-cog-hint">solo likes, plano</span></button>
        <button class="dash-cog-item" data-act="import" role="menuitem">Importar JSON</button>
        <button class="dash-cog-item" data-act="refresh" role="menuitem">Actualizar datos</button>
        <button class="dash-cog-item" data-act="rehacer" role="menuitem">Rehacer me gusta desde Spotify <span class="dash-cog-hint">vuelve a bajar todos</span></button>
        <button class="dash-cog-item" data-act="statsfm" role="menuitem">Usuario de Stats.fm <span class="dash-cog-hint" id="dash-cog-statsfm-hint">${hasUsername() ? escapeHtml(getUsername()) : 'sin configurar'}</span></button>
        <button class="dash-cog-item" data-act="lastfm" role="menuitem">API key de Last.fm <span class="dash-cog-hint" id="dash-cog-lastfm-hint">${estadoLastfm()}</span></button>
      </div>
    </div>
    <input type="file" id="dash-import-all-input" accept=".json,application/json" style="display:none">
    <input type="file" id="dash-import-todo-input" accept=".json,application/json" style="display:none">
  `;
  container.innerHTML = `
    ${pageHeader({ title: 'Dashboard', right: headerRight })}
    <div id="dash-content"></div>
    <div id="dash-last-sync" class="dash-last-sync"></div>
  `;

  refreshLastSyncLabel();
  fillStatsfmTicker();

  // Dropdown del ⚙: abrir/cerrar con click en el botón, cerrar con ESC o
  // click fuera. NO es un modal — es un menú anclado al botón.
  const cogBtn = document.getElementById('dash-cog-btn');
  const cogMenu = document.getElementById('dash-cog-menu');
  const closeCog = () => {
    cogMenu.hidden = true;
    cogBtn.setAttribute('aria-expanded', 'false');
  };
  const openCog = () => {
    cogMenu.hidden = false;
    cogBtn.setAttribute('aria-expanded', 'true');
  };
  cogBtn.onclick = (e) => {
    e.stopPropagation();
    if (cogMenu.hidden) openCog(); else closeCog();
  };
  document.addEventListener('click', (e) => {
    if (!cogMenu.hidden && !cogMenu.contains(e.target) && e.target !== cogBtn) closeCog();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !cogMenu.hidden) closeCog();
  });
  const importInput = document.getElementById('dash-import-all-input');
  const importTodoInput = document.getElementById('dash-import-todo-input');
  cogMenu.querySelectorAll('.dash-cog-item').forEach(item => {
    item.onclick = () => {
      const act = item.dataset.act;
      closeCog();
      if (act === 'export-json') handleExportAll();
      else if (act === 'export-todo') handleExportTodo();
      else if (act === 'import-todo') importTodoInput.click();
      else if (act === 'nube') abrirNube();
      else if (act === 'export-csv') handleExportCsv();
      else if (act === 'import') importInput.click();
      else if (act === 'refresh') handleRefresh();
      else if (act === 'rehacer') handleRehacerLikes();
      else if (act === 'statsfm') promptStatsfm();
      else if (act === 'lastfm') promptLastfm();
    };
  });
  importInput.onchange = handleImportAll;
  importTodoInput.onchange = handleImportTodo;

  document.addEventListener('themechange', onThemeChange);

  renderStartScreen();

  return () => {
    document.removeEventListener('themechange', onThemeChange);
    clearTimeout(_repintePendiente);
    _repintePendiente = null;
    charts.forEach(c => c.destroy());
    charts = [];
    _lastStats = null;
    _lastContainer = null;
    _lastHistory = null;
  };
}

// Esta pantalla solo pregunta «¿cómo quieres arrancar?». Hasta v=195 llamaba a
// `getBestAvailableLikes()` cuando el defecto era `allowFetch: true`, así que
// sin caché completo NO se limitaba a mirar: descargaba la biblioteca entera
// (~190 peticiones, 2-4 minutos) para decidir qué texto poner en una tarjeta. Y
// como el `await` estaba delante del `innerHTML`, el spinner se quedaba
// diciendo «Leyendo cache local…» durante toda la descarga. Eso es lo que se
// veía como «el dashboard está colgado» desde el 30/08: no estaba colgado,
// estaba bajando 9.400 canciones sin decirlo.
//
// Se arregló pasando `allowFetch: false` acá, y el parámetro explícito ya no
// está porque desde v=255 ES el defecto. ⚠️ Ese arreglo por llamador tapó ESTA
// pantalla y dejó el agujero abierto en `refreshLastSyncLabel()`, que corre
// antes: el detalle, abajo, en su comentario.
//
// Leer el caché es instantáneo. Descargar es una decisión del usuario, y se
// toma con los botones de abajo.
async function renderStartScreen() {
  const content = document.getElementById('dash-content');
  if (!content) return;
  content.innerHTML = `<div class="empty-state"><div class="spinner spinner-lg"></div><div style="margin-top:16px">Leyendo la caché local…</div></div>`;

  const { items: cachedItems, source: cacheSource } = await getBestAvailableLikes();
  const cachedCount = cachedItems.length;
  const hasFull = cachedCount > 0 && cacheSource === 'full';
  const timestamp = await getLikesCacheTimestamp();
  const lastSyncLabel = timestamp ? formatRelativeTime(timestamp) : null;
  // Una descarga cortada por un 429 deja un parcial. Decirlo cambia la decisión:
  // retomar cuesta las peticiones que faltan, no las 190 del principio.
  const parcial = hasFull ? null : await getLikesPartialInfo();

  let intro;
  let primaryLabel;
  if (hasFull) {
    intro = `Tienes <strong>${cachedCount.toLocaleString('es-ES')}</strong> me gusta en la caché`
      + `${lastSyncLabel ? ` · última sincronización <strong>${lastSyncLabel}</strong>` : ''}.`
      + ` Puedes usarlos directamente o importar un JSON anterior.`;
    primaryLabel = 'Usar los de la caché';
  } else if (parcial) {
    intro = `Hay una descarga a medias: <strong>${parcial.items.toLocaleString('es-ES')}</strong> canciones`
      + ` guardadas. Se puede retomar desde ahí, así que faltan pocas peticiones`
      + ` en lugar de las ~190 de empezar de cero.`;
    primaryLabel = 'Retomar la descarga';
  } else {
    intro = `No hay me gusta en la caché. Puedes descargarlos de Spotify`
      + ` (~190 peticiones, 2-4 minutos) o importar un JSON anterior, que es`
      + ` 1 petición y mucho más rápido.`;
    primaryLabel = 'Descargar de Spotify';
  }

  content.innerHTML = `
    <div class="card dash-state-card">
      <h3 style="margin-bottom:8px">¿Cómo quieres empezar?</h3>
      <p style="color:var(--color-text-secondary);font-size:13px;margin-bottom:16px">${intro}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center">
        <button class="btn btn-primary" id="dash-start-btn">${primaryLabel}</button>
        <button class="btn btn-secondary" id="dash-preimport-btn">Importar JSON</button>
        <input type="file" id="dash-preimport-input" accept=".json,application/json" style="display:none">
      </div>
    </div>
  `;

  document.getElementById('dash-start-btn').onclick = () => loadData(false);
  const preInput = document.getElementById('dash-preimport-input');
  document.getElementById('dash-preimport-btn').onclick = () => preInput.click();
  preInput.onchange = handleImportAll;
}

// ⚠️ Esta función era EL agujero que se cerró en v=255, y estaba a cincuenta
// líneas del comentario de arriba que celebraba haberlo tapado.
//
// `render()` la llama en la línea 103, ANTES de `renderStartScreen()`, y acá se
// pedía `getBestAvailableLikes()` a secas. Con el defecto de entonces
// (`allowFetch: true`) eso bajaba la biblioteca entera —~190 peticiones a
// `/me/tracks`— para escribir el renglón «Última sync: … likes cacheados» al
// pie. O sea: `renderStartScreen()` no descargaba, pero entrar al Dashboard sí.
//
// Y el `!ts` se miraba DESPUÉS de esperar los likes, así que ni siquiera hacía
// falta que hubiera una sync previa: sin timestamp bajaba igual y recién
// entonces decidía no pintar nada. Ahora el timestamp corta primero.
async function refreshLastSyncLabel() {
  const el = document.getElementById('dash-last-sync');
  if (!el) return;
  const ts = await getLikesCacheTimestamp();
  if (!ts) {
    el.textContent = '';
    return;
  }
  const { items } = await getBestAvailableLikes();
  if (items.length === 0) {
    el.textContent = '';
    return;
  }
  el.textContent = `Última sync: ${formatRelativeTime(ts)} — ${items.length.toLocaleString('es-ES')} likes cacheados`;
  el.style.color = 'var(--color-text-muted)';
}

function formatRelativeTime(timestamp) {
  const diffMs = Date.now() - timestamp;
  const min = Math.floor(diffMs / 60000);
  if (min < 1) return 'hace instantes';
  if (min < 60) return `hace ${min} min`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `hace ${hr}h`;
  const days = Math.floor(hr / 24);
  if (days === 1) return 'ayer';
  return `hace ${days} días`;
}

// Hasta v=129 el username de Stats.fm solo se podía cargar entrando a "Por
// género" y tocando "Conectar Stats.fm" — nada obvio, y por eso quedó sin
// configurar. Ahora también se carga desde acá, que es donde se busca la
// configuración.
function promptStatsfm() {
  const actual = hasUsername() ? getUsername() : '';
  const overlay = openModal({
    id: 'dash-statsfm-modal',
    html: `
      <div class="modal" style="max-width:480px">
        <h3 style="margin-bottom:8px">Usuario de Stats.fm</h3>
        <p style="color:var(--color-text-secondary);font-size:13px;margin-bottom:12px">
          El slug de tu URL de perfil: si tu perfil es <code>stats.fm/i.an.iam</code>, el usuario es <code>i.an.iam</code>. No hace falta API key.
        </p>
        <input type="text" id="dash-statsfm-input" placeholder="usuario" value="${escapeHtml(actual)}"
               style="width:100%;padding:10px;background:var(--color-elevated);border:1px solid var(--color-border);border-radius:var(--radius-sm);color:var(--color-text);font-family:monospace;font-size:14px;margin-bottom:12px">
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button class="btn btn-secondary" id="dash-statsfm-cancel">Cancelar</button>
          <button class="btn btn-primary" id="dash-statsfm-save">Guardar</button>
        </div>
      </div>
    `,
  });
  const input = overlay.querySelector('#dash-statsfm-input');
  setTimeout(() => input.focus(), 20);
  overlay.querySelector('#dash-statsfm-cancel').onclick = () => closeTop();
  overlay.querySelector('#dash-statsfm-save').onclick = () => {
    const v = input.value.trim().replace(/^https?:\/\/(www\.)?stats\.fm\//i, '').replace(/\/+$/, '');
    if (v.length < 2) { showToast('Usuario inválido', 'error'); return; }
    setUsername(v);
    const hint = document.getElementById('dash-cog-statsfm-hint');
    if (hint) hint.textContent = v;
    closeTop();
    showToast(`Stats.fm configurado como «${v}». Vuelve a entrar a las vistas que lo usan para que aparezca la línea.`, 'success');
  };
  input.onkeydown = e => { if (e.key === 'Enter') overlay.querySelector('#dash-statsfm-save').click(); };
}

// La key de Last.fm viene por defecto en el código (ver api/lastfm.js: es de
// solo lectura y está expuesta a propósito), así que esto no es un requisito
// para usar la app: es el escape para poner la propia si la del código se quema
// o si alguien quiere gastar su cuota y no la de Ian.
function promptLastfm() {
  const propia = localStorage.getItem(prefKey('lastfm_api_key')) || '';
  const actual = getLastfmKey() || '';
  const overlay = openModal({
    id: 'dash-lastfm-modal',
    html: `
      <div class="modal" style="max-width:520px">
        <h3 style="margin-bottom:8px">API key de Last.fm</h3>
        <p style="color:var(--color-text-secondary);font-size:13px;margin-bottom:12px">
          ${lastfmIsDefaultKey() || propia
            ? `La app trae una key horneada en el código, de solo lectura, así que <strong>no hace falta configurar nada</strong>. Carga una aquí solo si quieres usar la tuya.`
            : `La key del código está vacía, así que hace falta cargar una para que anden «Por género», «Artistas similares», «Recomendaciones» y «Rabbit hole».`}
          Se saca de <code>last.fm/api/accounts</code>.
        </p>
        <p style="color:var(--color-text-muted);font-size:12px;margin-bottom:12px">
          ${estadoLastfm() === 'sin configurar'
            ? 'Ahora mismo <strong>no hay ninguna key</strong>.'
            : `Ahora mismo se está usando <strong>${estadoLastfm() === 'propia' ? 'una key propia' : 'la del código'}</strong>${actual ? ` (…${escapeHtml(actual.slice(-6))})` : ''}.`}
        </p>
        <input type="text" id="dash-lastfm-input" placeholder="tu API key" value="${escapeHtml(propia)}"
               style="width:100%;padding:10px;background:var(--color-elevated);border:1px solid var(--color-border);border-radius:var(--radius-sm);color:var(--color-text);font-family:monospace;font-size:14px;margin-bottom:12px">
        <div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap">
          <button class="btn btn-secondary" id="dash-lastfm-reset"${propia ? '' : ' disabled'}>Volver a la del código</button>
          <button class="btn btn-secondary" id="dash-lastfm-cancel">Cancelar</button>
          <button class="btn btn-primary" id="dash-lastfm-save">Guardar</button>
        </div>
      </div>
    `,
  });
  const input = overlay.querySelector('#dash-lastfm-input');
  setTimeout(() => input.focus(), 20);
  const hint = () => document.getElementById('dash-cog-lastfm-hint');
  overlay.querySelector('#dash-lastfm-cancel').onclick = () => closeTop();
  overlay.querySelector('#dash-lastfm-reset').onclick = () => {
    clearLastfmKey();
    const h = hint();
    if (h) h.textContent = estadoLastfm();
    closeTop();
    showToast('Volviste a la key de Last.fm del código', 'success');
  };
  overlay.querySelector('#dash-lastfm-save').onclick = () => {
    const v = input.value.trim();
    if (v.length < 20) { showToast('Key inválida: son 32 caracteres', 'error'); return; }
    setLastfmKey(v);
    const h = hint();
    if (h) h.textContent = 'propia';
    closeTop();
    showToast('Key de Last.fm guardada en este navegador', 'success');
  };
  input.onkeydown = e => { if (e.key === 'Enter') overlay.querySelector('#dash-lastfm-save').click(); };
}

async function handleRefresh() {
  const content = document.getElementById('dash-content');
  if (!content) return;

  content.innerHTML = `
    <div class="card dash-state-card dash-state-card-center">
      <div class="spinner spinner-lg" style="margin:0 auto 16px"></div>
      <div id="refresh-text" style="font-size:14px">Chequeando delta con Spotify...</div>
    </div>
  `;
  const textEl = document.getElementById('refresh-text');

  try {
    const result = await syncLikesIncremental(({ message }) => {
      if (textEl) textEl.textContent = message;
    });

    if (!result.hadCache) {
      showToast('No hay cache. Cargando completo desde Spotify...', 'info');
      loadData(true);
      return;
    }
    if (result.reconciled) {
      showToast(`Reconciliado: ${result.removed} like(s) que borraste en Spotify se sacaron de la caché (total: ${result.cachedCount.toLocaleString('es-ES')})`, 'success');
    } else if (result.added === 0) {
      showToast(`Sin cambios (${result.cachedCount.toLocaleString('es-ES')} likes, coincide con Spotify)`, 'success');
    } else {
      showToast(`+${result.added} likes nuevos traídos (total: ${result.totalNow.toLocaleString('es-ES')})`, 'success');
    }
    loadData(false);
  } catch (e) {
    showToast('Error: ' + e.message, 'error');
    renderStartScreen();
  }
}

// «Rehacer me gusta desde Spotify» (v=349, tanda 106). La caché de me gusta no dice de qué cuenta es cada ítem: si otra
// cuenta usó este navegador antes de v=345, la copia puede tener mezcla vieja, y eso no se puede detectar sin bajar todo
// de nuevo. Esto lo baja por el camino de siempre (`loadData(true)`, con su barra y «Detener carga»), y al terminar dice
// cuántas tenía la copia que Spotify ya no tiene y cuántas le faltaban, sin decir qué eran: un me gusta quitado desde la
// app de Spotify y uno de otra cuenta se ven igual desde acá.
//
// - De la copia de antes se guarda en memoria SOLO el conjunto de uris (`urisDeLikes`), leído con
//   `getBestAvailableLikes()` (0 peticiones). No escribe nada más que lo que ya escribe `saveLikes` por dentro.
// - «Cancelar», Escape o un clic afuera: 0 peticiones y 0 escrituras.
// - Si se corta (red, 429, «Detener carga», la cuenta que cambia), `startLikesLoad` tira, la copia queda igual,
//   `loadData` pinta su error de siempre y devuelve `null`: no hay modal del final. Volver a apretar arranca de 0 (`force`
//   borra el parcial al empezar).
// - Con una descarga de me gusta ya en vuelo en esta pestaña (este botón, «Actualizar datos» u otra vista), no arranca
//   otra: `loadLikesShared` le colgaría el `force` a una que no lo es, y que pudo retomar un parcial. Lo dice un toast.
// - Si saliste de la ruta mientras bajaba, la descarga sigue (lo que hace `loadData` hoy) y el modal no sale en otra vista.
let _rehaciendo = false;
const TEXTO_YA_BAJANDO = 'Ya se están descargando tus me gusta. Espera a que termine.';

async function handleRehacerLikes() {
  if (_rehaciendo || hayCargaDeLikesEnVuelo()) { showToast(TEXTO_YA_BAJANDO, 'info'); return; }
  _rehaciendo = true;
  try {
    const ruta = vigilarRuta();
    let cuantos, viejos;
    {
      const { items } = await getBestAvailableLikes();
      cuantos = items.length;
      viejos = urisDeLikes(items);
    }
    if (!ruta.vigente()) return;
    const ok = await alertModal('Rehacer me gusta desde Spotify', `<p>${escapeHtml(textoConfirmacionRehacer(cuantos))}</p>`,
      { confirmText: 'Rehacer', cancelText: 'Cancelar', variant: 'warning' });
    if (!ok || !ruta.vigente()) return;
    if (hayCargaDeLikesEnVuelo()) { showToast(TEXTO_YA_BAJANDO, 'info'); return; }
    const nuevos = await loadData(true, { rehacer: true });
    if (!nuevos || !ruta.vigente()) return;
    const { deMas, faltaban } = diferenciaDeLikes(viejos, nuevos);
    await infoModal('Me gusta rehechos', `<p>${escapeHtml(textoFinalRehacer({ n: nuevos.length, deMas, faltaban, habiaCopia: cuantos > 0 }))}</p>`,
      { confirmText: 'Entendido' });
  } finally {
    _rehaciendo = false;
  }
}

function csvEscape(val) {
  const s = val == null ? '' : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

async function handleExportCsv() {
  const { items } = await getBestAvailableLikes();
  if (items.length === 0) {
    showToast('No hay likes cacheados para exportar. Cárgalos primero.', 'error');
    return;
  }
  const header =['added_at', 'artist', 'title', 'album', 'release_date', 'year', 'popularity', 'duration_ms', 'explicit', 'isrc', 'uri'];
  const rows = [header.map(csvEscape).join(',')];
  items.forEach(item => {
    const t = item.track;
    if (!t) return;
    const artist = (t.artists || []).map(a => a.name).join('; ');
    const releaseDate = t.album?.release_date || '';
    const year = releaseDate.slice(0, 4);
    rows.push([
      item.added_at || '',
      artist,
      t.name || '',
      t.album?.name || '',
      releaseDate,
      year,
      t.popularity ?? '',
      t.duration_ms ?? '',
      t.explicit ? 'true' : 'false',
      t.external_ids?.isrc || '',
      t.uri || '',
    ].map(csvEscape).join(','));
  });
  const csv = '﻿' + rows.join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const today = new Date().toISOString().slice(0, 10);
  const a = document.createElement('a');
  a.href = url;
  a.download = `spotify-likes-${today}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast(`CSV exportado: ${items.length.toLocaleString('es-ES')} likes`, 'success');
}

async function handleExportAll() {
  let userId = null;
  try { userId = await getCurrentUserId(); } catch {}
  const data = await exportAllData(userId);
  const likesCount = data.likes.items.length;
  const tagsCount = Object.keys(data.tags.entries).length;

  if (likesCount === 0 && tagsCount === 0) {
    showToast('No hay datos para exportar. Carga likes desde el Dashboard o ejecuta "Por género" primero.', 'error');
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
  showToast(`Exportado: ${likesCount.toLocaleString('es-ES')} likes + ${tagsCount.toLocaleString('es-ES')} artistas con tags`, 'success');
}

// «Exportar todo» (v=333): la copia completa de lo que la app guarda en este navegador (`util/copia-completa.js`).
// Solo lee y no pide nada a nadie. Si el texto lleva un dato de la sesión, NO se descarga (la segunda red, por si el
// censo se equivocara alguna vez): mejor sin copia que con el token adentro.
async function handleExportTodo() {
  let r;
  try {
    r = await exportarCopiaCompleta();
  } catch (e) {
    console.warn('[export-todo]', e);
    showToast(`No se ha podido hacer la copia: ${e?.message || e}`, 'error');
    return;
  }
  if (r.secretos.length) {
    console.warn('[export-todo] el archivo llevaba el valor de:', r.secretos);
    showToast('No se ha descargado la copia: el archivo llevaba un dato de tu sesión de Spotify, y eso no puede salir del navegador.', 'error');
    return;
  }
  const blob = new Blob([r.texto], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = nombreArchivo();
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  const mb = r.bytes < 1048576
    ? `${Math.max(1, Math.round(r.bytes / 1024)).toLocaleString('es-ES')} KB`
    : `${(r.bytes / 1048576).toLocaleString('es-ES', { maximumFractionDigits: 1 })} MB`;
  if (r.errores.length) {
    showToast(`Copia descargada, pero INCOMPLETA: no se han podido leer ${r.errores.length.toLocaleString('es-ES')} claves (están en «_errores» del archivo). ${mb}.`, 'error');
  } else {
    showToast(`Copia descargada: ${r.copia.likes.items.length.toLocaleString('es-ES')} me gusta y ${(Object.keys(r.copia.navegador.idb).length + Object.keys(r.copia.navegador.localStorage).length).toLocaleString('es-ES')} claves más del navegador, ${mb}.`, 'success');
  }
}

// «Nube…» (tanda 123): la copia de «Exportar todo» en un Worker de Cloudflare del usuario (`api/nube.js`, `worker/`).
// Desde la tanda 157 se guarda sola (`api/nube-auto.js`, que arranca `app.js`) y «Traer la última copia» la importa entera en
// otro navegador, con la confirmación de «Importar todo»; una anterior se baja como archivo. Nada se importa sin preguntar.
// Guardar, con el botón o sola, pasa siempre por la misma regla: este navegador tiene que contener la última copia.
// - 🔴 Abrir el modal no pide nada, ni sin dirección ni con dirección y token guardados (`leerConexion()` solo lee
//   `localStorage`): la lista se pide al apretar «Ver copias guardadas». Abrir el Dashboard cuesta lo mismo que antes:
//   `render()` no llama a nada de `api/nube.js` (lo vigila `tests/nube-cliente.test.mjs`).
// - El modal es el `alertModal` de siempre con la clase `.modal-nube`: dentro de ella el botón de cerrar va con el aspecto
//   del secundario y el ícono con `--color-text` (el blanco sobre el acento del `.btn-primary` da 2,84 en Ámbar y 1,89 en
//   Aguamarina, ver CLAUDE.md v=290; la regla general no se toca acá).
// - Vigencia de ruta después de cada `await` (v=195): si saliste del Dashboard, no se escribe en el DOM. Cada botón se
//   deshabilita en el mismo paso del clic: dos clics en «Guardar» = un `PUT` (y `guardarCopiaEnNube` además reusa la promesa).
// - Lo último que guardó el `PUT` se recuerda EN MEMORIA (no en `localStorage`): si «Ver copias guardadas» no la trae (KV
//   tarda en listar), o bajarla da 404, se dice que todavía no aparece; nunca «no existe» ni se la cambia por otra.
let _nubeUltimaGuardada = null;
const fechaDeCopia = (iso) => `${fmtDiaCorto(iso)}, ${horaLocal(iso)}`;

function htmlListaNube(copias) {
  const falta = _nubeUltimaGuardada && !copias.some((c) => c.fecha === _nubeUltimaGuardada)
    ? `<p class="nube-aviso">${escapeHtml(textoTodaviaNoAparece(fechaDeCopia(_nubeUltimaGuardada)))}</p>` : '';
  if (!copias.length) return `${falta}<p class="nube-vacia">${escapeHtml(TEXTOS_NUBE.SIN_COPIAS)}</p>`;
  const filas = copias.map((c) => `
    <li class="nube-copia" data-fecha="${escapeHtml(c.fecha)}">
      <span class="nube-copia-fecha">${escapeHtml(fechaDeCopia(c.fecha))}</span>
      <span class="nube-copia-tam">${escapeHtml(textoTamano(c.bytes))}</span>
      <button type="button" class="btn btn-secondary btn-sm nube-bajar" data-fecha="${escapeHtml(c.fecha)}">Bajar</button>
    </li>`).join('');
  return `${falta}<ul class="nube-copias">${filas}</ul><p class="nube-para-cargar">${escapeHtml(TEXTOS_NUBE.PARA_CARGAR)}</p>`;
}

function abrirNube() {
  const ruta = vigilarRuta();
  const { url, conexion, descartado } = leerConexion();
  alertModal('Copia en la nube', `
    <div class="nube" id="nube-modal">
      <label class="nube-etiqueta" for="nube-url">Dirección de tu Worker</label>
      <div class="nube-fila">
        <input class="input nube-url" id="nube-url" type="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://….workers.dev" value="${escapeHtml(url || '')}">
        <button type="button" class="btn btn-secondary btn-sm" id="nube-conectar">Conectar</button>
      </div>
      <p class="nube-estado" id="nube-estado" hidden></p>
      <div id="nube-sola" hidden></div>
      <div class="nube-acciones" id="nube-acciones" hidden>
        <button type="button" class="btn btn-secondary btn-sm nube-guardar" id="nube-guardar">Guardar copia en la nube</button>
        <button type="button" class="btn btn-secondary btn-sm" id="nube-traer">Traer la última copia</button>
        <button type="button" class="btn btn-secondary btn-sm" id="nube-ver">Ver copias guardadas</button>
      </div>
      <p class="nube-msg" id="nube-msg" role="status" aria-live="polite" hidden></p>
      <div class="nube-lista" id="nube-lista" hidden></div>
      <p class="nube-nota">${escapeHtml(TEXTOS_NUBE.NOTA)}</p>
    </div>`, { confirmText: 'Cerrar', cancelText: null, variant: 'info' });
  const raiz = document.getElementById('nube-modal');
  if (!raiz) return;
  raiz.closest('.modal')?.classList.add('modal-nube');
  const $n = (id) => document.getElementById(id);
  const vivo = () => ruta.vigente() && raiz.isConnected;
  const input = $n('nube-url'), btnConectar = $n('nube-conectar'), btnGuardar = $n('nube-guardar'), btnVer = $n('nube-ver');
  const lista = $n('nube-lista');

  const decir = (texto, tipo) => {
    const m = $n('nube-msg');
    if (!texto) { m.hidden = true; m.textContent = ''; delete m.dataset.tipo; return; }
    m.textContent = texto;
    m.dataset.tipo = tipo;
    m.hidden = false;
  };
  const pintarConexion = (c) => {
    const est = $n('nube-estado');
    est.textContent = c ? textoConectado(c.uid, fmtDiaCorto(c.vence)) : '';
    est.hidden = !c;
    const sola = $n('nube-sola');
    sola.innerHTML = c ? lineasDeNube().map((l) => `<p class="nube-estado">${escapeHtml(l)}</p>`).join('') : '';
    sola.hidden = !c;
    $n('nube-acciones').hidden = !c;
    if (!c) { lista.hidden = true; lista.innerHTML = ''; }
  };
  // Un error de la nube trae su texto; cualquier otra cosa es un error de programación: se dice igual y va crudo a la consola.
  const fallo = (e, que) => {
    if (!e?.texto) console.warn(`[nube] ${que}`, e);
    pintarConexion(leerConexion().conexion);   // sin token (caducado, de otra cuenta), se van los botones; y la base pudo cambiar
    decir(e?.texto || TEXTOS_NUBE.RED, 'error');
  };

  pintarConexion(conexion);
  if (descartado === 'otra-cuenta') decir(TEXTOS_NUBE.OTRA_CUENTA_GUARDADA, 'error');
  else if (descartado === 'vencido') decir(TEXTOS_NUBE.CADUCADA, 'error');

  // Enter en el campo conecta (y no cierra el modal, que con Enter confirma).
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    e.stopPropagation();
    btnConectar.click();
  });

  btnConectar.onclick = async () => {
    if (btnConectar.disabled) return;
    const v = validarDireccion(input.value);
    if (!v.ok) { decir(v.texto, 'error'); return; }
    btnConectar.disabled = true;
    decir(TEXTOS_NUBE.CONECTANDO, 'info');
    try {
      const c = await conectarNube(input.value);
      if (!vivo()) return;
      input.value = v.url;
      pintarConexion(c);
      decir('', null);
    } catch (e) {
      if (!vivo()) return;
      fallo(e, 'conectar');
    } finally {
      if (vivo()) btnConectar.disabled = false;
    }
  };

  btnGuardar.onclick = async () => {
    if (btnGuardar.disabled) return;
    btnGuardar.disabled = true;   // en el mismo paso del clic: el segundo clic no llega a nada
    decir(TEXTOS_NUBE.GUARDANDO, 'info');
    try {
      const g = await guardarEnNube();
      _nubeUltimaGuardada = g.fecha;
      if (!vivo()) return;
      pintarConexion(leerConexion().conexion);   // la línea de «Al día»
      decir(textoGuardada({ fecha: fechaDeCopia(g.fecha), bytes: g.bytes, bytesSinComprimir: g.bytesSinComprimir, errores: g.errores }), g.errores ? 'error' : 'ok');
    } catch (e) {
      if (!vivo()) return;
      fallo(e, 'guardar');
    } finally {
      if (vivo()) btnGuardar.disabled = false;
    }
  };

  // «Traer la última copia» (tanda 157): se baja, se cierra este modal y sigue el import de siempre, con su confirmación.
  const btnTraer = $n('nube-traer');
  btnTraer.onclick = async () => {
    if (btnTraer.disabled) return;
    btnTraer.disabled = true;
    decir(TEXTOS_AUTO.TRAYENDO, 'info');
    showProgress(TEXTOS_AUTO.TRAYENDO, 0, 0);
    try {
      await traerUltimaCopia(async (texto, opciones) => {
        hideProgress();
        if (!vivo()) return;
        closeTop();
        await cargarCopia(texto, opciones);
      });
    } catch (e) {
      hideProgress();
      if (!vivo()) return;
      fallo(e, 'traer');
    } finally {
      if (vivo()) btnTraer.disabled = false;
    }
  };

  btnVer.onclick = async () => {
    if (btnVer.disabled) return;
    btnVer.disabled = true;
    try {
      const copias = await listarCopiasDeNube();
      if (!vivo()) return;
      lista.innerHTML = htmlListaNube(copias);
      lista.hidden = false;
      lista.querySelectorAll('.nube-bajar').forEach((b) => { b.onclick = () => bajar(b); });
    } catch (e) {
      if (!vivo()) return;
      fallo(e, 'ver copias');
    } finally {
      if (vivo()) btnVer.disabled = false;
    }
  };

  async function bajar(b) {
    if (b.disabled) return;
    b.disabled = true;
    const fecha = b.dataset.fecha;
    try {
      const r = await bajarCopiaDeNube(fecha);
      if (!vivo()) return;
      decir(textoDescargada(r.nombre), 'ok');
    } catch (e) {
      if (!vivo()) return;
      if (e?.codigo === 'no-aparece') {
        decir(fecha === _nubeUltimaGuardada ? textoTodaviaNoAparece(fechaDeCopia(fecha)) : e.texto.replace(fecha, fechaDeCopia(fecha)), 'error');
      } else fallo(e, 'bajar');
    } finally {
      if (vivo()) b.disabled = false;
    }
  }
}

// «Importar todo» (v=334): vuelve a cargar una copia de «Exportar todo» (`util/copia-importar.js`). Solo agrega lo que
// falta y une las listas; nunca borra ni cambia lo que ya hay. Nada se escribe hasta «Importar», y «Cancelar» no escribe
// nada. Si escribió algo, aunque sea a medias, la página se recarga (v=335; a medias, desde v=336): ver abajo.
// Cuándo suben a Spotify los ocultos que trae una copia: la próxima vez que se abre una de las siete vistas que
// sincronizan su almacén al abrirse (`hiddenStore.ready()` en el camino de su `render()`; comprobadas en la tanda 80:
// skips.js, zero-plays.js, sin-clasificar.js —si hay me gusta en la caché—, wthree.js —con su playlist cargada—,
// discover-artists.js, new-releases.js y follow-artists.js), o con uno de los DOS clics que hacen el primer `ready()`
// de los artistas ocultos en esa carga (v=336, tanda 81): elegir un artista en Artistas similares
// (`similar-artists.js`, `pickSourceArtist`) y «Generar recomendaciones» (`recommendations.js`, `run`). No hay un
// décimo camino: el lote de la barra de Descubrir/Novedades (`fijarOcultosDeAlbumes`) vive dentro de esas dos vistas.
// Con los nombres del menú (`app.js`). Va en el modal de CONFIRMACIÓN: es antes de decidir cuando sirve saberlo.
const OCULTOS_CUANDO = 'Los ocultos que se agreguen se subirán a sus listas de Spotify la próxima vez que abras Skips crónicos, Sin plays, Sin clasificar, W-Three helper, Sin escuchar de tus artistas, Novedades de tus artistas o Seguir artistas, o cuando elijas un artista en Artistas similares o pulses «Generar recomendaciones» en Recomendaciones.';

async function handleImportTodo(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;
  let texto;
  try {
    texto = await file.text();
  } catch (err) {
    console.warn('[import-todo]', err);
    showToast(`No se ha podido leer la copia: ${err?.message || err}`, 'error');
    return;
  }
  await cargarCopia(texto);
}

// Desde que se tiene el texto (tanda 157): lo usan «Importar todo», sin opciones, y «Traer la última copia» de «Nube…», con dos:
//   nota        una línea más en la confirmación (qué vuelve además: los me gusta);
//   alAplicar   se llama SOLO si el import salió bien, antes del modal del resultado y de la recarga. Lo que devuelva, si
//               devuelve algo, se dice en ese modal.
async function cargarCopia(texto, { nota = '', alAplicar = null } = {}) {
  let plan;
  try {
    ({ plan } = await importarCopiaCompleta(texto));
  } catch (err) {
    console.warn('[import-todo]', err);
    showToast(`No se ha podido leer la copia: ${err?.message || err}`, 'error');
    return;
  }
  if (plan.rechazo) {
    if (plan.rechazo.motivo === 'roto') { showToast(plan.rechazo.texto, 'error'); return; }
    await infoModal('No se puede cargar esta copia', `<p class="import-todo-motivo">${escapeHtml(plan.rechazo.texto)}</p><p>No se ha escrito nada.</p>`, { variant: 'warning', confirmText: 'Entendido' });
    return;
  }

  const fecha = plan.meta.exportadoEn ? new Date(plan.meta.exportadoEn).toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short' }) : 'sin fecha';
  const clases = (resumen) => `<ul class="import-todo-clases">${resumenEnPalabras(resumen).map(l => `<li><strong>${escapeHtml(l.titulo)}</strong>: ${escapeHtml(l.texto)}.</li>`).join('')}</ul>`;
  const fuera = plan.resumen.claves.noEntran;
  const ok = await alertModal('Importar todo', `
    <p>Copia del <strong>${escapeHtml(fecha)}</strong>, del usuario <strong>${escapeHtml(plan.meta.usuario || '')}</strong>.</p>
    <p>Solo se agrega lo que te falta y se unen las listas: no se borra ni se cambia nada de lo que ya tienes.</p>
    ${clases(plan.resumen)}${nota ? `<p class="import-todo-nota">${escapeHtml(nota)}</p>` : ''}
    <p class="import-todo-ocultos">${OCULTOS_CUANDO}</p>
    ${fuera.length ? `<details class="import-todo-fuera"><summary>Lo que no entra (${fuera.length.toLocaleString('es-ES')})</summary><ul>${fuera.map(f => `<li><code>${escapeHtml(f.clave)}</code>: ${escapeHtml(f.motivo)}</li>`).join('')}</ul></details>` : ''}
  `, { confirmText: 'Importar', cancelText: 'Cancelar', variant: 'info' });
  if (!ok) return;

  showProgress('Importando la copia…', 0, 0);
  let r;
  try {
    r = await aplicarPlan(plan);
  } catch (err) {
    r = { ok: false, motivo: 'error', error: err?.message || String(err), idb: 0, ls: 0 };
  }
  hideProgress();
  if (!r.ok) console.warn('[import-todo] no se aplicó entero:', r);
  // (v=336) Si escribió algo, también a medias (la cuota que cortó el bucle de `localStorage`, o IndexedDB escrita y
  // después un fallo o un rechazo al releer `localStorage`), la recarga es la misma de la 80: lo ya escrito es justo
  // lo que los almacenes en memoria pueden pisar. `importEscribio` es la MISMA función con la que `aplicarPlan` decide
  // avisar a las otras pestañas. Hasta v=335 el `return` de abajo iba antes del modal: esta pestaña no recargaba.
  if (!r.ok && importEscribio(r)) {
    const n = (x) => (x || 0).toLocaleString('es-ES');
    const faltaron = r.faltaron || [];
    const causa = escapeHtml(r.error || r.texto || r.motivo || 'sin motivo');
    await alertModal('La copia se ha importado a medias', `
      <p>Se han escrito ${n(r.idb)} ${r.idb === 1 ? 'clave' : 'claves'} en IndexedDB y ${n(r.ls)} en localStorage.</p>
      ${faltaron.length
        ? `<p>Faltan ${n(faltaron.length)} de localStorage (${causa}): ${faltaron.map(escapeHtml).join(', ')}.</p>`
        : `<p>No se ha llegado a escribir en localStorage (${causa}).</p>`}
      <p>Lo que ya tenías sigue entero.</p>
      <p>La página se recarga ahora para que todas las vistas vean lo que sí se ha escrito. Puedes volver a importar la misma copia después: lo que ya entró no se duplica.</p>
    `, { confirmText: 'Recargar ahora', cancelText: null, variant: 'warning' });
    location.reload();
    return;
  }
  if (!r.ok) {
    if (r.motivo === 'idb') showToast(`No se ha importado nada: IndexedDB no ha aceptado la escritura (${r.error}).`, 'error');
    else if (r.motivo === 'ls') showToast(`Importación INCOMPLETA: ${r.ls.toLocaleString('es-ES')} claves de localStorage escritas y ${r.faltaron.length.toLocaleString('es-ES')} sin escribir (${r.error}). Lo que ya tenías sigue entero. Faltaron: ${r.faltaron.join(', ')}.`, 'error');
    else if (r.motivo === 'red') showToast(`No se ha importado nada: el plan traía claves que no pueden entrar (${(r.malas || []).join(', ')}).`, 'error');
    else showToast(`No se ha importado nada: ${r.texto || r.error || r.motivo}`, 'error');
    return;
  }
  let aviso = '';
  if (alAplicar) {
    try { aviso = await alAplicar(); } catch (err) { console.warn('[import-todo] después de importar:', err); }
  }
  const s = r.resumen.claves;
  // (v=335) La recarga es OBLIGADA: los almacenes de ocultos (y
  // `discover_escuchados`) tienen su conjunto de antes en memoria y, si se tocan
  // sin recargar, lo guardan encima de lo importado. El modal no ofrece
  // «Cerrar» (`cancelText: null`) y, se cierre como se cierre (el botón,
  // Escape, clic afuera, un cambio de ruta), recarga. Las OTRAS pestañas ya
  // recibieron el aviso de `aplicarPlan` (`util/canal-copia.js`).
  await alertModal('Copia importada', `
    <p>Hecho: ${s.agregan.length.toLocaleString('es-ES')} ${s.agregan.length === 1 ? 'clave agregada' : 'claves agregadas'} y ${s.unen.length.toLocaleString('es-ES')} ${s.unen.length === 1 ? 'unida' : 'unidas'} con lo tuyo. No se ha borrado ni cambiado nada de lo que ya tenías.</p>
    ${clases(r.resumen)}${aviso ? `<p class="import-todo-nota">${escapeHtml(aviso)}</p>` : ''}
    <p>La página se recarga ahora para que todas las vistas lo vean: hasta entonces, algunas siguen con lo de antes en memoria, y si cambias algo en ellas podrían no contar lo importado.</p>
  `, { confirmText: 'Recargar ahora', cancelText: null, variant: 'info' });
  location.reload();
}

async function handleImportAll(e) {
  const file = e.target.files?.[0];
  e.target.value = '';
  if (!file) return;

  try {
    const text = await file.text();
    const parsed = JSON.parse(text);

    const inspection = inspectImportPayload(parsed);
    if (!inspection.hasLikes && !inspection.hasTags) {
      showToast('El archivo no tiene ni likes ni tags reconocibles — ¿estás seguro que es un export de spotify-tools?', 'error');
      return;
    }
    if (!inspection.hasLikes) {
      const ok = await alertModal(
        'Este archivo no tiene likes',
        `<p>El JSON trae <strong>0 tracks</strong> en likes pero sí <strong>${inspection.tagsCount.toLocaleString('es-ES')} artistas con tags</strong>.</p>
         <p>Si buscabas cargar tu biblioteca de Liked Songs, este archivo <strong>no sirve</strong> — cárgala desde el botón "Cargar desde Spotify" y después exporta con la versión actual (v=39+).</p>
         <p>Si solo querías los tags para clasificar en Por género, sigue.</p>`,
        { variant: 'warning', confirmText: 'Importar solo los tags', cancelText: 'Cancelar' }
      );
      if (!ok) return;
    }

    showProgress('Importando...', 0, 0);
    let currentUserId = null;
    try { currentUserId = await getCurrentUserId(); } catch {}
    const result = await importAllData(parsed, ({ message }) => {
      showProgress(message, 0, 0);
    }, { currentUserId });
    hideProgress();
    const parts = [];
    if (result.likesImported > 0) parts.push(`${result.likesImported.toLocaleString('es-ES')} likes`);
    if (result.likesAdded > 0) parts.push(`+${result.likesAdded} nuevos traídos`);
    if (result.tagsImported > 0) parts.push(`${result.tagsImported} artistas nuevos`);
    if (result.tagsUpdated > 0) parts.push(`${result.tagsUpdated} actualizados`);
    if (result.configApplied > 0) parts.push(`${result.configApplied} preferencias tuyas restauradas`);
    if (result.configSkipped) parts.push(`config del backup ignorada (no es tu cuenta)`);
    const msg = parts.length > 0 ? `Importado: ${parts.join(' · ')}` : 'Archivo importado (sin cambios)';
    const type = result.likesImported === 0 && inspection.hasLikes === false ? 'error' : 'success';
    // (v=346) Los me gusta del archivo no entraron (de otra cuenta, sin dueño o sin saber quién sos): el toast lo dice,
    // y si no entró ninguna otra cosa, en rojo.
    if (result.likesSkipped) {
      const nadaMas = !result.tagsImported && !result.tagsUpdated && !result.configApplied;
      const aviso = TEXTOS_LIKES_SIN_IMPORTAR[result.likesSkipped] || 'Los me gusta del archivo no se han importado.';
      showToast(parts.length > 0 ? `${aviso} ${msg}` : aviso, nadaMas ? 'error' : 'info');
    } else {
      showToast(msg, type);
    }
    loadData(false);
  } catch (err) {
    hideProgress();
    showToast('Error importando: ' + err.message, 'error');
  }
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

// (v=349) Devuelve la lista de me gusta si salió bien y `null` si no: la usa «Rehacer me gusta desde Spotify». Lo que
// pinta no cambió, y los demás llamadores ignoran el valor. `rehacer: true` (solo ese botón) cambia la línea de debajo de
// «Detener carga»: con `force`, un corte no se retoma, así que «la próxima vez retoma desde donde quedó» sería falso.
async function loadData(forceRefresh, { rehacer = false } = {}) {
  const content = document.getElementById('dash-content');
  if (!content) return null;

  // ⚠️ Antes: `if (forceRefresh) invalidateLikesCache();` — borraba las ~9.400
  // canciones ANTES de bajar el reemplazo, así que un 429 a mitad de camino
  // dejaba al usuario sin nada. `force` se pasa a getAllLikedTracks, que se
  // salta la lectura del caché pero solo lo pisa con una carga completa.

  _loadController = new AbortController();
  const startTime = Date.now();

  content.innerHTML = `
    <div class="card dash-state-card dash-state-card-center">
      <div class="spinner spinner-lg" style="margin:0 auto 16px"></div>
      <div id="dash-load-text" style="font-size:15px;margin-bottom:6px;font-weight:500">Cargando Liked Songs...</div>
      <div id="dash-load-eta" style="font-size:13px;color:var(--color-text-secondary);margin-bottom:18px">Calculando ETA...</div>
      <div style="height:10px;background:var(--color-elevated);border-radius:5px;overflow:hidden;margin-bottom:22px">
        <div id="dash-load-bar" style="height:100%;background:var(--color-accent);width:0%;transition:width 0.2s"></div>
      </div>
      <button class="btn btn-danger" id="dash-cancel-btn" style="min-width:180px">Detener carga</button>
      <div style="font-size:12px;color:var(--color-text-muted);margin-top:12px">${rehacer ? 'Si la detienes, la copia que ya tienes queda como estaba.' : 'Puedes detener sin problema — la próxima vez retoma desde donde quedó.'}</div>
    </div>
  `;

  const textEl = document.getElementById('dash-load-text');
  const etaEl = document.getElementById('dash-load-eta');
  const barEl = document.getElementById('dash-load-bar');
  document.getElementById('dash-cancel-btn').onclick = () => {
    _loadController?.abort();
  };

  const formatEta = (secs) => {
    if (!isFinite(secs) || secs <= 0) return '';
    if (secs < 60) return `~${Math.round(secs)}s restantes`;
    const m = Math.floor(secs / 60);
    const s = Math.round(secs % 60);
    return `~${m}m ${s}s restantes`;
  };

  // (v=350) Después de cada `await`, si `#dash-content` ya no está en el documento (saliste de la ruta), no se escribe nada
  // y se sale: la lista si la descarga salió bien, `null` si no. Un teardown no corta un `await` (v=174). Y los botones se
  // buscan DENTRO de `content`: `document.getElementById` de un nodo desenganchado da `null` y tiraba en el `onclick`.
  let likes;
  try {
    likes = await getAllLikedTracks(({ loaded, total, cached }) => {
      if (cached) {
        textEl.textContent = `Usando caché local (${loaded.toLocaleString('es-ES')} likes)`;
        etaEl.textContent = 'Listo desde cache.';
        barEl.style.width = '100%';
      } else {
        const pct = total > 0 ? Math.min(100, (loaded / total) * 100) : 0;
        textEl.textContent = `${loaded.toLocaleString('es-ES')} / ${(total || '?').toLocaleString('es-ES')} likes`;
        barEl.style.width = `${pct}%`;
        const elapsed = (Date.now() - startTime) / 1000;
        if (loaded > 0 && total > 0 && elapsed > 2) {
          const rate = loaded / elapsed;
          const remaining = (total - loaded) / rate;
          etaEl.textContent = formatEta(remaining);
        }
      }
    }, { signal: _loadController.signal, force: !!forceRefresh });
  } catch (e) {
    if (!content.isConnected) return null;
    // REGLA: si algo falla, el contenido queda VISIBLE.
    //
    // Antes esto pintaba un cartel de error y un botón «Volver», borrando de
    // paso cualquier cosa que hubiera en pantalla: un 429 a mitad de camino te
    // dejaba mirando un callejón sin salida. Ahora el error se cuenta, pero
    // debajo se pinta lo que SÍ hay — la caché completa si existe, y si no la
    // pantalla de arranque con el parcial y sus botones.
    const cancelled = e.message.includes('cancelada');
    const { items: rescatados } = await getBestAvailableLikes();
    if (!content.isConnected) return null;

    // (v=350) Con «Rehacer» (`force`) un corte no se retoma, y «Reintentar» (`loadData(false)`) solo volvería a cargar la
    // copia vieja, que ya se pinta debajo: otra línea y sin ese botón. Sin `rehacer`, el cartel es byte a byte el de antes.
    content.innerHTML = `
      <div class="card" style="border-left:3px solid var(--color-${cancelled ? 'warning' : 'error'});margin-bottom:16px">
        <p style="margin:0 0 6px;font-weight:500">
          ${cancelled ? 'Descarga cancelada.' : 'No se han podido descargar los me gusta.'}
        </p>
        <p style="margin:0;font-size:13px;color:var(--color-text-secondary)">${escapeHtml(e.message)}</p>
        <p style="margin:8px 0 0;font-size:13px;color:var(--color-text-secondary)">
          ${rehacer ? 'La copia que ya tenías queda como estaba. Para volver a intentarlo, usa «Rehacer me gusta desde Spotify» en el ⚙.' : 'El progreso descargado se conserva: al reintentar se retoma donde se quedó.'}
        </p>
        <div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap">
          ${rehacer ? '' : `<button class="btn btn-primary btn-sm" id="dash-retry-btn">Reintentar</button>
          `}<button class="btn btn-secondary btn-sm" id="dash-back-btn">Volver a empezar</button>
        </div>
      </div>
      <div id="dash-rescate"></div>
    `;
    const retryBtn = content.querySelector('#dash-retry-btn');
    if (retryBtn) retryBtn.onclick = () => loadData(false);
    content.querySelector('#dash-back-btn').onclick = renderStartScreen;

    // Lo que sobrevivió al fallo se pinta igual. Un dashboard con datos de ayer
    // es infinitamente más útil que un cartel de error.
    const hueco = content.querySelector('#dash-rescate');
    if (rescatados.length > 0) {
      try {
        charts.forEach(c => c.destroy());
        charts = [];
        const statsRescate = computeStats(rescatados);
        renderDashboard(hueco, statsRescate);
        _lastStats = statsRescate;
        _lastContainer = hueco;
      } catch (err) {
        console.info('[dashboard] no pude pintar la caché de rescate:', err.message);
      }
    }
    // Sin caché no hay nada que rescatar, pero tampoco queda un callejón sin
    // salida: los dos botones de arriba siguen ahí, y «Volver a empezar» lleva
    // a la pantalla de arranque, que ya sabe contar el parcial.
    return null;
  } finally {
    // En el `finally` y no dentro del `catch`: `tests/cache-solo-exitos.test.mjs` no deja asignar un `let` de módulo en un
    // `catch` (la 107B lo vio en rojo). En el fallo se suelta al terminar el `catch`, como hasta v=349; en el éxito, antes
    // de pintar.
    _loadController = null;
  }
  if (!content.isConnected) return likes;

  // (v=350) Pintar no es descargar: hasta v=349 esto iba dentro del `try` de la descarga, y si pintar tiraba con la copia
  // ya reemplazada, el cartel decía «No se han podido descargar» y `loadData` devolvía `null` (el modal de «Rehacer» no
  // salía). Ahora el error crudo va a la consola, el cartel dice lo que pasó y se devuelve la lista.
  try {
    charts.forEach(c => c.destroy());
    charts = [];

    const stats = computeStats(likes);
    renderDashboard(content, stats);
    _lastStats = stats;
    _lastContainer = content;
    refreshLastSyncLabel();
  } catch (err) {
    console.warn('[dashboard] se descargaron los me gusta pero no se pudo pintar el panel:', err);
    content.innerHTML = `
      <div class="card" style="border-left:3px solid var(--color-error);margin-bottom:16px">
        <p style="margin:0 0 6px;font-weight:500">Se han descargado tus me gusta, pero no se ha podido pintar el panel.</p>
        <p style="margin:0;font-size:13px;color:var(--color-text-secondary)">${escapeHtml(err?.message || String(err))}</p>
      </div>
    `;
  }
  return likes;
}

function computeStats(likes) {
  const decades = {};
  const artists = {};
  const albums = {};
  const addedByMonth = {};
  const addedByDow = [0, 0, 0, 0, 0, 0, 0];
  const addedByHour = new Array(24).fill(0);
  let totalDuration = 0;
  let explicitCount = 0;

  likes.forEach(item => {
    const t = item.track;
    if (!t) return;
    // v=126: sonidos funcionales fuera de todos los charts del dashboard.
    if (isJunkTrack(t.name, t.artists?.[0]?.name)) return;

    const year = parseInt(t.album?.release_date?.slice(0, 4));
    if (year) {
      const decade = `${Math.floor(year / 10) * 10}s`;
      decades[decade] = (decades[decade] || 0) + 1;
    }

    (t.artists || []).forEach(a => {
      if (a.name) artists[a.name] = (artists[a.name] || 0) + 1;
    });

    if (t.album?.name) {
      const key = `${t.album.name}|||${t.artists?.[0]?.name || ''}`;
      albums[key] = (albums[key] || 0) + 1;
    }

    if (item.added_at) {
      const date = new Date(item.added_at);
      const monthKey = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
      addedByMonth[monthKey] = (addedByMonth[monthKey] || 0) + 1;
      addedByDow[date.getDay()]++;
      addedByHour[date.getHours()]++;
    }

    totalDuration += t.duration_ms || 0;
    if (t.explicit) explicitCount++;
  });

  const sortedArtists = Object.entries(artists).sort((a, b) => b[1] - a[1]);

  const sortedMonths = Object.keys(addedByMonth).sort();
  const cumulativeByMonth = [];
  let cumulative = 0;
  sortedMonths.forEach(m => {
    cumulative += addedByMonth[m];
    cumulativeByMonth.push({ month: m, total: cumulative, added: addedByMonth[m] });
  });

  const uniqueArtists = Object.keys(artists).length;
  const uniqueAlbums = Object.keys(albums).length;

  return {
    total: likes.length,
    decades,
    topArtists: sortedArtists.slice(0, 15),
    uniqueArtists,
    uniqueAlbums,
    addedByMonth: cumulativeByMonth,
    addedByDow,
    addedByHour,
    totalDuration,
    explicitCount,
    explicitPct: likes.length > 0 ? Math.round((explicitCount / likes.length) * 100) : 0,
  };
}

function renderDashboard(container, stats) {
  const hours = Math.floor(stats.totalDuration / 3600000);
  // ⚠️ `toFixed(1)` da «398.4», con el PUNTO del inglés, y el copy de la app es
  // castellano de España: el separador decimal es la COMA. v=282 arregló el
  // gemelo de `hydrateHistorySection()` (el tile de «días de música» del
  // historial) y dejó este, así que la misma pantalla enseñaba «398.4 días de
  // música» en un tile y «185,6 días de música» en el otro. Mismo formateo que
  // allá, que es el que manda `CLAUDE.md`: `toLocaleString('es-ES')` explícito,
  // porque sin el locale se usa el del navegador (es-AR en las máquinas de Ian).
  const days = (hours / 24).toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  container.innerHTML = `
    <div class="dash-stats-row">
      <div class="stat-card">
        <div class="stat-value">${stats.total.toLocaleString('es-ES')}</div>
        <div class="stat-label">Liked Songs</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.uniqueArtists.toLocaleString('es-ES')}</div>
        <div class="stat-label" title="Cuenta a TODOS los artistas acreditados en cada like, colaboraciones y «feat.» incluidos. «Por artista» agrupa por el artista principal de cada canción, así que da bastante menos.">Artistas acreditados</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.uniqueAlbums.toLocaleString('es-ES')}</div>
        <div class="stat-label">Álbumes</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${hours.toLocaleString('es-ES')}h</div>
        <div class="stat-label">${days} días de música</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">${stats.explicitPct}%</div>
        <div class="stat-label">Explícitas</div>
      </div>
      <div class="stat-card stat-card-clickable" id="listened-albums-card">
        <div class="stat-value" id="listened-albums-value">—</div>
        <div class="stat-label" id="listened-albums-label">Álbumes escuchados</div>
      </div>
    </div>

    <div class="card" id="listened-year-card" style="margin-top:22px;margin-bottom:22px;display:none">
      <div class="listened-year-row">
        <div class="listened-year-head">
          <h3 style="margin:0">Álbumes escuchados por año</h3>
        </div>
        <div id="listened-year-tiles" class="listened-year-tiles-inline" style="color:var(--color-text-muted);font-size:13px">Cargando…</div>
        <button type="button" id="listened-year-info" class="info-btn listened-year-info-end" title="Sobre esta sección" aria-label="Sobre esta sección">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
        </button>
      </div>
    </div>

    <div class="dash-grid">
      <div class="card dash-chart-card">
        <h3>Por década</h3>
        <div class="chart-box"><canvas id="chart-decades"></canvas></div>
        <p class="chart-note">Tus canciones guardadas repartidas por la década en que se publicó el álbum.</p>
      </div>
      <div class="card dash-chart-card">
        <h3>Top 15 artistas <span style="font-weight:400;color:var(--color-text-muted);font-size:13px">· nº = canciones tuyas en likes</span></h3>
        <div class="chart-box"><canvas id="chart-artists"></canvas></div>
        <p class="chart-note">Canciones tuyas en Liked Songs.</p>
      </div>
      <div class="card dash-chart-card">
        <h3>Día de la semana</h3>
        <div class="chart-box"><canvas id="chart-dow"></canvas></div>
        <p class="chart-note">Qué día de la semana añades canciones a tus likes, según la fecha de guardado.</p>
      </div>
      <div class="card dash-chart-card">
        <h3>Hora del día</h3>
        <div class="chart-box"><canvas id="chart-hour"></canvas></div>
        <p class="chart-note">A qué hora del día añades canciones a tus likes, en la hora local de este equipo.</p>
      </div>
      <div class="card dash-chart-card dash-chart-wide">
        <h3>Evolución de la biblioteca</h3>
        <div class="chart-box"><canvas id="chart-evolution"></canvas></div>
        <p class="chart-note">Total acumulado de likes mes a mes, y cuántos añadiste en cada uno.</p>
      </div>
    </div>

    <div id="history-section" style="margin-top:20px;display:none">
      <div style="display:flex;align-items:baseline;gap:10px;margin:20px 0 12px 0;flex-wrap:wrap">
        <h2 style="margin:0;font-size:20px">Del historial de reproducción</h2>
        <span style="font-size:12px;color:var(--color-text-muted)">Tu Extended Streaming History real, no lo que likeaste</span>
      </div>
      <div class="dash-stats-row" id="history-stat-tiles"></div>
      <div class="dash-grid" style="margin-top:16px">
        <div class="card dash-chart-card dash-chart-wide">
          <h3>Evolución mensual — minutos escuchados</h3>
          <div class="chart-box"><canvas id="chart-history-monthly"></canvas></div>
          <p class="chart-note">Minutos que escuchaste cada mes, contando solo las reproducciones de 30 segundos o más.</p>
        </div>
        <div class="card dash-chart-card dash-chart-wide">
          <h3>Heatmap — cuándo escuchas <span style="font-weight:400;color:var(--color-text-muted);font-size:13px">· min / día × hora</span></h3>
          <div id="history-heatmap" style="display:flex;justify-content:center;align-items:center;padding:8px 0"></div>
          <p class="chart-note">Cada celda son los minutos acumulados en ese día de la semana y esa hora, en hora argentina. Cuanto más intenso el color, más escucha.</p>
        </div>
        <div class="card dash-chart-card dash-chart-wide">
          <h3>Top 20 artistas <span style="font-weight:400;color:var(--color-text-muted);font-size:13px">· por tiempo escuchado real</span></h3>
          <div class="chart-box chart-box-tall"><canvas id="chart-history-artists"></canvas></div>
          <p class="chart-note">Los artistas a los que más minutos dedicaste en todo tu historial, no los que más veces guardaste.</p>
        </div>
        <div class="card dash-chart-card dash-chart-wide">
          <h3>Top 20 álbumes <span style="font-weight:400;color:var(--color-text-muted);font-size:13px">· por tiempo escuchado real</span></h3>
          <div id="history-top-albums" class="dash-top-albums-grid"></div>
          <p class="chart-note">Los álbumes con más minutos escuchados. Cuenta el tiempo real de escucha, no el número de pistas distintas.</p>
        </div>
      </div>
    </div>

  `;

  buildCharts(stats);
  hydrateListenedAlbumsCard();
  hydrateListenedYearTiles();
  hydrateHistorySection();

  // Entrada al scrollear (v=159). Va DESPUÉS de `buildCharts`: los charts se
  // instancian con el contenedor ya medido y en su ancho definitivo. Animar
  // opacidad y `translateY` no cambia el ancho, así que el chart no se entera
  // — lo que rompería a Chart.js sería instanciarlo dentro del callback del
  // observer o con el contenedor en `display: none`, que mide 0.
  //
  // Son las 6 stat cards de arriba + los 9 `.dash-chart-card` (5 de likes y 4
  // del historial). Los 4 del historial cuelgan de `#history-section`, que nace
  // en `display: none`: el observer no los ve hasta que `hydrateHistorySection`
  // la muestra, y ahí entran solos.
  //
  // Los 6 tiles del historial NO se arman acá porque todavía no existen: los
  // pinta `hydrateHistorySection`, que los arma por su cuenta.
  armRevealAll('.dash-stats-row .stat-card', container, { stagger: 20 });
  armRevealAll('.dash-chart-card', container, { stagger: 28, maxStagger: 4 });
}

async function hydrateHistorySection() {
  const section = document.getElementById('history-section');
  if (!section) return;
  const h = await loadHistoryStats();
  // (v=353) Si la lectura FALLÓ (el registro de la tanda 109), la sección se muestra con la línea
  // y sin sus números —un cero sería inventado— y sin los gráficos vacíos. Sin fallo, como antes.
  if (!h && falloDeLecturaDelHistorial('stats')) {
    section.style.display = '';
    const grid = section.querySelector('.dash-grid');
    if (grid) grid.style.display = 'none';
    const tilesFallo = document.getElementById('history-stat-tiles');
    if (tilesFallo) tilesFallo.innerHTML = avisoHistorialIlegibleHtml('grid-column:1/-1');
    return;
  }
  if (!h || !h.years?.length) { section.style.display = 'none'; return; }
  section.style.display = '';
  _lastHistory = h;

  // Stat tiles arriba (6)
  //
  // Eran CINCO en la grilla de seis columnas de `.dash-stats-row`, así que
  // quedaba un hueco a la derecha. Las dos salidas eran estirar las cinco a
  // cinco columnas o agregar una sexta métrica, y la sexta gana con el número
  // delante (medido el 2026-10-07): a 1366 px las dos dan 0 huecos y el mismo
  // alto de 67 px, pero las columnas las fijan dos media queries —tres a 768 px
  // y dos a 600 px—, y cinco tiles no son divisibles por tres ni por dos: dejan
  // un hueco en CADA uno de esos dos anchos. Seis no deja ninguno en los tres.
  //
  // ⚠️ Y cuesta 0 peticiones: `unique_artists` ya viene en `totals` del mismo
  // `history-stats.json` que esta función ya tiene cargado para los otros cinco.
  const t = h.totals || {};
  const totalHours = Math.round((t.min || 0) / 60);
  // `toFixed(1)` da «185.6» con punto, y el copy de la app es español de España:
  // el separador decimal es la COMA. Se formatea con `toLocaleString('es-ES')`
  // como los otros cinco tiles, en vez de dejar el punto del inglés.
  const totalDays = ((t.min || 0) / 60 / 24).toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  // v=288: el QUINTO tile de ESTA MISMA fila decía «Skips 64.1%», con el punto
  // del inglés, a cuatro tiles del «185,6 días» de arriba. Era `${t.skip_pct}`
  // a secas: el número crudo del JSON (`totals.skip_pct = 64.1`), que
  // interpolado sale con punto y **no falla nunca** — sólo se ve mirando la
  // pantalla, igual que los «días» de v=287.
  //
  // ⚠️ Va con `toLocaleString('es-ES')` explícito y NO con un
  // `.replace('.', ',')`: es el criterio que manda `CLAUDE.md` («Copy de la
  // interfaz») y el mismo que usó v=287 para los días. Pedirle el separador al
  // locale en vez de clavar la coma a mano es justo lo que `pct()` de
  // `wrapped-apertura.js` hace mal, y no hay motivo para copiarlo.
  //
  // Sin locale explícito se usa el del NAVEGADOR, que en las máquinas de Ian es
  // es-AR: o sea que el bug se ve en su Chrome y no en una máquina en inglés.
  //
  // v=295 (tanda 43): el tile dice que EL TOTAL MEZCLA DOS FORMAS DE CONTAR. `totals.skip_pct`
  // suma años en los que Spotify no anotaba los saltos (hasta el 15/10/2022 solo queda el
  // rastro del botón «siguiente») con años en los que sí; el número no se recalcula, se avisa.
  // La frase es `AVISO_MEZCLA` (`util/corte-saltos.js`), la misma del tile «Skips» del año del
  // corte en `#wrapped`: no se escribe acá.
  // ⚠️ Por eso «skips» subió al VALOR («64,2% skips») y la etiqueta es el aviso solo. La
  // etiqueta (`.stat-label`) va en un renglón con `nowrap` + elipsis y mide 170 px a 1.366 y
  // 155 a 390: «Skips · mezcla dos formas de contar» mide 188,9 y se cortaba con «…» en los
  // dos anchos; la frase sola mide 151,2 y entra en los dos. El tile y su fila no cambian de
  // alto (67,3 a 1.366; 61 a 390). Medido en el DOM, sin tocar el CSS.
  const skipPct = Number(t.skip_pct || 0).toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const tiles = document.getElementById('history-stat-tiles');
  if (tiles) tiles.innerHTML = `
    <div class="stat-card"><div class="stat-value">${totalHours.toLocaleString('es-ES')}h</div><div class="stat-label">${totalDays} días de música</div></div>
    <div class="stat-card"><div class="stat-value">${(t.plays_valid || 0).toLocaleString('es-ES')}</div><div class="stat-label">Plays (≥30s)</div></div>
    <div class="stat-card"><div class="stat-value">${(t.days_active || 0).toLocaleString('es-ES')}</div><div class="stat-label">Días activos</div></div>
    <div class="stat-card"><div class="stat-value">${t.longest_streak || 0}</div><div class="stat-label">Racha más larga (días)</div></div>
    <div class="stat-card"><div class="stat-value">${skipPct}% skips</div><div class="stat-label">${AVISO_MEZCLA}</div></div>
    <div class="stat-card"><div class="stat-value">${(t.unique_artists || 0).toLocaleString('es-ES')}</div><div class="stat-label">Artistas distintos</div></div>
  `;
  // Estos 6 tiles NACEN ACÁ, después de que `renderDashboard` ya armó lo suyo,
  // así que hay que armarlos aparte. Sin esto la sección del historial entraba a
  // medias: los 4 charts de abajo se animaban y la fila de tiles de arriba
  // aparecía de golpe. Verificado en producción con v=159.
  if (tiles) armRevealAll('.stat-card', tiles, { stagger: 20 });

  pintarGraficosHistorial(h);

  // Top 20 álbumes por minutos (lista simple). Cada fila abre la ficha de álbum.
  const topAlbums = (h.top_albums_all_time || []).slice(0, 20);
  const listHolder = document.getElementById('history-top-albums');
  if (listHolder) {
    listHolder.innerHTML = topAlbums.map((a, i) => `
      <div class="track-row tc-clickable" data-alb-i="${i}" title="Click para ver la ficha del álbum">
        <span style="width:24px;text-align:center;color:var(--color-text-muted);font-weight:700;flex-shrink:0">${i + 1}</span>
        ${a.img ? `<img src="${a.img}" alt="" style="width:36px;height:36px;border-radius:4px;object-fit:cover;flex-shrink:0" loading="lazy">` : ''}
        <div class="track-info" style="min-width:0;overflow:hidden">
          <div class="track-name">${marqueeSpan(escapeHtml(a.name))}</div>
          <div class="track-artist">${escapeHtml(a.artist)}</div>
        </div>
        <span class="badge badge-accent" style="flex-shrink:0">${Math.round(a.min).toLocaleString('es-ES')}m</span>
      </div>
    `).join('');
    activateMarquee(listHolder);
    listHolder.querySelectorAll('[data-alb-i]').forEach(el => {
      el.onclick = () => {
        const a = topAlbums[+el.dataset.albI];
        if (a) openAlbumCard({ name: a.name, artist: a.artist, plays: a.plays, min: a.min, img: a.img });
      };
    });
  }
}

// Lo del historial que resuelve el color en JS: los dos gráficos y el heatmap.
// Aparte de `hydrateHistorySection` para que el cambio de paleta (v=239) los
// repinte sin tocar tiles ni Top 20 y sin volver a pedir el historial.
function pintarGraficosHistorial(h) {
  // Se lee acá, en cada pintada, y no al importar el módulo: ver el aviso de
  // `coloresAcento()`.
  const ac = coloresAcento();

  // Evolución mensual (line)
  if (h.monthly?.length) {
    makeChart('chart-history-monthly', {
      type: 'line',
      data: {
        labels: h.monthly.map(m => m.m),
        datasets: [{
          data: h.monthly.map(m => m.min),
          borderColor: ac.accent,
          backgroundColor: ac.accentSoft,
          fill: true,
          borderWidth: 2,
          pointRadius: 0,
          pointHoverRadius: 4,
          tension: 0.25,
        }],
      },
      options: {
        ...CHART_DEFAULTS,
        plugins: {
          ...CHART_DEFAULTS.plugins,
          tooltip: {
            ...CHART_DEFAULTS.plugins.tooltip,
            callbacks: {
              title: items => items[0]?.label || '',
              label: ctx => `${Math.round(ctx.parsed.y).toLocaleString('es-ES')} min`,
            },
          },
        },
        scales: {
          ...CHART_DEFAULTS.scales,
          x: {
            ...CHART_DEFAULTS.scales.x,
            ticks: {
              ...CHART_DEFAULTS.scales.x.ticks,
              maxRotation: 0,
              autoSkip: true,
              maxTicksLimit: 12,
              callback: function (val) {
                const label = this.getLabelForValue(val);
                return label && label.endsWith('-01') ? label.slice(0, 4) : '';
              },
            },
          },
        },
      },
    });
  }

  // Heatmap 7×24. El dato viene en UTC; la hora argentina se pone acá (T159).
  renderHeatmap(semanaEnHoraLocal(h.heatmap));

  // Top 20 artistas por minutos (bar horizontal)
  const topArtists = (h.top_artists_all_time || []).slice(0, 20);
  if (topArtists.length) {
    makeChart('chart-history-artists', {
      type: 'bar',
      data: {
        labels: topArtists.map(a => a.name),
        datasets: [{
          data: topArtists.map(a => a.min),
          backgroundColor: ac.accent,
          borderRadius: 4,
          borderSkipped: false,
        }],
      },
      options: {
        ...CHART_DEFAULTS,
        ...artistHoverHandlers(topArtists.map(a => a.name)),
        indexAxis: 'y',
        // mode 'y' + intersect:false: en barras horizontales proyecta el Y del mouse
        // a la fila de categoría — engancha la barra que el ojo espera, sin off-by-one
        // por el label pintado abajo del centro del bar.
        interaction: { mode: 'nearest', intersect: false, axis: 'y' },
        plugins: {
          ...CHART_DEFAULTS.plugins,
          tooltip: {
            ...CHART_DEFAULTS.plugins.tooltip,
            callbacks: {
              title: items => items[0]?.label || '',
              label: ctx => `${Math.round(ctx.parsed.x).toLocaleString('es-ES')} min`,
            },
          },
        },
        scales: {
          ...CHART_DEFAULTS.scales,
          x: {
            ...CHART_DEFAULTS.scales.x,
            title: { display: true, text: 'Minutos totales escuchados', color: '#8888A0', font: { family: 'Inter', size: 11 } },
          },
          y: {
            ...CHART_DEFAULTS.scales.y,
            // ⚠️ `autoSkip: false` es lo que sostiene el alto de `.chart-box-tall`.
            //
            // Por defecto Chart.js decide solo cuántas etiquetas de categoría
            // caben, y cuando la banda por barra baja de ~19,6 px pinta DIEZ en
            // vez de veinte: la mitad de los artistas desaparece del eje sin
            // fallar, sin avisar y sin que el DOM cambie de tamaño. Medido el
            // 2026-10-07: a 460 px de caja salen 20 etiquetas, a 455 salen 10.
            //
            // Con el skip apagado siempre se pintan las veinte y el único límite
            // pasa a ser el solape, que es visible y se puede medir: la banda
            // tiene que quedar por encima de la línea de la tipografía (16,8 px
            // con Inter 14). Ésa es la cuenta que fija el 440 px de la hoja.
            ticks: { ...CHART_DEFAULTS.scales.y.ticks, autoSkip: false, font: { family: 'Inter', size: 14, weight: '500' } },
          },
        },
      },
    });
    wireChartHoverExit('chart-history-artists');
  }
}

function renderHeatmap(matrix) {
  // El acento, una vez por heatmap: son 168 celdas y cada una lo necesita.
  const ac = coloresAcento();
  const holder = document.getElementById('history-heatmap');
  if (!holder || !matrix || !matrix.length) return;

  const dayLabels = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];
  let max = 0;
  for (const row of matrix) for (const v of row) if (v > max) max = v;
  if (max === 0) { holder.innerHTML = '<div style="color:var(--color-text-muted);font-size:13px;padding:12px">Sin datos</div>'; return; }

  const vertical = window.matchMedia('(max-width: 600px)').matches;
  let svg, width, height;

  if (vertical) {
    // Mobile: 7 columnas (días) × 24 filas (horas). Aprovecha alto de la pantalla.
    const cellSize = 22;
    const cellGap = 3;
    const labelHeight = 22;   // fila superior con día
    const labelWidth = 26;    // columna izq con hora
    width = labelWidth + 7 * (cellSize + cellGap);
    height = labelHeight + 24 * (cellSize + cellGap);
    svg = `<svg viewBox="0 0 ${width} ${height}" style="width:100%;max-width:${width}px;height:auto;font-family:Inter,sans-serif;display:block">`;
    // etiquetas día (top)
    for (let d = 0; d < 7; d++) {
      const x = labelWidth + d * (cellSize + cellGap) + cellSize/2;
      svg += `<text x="${x}" y="${labelHeight - 6}" fill="#8888A0" font-size="11" text-anchor="middle">${dayLabels[d]}</text>`;
    }
    // filas de hora
    for (let h = 0; h < 24; h++) {
      const y = labelHeight + h * (cellSize + cellGap);
      if (h % 3 === 0) {
        svg += `<text x="${labelWidth - 4}" y="${y + cellSize/2 + 3}" fill="#8888A0" font-size="10" text-anchor="end">${h}h</text>`;
      }
      for (let d = 0; d < 7; d++) {
        const x = labelWidth + d * (cellSize + cellGap);
        const val = matrix[d][h] || 0;
        // `intensidad`, no `alpha`: `alpha` es ahora la función de theme-panel
        // que fabrica el rgba, y tenerlas con el mismo nombre acá sería pedirlo.
        const intensidad = val / max;
        const fill = intensidad === 0 ? ac.celdaVacia : alpha(ac.accent, 0.15 + intensidad * 0.85);
        const pctOfMax = Math.round(intensidad * 100);
        const delay = (h * 7 + d) * 4;
        svg += `<rect class="heatmap-cell" x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2" fill="${fill}" data-d="${d}" data-h="${h}" data-v="${Math.round(val)}" data-p="${pctOfMax}" style="animation-delay:${delay}ms"></rect>`;
      }
    }
    svg += '</svg>';
  } else {
    // Desktop: 24 columnas (horas) × 7 filas (días).
    const cellSize = 26;
    const cellGap = 4;
    const labelWidth = 44;
    const hourLabelHeight = 24;
    width = labelWidth + 24 * (cellSize + cellGap);
    height = hourLabelHeight + 7 * (cellSize + cellGap);
    svg = `<svg viewBox="0 0 ${width} ${height}" style="width:100%;max-width:${width}px;height:auto;font-family:Inter,sans-serif;display:block">`;
    for (let h = 0; h < 24; h++) {
      if (h % 3 !== 0) continue;
      const x = labelWidth + h * (cellSize + cellGap) + cellSize/2;
      svg += `<text x="${x}" y="${hourLabelHeight - 5}" fill="#8888A0" font-size="13" text-anchor="middle">${h}h</text>`;
    }
    for (let d = 0; d < 7; d++) {
      const y = hourLabelHeight + d * (cellSize + cellGap);
      svg += `<text x="${labelWidth - 5}" y="${y + cellSize/2 + 3}" fill="#8888A0" font-size="13" text-anchor="end">${dayLabels[d]}</text>`;
      for (let h = 0; h < 24; h++) {
        const x = labelWidth + h * (cellSize + cellGap);
        const val = matrix[d][h] || 0;
        // `intensidad`, no `alpha`: `alpha` es ahora la función de theme-panel
        // que fabrica el rgba, y tenerlas con el mismo nombre acá sería pedirlo.
        const intensidad = val / max;
        const fill = intensidad === 0 ? ac.celdaVacia : alpha(ac.accent, 0.15 + intensidad * 0.85);
        const pctOfMax = Math.round(intensidad * 100);
        const delay = (d * 24 + h) * 4;
        svg += `<rect class="heatmap-cell" x="${x}" y="${y}" width="${cellSize}" height="${cellSize}" rx="2" fill="${fill}" data-d="${d}" data-h="${h}" data-v="${Math.round(val)}" data-p="${pctOfMax}" style="animation-delay:${delay}ms"></rect>`;
      }
    }
    svg += '</svg>';
  }
  holder.innerHTML = svg;

  // Tooltip flotante custom
  let tip = document.getElementById('heatmap-tip');
  if (!tip) {
    tip = document.createElement('div');
    tip.id = 'heatmap-tip';
    tip.style.cssText = 'position:fixed;background:#0f0f18;border:1px solid #2a2a3a;border-radius:6px;padding:6px 10px;font-size:12px;color:#f0f0f5;pointer-events:none;z-index:9999;display:none;white-space:nowrap;box-shadow:0 4px 12px rgba(0,0,0,0.4);font-family:Inter,sans-serif';
    document.body.appendChild(tip);
  }

  holder.querySelectorAll('.heatmap-cell').forEach(rect => {
    rect.addEventListener('mouseenter', ev => {
      const d = +rect.dataset.d, h = +rect.dataset.h, v = +rect.dataset.v, p = +rect.dataset.p;
      const hourStr = String(h).padStart(2, '0') + ':00';
      tip.innerHTML = `<strong>${dayLabels[d]} ${hourStr}</strong><br><span style="color:#a68cf0">${v.toLocaleString('es-ES')} min</span> · ${p}% del pico`;
      tip.style.display = 'block';
    });
    rect.addEventListener('mousemove', ev => {
      const pad = 14;
      let x = ev.clientX + pad;
      let y = ev.clientY + pad;
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      if (x + tw > window.innerWidth) x = ev.clientX - tw - pad;
      if (y + th > window.innerHeight) y = ev.clientY - th - pad;
      tip.style.left = x + 'px';
      tip.style.top = y + 'px';
    });
    rect.addEventListener('mouseleave', () => { tip.style.display = 'none'; });
  });
}

async function hydrateListenedYearTiles() {
  const card = document.getElementById('listened-year-card');
  const holder = document.getElementById('listened-year-tiles');
  const infoBtn = document.getElementById('listened-year-info');
  if (!card || !holder) return;

  card.style.display = '';
  try {
    const data = await loadListenedAlbums();
    // (v=353) Lectura FALLIDA: la tarjeta se queda, con la línea en vez de los años (y sin la ⓘ,
    // que explica un criterio que no se pudo leer). Sin fallo, como antes.
    if (!data && falloDeLecturaDelHistorial('listened')) {
      holder.innerHTML = avisoHistorialIlegibleHtml();
      if (infoBtn) infoBtn.style.display = 'none';
      return;
    }
    if (!data || !data.years?.length) { card.style.display = 'none'; return; }

    const years = [...data.years].sort((a, b) => b.year - a.year);
    if (infoBtn && data.criteria) {
      infoBtn.onclick = () => {
        openModal({
          id: 'listened-year-info',
          html: `
            <div class="modal" style="max-width:440px">
              <div class="modal-hdr">
                <h3 class="modal-hdr-title">Álbumes escuchados por año</h3>
                <button class="btn btn-secondary btn-sm" data-close-modal title="Cerrar" aria-label="Cerrar">✕</button>
              </div>
              <p style="color:var(--color-text-secondary);font-size:14px;line-height:1.55;margin:0">
                Detectados en tu historial: un álbum entra en un año cuando en un mismo día escuchaste al menos <strong style="color:var(--color-text)">${data.criteria.min_tracks_sameday} tracks distintos</strong> o <strong style="color:var(--color-text)">${data.criteria.min_min_sameday} min</strong> de él. Haz click en un año para ver la lista completa.
              </p>
            </div>
          `
        });
      };
    }

    holder.innerHTML = years.map(y => `
      <button class="year-tile" data-year="${y.year}">
        <div class="year-tile-year">${y.year}</div>
        <div class="year-tile-count">${y.count.toLocaleString('es-ES')}</div>
      </button>
    `).join('');
    holder.querySelectorAll('.year-tile').forEach(tile => {
      tile.onclick = () => openHistoryYearModal(+tile.dataset.year, years.find(y => y.year === +tile.dataset.year), data.criteria);
    });
    // El contenedor de los tiles scrollea en horizontal (`overflow-y: hidden`),
    // así que NO es un root de scroll vertical y el observer usa el viewport,
    // que es lo correcto: lo que decide la entrada es que la fila entera llegue
    // a pantalla, no la posición dentro del carrusel.
    armRevealAll('.year-tile', holder, { stagger: 18, maxStagger: 8 });
  } catch (e) {
    holder.innerHTML = `<span style="color:var(--color-error)">Error cargando: ${escapeHtml(e.message)}</span>`;
  }
}

function openHistoryYearModal(year, bucket, criteria) {
  if (!bucket) return;
  const list = bucket.albums; // ya vienen ordenados desc por date
  const fmt = iso => {
    if (!iso) return '';
    const d = new Date(iso + 'T00:00:00');
    if (isNaN(d)) return iso;
    return d.toLocaleDateString('es-ES', { day: '2-digit', month: 'short', year: 'numeric' });
  };
  openModal({
    id: `dashboard-listened-year:${year}`,
    html: `
    <div class="modal modal-picker" style="max-width:560px">
      <h2 style="margin-bottom:4px">Álbumes escuchados en ${year}</h2>
      <p style="color:var(--color-text-secondary);font-size:13px;margin-bottom:10px">
        ${bucket.count.toLocaleString('es-ES')} álbum${bucket.count === 1 ? '' : 'es'} detectado${bucket.count === 1 ? '' : 's'} en ${year} (≥${criteria?.min_tracks_sameday || 4} tracks distintos o ≥${criteria?.min_min_sameday || 25} min en un mismo día).
      </p>
      <div class="picker-scroll">
        <div style="border:1px solid var(--color-border);border-radius:var(--radius-sm)">
          ${list.map(a => `
            <div class="pick-row" style="display:flex;align-items:center;gap:11px;padding:9px 12px;border-bottom:1px solid var(--color-border)">
              ${a.img ? `<img src="${a.img}" loading="lazy" class="pick-cover">` : `<div class="pick-cover" style="background:var(--color-elevated);display:flex;align-items:center;justify-content:center;color:var(--color-text-muted);font-size:16px">♪</div>`}
              <div style="flex:1;min-width:0">
                <div style="font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(a.name || '(sin nombre)')}</div>
                <div style="font-size:12px;color:var(--color-text-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(a.artist || '')}</div>
              </div>
              <div style="text-align:right;flex-shrink:0">
                <div style="font-size:11px;color:var(--color-text-muted)">${escapeHtml(fmt(a.date))}</div>
                <div style="font-size:11px;color:var(--color-text-muted)">${a.tracks_that_day} tks · ${Math.round(a.min_that_day)} min</div>
              </div>
            </div>
          `).join('')}
        </div>
      </div>
      <div class="modal-actions" style="margin-top:12px">
        <button class="btn btn-secondary" data-close-modal>Cerrar</button>
      </div>
    </div>
  `,
  });
}

async function hydrateListenedAlbumsCard() {
  const card = document.getElementById('listened-albums-card');
  const valueEl = document.getElementById('listened-albums-value');
  const labelEl = document.getElementById('listened-albums-label');
  if (!card) return;

  const listenedPl = getListenedPlaylist();
  const playlistId = listenedPl?.id || null;
  const playlistName = listenedPl?.name || null;

  const openPicker = () => openListenedAlbumsPicker({
    onSelect: hydrateListenedAlbumsCard,
    onClear: hydrateListenedAlbumsCard,
  });

  if (!playlistId) {
    valueEl.textContent = '+';
    valueEl.style.fontSize = '32px';
    labelEl.textContent = 'Configurar álbumes escuchados';
    card.onclick = openPicker;
    return;
  }

  const goToListened = () => { location.hash = '#listened'; };

  labelEl.textContent = 'Álbumes escuchados';
  card.onclick = goToListened;
  card.title = 'Ir a Álbumes escuchados';
  valueEl.style.fontSize = '';

  // Mostrar YA el conteo del historial (viene del IDB, instantáneo) para no dejar "..."
  try {
    const listened = await loadListenedAlbums();
    if (listened?.totals?.albums) {
      valueEl.textContent = listened.totals.albums.toLocaleString('es-ES');
    } else {
      valueEl.textContent = '—';
    }
  } catch {
    valueEl.textContent = '—';
  }

  // En segundo plano, actualizar con el conteo real de la playlist del registro.
  try {
    const items = await getAllPlaylistItems(playlistId);
    const albumIds = new Set();
    for (const it of items) {
      const albumId = it.item?.album?.id || it.track?.album?.id;
      if (albumId) albumIds.add(albumId);
    }
    valueEl.textContent = albumIds.size.toLocaleString('es-ES');
  } catch (e) {
    // dejamos el número del historial; no ensuciamos el UI con error acá
  }
}

// Los grises NO salen de la paleta y eso es deliberado: son los ejes, la
// rejilla y el fondo del tooltip, que no siguen el acento en ninguna paleta.
// Los del acento se fueron de acá en v=234 — ver `coloresAcento()`.
const CHART_COLORS = {
  text: '#8888A0',
  grid: 'rgba(42, 42, 58, 0.5)',
  surface: '#16161F',
};

// ── el acento de los gráficos ───────────────────────────────────────────────
//
// Hasta v=233 el violeta de fábrica estaba escrito a mano acá, así que con
// cualquier otra paleta el Dashboard entero seguía el tema y los seis gráficos
// y el heatmap se quedaban en violeta frío. Con Ámbar se ve de una.
//
// No se puede arreglar con un `sed` a `var(--color-accent)`: esto termina en
// `fillStyle` de un lienzo, y **el lienzo no resuelve variables CSS** — medido,
// el píxel sale negro. Hay que resolver el valor en JS, que es lo que ya hacen
// `track-card.js` y `artist-card.js` con el mismo `getComputedStyle`.
//
// ⚠️ ES UNA FUNCIÓN, NO UNA CONSTANTE, y ahí está todo el asunto. Una
// constante de módulo se evalúa al importar, o sea antes de que nadie haya
// pintado nada; una función se lee en el momento de construir el gráfico, que
// es cuando el tema ya está aplicado con seguridad.
//
// ⚠️ LO QUE ESTO **NO** ARREGLA, y está medido: Chart.js lee el color **una
// sola vez, al construir**. Con el gráfico ya vivo se cambió la paleta a Ámbar
// y se forzó `update('none')` + `draw()`: el píxel siguió violeta. Por eso,
// desde v=236, `applyTheme()` avisa con el evento `themechange` y el Dashboard
// destruye y rehace los gráficos y el heatmap (`onThemeChange`, arriba de todo;
// desde v=239 sin re-renderizar la vista entera). La ficha de pista y la de
// artista NO escuchan ese evento: siguen con el color con que se abrieron hasta
// que se cierran.
function coloresAcento() {
  // El mismo idiom que `track-card.js` y `artist-card.js`, con el mismo
  // respaldo por si algún día la variable no estuviera.
  const style = getComputedStyle(document.documentElement);
  const accent = style.getPropertyValue('--color-accent').trim() || '#7C3AED';
  return {
    accent,
    // Los mismos alfas de antes (0.3, 0.1 y 0.4), ahora sobre el acento real.
    // `alpha()` es la de `theme-panel.js`, la que fabrica `--color-accent-soft`
    // y compañía: acá hace falta la versión de JS porque el destino es un
    // lienzo, pero es la MISMA función, no una copia.
    accentLight: alpha(accent, 0.3),
    accentSoft: alpha(accent, 0.1),
    accentBorde: alpha(accent, 0.4),
    // La celda vacía del heatmap (v=236, antes `VACIA` acá abajo, un blanco
    // fijo al 3 % que con Papel es invisible sobre fondo claro — ver
    // PENDIENTES.md). `--color-border` ya está pensado para notarse sobre
    // `--color-surface` en las cuatro paletas de fábrica sin ser el acento:
    // es la misma marca que separa cualquier tarjeta, aplicada acá al hueco.
    celdaVacia: style.getPropertyValue('--color-border').trim() || '#2A2A3A',
  };
}

const CHART_DEFAULTS = {
  responsive: true,
  maintainAspectRatio: false,
  // 'nearest' + axis:'x' es lo correcto para bar charts VERTICALES (Por década,
  // Día de la semana, Hora del día, Evolución): agarra la barra cuya X está más
  // cerca del cursor. 'index'/'xy' anteriores enganchaban la barra de al lado
  // cuando el cursor caía entre dos. Los charts con indexAxis:'y' (Top artistas,
  // Top álbumes del historial) sobrescriben con axis:'y' abajo.
  interaction: {
    mode: 'nearest',
    intersect: false,
    axis: 'x',
  },
  plugins: {
    legend: { display: false },
    tooltip: {
      enabled: true,
      backgroundColor: 'rgba(15, 15, 24, 0.96)',
      titleColor: '#f0f0f5',
      titleFont: { family: 'Inter', size: 12, weight: '600' },
      bodyColor: '#a68cf0',
      bodyFont: { family: 'Inter', size: 13, weight: '500' },
      padding: 10,
      borderColor: '#2a2a3a',
      borderWidth: 1,
      cornerRadius: 8,
      displayColors: false,
      caretSize: 6,
      caretPadding: 8,
    },
  },
  scales: {
    x: {
      ticks: { color: CHART_COLORS.text, font: { family: 'Inter', size: 13 } },
      grid: { color: CHART_COLORS.grid },
      border: { color: CHART_COLORS.grid },
    },
    y: {
      ticks: { color: CHART_COLORS.text, font: { family: 'Inter', size: 13 } },
      grid: { color: CHART_COLORS.grid },
      border: { color: CHART_COLORS.grid },
    },
  },
};

function makeChart(id, config) {
  const ctx = document.getElementById(id);
  if (!ctx) return;
  const chart = new Chart(ctx, config);
  charts.push(chart);
  return chart;
}

// Hover-play para charts de artistas: apoyás el mouse en una barra y suena el
// tema más escuchado del artista (preview iTunes, se corta al salir). El delay
// de 500ms evita ametrallar la API barriendo el chart de punta a punta.
// Click en una barra → ficha del artista.
function artistHoverHandlers(labels) {
  return {
    onHover(evt, elements) {
      const canvas = evt.native?.target;
      if (canvas) canvas.style.cursor = elements?.length ? 'pointer' : '';
      if (elements?.length) {
        const name = labels[elements[0].index];
        hoverIn(`dash-art:${name}`, async () => {
          return await getArtistLikePreview(name);
        }, 500);
      } else {
        hoverOut();
      }
    },
    onClick(evt, elements) {
      if (!elements?.length) return;
      openArtistCard({ name: labels[elements[0].index] });
    },
  };
}

function wireChartHoverExit(id) {
  document.getElementById(id)?.addEventListener('mouseleave', hoverOut);
}

function buildCharts(stats) {
  const ac = coloresAcento();   // ver el aviso de `coloresAcento()`
  const sortedDecades = Object.entries(stats.decades).sort((a, b) => a[0].localeCompare(b[0]));

  makeChart('chart-decades', {
    type: 'bar',
    data: {
      labels: sortedDecades.map(d => d[0]),
      datasets: [{
        data: sortedDecades.map(d => d[1]),
        backgroundColor: ac.accent,
        borderRadius: 6,
        borderSkipped: false,
      }],
    },
    options: { ...CHART_DEFAULTS },
  });

  makeChart('chart-artists', {
    type: 'bar',
    data: {
      labels: stats.topArtists.map(a => a[0]),
      datasets: [{
        data: stats.topArtists.map(a => a[1]),
        backgroundColor: ac.accent,
        borderRadius: 4,
        borderSkipped: false,
      }],
    },
    options: {
      ...CHART_DEFAULTS,
      ...artistHoverHandlers(stats.topArtists.map(a => a[0])),
      indexAxis: 'y',
      // Ver dashboard "chart-history-artists": mismo motivo.
      interaction: { mode: 'nearest', intersect: false, axis: 'y' },
      scales: {
        ...CHART_DEFAULTS.scales,
        // v=126: la explicación pasó a un <p class="chart-note"> bajo el chart,
        // igual que el resto de los gráficos del dashboard.
        x: { ...CHART_DEFAULTS.scales.x },
        y: {
          ...CHART_DEFAULTS.scales.y,
          ticks: { ...CHART_DEFAULTS.scales.y.ticks, font: { family: 'Inter', size: 13 } },
        },
      },
    },
  });
  wireChartHoverExit('chart-artists');

  const dowLabels = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
  makeChart('chart-dow', {
    type: 'bar',
    data: {
      labels: dowLabels,
      datasets: [{
        data: stats.addedByDow,
        backgroundColor: ac.accent,
        borderRadius: 6,
        borderSkipped: false,
      }],
    },
    options: { ...CHART_DEFAULTS },
  });

  const hourLabels = Array.from({ length: 24 }, (_, i) => `${i}h`);
  makeChart('chart-hour', {
    type: 'bar',
    data: {
      labels: hourLabels,
      datasets: [{
        data: stats.addedByHour,
        backgroundColor: ac.accentLight,
        borderColor: ac.accent,
        borderWidth: 1,
        borderRadius: 3,
        borderSkipped: false,
      }],
    },
    options: {
      ...CHART_DEFAULTS,
      scales: {
        ...CHART_DEFAULTS.scales,
        x: { ...CHART_DEFAULTS.scales.x, ticks: { ...CHART_DEFAULTS.scales.x.ticks, maxRotation: 0, font: { family: 'Inter', size: 9 } } },
      },
    },
  });

  makeChart('chart-evolution', {
    type: 'line',
    data: {
      labels: stats.addedByMonth.map(m => m.month),
      datasets: [
        {
          label: 'Total acumulado',
          data: stats.addedByMonth.map(m => m.total),
          borderColor: ac.accent,
          backgroundColor: ac.accentSoft,
          fill: true,
          tension: 0.3,
          pointRadius: 0,
          pointHitRadius: 10,
          borderWidth: 2,
        },
        {
          label: 'Agregadas por mes',
          data: stats.addedByMonth.map(m => m.added),
          borderColor: ac.accentBorde,
          backgroundColor: 'transparent',
          borderWidth: 1,
          tension: 0.3,
          pointRadius: 0,
          pointHitRadius: 10,
          yAxisID: 'y1',
        },
      ],
    },
    options: {
      ...CHART_DEFAULTS,
      plugins: {
        ...CHART_DEFAULTS.plugins,
        legend: {
          display: true,
          position: 'top',
          labels: { color: CHART_COLORS.text, font: { family: 'Inter', size: 11 }, padding: 16 },
        },
      },
      scales: {
        ...CHART_DEFAULTS.scales,
        x: {
          ...CHART_DEFAULTS.scales.x,
          ticks: { ...CHART_DEFAULTS.scales.x.ticks, maxTicksLimit: 12, maxRotation: 45, font: { family: 'Inter', size: 10 } },
        },
        y: { ...CHART_DEFAULTS.scales.y, position: 'left' },
        y1: {
          ...CHART_DEFAULTS.scales.y,
          position: 'right',
          grid: { display: false },
        },
      },
    },
  });
}

// Contador live de plays trackeadas por Stats.fm — total lifetime incluyendo
// lo importado. Auto-refresh cada STATSFM_POLL_MS mientras el Dashboard está
// visible. Guarda el count inicial de la sesión para animar "+N nuevas" cuando
// Stats.fm registra plays nuevas en vivo.
const STATSFM_POLL_MS = 15000;
let _statsfmPollTimer = null;
let _statsfmSessionStart = null; // count al abrir la app (baseline para "+N nuevas")

async function pollStatsfmCount() {
  const u = getUsername();
  if (!u) return null;
  try {
    const res = await fetch(`https://api.stats.fm/api/v1/users/${encodeURIComponent(u)}/streams/stats?range=lifetime`);
    if (!res.ok) return null;
    const c = (await res.json()).items?.count;
    return typeof c === 'number' ? c : null;
  } catch { return null; }
}

function animateCount(el, from, to, ms = 800) {
  if (from === to) { el.textContent = to.toLocaleString('es-ES'); return; }
  const start = performance.now();
  function step(t) {
    const p = Math.min(1, (t - start) / ms);
    const eased = 1 - Math.pow(1 - p, 3);
    const val = Math.round(from + (to - from) * eased);
    el.textContent = val.toLocaleString('es-ES');
    if (p < 1) requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}

function renderStatsfmTicker(el, totalNow, exportPlays) {
  const deltaExport = exportPlays != null ? totalNow - exportPlays : null;
  const sessionBadge = (_statsfmSessionStart != null && totalNow > _statsfmSessionStart)
    ? `<span class="statsfm-ticker-session">+${(totalNow - _statsfmSessionStart).toLocaleString('es-ES')} desde que abriste</span>`
    : '';
  el.style.display = '';
  el.innerHTML = `
    <span class="statsfm-ticker-dot" aria-hidden="true"></span>
    <div class="statsfm-ticker-body">
      <div class="statsfm-ticker-count"><span class="statsfm-ticker-num">${totalNow.toLocaleString('es-ES')}</span> <span class="statsfm-ticker-label">plays hoy · Stats.fm</span></div>
      <div class="statsfm-ticker-meta">
        ${deltaExport != null && deltaExport > 0 ? `<span>+${deltaExport.toLocaleString('es-ES')} desde el export</span>` : ''}
        ${sessionBadge}
      </div>
    </div>
    <span class="statsfm-ticker-hint" title="Se actualiza solo cada 15 segundos mientras miras esta pantalla">actualiza cada 15s</span>
  `;
}

async function fillStatsfmTicker() {
  const el = document.getElementById('dash-statsfm-ticker');
  if (!el || !hasUsername()) return;
  if (_statsfmPollTimer) { clearInterval(_statsfmPollTimer); _statsfmPollTimer = null; }

  const [totalNow, hist] = await Promise.all([pollStatsfmCount(), _loadStatsForCounter().catch(() => null)]);
  if (totalNow == null) return;
  const exportPlays = hist?.totals?.plays_valid || null;
  if (_statsfmSessionStart == null) _statsfmSessionStart = totalNow;
  renderStatsfmTicker(el, totalNow, exportPlays);

  // Polling: cada 60s. Si el count sube, animo el número y flasheo el ticker.
  let lastCount = totalNow;
  _statsfmPollTimer = setInterval(async () => {
    if (!document.getElementById('dash-statsfm-ticker')) {
      clearInterval(_statsfmPollTimer); _statsfmPollTimer = null; return;
    }
    if (document.hidden) return; // ahorra requests si la pestaña no está visible
    const now = await pollStatsfmCount();
    if (now == null || now === lastCount) return;
    const target = document.getElementById('dash-statsfm-ticker');
    if (!target) return;
    renderStatsfmTicker(target, now, exportPlays);
    // Animar el número desde lastCount y flashear el ticker
    const numEl = target.querySelector('.statsfm-ticker-num');
    if (numEl) animateCount(numEl, lastCount, now);
    target.classList.remove('statsfm-ticker-flash');
    void target.offsetWidth; // reflow para reiniciar la animación
    target.classList.add('statsfm-ticker-flash');
    lastCount = now;
  }, STATSFM_POLL_MS);
}
