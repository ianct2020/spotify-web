// Los datos del banco `decadas` (tanda 160). TODO INVENTADO: discos, artistas, escuchas y años.
//
// La cuenta, a mano (minutos):
//   años 90    Faro 100 (1999; en dos filas, 70 + 30 de su «Deluxe») · Bruma 60 (1991)            = 160 · 2 discos
//   años 2000  Dársena 80 (2000) · Vigía 40 (2005, de un me gusta)                                = 120 · 2 discos
//   años 2010  Muelle 01-07, 20 cada uno (2012) · Muelle 08-14 (2018) · Ancla 20 (2019, de una
//              discografía)                                                                        = 300 · 15 discos
//   años 2020  Costa 50 (2020, sonó en 2020) · Orilla 30 (2021, sonó en 2023)                     =  80 · 2 discos
//   con año                                                                                        = 660 · 21 discos
//   recopilatorios  Grandes Mareas 40 (horneado) · Lo Mejor del Puerto 20 (discografía)            =  60 · 2 discos
//   sin año    Niebla 01-28, 10 cada uno                                                           = 280 · 28 discos
//   total                                                                                          = 1000 · 51 discos

// La clave se arma con las dos piezas de siempre y NO con `util/tu-decada.js`: contra una versión sin ese módulo el banco
// tiene que fallar por su puerta A, no por un `import` que revienta.
import { albumKey } from '/js/util/album-key.js';
import { baseDeEdicion } from '/js/util/edition-suffix.js';

const ARTISTA = 'Banda Inventada';
const dos = (n) => String(n).padStart(2, '0');
const fila = (nombre, min, primera = '2019-05-01') => [nombre, ARTISTA, min, min * 60000, primera];
const serie = (n, f) => Array.from({ length: n }, (_, i) => f(i + 1));

const ALBUMS = [
  fila('Faro', 70), fila('Faro (Deluxe Edition)', 30, '2019-02-01'), fila('Bruma', 60),
  fila('Dársena', 80), fila('Vigía', 40),
  ...serie(14, (n) => fila(`Muelle ${dos(n)}`, 20)), fila('Ancla', 20, '2019-07-07'),
  fila('Costa', 50, '2020-03-03'), fila('Orilla', 30, '2023-01-01'),
  fila('Grandes Mareas', 40), fila('Lo Mejor del Puerto', 20),
  ...serie(28, (n) => fila(`Niebla ${dos(n)}`, 10)),
];
export const PLAYS = { version: 5, tracks: {}, albums: ALBUMS };

const k = (nombre) => albumKey(baseDeEdicion(nombre), ARTISTA);
export const ANIOS = {
  version: 1, fuente: 'MusicBrainz', fecha: '2026-01-01',
  anios: Object.fromEntries([
    ['Faro', 1999], ['Bruma', 1991], ['Dársena', 2000],
    ...serie(14, (n) => [`Muelle ${dos(n)}`, n <= 7 ? 2012 : 2018]),
    ['Costa', 2020], ['Orilla', 2021],
  ].map(([n, a]) => [k(n), a])),
  recopilatorios: [k('Grandes Mareas')],
};

export const LIKES = [{
  added_at: '2019-05-02T00:00:00Z',
  track: { id: 'like-inventado-1', uri: 'spotify:track:like-inventado-1', name: 'Tema Vigía', artists: [{ id: 'art-1', name: ARTISTA }], album: { id: 'alb-vigia', name: 'Vigía', release_date: '2005-04-04', album_type: 'album', total_tracks: 9, images: [] } },
}];
const lanzamiento = (id, name, release, type) => ({ id, name, type, img: null, release, total: 9, artists: [{ id: 'art-1', name: ARTISTA }] });
export const LANZAMIENTOS = [lanzamiento('alb-ancla', 'Ancla', '2019-06-01', 'album'), lanzamiento('alb-mejor', 'Lo Mejor del Puerto', '2010-01-01', 'compilation')];

export const ESPERADO = {
  titular: 'Lo tuyo son los años 2010: el 45 % de lo que escuchas con año conocido.',
  decadas: [
    ['Años 90', '160 min', '24,2 %', '2 discos'],
    ['Años 2000', '120 min', '18,2 %', '2 discos'],
    ['Años 2010', '300 min', '45,5 %', '15 discos'],
    ['Años 2020', '80 min', '12,1 %', '2 discos'],
  ],
  anios: { 1990: '1991: 60 min1999: 100 min', 2000: '2000: 80 min2005: 40 min', 2010: '2012: 140 min2018: 140 min2019: 20 min', 2020: '2020: 50 min2021: 30 min' },
  estrenos: 'De los 3 discos que salieron de 2019 en adelante, escuchaste 2 el mismo año en que salieron.',
  cobertura: [['660 min', '66,0 %', '21 discos'], ['60 min', '6,0 %', '2 discos'], ['280 min', '28,0 %', '28 discos']],
  // Sin el JSON horneado: solo Vigía (2005) y Ancla (2019).
  sinJson: { titular: 'Lo tuyo son los años 2000: el 67 % de lo que escuchas con año conocido.', cobertura: [['60 min', '6,0 %', '2 discos'], ['20 min', '2,0 %', '1 disco'], ['920 min', '92,0 %', '48 discos']] },
  lineaAnios: 'No se ha podido leer la lista de años: solo cuentan los que salen de tus me gusta y tus discografías. Recarga la página para volver a intentarlo.',
};

// El historial de un amigo: un disco.
export const PLAYS_AMIGO = { version: 5, tracks: {}, albums: [['Faro', ARTISTA, 12, 30 * 60000, '2022-01-01']] };
