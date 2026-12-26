import { isLoggedIn, loginWithSpotify, entrarConOtraCuenta, logout } from './auth.js?v=406';
import { spotifyFetch, onRateLimit, revisarCambioDeUsuario, marcarArranqueDegradado } from './api.js?v=406';
import { getValidToken } from './auth.js?v=406';
import { cacheClearAll } from './storage.js?v=406';
import { idbClearAll } from './idb.js?v=406';
import { CONSERVAR_CLAVES, CONSERVAR_PREFIJOS, LO_QUE_SE_CONSERVA } from './util/limpiar-cache.js?v=406';
import { registerRoute, initRouter, rutasRegistradas } from './router.js?v=406';
import { showToast } from './ui/toast.js?v=406';
import { pageHeader, escapeHtml } from './ui/components.js?v=406';
import { installCrashGuard } from './ui/crash-guard.js?v=406';
import { auditarOcultos, leerIncidencias } from './util/hidden-sync.js?v=406';
import { getStack } from './ui/modal-stack.js?v=406';
import { installBackToTop } from './ui/back-to-top.js?v=406';
import { sesionActual, confirmarIdentidad, identidadConfirmada } from './util/sesion-confirmada.js?v=406';
import { applyStoredTheme, openThemePanel } from './ui/theme-panel.js?v=406';
import { escucharAvisoDeCopia } from './ui/aviso-copia.js?v=406';

import { render as renderSync } from './features/sync.js?v=406';
import { render as renderDedupe } from './features/dedupe.js?v=406';
import { render as renderDupalbums } from './features/duplicate-albums.js?v=406';
import { render as renderZombies } from './features/zombies.js?v=406';
import { render as renderVersions } from './features/versions.js?v=406';
import { render as renderDashboard } from './features/dashboard.js?v=406';
import { render as renderSmart } from './features/smart.js?v=406';
import { render as renderSimilar } from './features/similar-artists.js?v=406';
import { render as renderRabbit } from './features/rabbit-hole.js?v=406';
import { render as renderByGenre } from './features/by-genre.js?v=406';
import { render as renderByArtist } from './features/by-artist.js?v=406';
import { render as renderRecs } from './features/recommendations.js?v=406';
import { render as renderListened } from './features/listened.js?v=406';
import { render as renderWrapped } from './features/wrapped.js?v=406';
import { render as renderRecords } from './features/records.js?v=406';
import { render as renderCalendario } from './features/calendario.js?v=406';
import { render as renderMapa } from './features/mapa.js?v=406';
import { render as renderPuertas } from './features/puertas.js?v=406';
import { render as renderMenosSalteas } from './features/menos-salteas.js?v=406';
import { render as renderGeneros } from './features/generos.js?v=406';
import { render as renderMapaArtistas } from './features/mapa-artistas.js?v=406';
import { render as renderLluvia } from './features/lluvia.js?v=406';
import { openImportHistory } from './features/import-history.js?v=406';
import { bindOwnerLockedButtons, esCuentaDelDueno } from './features/history-data.js?v=406';
import { montarPrimerosPasos } from './features/primeros-pasos.js?v=406';
import { vigilarRuta } from './util/vigencia-ruta.js?v=406';
import { render as renderZeroPlays } from './features/zero-plays.js?v=406';
import { render as renderSkips } from './features/skips.js?v=406';
import { render as renderSearchLikes } from './features/search-likes.js?v=406';
import { render as renderWthree } from './features/wthree.js?v=406';
import { render as renderCovers } from './features/covers.js?v=406';
import { render as renderMosaico } from './features/mosaico.js?v=406';
import { render as renderDiscoverArtists } from './features/discover-artists.js?v=406';
import { render as renderFollowArtists } from './features/follow-artists.js?v=406';
import { render as renderNewReleases } from './features/new-releases.js?v=406';
import { render as renderSinClasificar } from './features/sin-clasificar.js?v=406';
import { render as renderRepasoLikes } from './features/repaso-likes.js?v=406';
import { render as renderBillboard } from './features/billboard.js?v=406';
import { render as renderDecadas } from './features/decadas.js?v=406';
import { pieCuotaHtml, montarPieCuota } from './ui/cuota-pie.js?v=406';
import './features/like-del-preview.js';   // (v=403) la letra L: agrega a me gusta el preview que suena

// ── Arranque degradado cuando /me está rate-limiteado (v=173) ────────────────
//
// El 28/08 Spotify devolvió 429 en TODO `/me/*` durante más de diez horas
// mientras el resto de la API (playlists, álbumes, búsqueda) respondía 200. La
// app se quedaba en la pantalla de bloqueo con un contador de 5 minutos, o sea
// **caída del todo por una request de identidad**, con la biblioteca entera
// alcanzable. Un punto único de fallo, y encima en el endpoint que Spotify
// limita antes que ninguno.
//
// Lo que hace falta para arrancar no es `/me`: es el id del usuario, y ese ya
// está en `fonoteca_last_user_id` de forma SÍNCRONA desde v=162 (lo escribe
// `getCurrentUserId()`). El perfil —nombre y avatar— es decoración de la
// barra lateral. Así que con 429 se arranca igual, con lo que haya, y se avisa.
//
// La pantalla de bloqueo queda SOLO para el caso en que no hay identidad
// ninguna (primerísima carga de este navegador): ahí sí no hay con qué seguir.
// ── Aviso global de espera por 429 ──────────────────────────────────────────
//
// REGLA: si la app está esperando a Spotify, tiene que decirlo. Hasta ahora la
// espera era muda —un `console.warn` que la extensión ni captura— y el spinner
// de la vista de turno seguía diciendo «Leyendo cache local…» durante toda la
// siesta. No hay forma de distinguir «bajando» de «dormido» de «colgado».
//
// Va acá y no en cada vista a propósito: `spotifyFetch` es el único sitio por
// el que pasan TODAS las llamadas, así que un solo oyente cubre las 25 rutas.
// Si mañana alguien escribe una vista nueva, ya está avisada sin hacer nada.
function montarAvisoDeEspera() {
  let el = null;
  let timer = null;
  let quedan = 0;

  const quitar = () => {
    clearInterval(timer);
    timer = null;
    el?.remove();
    el = null;
  };

  onRateLimit(({ wait, intento, maxRetries, pedidos }) => {
    if (!el) {
      el = document.createElement('div');
      el.className = 'aviso-espera';
      el.id = 'aviso-espera';
      el.innerHTML = `
        <span class="aviso-espera-punto" aria-hidden="true"></span>
        <span class="aviso-espera-texto"></span>
        <span class="aviso-espera-cuenta"></span>
      `;
      document.body.appendChild(el);
    }
    const textoEl = el.querySelector('.aviso-espera-texto');
    const cuentaEl = el.querySelector('.aviso-espera-cuenta');

    // Honestidad sobre de dónde sale el número: si Spotify no lo dice, no
    // inventamos precisión. Mismo criterio que el banner de modo degradado.
    const fuente = pedidos
      ? `Spotify pidió esperar ${pedidos} s.`
      : 'Spotify no dice cuánto hay que esperar.';
    textoEl.innerHTML = `<strong>Esperando a Spotify.</strong> Ha limitado las peticiones (429). `
      + `${fuente} Reintento ${intento} de ${maxRetries}. Lo que ya estaba cargado sigue en pantalla.`;

    quedan = Math.ceil(wait / 1000);
    clearInterval(timer);
    const pintar = () => {
      cuentaEl.textContent = quedan > 0 ? `${quedan} s` : 'reintentando…';
      if (quedan <= 0) { clearInterval(timer); timer = null; }
      quedan--;
    };
    pintar();
    timer = setInterval(pintar, 1000);

    // Si no llega otra espera, damos por hecho que Spotify volvió y el aviso se
    // va solo. `wait + 8 s` cubre la request siguiente sin dejarlo pegado.
    clearTimeout(el._limpieza);
    el._limpieza = setTimeout(quitar, wait + 8000);
  });
}

const PERFIL_CACHE_KEY = 'fonoteca_perfil_v1';
const LAST_USER_KEY = 'fonoteca_last_user_id';

function guardarPerfil(profile) {
  try {
    localStorage.setItem(PERFIL_CACHE_KEY, JSON.stringify({
      id: profile.id,
      display_name: profile.display_name || '',
      images: profile.images || [],
      guardadoEn: Date.now(),
    }));
  } catch { /* sin localStorage: no es motivo para no arrancar */ }
}

/**
 * El perfil con el que arrancar sin `/me`. Devuelve null solo si este navegador
 * nunca vio una sesión — ahí no hay nada que degradar.
 */
function perfilDeEmergencia() {
  try {
    const crudo = localStorage.getItem(PERFIL_CACHE_KEY);
    if (crudo) {
      const p = JSON.parse(crudo);
      if (p && p.id) return { ...p, deEmergencia: true };   // (T171) la identidad es la guardada, sin confirmar
    }
  } catch { /* sigue por el id pelado */ }
  try {
    const id = localStorage.getItem(LAST_USER_KEY);
    // Sin nombre ni avatar, pero con id: alcanza para arrancar y para prefKey().
    if (id) return { id, display_name: id, images: [], deEmergencia: true };
  } catch { /* nada */ }
  return null;
}

/** Segundos que Spotify pide esperar, si lo dice. Ver la nota de CORS abajo. */
function segundosDeEspera(res) {
  // ⚠️ `Retry-After` NO suele ser legible desde el navegador: es un header de
  // respuesta que Spotify no expone por CORS (`Access-Control-Expose-Headers`
  // no lo incluye), así que `headers.get()` devuelve null aunque el header
  // viaje. Se intenta igual porque si algún día lo exponen, esto lo aprovecha
  // solo — y mientras tanto el cartel dice honestamente que no se sabe.
  const v = res && res.headers ? res.headers.get('Retry-After') : null;
  const n = v ? parseInt(v, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
}

// Backoff: 30s, 1m, 2m, 4m, y de ahí 5m fijo. Arranca corto a propósito —
// el bloqueo puede ser de un minuto o de diez horas, y en el primer caso no
// tiene sentido hacer esperar cinco minutos.
const BACKOFF_SEGUNDOS = [30, 60, 120, 240, 300];

// (T172) Por qué no se pudo preguntar quién eres: 'limite' (429) | 'servidor' (5xx) | 'tope' | 'red'.
const FRASE_DEL_CORTE = {
  limite: 'Spotify está limitando las peticiones.',
  servidor: 'Spotify no contesta.',
  tope: 'Spotify no contesta.',
  red: 'No hay conexión.',
};
function textoDeLaFranja(causa) {
  return `<strong>${FRASE_DEL_CORTE[causa] || FRASE_DEL_CORTE.servidor}</strong> La app funciona con lo que tenías guardado.`
    + (identidadConfirmada() ? '' : ' Tu historial queda oculto hasta poder comprobar quién eres.');
}

function mostrarBannerDegradado(causa, onRecuperado) {
  document.getElementById('banner-degradado')?.remove();
  const banner = document.createElement('div');
  banner.id = 'banner-degradado';
  banner.className = 'banner-degradado';
  banner.innerHTML = `
    <span class="banner-degradado-punto" aria-hidden="true"></span>
    <span class="banner-degradado-texto" id="banner-degradado-causa">${textoDeLaFranja(causa)}</span>
    <span class="banner-degradado-estado" id="banner-degradado-estado"></span>
    <button class="btn btn-secondary btn-sm" id="banner-degradado-btn" type="button">Reintentar ahora</button>
  `;
  document.body.appendChild(banner);
  document.body.classList.add('con-banner-degradado');

  const causaEl = banner.querySelector('#banner-degradado-causa');
  const decirCausa = (c) => { causa = c; causaEl.innerHTML = textoDeLaFranja(c); };
  const estadoEl = banner.querySelector('#banner-degradado-estado');
  const btn = banner.querySelector('#banner-degradado-btn');
  let intento = 0;
  let restante = BACKOFF_SEGUNDOS[0];
  let timer = null;
  let probando = false;

  const formato = (s) => (s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`);

  const quitar = () => {
    clearTimeout(timer);
    window.removeEventListener('online', alVolverLaRed);
    banner.remove();
    document.body.classList.remove('con-banner-degradado');
  };

  const probar = async () => {
    if (probando) return;
    probando = true;
    btn.disabled = true;
    clearTimeout(timer);
    estadoEl.textContent = 'Probando…';
    try {
      const { sesion: entrada, res } = await preguntarQuienSoy();
      if (res.ok) {
        const profile = await res.json();
        quitar();
        await onRecuperado(profile, entrada);
        return;
      }
      // (T172) Una cuenta sin permiso no se queda en el modo degradado: el arranque le enseña su pantalla.
      if (res.status === 403) { location.reload(); return; }
      if (res.status === 401) {
        // Token vencido durante la espera: esto no lo arregla el backoff.
        estadoEl.textContent = 'Sesión vencida — recarga para volver a entrar.';
        btn.disabled = false; probando = false; clearTimeout(timer);
        return;
      }
      const nueva = causaDelEstado(res.status);
      if (nueva) decirCausa(nueva);
      const pedidos = segundosDeEspera(res);
      intento = Math.min(intento + 1, BACKOFF_SEGUNDOS.length - 1);
      restante = pedidos || BACKOFF_SEGUNDOS[intento];
      estadoEl.dataset.fuente = pedidos ? 'spotify' : 'estimado';
    } catch (e) {
      if (e.sesionMuerta) return;   // `getValidToken()` ya está recargando hacia el login
      if (e.pasajero) decirCausa(e.causa);
      estadoEl.dataset.fuente = 'estimado';
      intento = Math.min(intento + 1, BACKOFF_SEGUNDOS.length - 1);
      restante = BACKOFF_SEGUNDOS[intento];
      console.warn('[init] reintento degradado falló:', e.message);
    }
    probando = false;
    btn.disabled = false;
    tick();
  };

  const tick = () => {
    clearTimeout(timer);
    if (restante <= 0) { probar(); return; }
    // Que se note de dónde sale el número: si Spotify no lo dice, no inventamos
    // precisión que no tenemos. (T172) Solo con el 429: sin red o con un 503 no hay nada que Spotify pudiera decir.
    const fuente = causa !== 'limite' || estadoEl.dataset.fuente === 'spotify' ? '' : ' (estimado — Spotify no dice cuánto)';
    estadoEl.textContent = `Reintento en ${formato(restante)}${fuente}`;
    restante -= 1;
    timer = setTimeout(tick, 1000);
  };

  const alVolverLaRed = () => { restante = 0; probar(); };
  btn.onclick = alVolverLaRed;
  window.addEventListener('online', alVolverLaRed);
  tick();
}

// (T172) `/me`, con un tope que cubre también el cuerpo (que por eso se lee acá). Sin red o vencido el tope tira un error
// pasajero, como `getValidToken()` cuando no pudo renovar.
const TOPE_ME_MS = 10000;
async function testConnection() {
  const token = await getValidToken();
  const tope = AbortSignal.timeout(TOPE_ME_MS);
  try {
    const res = await fetch('https://api.spotify.com/v1/me', {
      headers: { 'Authorization': `Bearer ${token}` },
      signal: tope,
    });
    const texto = await res.text();
    return { ok: res.ok, status: res.status, headers: res.headers, text: async () => texto, json: async () => JSON.parse(texto) };
  } catch (e) {
    console.warn('[init] /me no contestó:', e.message);
    throw Object.assign(new Error(tope.aborted
      ? 'Spotify no contesta. Vuelve a intentarlo en un rato.'
      : 'No se ha podido conectar con Spotify. Revisa tu conexión y vuelve a intentarlo.'), { pasajero: true, causa: tope.aborted ? 'tope' : 'red' });
  }
}

/** `/me` y la entrada con la que salió: 🔴 se lee ANTES del pedido (ver `util/sesion-confirmada.js`). */
async function preguntarQuienSoy() {
  const entrada = sesionActual();
  return { sesion: entrada, res: await testConnection() };
}

const causaDelEstado = (status) => (status === 429 ? 'limite' : status >= 500 ? 'servidor' : null);

// (T172) Abrir con lo guardado. Devuelve `false` si este navegador nunca vio una sesión: no hay con qué.
function arrancarDegradado(causa) {
  const deEmergencia = perfilDeEmergencia();
  if (!deEmergencia) return false;
  console.warn(`[init] /me no contesta (${causa}) — arranque en modo degradado con el perfil guardado`);
  const confirmada = !!identidadConfirmada();
  marcarArranqueDegradado(true);
  showApp(deEmergencia);
  mostrarBannerDegradado(causa, async (profile, entrada) => {
    guardarPerfil(profile);
    await revisarCambioDeUsuario(profile.id);
    confirmarIdentidad(profile.id, entrada);
    marcarArranqueDegradado(false);
    // Se abrió con lo de otra cuenta: lo que hay en pantalla no es de esta.
    if (profile.id !== deEmergencia.id) { location.reload(); return; }
    // Repintamos nombre y avatar sin re-montar la app (eso tiraría la vista que Ian esté mirando y el scroll).
    refrescarPerfilEnBarra(profile);
    arrancarNube(profile.id);
    // `history-data.js` recuerda toda la carga que no pudo confirmarte: el historial vuelve al recargar.
    showToast(confirmada ? 'Spotify volvió a responder.' : 'Spotify volvió a responder. Recarga la página para ver tu historial.', 'success');
  });
  return true;
}

// (T171) `/me` da 403: la cuenta no está entre las que el dueño autorizó en el panel de Spotify (en modo de desarrollo son cinco).
// Hasta v=404 se enseñaba el JSON crudo, en inglés. El crudo va a la consola.
async function mostrarSinPermiso(res) {
  console.warn('[init] /me da 403:', await res.text().catch(() => ''));
  document.getElementById('app').innerHTML = `
    <div class="login-screen">
      <div class="login-card" data-sin-permiso>
        <h2 style="margin-bottom:12px">Esta cuenta todavía no tiene permiso</h2>
        <p style="margin-bottom:8px">Fonoteca solo funciona con las cuentas que su dueño ha autorizado en Spotify. Pásale el correo de tu cuenta de Spotify, tal cual figura en tu perfil, y vuelve a probar cuando te haya añadido.</p>
        <div style="display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-top:24px">
          <button class="btn btn-primary" id="sin-permiso-reintentar">Volver a probar</button>
          <button class="btn btn-secondary" id="sin-permiso-otra">Entrar con otra cuenta</button>
        </div>
      </div>
    </div>
  `;
  document.getElementById('sin-permiso-reintentar').onclick = () => location.reload();
  document.getElementById('sin-permiso-otra').onclick = () => entrarConOtraCuenta();
}

function showRateLimitScreen() {
  const WAIT = 300;
  document.getElementById('app').innerHTML = `
    <div class="login-screen">
      <div class="login-card">
        <h2 style="color:var(--color-error);margin-bottom:12px">Rate limited por Spotify</h2>
        <p style="margin-bottom:16px">Spotify bloquea las requests si se hacen muchas seguidas. Cada reintento antes de tiempo <strong>extiende el bloqueo</strong>.</p>
        <p id="countdown-text" style="color:var(--color-accent);font-size:24px;font-weight:700;margin-bottom:8px"></p>
        <p id="retry-status" style="color:var(--color-text-muted);font-size:13px;margin-bottom:24px">No recargues la página — eso también cuenta como request.</p>
        <div style="display:flex;gap:12px;justify-content:center">
          <button class="btn btn-primary" id="retry-btn" disabled>Reintentar</button>
        </div>
      </div>
    </div>
  `;

  const countdownEl = document.getElementById('countdown-text');
  const retryBtn = document.getElementById('retry-btn');
  const statusEl = document.getElementById('retry-status');
  let remaining = WAIT;

  const formatTime = (s) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return m > 0 ? `${m}:${String(sec).padStart(2, '0')}` : `${sec}s`;
  };

  const tick = () => {
    if (remaining <= 0) {
      countdownEl.textContent = '¡Listo!';
      statusEl.textContent = 'Pulsa Reintentar — se va a probar con 1 sola request.';
      retryBtn.disabled = false;
      retryBtn.focus();
      return;
    }
    countdownEl.textContent = formatTime(remaining);
    remaining--;
    setTimeout(tick, 1000);
  };
  tick();

  retryBtn.onclick = async () => {
    retryBtn.disabled = true;
    countdownEl.textContent = '';
    statusEl.textContent = 'Probando conexión...';
    try {
      const { sesion: entrada, res } = await preguntarQuienSoy();
      if (res.status === 429) {
        statusEl.textContent = 'Todavía bloqueado. Esperando 5 min más...';
        remaining = WAIT;
        tick();
      } else if (res.status === 401) {
        statusEl.textContent = 'Token vencido, re-logueando...';
        logout(); // solo borra las keys de auth (NO tus ocultos/config/prefs)
        location.reload();
      } else if (res.status === 403) {
        await mostrarSinPermiso(res);
      } else if (res.ok) {
        statusEl.textContent = 'Conectado, cargando...';
        const profile = await res.json();
        await revisarCambioDeUsuario(profile.id);
        confirmarIdentidad(profile.id, entrada);
        showApp(profile);
        arrancarNube(profile.id);
      } else {
        const text = await res.text().catch(() => '');
        statusEl.textContent = `Error ${res.status}: ${text.slice(0, 100)}`;
        retryBtn.disabled = false;
      }
    } catch (e) {
      statusEl.textContent = `Error: ${e.message}`;
      retryBtn.disabled = false;
    }
  };
}

// (tanda 157) La copia en la nube se guarda sola y (tanda 170) trae sola lo que falta: una vuelta a los 10 s de arrancar (hasta
// v=403, 60) y otra cada 30 minutos, con la página
// desocupada. Qué se hace (en un navegador sin unir, nada: 0 peticiones) lo decide `api/nube-auto.js`, que se carga recién ahí.
// 🔴 Solo con `/me` contestado: en el modo degradado no se arranca. (T172) Arranca cuando Spotify vuelve.
const NUBE_PRIMERA_MS = 10 * 1000, NUBE_CADA_MS = 30 * 60 * 1000;
function arrancarNube(uid) {
  const vuelta = () => import('./api/nube-auto.js?v=406').then((m) => m.cicloDeNube({ uid })).catch((e) => console.warn('[nube] no se pudo dar la vuelta', e));
  const desocupada = () => (typeof requestIdleCallback === 'function' ? requestIdleCallback(vuelta, { timeout: 10000 }) : vuelta());
  setTimeout(() => { desocupada(); setInterval(desocupada, NUBE_CADA_MS); }, NUBE_PRIMERA_MS);
}

async function init() {
  if (!isLoggedIn()) {
    showLogin();
    return;
  }

  // Antes que nada: que cualquier espera por 429 se vea, en la ruta que sea.
  montarAvisoDeEspera();

  document.getElementById('app').innerHTML = `
    <div class="login-screen">
      <div class="spinner spinner-lg"></div>
      <p id="init-status" style="margin-top:16px;color:var(--color-text-secondary)">Conectando con Spotify...</p>
    </div>
  `;

  try {
    const { sesion: entrada, res } = await preguntarQuienSoy();
    // NO bloquear la app entera. `/me` es lo primero que Spotify limita, y el resto de la API puede estar perfectamente sana
    // (el 28/08: `/me/*` en 429 durante diez horas, playlists en 200). Arrancamos con la identidad guardada y avisamos arriba.
    // (T172) También con un 5xx; sin red y con el tope vencido, en el `catch`.
    const causa = causaDelEstado(res.status);
    if (causa && arrancarDegradado(causa)) return;
    if (res.status === 429) {
      // Sin identidad guardada (primerísima carga de este navegador) no hay
      // con qué degradar: no sabemos ni de quién es la sesión.
      console.warn('[init] /me da 429 y no hay perfil guardado — pantalla de espera');
      showRateLimitScreen();
      return;
    }
    if (res.status === 403) {
      await mostrarSinPermiso(res);
      return;
    }
    if (!res.ok) {
      throw new Error(`Spotify ${res.status}: ${await res.text()}`);
    }
    const profile = await res.json();
    guardarPerfil(profile);
    // (v=345) El cambio de cuenta se revisa ACÁ, antes de que ninguna vista lea los me gusta, con el id de este `/me`
    // (0 peticiones nuevas; no memoiza `getCurrentUserId()`). Nunca tira. Ver `revisarCambioDeUsuario` en api.js.
    await revisarCambioDeUsuario(profile.id);
    confirmarIdentidad(profile.id, entrada);   // (T172)
    showApp(profile);
    arrancarNube(profile.id);
  } catch (e) {
    if (e.sesionMuerta) { showLogin(); return; }   // (T172) `getValidToken()` ya la borró y está recargando
    if (e.pasajero && arrancarDegradado(e.causa)) return;
    console.error('Failed to load profile:', e);
    document.getElementById('app').innerHTML = `
      <div class="login-screen">
        <div class="login-card">
          <h2 style="color:var(--color-error);margin-bottom:12px">Error al conectar</h2>
          <p style="margin-bottom:8px">${e.message}</p>
          <div style="display:flex;gap:12px;justify-content:center;margin-top:24px">
            <button class="btn btn-primary" onclick="location.reload()">Reintentar</button>
            <button class="btn btn-secondary" id="reset-login-btn">Reset + Login</button>
          </div>
        </div>
      </div>
    `;
    // (v=348, tanda 105) «Reset + Login» = «Cerrar sesión»: `logout()` borra solo las cinco claves del login y recarga.
    // Hasta v=347 era `localStorage.clear()`: se llevaba lo que no se puede rehacer (los «ya escuchados», lo quitado,
    // lo descartado…), `fonoteca_last_user_id` y la marca de los me gusta de otra cuenta. Se conecta acá y no con un
    // `onclick="…"` en línea: ese corre en el ámbito global y no ve los `import` del módulo.
    document.getElementById('reset-login-btn').onclick = logout;
  }
}

function showLogin() {
  document.getElementById('app').innerHTML = `
    <div class="login-screen">
      <div class="login-card">
        <img class="login-icon" src="assets/favicon.svg" alt="Fonoteca">
        <h1>Fonoteca</h1>
        <p>Administra tu biblioteca de Spotify: sync, deduplicación, likes huérfanas, tracks zombi, y más.</p>
        <button class="btn btn-primary login-btn" id="login-btn">Conectar con Spotify</button>

        <div class="login-features">
          <div class="login-feature">
            <div class="login-feature-title">Sync Mirror</div>
            <div class="login-feature-desc">Playlist espejo de tus likes</div>
          </div>
          <div class="login-feature">
            <div class="login-feature-title">Dedupe</div>
            <div class="login-feature-desc">Limpia duplicados por playlist</div>
          </div>
          <div class="login-feature">
            <div class="login-feature-title">Huérfanas</div>
            <div class="login-feature-desc">Likes sin playlist asignada</div>
          </div>
          <div class="login-feature">
            <div class="login-feature-title">Zombis</div>
            <div class="login-feature-desc">Tracks borrados del catálogo</div>
          </div>
        </div>
      </div>
    </div>
  `;

  document.getElementById('login-btn').onclick = loginWithSpotify;
}

/**
 * Repinta nombre y avatar de la barra lateral sin re-montar la app. Se usa al
 * salir del modo degradado: `showApp()` reconstruye el DOM entero y eso
 * perdería la vista abierta, el scroll y cualquier análisis a medio correr.
 */
function refrescarPerfilEnBarra(profile) {
  if (!profile) return;
  const nombre = document.getElementById('sidebar-user-name');
  if (nombre && profile.display_name) nombre.textContent = profile.display_name;
  const avatarUrl = profile.images?.[0]?.url;
  const cont = document.querySelector('.sidebar-avatar');
  if (avatarUrl && cont && cont.tagName !== 'IMG') {
    const img = document.createElement('img');
    img.className = 'sidebar-avatar';
    img.src = avatarUrl;
    img.alt = '';
    cont.replaceWith(img);
  } else if (avatarUrl && cont) {
    cont.src = avatarUrl;
  }
}

// (T171) La cuenta de esta carga, para lo que se MUESTRA (nunca para entregar un dato). `confirmada`: la dijo `/me`; con el
// arranque degradado es la guardada, y ahí no sale la tarjeta de «Primeros pasos».
let sesion = { uid: null, confirmada: false };
// Las dos vistas que solo tienen datos del dueño: su clima y su mapa horneado. A otra persona no se le ofrecen ni en el menú ni en
// el inicio; las rutas siguen registradas y `HOME_SECTIONS`, entera.
const SOLO_DEL_DUENO = new Set(['mapa-artistas', 'lluvia']);
const seOfrece = (hash) => !SOLO_DEL_DUENO.has(hash) || esCuentaDelDueno(sesion.uid);

function showApp(profile) {
  sesion = { uid: profile.id, confirmada: !profile.deEmergencia };
  const avatar = profile.images?.[0]?.url || '';
  const avatarHtml = avatar
    ? `<img class="sidebar-avatar" src="${avatar}" alt="">`
    : `<div class="sidebar-avatar" style="background:var(--color-accent);display:flex;align-items:center;justify-content:center;color:white;font-weight:700;font-size:14px">${(profile.display_name || '?')[0].toUpperCase()}</div>`;

  document.getElementById('app').innerHTML = `
    <div class="sidebar-overlay" id="sidebar-overlay"></div>
    <aside class="sidebar" id="sidebar">
      <a class="sidebar-header" data-route="home" href="#home" title="Ir al inicio" style="text-decoration:none;color:inherit;cursor:pointer">
        <img class="sidebar-logo" src="assets/favicon.svg" alt="">
        <span class="sidebar-title">Fonoteca</span>
      </a>
      <button class="sidebar-close" id="sidebar-close" type="button" title="Cerrar el menú" aria-label="Cerrar el menú">✕</button>
      <nav class="sidebar-nav">
        <div class="sidebar-section">
          <div class="sidebar-section-title">General</div>
          <a class="nav-link" data-route="dashboard" href="#dashboard">
            <span class="nav-link-icon">${ICONS.dashboard}</span> Dashboard
          </a>
          <a class="nav-link" data-route="wrapped" href="#wrapped">
            <span class="nav-link-icon">${ICONS.wrapped}</span> Wrapped
          </a>
          <a class="nav-link" data-route="records" href="#records">
            <span class="nav-link-icon">${ICONS.records}</span> Récords
          </a>
          <a class="nav-link" data-route="calendario" href="#calendario">
            <span class="nav-link-icon">${ICONS.calendario}</span> Calendario
          </a>
          <a class="nav-link" data-route="mapa" href="#mapa">
            <span class="nav-link-icon">${ICONS.mapa}</span> Mapa
          </a>
          <a class="nav-link" data-route="puertas" href="#puertas">
            <span class="nav-link-icon">${ICONS.puertas}</span> Puertas de entrada
          </a>
          <a class="nav-link" data-route="menos-salteas" href="#menos-salteas">
            <span class="nav-link-icon">${ICONS.menossalteas}</span> Las que menos te saltas
          </a>
          <a class="nav-link" data-route="generos" href="#generos">
            <span class="nav-link-icon">${ICONS.generos}</span> Tus géneros
          </a>
          ${seOfrece('mapa-artistas') ? `<a class="nav-link" data-route="mapa-artistas" href="#mapa-artistas">
            <span class="nav-link-icon">${ICONS.mapaartistas}</span> Mapa de artistas
          </a>` : ''}
          ${seOfrece('lluvia') ? `<a class="nav-link" data-route="lluvia" href="#lluvia">
            <span class="nav-link-icon">${ICONS.lluvia}</span> Cuando llueve
          </a>` : ''}
          <a class="nav-link" data-route="decadas" href="#decadas">
            <span class="nav-link-icon">${ICONS.decadas}</span> Tu década
          </a>
          <a class="nav-link" data-route="covers" href="#covers">
            <span class="nav-link-icon">${ICONS.covers}</span> Mis tapas
          </a>
          <a class="nav-link" data-route="mosaico" href="#mosaico">
            <span class="nav-link-icon">${ICONS.mosaico}</span> Mosaico
          </a>
          <a class="nav-link" data-route="search" href="#search">
            <span class="nav-link-icon">${ICONS.search}</span> Buscar likes
          </a>
          <a class="nav-link" data-route="listened" href="#listened">
            <span class="nav-link-icon">${ICONS.listened}</span> Álbumes escuchados
          </a>
        </div>
        <div class="sidebar-section">
          <div class="sidebar-section-title">Crear</div>
          <a class="nav-link" data-route="smart" href="#smart">
            <span class="nav-link-icon">${ICONS.smart}</span> Smart Playlists
          </a>
          <a class="nav-link" data-route="byartist" href="#byartist">
            <span class="nav-link-icon">${ICONS.byartist}</span> Por artista
          </a>
          <a class="nav-link" data-route="wthree" href="#wthree">
            <span class="nav-link-icon">${ICONS.wthree}</span> W-Three helper
          </a>
          <a class="nav-link" data-route="genre" href="#genre">
            <span class="nav-link-icon">${ICONS.genre}</span> Por género
          </a>
        </div>
        <div class="sidebar-section">
          <div class="sidebar-section-title">Descubrir</div>
          <a class="nav-link" data-route="similar" href="#similar">
            <span class="nav-link-icon">${ICONS.similar}</span> Artistas similares
          </a>
          <a class="nav-link" data-route="rabbit" href="#rabbit">
            <span class="nav-link-icon">${ICONS.rabbit}</span> Rabbit hole
          </a>
          <a class="nav-link" data-route="recs" href="#recs">
            <span class="nav-link-icon">${ICONS.recs}</span> Recomendaciones
          </a>
          <a class="nav-link" data-route="discover-artists" href="#discover-artists">
            <span class="nav-link-icon">${ICONS.discoverartists}</span> Sin escuchar de tus artistas
          </a>
          <a class="nav-link" data-route="follow-artists" href="#follow-artists">
            <span class="nav-link-icon">${ICONS.followartists}</span> Seguir artistas
          </a>
          <a class="nav-link" data-route="new-releases" href="#new-releases">
            <span class="nav-link-icon">${ICONS.newreleases}</span> Novedades de tus artistas
          </a>
          <a class="nav-link" data-route="billboard" href="#billboard">
            <span class="nav-link-icon">${ICONS.billboard}</span> Billboard por época
          </a>
        </div>
        <div class="sidebar-section">
          <div class="sidebar-section-title">Limpieza</div>
          <a class="nav-link" data-route="sync" href="#sync">
            <span class="nav-link-icon">${ICONS.sync}</span> Sync Mirror
          </a>
          <a class="nav-link" data-route="dedupe" href="#dedupe">
            <span class="nav-link-icon">${ICONS.dedupe}</span> Dedupe
          </a>
          <a class="nav-link" data-route="zombies" href="#zombies">
            <span class="nav-link-icon">${ICONS.zombies}</span> Zombis
          </a>
          <a class="nav-link" data-route="versions" href="#versions">
            <span class="nav-link-icon">${ICONS.versions}</span> Versiones
          </a>
          <a class="nav-link" data-route="zeroplays" href="#zeroplays">
            <span class="nav-link-icon">${ICONS.zeroplays}</span> Sin plays
          </a>
          <a class="nav-link" data-route="sin-clasificar" href="#sin-clasificar">
            <span class="nav-link-icon">${ICONS.sinclasificar}</span> Sin clasificar
          </a>
          <a class="nav-link" data-route="skips" href="#skips">
            <span class="nav-link-icon">${ICONS.skips}</span> Skips crónicos
          </a>
          <a class="nav-link" data-route="repaso-likes" href="#repaso-likes">
            <span class="nav-link-icon">${ICONS.repasolikes}</span> Repaso de me gusta
          </a>
        </div>
        <!-- El footer (avatar + acciones) vive DENTRO de .sidebar-nav, no como
             hermano después de </nav>: así los dos comparten el mismo
             overflow-y:auto y el scroll de esta zona nunca se le escapa a la
             ruta de atrás. Antes de v=220 tenía su propio bloque sin overflow
             y el wheel sobre "Paleta"/"Cerrar sesión" scrolleaba la página de
             detrás del drawer, no el menú. -->
        <div class="sidebar-footer">
        <div class="sidebar-user">
          ${avatarHtml}
          <span class="sidebar-username" id="sidebar-user-name">${profile.display_name || profile.id}</span>
        </div>
        <div class="sidebar-actions">
          <button class="sidebar-action" id="my-history-btn" title="Sube tu Extended Streaming History (ZIP) o borra el que tengas cargado">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
            <span>Mi historial</span>
          </button>
          <button class="sidebar-action" id="theme-btn" title="Cambiar los colores de la app">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M12 3a9 9 0 1 0 0 18c.83 0 1.5-.67 1.5-1.5 0-.39-.15-.74-.39-1-.24-.27-.39-.62-.39-1 0-.83.67-1.5 1.5-1.5H16a5 5 0 0 0 5-5c0-4.42-4.03-8-9-8z"/><circle cx="7.5" cy="10.5" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16.5" cy="10.5" r="1"/></svg>
            <span>Paleta</span>
          </button>
          <button class="sidebar-action" id="refresh-all-btn" title="Vacía las cachés de este navegador. Se conservan ${LO_QUE_SE_CONSERVA}.">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><polyline points="1 4 1 10 7 10"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
            <span>Limpiar cache</span>
          </button>
          <button class="sidebar-action sidebar-action-danger" id="logout-btn" title="Cerrar sesión de Spotify">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" width="14" height="14"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>
            <span>Cerrar sesión</span>
          </button>
        </div>
        <!-- La cuota a la vista (v=310): lo gastado de /search y de las discografías
             en esta pestaña. Lo pinta ui/cuota-pie.js; ver util/cuota.js. -->
        ${pieCuotaHtml()}
      </div>
      </nav>
    </aside>
    <main class="main" id="main-content"></main>
  `;

  document.getElementById('logout-btn').onclick = logout;
  document.getElementById('my-history-btn').onclick = () => openImportHistory();
  montarPieCuota();
  document.getElementById('theme-btn').onclick = () => openThemePanel();
  document.getElementById('refresh-all-btn').onclick = async () => {
    const btn = document.getElementById('refresh-all-btn');
    const orig = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Limpiando...';
    cacheClearAll(); // localStorage
    try {
      // Vacía IndexedDB (grouped de playlists, análisis, etc.) menos lo que
      // lista `util/limpiar-cache.js` (los likes desde siempre, v=229, v=248 y
      // v=300; el porqué de cada uno está en ese módulo). El toast y el title
      // del botón dicen lo mismo con la misma frase, `LO_QUE_SE_CONSERVA` (v=301).
      const n = await idbClearAll(CONSERVAR_CLAVES, CONSERVAR_PREFIJOS);
      showToast(`Caché limpiada (${n} entrada${n === 1 ? '' : 's'}). Se conservan ${LO_QUE_SE_CONSERVA}.`, 'success');
    } catch (e) {
      showToast('Caché local limpiada (IDB falló: ' + e.message + ')', 'info');
    }
    btn.textContent = orig;
    btn.disabled = false;
  };

  const sidebar = document.getElementById('sidebar');
  const overlay = document.getElementById('sidebar-overlay');

  // Sidebar visible en Home, cerrado en las demás rutas.
  // El toggle manual del hamburguesa lo abre como OVERLAY sobre el contenido (no empuja).
  const isHome = () => {
    const h = window.location.hash.slice(1);
    return !h || h === 'home';
  };
  const applyRouteSidebar = () => {
    if (window.matchMedia('(max-width: 768px)').matches) return; // en mobile lo maneja el overlay
    sidebar.classList.remove('desktop-open'); // cerrar overlay al navegar
    overlay.classList.remove('open');
    if (isHome()) document.body.classList.remove('sidebar-hidden');
    else document.body.classList.add('sidebar-hidden');
  };
  applyRouteSidebar();
  window.addEventListener('hashchange', applyRouteSidebar);

  // Delegación: el hamburguesa vive dentro de cada .page-header (v=108) — el
  // botón se re-renderiza en cada cambio de ruta, así que en vez de bindear
  // por id, escuchamos clicks sobre cualquier elemento con [data-hamburger].
  document.addEventListener('click', (e) => {
    const target = e.target.closest && e.target.closest('[data-hamburger]');
    if (!target) return;
    if (window.matchMedia('(max-width: 768px)').matches) {
      // Mobile: overlay tradicional
      sidebar.classList.toggle('open');
      overlay.classList.toggle('open');
      return;
    }
    // Desktop, y acá hay DOS comportamientos distintos (v=154):
    //
    // - En HOME el sidebar es parte del layout: el hamburguesa lo DESACOPLA y
    //   lo vuelve a ACOPLAR. Nunca lo abre como overlay.
    //
    //   Hasta v=153 la rama de abajo era una sola y en Home dejaba un estado
    //   sin salida (reproducido en producción el 2026-08-23): con el hash ya en
    //   `#home`, cerrar el menú ponía `sidebar-hidden`, y lo único que la saca
    //   es `applyRouteSidebar`, que corre en `hashchange`. Como el hash ya era
    //   `#home`, ni el hamburguesa ni el logo «Fonoteca» disparaban uno: el
    //   menú volvía, pero como OVERLAY con backdrop encima del contenido, y el
    //   hamburguesa quedaba tapado abajo (x=72, debajo de los 240px del
    //   sidebar). Para recuperar el menú acoplado había que irse a otra ruta y
    //   volver, o recargar.
    //
    // - En el resto de las rutas el sidebar vive fuera de pantalla y se abre
    //   como OVERLAY sobre el main, sin correrlo.
    if (isHome()) {
      sidebar.classList.remove('desktop-open');
      overlay.classList.remove('open');
      document.body.classList.toggle('sidebar-hidden');
      return;
    }
    if (document.body.classList.contains('sidebar-hidden')) {
      const opening = !sidebar.classList.contains('desktop-open');
      sidebar.classList.toggle('desktop-open');
      overlay.classList.toggle('open', opening);
    } else {
      document.body.classList.add('sidebar-hidden');
    }
  });
  // Un único cierre para los tres caminos: la ✕, Escape, y el toque fuera en
  // mobile. En desktop además hay que poner `sidebar-hidden`, porque en Home el
  // sidebar está acoplado (sin esa clase) y quitarle `desktop-open` no lo mueve.
  //
  // Recordatorio del gotcha de v=101: la regla `body.sidebar-hidden .sidebar`
  // le gana por especificidad a `.sidebar.open`, por eso vive envuelta en
  // `@media (min-width: 769px)` en main.css. Si se sacara de ahí, esta función
  // dejaría el sidebar cerrado también en mobile aunque se abra el overlay.
  const esMobile = () => window.matchMedia('(max-width: 768px)').matches;
  const sidebarAbierto = () =>
    sidebar.classList.contains('open') ||
    sidebar.classList.contains('desktop-open') ||
    (!esMobile() && !document.body.classList.contains('sidebar-hidden'));

  const closeSidebar = () => {
    sidebar.classList.remove('open');
    sidebar.classList.remove('desktop-open');
    overlay.classList.remove('open');
    if (!esMobile()) document.body.classList.add('sidebar-hidden');
  };

  document.getElementById('sidebar-close').onclick = closeSidebar;
  overlay.onclick = closeSidebar;

  // Escape. No le pisa el Escape a los modales: si hay alguno abierto, el que
  // manda es modal-stack.js y acá no hacemos nada.
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (getStack().length) return;
    if (!sidebarAbierto()) return;
    closeSidebar();
  });

  document.querySelectorAll('.nav-link').forEach(link => {
    link.addEventListener('click', () => {
      sidebar.classList.remove('open');
      overlay.classList.remove('open');
    });
  });

  registerRoute('home', renderHome);
  registerRoute('dashboard', renderDashboard);
  registerRoute('debug', renderDebug);
  registerRoute('smart', renderSmart);
  registerRoute('similar', renderSimilar);
  registerRoute('rabbit', renderRabbit);
  registerRoute('recs', renderRecs);
  registerRoute('genre', renderByGenre);
  registerRoute('byartist', renderByArtist);
  registerRoute('listened', renderListened);
  registerRoute('sync', renderSync);
  registerRoute('dedupe', renderDedupe);
  registerRoute('dupalbums', renderDupalbums);
  registerRoute('zombies', renderZombies);
  registerRoute('versions', renderVersions);
  registerRoute('wrapped', renderWrapped);
  registerRoute('records', renderRecords);
  registerRoute('calendario', renderCalendario);
  registerRoute('mapa', renderMapa);
  registerRoute('puertas', renderPuertas);
  registerRoute('menos-salteas', renderMenosSalteas);
  registerRoute('generos', renderGeneros);
  registerRoute('mapa-artistas', renderMapaArtistas);
  registerRoute('lluvia', renderLluvia);
  registerRoute('zeroplays', renderZeroPlays);
  registerRoute('skips', renderSkips);
  registerRoute('search', renderSearchLikes);
  registerRoute('wthree', renderWthree);
  registerRoute('covers', renderCovers);
  registerRoute('mosaico', renderMosaico);
  registerRoute('discover-artists', renderDiscoverArtists);
  registerRoute('new-releases', renderNewReleases);
  registerRoute('follow-artists', renderFollowArtists);
  registerRoute('sin-clasificar', renderSinClasificar);
  registerRoute('repaso-likes', renderRepasoLikes);
  registerRoute('billboard', renderBillboard);
  registerRoute('decadas', renderDecadas);

  // «Volver arriba»: se instala una sola vez para toda la app y descubre solo
  // qué elemento scrollea en cada vista. Va después de initRouter para que la
  // primera siembra encuentre algo pintado. Ver ui/back-to-top.js.
  initRouter();
  installBackToTop();
}

// Set unificado de iconos Lucide inline. Cada uno con currentColor así toma el color del texto.
const ICONS = {
  calendario: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>',
  mapa: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/></svg>',
  // v=308: una puerta entreabierta (la «door-open» de Lucide), para #puertas.
  puertas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M13 4h3a2 2 0 0 1 2 2v14"/><path d="M2 20h3"/><path d="M13 20h9"/><path d="M10 12v.01"/><path d="M13 4.562v16.157a1 1 0 0 1-1.242.97L5 20V5.562a2 2 0 0 1 1.515-1.94l4-1A2 2 0 0 1 13 4.561Z"/></svg>',
  // Tanda 90: una insignia con un visto (la «badge-check» de Lucide), para #menos-salteas: los temas
  // que escuchas enteros. Ninguna otra ruta la usa.
  menossalteas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z"/><path d="m9 12 2 2 4-4"/></svg>',
  // v=313: dos etiquetas superpuestas (la «tags» de Lucide), para #generos: las etiquetas de
  // todos tus artistas. No es la de #genre (una etiqueta sola con su agujero).
  generos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5 6.3 6.3a2.4 2.4 0 0 1 0 3.4L17 19"/><path d="M9.586 5.586A2 2 0 0 0 8.172 5H3a1 1 0 0 0-1 1v5.172a2 2 0 0 0 .586 1.414L8.29 18.29a2.426 2.426 0 0 0 3.42 0l3.58-3.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="6.5" cy="9.5" r=".5" fill="currentColor"/></svg>',
  // Tanda 160: un reloj con la flecha hacia atrás (la «history» de Lucide), para #decadas: la época de tus discos. Ninguna otra ruta lo usa.
  decadas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/></svg>',
  // v=358: una nube con tres gotas (la «cloud-rain» de Lucide), para #lluvia.
  lluvia: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M16 14v6"/><path d="M8 14v6"/><path d="M12 16v6"/></svg>',
  // v=315: tres nodos unidos (la «share-2» de Lucide), para #mapa-artistas: tus artistas y sus parecidos.
  mapaartistas: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/></svg>',
  dashboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>',
  records: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></svg>',
  wrapped: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 12 20 22 4 22 4 12"/><rect x="2" y="7" width="20" height="5"/><line x1="12" y1="22" x2="12" y2="7"/><path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z"/><path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z"/></svg>',
  smart: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1"/><circle cx="12" cy="12" r="3"/></svg>',
  byartist: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="23"/><line x1="8" y1="23" x2="16" y2="23"/></svg>',
  similar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>',
  rabbit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22C6.5 22 2 17.5 2 12S6.5 2 12 2s10 4.5 10 10c0 3-2 5-4.5 5S13 15 13 13s1.5-3.5 3.5-3.5"/></svg>',
  recs: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6M10 22h4M15 14a5 5 0 1 0-6 0c.5.5 1 1 1 2v2h4v-2c0-1 .5-1.5 1-2z"/></svg>',
  genre: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20.6 13.4l-7.2 7.2a2 2 0 0 1-2.8 0L2 12V2h10l8.6 8.6a2 2 0 0 1 0 2.8z"/><circle cx="7" cy="7" r="1.5"/></svg>',
  listened: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/></svg>',
  sync: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>',
  dedupe: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  zombies: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 9h.01M15 9h.01M9 15c1.5-.5 4.5-.5 6 0"/><circle cx="12" cy="12" r="10"/></svg>',
  versions: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="21" x2="4" y2="14"/><line x1="4" y1="10" x2="4" y2="3"/><line x1="12" y1="21" x2="12" y2="12"/><line x1="12" y1="8" x2="12" y2="3"/><line x1="20" y1="21" x2="20" y2="16"/><line x1="20" y1="12" x2="20" y2="3"/><line x1="1" y1="14" x2="7" y2="14"/><line x1="9" y1="8" x2="15" y2="8"/><line x1="17" y1="16" x2="23" y2="16"/></svg>',
  zeroplays: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="4.9" y1="4.9" x2="19.1" y2="19.1"/></svg>',
  skips: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="5 4 15 12 5 20 5 4"/><line x1="19" y1="5" x2="19" y2="19"/></svg>',
  search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',
  mosaico: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></svg>',
  sinclasificar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h13"/><path d="M3 12h9"/><path d="M3 18h7"/><circle cx="18" cy="16" r="3"/><path d="M18 10.5v1.5"/></svg>',
  covers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
  wthree: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
  discoverartists: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>',
  followartists: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><line x1="19" y1="8" x2="19" y2="14"/><line x1="22" y1="11" x2="16" y2="11"/></svg>',
  newreleases: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>',
  // Tanda 156: una lista numerada (la «list-ordered» de Lucide), para #billboard: los puestos del Hot 100. Ninguna otra ruta la usa.
  billboard: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 6h11"/><path d="M10 12h11"/><path d="M10 18h11"/><path d="M4 6h1v4"/><path d="M4 10h2"/><path d="M6 18H4c0-1 2-2 2-3s-1-1.5-2-1"/></svg>',
  // Tanda 153: un corazón con un visto dentro (la «heart» de Lucide más el visto de «badge-check»), para #repaso-likes: lo de una
  // playlist tuya que todavía no tiene like. Ninguna otra ruta lo usa.
  repasolikes: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/><path d="m9 11 2 2 4-4"/></svg>',
};

const HOME_SECTIONS = [
  {
    title: 'General',
    items: [
      { hash: 'dashboard', icon: ICONS.dashboard, name: 'Dashboard', desc: 'Stats de tu biblioteca de Liked Songs.' },
      { hash: 'wrapped', icon: ICONS.wrapped, name: 'Wrapped', desc: 'Tu resumen del año calendario, del streaming history.' },
      { hash: 'records', icon: ICONS.records, name: 'Récords', desc: 'Días épicos, maratones, rachas e hitos de tu historial.' },
      { hash: 'calendario', icon: ICONS.calendario, name: 'Calendario', desc: 'Cada día de tu historial, coloreado por lo que escuchaste.' },
      { hash: 'mapa', icon: ICONS.mapa, name: 'Mapa', desc: 'Tus países, ordenados por los minutos que escuchaste.' },
      { hash: 'puertas', icon: ICONS.puertas, name: 'Puertas de entrada', desc: 'Por qué tema entraste a cada artista y si sigue siendo tu top.' },
      { hash: 'menos-salteas', icon: ICONS.menossalteas, name: 'Las que menos te saltas', desc: 'Los temas que escuchas enteros y casi nunca te saltas.' },
      { hash: 'generos', icon: ICONS.generos, name: 'Tus géneros', desc: 'Los géneros que más escuchas, según sus etiquetas.' },
      { hash: 'mapa-artistas', icon: ICONS.mapaartistas, name: 'Mapa de artistas', desc: 'Tus artistas acomodados por parecido, según Last.fm.' },
      { hash: 'lluvia', icon: ICONS.lluvia, name: 'Cuando llueve', desc: 'Tus minutos en los días de lluvia de Mar del Plata.' },
      { hash: 'decadas', icon: ICONS.decadas, name: 'Tu década', desc: 'Lo que escuchas, según el año en que salió.' },
      { hash: 'covers', icon: ICONS.covers, name: 'Mis tapas', desc: 'El mosaico de las portadas que escuchaste de verdad.' },
      { hash: 'search', icon: ICONS.search, name: 'Buscar likes', desc: 'Buscador instantáneo en tus likes, sin ir a Spotify.' },
      { hash: 'listened', icon: ICONS.listened, name: 'Álbumes escuchados', desc: 'Los álbumes de tu playlist de registro, agrupados.' },
      { hash: 'mosaico', icon: ICONS.mosaico, name: 'Mosaico', desc: 'Sube una imagen y la reconstruyo con tus portadas.' },
    ],
  },
  {
    title: 'Crear',
    items: [
      { hash: 'smart', icon: ICONS.smart, name: 'Smart Playlists', desc: 'Playlists por año, década o random.' },
      { hash: 'byartist', icon: ICONS.byartist, name: 'Por artista', desc: 'Todos tus likes de uno o varios artistas.' },
      { hash: 'wthree', icon: ICONS.wthree, name: 'W-Three helper', desc: 'Los tres mejores temas de cada álbum, y cuáles te faltan.' },
      { hash: 'genre', icon: ICONS.genre, name: 'Por género', desc: 'Agrupa tus likes por género y arma playlists.' },
    ],
  },
  {
    title: 'Descubrir',
    items: [
      { hash: 'similar', icon: ICONS.similar, name: 'Artistas similares', desc: 'Artistas parecidos a los que te gustan, según Deezer.' },
      { hash: 'rabbit', icon: ICONS.rabbit, name: 'Rabbit hole', desc: 'Artistas nuevos a partir de los que ya escuchas de un género.' },
      { hash: 'recs', icon: ICONS.recs, name: 'Recomendaciones', desc: 'Artistas nuevos, según lo que más escuchas en Spotify.' },
      { hash: 'discover-artists', icon: ICONS.discoverartists, name: 'Sin escuchar de tus artistas', desc: 'Discografía de tus artistas favoritos que aún no escuchaste.' },
      { hash: 'follow-artists', icon: ICONS.followartists, name: 'Seguir artistas', desc: 'Elige a quién seguir para sus recomendaciones y avisos.' },
      { hash: 'new-releases', icon: ICONS.newreleases, name: 'Novedades de tus artistas', desc: 'Lanzamientos recientes, filtrando lo que ya oíste.' },
      { hash: 'billboard', icon: ICONS.billboard, name: 'Billboard por época', desc: 'Temas del Hot 100 de otra época que no has escuchado.' },
    ],
  },
  {
    title: 'Limpieza',
    items: [
      { hash: 'sync', icon: ICONS.sync, name: 'Sync Mirror', desc: 'Una playlist como copia exacta de tus Liked Songs.' },
      { hash: 'dedupe', icon: ICONS.dedupe, name: 'Dedupe', desc: 'Elimina tracks duplicados dentro de cada playlist.' },
      { hash: 'zombies', icon: ICONS.zombies, name: 'Zombis', desc: 'Tracks eliminados del catálogo de Spotify.' },
      { hash: 'versions', icon: ICONS.versions, name: 'Versiones', desc: 'Mismo tema en distintos álbumes (remaster, live, etc.).' },
      { hash: 'zeroplays', icon: ICONS.zeroplays, name: 'Sin plays', desc: 'Likes que nunca reprodujiste según tu historial de Spotify.' },
      { hash: 'sin-clasificar', icon: ICONS.sinclasificar, name: 'Sin clasificar', desc: 'Likes que no están en ninguna de tus playlists temáticas.' },
      { hash: 'skips', icon: ICONS.skips, name: 'Skips crónicos', desc: 'Likes que reproduces seguido pero casi siempre le das next.' },
      { hash: 'repaso-likes', icon: ICONS.repasolikes, name: 'Repaso de me gusta', desc: 'Lo de una playlist tuya que todavía no tiene like.' },
    ],
  },
];

function renderHome(container) {
  // La descripción va recortada a una línea por CSS, pero entera en el `title`:
  // el recorte es visual y no se pierde texto (ver `.home-card-desc`).
  const sections = HOME_SECTIONS.map(sec => `
    <div class="home-section">
      <div class="sidebar-section-title" style="margin-bottom:12px">${sec.title}</div>
      <div class="home-grid">
        ${sec.items.filter(it => seOfrece(it.hash)).map(it => `
          <a href="#${it.hash}" class="card home-card" data-route="${it.hash}" title="${escapeHtml(it.desc)}">
            <div class="home-card-icon">${it.icon}</div>
            <h3 class="home-card-name">${it.name}</h3>
            <p class="home-card-desc">${it.desc}</p>
          </a>
        `).join('')}
      </div>
    </div>
  `).join('');

  container.innerHTML = `
    ${pageHeader({ title: 'Bienvenido' })}
    ${sections}
  `;
  // (T171) Sin esperarla: el inicio ya está pintado. Con el dueño no se llama, y no se lee nada.
  if (sesion.confirmada && !esCuentaDelDueno(sesion.uid)) {
    montarPrimerosPasos(container, { uid: sesion.uid, ruta: vigilarRuta() }).catch(e => console.warn('[primeros pasos]', e));
  }
}


// ── Barrido de vistas vivas ──────────────────────────────────────────────────
//
// Entra a TODAS las rutas registradas, una por una, y comprueba que cada una
// PINTA CONTENIDO. No el marcado del menú, no que el módulo cargue: que se ve
// algo en `#main-content`.
//
// Por qué existe: `#covers` estuvo muerta NUEVE versiones (v=164 → v=176) y se
// desplegó por encima nueve veces sin que nadie lo notara. Y no es que no se
// mirara — v=171 dice «comprobadas una por una» las 23 rutas, pero lo
// comprobado fue el marcado del menú, que no puede ver que la vista de destino
// muestra una pantalla de error. Ver la regla en CONTEXTO-TECNICO.md.
//
// ⚠️ **La lista sale de `rutasRegistradas()`, no de un array de acá.** Aquella
// cuenta de «23» ya estaba vieja: le faltaban `#new-releases` y
// `#sin-clasificar`. Con esto, una ruta nueva entra al barrido por el solo
// hecho de registrarse, y no hay ningún número que se pueda quedar atrás.
//
// ⚠️ **Corre DENTRO de la app, con la sesión de Ian.** No se puede hacer en
// headless: haría falta el token, y sacarlo del navegador no es una opción.
// Por eso vive en `#debug` y no en `tests/`.
const BARRIDO_KEY = 'fonoteca_barrido_v1';
const BARRIDO_ESPERA_MAX_MS = 75000;   // #skips y #sin-clasificar bajan la biblioteca entera

function estadoDelMain() {
  const m = document.getElementById('main-content');
  if (!m) return { clase: 'SIN-MAIN', txt: '' };
  if (m.querySelector('.crash-screen')) {
    return { clase: 'CRASH', txt: m.querySelector('.crash-msg')?.textContent?.trim() || '' };
  }
  // El esqueleto que deja el router mientras carga NO cuenta como pintado.
  if (m.childElementCount === 1 && m.firstElementChild.hasAttribute('data-route-placeholder')) {
    return { clase: 'CARGANDO', txt: '' };
  }
  const txt = (m.textContent || '').replace(/\s+/g, ' ').trim();
  if (!m.childElementCount && !txt) return { clase: 'VACIA', txt: '' };
  // Un spinner con cuatro palabras al lado es "cargando", no "pintó".
  if (m.querySelector('.spinner') && txt.length < 120) return { clase: 'CARGANDO', txt: txt.slice(0, 80) };
  return { clase: 'PINTA', txt: txt.slice(0, 140) };
}

async function barrerVistas(onProgress) {
  const rutas = rutasRegistradas();
  const dormir = (ms) => new Promise(r => setTimeout(r, ms));
  const filas = [];
  const volverA = (window.location.hash.slice(1) || 'home');

  for (const ruta of rutas) {
    const t0 = performance.now();
    window.location.hash = ruta;
    await dormir(400);
    let st = estadoDelMain();
    while (st.clase === 'CARGANDO' || st.clase === 'SIN-MAIN') {
      if (performance.now() - t0 > BARRIDO_ESPERA_MAX_MS) { st = { clase: 'COLGADA', txt: st.txt }; break; }
      await dormir(500);
      st = estadoDelMain();
    }
    const m = document.getElementById('main-content');
    filas.push({
      ruta,
      estado: st.clase,
      ms: Math.round(performance.now() - t0),
      nodos: m ? m.childElementCount : 0,
      muestra: st.txt,
    });
    if (onProgress) onProgress(filas.length, rutas.length, ruta, st.clase);
  }

  const informe = { cuando: new Date().toISOString(), filas };
  try { localStorage.setItem(BARRIDO_KEY, JSON.stringify(informe)); } catch { /* da igual */ }
  // Volver a donde estabas. Sin esto te deja tirado en la última ruta.
  window.location.hash = volverA;
  return informe;
}

function tablaDelBarrido(informe) {
  if (!informe?.filas?.length) return '';
  const mal = informe.filas.filter(f => f.estado !== 'PINTA');
  const icono = (e) => (e === 'PINTA' ? '✅' : e === 'CRASH' ? '❌' : '⚠️');
  const filas = informe.filas.map(f => `
    <tr>
      <td style="padding:4px 10px">${icono(f.estado)}</td>
      <td style="padding:4px 10px"><code>#${escapeHtml(f.ruta)}</code></td>
      <td style="padding:4px 10px">${escapeHtml(f.estado)}</td>
      <td style="padding:4px 10px;text-align:right">${(f.ms / 1000).toFixed(1)}s</td>
      <td style="padding:4px 10px;color:var(--color-text-secondary);font-size:12px">${escapeHtml(f.muestra || '')}</td>
    </tr>`).join('');
  return `
    <div class="card" style="margin-top:20px">
      <p style="margin:0 0 10px">
        <strong>${informe.filas.length - mal.length} de ${informe.filas.length} pintan</strong>
        ${mal.length ? ` · <span style="color:var(--color-error)">${mal.length} sin pintar: ${mal.map(f => '#' + escapeHtml(f.ruta)).join(', ')}</span>` : ' · todas bien'}
        <span style="color:var(--color-text-muted);font-size:12px"> · ${escapeHtml(informe.cuando)}</span>
      </p>
      <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">${filas}</table></div>
    </div>`;
}

// ── Salud de los ocultos (v=205) ─────────────────────────────────────────────
//
// El mecanismo de ocultos podía perder un oculto sin dejar rastro: la clave
// quedaba solo en el caché local, sin poder subir a la playlist, y el día que
// ese navegador perdiera sus datos desaparecía del todo. Los avisos nuevos van
// por `console.warn`, que la extensión de Chrome NO captura — así que la única
// forma de mirarlo de verdad es desde la propia app. Esto lo hace.
//
// Una fila por playlist de ocultos. «Huérfanas» son las claves que están en
// este navegador y NO en la playlist: si son 0, no hay nada que se pueda perder.
//
// (v=351) Cinco columnas: ícono, vista, aquí, playlist y huérfanas. «sin uri» y «cuáles»
// dejaron de ser columnas: a 390 px la clave quedaba fuera de la tarjeta (había que
// deslizar la tabla) y a 1366 debajo de los toasts, que van abajo a la derecha. Lo suelto
// va ahora en una fila propia debajo de la suya, a todo lo ancho y a la izquierda; cada
// clave en un `.debug-oc-clave` (lo mide el conductor de la tanda 108). Una fila sin nada
// suelto no lleva detalle: el ✅ ya lo dice.

// «1 oculto solo en este navegador» / «2 ocultos…». Con `conVerbo`, la frase del toast
// («1 oculto está…» / «2 ocultos están…»).
function ocultosSueltos(n, conVerbo = false) {
  return n === 1
    ? `1 oculto${conVerbo ? ' está' : ''} solo en este navegador`
    : `${n} ocultos${conVerbo ? ' están' : ''} solo en este navegador`;
}

function tablaDeOcultos(filas) {
  const cuerpo = filas.map(f => {
    const icono = f.error ? '❌' : (f.huerfanas.length ? '⚠️' : '✅');
    // (v=252) Una huérfana congelada (motivo definitivo: ya no se busca más) se
    // tiene que VER congelada. Si no, «dejar de reintentar» es un silencio, y el
    // silencio es lo que este panel existe para romper.
    const porClave = new Map((f.detalleSinUri || []).map(d => [d.key, d]));
    const clave = (k) => `<span class="debug-oc-clave" style="overflow-wrap:anywhere">${escapeHtml(k)}</span>`;
    const partes = [];
    if (f.sinUri.length) partes.push(`<span style="color:var(--color-error)">sin forma de subirla a Spotify: ${f.sinUri.length}</span>`);
    if (f.error) partes.push(escapeHtml(f.error));
    else for (const k of f.huerfanas) {
      const d = porClave.get(k);
      if (!d) { partes.push(clave(k)); continue; }
      const sello = d.definitivo
        ? '<span style="color:var(--color-text-muted)">· definitivo, ya no se busca</span>'
        : '<span style="color:var(--color-text-muted)">· se reintenta cada 24 h</span>';
      partes.push(`${clave(k)} ${sello}${d.motivo ? `<br><span style="color:var(--color-text-muted)">&nbsp;&nbsp;${escapeHtml(d.motivo)}</span>` : ''}`);
    }
    const detalle = partes.length
      ? `
      <tr>
        <td colspan="5" style="padding:0 6px 8px;text-align:left;color:var(--color-text-secondary);font-size:12px;overflow-wrap:anywhere">${partes.join('<br>')}</td>
      </tr>`
      : '';
    // Relleno lateral de 6 px (era 10): con 10, a 390 px la tabla pedía 346 px de 344 (medido, tanda 108).
    return `
      <tr>
        <td style="padding:4px 6px">${icono}</td>
        <td class="debug-oc-vista" style="padding:4px 6px">${escapeHtml(f.label)}</td>
        <td style="padding:4px 6px;text-align:right">${f.local}</td>
        <td style="padding:4px 6px;text-align:right">${f.enPlaylist}</td>
        <td style="padding:4px 6px;text-align:right">${f.huerfanas.length}</td>
      </tr>${detalle}`;
  }).join('');

  const totalHuerfanas = filas.reduce((a, f) => a + f.huerfanas.length, 0);
  const totalSinUri = filas.reduce((a, f) => a + f.sinUri.length, 0);
  const totalDefinitivos = filas.reduce((a, f) => a + (f.detalleSinUri || []).filter(d => d.definitivo).length, 0);
  const inc = leerIncidencias().slice(0, 12).map(i => {
    // El motivo es la mitad útil de una incidencia «sin-uri»: sin él el panel
    // dice que algo no se pudo y no dice por qué, que es medio silencio.
    const claves = (i.claves || []).map(k => (i.motivos && i.motivos[k])
      ? `${escapeHtml(k)} <span style="color:var(--color-text-muted)">— ${escapeHtml(i.motivos[k])}</span>`
      : escapeHtml(k));
    return `
      <li><code>${escapeHtml(i.fecha)}</code> · <strong>${escapeHtml(i.tipo)}</strong> · ${escapeHtml(i.label || i.store)}
      <ul style="margin:2px 0 6px;padding-left:16px">${claves.map(c => `<li>${c}</li>`).join('')}</ul></li>`;
  }).join('');

  // (v=352) `.debug-oc-caja` (components.css): en escritorio la tarjeta no pasa de 560 px, así
  // que a 1366 su borde derecho queda lejos de la franja de los toasts, que van abajo a la
  // derecha. `.debug-oc-vista`: la etiqueta de vista puede partirse en dos renglones, y con eso
  // la tabla entra a 360 px con margen sin achicar letras ni rellenos.
  return `
    <div class="card debug-oc-caja" style="margin-top:20px">
      <p style="margin:0 0 10px">
        <strong>${totalHuerfanas === 0 ? 'Ningún oculto suelto' : ocultosSueltos(totalHuerfanas)}</strong>
        ${totalSinUri ? ` · <span style="color:var(--color-error)">${totalSinUri} sin forma de subirlos a Spotify</span>` : ''}
        ${totalDefinitivos ? ` · <span style="color:var(--color-text-muted)">${totalDefinitivos} con motivo definitivo: no se vuelven a buscar</span>` : ''}
      </p>
      <div style="overflow-x:auto"><table style="width:100%;border-collapse:collapse;font-size:13px">
        <tr style="text-align:left;color:var(--color-text-muted)">
          <th style="padding:4px 6px"></th><th style="padding:4px 6px">vista</th>
          <th style="padding:4px 6px;text-align:right">aquí</th>
          <th style="padding:4px 6px;text-align:right">playlist</th>
          <th style="padding:4px 6px;text-align:right">huérfanas</th>
        </tr>
        ${cuerpo}
      </table></div>
      ${inc ? `<p style="margin:14px 0 4px"><strong>Últimas incidencias</strong></p>
        <ul style="margin:0;padding-left:18px;font-size:12px;color:var(--color-text-secondary)">${inc}</ul>` : ''}
    </div>`;
}

// ── Base de colores del mosaico (v=248) ─────────────────────────────────────
//
// El módulo se carga al entrar a `#debug`, no en el arranque. Leer lo guardado
// no hace requests; «Construir» solo pide miniaturas al CDN de imágenes.
const fmtN = (n) => n.toLocaleString('es-ES');
const fmtMB = (b) => (b / 1e6).toLocaleString('es-ES', { maximumFractionDigits: 1 });
const fmtFallidas = (n) => `${fmtN(n)} fallida${n === 1 ? '' : 's'}`;

async function montarBaseMosaico() {
  const estado = document.getElementById('debug-mosaico-estado');
  const btn = document.getElementById('debug-mosaico-btn');
  const parar = document.getElementById('debug-mosaico-parar');
  let mod;
  try {
    mod = await import('./features/mosaico-colores.js?v=406');
  } catch (err) {
    estado.textContent = `No he podido cargar el módulo: ${err.message}`;
    return;
  }

  const pintarGuardado = async (cuentasTanda) => {
    const [reg, cat] = await Promise.all([mod.leerColores(), mod.armarCatalogo()]);
    const enCat = new Set(cat.items.map(x => x.id));
    const hechas = reg ? reg.ids.filter(id => enCat.has(id)).length : 0;
    const fallidas = reg ? Object.keys(reg.fallidas).filter(id => enCat.has(id)).length : 0;
    const faltan = cat.cuentas.total - hechas;
    estado.innerHTML = `<strong>${fmtN(hechas)} de ${fmtN(cat.cuentas.total)}</strong> portadas con color`
      + ` (${fmtN(cat.cuentas.escuchadas)} de álbumes escuchados, ${fmtN(cat.cuentas.soloLikes)} más solo de tus likes)`
      + (fallidas ? ` · <span style="color:var(--color-error)">${fmtFallidas(fallidas)}</span>` : '')
      + (reg ? ` · bajados ${fmtMB(reg.bytes)} MB en total · guardada ${escapeHtml(new Date(reg.actualizado).toLocaleString('es-ES'))}` : ' · todavía no hay nada guardado')
      + (cat.cuentas.escuchadasFallo || cuentasTanda?.escuchadasFallo ? '<br><span style="color: var(--color-text-secondary)">No se han podido leer tus álbumes escuchados: el catálogo sale solo con tus me gusta.</span>' : '');
    btn.textContent = !reg || hechas === 0 ? 'Construir' : faltan ? `Continuar (faltan ${fmtN(faltan)})` : 'Completa · repasar';
    btn.disabled = mod.construyendo();
  };

  let ctrl = null;
  btn.onclick = async () => {
    btn.disabled = true;
    parar.disabled = false;
    ctrl = new AbortController();
    estado.textContent = 'Armando el catálogo…';
    let r;
    try {
      r = await mod.construirColores({
        signal: ctrl.signal,
        onProgress: (p) => {
          estado.textContent = `${fmtN(p.hechas)} de ${fmtN(p.total)} · ${fmtFallidas(p.fallidas)} · ${fmtMB(p.bytes)} MB en esta tanda · ${(p.ms / 1000).toFixed(0)} s`;
        },
      });
    } catch (err) {
      showToast(`La base de colores falló: ${err.message}`, 'error');
      r = null;
    }
    parar.disabled = true;
    if (r) {
      const tanda = `${fmtN(r.nuevas)} nuevas en ${(r.ms / 1000).toFixed(0)} s, ${fmtMB(r.bytes)} MB`;
      if (r.corte) showToast(`Base de colores cortada: ${r.corte}. ${tanda}. Faltan ${fmtN(r.faltan)}.`, r.corte === 'detenida a mano' ? 'info' : 'error');
      else showToast(`Base de colores: ${tanda}. Faltan ${fmtN(r.faltan)}${r.fallidas ? `, ${fmtFallidas(r.fallidas)}` : ''}.`, r.faltan ? 'warning' : 'success');
    }
    if (document.getElementById('debug-mosaico-estado') === estado) await pintarGuardado(r?.cuentas);
  };
  parar.onclick = () => { ctrl?.abort(); parar.disabled = true; };

  try { await pintarGuardado(); } catch (err) { estado.textContent = `No he podido leer lo guardado: ${err.message}`; }
}

async function renderDebug(container) {
  container.innerHTML = `
    <div class="page-header">
      <h1>API Debug</h1>
      <p>Prueba cada endpoint por separado.</p>
    </div>
    <div style="display:flex;gap:10px;flex-wrap:wrap">
      <button class="btn btn-primary" id="debug-run-btn">Correr tests</button>
      <button class="btn btn-secondary" id="debug-barrido-btn" title="Entra a todas las rutas registradas y comprueba que cada una pinta contenido. Tarda unos minutos.">Barrer vistas (${rutasRegistradas().length} rutas)</button>
      <button class="btn btn-secondary" id="debug-ocultos-btn" title="Compara, vista por vista, lo que este navegador cree que está oculto contra la playlist de ocultos de Spotify.">Salud de los ocultos</button>
    </div>
    <div class="card" id="debug-mosaico" style="margin-top:20px">
      <p style="margin:0 0 10px"><strong>Base de colores del mosaico</strong>
        <span style="color:var(--color-text-muted);font-size:12px"> · baja la miniatura de 64 px de cada portada del CDN de imágenes (no gasta cuota de Spotify) y guarda su rejilla de colores</span></p>
      <p id="debug-mosaico-estado" style="margin:0 0 10px;font-size:13px">Leyendo lo guardado…</p>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn-secondary" id="debug-mosaico-btn" disabled>Construir</button>
        <button class="btn btn-secondary" id="debug-mosaico-parar" disabled>Detener</button>
      </div>
    </div>
    <div id="debug-ocultos"></div>
    <div id="debug-barrido"></div>
    <pre id="debug-log" hidden style="margin-top:20px;background:var(--color-surface);padding:20px;border-radius:var(--radius-md);font-size:13px;overflow-x:auto;white-space:pre-wrap;word-break:break-all;max-height:70vh;overflow-y:auto"></pre>
  `;

  // El último barrido, si lo hay: entrar a #debug tiene que mostrarlo sin
  // volver a correrlo (tarda minutos).
  let ultimo = null;
  try { ultimo = JSON.parse(localStorage.getItem(BARRIDO_KEY) || 'null'); } catch { /* nada */ }
  if (ultimo) document.getElementById('debug-barrido').innerHTML = tablaDelBarrido(ultimo);

  montarBaseMosaico();

  document.getElementById('debug-ocultos-btn').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    const caja = document.getElementById('debug-ocultos');
    caja.innerHTML = '<p style="margin-top:20px">Comparando las playlists de ocultos con este navegador…</p>';
    try {
      const filas = await auditarOcultos();
      caja.innerHTML = tablaDeOcultos(filas);
      const sueltas = filas.reduce((a, f) => a + f.huerfanas.length, 0);
      showToast(sueltas
        ? ocultosSueltos(sueltas, true)
        : 'Los ocultos coinciden con sus playlists', sueltas ? 'warning' : 'success');
    } catch (err) {
      caja.innerHTML = `<p style="margin-top:20px;color:var(--color-error)">No he podido auditar: ${escapeHtml(err.message)}</p>`;
    } finally { btn.disabled = false; }
  };

  document.getElementById('debug-barrido-btn').onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    // El barrido navega, así que este DOM se destruye a la primera ruta. El
    // progreso va por toast y el informe se pinta al volver, leyendo de
    // localStorage — por eso se guarda ahí y no en una variable.
    showToast('Barriendo vistas… vas a ver pasar las rutas. Tarda unos minutos.', 'info');
    const informe = await barrerVistas((hechas, total, ruta, estado) => {
      if (estado !== 'PINTA') showToast(`#${ruta}: ${estado}`, 'error');
    });
    const mal = informe.filas.filter(f => f.estado !== 'PINTA');
    showToast(mal.length
      ? `Barrido: ${mal.length} de ${informe.filas.length} NO pintan (${mal.map(f => '#' + f.ruta).join(', ')})`
      : `Barrido: las ${informe.filas.length} rutas pintan`, mal.length ? 'error' : 'success');
    const caja = document.getElementById('debug-barrido');
    if (caja) caja.innerHTML = tablaDelBarrido(informe);
  };

  // (v=351) El <pre> nace con `hidden` (vacío era una caja sin nada al pie de #debug)
  // y «Correr tests», lo único que escribe ahí, lo muestra antes que nada.
  document.getElementById('debug-run-btn').onclick = async () => {
    const log = document.getElementById('debug-log');
    log.hidden = false;
    const btn = document.getElementById('debug-run-btn');
    btn.disabled = true;
    log.textContent = '';

    const write = (msg) => { log.textContent += msg + '\n'; };

    const tests = [
      { name: 'GET /me', url: '/me' },
      { name: 'GET /me/tracks?limit=1', url: '/me/tracks?limit=1' },
      { name: 'GET /me/playlists?limit=5', url: '/me/playlists?limit=5' },
    ];

    for (const test of tests) {
      write(`--- ${test.name} ---`);
      try {
        const data = await spotifyFetch(test.url);
        write(`OK (${JSON.stringify(data).slice(0, 200)}...)`);
      } catch (e) {
        write(`ERROR: ${e.message}`);
      }
      write('');
    }

    // probar nuevo endpoint /playlists/{id}/items
    write('--- GET /playlists/{id}/items?limit=1 ---');
    try {
      const playlists = await spotifyFetch('/me/playlists?limit=1');
      if (playlists.items?.length > 0) {
        const pl = playlists.items[0];
        write(`Usando playlist: "${pl.name}" (${pl.id})`);
        const items = await spotifyFetch(`/playlists/${pl.id}/items?limit=1`);
        write(`OK (${JSON.stringify(items).slice(0, 200)}...)`);
      } else {
        write('No hay playlists para testear');
      }
    } catch (e) {
      write(`ERROR: ${e.message}`);
    }

    // probar DELETE /me/library (dry run con ID inexistente)
    write('');
    write('--- DELETE /me/library?uris=spotify:track:nonexistent ---');
    try {
      await spotifyFetch(`/me/library?uris=${encodeURIComponent('spotify:track:0000000000000000000000')}`, { method: 'DELETE' });
      write('OK (200)');
    } catch (e) {
      write(`ERROR: ${e.message}`);
    }

    write('\n=== Tests completos ===');
    btn.disabled = false;
  };
}

// El bloqueo de scroll con modales lo maneja src/js/ui/modal-stack.js
// (mete/quita body.modal-open + guarda scrollY). Ya no hace falta el
// MutationObserver que había acá antes.

// Último recurso contra la pantalla en blanco: cualquier error o promesa sin
// catch que se escape pinta un cartel con botón de recargar. Se instala ANTES
// de init() para cubrir también el arranque. Ver ui/crash-guard.js.
installCrashGuard();

// La paleta guardada se pinta ANTES de que se arme nada: si se aplicara después
// del primer render, el tema elegido entraría como un flash de la paleta vieja.
applyStoredTheme();

// (v=335) Si OTRA pestaña de la app carga una copia («Importar todo»), esta pinta
// un aviso fijo para que recargue antes de seguir. No recarga sola. Ver
// `util/canal-copia.js`.
escucharAvisoDeCopia();

// PWA: registra el service worker (path relativo → scope /spotify-web/ en Pages).
// Con esto Chrome ofrece "Instalar Fonoteca" y los estáticos quedan offline.
//
// En DEV no se registra, y si quedó registrado de antes se desregistra y se
// tira su caché. El SW sirve stale-while-revalidate para los estáticos
// same-origin, y en dev los imports NO llevan `?v=` (los versiona build.sh al
// copiar a docs/), así que un módulo editado se seguía sirviendo viejo desde la
// caché del SW por más que el servidor de dev mande `Cache-Control: no-store`.
// Es el mismo pozo que documenta scripts/dev-server.mjs, un piso más abajo:
// pasó otra vez el 2026-08-15, probando esta versión.
const ES_DEV = ['127.0.0.1', 'localhost'].includes(location.hostname);
if ('serviceWorker' in navigator) {
  if (ES_DEV) {
    navigator.serviceWorker.getRegistrations()
      .then(rs => Promise.all(rs.map(r => r.unregister())))
      .then(() => caches?.keys?.().then(ks => Promise.all(ks.map(k => caches.delete(k)))))
      .catch(() => { /* si no se puede, no rompe nada */ });
  } else {
    navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW no registrado:', e.message));
  }
}

// Delego los botones "Subir mi ZIP" / "Abrir Privacidad de Spotify" del
// ownerLockedMessage (que se inserta en varias features).
bindOwnerLockedButtons(openImportHistory);
window.__openImportHistory = openImportHistory; // para el link "Mi historial" del sidebar

init();
