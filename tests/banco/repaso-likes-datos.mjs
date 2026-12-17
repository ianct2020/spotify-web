// Datos del banco `repaso-likes` (tanda 153, v=389). TODO INVENTADO: el repo es público.
//
// Un usuario inventado con tres playlists propias («Otra», «w five», «Más») y una AJENA (otro dueño: no tiene que salir en el selector).
// «w five» tiene 12 items: 7 pistas con like, 3 sin like (de una de ellas hay un like de OTRA edición en la caché sembrada), 1 archivo
// local y 1 episodio. Sin tapas (ninguna petición a un CDN).

export const UID = 'T153inventadaUsuario01';
const lista = (n, name, owner = UID) => ({ id: `T153inventadaLista${String(n).padStart(4, '0')}`, name, owner: { id: owner }, snapshot_id: `t153s${n}` });
export const OTRA = lista(1, 'Otra');
export const WFIVE = lista(2, 'w five');
export const MAS = lista(3, 'Más');
export const AJENA = lista(4, 'w five ajena', 'T153inventadaAjeno0001');
export const PLAYLISTS = [OTRA, AJENA, MAS, WFIVE];   // el orden de Spotify; la vista las ordena por nombre

const ARTISTA = { id: 'T153inventadaArtista01', name: 'Artista t153inventada' };
const id = (n) => `T153inventadaPista${String(n).padStart(4, '0')}`;
const pista = (n, name, album = `Disco t153inventada ${n}`) => ({
  id: id(n), uri: `spotify:track:${id(n)}`, type: 'track', name, duration_ms: 200000, track_number: 1, is_local: false,
  artists: [ARTISTA], album: { id: `T153inventadaDisco${String(n).padStart(4, '0')}`, name: album, release_date: '2022-01-01', album_type: 'album', total_tracks: 10, images: [] },
});

export const CON_LIKE = [1, 2, 3, 4, 5, 6, 7].map((n) => pista(n, `Tema con like t153inventada ${n}`));
export const SIN_LIKE = [pista(8, 'Tema sin like t153inventada ocho'), pista(9, 'Tema sin like t153inventada nueve'), pista(10, 'Tema de otra edicion t153inventada')];
export const OTRA_EDICION = SIN_LIKE[2];
// El like de la otra edición: la misma canción remasterizada, en otro disco y con otro id.
export const LIKE_OTRA_EDICION = { ...pista(11, 'Tema de otra edicion t153inventada - Remastered 2011', 'Disco remasterizado t153inventada') };
const LOCAL = { id: null, uri: 'spotify:local:Artista:Disco:Local+t153inventada:200', type: 'track', is_local: true, name: 'Local t153inventada', artists: [{ name: 'Artista local' }], album: { name: 'Disco local', images: [] } };
const EPISODIO = { id: id(12), uri: `spotify:episode:${id(12)}`, type: 'episode', name: 'Episodio t153inventada', is_local: false, images: [] };

// Intercalados, como en una playlist de verdad.
export const ITEMS_WFIVE = [CON_LIKE[0], SIN_LIKE[0], CON_LIKE[1], LOCAL, CON_LIKE[2], CON_LIKE[3], SIN_LIKE[1], EPISODIO, CON_LIKE[4], CON_LIKE[5], SIN_LIKE[2], CON_LIKE[6]]
  .map((item) => ({ added_at: '2026-01-01T00:00:00Z', item }));

// La caché de me gusta sembrada: las 7 con like y el like de otra edición.
export const LIKES = [...CON_LIKE, LIKE_OTRA_EDICION].map((track) => ({ added_at: '2026-01-02T00:00:00Z', track }));

const uri = (t) => `spotify:track:${t.id}`;
const contains = (ts) => `GET /me/library/contains?uris=${encodeURIComponent(ts.map(uri).join(','))}`;
const REPASABLES = ITEMS_WFIVE.map((x) => x.item).filter((t) => t.type === 'track' && !t.is_local);

export const ESPERADO = {
  opciones: ['Más', 'Otra', 'w five'],
  elegida: WFIVE.id,
  cabeceraB: 'A 3 de las 10 canciones de «w five» les falta el like.',
  saltadasB: 'No se repasaron 2: 1 archivo local y 1 episodio, que no se pueden marcar con like desde aquí.',
  repasar: [`GET /playlists/${WFIVE.id}?fields=snapshot_id`, `GET /playlists/${WFIVE.id}/items?limit=100&offset=0`, contains(REPASABLES)],
  marcadas: [SIN_LIKE[0].id, SIN_LIKE[1].id],
  confirmar: [`PUT /me/library?uris=${[SIN_LIKE[0], SIN_LIKE[1]].map((t) => encodeURIComponent(uri(t))).join(',')}`, contains([SIN_LIKE[0], SIN_LIKE[1]])],
  cabeceraC: 'A 1 de las 10 canciones de «w five» le falta el like.',
};
