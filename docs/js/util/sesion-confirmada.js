// ¿Esta MISMA sesión ya la confirmó `/me`? (T172)
//
// `fonoteca_last_user_id` es el último que usó el navegador: con `/me` caído, otra persona podría heredarlo, y por eso desde
// v=190 sin `/me` no se enseña el historial. Acá se guarda algo más: `sp_sesion` es un valor al azar por cada entrada
// (`handleCallback()`), y `sp_sesion_confirmada` dice qué id contestó `/me` DURANTE esa entrada. Entra otra persona → valor
// nuevo → lo confirmado deja de valer.
//
// 🔴 `sesion` se lee ANTES de pedir `/me` y se compara al escribir: una respuesta de la sesión anterior que llega tarde no
// confirma la nueva. 🔴 Ante la duda (nada guardado, JSON roto, sin `localStorage`), `null`.
// Quien entró antes de v=406 no tiene `sp_sesion`: cuenta como cadena vacía y se confirma con el primer `/me`.

export const SESION_KEY = 'sp_sesion';
export const CONFIRMADA_KEY = 'sp_sesion_confirmada';
const ULTIMO_USUARIO = 'fonoteca_last_user_id';   // la escribe `revisarCambioDeUsuario()` de api.js

export function sesionActual() {
  try { return localStorage.getItem(SESION_KEY) || ''; } catch { return ''; }
}

/** Una entrada nueva: antes de guardar sus tokens. Si no se puede guardar, tira: con lo confirmado de otro no se sigue. */
export function empezarSesion() {
  localStorage.removeItem(CONFIRMADA_KEY);
  localStorage.setItem(SESION_KEY, Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(''));
}

export function olvidarSesion() {
  localStorage.removeItem(SESION_KEY);
  localStorage.removeItem(CONFIRMADA_KEY);
}

/** `/me` contestó `id` a un pedido que salió con `sesion`. */
export function confirmarIdentidad(id, sesion) {
  if (!id || sesion !== sesionActual()) return false;
  try { localStorage.setItem(CONFIRMADA_KEY, JSON.stringify({ id, sesion })); return true; } catch { return false; }
}

/** El id confirmado de esta sesión, o `null`. */
export function identidadConfirmada() {
  try {
    const c = JSON.parse(localStorage.getItem(CONFIRMADA_KEY) || 'null');
    if (!c?.id || c.sesion !== sesionActual() || c.id !== localStorage.getItem(ULTIMO_USUARIO)) return null;
    return c.id;
  } catch { return null; }
}
