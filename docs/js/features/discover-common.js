// Lógica común entre #discover-artists ("Sin escuchar de tus artistas") y
// #new-releases ("Novedades de tus artistas"). Ambas features:
//   - toman los artistas top de tus likes
//   - traen la discografía completa vía Spotify API (cacheada 30d en IDB)
//   - la cruzan con el índice unificado de álbumes escuchados
//     (util/album-heard.js: historial completo + likes + listened + w-three)
//   - permiten "+ Biblioteca" y "Crear playlist con lo elegido"

import { idbGet, idbGetCached, idbSetCached, idbDel, idbEntriesByPrefix, idbAllKeys } from '../idb.js?v=403';
import { getArtistAlbumsConFuente, buscarDiscografiaPorNombre, searchArtistByName, getAlbumTracks, saveToLibrary, saveAlbumsToLibrary, albumsInLibrary, olvidarBibliotecaGuardada, createPlaylist, addTracksToPlaylist } from '../api.js?v=403';
import { albumKey } from '../util/album-key.js?v=403';
import { cardKey, cardKeyLegacy, albumCreditName, keyOfPlaylistTrack } from '../util/discover-key.js?v=403';
import { escapeHtml, confirmModal } from '../ui/components.js?v=403';
import { vigilarRuta } from '../util/vigencia-ruta.js?v=403';
import { openModal, closeTop } from '../ui/modal-stack.js?v=403';
import { showToast } from '../ui/toast.js?v=403';
import { openPlaylistPicker } from '../ui/playlist-picker.js?v=403';
import { getOwnPlaylists, addUrisToPlaylists, toastAddResult } from '../util/playlist-add.js?v=403';
import { openArtistCard } from './artist-card.js?v=403';
import { openAlbumCard } from './album-card.js?v=403';
import { createHiddenStore, createLocalStore } from '../util/hidden-sync.js?v=403';
import { recuperarUriDeAlbumKey, REGLAS_VERSION } from '../util/hidden-recover.js?v=403';
import { getPreview } from '../api/preview-providers.js?v=403';
import { togglePreview, playingKey, attachHover } from '../ui/preview-player.js?v=403';
import { coverUrl } from '../util/cover-size.js?v=403';
import { fechaDelFallo } from '../util/escaneo-fallos.js?v=403';
import { SCAN_TTL_MS, escaneoVencido, textoFrescura, crearMarcasDeFrescura } from '../util/frescura-escaneo.js?v=403';
import { FILTROS as FILTROS_DEF, saveFiltros } from '../util/discover-filters.js?v=403';
import { esEPoAlbum } from '../util/release-size.js?v=403';
import { iconoPlay, iconoPausa, iconoPuntos, iconoOjo, iconoOjoTachado } from '../ui/icons.js?v=403';
import {
  DISCO_BASE_PREFIX, PRESUPUESTO_REFRESCO, RECIENTE_MAX_PAGINAS,
  crearBase, sumarCompleta, sumarReciente, tocaReciente, rangoReciente,
  fusionarBases, armarExportacion, leerImportacion,
} from '../util/disco-base.js?v=403';
import {
  estimarCostoDeEscaneo, clasificarArtistas, totalizarCosto, costoDeUno, superaUmbral, PAGINAS_POR_ARTISTA,
} from '../util/costo-escaneo.js?v=403';

const DISCO_TTL_MIN = 30 * 24 * 60;       // 30 días
const ARTIST_ID_TTL_MIN = 60 * 24 * 60;   // 60 días — los ids no cambian

export async function getArtistIdCached(nameLower, displayName, seedId) {
  const key = `discover_artist_id_${nameLower}`;
  if (seedId) {
    try { await idbSetCached(key, seedId, ARTIST_ID_TTL_MIN); } catch { /* ignora */ }
    return seedId;
  }
  try {
    const cached = await idbGetCached(key);
    if (cached) return cached;
  } catch { /* ignora */ }
  const found = await searchArtistByName(displayName);
  if (!found?.id) return null;
  try { await idbSetCached(key, found.id, ARTIST_ID_TTL_MIN); } catch { /* ignora */ }
  return found.id;
}

// ── La discografía de un artista: base permanente (v=229) ──────────────────
//
// Hasta v=228 vivía en `discover_artist_disco_v2_{id}` con 30 días de TTL, y
// `idbGetCached` la borraba al leerla vencida: lo conseguido se volvía a pagar
// cada mes con una cuota de 100 requests. Desde v=229 vive en
// `discover_disco_base_v1_{id}` SIN caducidad, como UNIÓN por id de todo lo
// visto (ver `util/disco-base.js`), y lo reciente se mira aparte con un
// `/search` `year:` cada 30 días.
//
// La clave es COMPARTIDA por #new-releases y #discover-artists, igual que la
// vieja: esta función es la única puerta de las dos.
//
// `ronda` (de `nuevaRondaDeRefresco`) decide si se mira lo reciente y con qué
// presupuesto. Sin ronda no se refresca nada: se sirve la base.

const DISCO_V2_PREFIX = 'discover_artist_disco_v2_';

function slimDe(al) {
  return {
    id: al.id,
    name: al.name,
    type: al.album_type,          // 'album' | 'single' | 'compilation'
    img: coverUrl(al.images, 'grande'),
    release: al.release_date || '',
    total: al.total_tracks || 0,
    artists: (al.artists || []).map(a => ({ id: a.id, name: a.name })),
  };
}

async function leerBase(artistId) {
  try {
    const w = await idbGet(`${DISCO_BASE_PREFIX}${artistId}`);
    const b = w?.value;
    return b && Array.isArray(b.items) ? b : null;
  } catch { return null; }
}

async function guardarBase(artistId, base) {
  // `ttl` null = sin caducidad (idb.js).
  await idbSetCached(`${DISCO_BASE_PREFIX}${artistId}`, base, null);
  _estadoDisco.set(artistId, { fuente: base.fuente, cortada: !!base.cortada, estimada: !!base.estimada });
}

/**
 * Una ronda de escaneo: cuánto puede gastar en mirar lo reciente. Cada vista
 * crea una por escaneo; «Actualizar» la crea con `forzar`.
 */
export function nuevaRondaDeRefresco({ forzar = false } = {}) {
  return {
    forzar,
    presupuesto: PRESUPUESTO_REFRESCO,
    gastado: 0,
    refrescados: 0,
    nuevos: 0,
    pendientes: 0,      // les tocaba y no entraron en el presupuesto
    fallos: 0,
    parada: null,       // motivo si se dejó de refrescar en esta ronda (p. ej. 429)
  };
}

async function refrescarReciente(artistId, artistName, base, ronda) {
  if (!ronda || !tocaReciente(base, { forzar: ronda.forzar })) return base;
  if (ronda.parada || ronda.gastado >= ronda.presupuesto) { ronda.pendientes++; return base; }
  const year = rangoReciente(base);
  try {
    const r = await buscarDiscografiaPorNombre(artistId, artistName, { year, maxPages: RECIENTE_MAX_PAGINAS });
    ronda.gastado += r.paginas || 1;
    const nueva = sumarReciente(base, r.items.map(slimDe), { year });
    const agregados = nueva.items.length - base.items.length;
    ronda.refrescados++;
    ronda.nuevos += agregados;
    await guardarBase(artistId, nueva);
    return nueva;
  } catch (e) {
    ronda.fallos++;
    ronda.gastado++;
    // Un 429 de /search es la cuota de TODA la app: se deja de refrescar en
    // esta ronda. La base se sigue sirviendo igual — nada se pierde.
    if (e.status === 429 || /rate limit/i.test(e.message)) ronda.parada = `Spotify limitó la búsqueda (${e.message})`;
    console.info(`[disco-base] no se pudo mirar lo reciente de «${artistName}»: ${e.message}`);
    return base;
  }
}

export async function getArtistDiscoCached(artistId, artistName, ronda = null) {
  await migrarDiscografiasViejas();
  let base = await leerBase(artistId);
  if (base) {
    base = await refrescarReciente(artistId, artistName, base, ronda);
    return base.items;
  }
  // Sin base: la discografía entera, como siempre. Sin limit explícito: api.js
  // sabe cuál es el máximo que acepta Spotify hoy (10 desde 2026-08-11) y
  // pagina hasta el final igual.
  const { items, fuente, cortada } = await getArtistAlbumsConFuente(artistId, artistName, { includeSingles: true });
  const slim = items.map(slimDe);
  // Una discografía VACÍA no se guarda (la v1 guardó vacías 30 días cuando el
  // endpoint fallaba y se siguieron sirviendo con el fetch ya arreglado).
  if (slim.length) {
    try { await guardarBase(artistId, crearBase(slim, { fuente, cortada })); } catch { /* ignora */ }
  }
  return slim;
}

// ── Migración a la base: sin un solo request (v=229) ────────────────────────
//
// Las discografías de antes de v=229 (`discover_artist_disco_v2_{id}`, 30 días)
// pasan a la base la primera vez que se abre cualquiera de las dos vistas. Se
// leen CRUDAS, sin mirar `expiry`: si alguna ya venció y nadie la leyó todavía,
// se rescata igual. Se suma además la copia que guardan los dos cachés de
// escaneo (7 días), que puede tener lanzamientos que la otra no. Las claves
// viejas NO se borran: caducan solas, y hasta entonces son una copia de más.
//
// La fuente: si hay `discover_artist_disco_fuente_{id}` (v=226) se usa tal cual;
// si no, se estima como hasta ahora (orden del nativo), y queda `estimada`.
// La hora de la base es el `storedAt` de la vieja, no «ahora»: así lo reciente
// se refresca escalonado (hoy son tres tandas: 03/09, 15/09 y 16/09) y no las
// 300 el mismo día.
const MIGRACION_LOG_KEY = 'disco_base_migracion_v1';
let _migracion = null;

export function migrarDiscografiasViejas() {
  if (!_migracion) _migracion = hacerMigracion().catch(e => {
    console.warn('[disco-base] la migración falló:', e);
    _migracion = null;   // no se memoiza un fracaso: la próxima entrada lo reintenta
    return { error: e.message };
  });
  return _migracion;
}

async function hacerMigracion() {
  const [viejas, fuentes, bases, scanNR, scanDA] = await Promise.all([
    idbEntriesByPrefix(DISCO_V2_PREFIX),
    idbEntriesByPrefix(FUENTE_PREFIX),
    idbEntriesByPrefix(DISCO_BASE_PREFIX),
    idbGet('discover_scan_new_releases'),
    idbGet('discover_scan_discover_artists'),
  ]);
  const yaBase = new Set(bases.map(([k]) => k.slice(DISCO_BASE_PREFIX.length)));
  const fuentePorId = new Map(fuentes.map(([k, w]) => [k.slice(FUENTE_PREFIX.length), w?.value]));
  const copias = new Map();   // id → [items de los cachés de escaneo]
  for (const w of [scanNR, scanDA]) {
    for (const a of (w?.value?.artists || [])) {
      if (!a?.id || !Array.isArray(a.disco) || !a.disco.length) continue;
      if (!copias.has(a.id)) copias.set(a.id, []);
      copias.get(a.id).push(...a.disco);
    }
  }
  const informe = { t: Date.now(), viejas: viejas.length, yaEstaban: 0, migradas: 0, lanzamientos: 0, sumadosDeEscaneo: 0, vacias: 0 };
  const ids = new Set([...viejas.map(([k]) => k.slice(DISCO_V2_PREFIX.length)), ...copias.keys()]);
  const porId = new Map(viejas.map(([k, w]) => [k.slice(DISCO_V2_PREFIX.length), w]));
  for (const id of ids) {
    if (yaBase.has(id)) { informe.yaEstaban++; continue; }
    const w = porId.get(id);
    const items = Array.isArray(w?.value) ? w.value : [];
    const t = w?.storedAt || copias.has(id) && (scanNR?.storedAt || scanDA?.storedAt) || Date.now();
    const meta = fuentePorId.get(id);
    const ref = items.length ? items : (copias.get(id) || []);
    if (!ref.length) { informe.vacias++; continue; }
    let fuente, cortada, estimada;
    if (meta && meta.fuente) {
      ({ fuente } = meta); cortada = !!meta.cortada; estimada = false;
    } else {
      // La misma estimación que hacía `estadoDiscografia` hasta v=228.
      const nativo = ref.length > 40 || tieneOrdenNativo(ref);
      fuente = nativo ? 'nativo' : 'busqueda';
      cortada = nativo ? ref.length >= 200 : ref.length >= 40;
      estimada = true;
    }
    let base = crearBase(ref, { fuente, cortada, estimada, t, via: 'migracion' });
    const extra = copias.get(id) || [];
    if (extra.length) {
      const antes = base.items.length;
      base = sumarReciente(base, extra, { t });   // `t` viejo: no cuenta como refresco
      base.historial = base.historial.slice(0, 1);
      informe.sumadosDeEscaneo += base.items.length - antes;
    }
    await guardarBase(id, base);
    informe.migradas++;
    informe.lanzamientos += base.items.length;
  }
  try { localStorage.setItem(MIGRACION_LOG_KEY, JSON.stringify(informe)); } catch { /* lleno */ }
  if (informe.migradas) console.info(`[disco-base] migradas ${informe.migradas} discografías a la base (${informe.lanzamientos} lanzamientos, ${informe.sumadosDeEscaneo} sumados de los cachés de escaneo), 0 requests`);
  return informe;
}

// ── Exportar / importar la base (v=229) ─────────────────────────────────────
// El mismo patrón que «Exportar cache» / «Importar cache» de #genre: un JSON
// que se baja con un <a download> y se sube con un <input type=file>. La base
// vive en la IndexedDB de UN navegador y Ian trabaja en dos máquinas.
//
// Importar es UNIÓN, nunca reemplazo: por artista, `fusionarBases` junta lo de
// este navegador con lo del archivo. Importar dos veces el mismo archivo no
// cambia nada; importar uno viejo no borra nada nuevo.

export async function exportarBase() {
  await migrarDiscografiasViejas();
  const bases = {};
  for (const [k, w] of await idbEntriesByPrefix(DISCO_BASE_PREFIX)) {
    const b = w?.value;
    if (b && Array.isArray(b.items)) bases[k.slice(DISCO_BASE_PREFIX.length)] = b;
  }
  return armarExportacion(bases);
}

export async function importarBase(parsed) {
  const leido = leerImportacion(parsed);
  if (!leido.ok) throw new Error(leido.error);
  await migrarDiscografiasViejas();
  const r = { nuevas: 0, ampliadas: 0, iguales: 0, lanzamientosNuevos: 0, descartadas: leido.descartadas };
  for (const [id, suya] of Object.entries(leido.bases)) {
    const mia = await leerBase(id);
    if (!mia) {
      await guardarBase(id, suya);
      r.nuevas++;
      r.lanzamientosNuevos += suya.items.length;
      continue;
    }
    const junta = fusionarBases(mia, suya);
    const suma = junta.items.length - mia.items.length;
    if (suma > 0 || junta.cortada !== mia.cortada || junta.recienteAt !== mia.recienteAt) {
      await guardarBase(id, junta);
      if (suma > 0) { r.ampliadas++; r.lanzamientosNuevos += suma; } else r.iguales++;
    } else r.iguales++;
  }
  // Los cachés de escaneo (7 días) guardan su propia copia de cada discografía:
  // sin tirarlos, lo importado no se vería hasta que caduquen. Se tiran SOLO
  // ellos; la base no se toca.
  for (const k of ['discover_scan_new_releases', 'discover_scan_discover_artists']) {
    try { await idbDel(k); } catch { /* ignora */ }
  }
  return r;
}

/** El control de la base para la topbar de una vista (`pfx` = prefijo de ids). */
//
// ── Por qué UN botón y no dos (v=235) ────────────────────────────────────────
//
// v=229 metió «Exportar base» e «Importar base» en una barra que ya venía
// cargada, y en #new-releases dejó de entrar: esa vista tiene tres grupos de
// chips (likes, meses y tipo) contra el grupo único de #discover-artists, así
// que «Importar base» caía sola a una segunda fila a 1366 px. Medido en
// `tests/banco/barra.html`, que lee el marcado del fuente de las dos vistas.
//
// Los dos rótulos ocupaban ~250 px y sobraba por poco más de 120: con acortar
// uno no alcanzaba. Y ninguna de las dos operaciones es de uso diario —son las
// de mudar el navegador a otra máquina—, mientras que lo que las rodea son los
// filtros que se tocan a cada rato. Un botón que abre las dos deja la fila
// entera y pone la jerarquía donde va.
//
// De paso se gana algo: lo que explicaba cada botón vivía en un `title`, que no
// se lee sin dejar el ratón quieto encima. Ahora está escrito en el modal,
// donde se decide.
export function botonesBaseHtml(pfx) {
  return `
    <button class="btn btn-secondary btn-sm" id="${pfx}-base" title="Exportar o importar la base de discografías de este navegador. La comparten «Sin escuchar» y «Novedades».">Base…</button>
    <input type="file" id="${pfx}-base-input" accept="application/json,.json" hidden>`;
}

function abrirModalBase(pfx, onExportar, onImportar) {
  const overlay = openModal({
    id: `disco-base:${pfx}`,
    html: `
    <div class="modal" style="max-width:460px">
      <div class="modal-hdr">
        <h3 class="modal-hdr-title">Base de discografías</h3>
        <button class="btn btn-secondary btn-sm" data-close-modal title="Cerrar" aria-label="Cerrar">✕</button>
      </div>
      <p style="color:var(--color-text-secondary);font-size:13px;line-height:1.55;margin:0 0 16px">
        Los catálogos de tus artistas que este navegador ya ha pedido a Spotify. La comparten «Sin escuchar» y «Novedades», y rehacerla cuesta cuotas, así que vale la pena llevársela de una máquina a otra.
      </p>
      <div style="display:grid;grid-template-columns:auto 1fr;gap:10px 12px;align-items:center">
        <button class="btn btn-secondary" id="disco-base-export" style="white-space:nowrap">Exportar base</button>
        <span style="font-size:12px;color:var(--color-text-muted);line-height:1.5">Baja un JSON con la base de este navegador.</span>
        <button class="btn btn-secondary" id="disco-base-import" style="white-space:nowrap">Importar base</button>
        <span style="font-size:12px;color:var(--color-text-muted);line-height:1.5">Suma la base de otro navegador a la de este. No borra nada: junta las dos.</span>
      </div>
    </div>
  `,
  });
  const exp = overlay.querySelector('#disco-base-export');
  const imp = overlay.querySelector('#disco-base-import');
  if (exp) exp.onclick = () => onExportar(exp);
  if (imp) imp.onclick = () => onImportar();
  return overlay;
}

// ── El aviso de coste, antes de gastar (v=242) ─────────────────────────────
//
// Las dos vistas escaneaban al ABRIRSE (el `render()` de las dos terminaba en
// `scanArtists()`), así que el gasto arrancaba sin que nadie lo hubiera pedido.
// La regla era: si el escaneo supera el umbral, NO EMPIEZA hasta que se
// confirme. Avisar mientras ya está corriendo no sirve — la cuota se gasta
// durante el escaneo, no al final.
//
// ⚠️ v=261: abrir la vista y el chip de umbral YA NO ESCANEAN, ni preguntando
// (tests/sin-escaneo-automatico.test.mjs). Este aviso y el selector sobreviven
// para los actos explícitos —«Actualizar», «Base…» y el botón «Elegir más
// artistas…»— y como defensa: quien llegue a `scanArtists()` sin el motivo
// 'autorizado' pasa por `acotarEscaneo()`. Hoy nadie lo hace.
//
// El diálogo se arma con el número YA calculado (`util/costo-escaneo.js`, todo
// local, 0 requests), así que decir que no cuesta exactamente lo mismo que no
// haber abierto la vista.

const nES = (x) => x.toLocaleString('es-ES');

// Las piezas del aviso, compartidas por los dos diálogos (el de sí/no y el
// selector de artistas). Se arman desde el objeto de `totalizarCosto()`, así que
// el selector las vuelve a llamar en cada casilla y el texto sigue al número.

function lineasDeCostoHtml(est) {
  const lineas = [];
  if (est.sinBase) {
    lineas.push(`<li><b>${nES(est.sinBase)}</b> ${est.sinBase === 1 ? 'artista no tiene' : 'artistas no tienen'} la discografía guardada, así que hay que pedirla entera: unas <b>${nES(est.nativos)} peticiones</b>.</li>`);
  }
  if (est.aRefrescar) {
    lineas.push(`<li><b>${nES(est.aRefrescar)}</b> ${est.aRefrescar === 1 ? 'discografía' : 'discografías'} ya guardadas, solo para mirar si ha salido algo nuevo: <b>${nES(est.aRefrescar)} ${est.aRefrescar === 1 ? 'búsqueda' : 'búsquedas'}</b>.</li>`);
  }
  if (est.sinId) {
    lineas.push(`<li><b>${nES(est.sinId)}</b> ${est.sinId === 1 ? 'artista sin identificar' : 'artistas sin identificar'}: <b>${nES(est.sinId)} ${est.sinId === 1 ? 'búsqueda' : 'búsquedas'}</b> más.</li>`);
  }
  return lineas.join('');
}

// Honestidad sobre el número: con artistas sin base no se puede saber de
// antemano, porque depende de cuántos lanzamientos tenga cada uno.
function precisionHtml(est) {
  if (!est.total) return '';
  return est.exacto
    ? `<p style="margin:0 0 14px;font-size:12px;color:var(--color-text-muted);line-height:1.5">Este número es exacto: una petición por discografía.</p>`
    : `<p style="margin:0 0 14px;font-size:12px;color:var(--color-text-muted);line-height:1.5">El total es una estimación: no se puede saber exacto hasta preguntarle a Spotify cuántos lanzamientos tiene cada artista. El mínimo son ${nES(est.minimo)} peticiones; la media medida sobre las discografías que ya tienes son ${nES(PAGINAS_POR_ARTISTA)} por artista.</p>`;
}

// Las consecuencias, que son lo que de verdad importa: cuánto dura el bloqueo y
// qué deja de funcionar mientras tanto.
function consecuenciasHtml(est) {
  const consecuencias = [];
  if (est.nativos) {
    consecuencias.push(`<li>El límite de Spotify para discografías son <b>100 peticiones</b>. Si se agota, durante <b>hora y media</b> no se puede descargar ninguna discografía nueva. Lo ya guardado se sigue viendo.</li>`);
  }
  if (est.busquedas || est.nativos) {
    consecuencias.push(`<li>Al agotarse ese límite, la app pasa a usar la búsqueda, que es <b>el mismo cupo que usa el buscador de toda la aplicación</b>. Si también se agota, <b>buscar deja de funcionar unas 3 horas</b>.</li>`);
  }
  consecuencias.push(`<li>Los dos límites son <b>de tu cuenta de Spotify, no de este navegador</b>: gastarlos aquí los gasta también en el otro ordenador.</li>`);
  return consecuencias.join('');
}

function numeroGrandeHtml(est) {
  return `${est.exacto ? '' : '~'}${nES(est.total)} ${est.total === 1 ? 'petición' : 'peticiones'}`;
}

/**
 * Pide permiso para gastar. Devuelve `true` si se confirma y `false` en
 * cualquier otra salida (botón «Cancelar», ✕, Escape o clic en el fondo).
 *
 * Desde v=259 lo usa solo «Actualizar» (e «Importar base»): las puertas que
 * dejan elegir artistas van por `elegirArtistasAEscanear()`.
 */
export function confirmarCostoDeEscaneo(est, { motivo = 'automatico' } = {}) {
  return new Promise((resolve) => {
    let decidido = false;
    const cerrar = (ok) => { if (!decidido) { decidido = true; resolve(ok); } };

    // El titular cambia según quién disparó el escaneo: «Actualizar» es algo
    // que el usuario pidió, abrir la vista no.
    const titulo = motivo === 'pedido'
      ? 'Esto va a pedir datos a Spotify'
      : 'Esta vista quiere pedir datos a Spotify';
    const entradilla = motivo === 'pedido'
      ? 'Antes de empezar, lo que va a costar:'
      : 'No se ha pedido nada todavía. Al abrirse, esta vista busca lanzamientos nuevos, y hoy eso sale caro:';

    const overlay = openModal({
      id: 'costo-escaneo',
      onClose: () => cerrar(false),
      html: `
      <div class="modal modal-picker" style="max-width:520px">
        <div class="modal-hdr">
          <h3 class="modal-hdr-title">${titulo}</h3>
          <button class="btn btn-secondary btn-sm" data-close-modal title="Cerrar" aria-label="Cerrar">✕</button>
        </div>
        <div class="picker-scroll">
        <p style="color:var(--color-text-secondary);font-size:13px;line-height:1.55;margin:0 0 12px">${entradilla}</p>
        <div style="background:var(--color-elevated);border-radius:8px;padding:12px 14px;margin:0 0 12px">
          <div style="font-size:22px;font-weight:600;line-height:1.2">${numeroGrandeHtml(est)}</div>
          <div style="font-size:12px;color:var(--color-text-muted);margin-top:2px">para escanear ${nES(est.artistas)} ${est.artistas === 1 ? 'artista' : 'artistas'}</div>
        </div>
        <ul style="margin:0 0 12px;padding-left:18px;font-size:13px;line-height:1.6;color:var(--color-text-secondary)">${lineasDeCostoHtml(est)}</ul>
        ${precisionHtml(est)}
        <p style="margin:0 0 6px;font-size:13px;font-weight:600">Si se agota la cuota</p>
        <ul style="margin:0 0 18px;padding-left:18px;font-size:12.5px;line-height:1.6;color:var(--color-text-secondary)">${consecuenciasHtml(est)}</ul>
        </div>
        <div class="modal-actions" style="display:flex;gap:10px;justify-content:flex-end">
          <button class="btn btn-secondary" id="costo-cancelar">Cancelar</button>
          <button class="btn btn-primary" id="costo-seguir">Sí, pedirlo</button>
        </div>
      </div>
    `,
    });

    const seguir = overlay.querySelector('#costo-seguir');
    const cancelar = overlay.querySelector('#costo-cancelar');
    if (seguir) seguir.onclick = () => { cerrar(true); closeTop(); };
    if (cancelar) cancelar.onclick = () => { cerrar(false); closeTop(); };
  });
}

/**
 * La guarda de sí/no: estima, y si supera el umbral pide permiso.
 *
 * Devuelve `true` si el escaneo puede arrancar. Cuenta ANTES de cualquier
 * `await` que gaste: la estimación es toda local (IndexedDB `readonly`) y el
 * diálogo se resuelve antes de que se cree un solo worker. Una guarda que
 * cuenta DESPUÉS del `await` deja pasar la ráfaga entera — pasó el 23/09, con
 * 109 requests de golpe.
 *
 * La usan «Actualizar» e «Importar base», que rehacen la vista ENTERA desde la
 * base: elegir un subconjunto ahí dejaría el resto de la vista vacía (el caché
 * del escaneo ya se tiró), así que no pasan por el selector.
 */
export async function autorizarEscaneo(artistas, { forzar = false, motivo = 'automatico' } = {}) {
  if (!artistas.length) return true;
  const est = await estimarCostoDeEscaneo(artistas, { forzar });
  if (!superaUmbral(est)) return true;
  return confirmarCostoDeEscaneo(est, { motivo });
}

// ── Artistas a la carta: el selector (v=259) ───────────────────────────────
//
// «Cargar más artistas +50» metía 50 artistas en la cola de una: ~250
// peticiones, más que la cuota entera de discografías (100). Ahora se ve la
// lista y se marca cuáles; el número grande sigue a las casillas.
//
// Tres reglas que no son de estilo:
//   - El default es NINGUNO marcado y el botón de escanear está apagado con
//     cero: lo que se aprieta sin pensar tiene que ser lo barato.
//   - Abrir el selector cuesta 0 peticiones (la clasificación es IndexedDB
//     `readonly`), y cerrarlo por cualquier salida devuelve `null` sin haber
//     tocado nada: ni `scanned`, ni el caché del escaneo, ni la base.
//   - El costo sale de `util/costo-escaneo.js` y de ningún otro sitio. No
//     escribas otra cuenta acá: `costoDeUno` y `totalizarCosto` son las mismas
//     que usa el aviso de sí/no.

const SEL_TITULO = {
  pedido: 'Elige qué artistas escanear',
  automatico: 'Esta vista quiere pedir datos a Spotify',
  filtro: 'El umbral nuevo añade artistas sin escanear',
};
const SEL_ENTRADILLA = {
  pedido: 'Abrir esta lista no ha costado nada. Cada artista que marques suma lo que cuesta pedir su discografía a Spotify.',
  automatico: 'No se ha pedido nada todavía. Al abrirse, esta vista busca lanzamientos nuevos de estos artistas, y hoy eso sale caro. Marca solo los que quieras escanear.',
  filtro: 'No se ha pedido nada todavía. Con el umbral nuevo entran artistas que aún no se han escaneado. Marca solo los que quieras escanear; la lista se filtra igual.',
};

function etiquetaCosto(c) {
  const n = costoDeUno(c);
  if (!n) return { texto: 'gratis', titulo: 'Su discografía ya está guardada y al día: no pide nada a Spotify.' };
  if (c.sinBase) return { texto: `~${nES(n)} pet.`, titulo: 'Sin discografía guardada: hay que pedirla entera. La media medida son 5 peticiones por artista.' };
  return { texto: `${nES(n)} ${n === 1 ? 'búsqueda' : 'búsquedas'}`, titulo: c.sinId ? 'Hay que buscar su id en Spotify.' : 'Discografía guardada: solo se mira si ha salido algo nuevo.' };
}

// Controles compartidos por el escaneo y el seguimiento. La selección empieza
// vacía; ambos consumidores deciden qué significa confirmar, nunca las casillas.
export function controlesSeleccionArtistasHtml(total, extra = '') {
  return `<div class="sel-art-lote">
    <label class="sel-art-primeros">Los primeros
      <input type="number" class="input" id="sel-art-n" min="1" max="${total}" value="${Math.min(5, total)}" inputmode="numeric">
    </label>
    <button class="btn btn-secondary btn-sm" id="sel-art-marcar">Marcar</button>
    ${extra}
    <button class="btn btn-secondary btn-sm" id="sel-art-ninguno">Ninguno</button>
  </div>`;
}

export function conectarSeleccionArtistas(root, cajas, pintar) {
  root.querySelector('#sel-art-marcar').onclick = () => {
    const n = Math.max(0, Math.min(cajas.length, parseInt(root.querySelector('#sel-art-n').value, 10) || 0));
    cajas.forEach((x, i) => { x.checked = i < n; });
    pintar();
  };
  root.querySelector('#sel-art-ninguno').onclick = () => {
    cajas.forEach(x => { x.checked = false; });
    pintar();
  };
}

/**
 * El selector. `clasificados` sale de `clasificarArtistas()`, en el orden en
 * que se van a mostrar. Resuelve con los artistas marcados, o `null` si se
 * cierra sin escanear.
 */
function abrirSelectorDeArtistas(clasificados, { motivo = 'pedido' } = {}) {
  return new Promise((resolve) => {
    let decidido = false;
    const cerrar = (v) => { if (!decidido) { decidido = true; resolve(v); } };
    const total = clasificados.length;
    const gratis = clasificados.filter(c => costoDeUno(c) === 0).length;

    const filas = clasificados.map((c, i) => {
      const a = c.artista;
      const et = etiquetaCosto(c);
      const likes = a.likes ?? 0;
      // Si el último intento de escanearlo falló, se dice y con el día (v=261):
      // marcarlo lo reintenta, y Ian tiene que saber que ya se probó.
      const fallo = a.falloT
        ? ` · <span class="sel-art-fallo" title="El último intento de escanearlo falló. Marcarlo lo vuelve a intentar.">falló el ${escapeHtml(fechaDelFallo(a.falloT))}</span>`
        : '';
      return `
        <label class="sc-ex-item sel-art-item">
          <input type="checkbox" data-i="${i}">
          <span class="sel-art-name">${escapeHtml(a.name || a.nameLower || '')}</span>
          <span class="sel-art-likes">${nES(likes)} me gusta${fallo}</span>
          <span class="sel-art-costo${costoDeUno(c) ? '' : ' is-gratis'}" title="${escapeHtml(et.titulo)}">${et.texto}</span>
        </label>`;
    }).join('');

    const overlay = openModal({
      id: 'selector-artistas',
      onClose: () => cerrar(null),
      html: `
      <div class="modal modal-picker sel-art" style="max-width:560px">
        <div class="modal-hdr">
          <h3 class="modal-hdr-title">${SEL_TITULO[motivo] || SEL_TITULO.pedido}</h3>
          <button class="btn btn-secondary btn-sm" data-close-modal title="Cerrar" aria-label="Cerrar">✕</button>
        </div>
        <p style="color:var(--color-text-secondary);font-size:13px;line-height:1.55;margin:0 0 12px">${SEL_ENTRADILLA[motivo] || SEL_ENTRADILLA.pedido}</p>
        <div style="background:var(--color-elevated);border-radius:8px;padding:12px 14px;margin:0 0 10px">
          <div style="font-size:22px;font-weight:600;line-height:1.2" id="sel-art-total"></div>
          <div style="font-size:12px;color:var(--color-text-muted);margin-top:2px" id="sel-art-sub"></div>
        </div>
        ${controlesSeleccionArtistasHtml(total, gratis ? `<button class="btn btn-secondary btn-sm" id="sel-art-gratis" title="Los que ya tienen la discografía guardada y al día">Solo los gratis (${nES(gratis)})</button>` : '')}
        <p class="sel-art-orden">Ordenados por canciones que te gustan de cada artista.</p>
        <div class="picker-scroll sel-art-lista">${filas}
          <div id="sel-art-detalle" style="margin-top:12px"></div>
        </div>
        <div class="modal-actions" style="display:flex;gap:10px;justify-content:flex-end;margin-top:12px">
          <button class="btn btn-secondary" id="sel-art-cancelar">Cancelar</button>
          <button class="btn btn-primary" id="sel-art-seguir" disabled>Escanear</button>
        </div>
      </div>
    `,
    });

    const cajas = [...overlay.querySelectorAll('.sel-art-lista input[type="checkbox"]')];
    const $ = (sel) => overlay.querySelector(sel);
    const marcados = () => cajas.filter(x => x.checked).map(x => clasificados[+x.dataset.i]);

    const pintar = () => {
      const sel = marcados();
      const est = totalizarCosto(sel);
      $('#sel-art-total').textContent = numeroGrandeHtml(est);
      $('#sel-art-sub').textContent = `para escanear ${nES(sel.length)} de ${nES(total)} ${total === 1 ? 'artista' : 'artistas'}`;
      $('#sel-art-detalle').innerHTML = sel.length && est.total
        ? `<ul style="margin:0 0 10px;padding-left:18px;font-size:13px;line-height:1.6;color:var(--color-text-secondary)">${lineasDeCostoHtml(est)}</ul>
           ${precisionHtml(est)}
           <p style="margin:0 0 6px;font-size:13px;font-weight:600">Si se agota la cuota</p>
           <ul style="margin:0;padding-left:18px;font-size:12.5px;line-height:1.6;color:var(--color-text-secondary)">${consecuenciasHtml(est)}</ul>`
        : '';
      const seguir = $('#sel-art-seguir');
      seguir.disabled = sel.length === 0;
      seguir.textContent = sel.length
        ? `Escanear ${nES(sel.length)} ${sel.length === 1 ? 'artista' : 'artistas'}`
        : 'Escanear';
    };

    overlay.querySelector('.sel-art-lista').addEventListener('change', pintar);
    conectarSeleccionArtistas(overlay, cajas, pintar);
    const btnGratis = $('#sel-art-gratis');
    if (btnGratis) btnGratis.onclick = () => {
      cajas.forEach((x) => { x.checked = costoDeUno(clasificados[+x.dataset.i]) === 0; });
      pintar();
    };
    $('#sel-art-cancelar').onclick = () => { cerrar(null); closeTop(); };
    $('#sel-art-seguir').onclick = () => {
      const sel = marcados();
      if (!sel.length) return;
      cerrar(sel.map(c => c.artista));
      closeTop();
    };
    pintar();
  });
}

/**
 * Puerta explícita («Escanear más artistas…»): el selector se abre SIEMPRE,
 * cueste lo que cueste, porque el botón existe para elegir. Resuelve con los
 * artistas marcados o `null`.
 */
export async function elegirArtistasAEscanear(artistas, { forzar = false, motivo = 'pedido' } = {}) {
  if (!artistas.length) return null;
  const clasificados = await clasificarArtistas(artistas, { forzar });
  return abrirSelectorDeArtistas(clasificados, { motivo });
}

/**
 * Puerta de DEFENSA (v=261): desde v=261 ninguna puerta automática la usa —abrir
 * la vista y el chip de umbral de likes ya no escanean—, pero `scanArtists()` de
 * las dos vistas la deja puesta para quien llegue sin el motivo 'autorizado'.
 * Antes eran las puertas automáticas (abrir la vista, el chip de umbral): por debajo
 * del umbral de aviso se escanea la cola entera sin preguntar, como desde
 * v=242; por encima, en vez del sí/no, el selector con la cola. Resuelve con lo
 * que hay que escanear (la cola, o lo marcado) o `null` si se cerró.
 */
export async function acotarEscaneo(artistas, { forzar = false, motivo = 'automatico' } = {}) {
  if (!artistas.length) return artistas;
  const clasificados = await clasificarArtistas(artistas, { forzar });
  if (!superaUmbral(totalizarCosto(clasificados))) return artistas;
  return abrirSelectorDeArtistas(clasificados, { motivo });
}

export function conectarBotonesBase(content, pfx, alImportar) {
  const btn = content.querySelector(`#${pfx}-base`);
  const input = content.querySelector(`#${pfx}-base-input`);
  if (!btn || !input) return;

  const exportar = async (boton) => {
    boton.disabled = true;
    try {
      const data = await exportarBase();
      if (!data.artistas) { showToast('La base de discografías está vacía: no hay nada que exportar.', 'error'); return; }
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `fonoteca-discografias-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`Exportada la base: ${data.artistas.toLocaleString('es-ES')} artistas, ${data.lanzamientos.toLocaleString('es-ES')} lanzamientos.`, 'success');
    } catch (e) {
      showToast('No se ha podido exportar la base: ' + e.message, 'error');
    } finally { boton.disabled = false; }
  };

  // El `<input type=file>` vive en la topbar y NO en el modal a propósito: el
  // modal se cierra al elegir el archivo y con él se iría el input, que es
  // quien dispara el `change`. Así el diálogo del sistema puede tardar lo que
  // quiera.
  input.onchange = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    btn.disabled = true;
    try {
      const r = await importarBase(JSON.parse(await file.text()));
      const partes = [];
      if (r.nuevas) partes.push(`${r.nuevas.toLocaleString('es-ES')} artistas nuevos`);
      if (r.ampliadas) partes.push(`${r.ampliadas.toLocaleString('es-ES')} ampliados`);
      partes.push(`${r.lanzamientosNuevos.toLocaleString('es-ES')} lanzamientos sumados`);
      if (r.descartadas) partes.push(`${r.descartadas} entradas mal formadas descartadas`);
      showToast(`Base importada: ${partes.join(' · ')}.`, r.descartadas ? 'warning' : 'success');
      if (alImportar) await alImportar(r);
    } catch (err) {
      showToast('No se ha podido importar la base: ' + err.message, 'error');
    } finally { btn.disabled = false; }
  };

  btn.onclick = () => abrirModalBase(pfx, exportar, () => { closeTop(); input.click(); });
}

/** El toast de cierre de una ronda de «Actualizar». */
export function avisarRonda(ronda) {
  if (!ronda) return;
  const partes = [`Novedades revisadas en ${ronda.refrescados.toLocaleString('es-ES')} artistas`];
  if (ronda.nuevos) partes.push(`${ronda.nuevos.toLocaleString('es-ES')} lanzamientos nuevos`);
  let msg = partes.join(' · ') + '.';
  if (ronda.parada) msg += ` Se paró antes: ${ronda.parada}.`;
  if (ronda.pendientes) msg += ` Quedan ${ronda.pendientes.toLocaleString('es-ES')} para la próxima: se reparten para no agotar la búsqueda de Spotify.`;
  showToast(msg, ronda.parada ? 'warning' : 'success');
}

// ── ¿La discografía cacheada está entera? (v=226) ───────────────────────────
// Hasta v=225 no se guardaba de dónde salía, y 215 de 250 habían entrado por
// /search, que corta en 40 por relevancia (o sea: faltan justo los viejos).
const FUENTE_PREFIX = 'discover_artist_disco_fuente_';
const _estadoDisco = new Map();

// Orden del nativo: primero los `album`, después los `single`, cada bloque por
// fecha descendente. /search ordena por relevancia. Validado el 2026-09-16
// contra el diagnóstico de v=225: de 300 discografías, las 55 con este orden
// son exactamente las 35 + 20 que el diagnóstico contó por el nativo.
//
// Las fechas se comparan como RANGOS: «2019» es cualquier día de 2019. Con
// `releaseTs` (que pone «2019» el 15 de junio) Prince, Bee Gees, Charly García
// y Pharrell salían como /search en v=226 — «2019-03» seguido de «2019» parecía
// desordenado.
function rangoDeFecha(release) {
  const s = release || '';
  const y = parseInt(s.slice(0, 4), 10);
  if (!Number.isFinite(y)) return [0, Infinity];
  const m = parseInt(s.slice(5, 7), 10);
  const d = parseInt(s.slice(8, 10), 10);
  return [Date.UTC(y, m ? m - 1 : 0, d || 1), Date.UTC(y, m ? m - 1 : 11, d || 28)];
}
function tieneOrdenNativo(disco) {
  let fase = 'album';
  let prevHasta = Infinity;
  for (const al of disco) {
    const t = al.type === 'album' ? 'album' : 'single';
    if (t !== fase) {
      if (fase === 'album' && t === 'single') { fase = 'single'; prevHasta = Infinity; }
      else return false;
    }
    const [desde, hasta] = rangoDeFecha(al.release);
    if (desde > prevHasta) return false;
    prevHasta = hasta;
  }
  return true;
}

/**
 * { fuente: 'nativo'|'busqueda', cortada, estimada } o null si no hay caché.
 * `estimada` = discografía de antes de v=226, sin fuente guardada: se deduce
 * del orden, y «cortada» es solo el caso seguro (/search con 40 exactos). Una
 * de /search con 37 puede estar cortada igual, así que ahí es un PISO.
 */
export async function estadoDiscografia(artistId) {
  if (!artistId) return null;
  if (_estadoDisco.has(artistId)) return _estadoDisco.get(artistId);
  let estado = null;
  try {
    // Desde v=229 la fuente vive en la base; lo de abajo es para lo que todavía
    // no se migró (no debería quedar nada después de la primera entrada).
    const base = await leerBase(artistId);
    if (base) {
      estado = { fuente: base.fuente, cortada: !!base.cortada, estimada: !!base.estimada };
      _estadoDisco.set(artistId, estado);
      return estado;
    }
    const meta = await idbGetCached(`${FUENTE_PREFIX}${artistId}`);
    if (meta && meta.fuente) {
      estado = { fuente: meta.fuente, cortada: !!meta.cortada, estimada: false };
    } else {
      const raw = await idbGetCached(`discover_artist_disco_v2_${artistId}`);
      if (Array.isArray(raw) && raw.length) {
        // Más de 40 no puede venir de /search, que corta ahí.
        const nativo = raw.length > 40 || tieneOrdenNativo(raw);
        estado = {
          fuente: nativo ? 'nativo' : 'busqueda',
          cortada: nativo ? raw.length >= 200 : raw.length >= 40,
          estimada: true,
        };
      }
    }
  } catch { /* ignora */ }
  if (estado) _estadoDisco.set(artistId, estado);
  return estado;
}

// ── Cache del escaneo COMPLETO (no solo de la discografía por artista) ──
// Sin esto, entrar a la vista dispara 150 escaneos cada vez. Guardamos el
// resultado ya cruzado con TTL de 7 días; el botón "Actualizar" lo tira (y
// solo a él: la base de discografías no se toca, ver `clearScanCache`).

const SCAN_TTL_MIN = SCAN_TTL_MS / 60000;   // 7 días

export async function loadScanCache(viewKey) {
  try {
    const data = await idbGetCached(`discover_scan_${viewKey}`);
    return data && Array.isArray(data.artists) ? data : null;
  } catch { return null; }
}

// ── La frescura NO son los datos (v=262) ─────────────────────────────────────
//
// `loadScanCache` usa `idbGetCached`, que BORRA la clave al leerla vencida: con
// el caché de 7 días vencido la vista abría vacía (v=261 sacó el escaneo
// automático, que era lo que la repoblaba) y además perdía hasta la fecha de la
// última comprobación. Las vistas leen ahora con `leerEscaneoGuardado`: CRUDO,
// sin mirar el vencimiento y sin borrar nada. Lo vencido solo cambia lo que la
// cabecera DICE; los datos salen de la base (`restaurarDesdeLaBase`).

/**
 * El caché del escaneo tal como está en disco: { artists, ts, vencido } o null
 * si no existe. No borra nada, ni siquiera lo vencido. 0 requests.
 */
export async function leerEscaneoGuardado(viewKey) {
  try {
    const w = await idbGet(`discover_scan_${viewKey}`);
    const v = w?.value;
    if (!v || !Array.isArray(v.artists)) return null;
    const ts = Number.isFinite(v.ts) ? v.ts : (Number.isFinite(w.storedAt) ? w.storedAt : null);
    return { artists: v.artists, ts, vencido: escaneoVencido({ ts, expiry: w.expiry }) };
  } catch { return null; }
}

/**
 * Pinta lo que ya está pagado: a cada artista sin escanear que tenga base
 * guardada le pone su discografía (la misma `dedupDisco(base.items)` que hace
 * `processArtist`) y lo marca `scanned`. **0 peticiones**: lee IndexedDB con
 * `leerBase` y nada más. El id sale de lo que el artista ya trae (`id`, `seedId`)
 * o de `discover_artist_id_*` leído CRUDO; si no hay ninguno, el artista se
 * queda sin escanear (buscarlo costaría un `/search`, y eso NO se hace acá).
 *
 * `alRestaurar(a)`: lo que cada vista calcula de más por artista (la de
 * `#discover-artists` parte lo no escuchado, como hace su `processArtist`).
 *
 * Devuelve { n, recienteMax }: cuántos artistas se pintaron y la fecha más nueva
 * en que se miró lo reciente de alguna de esas bases.
 */
export async function restaurarDesdeLaBase(artistas, { alRestaurar = null } = {}) {
  let n = 0;
  let recienteMax = 0;
  let claves;
  try { claves = new Set(await idbAllKeys()); } catch { return { n: 0, recienteMax: null }; }
  for (const a of artistas) {
    if (a.scanned) continue;
    let id = a.id || a.seedId || null;
    if (!id && claves.has(`discover_artist_id_${a.nameLower}`)) {
      try { id = (await idbGet(`discover_artist_id_${a.nameLower}`))?.value || null; } catch { id = null; }
    }
    if (!id || !claves.has(`${DISCO_BASE_PREFIX}${id}`)) continue;
    const base = await leerBase(id);
    if (!base || !base.items.length) continue;
    a.id = id;
    a.disco = dedupDisco(base.items);
    a.scanned = true;
    a.error = null;
    migrarClavesDeArtista(a);   // lo que no pasa por `processArtist` tiene que migrar igual (v=210)
    if (alRestaurar) alRestaurar(a);
    n++;
    if (Number.isFinite(base.recienteAt) && base.recienteAt > recienteMax) recienteMax = base.recienteAt;
  }
  return { n, recienteMax: recienteMax || null };
}

// La fecha de la última comprobación cuando lo que se ve viene de la base y no
// de un escaneo vigente. Ver `crearMarcasDeFrescura` (util/frescura-escaneo.js):
// sin esto, guardar un escaneo PARCIAL re-estamparía el caché con la hora de
// ahora y la próxima apertura diría «al día» con 350 artistas sin mirar.
const marcasFrescura = crearMarcasDeFrescura();

/** `ts` null/undefined = la frescura está al día (se suelta la marca). */
export function fijarFrescuraVencida(viewKey, ts) { marcasFrescura.fijar(viewKey, ts); }

/** El ts de la última comprobación si la frescura está vencida, o null. */
export function frescuraVencidaDe(viewKey) { return marcasFrescura.de(viewKey); }

export async function saveScanCache(viewKey, artists) {
  try {
    await idbSetCached(`discover_scan_${viewKey}`, { ts: marcasFrescura.tsAlGuardar(viewKey), artists }, SCAN_TTL_MIN);
  } catch { /* ignora */ }
}

// ⚠️ Desde v=229 tira SOLO el caché del escaneo, NUNCA las discografías.
// Hasta v=228 «Actualizar» borraba también `discover_artist_disco_v2_{id}` de
// cada artista escaneado: un click volvía a pedir las 300 enteras, que con la
// cuota de 100 del nativo metía ~280 por `/search` cortadas en 40. Ahora lo
// fresco lo trae la ronda forzada (`nuevaRondaDeRefresco({ forzar: true })`),
// que mira solo lo reciente y con presupuesto. Ya no recibe la lista de ids, a
// propósito: no hay nada por artista que borrar.
export async function clearScanCache(viewKey) {
  marcasFrescura.soltar(viewKey);   // quien tira el caché va a comprobar de verdad
  try { await idbDel(`discover_scan_${viewKey}`); } catch { /* ignora */ }
}

/**
 * La línea «lo que ves está desactualizado» con su botón, para la cabecera de
 * una vista (`pfx` = prefijo de ids). Vacía si la frescura está al día. El botón
 * NO hace nada propio: aprieta el «Actualizar» de la vista, que trae su cartel
 * de costo; así hay un solo camino que gasta.
 */
export function avisoFrescuraHtml(pfx, viewKey) {
  const ts = frescuraVencidaDe(viewKey);
  if (ts == null) return '';
  return `<div class="disco-aviso disco-aviso-frescura" id="${pfx}-aviso-frescura" role="status">
      <span id="${pfx}-aviso-frescura-txt">${escapeHtml(textoFrescura(ts))}</span>
      <button class="btn btn-secondary btn-sm" id="${pfx}-aviso-frescura-btn" title="Es el mismo «Actualizar» de arriba: antes de pedir nada te dice cuántas peticiones cuesta.">Actualizar</button>
    </div>`;
}

/** Conecta el botón del aviso con el «Actualizar» de la vista (`refreshId`). */
export function conectarAvisoFrescura(content, pfx, refreshId) {
  const btn = content.querySelector(`#${pfx}-aviso-frescura-btn`);
  if (!btn) return;
  btn.onclick = () => content.querySelector(`#${refreshId}`)?.click();
}

/** Quita o muestra la línea según la marca actual (tras un «Actualizar» se va sola). */
export function repintarAvisoFrescura(content, pfx, viewKey) {
  const el = content.querySelector(`#${pfx}-aviso-frescura`);
  if (frescuraVencidaDe(viewKey) == null && el) el.remove();
}

// "hace 3 días" / "hoy" para el sub-texto del botón Actualizar.
export function agoLabel(ts) {
  if (!ts) return '';
  const days = Math.floor((Date.now() - ts) / (24 * 60 * 60 * 1000));
  if (days <= 0) return 'hoy';
  if (days === 1) return 'ayer';
  return `hace ${days} días`;
}

export function yearOf(release) {
  const y = parseInt((release || '').slice(0, 4), 10);
  return Number.isFinite(y) ? y : 0;
}

// `releaseTs` vive ahora en `util/release-date.js` (v=246), junto al comparador
// «más nuevo primero» de `#discover-artists`; se re-exporta acá para que
// `#new-releases` siga importándolo de este archivo.
export { releaseTs } from '../util/release-date.js?v=403';

// Deduplica ediciones del mismo álbum (deluxe, remaster, etc). Nos quedamos
// con la primera edición (release date más antiguo).
export function dedupDisco(disco) {
  const map = new Map();
  for (const al of disco) {
    const artistName = al.artists?.[0]?.name || '';
    const k = albumKey(al.name, artistName);
    const prev = map.get(k);
    if (!prev) { map.set(k, al); continue; }
    const prevY = yearOf(prev.release);
    const curY = yearOf(al.release);
    if (curY && (!prevY || curY < prevY)) map.set(k, al);
    else if (curY === prevY && !prev.img && al.img) map.set(k, al);
  }
  return [...map.values()];
}

// ── Los dos estados de una tarjeta de descubrimiento ────────────────────────
//
// Son cosas DISTINTAS y se guardan separadas a propósito:
//
//   escuchado → "ya lo evalué". Lo puse, le di una vuelta, no necesito que me
//               lo vuelvan a ofrecer. Es una afirmación sobre lo que hice.
//   oculto    → "no me interesa". No lo escuché ni pienso hacerlo. Es una
//               afirmación sobre lo que quiero ver.
//
// Mezclarlos perdería información: si mañana Ian quiere revisar "¿qué marqué
// como escuchado?" no puede hacerlo desde una lista que también tiene los que
// descartó de plano.
//
// Fuente de verdad de los OCULTOS: una playlist de Spotify, igual que en
// #skips, #sin-clasificar y W-Three (util/hidden-sync.js, reconciliación por
// unión). La clave es un álbum, no una pista, así que —como en W-Three— se
// guarda una pista representativa y al leer se reconstruye `albumKey` desde su
// álbum.
//
// Una sola playlist para las dos vistas y no una por vista: #discover-artists y
// #new-releases muestran el MISMO objeto (un álbum de tus artistas que no
// escuchaste), solo que filtrado por criterios distintos. Ocultar un disco en
// Novedades y que te lo siga ofreciendo Sin escuchar sería un bug, no una
// separación útil.
export const hiddenAlbums = createHiddenStore({
  lsKey: 'discover_ocultos',
  playlistName: 'fonoteca · ocultos (descubrir)',
  label: 'descubrir',
  // Las dos direcciones de la clave viven juntas en `util/discover-key.js`:
  // si no dan lo mismo, el oculto no se puede reconciliar por ningún camino.
  keyOfTrack: keyOfPlaylistTrack,
  // La clave es un álbum normalizado: la uri no se deduce, se busca y se
  // confirma recalculando la clave (v=205). `porFirmaDelAlbum` porque acá la
  // clave de vuelta sale del álbum y no de la pista (v=210) — ver el comentario
  // de `keyOfTrack` de arriba y el de `util/hidden-recover.js`.
  recoverUri: (key) => recuperarUriDeAlbumKey(key, { porFirmaDelAlbum: true }),
  reglasRecuperador: REGLAS_VERSION,
});

// "Escuchado" alcanza con localStorage, pero con la MISMA forma que el store
// sincronizado (ver createLocalStore): el día que se quiera compartir entre
// máquinas, se cambia la llamada y nada más.
export const heardAlbums = createLocalStore({
  lsKey: 'discover_escuchados',
  label: 'descubrir-escuchados',
});

// `cardKey`, `cardKeyLegacy`, `albumCreditName` y `keyOfPlaylistTrack` viven en
// `util/discover-key.js` — las dos direcciones de la clave juntas, que es la
// única forma de que no se vuelvan a separar (v=210). Se re-exportan porque las
// dos vistas ya las importaban de acá.
export { cardKey, cardKeyLegacy, albumCreditName, keyOfPlaylistTrack };

/**
 * Pasa a la clave nueva los ocultos y los escuchados que se escribieron con la
 * vieja (v=210).
 *
 * Sin esto el arreglo de `cardKey` sería una regresión, no un arreglo: los
 * álbumes marcados con la clave vieja volverían a la lista como si nunca se
 * hubieran tocado, y la clave vieja quedaría en `localStorage` para siempre,
 * huérfana, sin que ninguna vista la pueda alcanzar.
 *
 * Solo mira los álbumes cuya firma NO coincide con el artista explorado — en la
 * medición del 05/09 eran 7 de 189 — así que en la práctica no recorre nada:
 * las dos claves son idénticas y se sale en la primera comparación.
 *
 * Es local y sincrónico: `renameKey` no toca la playlist. Lo que reconcilia con
 * Spotify es el `sync()` de después, que ahora sí puede resolver estas claves
 * porque el `recoverUri` de arriba acepta cualquier pista del álbum correcto.
 *
 * @param {Array<{al: object, artistName: string}>} tarjetas
 * @returns {{ocultos: number, escuchados: number}}
 */
export function migrarClavesDeArtista(artist) {
  return migrarClavesViejas((artist?.disco || []).map(al => ({ al, artistName: artist.name })));
}

export function migrarClavesViejas(tarjetas) {
  let ocultos = 0;
  let escuchados = 0;
  const vistas = new Set();
  for (const { al, artistName } of tarjetas) {
    if (!al?.name || !artistName) continue;
    const vieja = cardKeyLegacy(al, artistName);
    const nueva = cardKey(al, artistName);
    if (vieja === nueva) continue;          // el caso normal: nada que migrar
    const marca = `${vieja}»${nueva}`;
    if (vistas.has(marca)) continue;        // el mismo disco en dos artistas
    vistas.add(marca);
    if (hiddenAlbums.renameKey(vieja, nueva)) ocultos++;
    if (heardAlbums.renameKey(vieja, nueva)) escuchados++;
  }
  if (ocultos || escuchados) {
    console.info(`[discover] claves migradas a la firma del álbum (v=210): ${ocultos} oculto(s), ${escuchados} escuchado(s).`);
  }
  return { ocultos, escuchados };
}

// El índice de escuchados de util/album-heard.js manda igual que antes; encima
// se suma lo que Ian resolvió a mano —«Escuchado», «Guardar álbum», «Añadir
// pistas a mis likes»—, que persiste entre sesiones en `heardAlbums`.
export function albumIsUnheard(al, artistName, heardSet) {
  // Dos espacios de claves distintos, a propósito (v=210). `heardSet` lo arma
  // `util/album-heard.js` con el artista de las PISTAS (likes, W-Three,
  // historial), así que se consulta con la clave de siempre — cambiarlo movería
  // lo que la vista considera «escuchado» para todo el mundo, y eso es otra
  // tanda. `heardAlbums` es el store de esta vista y desde v=210 va por la
  // firma del álbum, igual que `hiddenAlbums`.
  return !heardSet.has(cardKeyLegacy(al, artistName)) && !heardAlbums.has(cardKey(al, artistName));
}

// ── Preview de un álbum ──────────────────────────────────────────────────────
//
// La cadena de proveedores (api/preview-providers.js) busca CANCIONES, y acá lo
// que hay son álbumes que —por definición de la vista— no están en tus likes,
// así que no hay ninguna pista conocida de la que tirar. Se resuelve una pista
// representativa con `GET /albums/{id}/tracks` (la primera del disco) y se
// memoiza por álbum: el hover puede pasar diez veces por la misma tarjeta y es
// una sola llamada.
//
// Si ese endpoint cae (no está confirmado vivo post-migración, ver CLAUDE.md),
// se prueba con el nombre del álbum como si fuera el de la canción: en los
// singles —que son la mitad de esta vista— acierta casi siempre.
const trackMemo = new Map();   // albumId → { name, artists, uri } | null

export async function representativeTrack(al, artistName) {
  try {
    return await resolverPistaRepresentativa(al, artistName);
  } catch (e) {
    console.warn(`[discover] tracklist de «${al?.name}»:`, e.message);
    return null;
  }
}

// La misma resolución, pero que LANZA si la red falla. La usa el lote de
// ocultar, que tiene que poder decir por qué no pudo con un álbum.
//
// ⚠️ Hasta v=227 un fallo (un 429, un corte) se memoizaba como `null` para toda
// la sesión: ese álbum quedaba «sin pista» hasta recargar, y ocultarlo lo dejaba
// solo en este navegador. Ahora se memoiza solo lo que Spotify contestó.
async function resolverPistaRepresentativa(al, artistName) {
  if (!al?.id) return null;
  if (trackMemo.has(al.id)) return trackMemo.get(al.id);
  let out = null;
  const tracks = await getAlbumTracks(al.id, { limit: 50 });
  const t = tracks.find(x => x?.name) || null;
  if (t) {
    out = {
      name: t.name,
      artists: (t.artists || []).map(a => a?.name).filter(Boolean),
      uri: t.uri || (t.id ? `spotify:track:${t.id}` : null),
    };
  }
  if (out && !out.artists.length) out.artists = [artistName].filter(Boolean);
  trackMemo.set(al.id, out);
  return out;
}

/**
 * Getter para el player global. Sin `spotifyId` a propósito: el embed de
 * Spotify no puede autoarrancar en un iframe cross-origin, así que como preview
 * de una tarjeta no sirve — o hay audio de iTunes/Deezer, o no suena.
 */
export async function getAlbumPreview(al, artistName) {
  const rep = await representativeTrack(al, artistName);
  const nombre = rep?.name || al.name;
  const artistas = rep?.artists?.length ? rep.artists : [artistName].filter(Boolean);
  // (v=403) `pistaId` no abre el embed: solo dice qué canción agrega la letra L. Sin pista representativa, no hay id.
  return await getPreview({ name: nombre, artists: artistas, pistaId: rep?.uri ? rep.uri.split(':').pop() : null });
}

/** La uri con la que se representa el álbum en la playlist de ocultos. */
export async function albumRepresentativeUri(al, artistName) {
  const rep = await representativeTrack(al, artistName);
  return rep?.uri || null;
}

// Crea la playlist "Descubrir · YYYY-MM-DD" con los álbumes seleccionados.
// callback opcional para setear el estado del botón.
export async function createDiscoverPlaylist(albumIds, findAlbumById, { label = 'Descubrir' } = {}) {
  const allTrackUris = [];
  for (const albumId of albumIds) {
    const tracks = await getAlbumTracks(albumId);
    tracks.forEach(t => { if (t.uri) allTrackUris.push(t.uri); });
  }
  if (!allTrackUris.length) throw new Error('los álbumes seleccionados no tienen pistas');

  const now = new Date();
  const dateStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
  const name = `${label} · ${dateStr}`;
  const desc = `${albumIds.length} álbumes/singles de tus artistas favoritos que aún no escuchaste. Generado por Fonoteca.`;
  const created = await createPlaylist(name, desc, false);

  for (let i = 0; i < allTrackUris.length; i += 100) {
    const chunk = allTrackUris.slice(i, i + 100);
    await addTracksToPlaylist(created.id, chunk);
  }
  return { name, tracks: allTrackUris.length };
}

// ── Tarjeta compartida de lanzamiento (#new-releases y #discover-artists) ──
// Las dos vistas pintan lo mismo: tapa grande, nombre, artista, fecha, tipo,
// nº de pistas, checkbox y los dos botones de acción. Un solo componente para
// que no se separen otra vez.

// "2026-07-11" a partir de "YYYY", "YYYY-MM" o "YYYY-MM-DD".
export function fmtRelease(release) {
  const s = release || '';
  if (s.length >= 10) return s.slice(0, 10);
  if (s.length >= 7) return `${s}-01`;
  const y = yearOf(s);
  return y ? String(y) : '—';
}

// «Sin preview» dicho con todas las letras (v=150): el «—» de antes se leía
// como un botón roto, no como una respuesta.
const SIN_PREVIEW_HTML = '<span class="sin-preview-txt">Sin preview</span>';

/** La key del player global para una tarjeta. Una sola, para las dos vistas. */
export function previewKeyOf(albumId) {
  return `dc:${albumId}`;
}

// Cuando el player cambia de canción (o para), los ▶/⏸ de TODAS las tarjetas
// pintadas se ponen al día solos. Va acá y no en cada vista justamente porque
// las dos usan la misma tarjeta.
document.addEventListener('previewchange', (e) => {
  const key = e.detail?.key || '';
  document.querySelectorAll('.dcard-play').forEach(btn => {
    if (btn.disabled) return;
    btn.innerHTML = (key === previewKeyOf(btn.dataset.previewAlbum)) ? iconoPausa(15) : iconoPlay(15);
    btn.classList.toggle('is-playing', key === previewKeyOf(btn.dataset.previewAlbum));
  });
});

/**
 * La tapa va con `data-src` y NO con `src` (v=144): las dos vistas pintan por
 * lotes y las tapas las asigna `ui/lazy-img.js` contra el scroller de verdad.
 * El `loading="lazy"` nativo no alcanzaba — resuelve contra el viewport del
 * documento y disparaba las tapas de todo el lote de golpe. El `width`/`height`
 * explícito es obligatorio: sin él, al DESCARGAR una tapa fuera de vista el
 * hueco se cerraría y el scroll pegaría un salto.
 *
 * Quien pinte estas tarjetas TIENE que llamar a `lazy.observe(nodos)` sobre lo
 * recién insertado, o las tapas nunca cargan.
 *
 * @param {object} al  álbum slim (id, name, type, img, release, total)
 * @param {string} artistName
 * @param {object} [opts]
 * @param {string} [opts.checkClass]
 * @param {boolean} [opts.selected]
 * @param {boolean} [opts.showHeard]  muestra «Escuchado» (solo #discover-artists)
 * @param {boolean} [opts.hiddenMode] la tarjeta se está viendo en la lista de
 *                                    ocultos: el ojo la devuelve en vez de ocultarla
 */
export function renderAlbumCard(al, artistName, {
  checkClass = 'dcard-check', selected = false, showHeard = false, hiddenMode = false,
  menuArtistaHtml = '',
} = {}) {
  const tipo = al.type === 'single' ? 'single' : (al.type === 'compilation' ? 'recopilatorio' : 'álbum');
  // El botón dice qué es y a dónde va DE VERDAD. Desde v=301 los dos van al
  // mismo sitio —la biblioteca de álbumes de Spotify (ver `guardarLanzamiento`)—,
  // y la etiqueta sigue distinguiendo el single del disco para que se sepa qué
  // se está guardando. Hasta v=300 el single iba a la playlist «fonoteca · sin
  // escuchar». La lección de v=147 sigue siendo esta: el botón «+ Biblioteca» no
  // estaba roto, mentía el nombre.
  const esDisco = esEPoAlbum(al.total);
  const guardarLabel = esDisco ? 'Guardar álbum' : 'Guardar single';
  const guardarTitle = esDisco
    ? 'Guardar el disco entero en tu biblioteca de álbumes'
    : 'Guardar el single en tu biblioteca de álbumes de Spotify';
  const id = escapeHtml(al.id);
  const artista = escapeHtml(artistName);
  const sonando = playingKey() === previewKeyOf(al.id);
  // `menuArtistaHtml` es el ⋮ de «ocultar este artista» (v=278), que pone la VISTA
  // —`#new-releases`, no la tarjeta: la tarjeta es de dos vistas y en
  // `#discover-artists` el artista ya tiene su cabecera con su propio ⋮. Acá solo
  // se le hace sitio al lado del nombre; de dónde sale el botón no es asunto suyo.
  const nombreArtista = `<button type="button" class="dcard-artist" data-open-artist-card="${artista}">${artista}</button>`;
  const botonArtista = menuArtistaHtml
    ? `<div class="dcard-artista-fila">${nombreArtista}${menuArtistaHtml}</div>`
    : nombreArtista;
  return `
    <div class="dcard${selected ? ' is-sel' : ''}" data-id="${id}" data-artist="${artista}">
      <label class="dcard-check-wrap" title="Seleccionar">
        <input type="checkbox" class="${checkClass}" data-id="${id}"${selected ? ' checked' : ''} aria-label="Seleccionar ${escapeHtml(al.name)}">
      </label>
      <div class="dcard-top">
        <div class="dcard-cover-wrap" data-hover-album="${id}">
          <button type="button" class="dcard-cover" data-open-album="${id}" data-open-artist="${artista}" title="Ver ficha del álbum">
            ${al.img
              ? `<img data-src="${escapeHtml(al.img)}" alt="" width="104" height="104" class="dcard-img">`
              : `<span class="dcard-img dcard-img-empty">♪</span>`}
          </button>
          <button type="button" class="dcard-play${sonando ? ' is-playing' : ''}" data-preview-album="${id}"
                  title="Preview de 30 s — no suma reproducciones" aria-label="Preview">${sonando ? iconoPausa(15) : iconoPlay(15)}</button>
        </div>
        <div class="dcard-info">
          <button type="button" class="dcard-name" data-open-album="${id}" data-open-artist="${artista}">${escapeHtml(al.name)}</button>
          ${botonArtista}
          <div class="dcard-meta">${escapeHtml(fmtRelease(al.release))} · ${tipo}</div>
          <div class="dcard-meta">${al.total ? `${al.total} pista${al.total === 1 ? '' : 's'}` : 'pistas: sin dato'}</div>
        </div>
      </div>
      <div class="dcard-actions">
        <button class="btn btn-secondary btn-sm" data-save-album="${id}" data-save-artist="${artista}" title="${escapeHtml(guardarTitle)}">${escapeHtml(guardarLabel)}</button>
        <button class="btn btn-secondary btn-sm" data-liketracks-album="${id}" data-save-artist="${artista}" title="Darle al corazón a cada pista del disco, una por una">Añadir pistas a mis likes</button>
        <button class="btn btn-secondary btn-sm" data-addpl-album="${id}" title="Añadir todas las pistas a una o varias playlists">Añadir a playlist…</button>
        ${showHeard ? `<button class="btn btn-secondary btn-sm" data-heard-album="${id}" title="Ya lo escuchaste y lo evaluaste: deja de aparecer">Escuchado</button>` : ''}
        <button class="btn btn-secondary btn-sm dcard-hide" data-hide-album="${id}"
                title="${hiddenMode ? 'Devolver a la lista' : 'No me interesa: no volver a mostrarlo (no toca tu biblioteca)'}"
                aria-label="${hiddenMode ? 'Devolver' : 'Ocultar'}">${hiddenMode ? iconoOjo(14) : iconoOjoTachado(14)}</button>
      </div>
    </div>
  `;
}

// Los botones de la tarjeta, convertidos en acciones para la ficha de álbum.
// El `label` sale del botón real cuando lo tiene (así «Guardar álbum» y
// «Guardar single» siguen diciendo a dónde va cada cosa de verdad); el del ojo
// se pone acá porque en la tarjeta es un icono sin texto.
const ACCIONES_TARJETA = [
  { sel: '[data-save-album]' },
  { sel: '[data-liketracks-album]' },
  { sel: '[data-addpl-album]' },
  { sel: '[data-heard-album]' },
  { sel: '.dcard-hide', label: 'Ocultar' },
];

function accionesDeLaTarjeta(tarjeta) {
  if (!tarjeta) return [];
  const out = [];
  for (const { sel, label } of ACCIONES_TARJETA) {
    const b = tarjeta.querySelector(sel);
    if (!b) continue;   // «Escuchado» solo existe en #discover-artists
    out.push({
      label: label || (b.textContent || '').trim(),
      title: b.title,
      // Cerrar primero: casi todas estas acciones sacan el álbum de la lista
      // que hay detrás, y además «Añadir a playlist…» abre SU propio modal.
      onClick: ({ cerrar }) => { cerrar(); b.click(); },
    });
  }
  return out;
}

// Cablea una grilla ya pintada con renderAlbumCard. Las dos vistas usan los
// mismos data-attributes, así que el wiring también es uno solo.
export function wireAlbumCards(list, findAlbumById, {
  checkClass, selection, onSave, onLikeTracks, onChange, afterAdd, onHeard, onHide,
}) {
  // ── Preview: botón ▶ y hover sobre la tapa ──
  // El getter es el mismo en los dos caminos; `hoverIn` (dentro de attachHover)
  // trae el debounce de 400 ms, así que barrer la grilla con el mouse no
  // dispara ninguna búsqueda ni ninguna llamada a /albums/{id}/tracks.
  list.querySelectorAll('[data-preview-album]').forEach(btn => {
    const al = findAlbumById(btn.dataset.previewAlbum);
    const artista = btn.closest('.dcard')?.dataset.artist || '';
    if (!al) return;
    btn.onclick = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      const previo = btn.innerHTML;
      btn.innerHTML = iconoPuntos(15);
      const res = await togglePreview(previewKeyOf(al.id), () => getAlbumPreview(al, artista));
      if (res === true) btn.innerHTML = iconoPausa(15);
      else if (res === null) {
        btn.innerHTML = SIN_PREVIEW_HTML;
        btn.classList.add('sin-preview');
        btn.title = 'Sin preview en iTunes ni en Deezer';
        btn.disabled = true;
        showToast(`Sin preview disponible de «${al.name}»`, 'info');
      } else btn.innerHTML = previo === iconoPuntos(15) ? iconoPlay(15) : previo;
    };
  });
  list.querySelectorAll('[data-hover-album]').forEach(wrap => {
    const al = findAlbumById(wrap.dataset.hoverAlbum);
    const artista = wrap.closest('.dcard')?.dataset.artist || '';
    if (!al) return;
    attachHover(wrap, previewKeyOf(al.id), () => getAlbumPreview(al, artista));
  });

  if (onHeard) {
    list.querySelectorAll('[data-heard-album]').forEach(btn => {
      btn.onclick = () => onHeard(btn.dataset.heardAlbum, btn.closest('.dcard')?.dataset.artist || '', btn);
    });
  }
  list.querySelectorAll('[data-hide-album]').forEach(btn => {
    btn.onclick = () => onHide?.(btn.dataset.hideAlbum, btn.closest('.dcard')?.dataset.artist || '', btn);
  });

  list.querySelectorAll('[data-open-artist-card]').forEach(btn => {
    btn.onclick = () => openArtistCard({ name: btn.dataset.openArtistCard });
  });
  // La ficha es LA MISMA del resto de la app (features/album-card.js), con los
  // botones de esta vista encima (v=165). Y esos botones no reimplementan nada:
  // cada uno **aprieta el de la tarjeta**, así que el guardado, el likeo, el
  // picker de playlists y los dos stores siguen viviendo en un solo sitio y no
  // hay forma de que la ficha y la grilla se desincronicen.
  list.querySelectorAll('[data-open-album]').forEach(btn => {
    btn.onclick = () => {
      const al = findAlbumById(btn.dataset.openAlbum);
      if (!al) return;
      const tarjeta = btn.closest('.dcard');
      openAlbumCard({
        name: al.name, artist: btn.dataset.openArtist, img: al.img,
        plays: 0, min: 0, albumId: al.id, totalTracks: al.total,
        acciones: accionesDeLaTarjeta(tarjeta),
      });
    };
  });
  list.querySelectorAll('[data-save-album]').forEach(btn => {
    btn.onclick = () => onSave(btn.dataset.saveAlbum, btn.dataset.saveArtist, btn);
  });
  list.querySelectorAll('[data-liketracks-album]').forEach(btn => {
    btn.onclick = () => onLikeTracks?.(btn.dataset.liketracksAlbum, btn.dataset.saveArtist, btn);
  });
  list.querySelectorAll('[data-addpl-album]').forEach(btn => {
    btn.onclick = async () => {
      const texto = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Abriendo…';
      try {
        await addAlbumsToPlaylists([btn.dataset.addplAlbum], findAlbumById, { onDone: afterAdd });
      } catch (e) {
        showToast('No se pudieron cargar tus playlists: ' + e.message, 'error');
      } finally {
        btn.disabled = false;
        btn.textContent = texto;
      }
    };
  });
  list.querySelectorAll(`.${checkClass}`).forEach(cb => {
    cb.checked = selection.has(cb.dataset.id);
    cb.onchange = () => {
      if (cb.checked) selection.add(cb.dataset.id);
      else selection.delete(cb.dataset.id);
      cb.closest('.dcard')?.classList.toggle('is-sel', cb.checked);
      onChange();
    };
  });
}

// ── Acciones de los dos estados, compartidas por las dos vistas ─────────────

/**
 * Marca/desmarca "ya lo evalué". Es instantáneo: solo localStorage.
 * @returns {boolean} true si quedó marcado como escuchado
 */
export function toggleHeardAlbum(al, artistName) {
  return heardAlbums.toggle(cardKey(al, artistName), null);
}

/**
 * Oculta/devuelve un álbum. Antes de tocar el store resuelve la pista
 * representativa, que es lo que se sube a la playlist de Spotify: sin uri el
 * ocultamiento queda solo local y no viaja a la otra máquina, que es
 * exactamente el problema que la playlist vino a resolver.
 *
 * La resolución está memoizada por álbum, así que si el usuario ya escuchó el
 * preview de esa tarjeta no cuesta ninguna llamada.
 *
 * @returns {Promise<boolean>} true si quedó oculto
 */
export async function toggleHiddenAlbum(al, artistName) {
  const key = cardKey(al, artistName);
  let uri = null;
  try {
    uri = await albumRepresentativeUri(al, artistName);
  } catch { /* sin uri: el store avisa, la anota y la intenta recuperar en el sync */ }
  return hiddenAlbums.toggle(key, uri);
}

// ── «Ocultar» / «Devolver» de la barra de selección (v=228) ─────────────────
//
// Compartido por las dos vistas. La acción es EXPLÍCITA, no un toggle: en el
// modo «Ocultos» un lote mezclado con `toggle` devolvería unos y ocultaría
// otros. El botón dice «Ocultar» en la lista y «Devolver a la lista» en el modo
// «Ocultos», y en los dos casos lo que ya está como se pide no se toca.
//
// Coste de ocultar N: hasta N `GET /albums/{id}/tracks` (0 por cada álbum al
// que ya se le dio ▶, está memoizado) + 1 POST por cada 100 a la playlist.
// Devolver no pide pistas: la uri ya está guardada con el oculto.

/**
 * @param {Array<{al: object, artistName: string}>} entradas
 * @param {boolean} ocultar
 * @param {{onProgress?: (p: {fase: 'pistas'|'playlist', hechos?: number, total?: number}) => void}} [opts]
 * @returns {Promise<{hechas: Array, yaEstaban: Array, fallidas: Array<{al, artistName, motivo}>}>}
 */
export async function fijarOcultosDeAlbumes(entradas, ocultar, { onProgress } = {}) {
  // Dos tarjetas pueden dar la misma clave (el mismo disco en dos artistas):
  // se opera una vez por clave y el resultado vuelve a todas sus tarjetas.
  const porClave = new Map();
  for (const e of entradas) {
    const key = cardKey(e.al, e.artistName);
    if (!porClave.has(key)) porClave.set(key, []);
    porClave.get(key).push(e);
  }
  await hiddenAlbums.ready();

  const paraStore = [];
  const motivoDe = new Map();   // clave → por qué no se intentó
  const aResolver = [...porClave.keys()].filter(k => hiddenAlbums.has(k) !== ocultar);
  let cortado = null;
  if (ocultar) {
    let i = 0;
    for (const key of aResolver) {
      onProgress?.({ fase: 'pistas', hechos: i, total: aResolver.length });
      i++;
      if (cortado) { motivoDe.set(key, cortado); continue; }
      const { al, artistName } = porClave.get(key)[0];
      try {
        const rep = await resolverPistaRepresentativa(al, artistName);
        if (rep?.uri) paraStore.push({ key, uri: rep.uri });
        else motivoDe.set(key, 'Spotify no devuelve ninguna pista de este lanzamiento');
      } catch (e) {
        motivoDe.set(key, `no he podido leer sus pistas: ${e.message}`);
        // Un 429 aquí es la cuota, no un álbum raro: seguir sería esperar
        // minutos por cada uno para acabar igual. Los que quedan se dicen.
        if (e.status === 429 || /\b429\b|rate limit/i.test(e.message)) {
          cortado = 'no lo he intentado: Spotify ha cortado por exceso de peticiones (429). Vuelve a probar en un rato';
        }
      }
    }
    onProgress?.({ fase: 'pistas', hechos: aResolver.length, total: aResolver.length });
  } else {
    for (const key of aResolver) paraStore.push({ key });
  }

  onProgress?.({ fase: 'playlist' });
  // Las que ya están como se pide también van al store: así el recuento de
  // «ya lo estaban» sale de un solo sitio.
  const yaDeAntes = [...porClave.keys()].filter(k => hiddenAlbums.has(k) === ocultar).map(key => ({ key }));
  const res = await hiddenAlbums.fijarVarios([...yaDeAntes, ...paraStore], ocultar);

  const expandir = (claves) => claves.flatMap(k => porClave.get(k) || []);
  const fallidas = [
    ...[...motivoDe].map(([key, motivo]) => ({ key, motivo })),
    ...res.fallidas,
  ].flatMap(({ key, motivo }) => (porClave.get(key) || []).map(e => ({ ...e, motivo })));
  return { hechas: expandir(res.hechas), yaEstaban: expandir(res.yaEstaban), fallidas };
}

/**
 * Cablea el botón «Ocultar»/«Devolver» de la barra de una vista. `prefix` es el
 * de sus ids (`newrel`, `disco`): la barra tiene `#{prefix}-sel-hide` y
 * `#{prefix}-lote-fallos`.
 *
 * Lo que falla queda SELECCIONADO y listado con su motivo debajo de la barra:
 * volver a pulsar el botón reintenta justo esos.
 */
export function wireLoteOcultos(content, { prefix, selection, findEntrada, isHiddenMode, onFin }) {
  const btn = content.querySelector(`#${prefix}-sel-hide`);
  const caja = content.querySelector(`#${prefix}-lote-fallos`);
  if (!btn) return;
  btn.onclick = async () => {
    const ids = [...selection];
    if (!ids.length) return;
    const ocultar = !isHiddenMode();
    const botones = [...content.querySelectorAll(`#${prefix}-actionbar button`)];
    const texto = btn.textContent;
    botones.forEach(b => { b.disabled = true; });
    if (caja) { caja.hidden = true; caja.innerHTML = ''; }

    const entradas = [];
    const perdidas = [];
    for (const id of ids) {
      const e = findEntrada(id);
      if (e) entradas.push(e);
      else perdidas.push({ al: { id, name: id }, artistName: '', motivo: 'ya no está en la discografía escaneada' });
    }

    let res;
    try {
      res = await fijarOcultosDeAlbumes(entradas, ocultar, {
        onProgress: (p) => {
          btn.textContent = p.fase === 'pistas'
            ? `Buscando pistas ${p.hechos}/${p.total}…`
            : (ocultar ? 'Guardando en la playlist…' : 'Quitando de la playlist…');
        },
      });
    } catch (e) {
      // No debería pasar (todo lo de dentro se recoge como fallida), pero si
      // pasa la selección se queda tal cual y se dice.
      showToast(`No se ha podido ${ocultar ? 'ocultar' : 'devolver'} la selección: ${e.message}`, 'error');
      botones.forEach(b => { b.disabled = false; });
      btn.textContent = texto;
      return;
    }
    const fallidas = [...res.fallidas, ...perdidas];

    selection.clear();
    for (const f of fallidas) selection.add(f.al.id);

    const n = res.hechas.length;
    const partes = [];
    if (n) partes.push(ocultar
      ? `${n} ${n === 1 ? 'oculto' : 'ocultos'} — no vuelven a aparecer`
      : `${n} ${n === 1 ? 'devuelto' : 'devueltos'} a la lista`);
    if (res.yaEstaban.length) partes.push(`${res.yaEstaban.length} ya lo ${res.yaEstaban.length === 1 ? 'estaba' : 'estaban'}`);
    if (partes.length) showToast(partes.join(' · '), fallidas.length ? 'info' : 'success');
    if (fallidas.length) {
      showToast(
        `${fallidas.length} de ${ids.length} no se ${fallidas.length === 1 ? 'ha' : 'han'} podido ${ocultar ? 'ocultar' : 'devolver'}. ` +
        `Siguen seleccionados y el motivo está en la barra.`,
        'warning',
      );
      if (caja) {
        caja.innerHTML = `
          <div class="disco-lote-fallos-titulo">No se ${fallidas.length === 1 ? 'ha' : 'han'} podido ${ocultar ? 'ocultar' : 'devolver'} (${fallidas.length}). Vuelve a pulsar «${escapeHtml(texto)}» para reintentarlo:</div>
          <ul>${fallidas.map(f => `<li><strong>${escapeHtml(f.al.name || '')}</strong>${f.artistName ? ` · ${escapeHtml(f.artistName)}` : ''} — ${escapeHtml(f.motivo)}</li>`).join('')}</ul>`;
        caja.hidden = false;
      }
    }

    botones.forEach(b => { b.disabled = false; });
    btn.textContent = texto;
    onFin?.();
  };
}

// ── «Guardar» de la barra de selección (v=379, tanda 142) ────────────────────
//
// Guarda en la biblioteca, de a uno y en orden, los lanzamientos marcados, con
// `guardarLanzamiento()` (la de siempre, sin el toast por álbum de `ConAviso`).
// Cada uno cuesta 2 peticiones (PUT + contains) en el camino normal. Desde
// v=382 (tanda 146) el lote pasa `{ _max429: 0 }`: un 429 NO se reintenta (sin
// los ~25 s de espera de `spotifyFetch`) y sale al primero; los 5xx y los
// cortes de red siguen con sus reintentos de siempre. El «Guardar álbum» de
// cada tarjeta no pasa nada y conserva los 5 reintentos del 429. El 429 que
// sale corta el lote con la misma condición que `fijarOcultosDeAlbumes`: no se
// pide nada más. Cualquier otro error es de ESE lanzamiento: se anota y se
// sigue con el próximo.
//
// Lo que sale bien se marca resuelto y se saca de la selección; lo demás se
// queda seleccionado (los que fallaron, con su motivo en la caja; los que
// pasaron del tope, sin tocar). No se usa `selection.clear()` como en el
// molde justamente por los del tope.

export const GUARDAR_LOTE_MAX = 50;

const esCorte429 = (e) => e?.status === 429 || /\b429\b|rate limit/i.test(e?.message || '');
const MOTIVO_NO_INTENTADO = 'no lo he intentado: Spotify ha cortado por exceso de peticiones (429). Vuelve a probar en un rato';

/**
 * Cablea el botón «Guardar» de la barra de una vista (`#{prefix}-sel-guardar`).
 * Misma forma que `wireLoteOcultos`: las dos vistas la llaman con su prefijo.
 */
export function wireLoteGuardar(content, { prefix, selection, findEntrada, onFin }) {
  const btn = content.querySelector(`#${prefix}-sel-guardar`);
  const caja = content.querySelector(`#${prefix}-lote-fallos`);
  if (!btn) return;
  const fmt = (n) => n.toLocaleString('es-ES');
  // Dos clics = un lote: la bandera se pone en el mismo paso del clic, antes
  // de la confirmación (el `disabled` llega recién después de confirmar).
  let enCurso = false;
  btn.onclick = async () => {
    if (enCurso) return;
    const ids = [...selection];
    if (!ids.length) return;
    enCurso = true;
    try {
      await correrLote(ids);
    } finally {
      enCurso = false;
    }
  };

  async function correrLote(ids) {
    const ruta = vigilarRuta();
    const texto = btn.textContent;

    const entradas = [];
    const perdidas = [];
    const vistos = new Set();
    for (const id of ids) {
      const e = findEntrada(id);
      if (!e) { perdidas.push({ al: { id, name: id }, artistName: '', motivo: 'ya no está en la discografía escaneada' }); continue; }
      if (vistos.has(e.al.id)) continue;
      vistos.add(e.al.id);
      entradas.push(e);
    }
    const lote = entradas.slice(0, GUARDAR_LOTE_MAX);
    const fuera = entradas.length - lote.length;

    if (lote.length) {
      const n = lote.length;
      let mensaje = `Vas a guardar ${fmt(n)} ${n === 1 ? 'lanzamiento' : 'lanzamientos'} en tu biblioteca de Spotify. `
        + `Son ${fmt(2 * n)} peticiones, de una en una.`;
      if (fuera) mensaje += fuera === 1 ? ' El otro sigue seleccionado para otra vez.' : ` Los otros ${fmt(fuera)} siguen seleccionados para otra vez.`;
      const ok = await confirmModal('Guardar en tu biblioteca', mensaje, 'Guardar');
      // Cancelar (o Escape, o clic afuera) = 0 peticiones y nada cambia.
      if (!ok || !ruta.vigente()) return;
    }

    const botones = [...content.querySelectorAll(`#${prefix}-actionbar button`)];
    botones.forEach(b => { b.disabled = true; });
    if (caja) { caja.hidden = true; caja.innerHTML = ''; }

    const guardados = [];
    const fallidas = [];
    let cortado = false;
    for (let i = 0; i < lote.length; i++) {
      const e = lote[i];
      if (cortado) { fallidas.push({ ...e, motivo: MOTIVO_NO_INTENTADO }); continue; }
      btn.textContent = `Guardando ${fmt(i + 1)}/${fmt(lote.length)}…`;
      let bien = false;
      try {
        // (tanda 146) `_max429: 0`: el primer 429 corta el lote en el acto, sin los ~25 s de
        // reintentos de `spotifyFetch`. Los 5xx y el corte de red se reintentan como siempre.
        await guardarLanzamiento(e.al, { _max429: 0 });
        bien = true;
      } catch (err) {
        fallidas.push({ ...e, motivo: err?.message || String(err) });
        if (esCorte429(err)) cortado = true;
      }
      if (bien) {
        // Quedó en Spotify: es estado, no DOM, así que se anota aunque la ruta ya no esté.
        try { markAlbumResolved(e.al, e.artistName); } catch (err) { console.warn('[guardar] guardado, pero no se pudo marcar como resuelto:', err); }
        selection.delete(e.al.id);
        guardados.push(e);
      }
      // Si saliste de la vista, el que estaba en vuelo terminó y acá se para:
      // nada más a Spotify y nada en el DOM de una vista que ya no está.
      if (!ruta.vigente()) return;
    }

    const todas = [...fallidas, ...perdidas];
    const total = lote.length + perdidas.length;
    const n = guardados.length;
    if (n) showToast(`${fmt(n)} ${n === 1 ? 'guardado' : 'guardados'} en tu biblioteca.`, 'success');
    if (todas.length) {
      const m = todas.length;
      showToast(
        `${fmt(m)} de ${fmt(total)} no se ${m === 1 ? 'ha' : 'han'} podido guardar. ` +
        `Siguen seleccionados y el motivo está en la barra.`,
        'warning',
      );
      if (caja) {
        caja.innerHTML = `
          <div class="disco-lote-fallos-titulo">No se ${m === 1 ? 'ha' : 'han'} podido guardar (${fmt(m)}). Vuelve a pulsar «${escapeHtml(texto)}» para reintentarlo:</div>
          <ul>${todas.map(f => `<li><strong>${escapeHtml(f.al.name || '')}</strong>${f.artistName ? ` · ${escapeHtml(f.artistName)}` : ''} — ${escapeHtml(f.motivo)}</li>`).join('')}</ul>`;
        caja.hidden = false;
      }
    }

    botones.forEach(b => { b.disabled = false; });
    btn.textContent = texto;
    onFin?.();
  }
}

// Abre el modal multi-selección y añade TODAS las pistas de los álbumes
// indicados a cada playlist marcada. Compartido por las dos vistas.
export async function addAlbumsToPlaylists(albumIds, findAlbumById, { onDone } = {}) {
  const playlists = await getOwnPlaylists();
  const nombres = albumIds.map(id => findAlbumById(id)?.name).filter(Boolean);
  const subtitulo = albumIds.length === 1
    ? (nombres[0] || '')
    : `${albumIds.length} lanzamientos: ${nombres.slice(0, 3).join(', ')}${nombres.length > 3 ? '…' : ''}`;

  openPlaylistPicker({
    id: 'disco-add-pl',
    title: albumIds.length === 1 ? 'Añadir a playlists' : 'Añadir la selección a playlists',
    subtitle: subtitulo,
    playlists,
    onReload: () => getOwnPlaylists({ force: true }),
    onConfirm: async (elegidas, { setStatus } = {}) => {
      const uris = [];
      const namesByUri = new Map();
      for (const albumId of albumIds) {
        const tracks = await getAlbumTracks(albumId);
        tracks.forEach(t => {
          if (!t.uri) return;
          uris.push(t.uri);
          if (t.name) namesByUri.set(t.uri, t.name);
        });
      }
      if (!uris.length) throw new Error('los lanzamientos elegidos no tienen pistas');
      const res = await addUrisToPlaylists(uris, elegidas, { namesByUri, onStatus: setStatus });
      // Muchos «lanzamientos» son singles de una sola pista: sin esto el toast
      // decía "1 pistas … se añadieron".
      const pistas = `${uris.length} pista${uris.length === 1 ? '' : 's'}`;
      toastAddResult(res, {
        what: albumIds.length === 1
          ? `${pistas} de «${nombres[0] || 'el lanzamiento'}»`
          : `${pistas} de ${albumIds.length} lanzamientos`,
        plural: uris.length !== 1,
      });
      // Si no entró en ninguna playlist, el toast de arriba ya lo contó: no hay
      // nada que refrescar en la vista.
      if (!res.ok.length && !res.skipped.length) return;
      if (onDone) onDone();
    },
  });
}

// Las DOS cosas distintas que se pueden hacer con un álbum, cada una con su
// nombre. Hasta v=147 había un solo botón —«+ Biblioteca»— que llamaba a
// `saveAlbumTracksToLibrary`: Ian lo apretó esperando guardar el disco y le
// entraron sus 12 pistas sueltas en los me gusta. El botón no estaba roto, el
// nombre mentía.

/** Guarda el ÁLBUM como unidad. No toca los me gusta de las pistas. */
export async function saveAlbumToLibrary(albumId) {
  if (!albumId) throw new Error('álbum sin id');
  await saveAlbumsToLibrary([albumId]);
  return albumId;
}

// ── Guardar un lanzamiento: todo va a la biblioteca de álbumes (v=301) ─────
//
// Un single ES un objeto álbum para Spotify, así que se guarda igual que un
// disco: `PUT /me/library?uris=spotify:album:{id}` (verificado en vivo para
// álbumes el 2026-08-18; para un lanzamiento de tipo `single` NO está
// verificado contra la Spotify real, solo contra la simulada del banco).
//
// Hasta v=300 el destino dependía del tamaño (v=152): con menos de 4 pistas
// (`EP_MIN_TRACKS`) las pistas iban a la playlist «fonoteca · sin escuchar»,
// que se creaba PÚBLICA si no existía, para no llenar la biblioteca de fichas
// de una pista. Ian buscó sus singles en la biblioteca y no estaban: el botón
// no estaba roto, el destino no era el que él quería. Lo que se pierde es lo
// que v=152 quería evitar, y Ian lo acepta. Lo que ya se guardó en esa
// playlist se queda ahí (el criterio `sinescuchar` de `util/discover-filters.js`
// la sigue leyendo); desde v=301 nadie escribe en ella.
//
// Ya no hace falta el tracklist para decidir el destino (antes, sin `al.total`,
// se pedía solo para eso).
//
// ── «Guardado» solo si Spotify dice que está (v=365, tanda 128) ─────────────
//
// Hasta v=364, con el 200 del `PUT` se daba por guardado sin preguntar nada, y
// que ese `PUT` guarde un `single` nunca se verificó con la Spotify real: si
// Spotify contestara 200 y no lo guardara, el toast verde mentiría. Ahora,
// después del `PUT`, se pregunta con `albumsInLibrary()` (api.js, la de
// siempre: `GET /me/library/contains`) y solo se devuelve si dice que está.
// Si dice que no, o si no se pudo preguntar, se TIRA: los tres llamadores
// (`#new-releases`, `#discover-artists`, la ficha de `#similar`) ya pintan en
// rojo lo que se tire y devuelven el botón a su texto. Guardar cuesta DOS
// peticiones (`PUT` + `GET contains`).
//
// 🔴 Sin reintentos y sin esperas: no está medido si el `contains` va
// retrasado justo después del `PUT` (como el `snapshot_id` de las playlists).
// Por eso el texto del «no» no afirma que falló: dice que todavía no aparece.
// Si va retrasado, la app dirá eso de algo que sí quedó; volver a apretar es
// seguro, el `PUT` es idempotente.

/**
 * Guarda un lanzamiento —álbum, EP o single— en la biblioteca de álbumes y
 * comprueba con Spotify que quedó. Tira si no lo puede confirmar.
 * @returns {Promise<{destino:'biblioteca'}>}
 */
export async function guardarLanzamiento(al, opciones = {}) {
  if (!al?.id) throw new Error('lanzamiento sin id');
  const nombre = al.name || 'el lanzamiento';
  try {
    await saveAlbumsToLibrary([al.id], opciones);
  } catch (e) {
    console.warn('[guardar] el PUT /me/library falló:', e);
    throw e;
  }
  let enBiblioteca;
  try {
    enBiblioteca = (await albumsInLibrary([al.id], opciones)).get(al.id);
  } catch (e) {
    console.warn('[guardar] no se pudo preguntar a Spotify si quedó guardado:', e);
    throw new Error(`No se ha podido comprobar si «${nombre}» ha quedado guardado en tu biblioteca: ${e?.message || e}`);
  }
  if (enBiblioteca !== true) {
    console.warn(`[guardar] el PUT salió bien pero Spotify dice que ${al.id} no está en la biblioteca`);
    throw new Error(`Spotify ha aceptado guardar «${nombre}», pero todavía no aparece en tu biblioteca de álbumes. Compruébalo en Spotify antes de volver a intentarlo.`);
  }
  // (v=372, tanda 135) Confirmado: la caché de la biblioteca se tira, así «Solo los de tu biblioteca» y «📚 Por escuchar» de `#listened`
  // lo ven sin esperar 60 minutos. Solo aquí, nunca si el `PUT` o el `contains` fallaron. Si el borrado falla, el guardado sigue siendo
  // un éxito (el disco SÍ quedó en Spotify): el error crudo a la consola y nada en rojo. 0 peticiones.
  // No se toca el contexto de los filtros de descubrir: la vista saca el disco por `markAlbumResolved()` antes de que lleguen los filtros.
  try {
    await olvidarBibliotecaGuardada();
  } catch (e) {
    console.warn('[guardar] guardado, pero no se pudo tirar la caché de tu biblioteca (saved_albums_v2):', e);
  }
  return { destino: 'biblioteca' };
}

/**
 * «Guardar álbum» / «Guardar single» con su aviso: guarda (`guardarLanzamiento`)
 * y lo cuenta en un toast que nombra el destino. Es lo que hacían, copiado
 * palabra por palabra, `saveAlbum` de `#new-releases` y `saveAlbumToLibrary` de
 * `#discover-artists` (v=275: se sacó acá para que la ficha de álbum de
 * `#similar` no fuera la tercera copia). Cada vista conserva lo SUYO —buscar el
 * lanzamiento en su estado, el texto del botón, marcarlo resuelto y repintar—;
 * lo que comparten es esto. Devuelve lo mismo que `guardarLanzamiento`.
 */
export async function guardarLanzamientoConAviso(al) {
  const r = await guardarLanzamiento(al);
  showToast(`«${al.name}» guardado en tu biblioteca de álbumes`, 'success');
  return r;
}

/** Likea UNA POR UNA todas las pistas del álbum. No guarda el álbum. */
export async function saveAlbumTracksToLibrary(albumId) {
  const tracks = await getAlbumTracks(albumId);
  const ids = tracks.map(t => t.id).filter(Boolean);
  if (!ids.length) throw new Error('el álbum no tiene pistas');
  await saveToLibrary(ids);
  return ids;
}

/**
 * Cuántas pistas tiene el álbum, para poder DECIRLO antes de likearlas.
 * Usa el dato que ya trae la tarjeta si lo hay; si no, lo pregunta.
 */
export async function albumTrackCount(al) {
  if (al?.total) return al.total;
  try { return (await getAlbumTracks(al.id)).length; } catch { return 0; }
}

/**
 * Un álbum guardado (o con todas sus pistas likeadas) ya está resuelto: tiene
 * que dejar de aparecer en «Sin escuchar» y en «Novedades», y tiene que
 * seguir sin aparecer después de recargar. `markAlbumHeard` solo tocaba el
 * índice EN MEMORIA, así que la tarjeta volvía en la siguiente sesión — que es
 * lo que más confundía.
 */
export function markAlbumResolved(al, artistName) {
  return heardAlbums.add(cardKey(al, artistName), null);
}

// ── Los filtros como chips de la topbar (v=152, siete desde v=165) ──────────────────────
//
// Comparten módulo porque las dos vistas muestran el MISMO objeto (un
// lanzamiento de tus artistas que no escuchaste) y tienen que filtrarlo igual.
// La lógica vive en util/discover-filters.js; acá solo está el HTML y el
// cableado, que también es uno solo.

/**
 * Los chips, con el conteo de lo que descarta cada criterio al lado.
 * El número se muestra SIEMPRE, esté el filtro encendido o apagado: apagado
 * dice cuántos está dejando entrar, y encendido cuántos está sacando.
 */
export function renderFiltroChips(estado, conteos) {
  return `
    <div class="disco-filtros" id="disco-filtros" role="group" aria-label="Filtros de la lista">
      ${FILTROS_DEF.map(f => `
        <button type="button" class="disco-filtro ${estado[f.key] ? 'is-on' : ''}"
                data-filtro="${f.key}" aria-pressed="${!!estado[f.key]}" title="${escapeHtml(f.ayuda)}">
          <svg class="disco-filtro-ico" viewBox="0 0 24 24" width="15" height="15" fill="none"
               stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"
               aria-hidden="true">${f.icono}</svg>
          <span class="disco-filtro-txt">${escapeHtml(f.corto)}</span>
          <span class="disco-filtro-n">${(conteos?.[f.key] ?? 0).toLocaleString('es-ES')}</span>
        </button>
      `).join('')}
    </div>
  `;
}

/** Cablea los chips. `onChange(key, nuevoEstado)` repinta la lista. */
export function wireFiltroChips(root, estado, onChange) {
  root.querySelector('#disco-filtros')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-filtro]');
    if (!btn) return;
    const k = btn.dataset.filtro;
    estado[k] = !estado[k];
    saveFiltros(estado);
    btn.classList.toggle('is-on', estado[k]);
    btn.setAttribute('aria-pressed', String(!!estado[k]));
    onChange(k, estado);
  });
}

/**
 * (v=364) La línea que dice que «Fuera los de tu biblioteca» no está descartando nada porque la biblioteca no se pudo leer
 * (`ctx.bibliotecaFallo`, de `buildFilterContext()`). Solo con ese chip ENCENDIDO: apagado no descarta nada de todos modos.
 *
 * Una sola función para las dos vistas, que la llaman desde su `refreshList()`. La línea nace y muere acá, justo debajo de
 * `#disco-filtros`: cuando no hace falta no queda ningún nodo (el DOM de la vista sana es el de siempre). Clase propia
 * (`.disco-filtros-aviso-biblioteca`, en `components.css`), sin reusar `.disco-aviso` (la regla de `.wt-play-btn`, v=219).
 */
export const AVISO_BIBLIOTECA_FILTROS = 'No se ha podido leer tu biblioteca de Spotify: «Fuera los de tu biblioteca» no está descartando nada.';
export function pintarAvisoBibliotecaFiltros(ctx, estado) {
  const chips = document.getElementById('disco-filtros');
  if (!chips) return;
  const hace = !!ctx?.bibliotecaFallo && !!estado?.biblioteca;
  let linea = chips.parentElement?.querySelector(':scope > .disco-filtros-aviso-biblioteca');
  if (!hace) { linea?.remove(); return; }
  if (!linea) {
    linea = document.createElement('p');
    linea.className = 'disco-filtros-aviso-biblioteca';
    linea.setAttribute('role', 'status');
    chips.insertAdjacentElement('afterend', linea);
  }
  if (linea.textContent !== AVISO_BIBLIOTECA_FILTROS) linea.textContent = AVISO_BIBLIOTECA_FILTROS;
}
