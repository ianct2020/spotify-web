// Tanda 154 (v=390): el ♥ LLENO del modal de W-Three (`.wthree-track-like`) llega a 3:1 en los cuatro presets.
//
// Hasta v=389 el corazón de una pista que ya está en tus me gusta iba en el acento a secas (el SVG lleva `fill="currentColor"`): en
// Violeta no llegaba a 3:1 (WCAG 1.4.11, es un ícono) contra ninguno de los fondos que puede tener la fila. Desde v=390 lleva la misma
// mezcla que el ♥ hueco marcado de la tanda 149 (`.wt-like-btn[aria-pressed="true"]`): el acento con un 20 % de `--color-text`.
//
// Lo que mira, leyendo `src/css/main.css` y `PRESETS`/`expandTheme` de `src/js/ui/theme-panel.js`:
//   1. la regla `.wthree-track-like` está UNA vez, dentro del bloque `/* T154 (v=390): `, sin el acento a secas, y su `color` es el
//      mismo texto que el de `.wt-like-btn[aria-pressed="true"]`;
//   2. fuera del color, `display`, `align-items` y `justify-content` como antes y nada más (la celda de 16 px, v=170);
//   3. `.wt-like-btn` va DESPUÉS (misma especificidad: si se reordenan, el hueco sin marcar pierde su `--color-text-secondary`);
//   4. el contraste del ♥ lleno, ≥ 3, en los cuatro presets contra los cinco fondos: la fila, con hover, sugerida y con pick (los que
//      tienen alfa, compuestos sobre `--color-surface`, el fondo de `.modal`) y el hover del botón de quitar sobre la fila. Los colores
//      salen de la hoja, no se suponen;
//   5. conservación: `main.css` con la regla T154 vuelta a la de antes es la de 66c7274 (`git show`), y `wthree.js`, `components.css`,
//      `theme.css` y `theme-panel.js` son los de 66c7274 byte a byte.
//
// `RAIZ_T154=<carpeta>` la corre contra otra copia del repo (p. ej. 66c7274, para verla en rojo). `git show` sale siempre del repo de
// este archivo.

import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..');
const raiz = process.env.RAIZ_T154 || repo;
const BASE = '66c7274';
let pasaron = 0, fallaron = 0;
function ok(cond, nombre) {
  if (cond) { pasaron++; console.log(`  ✓ ${nombre}`); }
  else { fallaron++; console.log(`  ✗ ${nombre}`); }
}
const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const leer = (rel) => { const p = join(raiz, rel); return existsSync(p) ? readFileSync(p, 'utf8') : ''; };
const deLaBase = (rel) => execFileSync('git', ['-C', repo, 'show', `${BASE}:${rel}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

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
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Las reglas con ESE selector y nada más, al principio de un renglón.
const reglasDe = (sel) => [...css.matchAll(new RegExp(`(?:^|\\n)[ \\t]*${escapar(sel)}[ \\t]*\\{([^}]*)\\}`, 'g'))];
const declDe = (cuerpo) => Object.fromEntries(String(cuerpo || '').split(';').map((d) => d.trim()).filter(Boolean).map((d) => { const i = d.indexOf(':'); return [d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()]; }));
const fondoDe = (sel) => { for (const r of reglasDe(sel)) { const d = declDe(r[1]); const v = d.background ?? d['background-color']; if (v) return v; } return null; };

// ── 1 · la regla ─────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('1 · la regla');
const reglas = reglasDe('.wthree-track-like');
const decl = declDe(reglas[0]?.[1]);
const colorMarcado = declDe(reglasDe('.wt-like-btn[aria-pressed="true"]')[0]?.[1]).color;
ok(reglas.length === 1, `la regla \`.wthree-track-like\` está UNA vez (hay ${reglas.length})`);
ok(/\/\* T154 \(v=390\): (?:(?!\*\/)[\s\S])*\*\/\s*\.wthree-track-like[ \t]*\{/.test(css), 'va dentro de un bloque que empieza con `/* T154 (v=390): `');
ok(!!decl.color && decl.color !== 'var(--color-accent)', `el color no es el acento a secas (${decl.color ?? '—'})`);
ok(!!colorMarcado && decl.color === colorMarcado, `el mismo texto que \`.wt-like-btn[aria-pressed="true"]\` (${decl.color ?? '—'} / ${colorMarcado ?? '—'})`);

// ── 2 · solo el color ────────────────────────────────────────────────────────────────────────────────────────────────
console.log('2 · fuera del color, lo de antes');
ok(decl.display === 'inline-flex' && decl['align-items'] === 'center' && decl['justify-content'] === 'center', '`display: inline-flex`, `align-items: center` y `justify-content: center`');
const deMas = Object.keys(decl).filter((p) => !['display', 'align-items', 'justify-content', 'color'].includes(p));
ok(reglas.length === 1 && deMas.length === 0, `ninguna otra propiedad (${deMas.join(', ') || 'ninguna'})`);

// ── 3 · el orden ─────────────────────────────────────────────────────────────────────────────────────────────────────
console.log('3 · el orden');
const iLleno = reglas[0]?.index ?? -1, iHueco = reglasDe('.wt-like-btn')[0]?.index ?? -1;
ok(iLleno >= 0 && iHueco > iLleno, `\`.wt-like-btn\` va DESPUÉS de \`.wthree-track-like\` (${iLleno} → ${iHueco})`);

// ── 4 · el contraste ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('4 · el contraste del ♥ lleno');
// Resuelve un valor de la hoja contra el tema → [r, g, b, a]. `var(--x)` sale de `expandTheme`; `color-mix(in srgb, A p%, B)` mezcla con
// el alfa premultiplicado, como el navegador (con `transparent` queda el color de A con su alfa por p).
function resolver(valor, tema) {
  const s = String(valor ?? '').trim();
  let m = s.match(/^var\((--[\w-]+)\)$/);
  if (m) return resolver(tema[m[1]], tema);
  if (/^transparent$/i.test(s)) return [0, 0, 0, 0];
  m = s.match(/^#([0-9a-f]{6})$/i);
  if (m) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16)).concat(1);
  m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p[3] ?? 1]; }
  m = s.match(/^color-mix\(in srgb, (.+?) ([\d.]+)%, (.+)\)$/);
  if (m) {
    const a = resolver(m[1], tema), b = resolver(m[3], tema), p = Number(m[2]) / 100;
    const alfa = a[3] * p + b[3] * (1 - p);
    return [0, 1, 2].map((i) => (alfa ? (a[i] * a[3] * p + b[i] * b[3] * (1 - p)) / alfa : 0)).concat(alfa);
  }
  throw new Error(`no sé resolver «${s}»`);
}
const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const sobre = (arriba, abajo) => { const a = arriba[3]; return [0, 1, 2].map((i) => arriba[i] * a + abajo[i] * (1 - a)).concat(1); };
const f2 = (n) => n.toFixed(2).replace('.', ',');

const FONDOS = [['fila', '.wthree-track'], ['fila con hover', '.wthree-track:hover'], ['sugerida', '.wthree-track-suggested'], ['con pick', '.wthree-track-picked'], ['hover del botón', '.wt-unlike-btn:hover']];
const tabla = [];
for (const p of PRESETS) {
  const tema = expandTheme(p.colors);
  const surface = resolver('var(--color-surface)', tema);
  const fila = sobre(resolver(fondoDe('.wthree-track'), tema), surface);
  const corazon = resolver(decl.color, tema);
  const numeros = FONDOS.map(([nombre, sel]) => {
    const fondo = sobre(resolver(fondoDe(sel), tema), sel === '.wt-unlike-btn:hover' ? fila : surface);
    const r = contraste(sobre(corazon, fondo), fondo);
    ok(r >= 3, `${p.id}, ${nombre}: ${f2(r)}:1 ≥ 3`);
    return { preset: p.id, nombre, r };
  });
  tabla.push(numeros);
}
console.log(`    ${''.padEnd(11)}${FONDOS.map(([n]) => n).join(' · ')}`);
for (const n of tabla) console.log(`    ${n[0].preset.padEnd(11)}${n.map((x) => f2(x.r)).join(' · ')}`);
const peor = tabla.flat().reduce((a, b) => (b.r < a.r ? b : a));
console.log(`    el peor: ${peor.preset}, ${peor.nombre}, ${f2(peor.r)}`);

// ── 5 · conservación ─────────────────────────────────────────────────────────────────────────────────────────────────
console.log('5 · conservación');
const ANTES = '.wthree-track-like { display: inline-flex; align-items: center; justify-content: center; color: var(--color-accent); }';
const sinT154 = (t) => t.replace(/\/\* T154 \(v=390\): [\s\S]*?\*\/\n\.wthree-track-like \{[^}]*\}/, ANTES);
ok(sha(sinT154(css)) === sha(deLaBase('src/css/main.css')), `main.css, con la regla T154 vuelta a la de antes, es la de ${BASE} byte a byte`);
// T155 (v=391): components.css suma SOLO el bloque `.modal-nube`, al final. Se compara sin él.
const sinT155 = (s) => s.replace(/\n\/\* ── «Nube…» del ⚙ del Dashboard \(tanda 123\)[\s\S]*$/, '');
// T169 (v=403): wthree.js suma SOLO reflejar en el modal el me gusta de la L (`likeanadido`), con el pintado del botón extraído. Se fija por su sha256;
// T171 (v=405): suma SOLO la guarda («¿hay datos?») y la línea de `showSetup()` que dice qué es la lista.
// hasta v=402 era el de BASE. El bloque de components.css de la T169 va después del de la T155: `sinT155` corta los dos.
ok(sha(leer('src/js/features/wthree.js')) === '249e4dab04ad1783fb98e1627f698a03c549491f6947ff0339ebb7148265f508', 'src/js/features/wthree.js, el sha256 de T169');
for (const f of ['src/css/components.css', 'src/css/theme.css', 'src/js/ui/theme-panel.js']) {
  ok(sha(f === 'src/css/components.css' ? sinT155(leer(f)) : leer(f)) === sha(deLaBase(f)), `${f} igual que en ${BASE} byte a byte`);
}

console.log(`\n${pasaron} asserts OK · ${fallaron} fallaron`);
process.exit(fallaron ? 1 : 0);
