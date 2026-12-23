// Tanda 151 (v=387): el chip elegido de Novedades y Descubrir (`.disco-chip.is-on`) con el anillo POR DENTRO.
//
// Hasta v=386 el elegido pintaba blanco sobre el acento (`background: var(--color-accent); color: white`), la misma cuenta que
// `.covers-chip.is-on` antes de v=290: no pasaba AA (4,5:1) en Ámbar ni en Aguamarina. Desde v=387: el tinte del acento de fondo,
// `--color-text` de texto y `box-shadow: inset 0 0 0 2px` del acento. POR DENTRO porque los chips van en un `.disco-chip-group` con
// `overflow: hidden` y pegados entre sí: el anillo de afuera de `.covers-chip.is-on` se recortaría contra el borde del grupo y lo
// taparía el fondo del vecino.
//
// Lo que mira, leyendo `src/css/main.css` y `PRESETS` de `src/js/ui/theme-panel.js`:
//   1. la regla `.disco-chip.is-on` existe UNA vez, va dentro del bloque `/* T151 (v=387): `, sin blanco ni el acento a secas de
//      fondo; con `--color-accent-tint`, `--color-text` y un `box-shadow` `inset` del acento;
//   2. no toca el tamaño (ni relleno, ni borde, ni letra, ni ancho/alto, ni margen, ni `outline`): la barra de #new-releases entra en
//      una fila a 1366 por poco (v=241);
//   3. va DESPUÉS de `.disco-chip:hover` (misma especificidad: si se reordenan, el hover le gana al elegido);
//   4. el contraste (WCAG 2.x, la forma de `tema-contraste.test.mjs`) del texto del elegido y del no elegido en los cuatro presets,
//      ≥ 4,5. Los colores salen de la regla que está en la hoja, no se suponen. El tinte tiene alfa: se compone sobre
//      `--color-surface` (lo que pidió el encargo) y TAMBIÉN sobre `--color-bg`, que es lo que de verdad hay detrás del chip
//      (`.disco-chip-group`, `.disco-controls`, `.disco-topbar` y `.main` no tienen fondo; el primero que lo tiene es `body`);
//   5. el anillo (el acento contra el tinte compuesto) se MIDE y se imprime, no se afirma: no es texto (la regla de v=363);
//   6. conservación: `main.css` con la regla T151 vuelta a la de antes da el `sha256` de fa16e80 (`git show`), y `new-releases.js` y
//      `discover-artists.js` son los de fa16e80 byte a byte.
//
// `RAIZ_T151=<carpeta>` la corre contra otra copia del repo (p. ej. fa16e80, para verla en rojo). `git show` sale siempre del repo de
// este archivo.

import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const raiz = process.env.RAIZ_T151 || repo;
const BASE = 'fa16e80';
let pasaron = 0, fallaron = 0;
function ok(cond, nombre) {
  if (cond) { pasaron++; console.log(`  ✓ ${nombre}`); }
  else { fallaron++; console.log(`  ✗ ${nombre}`); }
}
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const leer = (rel) => { const p = join(raiz, rel); return existsSync(p) ? readFileSync(p, 'utf8') : ''; };
const deLaBase = (rel) => execFileSync('git', ['-C', repo, 'show', `${BASE}:${rel}`], { encoding: 'utf8' });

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

const css = leer('src/css/main.css');

// ── 1 · la regla ─────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('1 · la regla');
const reglas = [...css.matchAll(/(?:^|\n)[ \t]*\.disco-chip\.is-on[ \t]*\{([^}]*)\}/g)];
ok(reglas.length === 1, `la regla \`.disco-chip.is-on\` está UNA vez (hay ${reglas.length})`);
const cuerpo = reglas[0]?.[1] || '';
const decl = Object.fromEntries(cuerpo.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const i = d.indexOf(':'); return [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()]; }));
console.log(`    la regla de hoy: { ${cuerpo.replace(/\s+/g, ' ').trim()} }`);
ok(/\/\* T151 \(v=387\): [\s\S]*?\*\/\s*\.disco-chip\.is-on[ \t]*\{/.test(css), 'va dentro de un bloque que empieza con `/* T151 (v=387): `');
ok(!/\bwhite\b|#fff\b|#ffffff\b/i.test(cuerpo), `sin blanco (\`white\`, \`#fff\`, \`#ffffff\`): «${cuerpo.replace(/\s+/g, ' ').trim()}»`);
ok(!/^var\(--color-accent\)$/.test(decl.background || '') && !/^var\(--color-accent\)$/.test(decl['background-color'] || ''), `el fondo no es el acento a secas (${decl.background ?? decl['background-color'] ?? '—'})`);
ok(decl.background === 'var(--color-accent-tint)', `el fondo es \`var(--color-accent-tint)\` (${decl.background ?? '—'})`);
ok(decl.color === 'var(--color-text)', `el texto es \`var(--color-text)\` (${decl.color ?? '—'})`);
const sombra = decl['box-shadow'] || '';
ok(/\binset\b/.test(sombra) && /var\(--color-accent\)/.test(sombra), `un \`box-shadow\` \`inset\` del acento (${sombra || '—'})`);

// ── 2 · no toca el tamaño ────────────────────────────────────────────────────────────────────────────────────────────
console.log('2 · el tamaño');
const DE_TAMANO = /^(padding|border|font|width|height|min-width|max-width|min-height|max-height|margin|outline|line-height|letter-spacing|inline-size|block-size)(-|$)/;
const deTamano = Object.keys(decl).filter((p) => DE_TAMANO.test(p));
ok(reglas.length === 1 && deTamano.length === 0, `ni relleno, ni borde, ni letra, ni ancho/alto, ni margen, ni \`outline\` (${deTamano.join(', ') || 'ninguna'})`);

// ── 3 · el orden ─────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('3 · el orden');
const iHover = css.search(/(?:^|\n)[ \t]*\.disco-chip:hover[ \t]*\{/);
const iOn = css.search(/(?:^|\n)[ \t]*\.disco-chip\.is-on[ \t]*\{/);
ok(iHover >= 0 && iOn > iHover, `\`.disco-chip.is-on\` va DESPUÉS de \`.disco-chip:hover\` (hover en ${iHover}, is-on en ${iOn})`);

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

const reglaChip = (css.match(/(?:^|\n)[ \t]*\.disco-chip[ \t]*\{([^}]*)\}/) || [])[1] || '';
const declChip = Object.fromEntries(reglaChip.split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const i = d.indexOf(':'); return [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()]; }));
const fondoOn = decl.background ?? decl['background-color'];
const anilloVar = (sombra.match(/var\(--[\w-]+\)|#[0-9a-f]{3,6}\b|rgba?\([^)]*\)/i) || [])[0];
const numeros = [], anillos = [];
for (const p of PRESETS) {
  const tema = expandTheme(p.colors);
  for (const [nombreFondo, debajo] of [['surface', '--color-surface'], ['bg', '--color-bg']]) {
    const base = rgbDe(tema[debajo]);
    const fOn = resolver(fondoOn, tema), tOn = resolver(decl.color, tema);
    const fondoElegido = fOn ? sobre(fOn, base) : base;
    const cOn = tOn ? contraste(tOn[3] < 1 ? sobre(tOn, fondoElegido) : tOn, fondoElegido) : 0;
    const fOff = resolver(declChip.background, tema), tOff = resolver(declChip.color, tema);
    const fondoNo = fOff ? sobre(fOff, base) : base;
    const cOff = tOff ? contraste(tOff, fondoNo) : 0;
    numeros.push({ preset: p.id, nombreFondo, cOn, cOff });
    ok(cOn >= 4.5, `${p.id}, elegido (el tinte sobre ${nombreFondo}): ${f2(cOn)}:1 ≥ 4,5`);
    ok(cOff >= 4.5, `${p.id}, sin elegir (sobre ${nombreFondo}): ${f2(cOff)}:1 ≥ 4,5`);
    const cAnillo = anilloVar ? resolver(anilloVar, tema) : null;
    anillos.push({ preset: p.id, nombreFondo, r: cAnillo ? contraste(cAnillo, fondoElegido) : null });
  }
}
console.log('    los ocho números (elegido / sin elegir), con el tinte compuesto sobre --color-surface:');
for (const n of numeros.filter((x) => x.nombreFondo === 'surface')) console.log(`      ${n.preset.padEnd(10)} ${f2(n.cOn)} / ${f2(n.cOff)}`);
console.log('    y sobre --color-bg (lo que de verdad hay detrás del chip):');
for (const n of numeros.filter((x) => x.nombreFondo === 'bg')) console.log(`      ${n.preset.padEnd(10)} ${f2(n.cOn)} / ${f2(n.cOff)}`);
const peorTexto = numeros.reduce((a, b) => (Math.min(b.cOn, b.cOff) < Math.min(a.cOn, a.cOff) ? b : a));
console.log(`    el peor texto: ${peorTexto.preset} sobre ${peorTexto.nombreFondo}, ${f2(Math.min(peorTexto.cOn, peorTexto.cOff))}`);
if (anillos.every((a) => a.r === null)) console.log('    5 · el anillo: no hay anillo en esta regla (se mide, no se afirma)');
else {
  console.log('    5 · el anillo (el acento contra el tinte compuesto), medido y NO afirmado:');
  for (const a of anillos) console.log(`      ${a.preset.padEnd(10)} sobre ${a.nombreFondo.padEnd(7)} ${a.r === null ? '—' : f2(a.r)}`);
  const peor = anillos.filter((a) => a.r !== null).reduce((x, y) => (y.r < x.r ? y : x));
  console.log(`    el peor anillo: ${peor.preset} sobre ${peor.nombreFondo}, ${f2(peor.r)}${peor.r < 3 ? ' (no llega a 3:1)' : ''}`);
}

// ── 6 · conservación ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('6 · conservación');
const ANTES = '.disco-chip.is-on { background: var(--color-accent); color: white; }';
const sinT151 = (t) => t.replace(/\/\* T151 \(v=387\): [\s\S]*?\*\/\n\.disco-chip\.is-on \{[^}]*\}/, ANTES);
// T154 (v=390): main.css cambia además la regla `.wthree-track-like` (el ♥ lleno del modal de W-Three, a 3:1). Se vuelve a la de antes.
const sinT154 = (t) => t.replace(/\/\* T154 \(v=390\): [\s\S]*?\*\/\n\.wthree-track-like \{[^}]*\}/, '.wthree-track-like { display: inline-flex; align-items: center; justify-content: center; color: var(--color-accent); }');
ok(sha(sinT154(sinT151(css))) === sha(deLaBase('src/css/main.css')), `main.css, con las reglas T151 y T154 vueltas a las de antes, es la de ${BASE} byte a byte`);
for (const f of ['src/js/features/new-releases.js', 'src/js/features/discover-artists.js']) {
  ok(sha(leer(f)) === sha(deLaBase(f)), `${f} igual que en ${BASE} byte a byte`);
}

console.log(`\n${pasaron} asserts OK · ${fallaron} fallaron`);
process.exit(fallaron ? 1 : 0);
