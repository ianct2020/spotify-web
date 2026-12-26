// Los datos del banco `otra-persona` (tanda 171). TODO INVENTADO: discos, artistas, pistas, tapas y cuentas.
//
// Doce discos de «Banda Inventada», cuatro temas cada uno, escuchados el mismo día (entran en `listened`). «Disco 01» es el
// más escuchado de 2023, y el del año en el Wrapped. Cuatro (01-04) están entre los me gusta, con tapa; los otros ocho los
// tiene que traer oEmbed, y «Disco 12» no tiene.

const dos = (n) => String(n).padStart(2, '0');
export const TOTAL = 12, CON_LIKE = 4, SIN_TAPA = 12;
export const ARTISTA = 'Banda Inventada';
export const nombre = (d) => `Disco ${dos(d)}`;
export const pista = (d, t) => `pista${dos(d)}${dos(t)}inventada00000`.slice(0, 22);
export const hashDe = (d) => `aaaa${dos(d)}`.padEnd(24, 'b');
export const tapa = (d, pref = 'ab67616d00001e02') => `https://i.scdn.co/image/${pref}${hashDe(d)}`;

export const HISTORIAL = [];
for (let d = 1; d <= TOTAL; d++) for (let v = 0; v < (d === 1 ? 3 : 1); v++) for (let t = 1; t <= 4; t++) {
  HISTORIAL.push({
    ts: `2023-${dos(1 + v)}-${dos(d)}T1${t}:00:00Z`, ms_played: 200000 + (t === 2 ? 5000 : 0), reason_end: 'trackdone', skipped: false,
    spotify_track_uri: `spotify:track:${pista(d, t)}`, master_metadata_track_name: `Tema ${t} del ${d}`,
    master_metadata_album_artist_name: ARTISTA, master_metadata_album_album_name: nombre(d),
  });
}

export const LIKES = Array.from({ length: CON_LIKE }, (_, i) => i + 1).map((d) => ({
  added_at: `2023-06-${dos(d)}T00:00:00Z`,
  track: {
    id: pista(d, 1), uri: `spotify:track:${pista(d, 1)}`, name: `Tema 1 del ${d}`, popularity: 0, duration_ms: 200000, explicit: false,
    is_playable: true, track_number: 1, artists: [{ id: '0aAaAaAaAaAaAaAaAaAaAa', name: ARTISTA }],
    album: { id: `disco${dos(d)}inventado0000000`.slice(0, 22), name: nombre(d), release_date: '2001-01-01', album_type: 'album', total_tracks: 9, images: [{ url: tapa(d), width: 300, height: 300 }, { url: tapa(d, 'ab67616d00004851'), width: 64, height: 64 }] },
  },
}));

export const LISTA_W3 = { id: 'listaW3inventada000000', name: 'w three' };
