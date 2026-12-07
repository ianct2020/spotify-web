// Datos del banco `wthree-me-gusta` (tanda 149, v=385). TODO INVENTADO: el repo es público.
//
// Una playlist «w three» inventada con dos discos inventados. Del disco 1 están en la playlist (picks) y en tus me gusta las pistas 1.1,
// 1.2 y 1.3; su tracklist (`GET /albums/<id>/tracks`) trae además la 1.4, que NO está en tus me gusta: es la que el modal tiene que
// ofrecer para añadir. Del disco 2 hay una pista, likeada. Sin tapas (ninguna petición a un CDN).

export const PLAYLIST_ID = 't149inventadaplwthree0';
export const PLAYLIST_NOMBRE = 'w three t149inventada';
export const ARTISTA = 'Artista t149inventada';

const disco = (n) => ({ id: `t149inventadaalb0000${String(n).padStart(2, '0')}`, name: `Disco t149inventada ${n}`, artist: ARTISTA });
export const DISCO_1 = disco(1);
export const DISCO_2 = disco(2);

const pista = (d, k) => ({ id: `t149inventada${String(d.id.slice(-2) * 10 + k).padStart(9, '0')}`, name: `Tema t149inventada ${d.id.slice(-1)}.${k}`, track_number: k, d });
export const PISTAS_PLAYLIST = [pista(DISCO_1, 1), pista(DISCO_1, 2), pista(DISCO_1, 3), pista(DISCO_2, 1)];
export const SIN_LIKE = pista(DISCO_1, 4);   // la que se añade
export const TRACKLIST_1 = [pista(DISCO_1, 1), pista(DISCO_1, 2), pista(DISCO_1, 3), SIN_LIKE];

const objetoPista = (p) => ({
  id: p.id, uri: `spotify:track:${p.id}`, type: 'track', name: p.name, duration_ms: 200000, track_number: p.track_number,
  artists: [{ id: 't149inventadaart000001', name: ARTISTA }],
  album: { id: p.d.id, name: p.d.name, release_date: '2022-01-01', album_type: 'album', total_tracks: 4, images: [] },
});
export const itemPlaylist = (p) => ({ added_at: '2026-01-01T00:00:00Z', item: objetoPista(p) });
export const LIKES = PISTAS_PLAYLIST.map((p) => ({ added_at: '2026-01-02T00:00:00Z', track: objetoPista(p) }));
// Lo que contesta `/albums/<id>/tracks` (pistas simplificadas: sin `album`).
export const tracklistDe = (id) => (id === DISCO_1.id ? TRACKLIST_1 : id === DISCO_2.id ? [pista(DISCO_2, 1)] : [])
  .map((p) => ({ id: p.id, uri: `spotify:track:${p.id}`, name: p.name, track_number: p.track_number, duration_ms: 200000, disc_number: 1, artists: [{ id: 't149inventadaart000001', name: ARTISTA }] }));

export const ESPERADO = {
  // Abrir `#wthree` (la caché de items vacía, el historial sembrado): medido en v=385 y en 6d453c2 con `?medir=1`, igual.
  abrirVista: ['GET /me', `GET /playlists/${PLAYLIST_ID}?fields=snapshot_id`, `GET /playlists/${PLAYLIST_ID}/items?limit=100&offset=0`, 'GET /me/playlists?limit=50&offset=0'],
  // Abrir el modal del disco 1 pide el tracklist y nada más (en 6d453c2 y en v=385: medido con `?medir=1` en las dos).
  abrirModal: [`GET /albums/${DISCO_1.id}/tracks?limit=50`],
  filas: TRACKLIST_1.length,
  // Confirmar: un PUT con esa uri y nada más a Spotify.
  confirmar: [`PUT /me/library?uris=${encodeURIComponent(`spotify:track:${SIN_LIKE.id}`)}`],
  metaAntes: '4 pistas · 3 en w-three · ♥ 3 en me gusta',
  metaDespues: '4 pistas · 3 en w-three · ♥ 4 en me gusta',
};
