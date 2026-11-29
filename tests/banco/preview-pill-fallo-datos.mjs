// Los datos INVENTADOS del banco `preview-pill-fallo` (v=381, tanda 144). El repo es público: nada de esto es de nadie.
//
// El molde de `preview-adelantar-datos.mjs`: una playlist de escuchados con un disco, «Disco Fallo Inventado» de «Banda Fallo
// Inventada», 3 pistas, las tres con preview en el iTunes de mentira. La ficha se abre desde la tarjeta de `#listened` y se
// aprietan los ▶ de sus filas.
//
// Sin audio real, el `<audio>` lo dobla el caso (`preview-pill-fallo-caso.html`): su `play()` puede rechazar con un `name` dado,
// disparar `error` (con `audio.error.code` 4) antes o después del rechazo, quedarse pendiente hasta que la madre lo rechace, y
// retener el `playing` hasta que la madre lo suelte.
//
// Lo esperado, escrito ANTES de correr nada:
//   · A1 (rechazo y después `error`) y A2 (`error` y después rechazo): pasados 10 s de reloj, el pill a la vista con
//     `.preview-pill-error` y «no se pudo reproducir — el formato no se puede reproducir o la URL ya no existe», y UN toast.
//     Contra e29048b, el pill escondido.
//   · B: con el `playing` retenido, la fuente dice «cargando…»; al soltarlo, «vía iTunes». Contra e29048b, «vía iTunes» antes.
//   · C: dos ▶ seguidos; el `play()` del primero rechaza con AbortError cuando el segundo ya suena: el pill sigue con el segundo,
//     sin error y sin toast.
//   · D: el contraste de la fuente con «cargando…» y del texto del pill de error, fondo compuesto, ≥ 4,5 en los cuatro presets.
//   · E: a 1366 × 591 y 390 × 844, `scrollWidth <= clientWidth` del pill y de la página, con el pill de error y con «cargando…».
//   · F: 0 peticiones a hosts sin simular.

const id22 = (prefijo, i) => (prefijo + String(i).padStart(3, '0')).padEnd(22, 'x').slice(0, 22);
export const PLAYLIST_ID = id22('playlistFalInv', 1);
export const PLAYLIST_NOMBRE = 'Escuchados de mentira';
export const ARTISTA = 'Banda Fallo Inventada';
const ARTISTA_OBJ = { id: id22('bandaFalInv', 0), name: ARTISTA };

export const DISCO = { id: id22('discoFalInv', 1), name: 'Disco Fallo Inventado', total: 3 };
export const TEMAS = ['Uno Fallo Inventado', 'Dos Fallo Inventado', 'Tres Fallo Inventado'];

/** El tracklist, con la forma de `GET /albums/{id}/tracks`. */
export const TRACKLIST = TEMAS.map((n, i) => ({ id: id22('pistaFalInv', i + 1), name: n, track_number: i + 1 }));

const albumObj = { id: DISCO.id, name: DISCO.name, album_type: 'album', total_tracks: DISCO.total, release_date: '2021-01-01', images: [], artists: [ARTISTA_OBJ] };

// La playlist de escuchados: la primera pista.
export const LISTA = [{
  added_at: '2026-01-01T00:00:00.000Z',
  item: { type: 'track', id: TRACKLIST[0].id, uri: `spotify:track:${TRACKLIST[0].id}`, name: TEMAS[0], duration_ms: 200000, explicit: false, is_playable: true, track_number: 1, artists: [ARTISTA_OBJ], album: albumObj },
}];

/** iTunes de mentira: las tres pistas. */
export function itunesInventado(url) {
  const termino = url.searchParams.get('term') || '';
  const tema = TEMAS.find((t) => termino.includes(t));
  if (!tema || !termino.includes(ARTISTA)) return { results: [] };
  return { resultCount: 1, results: [{ kind: 'song', trackName: tema, artistName: ARTISTA, collectionName: DISCO.name, previewUrl: `/banco/preview-pill-fallo-${encodeURIComponent(tema)}.m4a` }] };
}

export const MOTIVO_4 = 'el formato no se puede reproducir o la URL ya no existe';

// Los cuatro presets, para la puerta D (los nombres de `ui/theme-panel.js`).
export const PRESETS = ['violeta', 'ambar', 'aguamarina', 'papel'];
