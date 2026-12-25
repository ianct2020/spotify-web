// Tanda 152 (v=388): el botón de orden elegido (`.sort-btn.sort-active`) de `#listened`, `#byartist` y `#genre`, con el anillo POR AFUERA.
//
// Hasta v=387 el elegido pintaba blanco sobre el acento (`background: var(--color-accent); color: white`), la misma cuenta que
// `.covers-chip.is-on` antes de v=290 y `.disco-chip.is-on` antes de v=387: no pasaba AA (4,5:1) en Ámbar ni en Aguamarina. Desde v=388,
// el molde de «Solo los de tu biblioteca» (`.btn.listened-chip-biblioteca.is-on`, v=363), su vecino en la fila de `#listened`:
// `--color-surface` de fondo, `--color-text` de texto, `border-color` y `box-shadow: 0 0 0 2px` del acento. POR AFUERA (no `inset` como
// en la T151): la fila no tiene `overflow` y deja 6 px entre botones; medido en las tres vistas, se ve el 100 % del anillo.
//
// Lo que mira, leyendo `src/css/components.css` (y `main.css`, que carga después) y `PRESETS`/`expandTheme` de `src/js/ui/theme-panel.js`:
//   1. la regla `.sort-btn.sort-active` existe UNA vez en las hojas, va dentro del bloque `/* T152 (v=388): `, sin blanco ni el acento a
//      secas de fondo; con `--color-surface`, `--color-text`, `border-color` del acento y un `box-shadow` de 2 px del acento SIN `inset`;
//   2. no toca el tamaño (ni relleno, ni borde, ni letra, ni ancho/alto, ni margen, ni `outline`);
//   3. va DESPUÉS de `.btn-secondary:hover` en `components.css` (misma especificidad, 0,2,0), y `main.css` no tiene reglas de
//      `.btn-secondary:hover` ni de `.sort-active`;
//   4. el contraste (WCAG 2.x) del texto del elegido y del no elegido (el `.btn-secondary` de siempre) en los cuatro presets, ≥ 4,5. Los
//      colores salen de las reglas de la hoja. El botón es OPACO (su fondo es `--color-surface`): no hace falta componer el texto con lo de
//      atrás. Lo que hay detrás de la fila es `--color-bg` del `body` (medido: ningún ancestro de la fila tiene fondo);
//   5. el anillo (el acento contra lo que lo rodea, `--color-bg`; y contra `--color-surface`, por si acaso) se MIDE y se imprime, no se
//      afirma: no es texto (la regla de v=363);
//   6. conservación: `components.css` con el bloque T152 vuelto a la regla de antes y el comentario de los chips de «📚 Por escuchar»
//      (~2531) vuelto a su texto de antes da el `sha256` de a201195 (`git show`); `listened.js`, `by-artist.js`, `by-genre.js`, `skips.js`,
//      `zero-plays.js` y `main.css`, byte a byte como en a201195.
//
// `RAIZ_T152=<carpeta>` lo corre contra otra copia del repo (p. ej. a201195, para verlo en rojo). `git show` sale siempre del repo de
// este archivo.

import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const raiz = process.env.RAIZ_T152 || repo;
const BASE = 'a201195';
let pasaron = 0, fallaron = 0;
function ok(cond, nombre) {
  if (cond) { pasaron++; console.log(`  ✓ ${nombre}`); }
  else { fallaron++; console.log(`  ✗ ${nombre}`); }
}
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const leer = (rel) => { const p = join(raiz, rel); return existsSync(p) ? readFileSync(p, 'utf8') : ''; };
const deLaBase = (rel) => execFileSync('git', ['-C', repo, 'show', `${BASE}:${rel}`], { encoding: 'utf8' });
const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '');

// theme-panel.js importa DOM (modal-stack, toast…). Con este mínimo carga en Node (el de `tema-contraste.test.mjs`).
const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } };
globalThis.document = {
  addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
  documentElement: { style: { setProperty() {}, removeProperty() {} } },
  body: {}, querySelector: () => null, getElementById: () => null,
};
globalThis.CustomEvent = class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
globalThis.window = globalThis;
const { PRESETS, expandTheme } = await import(pathToFileURL(join(raiz, 'src/js/ui/theme-panel.js')).href);

const comp = leer('src/css/components.css');
const main = leer('src/css/main.css');
const declDe = (cuerpo) => Object.fromEntries(String(cuerpo).split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const i = d.indexOf(':'); return [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()]; }));
const RE_REGLA = /(?:^|\n)[ \t]*\.sort-btn\.sort-active[ \t]*\{([^}]*)\}/g;

// ── 1 · la regla ─────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('1 · la regla');
const reglas = [...sinComentarios(comp).matchAll(RE_REGLA)];
const enMain = [...sinComentarios(main).matchAll(RE_REGLA)];
ok(reglas.length === 1 && enMain.length === 0, `la regla \`.sort-btn.sort-active\` está UNA vez en las hojas (components.css: ${reglas.length}, main.css: ${enMain.length})`);
const cuerpo = reglas[0]?.[1] || '';
const decl = declDe(cuerpo);
console.log(`    la regla de hoy: { ${cuerpo.replace(/\s+/g, ' ').trim()} }`);
ok(/\/\* T152 \(v=388\): [\s\S]*?\*\/\s*\.sort-btn\.sort-active[ \t]*\{/.test(comp), 'va dentro de un bloque que empieza con `/* T152 (v=388): `');
ok(!/\bwhite\b|#fff\b|#ffffff\b/i.test(cuerpo), `sin blanco (\`white\`, \`#fff\`, \`#ffffff\`): «${cuerpo.replace(/\s+/g, ' ').trim()}»`);
ok(!/^var\(--color-accent\)$/.test(decl.background || '') && !/^var\(--color-accent\)$/.test(decl['background-color'] || ''), `el fondo no es el acento a secas (${decl.background ?? decl['background-color'] ?? '—'})`);
ok(decl.background === 'var(--color-surface)', `el fondo es \`var(--color-surface)\` (${decl.background ?? '—'})`);
ok(decl.color === 'var(--color-text)', `el texto es \`var(--color-text)\` (${decl.color ?? '—'})`);
ok(decl['border-color'] === 'var(--color-accent)', `el borde es \`var(--color-accent)\` (${decl['border-color'] ?? '—'})`);
const sombra = decl['box-shadow'] || '';
ok(/^0 0 0 2px var\(--color-accent\)$/.test(sombra), `un \`box-shadow: 0 0 0 2px\` del acento (${sombra || '—'})`);
ok(!/\binset\b/.test(sombra), `el anillo va por AFUERA, sin \`inset\` (${sombra || '—'})`);

// ── 2 · no toca el tamaño ────────────────────────────────────────────────────────────────────────────────────────────
console.log('2 · el tamaño');
const DE_TAMANO = /^(padding|border-width|border-top|border-right|border-bottom|border-left|border$|font|width|height|min-width|max-width|min-height|max-height|margin|outline|line-height|letter-spacing|inline-size|block-size)(-|$)/;
const deTamano = Object.keys(decl).filter((p) => DE_TAMANO.test(p));
ok(reglas.length === 1 && deTamano.length === 0, `ni relleno, ni ancho de borde, ni letra, ni ancho/alto, ni margen, ni \`outline\` (${deTamano.join(', ') || 'ninguna'})`);

// ── 3 · el orden ─────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('3 · el orden');
const compSin = sinComentarios(comp);
const iHover = compSin.search(/(?:^|\n)[ \t]*\.btn-secondary:hover[ \t]*\{/);
const iOn = compSin.search(/(?:^|\n)[ \t]*\.sort-btn\.sort-active[ \t]*\{/);
ok(iHover >= 0 && iOn > iHover, `\`.sort-btn.sort-active\` va DESPUÉS de \`.btn-secondary:hover\` en components.css (hover en ${iHover}, elegido en ${iOn})`);
const mainSin = sinComentarios(main);
ok(!/\.btn-secondary:hover/.test(mainSin) && !/\.sort-active\b/.test(mainSin), 'main.css (carga después) no tiene reglas de `.btn-secondary:hover` ni de `.sort-active`');

// ── 4 y 5 · el contraste ─────────────────────────────────────────────────────────────────────────────────────────────
console.log('4 · el contraste del texto (y 5 · el anillo, medido)');
const rgbDe = (v) => {
  const s = String(v || '').trim().toLowerCase();
  if (s === 'white') return [255, 255, 255, 1];
  if (s === 'black') return [0, 0, 0, 1];
  let m = s.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/);
  if (m) { const h = m[1].length === 3 ? m[1].split('').map((c) => c + c).join('') : m[1]; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)).concat(1); }
  m = s.match(/^rgba?\(([^)]+)\)$/);
  if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; }
  return null;
};
// Resuelve un valor de la hoja contra el tema: `var(--x)` sale de `expandTheme` (las ocho elegidas más las derivadas, como en la app).
const resolver = (valor, tema) => { const m = String(valor || '').match(/^var\((--[\w-]+)\)$/); return rgbDe(m ? tema[m[1]] : valor); };
const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const sobre = (arriba, abajo) => { const a = arriba[3]; return [0, 1, 2].map((i) => arriba[i] * a + abajo[i] * (1 - a)).concat(1); };
const f2 = (n) => n.toFixed(2).replace('.', ',');

const declSec = declDe((compSin.match(/(?:^|\n)[ \t]*\.btn-secondary[ \t]*\{([^}]*)\}/) || [])[1] || '');
const fondoOn = decl.background ?? decl['background-color'];
const anilloVar = (sombra.match(/var\(--[\w-]+\)|#[0-9a-f]{3,6}\b|rgba?\([^)]*\)/i) || [])[0];
const numeros = [], anillos = [];
for (const p of PRESETS) {
  const tema = expandTheme(p.colors);
  const atras = rgbDe(tema['--color-bg']);   // lo que hay detrás de la fila (el `body`)
  const fOn = resolver(fondoOn, tema), tOn = resolver(decl.color, tema);
  const fondoElegido = fOn ? sobre(fOn, atras) : atras;
  const cOn = tOn ? contraste(tOn[3] < 1 ? sobre(tOn, fondoElegido) : tOn, fondoElegido) : 0;
  const fOff = resolver(declSec.background, tema), tOff = resolver(declSec.color, tema);
  const fondoNo = fOff ? sobre(fOff, atras) : atras;
  const cOff = tOff ? contraste(tOff, fondoNo) : 0;
  numeros.push({ preset: p.id, cOn, cOff, opaco: !!fOn && fOn[3] >= 1 });
  ok(cOn >= 4.5, `${p.id}, elegido: ${f2(cOn)}:1 ≥ 4,5`);
  ok(cOff >= 4.5, `${p.id}, sin elegir: ${f2(cOff)}:1 ≥ 4,5`);
  const cAnillo = anilloVar ? resolver(anilloVar, tema) : null;
  anillos.push({ preset: p.id, bg: cAnillo ? contraste(cAnillo, atras) : null, surface: cAnillo ? contraste(cAnillo, rgbDe(tema['--color-surface'])) : null });
}
console.log('    los ocho números (elegido / sin elegir):');
for (const n of numeros) console.log(`      ${n.preset.padEnd(10)} ${f2(n.cOn)} / ${f2(n.cOff)}`);
console.log(`    el fondo del elegido es ${numeros.every((n) => n.opaco) ? 'OPACO en los cuatro: el texto no se compone con lo de atrás' : 'NO opaco en algún preset: se compuso sobre --color-bg'}`);
const peorTexto = numeros.reduce((a, b) => (Math.min(b.cOn, b.cOff) < Math.min(a.cOn, a.cOff) ? b : a));
console.log(`    el peor texto: ${peorTexto.preset}, ${f2(Math.min(peorTexto.cOn, peorTexto.cOff))}`);
if (anillos.every((a) => a.bg === null)) console.log('    5 · el anillo: no hay anillo en esta regla (se mide, no se afirma)');
else {
  console.log('    5 · el anillo (el acento contra lo que lo rodea), medido y NO afirmado:');
  for (const a of anillos) console.log(`      ${a.preset.padEnd(10)} contra --color-bg (lo real) ${f2(a.bg)} · contra --color-surface ${f2(a.surface)}`);
  const peor = anillos.reduce((x, y) => (y.bg < x.bg ? y : x));
  console.log(`    el peor anillo contra --color-bg: ${peor.preset}, ${f2(peor.bg)}${peor.bg < 3 ? ' (no llega a 3:1)' : ''}`);
}

// ── 6 · conservación ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('6 · conservación');
const REGLA_ANTES = '.sort-btn.sort-active {\n  background: var(--color-accent);\n  color: white;\n  border-color: var(--color-accent);\n}';
const COMENTARIO_HOY = '(la regla de v=219). Hasta v=386 `.disco-chip.is-on`\n   pintaba blanco sobre el acento (desde v=387, tinte y anillo por dentro, T151): el elegido va con el molde de `.covers-chip.is-on` (v=290), el anillo del';
const COMENTARIO_ANTES = '(la regla de v=219). `.disco-chip.is-on` pinta\n   blanco sobre el acento y falla AA en Ámbar y Aguamarina: el elegido va con el molde de `.covers-chip.is-on` (v=290), el anillo del';
const sinT152 = (t) => t.replace(/\/\* T152 \(v=388\): [\s\S]*?\*\/\n\.sort-btn\.sort-active \{[^}]*\}/, REGLA_ANTES).replace(COMENTARIO_HOY, COMENTARIO_ANTES);
ok(comp.includes(COMENTARIO_HOY) && !comp.includes(COMENTARIO_ANTES),'el comentario de los chips de «📚 Por escuchar» ya no dice que `.disco-chip.is-on` pinta blanco');
// T155 (v=391): components.css suma SOLO el bloque `.modal-nube`, al final. Se compara sin él.
const sinT155 = (s) => s.replace(/\n\/\* ── «Nube…» del ⚙ del Dashboard \(tanda 123\)[\s\S]*$/, '');
ok(sha(sinT152(sinT155(comp))) === sha(deLaBase('src/css/components.css')), `components.css, con la regla T152 y el comentario vueltos a los de antes, es la de ${BASE} byte a byte`);
// T154 (v=390): main.css cambia SOLO por la regla `.wthree-track-like` (el ♥ lleno del modal de W-Three, a 3:1). Se vuelve a la de antes.
const sinT154 = (t) => t.replace(/\/\* T154 \(v=390\): [\s\S]*?\*\/\n\.wthree-track-like \{[^}]*\}/, '.wthree-track-like { display: inline-flex; align-items: center; justify-content: center; color: var(--color-accent); }');
// T158: listened.js cambia SOLO en la línea de `HISTORY_VERSION`. Se vuelve a la de antes.
const sinT158 = (t) => t.replace(/^const HISTORY_VERSION = 3;.*$/m, 'const HISTORY_VERSION = 2; // subir cuando regenero data/listening-history.json (v2 = con tapas horneadas)');
// T162: listened.js suma SOLO el import, el botón, su `onclick` y `alLimpiarBiblioteca()`. Se compara sin eso.
const sinT162 = (t) => t.replace("import { openLimpiarBiblioteca } from './limpiar-biblioteca.js';\n", '')
  .replace(/^ *<button [^\n]*id="listened-limpiar-btn"[^\n]*\n/m, '')
  .replace(/^ *const limpiarBtn = [^\n]*\n *if \(limpiarBtn\)[^\n]*\n\n/m, '')
  .replace(/^\/\/ \(tanda 162\)[\s\S]*?\n}\n\n(?=function sortAlbums)/m, '');
// T168 (v=400): by-genre.js cambia la búsqueda entera (de Last.fm a MusicBrainz), así que ya no se compara byte a byte: se
// comparan los renglones que tocan `.sort-btn`, que es lo que esta suite cuida.
const soloOrden = (t) => t.split('\n').filter((l) => /sort-(btn|active)/.test(l)).join('\n');
// T168: y listened.js, dos textos que decían que todos los géneros eran de Last.fm. Se vuelven a los de antes.
const sinT168 = (s) => s.replace('Género principal del artista ·', 'Género principal del artista (Last.fm) ·').replace('tiene este género.', 'tiene este género en Last.fm.');
for (const f of ['src/css/main.css', 'src/js/features/listened.js', 'src/js/features/by-artist.js', 'src/js/features/by-genre.js', 'src/js/features/skips.js', 'src/js/features/zero-plays.js']) {
  const hoy = f === 'src/css/main.css' ? sinT154(leer(f)) : f === 'src/js/features/listened.js' ? sinT168(sinT162(sinT158(leer(f)))) : f === 'src/js/features/by-genre.js' ? soloOrden(leer(f)) : leer(f);
  const antes = f === 'src/js/features/by-genre.js' ? soloOrden(deLaBase(f)) : deLaBase(f);
  ok(hoy.length > 0 && sha(hoy) === sha(antes), `${f} igual que en ${BASE} byte a byte${f === 'src/css/main.css' ? ' (con la regla T154 vuelta a la de antes)' : ''}`);
}

console.log(`\n${pasaron} asserts OK · ${fallaron} fallaron`);
process.exit(fallaron ? 1 : 0);
