// Datos del banco `billboard` (tanda 156, v=392). TODO INVENTADO: ni un título del Hot 100 de verdad.
//
// Una década de 60 temas: 4 del top 10 y 56 «joyitas» (51 a 100), que son la selección por defecto. De las joyitas, la 3 tiene me gusta,
// la 7 tiene 3 escuchas en el detalle por día y la 8 tiene 2 (así que se busca): quedan 54 por buscar. Lo que contesta la Spotify simulada:
// la 5, solo un directo; la 6, nada; la 9, el mismo título de otro artista; las demás, el tema.

export const UID = 'T156inventadaUsuario01';
export const ARTISTA = 'Artista t156inventada';
export const titulo = (n) => `Tema t156inventada ${String(n).padStart(2, '0')}`;
export const idDe = (n) => `T156inventadaPista${String(n).padStart(4, '0')}`;
export const uriDe = (n) => `spotify:track:${idDe(n)}`;

const fila = (n, puesto) => [titulo(n), ARTISTA, 1980 + (n % 10), puesto, 60 - (n % 7)];
const TOP = [57, 58, 59, 60].map((n, i) => fila(n, 2 + i));
const JOYITAS = Array.from({ length: 56 }, (_, i) => fila(i + 1, 51 + Math.floor((i * 49) / 55)));
const archivo = (temas) => ({ version: 1, fuente: 'inventada', commit: 'inventado', hasta: '2026-12-26', temas });
export const DECADAS = {
  1980: archivo([...TOP, ...JOYITAS]),
  1990: archivo([['Tema t156inventada noventa', ARTISTA, 1994, 70, 5]]),
  // T163, puerta J: el primero contesta 500 siempre; el segundo, de «Alfazeta Cosmos» (dudoso); el tercero, bien.
  1970: archivo([71, 72, 73].map((n) => [titulo(n), 'Alfazeta', 1974, n, 5])),
};
export const ROTO = 71;
export const DUDOSO = 72;

const pista = (n, nombre = titulo(n), artista = ARTISTA) => ({
  id: idDe(n), uri: uriDe(n), type: 'track', name: nombre, duration_ms: 200000, track_number: 1,
  artists: [{ id: 'T156inventadaArtista01', name: artista }],
  album: { id: `T156inventadaDisco${String(n).padStart(4, '0')}`, name: 'Disco t156inventada', release_date: '1984-01-01', album_type: 'album', total_tracks: 10, images: [] },
});
export const VERSION_CINCO = `${titulo(5)} - Live`;
export function contesta(n) {
  if (n === 5) return [pista(5, VERSION_CINCO)];
  if (n === 6) return [];
  if (n === DUDOSO) return [pista(n, titulo(n), 'Alfazeta Cosmos')];
  if (n === 73) return [pista(n, titulo(n), 'Alfazeta')];
  if (n === 9) return [pista(9, titulo(9), 'Persona distinta zzz')];
  return [pista(n)];
}

export const LIKES = [{ added_at: '2026-01-02T00:00:00Z', track: pista(3) }];
const dia = (...temas) => ({ min: 10, crudas: temas.length, validas: temas.length, saltos: 0, temas });
const DIAS = { '2020-01-01': dia([0, 3, 2], [1, 3, 1]), '2020-01-02': dia([0, 3, 1], [1, 3, 1]) };
// `diasLocal` es lo mismo cortado por otro día: si se sumara, la 8 daría 4 escuchas y no se buscaría.
export const DAYS = { version: 2, temas: [[idDe(107), titulo(7), ARTISTA], [idDe(108), titulo(8), ARTISTA]], dias: DIAS, diasLocal: DIAS };

const rango = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const ESPERADO = {
  cuentaA: '56 temas · 1 con me gusta · 1 ya escuchado · faltan 54 por buscar.',
  tanda1: rango(1, 27).filter((n) => n !== 3 && n !== 7),
  cuentaB: '56 temas · 1 con me gusta · 1 ya escuchado · 23 encontrados · 2 no están en Spotify o no se reconocen · faltan 29 por buscar.',
  tanda2: rango(28, 52),
  cuentaC: '56 temas · 1 con me gusta · 1 ya escuchado · 48 encontrados · 2 no están en Spotify o no se reconocen · faltan 4 por buscar.',
  marcadasE: rango(1, 52).filter((n) => ![3, 5, 6, 7, 9].includes(n)),
  cuentaE: '56 temas · 1 con me gusta · 1 ya escuchado · 47 ya en una playlist · 1 encontrado · 2 no están en Spotify o no se reconocen · faltan 4 por buscar.',
  nombre: 'Billboard 80s · joyitas',
};
