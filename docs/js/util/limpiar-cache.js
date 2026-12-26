// Qué sobrevive al botón «Limpiar caché» de la barra lateral (`app.js`).
//
// El botón vacía la IndexedDB entera menos lo que diga esta lista. Vive en un
// módulo propio para que el test (`tests/limpiar-cache.test.mjs`) compruebe la
// MISMA lista que usa el botón, y no una copia.
//
// Lo que se conserva, y por qué:
//   - Los likes (`all_liked_tracks` y su parcial): bajarlos de nuevo cuesta
//     ~190 requests.
//   - La base de discografías (prefijo, una clave por artista), desde v=229:
//     rehacerla cuesta cuotas enteras de Spotify.
//   - La base de colores del mosaico (`mosaico_colores_v1`), desde v=248: no
//     cuesta cuota (sale del CDN de imágenes), pero sí ~16 MB de descarga, y
//     Ian decidió que no se borre, igual que la de discografías.
//   - El historial importado (`local_<uid>_history_*`, prefijo), desde v=300.
//     No es caché: es dato que el usuario subió a mano desde su ZIP y que no
//     se puede volver a bajar. Hasta v=299 el botón se llevaba al owner
//     `local_<owner>_history_days` —el detalle por día que carga la
//     importación «solo el detalle»— y a un amigo las ocho claves de su ZIP,
//     o sea todo su historial; rehacer cualquiera de las dos pide volver a
//     pasar el ZIP. Para borrarlo queda el «Borrarlo» del modal de importación
//     (`clearMyHistory()`), que es la puerta que dice lo que hace. El prefijo es
//     `local_` a secas porque el uid va en el medio de la clave; no cubre el
//     caché de items de los ocultos (v=299), que sigue borrándose.
//   - Lo que MusicBrainz contestó para `#mapa` (v=304): por artista
//     (`mapa_artista_v1_<uid>_<nombre>`) y por área (`mapa_area_v1_<id>`), los
//     dos por prefijo. Escanear los ~2.300 artistas de Ian es más de una hora y
//     media a una petición por 1,2 s: «Limpiar caché» no puede llevárselo.
//   - Las etiquetas de género por artista (v=312): lo que contestaron Last.fm,
//     MusicBrainz y stats.fm (`generos_artista_v1_<uid>_<nombre>`, por prefijo) y la
//     marca de que el blob viejo de `localStorage` ya se migró
//     (`generos_artista_migrado_v1`, por nombre). Volver a pedirlas son miles de
//     peticiones a terceros; y sin la marca, un segundo usuario del navegador se
//     llevaría el blob del primero.
//   - Lo que contestó Spotify por cada tema de `#billboard` (tanda 156,
//     `billboard_tema_v1_<tema>`, por prefijo): cada uno costó una búsqueda, de
//     una cuota que comparte toda la app y que se agota en unas 600.
//   - El testigo de la nube (tanda 170, `nube_sombra_v1_<uid>`, por prefijo): dice
//     que esta IndexedDB es la que se igualó con la copia. Todo lo que entra en la
//     copia ya está en esta lista, así que después de limpiar sigue siendo cierto;
//     si se borrara, cada limpieza bajaría la copia entera sin motivo. No va en la
//     frase de abajo: no es algo que el usuario tenga, es una marca de la app.
//
// Si agregás otro camino que borre IndexedDB en masa, usá esta misma lista.

import { DISCO_BASE_PREFIX } from './disco-base.js?v=405';
import { MOSAICO_COLORES_KEY } from './cover-color.js?v=405';
import { LOCAL_HISTORY_PREFIX } from '../history-keys.js?v=405';
import { PREFIJO_ARTISTA as MAPA_ARTISTA_PREFIX, PREFIJO_AREA as MAPA_AREA_PREFIX } from './mapa-paises.js?v=405';
import { PREFIJO_GENEROS, CLAVE_MIGRADO as GENEROS_MIGRADO_KEY } from './generos-artista.js?v=405';
import { PREFIJO_TEMA as BILLBOARD_TEMA_PREFIX } from './billboard-busqueda.js?v=405';
import { PREFIJO_TESTIGO as NUBE_TESTIGO_PREFIX } from './nube-sombra.js?v=405';

export const CONSERVAR_CLAVES = ['all_liked_tracks', 'all_liked_tracks_partial', MOSAICO_COLORES_KEY, GENEROS_MIGRADO_KEY];
export const CONSERVAR_PREFIJOS = [DISCO_BASE_PREFIX, LOCAL_HISTORY_PREFIX, MAPA_ARTISTA_PREFIX, MAPA_AREA_PREFIX, PREFIJO_GENEROS, BILLBOARD_TEMA_PREFIX, NUBE_TESTIGO_PREFIX];

// Lo que se conserva, en castellano de España, para el title del botón y el
// toast de `app.js` (v=301): las dos frases salen de acá y de ningún otro lado.
// ⚠️ Describe las DOS listas de arriba. Si tocás una lista, tocá esta frase en
// el mismo commit (y al revés): si no coinciden, el copy vuelve a mentir, que es
// lo que pasó con el title viejo («Vacía todos los caches locales (likes,
// playlists, tags, historial)»), falso desde v=229.
export const LO_QUE_SE_CONSERVA = 'tus me gusta, la base de discografías, la de colores del mosaico, el historial que importaste, los países que ya buscaste para el mapa, las etiquetas de género que ya buscaste y los temas de Billboard que ya buscaste';
