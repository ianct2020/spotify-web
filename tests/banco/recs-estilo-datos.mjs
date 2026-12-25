// Los datos de mentira del banco `recs-estilo.html` (v=369, tanda 132).
//
// 🔴 TODO INVENTADO: el usuario, los artistas, las etiquetas, los temas y los me gusta. El
// repo es público y ningún dato de escucha de nadie entra acá. Lo que tiene que dar cada cosa está
// escrito a mano al lado y `ESPERADO` lo junta: el banco compara la pantalla contra esta cuenta, no
// contra la del código que prueba.

export const UID = 'bancot132usuarioinventado';

import { crearCatalogo } from '/banco/deezer-simulado.mjs';
import { artistaMB, leerPedido, cuerpoMB } from '/banco/musicbrainz-simulado.mjs';

// T167 (v=399): los tres más escuchados salen de Spotify (`/me/top/artists`) y sus parecidos, de Deezer, en este orden (los
// números eran el `match` de Last.fm: ya no cuentan). `Ya Me Gusta` está en los me gusta (por `artists[0]`), así que no se recomienda.
export const TOP = ['Fuente Uno', 'Fuente Dos', 'Fuente Tres'];
export const SIMILARES = {
  'Fuente Uno': [['Ya Me Gusta', 0.95], ['Niebla Alta', 0.9], ['Doble Bruma', 0.85], ['Bruma Corta', 0.8], ['Cumbia Lenta', 0.7], ['Vals Aparte', 0.6],
    ['Voz Sin Genero', 0.5], ['Nadie Conocido', 0.4], ['Nombre Cambiado', 0.3], ['Cuota Llena', 0.2], ['Caido Cinco', 0.15], ['Niebla Guardada', 0.1]],
  'Fuente Dos': [['Niebla Alta', 0.9], ['Doble Bruma', 0.9], ['Bruma Corta', 0.5]],
  'Fuente Tres': [['Niebla Alta', 0.5]],
};
// El orden de `recommendations` (por fuentes y a igualdad por puntaje), hecho a mano:
// (T167) A igualdad de fuentes, la suma de (31 − puesto del tuyo) × (21 − puesto del parecido):
//   Niebla Alta 3 fuentes · Doble Bruma 2 (30×18 + 29×19 = 1.091) · Bruma Corta 2 (30×17 + 29×18 = 1.032) ·
//   y los de una fuente por su puntaje.
export const RECOMENDADOS = ['Niebla Alta', 'Doble Bruma', 'Bruma Corta', 'Cumbia Lenta', 'Vals Aparte', 'Voz Sin Genero',
  'Nadie Conocido', 'Nombre Cambiado', 'Cuota Llena', 'Caido Cinco', 'Niebla Guardada'];

// Lo que da la búsqueda de MusicBrainz por cada uno (v=400, tanda 168; hasta v=399, las etiquetas de Last.fm). `primero`: el
// status con el que falla la primera vez.
const uno = (n, ...tags) => [artistaMB('id-' + n, n, tags)];
export const EN_MB = {
  'Niebla Alta': uno('Niebla Alta', ['Niebla Pop', 2]),
  'Doble Bruma': uno('Doble Bruma', ['Niebla Pop', 2], ['Cumbia Lunar', 1]),
  'Bruma Corta': uno('Bruma Corta', ['niebla pop', 1]),
  'Cumbia Lenta': uno('Cumbia Lenta', ['Cumbia Lunar', 1]),
  'Vals Aparte': uno('Vals Aparte', ['Vals Raro', 1]),
  'Voz Sin Genero': uno('Voz Sin Genero', ['female vocalists', 2], ['british', 1]),     // ninguna es un género
  'Nadie Conocido': [artistaMB('x1', 'Nadie Conocido Tributo', [['niebla pop', 9]])],    // nadie se llama así, ni por alias
  'Nombre Cambiado': [artistaMB('n1', 'Nombre Cambiado', [['niebla pop', 9]]), artistaMB('n2', 'Nombre Cambiado')],  // dos: sin tema, no se sabe
  'Cuota Llena': uno('Cuota Llena', ['Cumbia Lunar', 1]),                                // 503 la 1.ª vez: se reintenta
  'Caido Cinco': uno('Caido Cinco', ['female vocalists', 1]),                            // 400 la 1.ª vez: no se reintenta ni se guarda
  // 'Niebla Guardada': SEMBRADA en el almacén con género (niebla pop): no se pide.
};
const FALLA_PRIMERO = { 'Cuota Llena': 503, 'Caido Cinco': 400 };
export const SEMBRADO = { 'Niebla Guardada': ['niebla pop'] };

// Los temas (Deezer, T167) de los cuatro de «niebla pop» y cómo resuelve cada uno en la Spotify simulada.
//   Niebla Alta: 14 temas; el 3 está en tus me gusta y el 5 no está en Spotify.
//   Doble Bruma: 6 temas, todos en Spotify.
//   Bruma Corta: 20 temas; del 1 al 5 no están en Spotify.
//   Niebla Guardada: el pedido de sus temas falla (Deezer no contestó).
export const TEMAS = { 'Niebla Alta': 14, 'Doble Bruma': 6, 'Bruma Corta': 20 };
export const SIN_SPOTIFY = { 'Niebla Alta': [5], 'Bruma Corta': [1, 2, 3, 4, 5] };
export const EN_ME_GUSTA = { 'Niebla Alta': [3] };
export const tituloDe = (artista, n) => `Canción ${n} de ${artista}`;
export const idDe = (artista, n) => (artista.replace(/[^A-Za-z]/g, '') + 'x'.repeat(22)).slice(0, 18) + String(n).padStart(4, '0');

// La cuenta a mano.
//   Primera vez («Agrupar por estilo»): se piden los 10 que no tienen género (todos menos Niebla Guardada), más el alias de Nadie
//   Conocido y el reintento de Cuota Llena = 12 pedidos. Se guardan 8 (Nombre Cambiado y Caido Cinco no) y salen:
//     niebla pop: Niebla Alta, Doble Bruma, Bruma Corta, Niebla Guardada (4) · cumbia lunar: Doble Bruma, Cumbia Lenta, Cuota Llena (3)
//     sin estilo: 2 sin géneros en MusicBrainz (Voz Sin Genero, Nadie Conocido), 1 con varios del mismo nombre (Nombre Cambiado),
//     1 sin buscar (Caido Cinco); y Vals Aparte, un estilo que nadie comparte.
//   Segunda vez: Caido Cinco pasa a «sin géneros», y Nombre Cambiado se vuelve a preguntar (de él no se guarda nada, a
//   propósito: desde otra vista puede haber un tema que lo desempate). Tercera vez: solo Nombre Cambiado.
//   La lista de «niebla pop» con 10 temas por artista (tope 13 búsquedas por artista, 52 en total):
//     Niebla Alta: busca 12 (1, 2, 3 = me gusta, 4, 5 = sin match, 6…12) → 10 de 10.
//     Doble Bruma: busca 6 → 6 de 10, Deezer solo tiene 6.
//     Bruma Corta: busca 13 (1-5 sin match) → 8 de 10, tope.
//     Niebla Guardada: Deezer no contestó → 0 búsquedas.
//   = 31 búsquedas, 4 pedidos de temas a Deezer (con el id que ya vino: sin buscar al artista), 24 temas tildados.
export const ESPERADO = {
  pedidos1: RECOMENDADOS.filter((n) => n !== 'Niebla Guardada').flatMap((n) => [n, ...(n === 'Nadie Conocido' ? ['Nadie Conocido [alias]'] : n === 'Cuota Llena' ? [n] : [])]),
  guardados1: RECOMENDADOS.filter((n) => !['Niebla Guardada', 'Nombre Cambiado', 'Caido Cinco'].includes(n)),
  pedidos2: ['Nombre Cambiado', 'Caido Cinco'],
  pedidos3: ['Nombre Cambiado'],
  estilos: [['niebla pop', 4], ['cumbia lunar', 3]],
  sin1: '4 sin estilo: 2 sin géneros en MusicBrainz, 1 con varios artistas del mismo nombre, 1 sin buscar. 1 con un estilo que no comparte ningún otro recomendado.',
  sin2: '4 sin estilo: 3 sin géneros en MusicBrainz, 1 con varios artistas del mismo nombre. 1 con un estilo que no comparte ningún otro recomendado.',
  lista: {
    busquedas: 31, toptracks: 4, temas: 24, tope: 52,
    cabeceras: {
      'Niebla Alta': '10 de 10: 1 sin match en Spotify, 1 ya en tus me gusta.',
      'Doble Bruma': '6 de 10: Deezer solo tiene 6 temas.',
      'Bruma Corta': '8 de 10: 5 sin match en Spotify, se llegó al tope de 13 búsquedas.',
      'Niebla Guardada': 'Deezer no contestó: este artista no tiene temas en la lista.',
    },
  },
  // Con un 429 en la búsqueda número 20: Niebla Alta (12) + Doble Bruma (6) + Bruma Corta (1 sin match, y la 2.ª da 429).
  corte: {
    en: 20,
    aviso: 'Spotify dejó de contestar después de 20 búsquedas: la lista está incompleta.',
    sinBuscar: 'Sin buscar: Niebla Guardada.',
    cabecera: '0 de 10: 1 sin match en Spotify, la búsqueda se cortó aquí.',
  },
};

/** Los me gusta inventados: dos de `Ya Me Gusta` y el tema 3 de Niebla Alta (acreditado primero a otro). */
export function likes() {
  const item = (id, name, artistas) => ({
    added_at: '2025-03-01T00:00:00Z',
    track: { id, uri: `spotify:track:${id}`, name, duration_ms: 200000, explicit: false, is_playable: true, track_number: 1, popularity: 0,
      artists: artistas.map((a, i) => ({ id: `artistainventado${String(i).padStart(6, '0')}`, name: a })),
      album: { id: 'albuminventadot132000', name: 'Álbum inventado', album_type: 'album', total_tracks: 10, release_date: '2020-01-01', images: [] } },
  });
  return [
    item('yamegustainventado0001', 'Tema guardado uno', ['Ya Me Gusta']),
    item('yamegustainventado0002', 'Tema guardado dos', ['Ya Me Gusta']),
    item(idDe('Niebla Alta', 3), tituloDe('Niebla Alta', 3), ['Colaborador Inventado', 'Niebla Alta']),
  ];
}

/** La respuesta de `/search?type=track` para una query `track:"…" artist:"…"`, o `null` si no la entiende. */
export function buscar(q) {
  const m = q.match(/^track:"(.*)" artist:"(.*)"$/);
  if (!m) return null;
  const [, titulo, artista] = m;
  const n = +((titulo.match(/^Canción (\d+) de /) || [])[1] || 0);
  const tiene = TEMAS[artista] && n >= 1 && n <= TEMAS[artista] && !(SIN_SPOTIFY[artista] || []).includes(n) && titulo === tituloDe(artista, n);
  if (!tiene) return { tracks: { items: [], total: 0, limit: 5, offset: 0, next: null } };
  const id = idDe(artista, n);
  const artistas = (EN_ME_GUSTA[artista] || []).includes(n) ? [artista, 'Colaborador Inventado'] : [artista];
  return { tracks: { items: [{ id, uri: `spotify:track:${id}`, name: titulo, artists: artistas.map((a) => ({ name: a })),
    album: { id: `disco${id}`.slice(0, 22), name: `Disco de ${artista}`, images: [] } }], total: 1, limit: 5, offset: 0, next: null } };
}

/**
 * El Deezer y el MusicBrainz de mentira (viven en la MADRE, o en el caso con `?foto=`). `responder(url)` → `{status, cuerpo}`.
 *   · `congelado = true`: lo que llegue se queda colgado hasta `soltar()`;
 *   · `pro = true` (T167): todo contesta el error 33, con 403, como desde el 1/12/2026;
 *   · `deezer(url, meta)` (T167): el Deezer de mentira, en el MISMO `log` (`deezer.buscar`, `deezer.related`, `deezer.top`);
 *     `caidos` es un Set de nombres cuyo pedido de parecidos falla;
 *   · `log`: cada petición con su número, marco, método y artista.
 */
export function crearTerceros() {
  const lf = { log: [], sinMB: false, caidos: new Set(), congelado: false, colgadas: [], vecesPorArtista: {} };
  lf.soltar = () => { const c = lf.colgadas; lf.colgadas = []; lf.congelado = false; c.forEach((f) => f()); };
  const catalogo = crearCatalogo({
    parecidos: { ...Object.fromEntries(Object.entries(SIMILARES).map(([n, l]) => [n, l.map(([x]) => x)])), 'Sin Parecidos': [] },
    temas: { ...Object.fromEntries(Object.entries(TEMAS).map(([n, c]) => [n, Array.from({ length: c }, (_, i) => tituloDe(n, i + 1))])), 'Niebla Guardada': 'caido' },
  });
  lf.deezer = (url, meta = {}) => {
    const entrada = { n: lf.log.length + 1, marco: meta.marco, metodo: catalogo.metodo(url), artista: catalogo.quien(url), status: null };
    lf.log.push(entrada);
    const contestar = () => {
      const r = entrada.metodo === 'deezer.related' && lf.caidos.has(entrada.artista) ? 'caido' : catalogo.responder(url);
      entrada.status = r === 'caido' ? 'caido' : 200;
      return r;
    };
    if (lf.congelado) { entrada.status = 'colgada'; return new Promise((res) => lf.colgadas.push(() => res(contestar()))); }
    return contestar();
  };
  lf.responder = (url, meta = {}) => {
    const p = leerPedido(url);
    const artista = p.nombre + (p.tipo === 'busqueda' ? '' : ` [${p.tipo}]`);
    const entrada = { n: lf.log.length + 1, marco: meta.marco, metodo: 'musicbrainz', artista, status: null };
    lf.log.push(entrada);
    const contestar = () => {
      const vez = (lf.vecesPorArtista[artista] = (lf.vecesPorArtista[artista] || 0) + 1);
      entrada.status = lf.sinMB ? 400 : (vez === 1 && FALLA_PRIMERO[artista]) || 200;
      return { status: entrada.status, cuerpo: entrada.status === 200 ? cuerpoMB(p, { artistas: EN_MB }) : '<html>banco: fallo de mentira</html>' };
    };
    if (lf.congelado) { entrada.status = 'colgada'; return new Promise((res) => lf.colgadas.push(() => res(contestar()))); }
    return Promise.resolve(contestar());
  };
  return lf;
}

/** Siembra el registro de `Niebla Guardada` (ya buscado por Last.fm) y la marca de migración. */
export async function sembrarEtiquetas(anclar, uid) {
  const { idbSetVarios } = await import('/js/idb.js');
  const G = await import('/js/util/generos-artista.js');
  const fecha = Date.UTC(2026, 10, 1);
  const pares = Object.entries(SEMBRADO).map(([n, tags]) => {
    const k = n.toLowerCase();
    return [G.claveGeneros(uid, k), { uid, nombre: k, fuentes: { migrado: null, lastfm: { tags: tags.map((name) => ({ name, count: 100 })), fecha, artista: n }, musicbrainz: null, statsfm: null } }];
  });
  pares.push([G.CLAVE_MIGRADO, { uid, fecha, entradas: 0 }]);
  await anclar(idbSetVarios(pares));
}
