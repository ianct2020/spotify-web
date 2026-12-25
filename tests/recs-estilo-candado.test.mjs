// «Agrupar por estilo» de `#recs` toma el candado de la búsqueda de géneros (v=380, tanda 143).
//
// `features/recommendations.js`, `util/generos-escaneo.js` y `util/recs-estilo.js` REALES, con el loader y los
// dobles de la tanda 132 (`dobles/loader-t132.mjs`, `dobles/t132-doble.mjs`, que suma `__T132.lastfm` y
// `__T132.similares`; `idb.js` es `dobles/idb-generos-doble.mjs`). Datos INVENTADOS, sin red.
//
//   1. el candado ocupado: 0 peticiones a Last.fm, 0 escrituras y la tarjeta de «ocupado» con su texto;
//   2. los frescos: dos artistas que «otra pestaña» ya buscó (en IndexedDB, no en el `Map` del almacén) no se
//      piden, los demás sí y en su orden, y los dos cuentan en sus estilos;
//   3. sin `navigator.locks`: lo mismo que en 2;
//   4. el candado propio, sin frescos: las mismas peticiones y los mismos estilos que el `recommendations.js` de
//      7299dfb (sacado con `git show` y cargado en este proceso como `data:`), y el candado pedido con SU nombre;
//   5. `leerFrescos` y `registroConFrescos` (`util/generos-escaneo.js`), y lo que ya había ahí, igual que en 7299dfb;
//   6. la lectura estática: una sola copia de las dos, `conCandado` importado, `recs-estilo.js` y las hojas sin tocar.
//
// `RAIZ_T143` (por defecto, la raíz de este repo) corre el código de otra copia con ESTOS dobles: así se ve rojo
// contra 7299dfb. Lo de 7299dfb sale siempre del repo de este archivo.

import { register } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

register('./dobles/loader-t132.mjs', pathToFileURL(import.meta.filename));
const REPO = resolve(join(dirname(fileURLToPath(import.meta.url)), '..'));
const RAIZ = resolve(process.env.RAIZ_T143 || REPO);
const BASE = '7299dfb';
const url = (p) => pathToFileURL(join(RAIZ, p)).href;
const leer = (p) => readFileSync(join(RAIZ, p), 'utf8');
const deBase = (p) => execFileSync('git', ['-C', REPO, 'show', `${BASE}:${p}`], { encoding: 'utf8' });
const sha = (x) => createHash('sha256').update(x).digest('hex');
console.log(`  raíz: ${RAIZ}`);

let bien = 0, mal = 0;
function ok(cond, nombre) { console.log(`  ${cond ? '✓' : '✗'} ${nombre}`); cond ? bien++ : mal++; }
const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fn = (m, n) => (m && typeof m[n] === 'function' ? m[n] : null);

// ── El entorno ───────────────────────────────────────────────────────────────
const avisos = [];
console.warn = (...a) => avisos.push(a);
const ls = new Map();
globalThis.localStorage = {
  getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => { ls.set(k, String(v)); },
  removeItem: (k) => { ls.delete(k); }, clear: () => ls.clear(), key: (i) => [...ls.keys()][i] ?? null, get length() { return ls.size; },
};
// El segundo entre etiquetas (`relojReal.esperar` → `sleep`) no se espera de verdad: todo `setTimeout` va a 0.
const setTimeoutReal = globalThis.setTimeout;
globalThis.setTimeout = (f, ms, ...r) => setTimeoutReal(f, 0, ...r);
const ponerLocks = (locks) => Object.defineProperty(globalThis, 'navigator', { value: locks === undefined ? {} : { locks }, configurable: true, writable: true });

const UID = 'uid-inventado-t132';   // el de `getCurrentUserId` del doble
const NOMBRES = ['Uno Inventado', 'Dos Inventado', 'Tres Inventado', 'Cuatro Inventado', 'Cinco Inventado'];
const ESTILO = { 'Uno Inventado': 'niebla pop', 'Dos Inventado': 'niebla pop', 'Tres Inventado': 'cumbia lunar', 'Cuatro Inventado': 'cumbia lunar', 'Cinco Inventado': 'niebla pop' };
const registroDe = (nombre) => ({ uid: UID, nombre: nombre.toLowerCase(), fuentes: { migrado: null, lastfm: { tags: [{ name: ESTILO[nombre], count: 100 }], fecha: 1, artista: nombre }, musicbrainz: null, statsfm: null } });

const G = await import(url('src/js/util/generos-artista.js'));
const GE = await import(url('src/js/util/generos-escaneo.js'));
const S = () => globalThis.__T132;
const IDB = () => (globalThis.__IDB_GENEROS ??= {});

// Un escenario: el `Map` del almacén de esta pestaña (`almacen`), lo que «otra pestaña» dejó en IndexedDB
// (`frescos`), y un Last.fm de mentira que anota cada artista pedido.
function escenario({ almacen = [], frescos = [] } = {}) {
  const mapa = new Map(almacen.map((n) => [n.toLowerCase(), registroDe(n)]));
  const pedidos = [], guardados = [];
  globalThis.__T132 = {
    llamadas: [], likes: [], topTracks: async () => [], spotify: async () => ({ tracks: { items: [] } }),
    similares: NOMBRES.map((name, i) => ({ name, match: 1 - i * 0.1 })),
    lastfm: {
      pedir: async (u) => {
        const nombre = new URL(u).searchParams.get('artist');
        pedidos.push(nombre);
        return { status: 200, datos: { toptags: { tag: [{ name: ESTILO[nombre], count: 100 }], '@attr': { artist: nombre } } } };
      },
      registro: (n) => mapa.get(String(n).toLowerCase()) ?? null,
      guardar: async (n, tags) => { guardados.push(n); mapa.set(n.toLowerCase(), { ...registroDe(n), fuentes: { ...registroDe(n).fuentes, lastfm: { tags, fecha: 2, artista: n } } }); return true; },
    },
  };
  globalThis.__IDB_GENEROS = { kv: new Map(frescos.map((n) => [G.claveGeneros(UID, n), registroDe(n)])), fallar: new Set(), escrituras: [] };
  avisos.length = 0;
  return { pedidos, guardados };
}

// El DOM de mentira (la forma de `recs-un-artista-corte`): un elemento por id, guardado.
const elementos = new Map();
const elemento = (id) => {
  if (!elementos.has(id)) {
    const el = {
      id, innerHTML: '', style: {}, textContent: '', onclick: null, disabled: false,
      addEventListener: () => {}, querySelector: () => ({ textContent: '' }), querySelectorAll: () => [],
    };
    elementos.set(id, el);
  }
  return elementos.get(id);
};
globalThis.document = { getElementById: elemento, querySelectorAll: () => [], addEventListener: () => {} };

// Abre #recs con un módulo, genera las recomendaciones y aprieta «Agrupar por estilo». Devuelve lo que pinta.
async function agruparCon(modulo) {
  elementos.clear();
  modulo.render(elemento('contenedor'));
  await elemento('recs-run-btn').onclick();
  await elemento('recs-estilo-btn').onclick?.();
  const html = elemento('recs-panel').innerHTML;
  const estilos = [...html.matchAll(/data-estilo="([^"]+)" aria-pressed="[^"]*">[^<]*<span class="recs-estilo-cuenta">(\d+)<\/span>/g)].map((m) => [m[1], +m[2]]);
  return { html, estilos, enEstilos: /data-recs-estilo="estilos"/.test(html), fallo: /data-recs-estilo="fallo"/.test(html) };
}

const OCUPADO = 'Ya hay una búsqueda de géneros en marcha en otra pestaña de este navegador. Para no pedirle el doble a Last.fm, aquí no se agrupa. Cuando termine allí, vuelve a pulsar «Agrupar por estilo».';
const recs = await import(url('src/js/features/recommendations.js'));
const pedidosDeCandado = [];
const libre = { request: async (nombre, opciones, cb) => { pedidosDeCandado.push([nombre, opciones]); return cb({ name: nombre }); } };
const ocupado = { request: async (nombre, opciones, cb) => { pedidosDeCandado.push([nombre, opciones]); return cb(null); } };

// ═══ 1. El candado ocupado ═══════════════════════════════════════════════════
console.log('[1] otra pestaña tiene el candado');
{
  const e = escenario({ almacen: ['Cinco Inventado'] });
  ponerLocks(ocupado);
  const v = await agruparCon(recs);
  ok(e.pedidos.length === 0, `0 peticiones a Last.fm (${JSON.stringify(e.pedidos)})`);
  ok(e.guardados.length === 0 && IDB().escrituras.length === 0, `0 escrituras en el almacén (${e.guardados.length}, ${IDB().escrituras.length})`);
  ok(v.fallo && !v.enEstilos, 'la tarjeta data-recs-estilo="fallo", no los estilos');
  ok(v.html.includes(`<p class="recs-estilo-nota">${OCUPADO}</p>`), 'con el texto exacto de «ocupado»');
  ok(!/recs-estilo-crudo/.test(v.html) && /id="recs-estilo-volver">← Volver</.test(v.html), 'sin error crudo, y con «← Volver»');
}

// ═══ 2. Los frescos ══════════════════════════════════════════════════════════
console.log('[2] lo que otra pestaña ya buscó no se pide');
const ESPERADOS_FRESCOS = ['Uno Inventado', 'Tres Inventado', 'Cinco Inventado'];
const ESTILOS_TODOS = [['niebla pop', 3], ['cumbia lunar', 2]];
{
  const e = escenario({ frescos: ['Dos Inventado', 'Cuatro Inventado'] });
  ponerLocks(libre);
  pedidosDeCandado.length = 0;
  const v = await agruparCon(recs);
  ok(igual(e.pedidos, ESPERADOS_FRESCOS), `se piden los otros tres, en el orden de la vista (${JSON.stringify(e.pedidos)})`);
  ok(v.enEstilos && igual(v.estilos, ESTILOS_TODOS), `los dos frescos cuentan en sus estilos (${JSON.stringify(v.estilos)})`);
  ok(pedidosDeCandado.length === 1, `una sola petición del candado (${pedidosDeCandado.length})`);
}

// ═══ 3. Sin navigator.locks ══════════════════════════════════════════════════
console.log('[3] sin navigator.locks («sin-soporte»)');
{
  const e = escenario({ frescos: ['Dos Inventado', 'Cuatro Inventado'] });
  ponerLocks(undefined);
  const v = await agruparCon(recs);
  ok(igual(e.pedidos, ESPERADOS_FRESCOS), `lo mismo que con el candado (${JSON.stringify(e.pedidos)})`);
  ok(v.enEstilos && igual(v.estilos, ESTILOS_TODOS), `y los mismos estilos (${JSON.stringify(v.estilos)})`);
}

// ═══ 4. El candado propio, todo bien: lo mismo que 7299dfb ═══════════════════
console.log(`[4] el candado propio y sin frescos: lo mismo que ${BASE}`);
{
  let viejo = null;
  try {
    const dir = join(RAIZ, 'src/js/features');
    const fuente = deBase('src/js/features/recommendations.js');
    const absoluto = fuente.replace(/from '(\.{1,2}\/[^']+)'/g, (m, p) => `from '${pathToFileURL(resolve(dir, p)).href}'`);
    viejo = await import('data:text/javascript;base64,' + Buffer.from(absoluto).toString('base64'));
  } catch (err) { console.log('  (no se pudo cargar el de ' + BASE + ': ' + err.message + ')'); }
  ok(!!viejo?.render, `el recommendations.js de ${BASE} se cargó (git show)`);
  const a = escenario({ almacen: ['Cinco Inventado'] });
  ponerLocks(libre);
  const vViejo = viejo ? await agruparCon(viejo) : { html: '', estilos: [] };
  const b = escenario({ almacen: ['Cinco Inventado'] });
  pedidosDeCandado.length = 0;
  const vNuevo = await agruparCon(recs);
  ok(igual(b.pedidos, a.pedidos) && a.pedidos.length === 4, `las mismas peticiones, en el mismo orden (${JSON.stringify(b.pedidos)} contra ${JSON.stringify(a.pedidos)})`);
  ok(igual(b.guardados, a.guardados), 'lo mismo guardado');
  ok(vNuevo.html === vViejo.html && vNuevo.enEstilos, 'el mismo HTML de los estilos');
  ok(igual(pedidosDeCandado, [['fonoteca-generos-escaneo', { ifAvailable: true }]]), `el candado se pide con SU nombre y sin esperar (${JSON.stringify(pedidosDeCandado)})`);
}

// ═══ 5. Las dos funciones nuevas de generos-escaneo.js ═══════════════════════
console.log('[5] leerFrescos y registroConFrescos');
{
  const leerFrescos = fn(GE, 'leerFrescos'), registroConFrescos = fn(GE, 'registroConFrescos');
  ok(!!leerFrescos && !!registroConFrescos, 'generos-escaneo.js exporta las dos');
  if (leerFrescos) {
    const bueno = registroDe('Uno Inventado');
    const prefijos = [];
    const m = await leerFrescos(UID, async (p) => {
      prefijos.push(p);
      return [['a', bueno], ['b', { ...registroDe('Dos Inventado'), uid: 'otro-uid' }], ['c', { ...registroDe('Tres Inventado'), nombre: 7 }],
        ['d', { uid: UID, nombre: 'cuatro inventado' }], ['e', null]];
    });
    ok(igual(prefijos, [G.prefijoGeneros(UID)]), `lee el prefijo del uid (${JSON.stringify(prefijos)})`);
    ok(m instanceof Map && igual([...m.keys()], ['uno inventado']) && igual(m.get('uno inventado'), bueno), `solo los del uid, con nombre de texto y fuentes (${JSON.stringify([...(m?.keys?.() || [])])})`);
  }
  if (registroConFrescos) {
    const buscado = (n) => registroDe(n);
    const sinBuscar = (n) => ({ uid: UID, nombre: n.toLowerCase(), fuentes: { migrado: null, lastfm: null, musicbrainz: [{ name: 'x', count: 1 }], statsfm: null } });
    let frescos = new Map([['dos inventado', buscado('Dos Inventado')], ['tres inventado', sinBuscar('Tres Inventado')]]);
    const propio = new Map([['uno inventado', buscado('Uno Inventado')], ['dos inventado', sinBuscar('Dos Inventado')], ['cuatro inventado', sinBuscar('Cuatro Inventado')]]);
    const r = registroConFrescos((n) => propio.get(String(n).toLowerCase()) ?? null, () => frescos);
    ok(r('Uno Inventado') === propio.get('uno inventado'), 'el propio, si está buscado');
    ok(r('Dos Inventado') === frescos.get('dos inventado'), 'el fresco, si el propio no está buscado y el fresco sí');
    ok(r('Cuatro Inventado') === propio.get('cuatro inventado'), 'ninguno buscado: el propio si existe');
    ok(r('Tres Inventado') === frescos.get('tres inventado'), 'ninguno buscado y sin propio: el fresco');
    ok(r('Nadie Inventado') === null, 'sin nada: null');
    frescos = new Map([['cuatro inventado', buscado('Cuatro Inventado')]]);
    ok(r('Cuatro Inventado') === frescos.get('cuatro inventado'), 'lee los frescos en el momento (un Map reasignado después)');
  }
  // Lo que ya estaba en generos-escaneo.js, byte a byte contra 7299dfb.
  const cuerpo = (src, n) => (src.match(new RegExp(`^([ \\t]*)(?:export )?(?:async )?function ${n}\\b[\\s\\S]*?\\n\\1\\}(?=\\n|$)`, 'm')) || [null])[0];
  const ahora = leer('src/js/util/generos-escaneo.js'), antes = deBase('src/js/util/generos-escaneo.js');
  for (const n of ['urlEtiquetas', 'yaBuscado', 'clasificar', 'etiquetasDe', 'escanearGeneros', 'conCandado', 'armarCobertura', 'textoLoQueFalta']) {
    const a = cuerpo(antes, n), b = cuerpo(ahora, n);
    ok(a && b && sha(a) === sha(b), `${n} igual que en ${BASE} (${b ? sha(b).slice(0, 12) : 'no está'})`);
  }
  ok(/export const NOMBRE_CANDADO = 'fonoteca-generos-escaneo';/.test(ahora) && /export const INTERVALO_MS = 1000;/.test(ahora), 'el nombre del candado y el ritmo, iguales');
}

// ═══ 6. Lectura estática ═════════════════════════════════════════════════════
console.log('[6] una sola copia, el candado importado, y nada más tocado');
{
  const sinComentarios = (s) => s.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n');
  const gen = sinComentarios(leer('src/js/features/generos.js'));
  const lf = (gen.match(/async function leerFrescos\(uid\) \{\n([\s\S]*?)\n\}/) || [])[1];
  ok(lf !== undefined && lf.trim() === 'return leerFrescosDe(uid, idbEntriesEnRango);', `generos.js: su leerFrescos solo delega en la importada («${lf?.trim()}»)`);
  ok(!/new Map\(\)\s*;\s*\n\s*for \(const \[, v\] of await idbEntriesEnRango/.test(gen) && !/v\.uid === uid && typeof v\.nombre === 'string'/.test(gen), 'generos.js: ni el Map ni el filtro de leerFrescos');
  ok(/import \{[^}]*\bleerFrescos as leerFrescosDe\b[^}]*\bregistroConFrescos\b[^}]*\} from '\.\.\/util\/generos-escaneo\.js';/.test(gen), 'generos.js importa las dos de generos-escaneo.js');
  ok(/st\.registro = registroConFrescos\(registroEtiquetas, \(\) => st\.frescos\);/.test(gen) && !/st\.frescos\.get\(/.test(gen), 'generos.js: st.registro es registroConFrescos con los frescos leídos en el momento');
  const rec = sinComentarios(leer('src/js/features/recommendations.js'));
  ok(/import \{[^}]*\bconCandado\b[^}]*\} from '\.\.\/util\/generos-escaneo\.js';/.test(rec), 'recommendations.js importa conCandado de generos-escaneo.js');
  ok(/import \{[^}]*\bleerFrescos\b[^}]*\bregistroConFrescos\b[^}]*\} from '\.\.\/util\/generos-escaneo\.js';/.test(rec), 'y leerFrescos y registroConFrescos');
  ok(!/function conCandado|function leerFrescos|function registroConFrescos|locks\.request|fonoteca-generos/.test(rec), 'recommendations.js no declara un candado propio ni nombra otro');
  ok(/conCandado\(typeof navigator !== 'undefined' \? navigator\.locks : undefined,/.test(rec), 'y lo toma con navigator.locks');
  ok(/agruparPorEstilo\(estiloCtx\.nombres, estiloCtx\.registro, estiloCtx\.noContesto\)/.test(rec), 'renderEstilos agrupa con el registro combinado');
  // T167 (v=399): los temas salen de Deezer (textos y `topFallo`) y con el 33 de Last.fm no se dice «paraste». Hasta v=398 era el de 7299dfb.
  ok(sha(leer('src/js/util/recs-estilo.js')) === '21a2dadaec3bfb61a1f94583b4dcb7cad16ef8a1268826d7aaea82eda08c285b', 'util/recs-estilo.js, el sha256 de la T167');
  const hojas = readdirSync(join(RAIZ, 'src/css')).filter((f) => f.endsWith('.css')).sort();
  // T144 (v=381): `components.css` suma UNA regla, el color del motivo del fallo en el pill de error (autorizada por Ian el
  // 29/11). Se compara sin ese bloque (el comentario y la regla): el resto, byte a byte como en la base.
  const sinT144 = (f, s) => (f === 'components.css' ? s.replace(/\/\* \(v=381, tanda 144\) El motivo del fallo en el pill de error\.[\s\S]*?\*\/\n\.preview-pill\.preview-pill-error \.preview-pill-main \.preview-pill-provider \{[^}]*\}\n/, '') : s);
  // T149 (v=385): `main.css` suma SOLO el bloque de `.wt-like-btn` y `.wthree-track-sumar` (añadir a me gusta desde el modal de
  // W-Three). Se compara sin ese bloque: el resto, byte a byte.
  const sinT149 = (f, s) => (f === 'main.css' ? s.replace(/\n\/\* T149 \(v=385\): el ♥[\s\S]*?\.wthree-track-sumar \{[^}]*\}\n/, '') : s);
  // T150 (v=386): `components.css` suma SOLO el bloque de los chips de tipo de «📚 Por escuchar», al final. Se compara sin él.
  const sinT150 = (f, s) => (f === 'components.css' ? s.replace(/\/\* ── Los chips de tipo de «📚 Por escuchar» \(v=386, tanda 150\)[\s\S]*?\.porescuchar-tipos \.porescuchar-chip\.is-on \{[^}]*\}\n/, '') : s);
  // T151 (v=387): `main.css` cambia además la regla `.disco-chip.is-on` (el elegido con el tinte y el anillo por dentro). Se vuelve a la
  // de antes: el bloque `/* T151 (v=387): …` y su regla pasan a ser la línea de siempre.
  const sinT151 = (f, s) => (f === 'main.css' ? s.replace(/\/\* T151 \(v=387\): [\s\S]*?\*\/\n\.disco-chip\.is-on \{[^}]*\}/, '.disco-chip.is-on { background: var(--color-accent); color: white; }') : s);
  // T152 (v=388): `components.css` cambia además la regla `.sort-btn.sort-active` (el botón de orden elegido con el anillo). Se vuelve a la
  // de antes. (El comentario de los chips de «📚 Por escuchar» que la T152 corrigió se va con el bloque T150.)
  const sinT152 = (f, s) => (f === 'components.css' ? s.replace(/\/\* T152 \(v=388\): [\s\S]*?\*\/\n\.sort-btn\.sort-active \{[^}]*\}/, '.sort-btn.sort-active {\n  background: var(--color-accent);\n  color: white;\n  border-color: var(--color-accent);\n}') : s);
  // T154 (v=390): `main.css` cambia además la regla `.wthree-track-like` (el ♥ lleno del modal de W-Three, a 3:1). Se vuelve a la de antes.
  const sinT154 = (f, s) => (f === 'main.css' ? s.replace(/\/\* T154 \(v=390\): [\s\S]*?\*\/\n\.wthree-track-like \{[^}]*\}/, '.wthree-track-like { display: inline-flex; align-items: center; justify-content: center; color: var(--color-accent); }') : s);
  // T155 (v=391): `components.css` suma SOLO el bloque `.modal-nube`, al final. Se compara sin él.
  const sinT155 = (f, s) => (f === 'components.css' ? s.replace(/\n\/\* ── «Nube…» del ⚙ del Dashboard \(tanda 123\)[\s\S]*$/, '') : s);
  const distintas = hojas.filter((f) => sha(sinT154(f, sinT152(f, sinT151(f, sinT150(f, sinT149(f, sinT144(f, sinT155(f, leer('src/css/' + f))))))))) !== sha(deBase('src/css/' + f)));
  ok(hojas.length > 0 && distintas.length === 0, `ninguna hoja de src/css/ cambió (${hojas.length} hojas; distintas: ${JSON.stringify(distintas)})`);
}

console.log(`\n${bien} de ${bien + mal} asserts`);
if (mal) { console.log(`✗ ${mal} fallaron`); process.exit(1); }
console.log('✓ recs-estilo-candado');
