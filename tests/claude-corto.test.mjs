// Tanda 165 — `CLAUDE.md` corto: se carga entero en cada sesión, así que acá van las reglas y el índice, y el
// detalle vive en `HISTORIAL.md`. Esto vigila que no vuelva a crecer y que el índice no mande a títulos que no existen.
//
// `RAIZ_T165=/otra/copia node tests/claude-corto.test.mjs` lo corre contra otra copia (así se midió el rojo).

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';

const RAIZ = resolve(process.env.RAIZ_T165 || join(dirname(fileURLToPath(import.meta.url)), '..'));
const MAX_LINEAS = 200, MAX_CARACTERES = 25000, MIN_NOMBRES = 40;

let bien = 0, mal = 0;
function ok(cond, nombre, detalle = '') {
  if (cond) { bien++; return; }
  mal++;
  console.error(`  FALLA  ${nombre}${detalle ? `\n         ${detalle}` : ''}`);
}
const leer = (f) => (existsSync(join(RAIZ, f)) ? readFileSync(join(RAIZ, f), 'utf8') : '');

const corto = leer('CLAUDE.md');
const historial = leer('HISTORIAL.md');
ok(corto !== '', 'existe CLAUDE.md');

// 1. El tamaño
const lineas = corto.replace(/\n$/, '').split('\n').length;
ok(lineas <= MAX_LINEAS, `CLAUDE.md tiene ${MAX_LINEAS} líneas o menos`, `tiene ${lineas}: el detalle va en HISTORIAL.md`);
ok(corto.length < MAX_CARACTERES, `CLAUDE.md tiene menos de ${MAX_CARACTERES} caracteres`, `tiene ${corto.length}`);

// 2. Ningún `@import` (se carga igual, así que no ahorra nada). Adentro de un trozo de código no importa.
const sinCodigo = corto.replace(/^```[\s\S]*?^```/gm, '').replace(/`[^`\n]*`/g, '');
const imports = sinCodigo.match(/(?<=^|\s)@\S+/gm) || [];
ok(imports.length === 0, 'CLAUDE.md no tiene ningún @import', imports.slice(0, 5).join(' · '));

// 3. El historial está, y CLAUDE.md lo nombra
ok(historial !== '', 'existe HISTORIAL.md');
ok(corto.includes('HISTORIAL.md'), 'CLAUDE.md nombra HISTORIAL.md');

// 4. Cada nombre del índice está adentro de un título del historial
const titulos = historial.split('\n').filter((l) => /^#{2,4} /.test(l));
const indice = (corto.split(/^## Índice por tema$/m)[1] || '').split(/^## /m)[0];
const nombres = [...indice.matchAll(/^- \*\*[^*]+\*\*: (.+)$/gm)].flatMap((m) => m[1].split(' · ').map((n) => n.trim()));
ok(nombres.length > MIN_NOMBRES, `el índice tiene más de ${MIN_NOMBRES} nombres`, `tiene ${nombres.length}`);
for (const n of nombres) ok(n !== '' && titulos.some((t) => t.includes(n)), `«${n}» está en un título de HISTORIAL.md`);

console.log(`${bien} asserts OK, ${mal} fallos`);
process.exit(mal ? 1 : 0);
