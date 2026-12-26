import { prefKey } from './storage.js?v=406';
import { NUBE_TOKEN_KEY } from './util/nube.js?v=406';
import { empezarSesion, olvidarSesion } from './util/sesion-confirmada.js?v=406';

const AUTH = {
  CLIENT_ID: '0c8c92ad128e4b89be7097c6b8082797',
  SCOPES: [
    'user-library-read',
    'user-library-modify',
    'playlist-read-private',
    'playlist-read-collaborative',
    'playlist-modify-public',
    'playlist-modify-private',
    'user-top-read',
    'user-read-recently-played',
    'user-follow-read',
    'user-follow-modify',
  ].join(' '),
  TOKEN_KEY: 'sp_access_token',
  REFRESH_KEY: 'sp_refresh_token',
  EXPIRY_KEY: 'sp_token_expiry',
  VERIFIER_KEY: 'sp_code_verifier',
};

function getRedirectUri() {
  const loc = window.location;
  if (loc.hostname === '127.0.0.1' || loc.hostname === 'localhost') {
    return `${loc.protocol}//${loc.host}/callback.html`;
  }
  return `${loc.protocol}//${loc.host}${loc.pathname.replace(/\/[^/]*$/, '/callback.html')}`;
}

function generateRandomString(length) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
  const values = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(values, v => chars[v % chars.length]).join('');
}

async function sha256(plain) {
  const data = new TextEncoder().encode(plain);
  return crypto.subtle.digest('SHA-256', data);
}

function base64UrlEncode(buffer) {
  const bytes = new Uint8Array(buffer);
  let str = '';
  bytes.forEach(b => str += String.fromCharCode(b));
  return btoa(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// (T171) `otraCuenta`: `show_dialog=true`; sin eso Spotify vuelve a entrar solo con la misma. ⚠️ Esta función se usa como `onclick`
// directo: el evento del clic llega como primer argumento, y por eso se compara con `true` y no por «hay algo».
async function loginWithSpotify(opciones) {
  const verifier = generateRandomString(64);
  localStorage.setItem(AUTH.VERIFIER_KEY, verifier);

  const challenge = base64UrlEncode(await sha256(verifier));

  const params = new URLSearchParams({
    client_id: AUTH.CLIENT_ID,
    response_type: 'code',
    redirect_uri: getRedirectUri(),
    scope: AUTH.SCOPES,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  });
  if (opciones?.otraCuenta === true) params.set('show_dialog', 'true');

  window.location.href = `https://accounts.spotify.com/authorize?${params}`;
}

async function handleCallback() {
  const params = new URLSearchParams(window.location.search);
  const code = params.get('code');
  const error = params.get('error');

  // (T171) Canceló en la pantalla de permisos de Spotify: no es un fallo.
  if (error === 'access_denied') {
    const e = new Error('No has dado permiso a Fonoteca en Spotify.');
    e.permisoDenegado = true;
    throw e;
  }

  if (error) {
    throw new Error(`Spotify auth error: ${error}`);
  }

  if (!code) {
    throw new Error('No authorization code in callback');
  }

  const verifier = localStorage.getItem(AUTH.VERIFIER_KEY);
  if (!verifier) {
    throw new Error('No code verifier found — login flow broken');
  }

  const response = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: AUTH.CLIENT_ID,
      grant_type: 'authorization_code',
      code,
      redirect_uri: getRedirectUri(),
      code_verifier: verifier,
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(`Token exchange failed: ${response.status} ${text}`);
  }

  const data = await response.json();
  empezarSesion();   // (T172) 🔴 antes de los tokens: lo confirmado con la entrada anterior ya no vale
  saveTokens(data);
  localStorage.removeItem(AUTH.VERIFIER_KEY);
  return data;
}

let _refreshPromise = null;

// ── Renovar la sesión (T172) ────────────────────────────────────────────────
//
// El permiso vence cada hora. Hasta v=405 cualquier fallo al renovar (la red cortada, un 503) borraba los tokens y mandaba al
// login. 🔴 Sesión muerta es SOLO: Spotify contesta `invalid_grant`, o no hay refresh token guardado (`e.sesionMuerta`). Todo lo
// demás es pasajero (`e.pasajero`, con `e.causa`: 'red' | 'tope' | 'servidor' | 'limite'): los tokens se quedan.
const TOPE_RENOVAR_MS = 10000;
const ESPERAS_RENOVAR_MS = [1000, 3000];
const VUELTAS_RENOVAR = 2;
const TEXTO_SIN_RENOVAR = 'No se ha podido renovar la sesión con Spotify. Revisa tu conexión y vuelve a intentarlo.';

function errorSesionMuerta(motivo) {
  const e = new Error(`La sesión con Spotify ha caducado (${motivo}).`);
  e.sesionMuerta = true;
  return e;
}

const errorSinRenovar = (causa) => Object.assign(new Error(TEXTO_SIN_RENOVAR), { pasajero: true, causa });

const tokenVigente = () => Date.now() < parseInt(localStorage.getItem(AUTH.EXPIRY_KEY) || '0');

/** El pedido, con su tope y hasta dos reintentos. Un tope vencido y un 4xx que no es 429 no se reintentan. */
async function pedirRenovacion(refreshToken) {
  for (let intento = 0; ; intento++) {
    let causa, crudo, reintentable = true;
    const tope = AbortSignal.timeout(TOPE_RENOVAR_MS);   // cubre también el cuerpo
    try {
      const r = await fetch('https://accounts.spotify.com/api/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: AUTH.CLIENT_ID,
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
        }),
        signal: tope,
      });
      const texto = await r.text();
      let data = null;
      try { data = JSON.parse(texto); } catch { /* no es JSON: cae abajo, como respuesta sin token */ }
      if (r.ok && data?.access_token) return data;
      crudo = `${r.status} ${texto.slice(0, 100)}`;
      if (!r.ok && data?.error === 'invalid_grant') {
        console.warn('[sesión] Spotify da la sesión por caducada:', crudo);
        throw errorSesionMuerta('invalid_grant');
      }
      causa = r.status === 429 ? 'limite' : 'servidor';
      reintentable = r.ok || r.status === 429 || r.status >= 500;
    } catch (e) {
      if (e.sesionMuerta) throw e;
      causa = tope.aborted ? 'tope' : 'red';
      crudo = e.message;
      reintentable = !tope.aborted;
    }
    console.warn(`[sesión] no se pudo renovar (intento ${intento + 1}):`, crudo);
    if (!reintentable || intento >= ESPERAS_RENOVAR_MS.length) throw errorSinRenovar(causa);
    await new Promise((r) => setTimeout(r, ESPERAS_RENOVAR_MS[intento]));
  }
}

/** Con el candado en la mano. `viejo`: el token que ya no sirve; si hay otro vigente, lo dejó otra pestaña y se usa ese. */
async function renovarConCandado(viejo) {
  for (let vuelta = 0; vuelta <= VUELTAS_RENOVAR; vuelta++) {
    const guardado = localStorage.getItem(AUTH.TOKEN_KEY);
    if (guardado && guardado !== viejo && tokenVigente()) return { access_token: guardado };
    const refreshToken = localStorage.getItem(AUTH.REFRESH_KEY);
    if (!refreshToken) throw errorSesionMuerta('no hay refresh token');
    let data = null, muerta = null;
    try { data = await pedirRenovacion(refreshToken); } catch (e) { if (!e.sesionMuerta) throw e; muerta = e; }
    // 🔴 Antes de guardar (o de dar la sesión por muerta): ¿sigue siendo la misma? Si en el medio cerraron sesión en otra
    // pestaña, no se la revive; si entraron de nuevo o la renovó otra, se vuelve a empezar con la de ahora.
    const ahora = localStorage.getItem(AUTH.REFRESH_KEY);
    if (ahora === refreshToken) {
      if (muerta) throw muerta;
      saveTokens(data);
      return data;
    }
    if (!ahora) throw errorSesionMuerta('se cerró la sesión en otra pestaña');
  }
  throw errorSinRenovar('servidor');
}

/** `rechazado`: el token al que Spotify le contestó 401. Sin él, el guardado. */
async function refreshAccessToken(rechazado) {
  if (_refreshPromise) return _refreshPromise;

  const viejo = rechazado || localStorage.getItem(AUTH.TOKEN_KEY);
  const tarea = () => renovarConCandado(viejo);
  // Un pedido entre todas las pestañas. Sin `navigator.locks`, cada una pide el suyo, como hasta v=405.
  const candado = globalThis.navigator?.locks;
  _refreshPromise = candado?.request ? candado.request('fonoteca-sesion', tarea) : tarea();

  try {
    return await _refreshPromise;
  } finally {
    _refreshPromise = null;
  }
}

function saveTokens(data) {
  if (typeof data.scope === 'string') localStorage.setItem('sp_granted_scopes', data.scope);
  localStorage.setItem(AUTH.TOKEN_KEY, data.access_token);
  if (data.refresh_token) {
    localStorage.setItem(AUTH.REFRESH_KEY, data.refresh_token);
  }
  const expiresAt = Date.now() + (data.expires_in * 1000) - 60000;
  localStorage.setItem(AUTH.EXPIRY_KEY, expiresAt.toString());
}

async function getValidToken() {
  if (!tokenVigente()) {
    try {
      await refreshAccessToken();
    } catch (e) {
      if (!e.sesionMuerta) throw e;   // (T172) pasajero: no se borra nada
      console.warn('Refresh failed, forcing re-login:', e.message);
      olvidarSesion();
      localStorage.removeItem(AUTH.TOKEN_KEY);
      localStorage.removeItem(AUTH.REFRESH_KEY);
      localStorage.removeItem(AUTH.EXPIRY_KEY);
      window.location.hash = '';
      window.location.reload();
      throw e;
    }
  }
  return localStorage.getItem(AUTH.TOKEN_KEY);
}

function isLoggedIn() {
  return !!localStorage.getItem(AUTH.TOKEN_KEY);
}

function hasSpotifyScope(scope) {
  return (localStorage.getItem('sp_granted_scopes') || '').split(/\s+/).includes(scope);
}

/** Lo que borra «Cerrar sesión», sin recargar: lo comparten `logout()` y `entrarConOtraCuenta()` (T171). */
function borrarSesion() {
  localStorage.removeItem('sp_granted_scopes');
  olvidarSesion();   // (T172)
  localStorage.removeItem(AUTH.TOKEN_KEY);
  localStorage.removeItem(AUTH.REFRESH_KEY);
  localStorage.removeItem(AUTH.EXPIRY_KEY);
  localStorage.removeItem(AUTH.VERIFIER_KEY);
  // (tanda 123) El token propio del Worker de la copia en la nube (`api/nube.js`): el de esta cuenta y el pelado. La
  // dirección del Worker se queda (no sirve para entrar), y el de OTRA cuenta de este navegador también (es de esa cuenta).
  localStorage.removeItem(prefKey(NUBE_TOKEN_KEY));
  localStorage.removeItem(NUBE_TOKEN_KEY);
}

function logout() {
  borrarSesion();
  window.location.hash = '';
  window.location.reload();
}

/** (T171) «Entrar con otra cuenta»: borra lo mismo que `logout()` y va al login pidiendo que Spotify pregunte con cuál. */
async function entrarConOtraCuenta() {
  borrarSesion();
  await loginWithSpotify({ otraCuenta: true });
}

export { hasSpotifyScope, loginWithSpotify, entrarConOtraCuenta, handleCallback, getValidToken, refreshAccessToken, isLoggedIn, logout };
