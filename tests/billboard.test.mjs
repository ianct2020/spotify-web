// «Billboard por época» (tanda 156, v=392): la regla, la búsqueda por tandas y el dato horneado.
//
// Los módulos REALES (`util/billboard.js`, `util/billboard-busqueda.js`), con títulos y artistas INVENTADOS (el repo es público). La única
// excepción son los JSON del Hot 100, una lista pública, que se miran por su forma y sus cuentas, sin nombrar ningún tema.
//
//   1. Nombres: el artista principal, los títulos dobles y la búsqueda que se le manda a Spotify.
//   2. Tus escuchas: con el detalle por día (`dias`, nunca `diasLocal`), con el respaldo y sin nada; 2 entra y 3 sale.
//   3. Qué candidato de Spotify es el tema.
//   4. El plan: cada tema en un grupo y la suma = el total.
//   5. La tanda: guarda antes de seguir, para en el primer error y no repite nada.
//   6. El dato horneado: la forma, el orden y las cuentas medidas.
//   7. Lectura estática: abrir no busca, nada borra, el censo, «Limpiar caché» y los módulos que la tanda no toca.
//
//   8. (T163) Lo que se reconoce de más, lo dudoso, las imitaciones, los artistas unidos con «X» y la cola que no se traba.
//
// `RAIZ_T156=/otra/copia node tests/billboard.test.mjs` lo corre contra otra copia (así se midió el rojo contra 9426027).

import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';

const AQUI = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAIZ = resolve(process.env.RAIZ_T156 || AQUI);
const BASE = '9426027';

let ok = 0, fallos = 0;
function comprobar(nombre, cond, detalle = '') {
  if (cond) { ok++; return; }
  fallos++;
  console.error(`  FALLA  ${nombre}${detalle ? '\n         ' + detalle : ''}`);
}
const igual = (nombre, a, b) => comprobar(nombre, JSON.stringify(a) === JSON.stringify(b), `dio ${JSON.stringify(a)}\n         esperaba ${JSON.stringify(b)}`);

async function modulo(ruta, nombres) {
  const abs = join(RAIZ, ruta);
  let m = null;
  if (existsSync(abs)) { try { m = await import(pathToFileURL(abs).href); } catch (e) { comprobar(`${ruta} se importa en Node`, false, e.message); } }
  let todos = !!m;
  for (const n of nombres) { const hay = m?.[n] !== undefined; todos = todos && hay; comprobar(`${ruta} exporta ${n}`, hay); }
  return todos ? m : null;
}
const B = await modulo('src/js/util/billboard.js', ['artistaPrincipal', 'mitades', 'consulta', 'claveDeTema', 'indiceDeEscuchas', 'veces', 'indiceDeLikes', 'tieneLike', 'elegirCandidato', 'seleccionar', 'plan', 'textoCuenta', 'textoCorte', 'nombreSugerido', 'claveDeSeleccion', 'ESCUCHAS_PARA_SACAR', 'RANGOS']);
const T = await modulo('src/js/util/billboard-busqueda.js', ['buscarTanda', 'registroDe', 'urlDeBusqueda', 'PREFIJO_TEMA', 'PAUSA_MS']);

const id = (n) => `T156inventadaPista${String(n).padStart(4, '0')}`;
const cand = (n, nombre, ...artistas) => ({ id: id(n), n: nombre, a: artistas, al: 'Disco inventado', img: null });
const tema = (titulo, artista, anio = 1984, puesto = 63, semanas = 9) => [titulo, artista, anio, puesto, semanas];

if (B) {
  // ── 1. nombres ─────────────────────────────────────────────────────────────
  for (const [entra, sale] of [
    ['Alfa Inventada Featuring Beta', 'Alfa Inventada'], ['Alfa Inventada Feat. Beta', 'Alfa Inventada'], ['Alfa Inventada Ft. Beta', 'Alfa Inventada'],
    ['Alfa And Beta', 'Alfa'], ['Alfa, Beta & Gama', 'Alfa'], ['Alfa Inventada (Apodo)', 'Alfa Inventada'], ['Alfa Duet With Beta', 'Alfa'],
    ['Alfa With Beta', 'Alfa'], ['Alfa Vs. Beta', 'Alfa'], ['Alfa + Beta', 'Alfa'], ['Alfa/Beta', 'Alfa'],
    ['AB/CD', 'AB/CD'], ['Andamio', 'Andamio'], ['Los Andén', 'Los Andén'], ['(+99)', '(+99)'], ['X And Beta', 'X And Beta'], ['', ''],
  ]) igual(`1a artistaPrincipal(«${entra}»)`, B.artistaPrincipal(entra), sale);
  igual('1b un título doble se parte', B.mitades('Tema Uno/Tema Dos'), ['Tema Uno', 'Tema Dos']);
  igual('1c «24/7» no', B.mitades('24/7'), ['24/7']);
  igual('1d un título simple', B.mitades('Tema Uno'), ['Tema Uno']);
  for (const [t, q] of [
    [tema("No Me D'Eja", 'Alfa Featuring Beta'), 'track:"No Me DEja" artist:"Alfa"'],
    [tema('Tema (From "La Película (Dos)")', 'Alfa'), 'track:"Tema" artist:"Alfa"'],
    [tema('Tema (Feat. Beta)', 'Alfa'), 'track:"Tema" artist:"Alfa"'],
    [tema('(No Puedo) Tema', 'Alfa'), 'track:"No Puedo Tema" artist:"Alfa"'],
    [tema('Tema (Parte Uno)', 'Alfa'), 'track:"Tema" artist:"Alfa"'],
    [tema('Tema Uno/Tema Dos', 'Alfa & Beta'), 'track:"Tema Uno" artist:"Alfa"'],
    [tema('"', 'Alfa'), 'artist:"Alfa"'],
  ]) igual(`1e consulta(«${t[0]}»)`, B.consulta(t), q);
  igual('1f la clave, en minúsculas', B.claveDeTema(tema('Tema UNO', 'ALFA Featuring Beta')), 'tema uno|alfa featuring beta');

  // ── 2. escuchas ────────────────────────────────────────────────────────────
  const dia = (...temas) => ({ min: 1, crudas: 1, validas: 1, saltos: 0, temas });
  const dias = { '2020-01-01': dia([0, 3, 1], [2, 3, 2]), '2020-01-02': dia([0, 3, 1], [1, 3, 1], [3, 9, 7]) };
  const days = { temas: [[id(1), 'Tema Contado', 'Alfa'], [id(2), 'Tema Contado - Remastered 2011', 'Alfa'], [id(3), 'Tema Justo', 'Beta'], [id(4), 'Tema Contado', 'Otro Artista']], dias, diasLocal: dias };
  const i = B.indiceDeEscuchas(days, { artists: { Alfa: [['Tema Contado', 99, 1, id(1)]] } });
  igual('2a con el detalle por día, esa es la fuente', i.fuente, 'dias');
  igual('2b suma los días y los ids, sin diasLocal y sin el otro artista', B.veces(tema('Tema Contado', 'Alfa Featuring Gama'), i), 3);
  igual('2c dos escuchas', B.veces(tema('Tema Justo', 'Beta'), i), 2);
  igual('2d el umbral', B.ESCUCHAS_PARA_SACAR, 3);
  const bordes = B.plan([tema('Tema Contado', 'Alfa'), tema('Tema Justo', 'Beta')], { indice: i });
  igual('2e tres sale, dos entra', [bordes.escuchados.map((t) => t[0]), bordes.porBuscar.map((t) => t[0])], [['Tema Contado'], ['Tema Justo']]);
  const top = B.indiceDeEscuchas(null, { artists: { Alfa: [['Tema Contado', 5, 12.2, id(1)]] } });
  igual('2f sin detalle, el respaldo', [top.fuente, B.veces(tema('Tema Contado', 'Alfa'), top)], ['top', 5]);
  const nada = B.indiceDeEscuchas(null, null);
  igual('2g sin historial', [nada.fuente, B.veces(tema('Tema Contado', 'Alfa'), nada)], ['ninguna', 0]);
  igual('2h la segunda mitad de un título doble también cuenta', B.veces(tema('Otra Cosa/Tema Justo', 'Beta'), i), 2);
  const likes = B.indiceDeLikes([{ track: { id: id(9), name: 'Tema Querido - Remastered 2009', artists: [{ name: 'Alfa' }] } }]);
  comprobar('2i un me gusta en otra edición cuenta', B.tieneLike(tema('Tema Querido', 'Alfa And Beta'), likes));
  comprobar('2j el de otro artista no', !B.tieneLike(tema('Tema Querido', 'Gama'), likes));

  // ── 3. el candidato ────────────────────────────────────────────────────────
  const elige = (t, ...cs) => { const r = B.elegirCandidato(t, cs); return r && [r.pista.id, r.otraVersion]; };
  igual('3a el directo primero y el estudio después: el estudio', elige(tema('Tema Uno', 'Alfa'), cand(1, 'Tema Uno - Live', 'Alfa'), cand(2, 'Tema Uno', 'Alfa')), [id(2), false]);
  igual('3b solo un directo: otra versión', elige(tema('Tema Uno', 'Alfa'), cand(1, 'Tema Uno - Live', 'Alfa')), [id(1), true]);
  igual('3c «A And B» contra «A Apellido, B»', elige(tema('Tema Uno', 'Alfa And Beta'), cand(1, 'Tema Uno', 'Alfa Apellido', 'Beta')), [id(1), false]);
  igual('3d otro artista: ninguno', elige(tema('Tema Uno', 'Alfa'), cand(1, 'Tema Uno', 'Gama')), null);
  igual('3e otro título: ninguno', elige(tema('Tema Uno', 'Alfa'), cand(1, 'Cosa Distinta', 'Alfa')), null);
  igual('3f el segundo tema de un título doble', elige(tema('Tema Uno/Tema Dos', 'Alfa'), cand(1, 'Tema Dos', 'Alfa')), [id(1), false]);
  igual('3g el artista exacto antes que el parecido', elige(tema('Tema Uno', 'Alfa'), cand(1, 'Tema Uno', 'Alfa Apellido'), cand(2, 'Tema Uno', 'Alfa')), [id(2), false]);
  igual('3h un remix pedido no es otra versión', elige(tema('Tema Uno (Remix)', 'Alfa'), cand(1, 'Tema Uno - Remix', 'Alfa')), [id(1), false]);
  igual('3i sin candidatos', elige(tema('Tema Uno', 'Alfa')), null);

  // ── 4. el plan ─────────────────────────────────────────────────────────────
  const ts = ['Enviado', 'Querido', 'Contado', 'Listo', 'Perdido', 'Pendiente', 'Querido Por Id', 'Contado Por Id', 'Parcial Por Id', 'Repetido Uno', 'Repetido Dos', 'Ya Enviado']
    .map((x) => tema(`Tema ${x}`, 'Alfa'));
  const k = (n) => B.claveDeTema(ts[n]);
  const reg = (...candidatos) => ({ fecha: 'x', candidatos });
  const buscados = new Map([
    [k(0), reg(cand(50, 'Tema Enviado', 'Alfa'))], [k(3), reg(cand(3, 'Tema Listo', 'Alfa'))], [k(4), reg(cand(4, 'Nada Que Ver', 'Gama'))],
    [k(6), reg(cand(6, 'Tema Querido Por Id', 'Alfa'))], [k(7), reg(cand(7, 'Tema Contado Por Id', 'Alfa'))], [k(8), reg(cand(8, 'Tema Parcial Por Id', 'Alfa'))],
    [k(9), reg(cand(9, 'Tema Repetido Uno', 'Alfa'))], [k(10), reg(cand(9, 'Tema Repetido Dos', 'Alfa'))], [k(11), reg(cand(50, 'Tema Ya Enviado', 'Alfa'))],
  ]);
  const p = B.plan(ts, {
    indice: B.indiceDeEscuchas({ temas: [[id(2), 'Tema Contado', 'Alfa']], dias: { d: dia([0, 9, 3]) } }, null),
    likes: B.indiceDeLikes([{ track: { id: id(1), name: 'Tema Querido', artists: [{ name: 'Alfa' }] } }, { track: { id: id(6), name: 'Con otro nombre', artists: [{ name: 'Alfa' }] } }]),
    buscados, enviados: new Set([k(0)]), plays: { tracks: { [id(7)]: [3, 500], [id(8)]: [9, 100, 'p'] } },
  });
  const nombres = (l) => l.map((x) => (x.tema || x)[0].replace('Tema ', ''));
  igual('4a cada tema en su grupo', [nombres(p.enviados), nombres(p.conLike), nombres(p.escuchados), nombres(p.listos), nombres(p.noEncontrados), nombres(p.porBuscar)],
    [['Enviado'], ['Querido', 'Querido Por Id'], ['Contado', 'Contado Por Id'], ['Listo', 'Parcial Por Id', 'Repetido Uno'], ['Perdido'], ['Pendiente']]);
  const suma = ['enviados', 'conLike', 'escuchados', 'listos', 'noEncontrados', 'porBuscar'].reduce((n, g) => n + p[g].length, 0);
  igual('4b la suma = el total; la misma pista cuenta una vez, y la ya enviada no vuelve', [suma, p.total], [10, 10]);
  igual('4c la fila repetida lleva las dos claves', p.listos[2].claves, [k(9), k(10)]);
  igual('4d sin nada, todo por buscar', B.plan(ts).porBuscar.length, 12);
  igual('4e nada seleccionado', B.plan([]).total, 0);
  const muestra = [tema('a', 'x', 1980, 1), tema('b', 'x', 1980, 10), tema('c', 'x', 1981, 11), tema('d', 'x', 1981, 50), tema('e', 'x', 1981, 51), tema('f', 'x', 1982, 100)];
  const sel = (o) => B.seleccionar(muestra, o).map((t) => t[0]).join('');
  igual('4f los rangos y el año', [sel(), sel({ rango: 'medio' }), sel({ rango: 'top10' }), sel({ rango: 'todo' }), sel({ rango: 'todo', anio: 1981 })], ['ef', 'cd', 'ab', 'abcdef', 'cde']);

  // Los textos.
  const g = (total, o) => B.textoCuenta({ total, ...Object.fromEntries(['conLike', 'escuchados', 'enviados', 'listos', 'noEncontrados', 'porBuscar'].map((x) => [x, Array(o[x] || 0)])) });
  igual('4g la cuenta, sin las partes en 0', g(1613, { conLike: 12, escuchados: 30, listos: 50, noEncontrados: 4, porBuscar: 1517 }),
    '1613 temas · 12 con me gusta · 30 ya escuchados · 50 encontrados · 4 no están en Spotify o no se reconocen · faltan 1517 por buscar.');
  igual('4h en singular', g(4, { escuchados: 1, enviados: 1, listos: 1, noEncontrados: 0, porBuscar: 1 }), '4 temas · 1 ya escuchado · 1 ya en una playlist · 1 encontrado · falta 1 por buscar.');
  igual('4i el corte', B.textoCorte({ tipo: 'error', busquedas: 5 }), 'Spotify dejó de contestar después de 5 búsquedas. Lo encontrado queda guardado: sigue mañana desde aquí.');
  igual('4j los nombres', [B.nombreSugerido({ decada: 1980, anio: null, rango: 'joyitas' }), B.nombreSugerido({ decada: 1980, anio: 1984, rango: 'joyitas' }), B.nombreSugerido({ decada: 2000, anio: null, rango: 'top10' })],
    ['Billboard 80s · joyitas', 'Billboard 1984 · joyitas', 'Billboard 2000s · top 10']);
  igual('4k la clave de la selección', [B.claveDeSeleccion({ decada: 1980, anio: null, rango: 'joyitas' }), B.claveDeSeleccion({ decada: 1980, anio: 1984, rango: 'todo' })], ['1980|todo|joyitas', '1980|1984|todo']);
}

if (B && T) {
  // ── 5. la tanda ────────────────────────────────────────────────────────────
  const temas = Array.from({ length: 6 }, (_, n) => tema(`Tema Buscado ${n}`, 'Alfa'));
  const pista = (n) => ({ id: id(n), name: `Tema ${n}`, artists: [{ name: 'Alfa' }], album: { name: 'Disco', images: [{ url: 'g', width: 640 }, { url: 'c', width: 64 }] } });
  const buena = (n) => ({ tracks: { items: [pista(n)] } });
  // Todo lo que pasa, en orden: así se ve que se guarda ANTES de pedir el siguiente.
  async function correr(o = {}) {
    const hechos = [], guardado = o.guardado || new Map(), opciones = [];
    let n = 0;
    const r = await T.buscarTanda({
      temas, cuantas: o.cuantas ?? temas.length,
      pedir: async (url, op) => { const cual = n++; hechos.push(`pide ${cual}`); opciones.push([url, op]); return o.responde ? o.responde(cual) : buena(cual); },
      guardar: async (c, reg) => { if (o.guardaMal) throw new Error('lleno'); guardado.set(c, reg); hechos.push(`guarda ${guardado.size - 1}`); },
      leer: async (c) => guardado.get(c) || null,
      esperar: async (ms) => { hechos.push(`espera ${ms}`); },
      seguir: () => (o.seguir ? o.seguir(guardado) : true),
      candados: o.candados,
    });
    return { r, hechos, guardado, opciones, pedidas: n };
  }
  const a = await correr({ cuantas: 3 });
  igual('5a guarda cada una antes de pedir la siguiente, con la pausa', a.hechos, ['pide 0', 'guarda 0', 'espera 120', 'pide 1', 'guarda 1', 'espera 120', 'pide 2', 'guarda 2']);
  igual('5b sin corte', a.r, { busquedas: 3, corte: null });
  igual('5c la petición: 10 pistas y ningún reintento', a.opciones[0], [`/search?q=${encodeURIComponent('track:"Tema Buscado 0" artist:"Alfa"')}&type=track&limit=10`, { _maxRetries: 0 }]);
  igual('5d lo que se guarda es lo que contestó Spotify', a.guardado.get(B.claveDeTema(temas[0])).candidatos, [{ id: id(0), n: 'Tema 0', a: ['Alfa'], al: 'Disco', img: 'c' }]);
  const falla = (error) => (n) => { if (n === 2) throw error; return buena(n); };
  const e429 = await correr({ responde: falla(new Error('Spotify 429')) });
  igual('5e un 429 en la tercera: 3 pedidas, 2 guardadas, nada después', [e429.pedidas, e429.guardado.size, e429.r.corte.tipo, e429.r.corte.busquedas, e429.r.corte.error.message], [3, 2, 'error', 3, 'Spotify 429']);
  const vacia = await correr({ cuantas: 1, responde: () => ({ tracks: { items: [] } }) });
  igual('5f una respuesta vacía SÍ se guarda', [vacia.guardado.size, [...vacia.guardado.values()][0].candidatos, vacia.r.corte], [1, [], null]);
  for (const [que, resp] of [['null', null], ['sin tracks', {}], ['items que no es una lista', { tracks: { items: {} } }]]) {
    const x = await correr({ responde: () => resp });
    igual(`5g una respuesta ilegible (${que}) no se guarda y corta`, [x.pedidas, x.guardado.size, x.r.corte?.tipo], [1, 0, 'error']);
  }
  const parada = await correr({ seguir: (g) => g.size < 2 });
  igual('5h «Parar»: lo que ya llegó queda guardado', [parada.pedidas, parada.guardado.size, parada.r.corte], [2, 2, { tipo: 'parada', busquedas: 2 }]);
  const lleno = await correr({ guardaMal: true });
  igual('5i si guardar falla, no se sigue gastando', [lleno.pedidas, lleno.r.corte.tipo], [1, 'guardado']);
  const guardado = new Map(a.guardado);
  const segunda = await correr({ guardado, cuantas: 3 });
  igual('5j una segunda tanda no repite nada', segunda.opciones.map(([u]) => decodeURIComponent(u).match(/Buscado (\d)/)[1]), ['3', '4', '5']);
  const ocupado = await correr({ candados: { request: async (n, op, f) => f(null) } });
  igual('5k con otra pestaña buscando, 0 búsquedas', [ocupado.pedidas, ocupado.r.ocupado], [0, true]);
  let pedido = null;
  const libre = await correr({ cuantas: 1, candados: { request: async (n, op, f) => { pedido = [n, op]; return f({}); } } });
  igual('5l con el candado libre, busca', [libre.pedidas, pedido], [1, ['fonoteca-billboard', { ifAvailable: true }]]);
}

// ── 8. T163 ──────────────────────────────────────────────────────────────────
if (B) {
  // `S` seguro, `D` dudoso, `+v` otra versión; `null`, ninguno.
  const que = (t, ...cs) => { const r = B.elegirCandidato(t, cs); return r && `${r.pista.id.slice(-1)}${r.dudoso ? 'D' : 'S'}${r.otraVersion ? '+v' : ''}`; };
  const uno = (titulo, nombre, artista = 'Alfa', ...suyos) => que(tema(titulo, artista), cand(1, nombre, ...(suyos.length ? suyos : [artista])));
  for (const [caso, sale, esperado] of [
    // El título.
    ['«&» es «and»', uno('Zeta & Omega', 'Zeta And Omega'), '1S'], ['«and» es «&»', uno('Zeta And Omega', 'Zeta & Omega'), '1S'],
    ["«'n'» es «and»", uno("Zeta 'N' Omega", 'Zeta and Omega'), '1S'], ['una «N» sin apóstrofo no es «and»', uno('Grupo N', 'Grupo And'), null],
    ['sin puntos', uno('Tema A.B.', 'Tema AB'), '1S'], ['sin espacios', uno('Par Alfa', 'Paralfa'), '1S'], ['otra palabra pegada', uno('Par Alfa', 'Paralfar'), null],
    ['el paréntesis suelto', uno('Tema (De La Zeta)', 'Tema De La Zeta'), '1S'],
    ['tapado', uno('Zorro', 'Z*rro'), '1S'], ['tapado en el pedido', uno('Z**ro Uno', 'Zorro Uno'), '1S'], ['tapado y otra letra', uno('Zorro', 'Z*rra'), null],
    ['tapado y otro largo', uno('Zorro', 'Z*rros'), null], ['tapado corto', uno('Oso', 'O*o'), null], ['todo tapado', uno('Zorro', '*****'), null],
    ['una palabra con coletilla', uno('Tema', 'Tema - Radio Version'), '1S'], ['una palabra con coletilla entre paréntesis', uno('Tema', 'Tema (Radio Mix)'), '1S'],
    ['una palabra y otra más', uno('Tema', 'Tema Loco'), null], ['una palabra, otra más y coletilla', uno('Tema', 'Tema Loco - Radio Version'), null],
    ['la coletilla no es de versión', uno('Tema', 'Tema - Loco'), null],
    // El artista.
    ['sin guion', uno('Tema Uno', 'Tema Uno', '77-ers', '77ers'), '1S'], ['apóstrofo y asterisco', uno('Tema Uno', 'Tema Uno', "'N Alfa", '*NALFA'), '1S'],
    ['sin «The»', uno('Tema Uno', 'Tema Uno', 'The Zetaomega', 'Zeta Omega'), '1S'],
    ['los dos de la barra', uno('Tema Uno', 'Tema Uno', 'Alfa/BTA Featuring Gama', 'BTA', 'Gama'), '1S'],
    ['parecido a uno, con otro al lado', uno('Tema Uno', 'Tema Uno', 'Zetamegax', 'Zetamegas', 'Persona Larga Distinta'), '1S'],
    ['contención de dos palabras', uno('Tema Uno', 'Tema Uno', 'Alfa Beta', 'Alfa Beta Cosmos'), '1S'],
    ['una palabra sola contenida', uno('Tema Uno', 'Tema Uno', 'Alfa', 'Alfa Cosmos'), '1D'], ['al revés', uno('Tema Uno', 'Tema Uno', 'Alfa Cosmos', 'Alfa'), '1D'],
    ['«The» no cuenta como palabra', uno('Tema Uno', 'Tema Uno', 'The Alfa', 'The Alfa Cosmos'), '1D'],
    ['una palabra sola y el invitado', uno('Tema Uno', 'Tema Uno', 'Alfa Featuring Gama', 'Alfa Cosmos', 'Gama'), '1S'],
    ['solo el invitado', uno('Tema Uno', 'Tema Uno', 'Alfa Featuring Gama Delta', 'Zeta', 'Gama Delta'), '1D'],
    ['nadie', uno('Tema Uno', 'Tema Uno', 'Alfa Featuring Gama', 'Zeta', 'Omega'), null],
    ['el unido con «x»', uno('Tema Uno', 'Tema Uno', 'Alfa Uno x Beta', 'Alfa Uno'), '1S'], ['el segundo de la «x» es un invitado', uno('Tema Uno', 'Tema Uno', 'Alfa x Beta Dos', 'Beta Dos'), '1D'],
    ['igual sin puntuación, con un invitado que el tema no tiene', uno('Tema Uno', 'Tema Uno - Feat. Zeta', "A'lfa", 'Alfa'), '1D'],
    ['igual sin puntuación, con su invitado', uno('Tema Uno', 'Tema Uno (feat. Zeta)', "A'lfa Featuring Zeta", 'Alfa', 'Zeta'), '1S'],
    // Imitaciones.
    ['una banda tributo', uno('Tema Uno', 'Tema Uno', 'Alfa Beta', 'Alfa Beta Tribute Band'), null], ['karaoke', uno('Tema Uno', 'Tema Uno (Karaoke Version)'), null],
    ['al estilo de', uno('Tema Uno', 'Tema Uno (In The Style Of Alfa)'), null], ['popularizado por', uno('Tema Uno', 'Tema Uno (Made Popular By Alfa)'), null],
    ['una pista de acompañamiento', uno('Tema Uno', 'Tema Uno - Backing Track'), null], ['si el tema lo pide, entra', uno('Tribute Uno', 'Tribute Uno'), '1S'],
    ['«Atributo» no es un tributo', uno('Tema Uno', 'Tema Uno', 'Los Atributes', 'Los Atributes'), '1S'],
    // Otra versión.
    ['una versión sin marcador', uno('Tema Uno', 'Tema Uno - Fulano Soul Version'), '1S+v'], ['Radio Version no', uno('Tema Uno', 'Tema Uno - Radio Version'), '1S'],
    ['2011 Remaster no', uno('Tema Uno', 'Tema Uno - 2011 Remaster'), '1S'], ['Digitally Remastered no', uno('Tema Uno', 'Tema Uno (Digitally Remastered 1999)'), '1S'],
    ['la pide el título', uno('Tema Uno (Fulano Mix)', 'Tema Uno - Fulano Mix'), '1S'], ['Radio Edit avisa, como antes', uno('Tema Uno', 'Tema Uno - Radio Edit'), '1S+v'],
  ]) igual(`8a ${caso}`, sale, esperado);

  const T1 = tema('Tema Uno', 'Alfa');
  for (const [caso, sale, esperado] of [
    ['un seguro después de un dudoso', que(T1, cand(1, 'Tema Uno', 'Alfa Cosmos'), cand(2, 'Tema Uno', 'Alfa')), '2S'],
    ['un directo seguro antes que un estudio dudoso', que(T1, cand(1, 'Tema Uno', 'Alfa Cosmos'), cand(2, 'Tema Uno - Live', 'Alfa')), '2S+v'],
    ['el original antes que un remake con el mismo de invitado', que(T1, cand(1, 'Tema Uno', 'Zeta', 'Alfa'), cand(2, 'Tema Uno', 'Alfa')), '2S'],
    ['entre dos versiones, la menos lejana', que(T1, cand(1, 'Tema Uno - Fulano Remix', 'Alfa'), cand(2, 'Tema Uno - Radio Edit', 'Alfa')), '2S+v'],
    ['si todo empata, el orden de Spotify', que(T1, cand(1, 'Tema Uno', 'Alfa'), cand(2, 'Tema Uno', 'Alfa')), '1S'],
  ]) igual(`8b ${caso}`, sale, esperado);
  const pd = B.plan([T1], { buscados: new Map([[B.claveDeTema(T1), { candidatos: [cand(1, 'Tema Uno', 'Alfa Cosmos')] }]]) });
  igual('8c la fila del plan lleva `dudoso`', pd.listos.map((f) => [f.dudoso, f.otraVersion]), [[true, false]]);

  // Lo que ya conoces, escrito de la otra forma, no gasta una búsqueda.
  const conocido = (t, a) => B.indiceDeEscuchas(null, { artists: { [a]: [[t, 5, 1, id(1)]] } });
  igual('8d «&», «and» y los espacios, en tus escuchas', [B.veces(tema('Zeta & Omega', 'Alfa'), conocido('Zeta and Omega', 'Alfa')), B.veces(tema("Zeta 'N' Omega", 'Alfa'), conocido('Zeta & Omega', 'Alfa')),
    B.veces(tema('Par Alfa', 'Alfa'), conocido('Paralfa', 'Alfa')), B.veces(tema('Zeta & Omega', 'Alfa'), conocido('Zeta and Omega', 'Gama'))], [5, 5, 5, 0]);

  // Los artistas unidos con «X».
  const artistaQue = (a) => B.consulta(tema('Tema', a)).match(/artist:"([^"]*)"/)?.[1];
  for (const [entra, sale] of [
    ['Alfa x Beta', 'Alfa'], ['Alfa Uno X Beta x Gama', 'Alfa Uno'], ['Alfa X Beta Featuring Gama', 'Alfa'],
    ['Alfa Nas X', 'Alfa Nas X'], ['Alfa Nas X & Beta', 'Alfa Nas X'], ['Mia X Featuring Beta', 'Mia X'], ['Mia X With Beta', 'Mia X'], ['Mia X, Beta', 'Mia X'],
    ['Alfa X', 'Alfa X'], ['X Alfadores', 'X Alfadores'], ['Alfax Beta', 'Alfax Beta'],
  ]) igual(`8e se busca «${entra}»`, artistaQue(entra), sale);
  igual('8f `artistaPrincipal` no cambia: la usa el horneado', B.artistaPrincipal('Alfa x Beta'), 'Alfa x Beta');
  // La consulta de antes de T163, para contar cuántas cambian sobre el dato de verdad.
  const DECADAS_T163 = [1950, 1960, 1970, 1980, 1990, 2000, 2010, 2020];
  const { limpiaParaQuery } = await import(pathToFileURL(join(RAIZ, 'src/js/util/track-match.js')).href);
  let cambian = 0, total = 0, antes2010 = 0;
  for (const d of DECADAS_T163) for (const t of JSON.parse(readFileSync(join(RAIZ, `src/data/billboard/hot100-${d}.json`), 'utf8')).temas) {
    total++;
    if (B.consulta(t).endsWith(`artist:"${limpiaParaQuery(B.artistaPrincipal(t[1]))}"`)) continue;
    cambian++;
    if (d < 2010) antes2010++;
  }
  igual('8g cambian exactamente 105 búsquedas de 32.778, todas desde 2010', [cambian, total, antes2010], [105, 32778, 0]);

  // La cola.
  igual('8h el texto de un error que no es la cuota', B.textoCorte({ tipo: 'error', busquedas: 5, tema: tema('Tema', 'Alfa') }),
    'La búsqueda ha fallado con «Tema», de Alfa, después de 5 búsquedas. Ese tema queda para el final: puedes seguir buscando.');
  igual('8i sin tema (un 429), el de siempre', B.textoCorte({ tipo: 'error', busquedas: 5, tema: null }), 'Spotify dejó de contestar después de 5 búsquedas. Lo encontrado queda guardado: sigue mañana desde aquí.');
}
if (B && T) {
  const cola = [tema('Tema Cero', 'Alfa'), tema('Tema Malo', 'Alfa'), tema('Tema Dos', 'Alfa')];
  for (const status of [500, 429]) {
    let pedidas = 0;
    const r = await T.buscarTanda({
      temas: cola, esperar: async () => {}, seguir: () => true, guardar: async () => {},
      pedir: async (url) => { pedidas++; if (/Malo/.test(url)) throw Object.assign(new Error(`Spotify ${status}`), { status }); return { tracks: { items: [] } }; },
    });
    igual(`8j un ${status} para en el acto y dice qué tema fue`, [pedidas, r.corte.tipo, r.corte.busquedas, r.corte.error.status, r.corte.tema?.[0]], [2, 'error', 2, status, 'Tema Malo']);
  }
}

// ── 6. el dato horneado ──────────────────────────────────────────────────────
const CUENTAS = {
  1950: [925, 147, 358, 420], 1960: [6848, 1059, 2477, 3312], 1970: [5295, 940, 1969, 2386], 1980: [4113, 969, 1531, 1613],
  1990: [3421, 670, 1263, 1488], 2000: [3416, 591, 1325, 1500], 2010: [4429, 522, 1561, 2346], 2020: [4331, 414, 1611, 2306],
};
const comparar = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
for (const [decada, cuentas] of Object.entries(CUENTAS)) {
  const ruta = join(RAIZ, `src/data/billboard/hot100-${decada}.json`);
  let d = null;
  try { d = JSON.parse(readFileSync(ruta, 'utf8')); } catch { /* lo dice el assert */ }
  comprobar(`6a ${decada}: el archivo se lee`, Array.isArray(d?.temas), ruta);
  if (!Array.isArray(d?.temas)) continue;
  igual(`6b ${decada}: la cabecera`, [d.version, d.fuente, d.commit, d.hasta], [1, 'utdata/rwd-billboard-data', '5da0fc72b4ee82b8a29b495d7963ecfb4486412d', '2026-12-26']);
  const D = Number(decada);
  comprobar(`6c ${decada}: cada fila con su forma, su año y su puesto`, d.temas.every((t) => t.length === 5 && typeof t[0] === 'string' && t[0] && typeof t[1] === 'string' && t[1]
    && t[2] >= Math.max(D, 1958) && t[2] <= D + 9 && t[3] >= 1 && t[3] <= 100 && t[4] >= 1 && t.slice(2).every(Number.isInteger)));
  comprobar(`6d ${decada}: el orden`, d.temas.every((t, n) => { const a = d.temas[n - 1]; return !a || (a[3] - t[3] || t[4] - a[4] || comparar(a[0], t[0]) || comparar(a[1], t[1])) < 0; }));
  const en = (min, max) => d.temas.filter((t) => t[3] >= min && t[3] <= max).length;
  igual(`6e ${decada}: las cuentas`, [d.temas.length, en(1, 10), en(11, 50), en(51, 100)], cuentas);
  if (B) {
    const claves = new Set(d.temas.map(B.claveDeTema));
    comprobar(`6f ${decada}: sin claves repetidas`, claves.size === d.temas.length, `${d.temas.length - claves.size} repetidas`);
    const sin = d.temas.filter((t) => !/^track:"[^"]+" artist:"[^"]+"$/.test(B.consulta(t)));
    comprobar(`6g ${decada}: cada tema da una búsqueda con título y artista`, sin.length === 0, JSON.stringify(sin.slice(0, 5)));
  }
}
comprobar('6h la licencia de los datos va con ellos', existsSync(join(RAIZ, 'src/data/billboard/LICENCIA.md')) && /Copyright \(c\) 2019 UT Data/.test(readFileSync(join(RAIZ, 'src/data/billboard/LICENCIA.md'), 'utf8')));

// ── 7. lectura estática ──────────────────────────────────────────────────────
const leer = (f) => (existsSync(join(RAIZ, f)) ? readFileSync(join(RAIZ, f), 'utf8') : '');
const vista = leer('src/js/features/billboard.js').replace(/^\s*\/\/.*$/gm, '');
const cuerpo = (nombre) => (vista.match(new RegExp(`function ${nombre}\\([^)]*\\)\\s*\\{([\\s\\S]*?)\\n\\}`)) || [])[1] || '';
comprobar('7a existe la vista', !!vista);
for (const f of ['render', 'abrir']) comprobar(`7b ${f}() no busca ni pide playlists`, !!cuerpo(f) && !/buscarTanda|spotifyFetch|getOwnPlaylists|createPlaylist/.test(cuerpo(f)));
comprobar('7c nada de DELETE ni de borrar', !!vista && !/DELETE|removeTracks|unfollowPlaylist|removeLikedTracks|idbDel|removeItem/.test(vista));
comprobar('7d pregunta por la vigencia', /vigilarRuta\(\)/.test(vista));
const app = leer('src/js/app.js');
comprobar('7e app.js registra la ruta y el menú la enlaza', /registerRoute\('billboard', renderBillboard\);/.test(app) && app.includes('data-route="billboard" href="#billboard"'));
const C = await import(pathToFileURL(join(RAIZ, 'src/js/util/copia-completa.js')).href);
const L = await import(pathToFileURL(join(RAIZ, 'src/js/util/limpiar-cache.js')).href);
const censo = (clave) => { const c = C.CENSO.find((x) => x.clave === clave); return c && [c.donde, c.prefijo, c.porUsuario, c.clase, c.entra, c.fusion]; };
igual('7f el censo: lo buscado', censo('billboard_tema_v1_'), ['idb', true, null, 2, true, 'la tuya gana']);
igual('7g el censo: lo enviado', censo('billboard_enviados_v1'), ['ls', false, 'pref', 1, true, 'conjunto']);
igual('7h el censo: las playlists', censo('billboard_playlists_v1'), ['ls', false, 'pref', 1, true, 'mapa']);
for (const c of ['billboard_tema_v1_', 'billboard_enviados_v1', 'billboard_playlists_v1']) comprobar(`7i el _leeme de la copia nombra ${c}`, JSON.stringify(C.LEEME).includes(c));
comprobar('7j «Limpiar caché» conserva lo buscado, y lo dice', L.CONSERVAR_PREFIJOS.includes('billboard_tema_v1_') && /los temas de Billboard que ya buscaste/.test(L.LO_QUE_SE_CONSERVA));

{
  let cambio = null;
  try { cambio = execFileSync('git', ['-C', AQUI, 'diff', '--stat', '7448f1ba', '--', 'src/data/billboard'], { encoding: 'utf8' }); } catch { /* lo dice el assert */ }
  comprobar('7l T163 no toca el dato del Hot 100', cambio === '', cambio === null ? 'git diff falló' : cambio);
}

// T158: `scripts/gen-stats.py` salió de esta lista (ahora filtra a los artistas excluidos). Los otros cuatro siguen fijos.
// T169 (v=403): api.js suma SOLO `anadirLikePorId()` (la L del preview) y el parámetro `epoca` de `addToLikesCache()`. Se fija por su sha256;
// hasta v=402 era el de BASE.
// T172 (v=406): api.js suma el tope de 20 s de cada GET, la marca `pasajero` en sus errores y la identidad ya confirmada en `getCurrentUserId()`.
comprobar('7k src/js/api.js, el sha256 de T172', createHash('sha256').update(leer('src/js/api.js')).digest('hex') === 'ab771f599b7b417e78b46c997414df3fbbf00fc0582c9f9c757d56fec5f9fdea', 'cambió');
for (const f of ['src/js/util/resolver-tema.js', 'src/js/util/track-match.js', 'src/js/util/song-identity.js']) {
  let antes = null;
  try { antes = execFileSync('git', ['-C', AQUI, 'show', `${BASE}:${f}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); } catch { /* lo dice el assert */ }
  comprobar(`7k ${f} byte a byte como en ${BASE}`, antes !== null && leer(f) === antes, antes === null ? 'git show falló' : 'cambió');
}

console.log(`\n  ${ok} asserts OK, ${fallos} fallos`);
process.exit(fallos ? 1 : 0);
