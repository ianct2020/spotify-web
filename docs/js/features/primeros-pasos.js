// «Primeros pasos» (tanda 171): la tarjeta de arriba del inicio para quien entra con su cuenta y todavía no cargó lo suyo.
//
// 0 pedidos a Spotify: el uid es el del `/me` del arranque, y los tres pasos se miran en IndexedDB. La monta `renderHome()`
// (`app.js`) DESPUÉS de pintar el inicio, y nunca con la cuenta del dueño ni con `/me` caído. Con los tres hechos no sale.

import { getBestAvailableLikes, getLikesCacheTimestamp } from '../api.js?v=405';
import { prefKey } from '../storage.js?v=405';
import { hayLikesDeOtro } from '../util/likes-de-otro.js?v=405';
import { hasLocalHistory, falloDeLecturaDelHistorial, esCuentaDelDueno } from './history-data.js?v=405';
import { cuantasFaltan } from './tapas-propias.js?v=405';

const OCULTO_KEY = 'primeros_pasos_oculto_v1';

const oculta = () => { try { return localStorage.getItem(prefKey(OCULTO_KEY)) === '1'; } catch { return false; } };

// Cada paso: `true` hecho, `false` falta, `null` no se pudo comprobar.
async function hayLikes() {
  if (hayLikesDeOtro()) return false;
  try {
    // La fecha tira si IndexedDB falla; `getBestAvailableLikes()` no (daría «no están»). 'full' es la descarga completa. 0 pedidos.
    if (!(await getLikesCacheTimestamp())) return false;
    return (await getBestAvailableLikes()).source === 'full';
  } catch (e) { console.warn('[primeros pasos] no se pudieron leer los me gusta:', e); return null; }
}
async function hayHistorial(uid) {
  if (await hasLocalHistory(uid)) return true;
  // `hasLocalHistory()` da `false` también si la lectura falló; lo deja anotado.
  return falloDeLecturaDelHistorial('stats')?.origen === 'hasLocalHistory' ? null : false;
}
async function hayTapas(uid, historial) {
  if (!historial) return historial;
  try { return (await cuantasFaltan(uid)) === 0; }
  catch (e) { console.warn('[primeros pasos] no se pudieron contar las tapas:', e); return null; }
}

const boton = (attrs, texto, tag = 'button') => `<${tag} class="btn btn-secondary btn-sm" ${attrs}>${texto}</${tag}>`;
function pasoHtml(n, estado, titulo, texto, botones) {
  const marca = estado === true ? '✓' : n;
  const linea = estado === true ? 'Hecho.' : estado === null ? 'No se ha podido comprobar. Recarga la página.' : texto;
  return `
    <li data-paso="${n}" data-estado="${estado === true ? 'hecho' : estado === null ? 'sin-comprobar' : 'falta'}" style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:10px 0;border-top:1px solid var(--color-border)">
      <span aria-hidden="true" style="flex:none;width:24px;height:24px;border-radius:50%;border:1px solid var(--color-border);display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:700">${marca}</span>
      <div style="flex:1 1 240px;min-width:0">
        <div style="font-size:14px;font-weight:600">${titulo}</div>
        <div style="font-size:12.5px;color:var(--color-text-secondary)">${linea}</div>
      </div>
      ${estado === true ? '' : `<div style="display:flex;gap:8px;flex-wrap:wrap">${botones}</div>`}
    </li>`;
}

/** Agrega la tarjeta arriba de las secciones del inicio, si hace falta. `ruta`: la de `vigilarRuta()` del inicio. */
export async function montarPrimerosPasos(container, { uid, ruta }) {
  if (!uid || esCuentaDelDueno(uid) || oculta()) return;
  const [likes, historial] = await Promise.all([hayLikes(), hayHistorial(uid)]);
  const tapas = await hayTapas(uid, historial);
  if (!ruta.vigente() || (likes && historial && tapas)) return;

  const el = document.createElement('section');
  el.className = 'card';
  el.id = 'primeros-pasos';
  el.style.marginBottom = '24px';
  el.setAttribute('aria-label', 'Primeros pasos');
  el.innerHTML = `
    <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px">
      <h2 style="flex:1;margin:0;font-size:17px">Primeros pasos</h2>
      ${boton('type="button" data-ocultar-pasos', 'Ocultar')}
    </div>
    <ol style="list-style:none;margin:0;padding:0">
      ${pasoHtml(1, likes, 'Carga tus me gusta', 'Una petición por cada 50 canciones, una sola vez.', boton('href="#dashboard"', 'Ir al Dashboard', 'a'))}
      ${pasoHtml(2, historial, 'Sube tu historial', 'Spotify tarda unos días en mandarlo. Pide el ampliado, no el básico.',
        boton('type="button" data-open-import', 'Ya tengo mi ZIP') + boton('type="button" data-open-spotify-privacy', 'Pedirlo a Spotify'))}
      ${pasoHtml(3, tapas, 'Busca las tapas de tus discos', 'Cuando tengas tu historial. No gasta tu cupo de Spotify.', boton('href="#covers"', 'Ir a Mis tapas', 'a'))}
    </ol>
    <p style="margin:10px 0 0;padding-top:10px;border-top:1px solid var(--color-border);font-size:12.5px;line-height:1.5;color:var(--color-text-secondary)">
      Todo se guarda en este navegador. En el Dashboard, ⚙ → «Exportar todo» descarga una copia.<br>
      Spotify reparte un mismo cupo entre todas las personas que usan Fonoteca: si una búsqueda se corta, prueba más tarde.
    </p>`;
  el.querySelector('[data-ocultar-pasos]').onclick = () => {
    try { localStorage.setItem(prefKey(OCULTO_KEY), '1'); } catch (e) { console.warn('[primeros pasos] no se pudo guardar que se oculte:', e); }
    el.remove();
  };
  const primera = container.querySelector('.home-section');
  if (primera) primera.before(el); else container.append(el);
}
