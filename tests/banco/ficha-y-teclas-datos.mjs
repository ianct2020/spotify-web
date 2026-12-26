// Los datos INVENTADOS del banco `ficha-y-teclas` (v=403, tanda 169). El repo es público: nada de esto es de nadie.
//
// Una playlist de escuchados con un disco de N pistas (30 o 10, por `?n=`), todas con preview en el iTunes de mentira. En la
// caché de me gusta hay una sola: la 2. La Spotify simulada recuerda lo que se agrega, así la relectura lo trae.

const id22 = (prefijo, i) => (prefijo + String(i).padStart(3, '0')).padEnd(22, 'x').slice(0, 22);
export const PLAYLIST_ID = id22('playlistFicInv', 1);
export const PLAYLIST_NOMBRE = 'Escuchados de mentira';
export const ARTISTA = 'Banda Ficha Inventada';
const ARTISTA_OBJ = { id: id22('bandaFicInv', 0), name: ARTISTA };
export const DISCO = { id: id22('discoFicInv', 1), name: 'Disco Ficha Inventado' };

export const tracklist = (n) => Array.from({ length: n }, (_, i) => ({ id: id22('pistaFicInv', i + 1), name: `Pista inventada número ${i + 1}`, track_number: i + 1 }));

/** La pista entera, con su álbum: la forma de `GET /me/tracks`. */
export const entera = (t, n) => ({
  type: 'track', id: t.id, uri: `spotify:track:${t.id}`, name: t.name, duration_ms: 200000, explicit: false, is_playable: true, track_number: t.track_number,
  artists: [ARTISTA_OBJ], album: { id: DISCO.id, name: DISCO.name, album_type: 'album', total_tracks: n, release_date: '2021-01-01', images: [], artists: [ARTISTA_OBJ] },
});

/** iTunes de mentira: cualquier pista del disco. */
export function itunesInventado(url) {
  const tema = (url.searchParams.get('term') || '').match(/Pista inventada número \d+/)?.[0];
  if (!tema) return { results: [] };
  return { resultCount: 1, results: [{ kind: 'song', trackName: tema, artistName: ARTISTA, collectionName: DISCO.name, previewUrl: `/banco/ficha-${encodeURIComponent(tema)}.m4a` }] };
}

/** Un historial de 60 días de 2026 para `#calendario`, con la forma del pipeline. */
export function historialInventado() {
  const min = Array.from({ length: 60 }, (_, i) => 30 + i);
  const suma = min.reduce((a, b) => a + b, 0);
  return {
    version: 4, generated_at: '2026-10-10T00:00:00Z',
    totals: { plays_valid: 1000, plays_raw: 2000, min: suma, days_active: 60, longest_streak: 60, unique_artists: 5, unique_albums: 6, unique_tracks: 7, skip_pct: 24.5, first_play: '2026-01-01T00:00:10Z', last_play: '2026-03-01T00:00:10Z' },
    years: [{ year: 2026, min: suma, plays: 420, days_active: 60, longest_streak: 60, skip_pct: 24.5, first_play: '2026-01-01T00:00:10Z', last_play: '2026-03-01T00:00:10Z', peak_day: { date: '2026-03-01', min: 89 }, peak_month: { month: 2, min: 900 }, discovery: null, days: { from: '2026-01-01', min }, top_artists: [], top_albums: [], top_tracks: [] }],
    monthly: [], heatmap: [], top_artists_all_time: [], top_albums_all_time: [], top_tracks_all_time: [],
  };
}
