// Datos INVENTADOS para el banco `horario` (tanda 159). El repo es público: ningún nombre ni número de acá es de nadie.
import { statsInventadas, TEMAS_CINCO } from '/banco/siempre-y-play-datos.mjs';

export const ARTISTA = 'Banda Cinco Inventada';      // con horario
export const ARTISTA_19 = 'Banda Diecinueve Inventada'; // 19 plays: el pipeline manda null

// Las plays de ARTISTA por hora ARGENTINA, escritas a mano: 300 en total, y de 19 a 23 h suman 27 + 34 + 30 + 26 = 117 (39 %).
export const LOCAL_ARTISTA = [14, 8, 4, 2, 0, 0, 1, 3, 6, 9, 11, 12, 13, 12, 14, 15, 16, 19, 22, 27, 34, 30, 26, 2];
export const FRASE = 'Sobre todo de 19 a 23 h: el 39 % de sus 300 plays.';
// Las de todo el historial, también por hora argentina.
export const LOCAL_TODAS = [300, 180, 90, 40, 20, 15, 40, 120, 260, 400, 520, 560, 540, 500, 560, 620, 660, 690, 700, 640, 560, 480, 420, 385];
/** De hora argentina a UTC, contado al revés de como lo hace la app: la local `h` es la UTC `h + 3`. */
const aUtc = (v) => { const u = new Array(24).fill(0); v.forEach((n, h) => { u[(h + 3) % 24] = n; }); return u; };

/** El mapa de calor en UTC. La celda de prueba, el lunes a las 02 UTC, es la más alta y vale 987: en hora argentina es el domingo a las 23. */
export function heatmapUtc() {
  const m = Array.from({ length: 7 }, (_, d) => aUtc(LOCAL_TODAS).map((n) => Math.round(n * (0.6 + 0.05 * d))));
  m[0][2] = 987;
  return m;
}
export const stats = () => ({ ...statsInventadas(), heatmap: heatmapUtc() });

const id = (p, i) => `${p.repeat(21)}${i + 1}`;
export function indice() {
  const curva = (n) => [[2022, n, Math.floor(n / 3)], [2023, n * 2, n - 2 * Math.floor(n / 3)], [2024, n * 1.5, Math.floor(n / 3)]];
  return {
    version: 4, horas: aUtc(LOCAL_TODAS),
    artists: { [ARTISTA]: TEMAS_CINCO.map((n, i) => [n, 50 - i * 5, 300 - i * 30, id('a', i)]), [ARTISTA_19]: TEMAS_CINCO.map((n, i) => [n, 5 - i, 20 - i, id('c', i)]) },
    totals: {
      [ARTISTA]: [300, 1350, 2022, 2024, curva(300), '2022-01-02', [TEMAS_CINCO[0], id('a', 0)], '2022-01-03', aUtc(LOCAL_ARTISTA)],
      [ARTISTA_19]: [19, 80, 2022, 2024, curva(19), '2022-02-02', [TEMAS_CINCO[0], id('c', 0)], '2022-02-03', null],
    },
  };
}
// Ocho discos: la columna «Sus álbumes» aparece y angosta el resto, como en una ficha de verdad.
export const plays = () => ({ version: 5, tracks: {}, albums: Array.from({ length: 8 }, (_, i) => [`Disco Inventado ${i + 1}`, ARTISTA, 60 - i * 6, (60 - i * 6) * 200000, '2022-01-02']) });
/** Lo que contesta el stats.fm simulado: la línea «Stats.fm hoy». */
export const topStatsfm = () => ({ items: TEMAS_CINCO.map((name, i) => ({ streams: 321 - i, playedMs: 50000000, track: { id: i + 1, name, artists: [{ name: ARTISTA }], externalIds: { spotify: [id('a', i)] } } })) });
