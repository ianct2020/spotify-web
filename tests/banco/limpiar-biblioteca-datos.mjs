// Los datos INVENTADOS del banco `limpiar-biblioteca` (tanda 162). El repo es público: nada de esto es de nadie.
//
//   · 95 discos corrientes, escuchados, guardados y con me gusta: van marcados.
//   · `ESPECIALES`: uno por regla, con lo que TIENE que decir la pantalla escrito a mano (`marcado`, `likes`, `motivo`).
//   · 20 guardados que no están en los escuchados: no aparecen, y son los de «📚 Por escuchar».
//   · 5 escuchados que no están guardados.
// Con los 2 especiales marcados son 97: tres lotes (40, 40, 17). Guardados: 95 + 8 + 20 = 123 (3 páginas); escuchados: 95 + 8 + 5 = 108 (2).

export const id22 = (prefijo, i) => (prefijo + String(i).padStart(3, '0')).padEnd(22, 'x');
export const PLAYLIST_ID = id22('playlistInventada', 162);
export const CORRIENTES = 95, PENDIENTES = 20, SOLO_ESCUCHADOS = 5;
export const idCorriente = (i) => id22('corriente', i);
export const idPendiente = (i) => id22('pendiente', i);

const COSAS = ['Faro', 'Tranvía', 'Invierno', 'Relámpago', 'Molino', 'Espejo', 'Andén'], CUALES = ['de Papel', 'sin Nombre', 'del Sur', 'en Llamas', 'Prestado'];
const nombreCorriente = (i) => `${COSAS[i % 7]} ${CUALES[i % 5]}${i >= 35 ? ` ${Math.floor(i / 35) + 1}` : ''}`;
const BANDAS = ['Los Inventados', 'Trío Ficticio', 'Orquesta de Mentira', 'La Banda Que No Existe'];
const tapa = (i) => [{ url: `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="hsl(${(i * 47) % 360} 45% 42%)"/><circle cx="32" cy="32" r="${10 + (i % 5) * 3}" fill="hsl(${(i * 47 + 150) % 360} 55% 62%)"/></svg>`)}`, width: 640, height: 640 }];
const album = (id, name, artista, fecha, n, extra = {}) => ({ type: 'album', id, name, album_type: 'album', total_tracks: 12, release_date: fecha, images: tapa(n), artists: [{ id: id22('banda', n % 4), name: artista }], ...extra });
const temasDe = (al) => Array.from({ length: al.total_tracks }, (_, k) => ({ id: `${al.id.slice(0, 18)}t${String(k).padStart(3, '0')}`, uri: `spotify:track:${al.id.slice(0, 18)}t${String(k).padStart(3, '0')}`, name: `Tema ${k + 1} de ${al.name}`, track_number: k + 1, duration_ms: 200000, artists: al.artists }));
const like = (al, k) => ({ added_at: '2026-01-01T00:00:00Z', track: { ...temasDe(al)[k], album: al } });
const escucha = (al, i) => ({ added_at: new Date(Date.UTC(2026, 0, 1, i)).toISOString(), item: { type: 'track', is_playable: true, explicit: false, ...temasDe(al)[0], album: al } });
const guarda = (al, i) => ({ added_at: new Date(Date.UTC(2025, 0, 1, i)).toISOString(), album: { ...al, tracks: { items: temasDe(al), total: al.total_tracks } } });

const B = 'Cuarteto Especial Inventado';
const esp = (id, name, fecha, extra) => album(id22(id, 0), name, B, fecha, id.length * 7, extra);
// `g`, el guardado; `r`, el de la playlist de escuchados; `l`, los me gusta. Lo demás, lo que se tiene que ver.
export const ESPECIALES = [
  { que: 'el mismo nombre y año, con otro id', g: esp('mismoG', 'Costa Nublada', '2011-03-04'), r: esp('mismoR', 'Costa Nublada', '2011'), l: [0, 1, 2], marcado: true, likes: '♥ 3 de 12', motivo: '' },
  { que: 'un single', g: esp('unico', 'Farol Suelto', '2019-01-01', { album_type: 'single', total_tracks: 1 }), l: [0], marcado: true, likes: '♥ 1 de 1', motivo: '' },
  { que: 'otro año', g: esp('anioG', 'Mareas', '2020-01-01'), r: esp('anioR', 'Mareas', '2010-01-01'), l: [0, 1], marcado: false, likes: '♥ 2 de 12', motivo: 'En tus escuchados está otra edición: «Mareas» (2010).' },
  { que: 'acústico', g: esp('acusG', 'Puente Viejo (Acoustic)', '2015-01-01'), r: esp('acusR', 'Puente Viejo', '2015-01-01'), l: [4], marcado: false, likes: '♥ 1 de 12', motivo: 'En tus escuchados está otra edición: «Puente Viejo» (2015).' },
  { que: 'el single del mismo nombre y año', g: esp('sinDisco', 'Cometa', '2018-06-01'), r: esp('sinSingle', 'Cometa', '2018-02-01', { album_type: 'single', total_tracks: 1 }), l: [0], marcado: false, likes: '♥ 1 de 12', motivo: 'En tus escuchados está otra edición: «Cometa» (2018).' },
  { que: 'me gusta solo en otra edición', g: esp('otraEd', 'Hierba Alta', '2012-01-01'), l: [], lOtra: esp('otraEdLux', 'Hierba Alta (Deluxe Edition)', '2013-01-01', { total_tracks: 20 }), marcado: false, likes: '♥ 0 de 12', motivo: 'Las canciones que te gustan son de otra edición.' },
  { que: 'ningún me gusta', g: esp('ninguno', 'Reloj <b>Parado</b>', '2008-01-01'), l: [], marcado: false, likes: '♥ 0 de 12', motivo: 'Sin ningún me gusta.' },
  { que: 'ningún me gusta y sin total', g: esp('sinTotal', 'Andamio', '2009-01-01'), l: [], sinTotal: true, marcado: false, likes: '♥ 0', motivo: 'Sin ningún me gusta.' },
];

const corrientes = Array.from({ length: CORRIENTES }, (_, i) => album(idCorriente(i), nombreCorriente(i), BANDAS[i % 4], `${1990 + (i % 30)}-05-01`, i));
const pendientes = Array.from({ length: PENDIENTES }, (_, i) => album(idPendiente(i), `Pendiente Inventado ${i}`, 'Banda Pendiente Inventada', '2021-01-01', i));
const soloEscuchados = Array.from({ length: SOLO_ESCUCHADOS }, (_, i) => album(id22('soloEscuchado', i), `Escuchado Inventado ${i}`, 'Banda Oída Inventada', '1999-01-01', i));
const especialGuardado = (e, i) => { const x = guarda(e.g, 200 + i); if (e.sinTotal) { delete x.album.total_tracks; delete x.album.tracks; } return x; };

export const GUARDADOS = [...ESPECIALES.map(especialGuardado), ...corrientes.map(guarda), ...pendientes.map((a, i) => guarda(a, 300 + i))];
export const ESCUCHADOS = [...ESPECIALES.map((e) => e.r || e.g), ...corrientes, ...soloEscuchados].map(escucha);
export const LIKES = [
  ...corrientes.flatMap((a, i) => Array.from({ length: 1 + (i % 5) }, (_, k) => like(a, k))),
  ...ESPECIALES.flatMap((e) => [...e.l.map((k) => like(e.g, k)), ...(e.lOtra ? [like(e.lOtra, 15)] : [])]),
];
export const MARCADOS = [...corrientes.map((a) => a.id), ...ESPECIALES.filter((e) => e.marcado).map((e) => e.g.id)];
export const LIKES_CORRIENTE = (i) => `♥ ${1 + (i % 5)} de 12`;

/** La Spotify simulada. `mundo.dentro` es la biblioteca: el DELETE la vacía de verdad y el PUT la llena. Lo que falla se le pide a `mundo`. */
export function crearSpotify(sim, mundo) {
  mundo.dentro = new Set(GUARDADOS.map((g) => g.album.id));
  Object.assign(mundo, { borrados: 0, preguntas: 0, fallaBorrado: 0, fallaPregunta: 0, terco: null, albumes: 'ok', playlist: 'ok', retener: null, alBorrar: () => {} });
  const orden = new Map(GUARDADOS.map((g, i) => [g.album.id, i]));
  const uris = (url) => (url.searchParams.get('uris') || '').split(',');
  const pagina = (todos, url) => {
    const lim = +(url.searchParams.get('limit') || 20), off = +(url.searchParams.get('offset') || 0);
    const sig = new URL(url.href); sig.searchParams.set('offset', off + lim);
    return { items: todos.slice(off, off + lim), limit: lim, offset: off, total: todos.length, next: off + lim < todos.length ? sig.href : null };
  };
  sim.ruta('GET', /^\/me\/albums\?/, ({ url }) => {
    if (mundo.albumes === 'cae') return sim.sinSimular(403);
    if (mundo.albumes === 'rota') return { items: [{ added_at: '', album: {} }], next: null };
    return pagina([...mundo.dentro].sort((a, b) => orden.get(a) - orden.get(b)).map((id) => GUARDADOS[orden.get(id)]), url);
  });
  sim.ruta('GET', new RegExp(`^/playlists/${PLAYLIST_ID}\\?`), () => (mundo.playlist === 'cae' ? sim.sinSimular(403) : { snapshot_id: `snap-${mundo.playlist}` }));
  sim.ruta('GET', new RegExp(`^/playlists/${PLAYLIST_ID}/items`), ({ url }) => (mundo.playlist === 'cae' ? sim.sinSimular(403) : pagina(mundo.playlist === 'vacia' ? [] : ESCUCHADOS, url)));
  sim.ruta('DELETE', /^\/me\/library\?uris=/, async ({ url }) => {
    mundo.borrados++;
    mundo.alBorrar();
    if (mundo.retener && mundo.borrados === mundo.retener.en) await mundo.retener.promesa;
    if (mundo.borrados === mundo.fallaBorrado) return sim.sinSimular(403);
    for (const u of uris(url)) mundo.dentro.delete(u.replace('spotify:album:', ''));
    return {};
  });
  sim.ruta('PUT', /^\/me\/library\?uris=/, ({ url }) => { for (const u of uris(url)) mundo.dentro.add(u.replace('spotify:album:', '')); return {}; });
  sim.ruta('GET', /^\/me\/library\/contains\?uris=/, ({ url }) => {
    mundo.preguntas++;
    if (mundo.preguntas === mundo.fallaPregunta) return sim.sinSimular(403);
    return uris(url).map((u) => { const id = u.replace('spotify:album:', ''); return mundo.dentro.has(id) || id === mundo.terco; });
  });
}
