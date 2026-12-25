// «Billboard por época» (`#billboard`, tanda 156, v=392): los temas del Hot 100 de un año o una década que todavía no has escuchado, y una
// playlist con ellos.
//
//   · Abrir = leer lo que ya hay: el JSON de la década, la caché de me gusta, tu historial y lo ya buscado. 0 `/search`, 0 playlists.
//   · «Buscar N» = N `/search`, de una en una, solo de lo que no conoces (`util/billboard.js`) y nunca de algo ya buscado. Para en el
//     primer error (`util/billboard-busqueda.js`): la cuota la comparte toda la app.
//   · Se guarda lo que contestó Spotify por tema; qué candidato se elige se recalcula al pintar.
//   · «Crear playlist» / «Añadir»: cada lote de 100 que sale bien pasa sus temas a «enviados», así que un corte a mitad no los repite.
//
// Vigencia de ruta (v=174/v=195): después de cada `await`, si la ruta ya no es esta, no se toca el DOM. Una escritura confirmada sí
// termina y se anota: dejar la playlist a medias por salir sería peor.

import { spotifyFetch, getCurrentUserId, getBestAvailableLikes, createPlaylist, addTracksToPlaylist } from '../api.js?v=402';
import { idbEntriesEnRango, idbGetCached, idbSetCached } from '../idb.js?v=402';
import { prefKey } from '../storage.js?v=402';
import { HOT100_VERSION } from '../history-keys.js?v=402';
import { loadDays, loadArtistTracks, loadTrackPlays, falloDeLecturaDelHistorial, avisoHistorialIlegibleHtml } from './history-data.js?v=402';
import { getOwnPlaylists } from '../util/playlist-add.js?v=402';
import { confirmModal, promptPlaylistName, escapeHtml, pageHeader, avisoSinLikesHtml } from '../ui/components.js?v=402';
import { showToast } from '../ui/toast.js?v=402';
import { vigilarRuta } from '../util/vigencia-ruta.js?v=402';
import {
  DECADAS, DECADA_DEFECTO, RANGOS, RANGO_DEFECTO, seleccionar, plan, indiceDeEscuchas, indiceDeLikes, etiquetaDecada, claveDeSeleccion,
  nombreSugerido, textoCuenta, textoCorte, textoOtraVersion, textoOtroArtista, claveDeTema, TEXTO_FUENTE, TEXTO_COSTE, TITULO_COSTE, TEXTO_OCUPADO,
} from '../util/billboard.js?v=402';
import { buscarTanda, PREFIJO_TEMA } from '../util/billboard-busqueda.js?v=402';

const ENVIADOS = 'billboard_enviados_v1';
const PLAYLISTS = 'billboard_playlists_v1';
const TANDAS = [25, 50, 100];
const TANDA_DEFECTO = 50;
const POR_PAGINA = 100;
const POR_LOTE = 100;
const FUENTE_URL = 'https://github.com/utdata/rwd-billboard-data';

const SECUNDARIO = 'color:var(--color-text-secondary)';
const CHICO = `${SECUNDARIO};font-size:13px`;
const $ = (sel) => document.querySelector(sel);
const N = (n) => n.toLocaleString('es-ES');
const temasN = (n) => `${N(n)} ${n === 1 ? 'tema' : 'temas'}`;

// ── Lo guardado en `localStorage` (con `prefKey()`): se relee antes de cada escritura, nunca se guarda una copia vieja de memoria ──────
function leerJson(base, vacio) {
  try {
    const v = JSON.parse(localStorage.getItem(prefKey(base)) || 'null');
    return v && typeof v === 'object' && Array.isArray(v) === Array.isArray(vacio) ? v : vacio;
  } catch { return vacio; }
}
function escribirJson(base, valor) {
  try { localStorage.setItem(prefKey(base), JSON.stringify(valor)); return true; } catch (e) {
    console.warn(`[billboard] no se pudo guardar ${base}`, e);
    return false;
  }
}
const anotarEnviados = (claves) => escribirJson(ENVIADOS, [...new Set([...leerJson(ENVIADOS, []), ...claves])]);
const anotarPlaylist = (seleccion, id, nombre) => escribirJson(PLAYLISTS, { ...leerJson(PLAYLISTS, {}), [seleccion]: `${id}|${nombre}` });
function playlistDe(seleccion) {
  const v = leerJson(PLAYLISTS, {})[seleccion];
  const i = typeof v === 'string' ? v.indexOf('|') : -1;
  return i > 0 ? { id: v.slice(0, i), nombre: v.slice(i + 1) } : null;
}
const guardarTema = (clave, registro) => idbSetCached(PREFIJO_TEMA + clave, registro, null);

// ── La vista ─────────────────────────────────────────────────────────────────
export function render(container) {
  const st = {
    ruta: vigilarRuta(),
    decada: DECADA_DEFECTO, anio: null, rango: RANGO_DEFECTO, cuantas: TANDA_DEFECTO,
    porDecada: new Map(), likes: null, sinLikes: false, indice: null, plays: null, buscados: new Map(), enviados: new Set(),
    plan: null, fallaron: new Set(), marcas: new Map(), visibles: POR_PAGINA,
    cargando: true, buscando: false, parar: false, progreso: null, escribiendo: false,
  };
  const opcion = (valor, texto, elegida) => `<option value="${valor}"${elegida ? ' selected' : ''}>${escapeHtml(texto)}</option>`;
  const campo = (id, rotulo, opciones) => `
    <div style="flex:1 1 180px;min-width:0">
      <label for="${id}" style="display:block;${CHICO};margin-bottom:6px">${rotulo}</label>
      <select class="input" id="${id}" disabled style="width:100%">${opciones}</select>
    </div>`;
  container.innerHTML = `
    ${pageHeader({ title: 'Billboard por época' })}
    <p class="bb-intro" style="${SECUNDARIO};margin:0 0 20px">Temas del Hot 100 que todavía no has escuchado. Se buscan en Spotify de a tandas.</p>

    <div class="card" style="margin-bottom:16px">
      <div style="display:flex;gap:12px;flex-wrap:wrap">
        ${campo('bb-decada', 'Década', DECADAS.map((d) => opcion(d, etiquetaDecada(d), d === st.decada)).join(''))}
        ${campo('bb-anio', 'Año', opcion('', 'Toda la década', true))}
        ${campo('bb-rango', 'Puesto más alto', Object.entries(RANGOS).map(([k, r]) => opcion(k, r.etiqueta, k === st.rango)).join(''))}
      </div>
      <p id="bb-cuenta" role="status" style="margin:16px 0 0;font-weight:600">Leyendo lo que ya conoces…</p>
      <div id="bb-fuente" style="margin-top:6px"></div>
      <div id="bb-buscador" hidden style="margin-top:14px">
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <button class="btn btn-secondary" id="bb-buscar">Buscar</button>
          <select class="input" id="bb-cuantas" aria-label="Cuántos temas buscar" style="width:auto">${TANDAS.map((n) => opcion(n, n, n === st.cuantas)).join('')}</select>
          <span id="bb-progreso" role="status" style="${CHICO}"></span>
        </div>
        <p class="bb-coste" title="${escapeHtml(TITULO_COSTE)}" style="${CHICO};margin:8px 0 0">${escapeHtml(TEXTO_COSTE)}</p>
      </div>
    </div>

    <div id="bb-aviso"></div>
    <div id="bb-resultado"></div>
    <p id="bb-pie" style="${CHICO};margin:20px 0 0"></p>
  `;
  $('#bb-decada').onchange = (e) => cambiarDecada(st, Number(e.target.value));
  $('#bb-anio').onchange = (e) => { st.anio = Number(e.target.value) || null; otraSeleccion(st); };
  $('#bb-rango').onchange = (e) => { st.rango = e.target.value; otraSeleccion(st); };
  $('#bb-cuantas').onchange = (e) => { st.cuantas = Number(e.target.value); pintarControles(st); };
  $('#bb-buscar').onclick = () => { if (st.buscando) { st.parar = true; pintarControles(st); } else buscar(st); };
  abrir(st);
}

function errorHtml(mensaje, e) {
  return `
    <div class="card bb-error" style="margin-bottom:16px">
      <p style="margin:0">${escapeHtml(mensaje)}</p>
      ${e ? `<p class="bb-crudo" style="${CHICO};margin:6px 0 0;overflow-wrap:anywhere">${escapeHtml(e?.message || String(e))}</p>` : ''}
    </div>`;
}

// ── Leer ─────────────────────────────────────────────────────────────────────
async function cargarDecada(st, decada) {
  if (st.porDecada.has(decada)) return;
  const res = await fetch(new URL(`../../data/billboard/hot100-${decada}.json?v=${HOT100_VERSION}`, import.meta.url).href);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const datos = await res.json();
  if (!Array.isArray(datos?.temas)) throw new Error('El archivo de la década no tiene la forma esperada.');
  st.porDecada.set(decada, datos);
}

async function abrir(st) {
  const { ruta } = st;
  // Primero el usuario y después las cargas: así es UN `/me`. Si falla, cada carga ya sabe qué hacer sin identidad.
  try { await getCurrentUserId(); } catch (e) { console.warn('[billboard] no se pudo confirmar el usuario', e); }
  if (!ruta.vigente()) return;
  let likes, days, artistTracks, plays, buscados;
  try {
    [, likes, days, artistTracks, plays, buscados] = await Promise.all([
      cargarDecada(st, st.decada), getBestAvailableLikes(), loadDays(), loadArtistTracks(), loadTrackPlays(), idbEntriesEnRango(PREFIJO_TEMA),
    ]);
  } catch (e) {
    // Sin el dato no hay nada que enseñar, y sin lo ya buscado se volvería a gastar cuota en lo mismo: no se sigue a medias.
    console.warn('[billboard] no se pudo abrir', e);
    if (!ruta.vigente()) return;
    $('#bb-cuenta').textContent = '';
    $('#bb-aviso').innerHTML = errorHtml('No se han podido leer los datos de esta vista. Recarga la página para volver a intentarlo.', e);
    return;
  }
  if (!ruta.vigente()) return;
  st.likes = indiceDeLikes(likes?.items);
  st.sinLikes = likes?.source === 'empty';
  st.indice = indiceDeEscuchas(days, artistTracks);
  st.plays = plays;
  st.buscados = new Map(buscados.filter(([, v]) => v?.value).map(([k, v]) => [k.slice(PREFIJO_TEMA.length), v.value]));
  st.enviados = new Set(leerJson(ENVIADOS, []));
  st.cargando = false;
  pintarFuente(st);
  pintarAnios(st);
  otraSeleccion(st);
}

async function cambiarDecada(st, decada) {
  const { ruta } = st;
  const antes = st.decada;
  st.cargando = true;
  pintarControles(st);
  try { await cargarDecada(st, decada); } catch (e) {
    console.warn('[billboard] no se pudo leer la década', e);
    if (!ruta.vigente()) return;
    st.cargando = false;
    $('#bb-decada').value = String(antes);
    pintarControles(st);
    $('#bb-aviso').innerHTML = errorHtml('No se ha podido leer esa década. Vuelve a intentarlo.', e);
    return;
  }
  if (!ruta.vigente()) return;
  st.cargando = false;
  st.decada = decada;
  st.anio = null;
  pintarAnios(st);
  otraSeleccion(st);
}

// ── Pintar ───────────────────────────────────────────────────────────────────
function pintarFuente(st) {
  const fallo = ['days', 'artistTracks', 'plays'].some((k) => falloDeLecturaDelHistorial(k));
  const { fuente } = st.indice;
  let linea = escapeHtml(TEXTO_FUENTE[fuente]);
  if (fuente === 'top') linea = linea.replace('Calendario', '<a href="#calendario" style="color:inherit;text-decoration:underline">Calendario</a>');
  $('#bb-fuente').innerHTML =
    (fallo ? avisoHistorialIlegibleHtml('margin-bottom:4px') : '')
    + (fallo && fuente === 'ninguna' ? '' : `<p class="bb-fuente-linea" data-fuente="${fuente}" style="${CHICO};margin:0 0 4px">${linea}</p>`)
    + (st.sinLikes ? avisoSinLikesHtml('no se descartan los temas que ya te gustan') : '');
}

function pintarAnios(st) {
  const anios = [...new Set(st.porDecada.get(st.decada).temas.map((t) => t[2]))].sort((a, b) => a - b);
  $('#bb-anio').innerHTML = '<option value="">Toda la década</option>' + anios.map((a) => `<option value="${a}">${a}</option>`).join('');
}

function otraSeleccion(st) {
  st.visibles = POR_PAGINA;
  $('#bb-aviso').innerHTML = '';
  pintarTodo(st);
}

function recalcular(st) {
  st.plan = plan(seleccionar(st.porDecada.get(st.decada).temas, st), st);
}

function pintarTodo(st) {
  recalcular(st);
  $('#bb-cuenta').textContent = textoCuenta(st.plan);
  pintarResultado(st);
  pintarControles(st);
  const [a, m, d] = String(st.porDecada.get(st.decada).hasta).split('-');
  $('#bb-pie').innerHTML = `Datos: Hot 100 de Billboard, hasta el ${escapeHtml(`${d}/${m}/${a}`)}, vía <a href="${FUENTE_URL}" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline">utdata/rwd-billboard-data</a>.`;
}

function pintarControles(st) {
  const ocupado = st.cargando || st.buscando || st.escribiendo;
  for (const id of ['#bb-decada', '#bb-anio', '#bb-rango', '#bb-cuantas']) $(id).disabled = ocupado;
  const quedan = st.plan?.porBuscar.length || 0;
  $('#bb-buscador').hidden = !st.plan || (!quedan && !st.buscando);
  const btn = $('#bb-buscar');
  btn.textContent = st.buscando ? (st.parar ? 'Parando…' : 'Parar') : `Buscar ${N(Math.min(st.cuantas, quedan))}`;
  btn.disabled = st.buscando ? st.parar : ocupado || !quedan;
  $('#bb-progreso').textContent = st.buscando ? `${N(st.progreso.hechas)} de ${N(st.progreso.cuantas)}` : '';
  pintarBotones(st);
}

const marcada = (st, fila) => st.marcas.get(fila.clave) ?? !(fila.otraVersion || fila.dudoso);
const marcadas = (st) => st.plan.listos.filter((f) => marcada(st, f));

function pintarBotones(st) {
  const caja = $('#bb-acciones');
  if (!caja) return;
  const ocupado = st.cargando || st.buscando || st.escribiendo;
  const n = marcadas(st).length;
  const destino = playlistDe(claveDeSeleccion(st));
  const crear = $('#bb-crear');
  const anadir = $('#bb-anadir');
  // Con `hidden` a secas se vería igual, vacío: `.btn` trae su propio `display`.
  anadir.style.display = destino ? '' : 'none';
  if (destino) anadir.textContent = `Añadir ${N(n)} a «${destino.nombre}»`;
  crear.textContent = destino ? 'Otra playlist' : `Crear playlist con ${N(n)}`;
  crear.disabled = anadir.disabled = ocupado || !n;
  for (const id of ['#bb-todas', '#bb-ninguna']) $(id).disabled = ocupado;
  caja.querySelectorAll('.bb-check').forEach((c) => { c.disabled = st.escribiendo; });
}

function filaHtml(st, f) {
  const [titulo, artista, anio, puesto] = f.tema;
  const tapa = 'width:40px;height:40px;border-radius:4px;flex:none;background:var(--color-elevated)';
  return `
    <label class="bb-fila" data-clave="${escapeHtml(f.clave)}" style="display:flex;align-items:center;gap:12px;padding:8px 0;cursor:pointer">
      <input type="checkbox" class="bb-check" data-clave="${escapeHtml(f.clave)}"${marcada(st, f) ? ' checked' : ''}>
      ${f.pista.img ? `<img src="${escapeHtml(f.pista.img)}" alt="" loading="lazy" width="40" height="40" style="${tapa};object-fit:cover">` : `<span aria-hidden="true" style="${tapa}"></span>`}
      <span style="flex:1;min-width:0;overflow-wrap:anywhere">
        <span style="display:block">${escapeHtml(titulo)}</span>
        <span class="bb-artista" style="display:block;${CHICO}">${escapeHtml(artista)}</span>
        ${f.otraVersion ? `<span class="bb-otra-version" style="display:block;${CHICO}">${escapeHtml(textoOtraVersion(f.pista.n))}</span>` : ''}
        ${f.dudoso ? `<span class="bb-otro-artista" style="display:block;${CHICO}">${escapeHtml(textoOtroArtista(f.pista.a))}</span>` : ''}
      </span>
      <span class="bb-puesto" style="flex:none;${CHICO}">${anio} · puesto ${puesto}</span>
    </label>`;
}

function noEncontradoHtml({ tema, candidatos }) {
  const vistos = candidatos.slice(0, 3).map((c) => `«${c.n}», de ${(c.a || []).join(', ')}`).join(' · ');
  return `
    <li style="margin:0 0 10px;overflow-wrap:anywhere">
      ${escapeHtml(tema[0])} <span style="${SECUNDARIO}">· ${escapeHtml(tema[1])}</span>
      <div style="${CHICO}">${vistos ? `Spotify devolvió: ${escapeHtml(vistos)}` : 'Spotify no devolvió nada.'}</div>
    </li>`;
}

function pintarResultado(st) {
  const res = $('#bb-resultado');
  const { listos, noEncontrados } = st.plan;
  const abierto = !!$('#bb-no-encontrados')?.open;
  const quedan = listos.length - st.visibles;
  res.innerHTML = `
    ${listos.length ? `
      <div class="card" id="bb-acciones">
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px">
          <button class="btn btn-secondary btn-sm" id="bb-todas">Marcar todas</button>
          <button class="btn btn-secondary btn-sm" id="bb-ninguna">Ninguna</button>
          <button class="btn btn-secondary btn-sm" id="bb-anadir" style="display:none;max-width:100%;white-space:normal"></button>
          <button class="btn btn-secondary btn-sm" id="bb-crear"></button>
        </div>
        <div id="bb-lista">${listos.slice(0, st.visibles).map((f) => filaHtml(st, f)).join('')}</div>
        ${quedan > 0 ? `<button class="btn btn-secondary btn-sm" id="bb-mas" style="margin-top:8px">Mostrar ${N(Math.min(POR_PAGINA, quedan))} más</button>` : ''}
      </div>` : ''}
    ${noEncontrados.length ? `
      <details id="bb-no-encontrados" class="card" style="margin-top:16px"${abierto ? ' open' : ''}>
        <summary style="cursor:pointer">No encontrados (${N(noEncontrados.length)})</summary>
        <ul style="list-style:none;padding:0;margin:12px 0 0">${noEncontrados.map(noEncontradoHtml).join('')}</ul>
      </details>` : ''}
  `;
  if (!listos.length) return;
  const marcar = (v) => {
    for (const f of listos) st.marcas.set(f.clave, v);
    res.querySelectorAll('.bb-check').forEach((c) => { c.checked = v; });
    pintarBotones(st);
  };
  $('#bb-todas').onclick = () => marcar(true);
  $('#bb-ninguna').onclick = () => marcar(false);
  $('#bb-lista').onchange = (e) => { st.marcas.set(e.target.dataset.clave, e.target.checked); pintarBotones(st); };
  $('#bb-crear').onclick = () => mandar(st, { otra: true });
  $('#bb-anadir').onclick = () => mandar(st, { otra: false });
  if ($('#bb-mas')) $('#bb-mas').onclick = () => { st.visibles += POR_PAGINA; pintarResultado(st); pintarBotones(st); };
}

// ── Buscar ───────────────────────────────────────────────────────────────────
// Lo que falló sin ser la cuota va al final, lo último que falló lo último: si no, un tema que siempre da error trabaría la cola. Solo en memoria.
function enCola(st) {
  const faltan = new Map(st.plan.porBuscar.map((t) => [claveDeTema(t), t]));
  const alFinal = [...st.fallaron].filter((c) => faltan.has(c)).map((c) => faltan.get(c));
  return [...st.plan.porBuscar.filter((t) => !st.fallaron.has(claveDeTema(t))), ...alFinal];
}

async function buscar(st) {
  if (st.cargando || st.buscando || st.escribiendo || !st.plan?.porBuscar.length) return;
  const { ruta } = st;
  const temas = enCola(st);
  st.buscando = true;
  st.parar = false;
  st.progreso = { hechas: 0, cuantas: Math.min(st.cuantas, temas.length) };
  $('#bb-aviso').innerHTML = '';
  pintarControles(st);

  let r;
  try {
    r = await buscarTanda({
      temas,
      cuantas: st.progreso.cuantas,
      pedir: spotifyFetch,
      guardar: guardarTema,
      leer: (clave) => idbGetCached(PREFIJO_TEMA + clave),
      esperar: (ms) => new Promise((listo) => setTimeout(listo, ms)),
      seguir: () => !st.parar && ruta.vigente(),
      candados: navigator.locks,
      alGuardar: ({ clave, registro, busquedas }) => {
        st.buscados.set(clave, registro);
        if (!ruta.vigente()) return;
        st.progreso.hechas = busquedas;
        recalcular(st);
        $('#bb-cuenta').textContent = textoCuenta(st.plan);
        pintarControles(st);
      },
    });
  } catch (error) {
    r = { corte: { tipo: 'error', busquedas: st.progreso.hechas, error } };
  }
  st.buscando = false;
  if (r.corte?.error) console.warn('[billboard] la búsqueda paró:', r.corte.error);
  if (r.corte?.tema) {
    const clave = claveDeTema(r.corte.tema);
    if (r.corte.error?.status === 429) r.corte.tema = null;
    else { st.fallaron.delete(clave); st.fallaron.add(clave); }
  }
  if (!ruta.vigente()) return;
  pintarTodo(st);
  if (r.ocupado) $('#bb-aviso').innerHTML = errorHtml(TEXTO_OCUPADO);
  else if (r.corte) $('#bb-aviso').innerHTML = errorHtml(textoCorte(r.corte), r.corte.error);
}

// ── La playlist ──────────────────────────────────────────────────────────────
async function mandar(st, { otra }) {
  if (st.cargando || st.buscando || st.escribiendo) return;
  const filas = marcadas(st);
  if (!filas.length) return;
  const { ruta } = st;
  const seleccion = claveDeSeleccion(st);
  // Dos clics = una playlist: la bandera, en el mismo paso del clic.
  st.escribiendo = true;
  pintarControles(st);
  let enviadas = 0;
  let destino = null;
  try {
    destino = await elegirDestino(st, seleccion, filas.length, otra);
    if (destino) {
      let anotado = true;
      if (!destino.id) {
        const creada = await createPlaylist(destino.nombre, `Temas del Hot 100 de Billboard que no había escuchado · ${destino.nombre}`);
        if (!creada?.id) throw new Error('Spotify no ha devuelto la playlist creada.');
        destino.id = creada.id;
        anotado = anotarPlaylist(seleccion, creada.id, destino.nombre);
      }
      for (let i = 0; i < filas.length; i += POR_LOTE) {
        const lote = filas.slice(i, i + POR_LOTE);
        await addTracksToPlaylist(destino.id, lote.map((f) => `spotify:track:${f.pista.id}`));
        const claves = lote.flatMap((f) => f.claves);
        for (const c of claves) st.enviados.add(c);
        anotado = anotarEnviados(claves) && anotado;
        enviadas += lote.length;
      }
      if (ruta.vigente()) {
        showToast(`${temasN(enviadas)} en «${destino.nombre}».`, 'success');
        if (!anotado) showToast('No se ha podido guardar en este navegador lo que ya está en la playlist: al recargar volverá a salir en la lista.', 'warning');
      }
    }
  } catch (e) {
    console.warn('[billboard] no se pudo escribir la playlist', e);
    if (ruta.vigente()) {
      const antes = enviadas ? `Se han añadido ${temasN(enviadas)} y faltan ${N(filas.length - enviadas)}: ` : 'No se han podido añadir los temas: ';
      showToast(antes + (e?.message || e), 'error');
    }
  }
  st.escribiendo = false;
  if (ruta.vigente()) pintarTodo(st);
}

/** A dónde van: `{ id, nombre }` (una que ya existe), `{ nombre }` (hay que crearla) o `null` (cancelado, o la ruta cambió). */
async function elegirDestino(st, seleccion, n, otra) {
  const { ruta } = st;
  const guardada = otra ? null : playlistDe(seleccion);
  if (guardada) {
    // 🔴 Spotify acepta añadir a una playlist que borraste, y no la verías: se mira que siga entre las tuyas, sin el memo.
    const propias = await getOwnPlaylists({ force: true });
    if (!ruta.vigente()) return null;
    const nombre = escapeHtml(guardada.nombre);
    if (propias.some((p) => p.id === guardada.id)) {
      const ok = await confirmModal(`Añadir ${temasN(n)}`, `Se añaden al final de «${nombre}».`, 'Añadir');
      return ok && ruta.vigente() ? guardada : null;
    }
    const crear = await confirmModal('Esa playlist ya no está', `«${nombre}» no aparece entre tus playlists. ¿Quieres crear otra?`, 'Crear otra');
    if (!crear || !ruta.vigente()) return null;
  }
  const nombre = await promptPlaylistName(nombreSugerido(st), { trackCount: n });
  return nombre && ruta.vigente() ? { nombre } : null;
}
