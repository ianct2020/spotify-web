// Los datos INVENTADOS del banco `listened-biblioteca` (v=363, tanda 122). El repo es público: nada de esto es de nadie.
//
//   · La playlist «listened albums»: 30 discos, una pista cada uno. Los pares los firma «Banda Par Inventada» y los impares, «Banda Impar Inventada».
//   · La biblioteca: 120 guardados, o sea 3 páginas de `GET /me/albums?limit=50`. 10 de ellos son de la lista: del 0 al 8 con su mismo id
//     y el 9 como OTRA EDICIÓN (el mismo disco con otro id: por id no cuenta). Los otros 110 no están en la lista.

const id22 = (prefijo, i) => (prefijo + String(i).padStart(3, '0')).padEnd(22, 'x');
export const PLAYLIST_ID = id22('playlistInventada', 1);
export const PLAYLIST_NOMBRE = 'Discos de mentira';
export const OTRA_EDICION = 9;

export const idDeLista = (i) => id22('discoLista', i);
export const nombreDeLista = (i) => `Disco Inventado ${String(i).padStart(2, '0')}`;
export const artistaDeLista = (i) => (i % 2 ? 'Banda Impar Inventada' : 'Banda Par Inventada');

export const LISTA = Array.from({ length: 30 }, (_, i) => ({
  added_at: new Date(Date.UTC(2026, 0, 1 + i)).toISOString(),
  item: {
    type: 'track', id: id22('pistaLista', i), uri: `spotify:track:${id22('pistaLista', i)}`, name: `Tema Inventado ${i}`,
    duration_ms: 200000, explicit: false, is_playable: true, track_number: 1,
    artists: [{ id: id22('bandaLista', i % 2), name: artistaDeLista(i) }],
    album: {
      id: idDeLista(i), name: nombreDeLista(i), album_type: 'album', total_tracks: 10, release_date: `20${String(i % 20).padStart(2, '0')}-01-01`,
      images: [], artists: [{ id: id22('bandaLista', i % 2), name: artistaDeLista(i) }],
    },
  },
}));

const guardado = (id, name) => ({ added_at: '2026-01-01T00:00:00Z', album: { id, name, album_type: 'album', total_tracks: 10, images: [], artists: [{ id: id22('bandaGuardada', 0), name: 'Banda Guardada Inventada' }] } });
// (tanda 129) Dos más para «📚 Por escuchar», que el chip no ve (el chip cruza por id):
//   · POR_CLAVE: otro id, pero el mismo nombre y el mismo artista que el disco 10 de la lista → para «Por escuchar» ya está registrado;
//   · CON_PISTA: un ajeno que trae `tracks.items` como lo trae `/me/albums`, para la fuente (b) de la pista representativa.
// Quedan 122 guardados (3 páginas). Pendientes para «Por escuchar»: 122 − 9 (por id) − 1 (por clave) = 112; la otra edición (9) va con
// otro artista («Banda Guardada Inventada»), así que no cruza ni por id ni por clave y sí está pendiente.
export const POR_CLAVE = id22('discoPorClave', 10);
export const CON_PISTA = id22('discoConPista', 0);
export const PISTA_GUARDADA = `spotify:track:${id22('pistaGuardada', 0)}`;
const guardadoDe = (id, name, artista, added_at, extra = {}) => ({ added_at, album: { id, name, album_type: 'album', total_tracks: 10, images: [], artists: [{ id: id22('bandaLista', 0), name: artista }], ...extra } });
export const BIBLIOTECA = [
  ...Array.from({ length: 9 }, (_, i) => guardado(idDeLista(i), nombreDeLista(i))),
  guardado(id22('discoOtraEdicion', OTRA_EDICION), `${nombreDeLista(OTRA_EDICION)} (Deluxe Edition)`),
  ...Array.from({ length: 110 }, (_, i) => guardado(id22('discoAjeno', i), `Disco Ajeno Inventado ${i}`)),
  guardadoDe(POR_CLAVE, nombreDeLista(10), artistaDeLista(10), '2026-02-01T00:00:00Z'),
  guardadoDe(CON_PISTA, 'Disco Con Pista Inventado', 'Banda Con Pista Inventada', '2026-03-01T00:00:00Z', { tracks: { items: [{ uri: PISTA_GUARDADA, name: 'Tema Guardado Inventado' }] } }),
];
// (tanda 140) La caché de me gusta del caso L (`?likes=llenos`): las mismas pistas de los discos 0, 1 y 2 de la lista, como las trae
// `/me/tracks` (`{ added_at, track }`). Los casos A–K no la siembran: corren con la caché de me gusta VACÍA, como hasta la 139.
export const LIKES_L = LISTA.slice(0, 3).map((x) => ({ added_at: x.added_at, track: x.item }));

/** Los ids que «Por escuchar» tiene que listar, del guardado más nuevo al más viejo (a igual `added_at`, el orden de la biblioteca). */
export const PENDIENTES_ESPERADOS = (() => {
  const fuera = new Set([...Array.from({ length: 9 }, (_, i) => idDeLista(i)), POR_CLAVE]);
  return BIBLIOTECA.filter((g) => !fuera.has(g.album.id))
    .map((g, i) => ({ id: g.album.id, t: Date.parse(g.added_at), i }))
    .sort((a, b) => b.t - a.t || a.i - b.i).map((x) => x.id);
})();

/** Una página de `GET /me/albums`, con el `next` absoluto de la API de verdad. */
export function paginaDeBiblioteca(url) {
  const limit = +(url.searchParams.get('limit') || 20), offset = +(url.searchParams.get('offset') || 0);
  const items = BIBLIOTECA.slice(offset, offset + limit);
  const siguiente = offset + limit;
  return { items, limit, offset, total: BIBLIOTECA.length, next: siguiente < BIBLIOTECA.length ? `https://api.spotify.com/v1/me/albums?offset=${siguiente}&limit=${limit}` : null };
}

// ── (tanda 139) El caso K: «📚 Por escuchar» a pantalla completa ─────────────
//
// OTRA biblioteca, de 40 guardados que no están en la lista (los 40 pendientes), solo para los marcos `?biblio=k`. Una página.
//   · `release_date` en las tres formas (AAAA, AAAA-MM, AAAA-MM-DD) y 3 sin fecha: dos vacíos y un «0000» (los álbumes sin metadatos).
//   · `added_at` distintos salvo DOS pares repetidos (11 = 10, 31 = 30), y la biblioteca NO viene ordenada por fecha.
//   · 3 sin tapa (el «♪»); las demás, un SVG en `data:` (ninguna tapa sale a la red, ni al CDN).
//   · «buscable» está en exactamente 3: en un nombre (5), como segundo artista (12) y como único artista (27).
//   · Cada uno trae su pista en `tracks.items` (la fuente (b) de «Ya lo escuché»: 0 GET de tracklist).
export const K_TOTAL = 40;
export const K_BUSCABLE = 'buscable';
export const K_SIN_TAPA = [3, 18, 33];
export const idDeK = (i) => id22('discoK', i);
export const pistaDeK = (i) => `spotify:track:${id22('pistaK', i)}`;
const dos = (n) => String(n).padStart(2, '0');
const fechaDeK = (i) => {
  if (i === 7 || i === 22) return '';
  if (i === 35) return '0000';
  if (i % 3 === 0) return `${1990 + (i % 23)}`;
  if (i % 3 === 1) return `${1990 + (i % 19)}-${dos(1 + (i % 12))}`;
  return `${1990 + (i % 17)}-${dos(1 + (i % 12))}-${dos(1 + (i % 28))}`;
};
const guardadoK = (i) => {
  const dia = (i === 11 ? 10 : i === 31 ? 30 : i) * 17 % 40;   // revuelto (17 y 40 son coprimos), con los dos pares repetidos
  const artistas = i === 12 ? ['Banda Kappa Inventada', 'Trío Buscable Inventado'] : i === 27 ? ['Trío Buscable Inventado'] : [i % 3 === 0 ? 'Banda Kappa Inventada' : 'Grupo Ka Inventado'];
  const color = `hsl(${(i * 37) % 360} 45% 40%)`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${color}"/></svg>`;
  return {
    added_at: new Date(Date.UTC(2025, 0, 1 + dia * 5, 10)).toISOString(),
    album: {
      id: idDeK(i), name: i === 5 ? 'Buscable de Noche Inventado' : `Disco K ${dos(i)} Inventado`, album_type: 'album', total_tracks: 10,
      release_date: fechaDeK(i),
      images: K_SIN_TAPA.includes(i) ? [] : [{ url: `data:image/svg+xml,${encodeURIComponent(svg)}`, width: 640, height: 640 }],
      artists: artistas.map((name, j) => ({ id: id22(`bandaK${j}`, i), name })),
      tracks: { items: [{ uri: pistaDeK(i), name: `Tema K ${i} Inventado` }] },
    },
  };
};
export const BIBLIOTECA_K = Array.from({ length: K_TOTAL }, (_, i) => guardadoK(i));
export function paginaDeBibliotecaK(url) {
  const limit = +(url.searchParams.get('limit') || 20), offset = +(url.searchParams.get('offset') || 0);
  const items = BIBLIOTECA_K.slice(offset, offset + limit);
  const siguiente = offset + limit;
  return { items, limit, offset, total: BIBLIOTECA_K.length, next: siguiente < BIBLIOTECA_K.length ? `https://api.spotify.com/v1/me/albums?offset=${siguiente}&limit=${limit}` : null };
}

// ── (tanda 150) El caso M: los chips de tipo de «📚 Por escuchar» ──────────────
//
// OTRA biblioteca de 40 guardados que no están en la lista (los 40 pendientes), solo para los marcos `?biblio=m`. Una página.
// 🔴 Cada álbum lleva `type: 'album'`, como lo manda `/me/albums` (es el tipo de OBJETO, también en un single): si la app le pasara el
// álbum entero a `releaseKind()`, todo saldría «álbum» y el caso M daría rojo.
//   · Por `i % 10`: 0 → recopilatorio de 15 (álbum); 1, 2, 3 → `album` de 9 a 13 (álbum); 4, 5 → `single` de 4 a 7 (EP);
//     6, 7, 8, 9 → `single` de 1 a 3 (single). El 39 es un `single` SIN `total_tracks` (cuenta como single).
//     Total: 16 álbumes (4 recopilatorios), 8 EPs y 16 singles.
//   · «brillo» está en el nombre de 4: dos EPs (4 y 15), un single (6) y un álbum (21).
//   · Tapas en `data:` (ninguna sale a la red), salvo 2 sin tapa (8 y 27). Cada uno trae su pista en `tracks.items`.
// `TIPO_ESPERADO_M` es la TABLA, escrita por la posición (no calculada desde los campos ni con la regla de la app): la usan la madre
// del banco para contar por su lado.
export const M_TOTAL = 40;
export const M_BUSCABLE = 'brillo';
export const M_CON_BRILLO = [4, 15, 6, 21];
export const M_SIN_TAPA = [8, 27];
export const idDeM = (i) => id22('discoM', i);
export const pistaDeM = (i) => `spotify:track:${id22('pistaM', i)}`;
export const TIPO_ESPERADO_M = Array.from({ length: M_TOTAL }, (_, i) => {
  if (i === 39) return 'single';
  const r = i % 10;
  return r <= 3 ? 'album' : r <= 5 ? 'ep' : 'single';
});
const guardadoM = (i) => {
  const r = i % 10;
  const album_type = r === 0 ? 'compilation' : r <= 3 ? 'album' : 'single';
  const total = r === 0 ? 15 : r <= 3 ? 8 + r + (i % 3) : r <= 5 ? 4 + (i % 4) : 1 + (i % 3);
  const color = `hsl(${(i * 53) % 360} 40% 38%)`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="${color}"/></svg>`;
  const album = {
    type: 'album', id: idDeM(i), name: M_CON_BRILLO.includes(i) ? `Brillo ${dos(i)} Inventado` : `Disco M ${dos(i)} Inventado`, album_type,
    release_date: `${1995 + ((i * 7) % 30)}-${dos(1 + (i % 12))}-${dos(1 + (i % 27))}`,
    images: M_SIN_TAPA.includes(i) ? [] : [{ url: `data:image/svg+xml,${encodeURIComponent(svg)}`, width: 640, height: 640 }],
    artists: [{ id: id22('bandaM', i % 4), name: `Banda Eme ${i % 4} Inventada` }],
    tracks: { items: [{ uri: pistaDeM(i), name: `Tema M ${i} Inventado` }] },
  };
  if (i !== 39) album.total_tracks = total;
  // `added_at` distintos y la biblioteca NO viene ordenada por fecha (13 y 40 son coprimos).
  return { added_at: new Date(Date.UTC(2025, 2, 1 + ((i * 13) % 40) * 3, 9)).toISOString(), album };
};
export const BIBLIOTECA_M = Array.from({ length: M_TOTAL }, (_, i) => guardadoM(i));
export function paginaDeBibliotecaM(url) {
  const limit = +(url.searchParams.get('limit') || 20), offset = +(url.searchParams.get('offset') || 0);
  const items = BIBLIOTECA_M.slice(offset, offset + limit);
  const siguiente = offset + limit;
  return { items, limit, offset, total: BIBLIOTECA_M.length, next: siguiente < BIBLIOTECA_M.length ? `https://api.spotify.com/v1/me/albums?offset=${siguiente}&limit=${limit}` : null };
}
