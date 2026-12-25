// Los datos de mentira del banco `generos-escaneo.html` (v=313, tanda 61; v=400, tanda 168: contra MusicBrainz).
//
// 🔴 TODO INVENTADO: artistas, minutos, temas y etiquetas. El repo es público y ningún dato de
// escucha de nadie entra acá.
//
// Doce artistas de 10 min o más y dos de menos. Tres llegan con un registro SEMBRADO en el
// almacén de etiquetas (`generos_artista_v1_<uid>_<nombre>`): uno que Last.fm ya contestó en su momento, uno
// migrado del blob viejo con etiquetas (los dos «ya buscados») y uno migrado VACÍO (se vuelve a
// pedir). Lo que tiene que dar cada uno está escrito al lado, a mano, y `ESPERADO` lo junta: el
// banco compara la pantalla contra esta cuenta, no contra la del código que prueba.

import { artistaMB, leerPedido, cuerpoMB } from '/banco/musicbrainz-simulado.mjs';

const T = (min) => [Math.max(1, Math.round(min / 3)), min, 2021, 2025, [[2025, min, 1]], '2021-03-01'];
const tema = (titulo, min) => [titulo, 3, min, 'banco-' + titulo.toLowerCase().replace(/\W+/g, '-')];
const uno = (n, ...tags) => [artistaMB('id-' + n, n, tags)];

// nombre, minutos, los artistas que da la búsqueda de MusicBrainz, el sembrado (con su género) y los ids que firman su tema.
export const ARTISTAS = [
  ['Lumbre Norte', 500, uno('Lumbre Norte', ['ajena', 9]), ['lastfm', 'cumbia lunar']],                     // con género: no se pide
  ['Cassia Vento', 400, uno('Cassia Vento', ['ajena', 9]), ['migrado', 'vals sintético']],                  // ídem, migrado
  ['Los Duendes del Faro', 300, uno('Los Duendes del Faro', ['Niebla Pop', 1], ['Folk de Faro', 3]), ['migrado-vacio']], // migrado [] → se pide
  ['Marea Gris', 250, uno('Marea Gris', ['Oleaje Lento', 1])],                                               // un voto alcanza
  ['Tordo Azul', 200, [artistaMB('x1', 'Tordo Azul Tributo', [['ajena', 9]])]],                              // nadie se llama así, ni por alias
  ['Nube Baja', 150, uno('Nube Baja')],                                                                      // está, sin etiquetas
  ['Pez Lento', 120, [artistaMB('p1', 'Pez Lento', [['ajena', 9]]), artistaMB('p2', 'Pez Lento', [['Corriente Fría', 2]])], null, ['p2']], // dos: el que firma
  ['Sal de Roca', 100, [artistaMB('x2', 'Sal de Roca Band', [['ajena', 9]]), ...uno('Sal de Roca', ['Grano Grueso', 2], ['Salitre', 1])]], // el primero es otro
  ['Hilo Rojo', 80, [artistaMB('h1', 'Hilo Rojo', [['ajena', 9]]), artistaMB('h2', 'Hilo Rojo', [['ajena', 8]])], null, []],  // dos y no se sabe cuál
  ['Vidrio Verde', 60, uno('Vidrio Verde', ['Reflejo', 2])],
  ['Ola Quieta', 30, uno('Ola Quieta', ['Calma Chicha', 2])],
  ['Eco Bajo', 15, uno('Eco Bajo', ['Rebote', 2])],
];
const seBusca = (a) => !a[3] || a[3][0] === 'migrado-vacio';
const MENOS10 = [['Chispa', 5], ['Grano Fino', 9.9]];

export const HISTORIAL = {
  version: 3, generated_at: '2026-10-17T00:00:00Z',
  artists: Object.fromEntries([
    ...ARTISTAS.map(([n, min]) => [n, [tema('Tema de ' + n, min * 0.6), tema('Otro de ' + n, min * 0.4)]]),
    ...MENOS10.map(([n, min]) => [n, [tema('Único de ' + n, min)]]),
  ]),
  totals: Object.fromEntries([...ARTISTAS.map(([n, min]) => [n, T(min)]), ...MENOS10.map(([n, min]) => [n, T(min)])]),
};

// La cuenta hecha a mano, en décimas de minuto (filas, cinco desde v=314: con géneros · con etiquetas pero ninguna de género ·
// buscados y sin ningún género · sin buscar todavía · menos de 10 min; cada una décimas y artistas).
//   total = 5000+4000+3000+2500+2000+1500+1200+1000+800+600+300+150 + 50+99 = 22199
//   al abrir: con géneros = Lumbre + Cassia = 9000 (2); sin buscar = 22050 − 9000 = 13050 (10); menos de 10 = 149 (2).
//   al final: Tordo (nadie, 2000), Nube (sin etiquetas, 1500) e Hilo Rojo (dos, y no se sabe cuál, 800) quedan sin ningún
//             género = 4300 (3); con géneros = 22050 − 4300 = 17750 (9); sin buscar = 0.
//   Los pedidos: uno por cada uno de los 10, y uno más de Tordo (el alias), de Pez Lento y de Hilo Rojo (su tema) = 13.
export const ESPERADO = {
  total: 22199,
  universo: 12,
  abrir: { filas: [9000, 0, 0, 13050, 149], artistas: [2, 0, 0, 10, 2] },
  final: { filas: [17750, 0, 4300, 0, 149], artistas: [9, 0, 3, 0, 2] },
  // Lo que se tiene que pedir, en el orden del universo.
  pedidos: ARTISTAS.filter(seBusca).flatMap(([n]) => [n, ...({ 'Tordo Azul': ['Tordo Azul [alias]'], 'Pez Lento': ['Pez Lento [grabacion]'], 'Hilo Rojo': ['Hilo Rojo [grabacion]'] }[n] || [])]),
  // Lo que tiene que quedar en `fuentes.musicbrainz` de cada uno: su clase y sus etiquetas, de más a menos votada.
  guardado: {
    'Los Duendes del Faro': ['unico', 'folk de faro', 'niebla pop'], 'Marea Gris': ['unico', 'oleaje lento'], 'Tordo Azul': ['sin-candidato'], 'Nube Baja': ['unico'],
    'Pez Lento': ['desempatado', 'corriente fría'], 'Sal de Roca': ['unico', 'grano grueso', 'salitre'], 'Hilo Rojo': ['ambiguo'],
    'Vidrio Verde': ['unico', 'reflejo'], 'Ola Quieta': ['unico', 'calma chicha'], 'Eco Bajo': ['unico', 'rebote'],
  },
};

/** Siembra el historial (inventado) en la clave del caché del owner. */
export async function sembrarHistorial(anclar) {
  const { OWNER_KEYS } = await import('/js/history-keys.js');
  const { idbSetCached } = await import('/js/idb.js');
  await anclar(idbSetCached(OWNER_KEYS.artistTracks, HISTORIAL, 100 * 365 * 24 * 60));
}

/** Siembra los tres registros del almacén de etiquetas (y la marca de migración, para no migrar nada). */
export async function sembrarEtiquetas(anclar, uid) {
  const { idbSetVarios } = await import('/js/idb.js');
  const G = await import('/js/util/generos-artista.js');
  const vacio = { migrado: null, lastfm: null, musicbrainz: null, statsfm: null };
  const fecha = Date.UTC(2026, 8, 1);
  const pares = [];
  for (const [n, , , sembrado] of ARTISTAS) {
    if (!sembrado) continue;
    const k = n.toLowerCase();
    const [donde, genero] = sembrado;
    const fuentes = { ...vacio };
    if (donde === 'migrado-vacio') fuentes.migrado = { tags: [], fecha };
    else fuentes[donde] = { tags: [{ name: genero, count: 100 }], fecha };
    pares.push([G.claveGeneros(uid, k), { uid, nombre: k, fuentes }]);
  }
  pares.push([G.CLAVE_MIGRADO, { uid, fecha, entradas: 0 }]);
  await anclar(idbSetVarios(pares));
}

/**
 * El MusicBrainz de mentira. `responder(url, meta)` → `{status, cuerpo}`.
 *   · `fallo(n)`: el status con el que falla la petición número n (global, de 1), o `null` para contestar bien;
 *   · `congelado = true`: lo que llegue se queda colgado (no contesta nunca), hasta que lo aborten;
 *   · `log`: cada petición con su número, marco, qué pide (`artista`, con el tipo si no es la búsqueda), estado y cabeceras.
 */
export function crearMB({ fallo = () => null } = {}) {
  const artistas = Object.fromEntries(ARTISTAS.map((a) => [a[0], a[2]]));
  const firman = Object.fromEntries(ARTISTAS.map((a) => [a[0], a[4]]));
  const mb = { log: [], congelado: false, colgadas: 0, abortadas: 0, fallo };
  mb.responder = (url, meta = {}) => {
    const p = leerPedido(url);
    const entrada = { n: mb.log.length + 1, url, artista: p.nombre + (p.tipo === 'busqueda' ? '' : ` [${p.tipo}]`), marco: meta.marco, metodo: meta.metodo || 'GET', cabeceras: meta.cabeceras || [], status: null, definitiva: false };
    mb.log.push(entrada);
    if (mb.congelado) {
      mb.colgadas++; entrada.status = 'colgada';
      meta.signal?.addEventListener('abort', () => { mb.abortadas++; }, { once: true });
      return new Promise(() => {});
    }
    const f = mb.fallo(entrada.n);
    if (f) { entrada.status = f; return Promise.resolve({ status: f, cuerpo: '<html>banco: fallo de mentira</html>' }); }
    entrada.status = 200; entrada.definitiva = true;
    return Promise.resolve({ status: 200, cuerpo: cuerpoMB(p, { artistas, firman }) });
  };
  return mb;
}
