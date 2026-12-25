// «📚 Por escuchar» a pantalla completa: la regla del buscador y del orden (v=376, tanda 139).
//
// PURA: sin red, sin DOM, sin IndexedDB, sin reloj. Recibe las entradas que da `pendientesDeBiblioteca()` de
// `util/registro-escuchados.js` (`{ addedAt, album }`, del guardado más nuevo al más viejo) y no cambia QUÉ álbumes salen: solo cuáles
// se ven con un texto puesto y en qué orden. `registro-escuchados.js` no se tocó (sigue sin imports).
//
// La normalización del buscador es `normalizarNombre` de `util/mb-pais.js`, importada: la regla de v=219 (una regla escrita dos veces
// termina divergiendo). La fecha de lanzamiento la lee `releaseTs` de `util/release-date.js`, importada.
//
// El desempate (decidido con Ian el 27/11/2026, porque el encargo pedía nombre e id y eso rompía la conservación): a igual criterio
// gana el guardado más nuevo y, si también empata, **el orden en que vino la lista** (el `sort` es estable). Así `guardado-nuevo` da
// exactamente el orden de `pendientesDeBiblioteca()`, que a igual `added_at` respeta el orden de la biblioteca.

//
// (v=386, tanda 150) Los chips de tipo (Todo / Álbumes / EPs / Singles): `tipoDe`, `coincideTipo`, `cuentasPorTipo` y el cuarto
// argumento de `textoCuenta`. La regla es `releaseKind` de `util/release-size.js`, IMPORTADA (la misma de Novedades y Descubrir; la
// regla de v=219): Spotify no tiene tipo «EP» y un EP es un `single` de `EP_MIN_TRACKS` pistas o más. `coincide`, `ordenar`,
// `ORDENES_POR_ESCUCHAR` y `ORDEN_POR_DEFECTO` no cambiaron (el test fija su texto contra eaf5ee5).

import { normalizarNombre } from './mb-pais.js?v=398';
import { releaseTs } from './release-date.js?v=398';
import { releaseKind } from './release-size.js?v=398';

export const ORDENES_POR_ESCUCHAR = ['guardado-nuevo', 'guardado-viejo', 'lanzamiento-nuevo', 'lanzamiento-viejo'];
export const ORDEN_POR_DEFECTO = 'guardado-nuevo';

export const TIPOS_POR_ESCUCHAR = ['todo', 'album', 'ep', 'single'];
export const TIPO_POR_DEFECTO = 'todo';

/**
 * El tipo de una entrada: 'album', 'ep' o 'single', con `releaseKind`.
 *
 * 🔴 Se le pasan SOLO `album_type` y `total_tracks`, no el álbum entero. En el objeto álbum crudo de `/me/albums` (lo que da
 * `getSavedAlbums()`), `type` es el tipo de OBJETO y vale siempre "album", también en un single; `releaseKind` mira `type` antes que
 * `album_type` (en descubrir le llega un lanzamiento recortado con `type: album_type`). Con el álbum entero, toda la biblioteca saldría
 * «álbum». Sin `total_tracks`, decide `releaseKind` como siempre (un `single` sin total cuenta como single).
 */
export function tipoDe(entrada) {
  const al = entrada?.album;
  return releaseKind({ album_type: al?.album_type, total_tracks: al?.total_tracks });
}

/** ¿La entrada es del tipo elegido? «todo», un tipo desconocido o ninguno = todas. */
export function coincideTipo(entrada, tipo) {
  if (tipo === 'todo' || !TIPOS_POR_ESCUCHAR.includes(tipo)) return true;
  return tipoDe(entrada) === tipo;
}

/** Cuántas hay de cada tipo: `{ todo, album, ep, single }`. */
export function cuentasPorTipo(lista) {
  const c = { todo: 0, album: 0, ep: 0, single: 0 };
  for (const e of lista || []) { c.todo++; c[tipoDe(e)]++; }
  return c;
}

/** El rótulo de cada chip (el plural, como en Novedades). Lo usan los chips y `textoCuenta`. */
export const ROTULOS_TIPO = { todo: 'Todo', album: 'Álbumes', ep: 'EPs', single: 'Singles' };
// La palabra en singular, para «ningún …».
const SINGULAR_TIPO = { album: 'álbum', ep: 'EP', single: 'single' };

/** ¿La entrada coincide con lo escrito? Vacío (o solo espacios) = todas. «Contiene», en el nombre del álbum o en el de algún artista. */
export function coincide(entrada, texto) {
  const q = normalizarNombre(texto);
  if (!q) return true;
  const al = entrada?.album || {};
  if (normalizarNombre(al.name).includes(q)) return true;
  return (al.artists || []).some((a) => normalizarNombre(a?.name).includes(q));
}

// La fecha de guardado en ms, o null si no se lee. El 0 cuenta como «sin fecha» porque `pendientesDeBiblioteca()` hace
// `Date.parse(…) || 0` y lo pone al final: así los dos dicen lo mismo.
const msGuardado = (e) => {
  const t = Date.parse(e?.addedAt || '');
  return Number.isFinite(t) && t !== 0 ? t : null;
};

// La fecha de lanzamiento en ms, o null si no se lee. Hacen falta cuatro cifras de año y un año mayor que 0: «0000» es el
// `release_date` de los álbumes sin metadatos, y `releaseTs` lo llevaría a 1900 (`Date.UTC(0, …)`), o sea a «el más viejo».
const msLanzamiento = (e) => {
  const r = String(e?.album?.release_date || '');
  if (!/^\d{4}/.test(r) || Number(r.slice(0, 4)) <= 0) return null;
  return releaseTs(r);
};

// Lo que no tiene fecha va al final en los DOS sentidos (la regla de `#covers`, v=278: lo desconocido no es lo más nuevo).
const porFecha = (a, b, sentido) => {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return sentido * (b - a);
};

/** Una COPIA ordenada (no muta). Un orden desconocido es `ORDEN_POR_DEFECTO`. */
export function ordenar(lista, orden) {
  const o = ORDENES_POR_ESCUCHAR.includes(orden) ? orden : ORDEN_POR_DEFECTO;
  const sentido = o.endsWith('-nuevo') ? 1 : -1;
  const fecha = o.startsWith('lanzamiento') ? msLanzamiento : msGuardado;
  return [...(lista || [])].sort((x, y) =>
    porFecha(fecha(x), fecha(y), sentido)
    // Desempate: el guardado más nuevo primero; con eso empatado, el `sort` estable deja el orden en que vino.
    || porFecha(msGuardado(x), msGuardado(y), 1));
}

/**
 * El texto de `#porescuchar-cuenta`: «Con «x»: N de M.», «Ningún álbum coincide con «x».» o '' sin texto.
 *
 * (v=386) Con `tipo` ('album', 'ep' o 'single'): «Singles: N de M.» sin texto, «Singles con «x»: N de M.» con texto, «Ningún single
 * coincide con «x».» y «No te queda ningún single por escuchar.» con 0. M es siempre el total de la lista. Sin `tipo`, con 'todo' o con
 * uno desconocido, exactamente lo de antes.
 */
export function textoCuenta(n, m, texto, tipo) {
  const t = String(texto ?? '').replace(/\s+/g, ' ').trim();
  if (Object.hasOwn(SINGULAR_TIPO, String(tipo))) {
    if (!n) return t ? `Ningún ${SINGULAR_TIPO[tipo]} coincide con «${t}».` : `No te queda ningún ${SINGULAR_TIPO[tipo]} por escuchar.`;
    const cuantos = `${n.toLocaleString('es-ES')} de ${m.toLocaleString('es-ES')}.`;
    return t ? `${ROTULOS_TIPO[tipo]} con «${t}»: ${cuantos}` : `${ROTULOS_TIPO[tipo]}: ${cuantos}`;
  }
  if (!t) return '';
  if (!n) return `Ningún álbum coincide con «${t}».`;
  return `Con «${t}»: ${n.toLocaleString('es-ES')} de ${m.toLocaleString('es-ES')}.`;
}
