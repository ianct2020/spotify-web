#!/usr/bin/env node
// Hornea el Hot 100 para `#billboard` (tanda 156): de un CSV con una fila por semana y puesto a ocho JSON, uno por década de entrada.
//
//   curl -sL -o hot100.csv https://raw.githubusercontent.com/utdata/rwd-billboard-data/<COMMIT>/data-out/hot-100-current.csv
//   node scripts/hornear-billboard.mjs hot100.csv [carpeta de salida]
//
// Sin red y sin dependencias. El CSV no se commitea. Para actualizar el dato: otro COMMIT, su SHA256, y subir `HOT100_VERSION` en
// `src/js/history-keys.js`. Si el sha256 no coincide, sale con error sin escribir nada.
//
// Una canción = título + artista principal (`artistaPrincipal`, la MISMA de la app, importada). De cada una: la grafía con más semanas,
// el año de la primera semana, el mejor puesto y las semanas. ⚠️ El mejor puesto es el mínimo de `current_week`, no `peak_pos`.
// Determinista: dos corridas dan los mismos bytes.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { artistaPrincipal, DECADAS } from '../src/js/util/billboard.js';

const COMMIT = '5da0fc72b4ee82b8a29b495d7963ecfb4486412d';
const SHA256 = '15e43efa41c27322c174b807e29fdf3a162435ef419e53b600d1bdd9166b17ca';
const FUENTE = 'utdata/rwd-billboard-data';
const COLUMNAS = 'chart_week,current_week,title,performer,last_week,peak_pos,wks_on_chart,wks_at_no1';

const salir = (mensaje) => { console.error(`✗ ${mensaje}`); process.exit(1); };

const [ruta, salida] = process.argv.slice(2);
if (!ruta) salir('falta la ruta del CSV: node scripts/hornear-billboard.mjs hot100.csv [carpeta]');
const crudo = readFileSync(ruta);
const huella = createHash('sha256').update(crudo).digest('hex');
if (huella !== SHA256) salir(`el sha256 del CSV no es el esperado: ${huella}`);

/** CSV con comas, comillas dobladas y saltos de línea dentro de los campos entre comillas. */
function* filasCsv(texto) {
  let fila = [], campo = '', dentro = false;
  for (let i = 0; i < texto.length; i++) {
    const c = texto[i];
    if (dentro) {
      if (c !== '"') campo += c;
      else if (texto[i + 1] === '"') { campo += '"'; i++; }
      else dentro = false;
    } else if (c === '"') dentro = true;
    else if (c === ',') { fila.push(campo); campo = ''; }
    else if (c === '\n') { fila.push(campo); yield fila; fila = []; campo = ''; }
    else if (c !== '\r') campo += c;
  }
  if (campo || fila.length) { fila.push(campo); yield fila; }
}

const plano = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const comparar = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

const filas = filasCsv(crudo.toString('utf8'));
const cabecera = filas.next().value;
if (cabecera?.join(',') !== COLUMNAS) salir(`las columnas del CSV cambiaron: ${cabecera}`);

const canciones = new Map();
let hasta = '';
let leidas = 0;
for (const [semana, puestoCrudo, titulo, artista] of filas) {
  const puesto = Number(puestoCrudo);
  if (!/^\d{4}-\d\d-\d\d$/.test(semana) || !(puesto >= 1 && puesto <= 100) || !titulo || !artista) {
    salir(`fila ilegible (${leidas + 2}): ${[semana, puestoCrudo, titulo, artista].join(' | ')}`);
  }
  leidas++;
  if (semana > hasta) hasta = semana;
  const clave = `${plano(titulo)}|${plano(artistaPrincipal(artista))}`;
  let c = canciones.get(clave);
  if (!c) canciones.set(clave, (c = { primera: semana, puesto, semanas: 0, grafias: new Map() }));
  if (semana < c.primera) c.primera = semana;
  if (puesto < c.puesto) c.puesto = puesto;
  c.semanas++;
  const g = JSON.stringify([titulo, artista]);
  c.grafias.set(g, (c.grafias.get(g) || 0) + 1);
}

const porDecada = new Map(DECADAS.map((d) => [d, []]));
for (const c of canciones.values()) {
  const [grafia] = [...c.grafias].sort((a, b) => b[1] - a[1] || comparar(a[0], b[0]))[0];
  const anio = Number(c.primera.slice(0, 4));
  const decada = porDecada.get(anio - (anio % 10));
  if (!decada) salir(`año fuera de las décadas: ${anio}`);
  decada.push([...JSON.parse(grafia), anio, c.puesto, c.semanas]);
}

const carpeta = resolve(salida || join(dirname(fileURLToPath(import.meta.url)), '../src/data/billboard'));
mkdirSync(carpeta, { recursive: true });
let total = 0, bytes = 0;
console.log(`${leidas} filas, hasta ${hasta}`);
for (const [decada, temas] of porDecada) {
  temas.sort((a, b) => a[3] - b[3] || b[4] - a[4] || comparar(a[0], b[0]) || comparar(a[1], b[1]));
  const texto = JSON.stringify({ version: 1, fuente: FUENTE, commit: COMMIT, hasta, temas });
  writeFileSync(join(carpeta, `hot100-${decada}.json`), texto);
  const cuantos = (min, max) => temas.filter((t) => t[3] >= min && t[3] <= max).length;
  const peso = Buffer.byteLength(texto);
  total += temas.length;
  bytes += peso;
  console.log(`${decada} | ${temas.length} | ${cuantos(1, 10)} | ${cuantos(11, 50)} | ${cuantos(51, 100)} | ${peso} bytes`);
}
console.log(`total ${total} temas, ${bytes} bytes → ${carpeta}`);
