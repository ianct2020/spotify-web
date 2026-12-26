// La letra L: agrega a tus me gusta la canción del preview que suena (v=403, tanda 169).
//
// `ui/preview-player.js` solo avisa con `previewlike` (`{ id, name, artists }`); acá se decide y se escribe. Se importa una vez,
// en `app.js`, y vale en todas las vistas. Al agregar sale `likeanadido` (`{ id }`), que escuchan la ficha de álbum y el modal
// de `#wthree` para que se vea sin volver a abrirlos.
//
// 🔴 La L solo AGREGA. Nunca quita: no hay ningún camino de acá a un borrado.
// 🔴 Sin id de Spotify no se busca ni se adivina: se dice.
//
// Va sin confirmación: es una sola canción, el aviso dice cuál, y quien aprieta la tecla ya la está oyendo. La excepción es la
// misma canción de OTRO disco (la regla de `util/likes-de-la-obra.js`): ahí avisa y pide una segunda L. No es un no a secas
// porque dos «Intro» del mismo artista tienen la misma identidad y son dos canciones.

import { getBestAvailableLikes, anadirLikePorId } from '../api.js?v=405';
import { showToast } from '../ui/toast.js?v=405';
import { indexarLikes, identidadDeCancion } from '../util/likes-de-la-obra.js?v=405';

let claveActual = null;     // el preview que está puesto
let porConfirmar = null;    // el id que espera la segunda L; se va si cambia el preview
const enVuelo = new Set();  // ids pedidos que no terminaron: otra L sobre el mismo es la misma
let fila = Promise.resolve();   // de a una: dos escrituras de la caché a la vez se pisan y se pierde un me gusta

document.addEventListener('previewchange', (e) => {
  const key = e.detail?.key ?? null;
  if (key === claveActual) return;   // una pausa no es otro preview
  claveActual = key;
  porConfirmar = null;
});

document.addEventListener('previewlike', (e) => {
  const { id, name, artists } = e.detail || {};
  if (!id) {
    showToast(`No sé qué canción de Spotify es «${name}», así que no la he añadido.`, 'info');
    return;
  }
  if (enVuelo.has(id)) return;
  enVuelo.add(id);
  const clave = claveActual;
  fila = fila
    .then(() => agregar({ id, name, artists: artists || [], clave }))
    .catch((err) => {
      console.warn(`[like] no pude añadir ${id}:`, err);
      showToast(`No se ha podido añadir «${name}» a me gusta: ${err.message}`, 'error');
    })
    .finally(() => enVuelo.delete(id));
});

async function agregar({ id, name, artists, clave }) {
  const { items } = await getBestAvailableLikes();   // la caché; nunca sale a la red
  const yaEstaba = () => showToast(`«${name}» ya estaba en tus me gusta`, 'info');
  if (items.some((it) => it?.track?.id === id)) { yaEstaba(); return; }

  if (porConfirmar !== id) {
    const otra = otraVersion(items, name, artists);
    if (otra) {
      const donde = otra.album ? `, de «${otra.album}»` : '';
      // Si mientras tanto cambió el preview, la segunda L ya no sería de esta canción: no se ofrece.
      const sigue = claveActual === clave;
      if (sigue) porConfirmar = id;
      showToast(`Ya tienes «${name}» en tus me gusta${donde}.${sigue ? ' Pulsa L otra vez para añadir también esta.' : ''}`, 'info');
      return;
    }
  }

  const res = await anadirLikePorId(id);
  if (porConfirmar === id) porConfirmar = null;
  if (res.yaEstaba) yaEstaba();
  else showToast(`«${name}» ya está en tus me gusta`, 'success');
  // También si ya estaba en Spotify y la caché no lo sabía: lo que está a la vista pintaba un corazón hueco que no era.
  document.dispatchEvent(new CustomEvent('likeanadido', { detail: { id } }));
}

/** Un me gusta que es la misma canción, con cualquiera de los artistas del tema; o `null`. */
function otraVersion(items, name, artists) {
  if (!items.length) return null;
  const identidades = new Set(artists.map((a) => identidadDeCancion(name, a)));
  return indexarLikes(items).items.find((it) => identidades.has(it.identidad)) || null;
}
