// `#decadas` — «Tu década» (tanda 160): tus minutos según el año en que SALIÓ cada disco, no el año en que
// lo escuchaste. La cuenta es pura y vive en `util/tu-decada.js` (`tests/tu-decada.test.mjs`); acá se cargan
// los datos y se pinta (`tests/banco/decadas.html`).
//
// De dónde sale cada cosa:
//   · las escuchas por disco, de `loadTrackPlays()` (`albums`), con el candado de `#puertas`: pide los datos
//     primero, así un amigo con su historial importado la abre con el suyo;
//   · el año, del JSON horneado desde MusicBrainz (`scripts/hornear-anios.mjs`) y, lo que falte, de los me
//     gusta y las discografías que ya están en este navegador.
//
// Abrir cuesta 1 `/me` (memoizado) y nada más: ni Spotify, ni MusicBrainz, ni un CDN. Solo tocar un disco
// cuesta lo de siempre de su ficha. No guarda nada.
// 🔴 Si falla una fuente de años, la vista sigue con las otras y lo DICE: sin eso, «sin año» parecería un dato.

import { getCurrentUserId, getBestAvailableLikes } from '../api.js?v=394';
import { idbEntriesEnRango } from '../idb.js?v=394';
import { ANIOS_VERSION } from '../history-keys.js?v=394';
import { loadTrackPlays, isOwner, ownerLockedMessage, falloDeLecturaDelHistorial, avisoHistorialIlegibleHtml } from './history-data.js?v=394';
import { openAlbumCard } from './album-card.js?v=394';
import { escapeHtml, pageHeader, avisoSinLikesHtml } from '../ui/components.js?v=394';
import { DISCO_BASE_PREFIX } from '../util/disco-base.js?v=394';
import { vigilarRuta } from '../util/vigencia-ruta.js?v=394';
import {
  filasDeDiscos, indiceDelNavegador, armar, estrenos, titular, textoEstrenos, nombreDeDecada,
  repartirEnteros, minutosDe, textoMinutos, textoDiscos, textoPct,
} from '../util/tu-decada.js?v=394';

const DE_A = 10;
const SIN_ANIO_MAX = 25;
const SECUNDARIO = 'color:var(--color-text-secondary)';
const ANIOS_CAIDOS = 'No se ha podido leer la lista de años: solo cuentan los que salen de tus me gusta y tus discografías. Recarga la página para volver a intentarlo.';
const NAVEGADOR_CAIDO = (que) => `No se han podido leer ${que}: algunos discos pueden salir sin año. Recarga la página para volver a intentarlo.`;

async function leerAnios() {
  const res = await fetch(new URL(`../../data/anios-discos.json?v=${ANIOS_VERSION}`, import.meta.url));
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const d = await res.json();
  if (!d || typeof d.anios !== 'object' || !d.anios || !Array.isArray(d.recopilatorios)) throw new Error('anios-discos.json no tiene la forma esperada');
  return d;
}

const linea = (clave, texto) => `<p data-decadas="${clave}" role="status" style="${SECUNDARIO};font-size:13px;margin:0 0 8px">${escapeHtml(texto)}</p>`;

function discoHtml(d) {
  const min = minutosDe(d.ms);
  return `<li><button type="button" data-decadas-disco="${escapeHtml(d.clave)}" title="Ver la ficha del disco"
      style="display:flex;gap:12px;align-items:baseline;width:100%;padding:6px 0;background:none;border:0;border-top:1px solid var(--color-border);color:var(--color-text);font:inherit;font-size:14px;text-align:left;cursor:pointer">
    <span style="flex:1;min-width:0;overflow-wrap:anywhere">${escapeHtml(d.nombre)} <span style="${SECUNDARIO}">· ${escapeHtml(d.artista)}${d.anio ? ` · ${d.anio}` : ''}</span></span>
    <span style="${SECUNDARIO};white-space:nowrap">${min ? textoMinutos(min) : 'menos de 1 min'}</span>
  </button></li>`;
}

const LISTA = 'list-style:none;margin:0;padding:0';
const CAJA = 'background:var(--color-surface);border:1px solid var(--color-border);border-radius:10px;margin:0 0 8px;padding:10px 14px';

function masHtml(quedan) {
  return quedan > 0 ? `<button type="button" class="btn btn-secondary btn-sm" data-decadas-mas style="margin-top:8px">Mostrar ${Math.min(DE_A, quedan)} más</button>` : '';
}

function decadaHtml(g, { min, pct, ancho }) {
  const minAnios = repartirEnteros(g.anios.map((a) => a.ms), min);
  return `<details data-decada="${g.decada}" style="${CAJA}">
    <summary style="cursor:pointer">
      <span style="display:inline-flex;flex-wrap:wrap;gap:2px 12px;align-items:baseline;width:calc(100% - 20px);vertical-align:top">
        <strong style="flex:1;min-width:110px">${nombreDeDecada(g.decada).replace(/^los a/, 'A')}</strong>
        <span data-decada-min>${textoMinutos(min)}</span>
        <span data-decada-pct>${textoPct(pct)}</span>
        <span data-decada-discos style="${SECUNDARIO}">${textoDiscos(g.discos)}</span>
      </span>
      <span aria-hidden="true" style="display:block;height:6px;margin:8px 0 2px;border-radius:3px;background:var(--color-elevated)"><span style="display:block;height:100%;width:${(ancho * 100).toFixed(1)}%;border-radius:3px;background:var(--color-accent)"></span></span>
    </summary>
    <p data-decada-anios style="display:flex;flex-wrap:wrap;gap:4px 14px;margin:10px 0;font-size:13px;${SECUNDARIO}">${g.anios.map((a, i) => `<span data-anio="${a.anio}">${a.anio}: ${textoMinutos(minAnios[i])}</span>`).join('')}</p>
    <ul style="${LISTA}">${g.lista.slice(0, DE_A).map(discoHtml).join('')}</ul>
    ${masHtml(g.lista.length - DE_A)}
  </details>`;
}

/** Las tres filas suman exacto a la vista: minutos, décimas de punto y discos. */
function cuantoSeSabeHtml(r) {
  const grupos = [
    ['con', 'Con año', '', r.conAnio],
    ['recopilatorio', 'Recopilatorios', 'el año del disco no es el de los temas', r.recopilatorio],
    ['sin', 'Sin año conocido', '', r.sinAnio],
  ];
  const min = repartirEnteros(grupos.map((g) => g[3].ms), minutosDe(r.total.ms));
  const pct = repartirEnteros(grupos.map((g) => g[3].ms), 1000);
  const celda = 'padding:6px 0 6px 12px;text-align:right;white-space:nowrap';
  return `<section data-decadas="cobertura" style="margin:24px 0 0">
    <h2 style="font-size:16px;margin:0 0 8px">Cuánto se sabe</h2>
    <table style="width:100%;max-width:640px;border-collapse:collapse;font-size:14px"><tbody>
      ${grupos.map(([clave, nombre, nota, g], i) => `<tr data-cobertura="${clave}" style="border-top:1px solid var(--color-border)">
        <th scope="row" style="padding:6px 0;text-align:left;font-weight:600">${nombre}${nota ? ` <span style="${SECUNDARIO};font-weight:400">(${nota})</span>` : ''}</th>
        <td style="${celda}">${textoMinutos(min[i])}</td><td style="${celda}">${textoPct(pct[i])}</td><td style="${celda};${SECUNDARIO}">${textoDiscos(g.discos)}</td>
      </tr>`).join('')}
    </tbody></table>
    ${r.sinAnio.discos ? `<details data-decadas="sin-anio" style="${CAJA};margin-top:12px">
      <summary style="cursor:pointer">Sin año</summary>
      ${r.discosSinAnio.length > SIN_ANIO_MAX ? `<p style="${SECUNDARIO};font-size:13px;margin:8px 0">Los ${SIN_ANIO_MAX} que más escuchaste.</p>` : ''}
      <ul style="${LISTA};margin-top:8px">${r.discosSinAnio.slice(0, SIN_ANIO_MAX).map(discoHtml).join('')}</ul>
    </details>` : ''}
  </section>`;
}

function vistaHtml(r, avisos) {
  const mayor = Math.max(1, ...r.porDecada.map((g) => g.ms));
  const min = repartirEnteros(r.porDecada.map((g) => g.ms), minutosDe(r.conAnio.ms));
  const pct = repartirEnteros(r.porDecada.map((g) => g.ms), 1000);
  const frase = titular(r);
  const lineaEstrenos = textoEstrenos(estrenos(r.discosConAnio));
  return `<div data-decadas="vista">
    <p style="${SECUNDARIO};margin:0 0 12px">Tus minutos según el año en que salió cada disco, no el año en que lo escuchaste.</p>
    ${avisos}
    ${frase ? `<p data-decadas="titular" style="font-size:20px;font-weight:700;line-height:1.35;margin:0 0 16px">${frase}</p>` : linea('sin-titular', 'Todavía no se sabe el año de ninguno de tus discos.')}
    ${r.porDecada.map((g, i) => decadaHtml(g, { min: min[i], pct: pct[i], ancho: g.ms / mayor })).join('')}
    ${lineaEstrenos ? `<p data-decadas="estrenos" style="margin:16px 0 0">${lineaEstrenos}</p>` : ''}
    ${cuantoSeSabeHtml(r)}
    <footer style="${SECUNDARIO};font-size:12px;margin:24px 0 0">Años de salida: <a href="https://musicbrainz.org/" target="_blank" rel="noopener" style="color:inherit;text-decoration:underline">MusicBrainz</a>, completado con tus me gusta y tus discografías.</footer>
  </div>`;
}

/** «Mostrar 10 más» y la ficha de un disco: todo sale de lo ya cargado, 0 peticiones hasta abrir la ficha. */
function conectar(content, r) {
  const porClave = new Map([...r.discosConAnio, ...r.discosSinAnio].map((d) => [d.clave, d]));
  const porDecada = new Map(r.porDecada.map((g) => [String(g.decada), g]));
  content.addEventListener('click', (e) => {
    const fila = e.target.closest('[data-decadas-disco]');
    if (fila) {
      const d = porClave.get(fila.dataset.decadasDisco);
      if (d) openAlbumCard({ name: d.nombre, artist: d.artista, plays: d.plays, min: d.ms / 60000 });
      return;
    }
    const mas = e.target.closest('[data-decadas-mas]');
    if (!mas) return;
    const caja = mas.closest('[data-decada]');
    const { lista } = porDecada.get(caja.dataset.decada);
    const ul = caja.querySelector('ul');
    const hay = ul.children.length;
    ul.insertAdjacentHTML('beforeend', lista.slice(hay, hay + DE_A).map(discoHtml).join(''));
    // El botón se cambia entero: `hidden` no esconde un `.btn`.
    mas.outerHTML = masHtml(lista.length - hay - DE_A);
    ul.children[hay]?.querySelector('button')?.focus();
  });
}

export async function render(container) {
  const ruta = vigilarRuta();
  container.innerHTML = `
    ${pageHeader({ title: 'Tu década' })}
    <div id="decadas-content"><div class="empty-state"><div class="spinner spinner-lg"></div></div></div>
  `;

  try { await getCurrentUserId(); } catch (e) { console.warn('[decadas] no se pudo confirmar el usuario:', e); }
  if (!ruta.vigente()) return;
  const plays = await loadTrackPlays();
  if (!ruta.vigente()) return;
  const content = document.getElementById('decadas-content');
  if (!content) return;
  if (!plays) {
    if (falloDeLecturaDelHistorial('plays')) {
      content.innerHTML = `<div data-decadas="historial-ilegible">${avisoHistorialIlegibleHtml()}</div>`;
      return;
    }
    const propio = await isOwner();
    if (!ruta.vigente()) return;
    content.innerHTML = propio
      ? `<div data-decadas="historial-ilegible">${avisoHistorialIlegibleHtml()}</div>`
      : ownerLockedMessage('Tu década');
    return;
  }

  const [anios, likes, bases] = await Promise.allSettled([leerAnios(), getBestAvailableLikes(), idbEntriesEnRango(DISCO_BASE_PREFIX)]);
  if (!ruta.vigente() || !content.isConnected) return;
  let avisos = '';
  if (anios.status === 'rejected') {
    console.warn('[decadas] no se pudo leer la lista de años:', anios.reason);
    avisos += linea('anios-caidos', ANIOS_CAIDOS);
  }
  const falloLikes = likes.status === 'rejected' ? likes.reason : likes.value.error;
  if (falloLikes) {
    console.warn('[decadas] no se pudieron leer los me gusta:', falloLikes);
    avisos += linea('likes-caidos', NAVEGADOR_CAIDO('tus me gusta'));
  } else if (likes.value.source === 'empty') avisos += avisoSinLikesHtml('algunos discos pueden salir sin año');
  if (bases.status === 'rejected') {
    console.warn('[decadas] no se pudieron leer las discografías:', bases.reason);
    avisos += linea('bases-caidas', NAVEGADOR_CAIDO('tus discografías'));
  }

  const indice = indiceDelNavegador(
    likes.status === 'fulfilled' ? likes.value.items : [],
    bases.status === 'fulfilled' ? bases.value.map(([, w]) => w?.value) : [],
  );
  const r = armar(filasDeDiscos(plays.albums), anios.status === 'fulfilled' ? anios.value : null, indice);
  content.innerHTML = vistaHtml(r, avisos);
  conectar(content, r);
}
