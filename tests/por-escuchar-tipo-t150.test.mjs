// tests/por-escuchar-tipo-t150.test.mjs — «📚 Por escuchar»: los chips de tipo Todo / Álbumes / EPs / Singles (v=386, tanda 150)
//
// POR QUÉ ESTA SUITE EXISTE: desde v=301 «Guardar single» guarda en la biblioteca de álbumes, así que en «Por escuchar» se mezclan discos
// enteros con singles de una pista. La tanda 150 le pone los mismos cuatro chips que Novedades y Descubrir, con la MISMA regla:
// `releaseKind()` de `util/release-size.js`, importada (la regla de v=219). Spotify no tiene tipo «EP»: `album_type` solo vale
// album / single / compilation, y un EP es un `single` de 4 pistas o más.
//
// 🔴 El agujero que cierra la tabla 1: en el objeto álbum CRUDO de `/me/albums` (lo que da `getSavedAlbums()`), `type` es el tipo de
// OBJETO y vale siempre "album", también en un single. `releaseKind()` mira `type` antes que `album_type` (en descubrir le llega un
// lanzamiento recortado con `type: album_type`). Pasarle el álbum entero daría «álbum» para toda la biblioteca. Por eso cada álbum de
// esta suite lleva `type: 'album'`, como la API: si alguien vuelve a pasar `entrada.album` tal cual, la tabla se pone roja.
//
// Qué mira:
//   1. `tipoDe` en una tabla (álbum, recopilatorio, single de 1-3, single de 4 y 7, single sin total, sin álbum);
//   2. `coincideTipo` con los cuatro tipos y uno desconocido;
//   3. `cuentasPorTipo` contado a mano;
//   4. `textoCuenta`: sin tipo y con 'todo' da lo mismo que el de eaf5ee5 (sacado con `git show`) en toda una tabla; los textos nuevos;
//   5. conservación: el texto de `coincide` y `ordenar` igual que en eaf5ee5 (sha256) y `registro-escuchados.js` byte a byte;
//   6. lectura estática: el import de `releaseKind`, ningún umbral propio, y `openPorEscuchar()` sin `disco-chip` ni almacenamiento.
//
// `RAIZ_T150=<carpeta>` la corre contra otra copia del repo (p. ej. eaf5ee5, para verla en rojo). `git show` sale siempre del repo de
// este archivo.
//
// 🔴 Todo INVENTADO (el repo es público).

import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const raiz = process.env.RAIZ_T150 || repo;
const BASE = 'eaf5ee5';
let pasaron = 0, fallaron = 0;
function ok(cond, nombre) {
  if (cond) { pasaron++; console.log(`  ✓ ${nombre}`); }
  else { fallaron++; console.log(`  ✗ ${nombre}`); }
}
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const leer = (rel) => { const p = join(raiz, rel); return existsSync(p) ? readFileSync(p, 'utf8') : ''; };
const deLaBase = (rel) => execFileSync('git', ['-C', repo, 'show', `${BASE}:${rel}`], { encoding: 'utf8' });
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

let vista = {};
try { vista = await import(pathToFileURL(join(raiz, 'src/js/util/por-escuchar-vista.js')).href); } catch (e) { console.log(`  (no se pudo cargar por-escuchar-vista.js: ${e.message})`); }
const { releaseKind } = await import(pathToFileURL(join(raiz, 'src/js/util/release-size.js')).href);

// Llama sin tirar: contra la base las funciones no existen y cada assert tiene que dar rojo, no cortar la suite.
const llamar = (nombre, ...args) => { try { return typeof vista[nombre] === 'function' ? vista[nombre](...args) : undefined; } catch (e) { return `TIRÓ: ${e.message}`; } };

// Una entrada como las de `pendientesDeBiblioteca()`, con el álbum como lo manda `/me/albums`: `type: 'album'` SIEMPRE.
const E = (id, album_type, total_tracks) => {
  const album = { type: 'album', id, name: `Disco ${id} Inventado`, album_type, artists: [{ name: 'Banda Inventada' }], release_date: '2020' };
  if (total_tracks !== undefined) album.total_tracks = total_tracks;
  return { addedAt: '2026-01-01T00:00:00Z', album };
};

console.log('0. las constantes');
ok(igual(vista.TIPOS_POR_ESCUCHAR, ['todo', 'album', 'ep', 'single']), `TIPOS_POR_ESCUCHAR = todo, album, ep, single (${vista.TIPOS_POR_ESCUCHAR})`);
ok(vista.TIPO_POR_DEFECTO === 'todo', `TIPO_POR_DEFECTO = todo (${vista.TIPO_POR_DEFECTO})`);

console.log('1. tipoDe');
{
  const tabla = [
    [E('a12', 'album', 12), 'album', 'album de 12 pistas → álbum'],
    [E('a1', 'album', 1), 'album', 'album de 1 pista → álbum (el tipo manda)'],
    [E('c20', 'compilation', 20), 'album', 'compilation → álbum'],
    [E('s1', 'single', 1), 'single', 'single de 1 → single'],
    [E('s2', 'single', 2), 'single', 'single de 2 → single'],
    [E('s3', 'single', 3), 'single', 'single de 3 → single'],
    [E('s4', 'single', 4), 'ep', 'single de 4 → EP'],
    [E('s7', 'single', 7), 'ep', 'single de 7 → EP'],
  ];
  for (const [e, esperado, nombre] of tabla) ok(llamar('tipoDe', e) === esperado, `${nombre} (${llamar('tipoDe', e)})`);
  // 🔴 El agujero: `type: 'album'` (el tipo de objeto) no tiene que tapar el `album_type`.
  ok(tabla.filter(([e]) => e.album.album_type === 'single').every(([e]) => ['single', 'ep'].includes(llamar('tipoDe', e))),
    'ningún single con `type: "album"` (como lo manda /me/albums) sale como álbum');
  const sinTotal = E('sx', 'single');
  ok(llamar('tipoDe', sinTotal) === releaseKind({ album_type: 'single' }) && llamar('tipoDe', sinTotal) === 'single',
    `single sin total_tracks → lo que da releaseKind: single (${llamar('tipoDe', sinTotal)})`);
  const r1 = llamar('tipoDe', { addedAt: '' });
  const r2 = llamar('tipoDe', undefined);
  ok(typeof r1 === 'string' && !r1.startsWith('TIRÓ') && typeof r2 === 'string' && !r2.startsWith('TIRÓ'), `sin álbum no tira (${r1}, ${r2})`);
  ok(['album', 'ep', 'single'].includes(r1), `sin álbum da uno de los tres tipos (${r1})`);
}

console.log('2. coincideTipo');
{
  const al = E('a', 'album', 10), ep = E('e', 'single', 5), si = E('s', 'single', 1);
  ok(llamar('coincideTipo', al, 'todo') === true && llamar('coincideTipo', ep, 'todo') === true && llamar('coincideTipo', si, 'todo') === true, '«todo» deja pasar a los tres');
  ok(llamar('coincideTipo', al, 'album') === true && llamar('coincideTipo', ep, 'album') === false && llamar('coincideTipo', si, 'album') === false, '«album» solo al álbum');
  ok(llamar('coincideTipo', al, 'ep') === false && llamar('coincideTipo', ep, 'ep') === true && llamar('coincideTipo', si, 'ep') === false, '«ep» solo al EP');
  ok(llamar('coincideTipo', al, 'single') === false && llamar('coincideTipo', ep, 'single') === false && llamar('coincideTipo', si, 'single') === true, '«single» solo al single');
  ok(llamar('coincideTipo', si, 'cualquiera') === true && llamar('coincideTipo', al, undefined) === true, 'un tipo desconocido (o ninguno) = todo');
}

console.log('3. cuentasPorTipo');
{
  // 12 contadas a mano: álbumes a1 a2 c1 (3, uno es recopilatorio); EPs e4 e6 e9 (3); singles s1 s2 s3 s1b sx s0 (6; sx sin total, s0 con 0).
  const lista = [
    E('a1', 'album', 11), E('s1', 'single', 1), E('e4', 'single', 4), E('c1', 'compilation', 18), E('s2', 'single', 2), E('sx', 'single'),
    E('e6', 'single', 6), E('a2', 'album', 3), E('s3', 'single', 3), E('e9', 'single', 9), E('s1b', 'single', 1), E('s0', 'single', 0),
  ];
  ok(igual(llamar('cuentasPorTipo', lista), { todo: 12, album: 3, ep: 3, single: 6 }), `12 entradas: todo 12, álbum 3, EP 3, single 6 (${JSON.stringify(llamar('cuentasPorTipo', lista))})`);
  const c = llamar('cuentasPorTipo', lista);
  ok(c && c.todo === lista.length && c.album + c.ep + c.single === c.todo, '«todo» es el largo de la lista y la suma de los tres');
  ok(igual(llamar('cuentasPorTipo', []), { todo: 0, album: 0, ep: 0, single: 0 }), 'vacía → ceros');
  ok(igual(llamar('cuentasPorTipo', undefined), { todo: 0, album: 0, ep: 0, single: 0 }), 'sin lista → ceros');
}

console.log('4. textoCuenta');
{
  // La de eaf5ee5, sacada con `git show` (no usa imports: se arma con su texto).
  const fuenteBase = deLaBase('src/js/util/por-escuchar-vista.js');
  const lb = fuenteBase.split('\n');
  const a = lb.findIndex((l) => l.startsWith('export function textoCuenta('));
  const b = lb.findIndex((l, k) => k > a && l === '}');
  const textoBase = new Function(`${lb.slice(a, b + 1).join('\n').replace(/^export /, '')}\nreturn textoCuenta;`)();
  const NS = [0, 1, 2, 40, 1234, 12345], MS = [1, 40, 12345], TEXTOS = ['', '   ', 'luna', '  luna   llena ', undefined, 'Rock’n'];
  let combos = 0, malSin = [], malTodo = [], malRaro = [];
  for (const n of NS) for (const m of MS) for (const t of TEXTOS) {
    combos++;
    const esperado = textoBase(n, m, t);
    if (llamar('textoCuenta', n, m, t) !== esperado) malSin.push(`${n}/${m}/${t}`);
    if (llamar('textoCuenta', n, m, t, 'todo') !== esperado) malTodo.push(`${n}/${m}/${t}`);
    if (llamar('textoCuenta', n, m, t, 'otra-cosa') !== esperado) malRaro.push(`${n}/${m}/${t}`);
  }
  ok(malSin.length === 0, `sin tipo: igual que la de ${BASE} en las ${combos} combinaciones (${malSin.length} distintas)`);
  ok(malTodo.length === 0, `con «todo»: igual que la de ${BASE} en las ${combos} combinaciones (${malTodo.length} distintas)`);
  ok(malRaro.length === 0, `con un tipo desconocido: igual que la de ${BASE} (${malRaro.length} distintas)`);

  const T = (...args) => llamar('textoCuenta', ...args);
  // Sin texto, con un tipo.
  ok(T(5, 40, '', 'single') === 'Singles: 5 de 40.', `single, sin texto («${T(5, 40, '', 'single')}»)`);
  ok(T(1, 40, '', 'single') === 'Singles: 1 de 40.', `single, uno: el plural del chip («${T(1, 40, '', 'single')}»)`);
  ok(T(3, 40, '   ', 'album') === 'Álbumes: 3 de 40.', `álbum, solo espacios = sin texto («${T(3, 40, '   ', 'album')}»)`);
  ok(T(2, 40, undefined, 'ep') === 'EPs: 2 de 40.', `EP, sin texto («${T(2, 40, undefined, 'ep')}»)`);
  ok(T(1234, 12345, '', 'album') === 'Álbumes: 1234 de 12.345.', `con separador de miles como el de hoy («${T(1234, 12345, '', 'album')}»)`);
  // Con texto y un tipo.
  ok(T(2, 40, 'luna', 'ep') === 'EPs con «luna»: 2 de 40.', `EP con texto («${T(2, 40, 'luna', 'ep')}»)`);
  ok(T(1, 9, '  luna   llena ', 'single') === 'Singles con «luna llena»: 1 de 9.', `single con texto, espacios colapsados («${T(1, 9, '  luna   llena ', 'single')}»)`);
  ok(T(4, 40, 'x', 'album') === 'Álbumes con «x»: 4 de 40.', `álbum con texto («${T(4, 40, 'x', 'album')}»)`);
  // Ninguno.
  ok(T(0, 40, 'zzz', 'single') === 'Ningún single coincide con «zzz».', `single, 0 con texto («${T(0, 40, 'zzz', 'single')}»)`);
  ok(T(0, 40, 'zzz', 'album') === 'Ningún álbum coincide con «zzz».', `álbum, 0 con texto («${T(0, 40, 'zzz', 'album')}»)`);
  ok(T(0, 40, 'zzz', 'ep') === 'Ningún EP coincide con «zzz».', `EP, 0 con texto («${T(0, 40, 'zzz', 'ep')}»)`);
  ok(T(0, 40, '', 'single') === 'No te queda ningún single por escuchar.', `single, 0 sin texto («${T(0, 40, '', 'single')}»)`);
  ok(T(0, 40, '', 'album') === 'No te queda ningún álbum por escuchar.', `álbum, 0 sin texto («${T(0, 40, '', 'album')}»)`);
  ok(T(0, 40, '  ', 'ep') === 'No te queda ningún EP por escuchar.', `EP, 0 con solo espacios («${T(0, 40, '  ', 'ep')}»)`);
}

console.log('5. conservación');
{
  const tramo = (fuente, cabeza) => {
    const l = fuente.split('\n');
    const a = l.findIndex((x) => x.startsWith(cabeza));
    const b = l.findIndex((x, k) => k > a && x === '}');
    return a >= 0 ? l.slice(a, b + 1).join('\n') : '';
  };
  const hoy = leer('src/js/util/por-escuchar-vista.js');
  const base = deLaBase('src/js/util/por-escuchar-vista.js');
  for (const cabeza of ['export function coincide(', 'export function ordenar(']) {
    const t = tramo(hoy, cabeza), tb = tramo(base, cabeza);
    ok(t && tb && sha(t) === sha(tb), `${cabeza.slice(16, -1)}: el mismo sha256 que en ${BASE} (${sha(tb).slice(0, 12)}…)`);
  }
  for (const linea of ["export const ORDENES_POR_ESCUCHAR = ['guardado-nuevo', 'guardado-viejo', 'lanzamiento-nuevo', 'lanzamiento-viejo'];", "export const ORDEN_POR_DEFECTO = 'guardado-nuevo';"]) {
    ok(hoy.split('\n').includes(linea) && base.split('\n').includes(linea), `sin cambiar: ${linea.slice(13, 40)}…`);
  }
  const reg = leer('src/js/util/registro-escuchados.js');
  ok(reg.length > 0 && reg === deLaBase('src/js/util/registro-escuchados.js'), `registro-escuchados.js igual byte a byte que en ${BASE}`);
  ok(reg.length > 0 && !reg.split('\n').some((l) => /^\s*import\b/.test(l)), 'registro-escuchados.js sigue sin imports');
}

console.log('6. lectura estática');
{
  const src = leer('src/js/util/por-escuchar-vista.js');
  const sinComentarios = src.replace(/^\s*\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/^import \{ releaseKind \} from '\.\/release-size\.js';$/m.test(src), 'por-escuchar-vista.js importa releaseKind de ./release-size.js');
  ok(src.length > 0 && !/>=\s*4\b/.test(sinComentarios) && !/EP_MIN_TRACKS/.test(sinComentarios), 'sin umbral propio: ni «>= 4» ni EP_MIN_TRACKS');
  ok(src.length > 0 && !/\b(document|window|fetch|indexedDB|localStorage)\b/.test(sinComentarios), 'sigue pura: sin DOM, red ni almacenamiento');
  const rs = leer('src/js/util/release-size.js');
  ok(rs === deLaBase('src/js/util/release-size.js'), `release-size.js (releaseKind y EP_MIN_TRACKS) igual que en ${BASE}`);

  const srcL = leer('src/js/features/listened.js');
  const lineas = srcL.split('\n');
  const i0 = lineas.findIndex((l) => l.startsWith('function openPorEscuchar('));
  const i1 = lineas.findIndex((l, k) => k > i0 && l === '}');
  const cuerpo = i0 >= 0 ? lineas.slice(i0, i1 + 1).join('\n') : '';
  const cuerpoSinComentarios = cuerpo.replace(/^\s*\/\/.*$/gm, '');
  ok(cuerpo.length > 0, 'encontré openPorEscuchar()');
  ok(/import \{[^}]*\bcoincideTipo\b[^}]*\} from '\.\.\/util\/por-escuchar-vista\.js'/.test(srcL) && /import \{[^}]*\bcuentasPorTipo\b[^}]*\} from '\.\.\/util\/por-escuchar-vista\.js'/.test(srcL),
    'listened.js importa coincideTipo y cuentasPorTipo del módulo');
  ok(cuerpo.includes('porescuchar-tipos') && cuerpo.includes('porescuchar-chip') && cuerpo.includes('data-tipo') && cuerpo.includes('aria-pressed'), 'los chips: .porescuchar-tipos, .porescuchar-chip, data-tipo y aria-pressed');
  ok(cuerpo.length > 0 && !cuerpo.includes('disco-chip') && !cuerpo.includes('covers-chip'), 'openPorEscuchar() no usa .disco-chip ni .covers-chip');
  ok(cuerpo.length > 0 && !/localStorage|sessionStorage|indexedDB|idbSet|idbGet|idbDel|prefKey/.test(cuerpoSinComentarios), 'openPorEscuchar() no guarda nada (ni localStorage ni IndexedDB)');
  ok(/coincideTipo\(/.test(cuerpoSinComentarios) && /cuentasPorTipo\(/.test(cuerpoSinComentarios), 'openPorEscuchar() usa coincideTipo y cuentasPorTipo');
  ok(cuerpo.length > 0 && !/releaseKind|album_type|total_tracks\s*[<>]/.test(cuerpoSinComentarios), 'openPorEscuchar() no decide el tipo por su cuenta');

  const css = leer('src/css/components.css');
  const regla = (sel) => { const i = css.indexOf(`${sel} {`); return i >= 0 ? css.slice(i, css.indexOf('}', i) + 1) : ''; };
  const elegido = regla('.porescuchar-tipos .porescuchar-chip.is-on') || regla('.porescuchar-tipos .porescuchar-chip[aria-pressed="true"]');
  ok(elegido.includes('var(--color-surface)') && elegido.includes('var(--color-text)') && /box-shadow:\s*0 0 0 2px var\(--color-accent\)/.test(elegido) && /border-color:\s*var\(--color-accent\)/.test(elegido),
    'el chip elegido: el anillo del acento sobre --color-surface con --color-text (el molde de .covers-chip.is-on)');
  ok(elegido.length > 0 && !/color:\s*(white|#fff\b|#ffffff)/i.test(elegido) && !/background(-color)?:\s*var\(--color-accent\)/.test(elegido), 'nada blanco sobre el acento');
}

console.log(`\n${pasaron} asserts OK · ${fallaron} fallaron`);
process.exit(fallaron ? 1 : 0);
