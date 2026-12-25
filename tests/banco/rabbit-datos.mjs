// Los datos de mentira del banco `rabbit.html` (v=400, tanda 168). TODO INVENTADO: artistas, minutos, géneros y temas.

import { crearCatalogo } from '/banco/deezer-simulado.mjs';

export const MIOS = ['Faro Uno', 'Faro Dos', 'Faro Tres', 'Faro Cuatro', 'Faro Cinco', 'Faro Seis', 'Faro Siete', 'Faro Ocho'];
// nombre, minutos, sus géneros. Los ocho de arriba y un noveno que ya no entra; veinte géneros sueltos, para ver que se enseñan 18.
const SUELTOS = Array.from({ length: 20 }, (_, i) => [`Suelto ${String(i + 1).padStart(2, '0')}`, 40 - i, [`género suelto ${i + 1}`]]);
export const ARTISTAS = [
  ...MIOS.map((n, i) => [n, 800 - i * 50, ['niebla pop', ...(i < 4 ? ['cumbia lunar'] : []), ...(i < 2 ? ['ola nueva'] : [])]]),
  ['Faro Nueve', 100, ['niebla pop']], ['Vals Solo', 90, ['niebla rock']], ...SUELTOS,
];
const T = (min) => [Math.max(1, Math.round(min / 3)), min, 2021, 2025, [[2025, min, 1]], '2021-03-01'];
export const HISTORIAL = {
  version: 3, generated_at: '2026-12-01T00:00:00Z',
  artists: Object.fromEntries(ARTISTAS.map(([n, min]) => [n, [['Tema de ' + n, 3, min, 'banco-' + n.toLowerCase().replace(/\W+/g, '-')]]])),
  totals: Object.fromEntries([...ARTISTAS.map(([n, min]) => [n, T(min)]), ['Ya Escuchada', T(2)]]),
};

// Los parecidos en Deezer. A mano, con 21 − puesto: Nuevo Alfa lo tienen 3 (20 + 20 + 19 = 59); Nuevo Beta, 2 (19 + 20 = 39) y
// Nuevo Gamma, 2 (18 + 18 = 36); el resto, 1. «Ya Escuchada» y «Faro Dos» están en el historial, y «Oculta Inventada», oculta.
const RELLENO = Array.from({ length: 16 }, (_, i) => `Relleno A${i + 1}`), RELLENO2 = Array.from({ length: 17 }, (_, i) => `Relleno B${i + 1}`);
export const PARECIDOS = {
  'Faro Uno': ['Nuevo Alfa', 'Nuevo Beta', 'Nuevo Gamma', 'Ya Escuchada', ...RELLENO],
  'Faro Dos': ['Nuevo Alfa', 'Faro Uno', 'Nuevo Gamma', ...RELLENO2],
  'Faro Tres': ['Nuevo Beta', 'Nuevo Alfa', 'Oculta Inventada'],
  'Faro Cuatro': [], 'Faro Cinco': [], 'Faro Seis': [], 'Faro Siete': [], 'Faro Ocho': [],
  'Nuevo Alfa': ['Nuevo Delta', 'Faro Uno', 'Nuevo Beta'],
  'Nuevo Delta': [],
};
export const PRIMEROS = ['Nuevo Alfa', 'Nuevo Beta', 'Nuevo Gamma'];
export const TEMAS = { 'Nuevo Alfa': ['Marea Alta', 'Luz de Puerto', 'No Está'], 'Nuevo Delta': ['Otro Tema'] };

export async function sembrar(anclar, uid, { etiquetas = true, historial = true } = {}) {
  const { OWNER_KEYS } = await import('/js/history-keys.js');
  const { idbSetCached, idbSetVarios } = await import('/js/idb.js');
  const G = await import('/js/util/generos-artista.js');
  if (historial) await anclar(idbSetCached(OWNER_KEYS.artistTracks, HISTORIAL, 100 * 365 * 24 * 60));
  const fuentes = (g) => ({ migrado: null, lastfm: null, statsfm: null, musicbrainz: { tags: g.map((name) => ({ name, count: 2 })), fecha: 1, regla: 1, clase: 'unico', mbid: 'x' } });
  const pares = etiquetas ? ARTISTAS.map(([n, , g]) => [G.claveGeneros(uid, n.toLowerCase()), { uid, nombre: n.toLowerCase(), fuentes: fuentes(g) }]) : [];
  await anclar(idbSetVarios([...pares, [G.CLAVE_MIGRADO, { uid, fecha: 1, entradas: 0 }]]));
}

/** El Deezer de mentira, con su registro. `caidos`: nombres que no contestan (o `true`, todos). */
export function crearDeezer() {
  const catalogo = crearCatalogo({ parecidos: PARECIDOS, temas: TEMAS });
  const dz = { log: [], caidos: new Set() };
  dz.responder = (url) => {
    const quien = catalogo.quien(url), metodo = catalogo.metodo(url);
    dz.log.push(`${metodo} ${quien}`);
    return dz.caidos === true || dz.caidos.has(quien) ? 'caido' : catalogo.responder(url);
  };
  return dz;
}
