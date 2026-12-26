// A qué hora escuchas a un artista (tanda 159): la cuenta y los textos del gráfico de su ficha. Puro: la ficha
// (`features/artist-card.js`) solo pinta lo que sale de acá.
//
// Entra `totals[artista][8]` y `horas` de `history-artist-tracks` (v4): 24 enteros cada uno, las reproducciones válidas
// por hora UTC, del artista y de todo el historial. El pipeline manda `null` si el artista tiene menos de 20.

import { diaEnHoraLocal } from './hora-local.js?v=403';

const VENTANA = 4; // horas seguidas de la frase

const suma = (v) => v.reduce((t, n) => t + n, 0);
const son24Enteros = (v) => Array.isArray(v) && v.length === 24 && v.every((n) => Number.isInteger(n) && n >= 0) && suma(v) > 0;
const num = (n) => n.toLocaleString('es-ES');
/** «9 %»; algo que redondea a cero sin serlo es «<1 %», no «0 %». */
const pct = (parte, total) => (parte > 0 && parte / total < 0.005 ? '<1 %' : `${num(Math.round((parte / total) * 100))} %`);

/** Las 4 horas seguidas con más plays, dando la vuelta a medianoche. A igualdad, la que empieza antes. */
export function ventanaFuerte(horas) {
  let mejor = null;
  for (let desde = 0; desde < 24; desde++) {
    let plays = 0;
    for (let k = 0; k < VENTANA; k++) plays += horas[(desde + k) % 24];
    if (!mejor || plays > mejor.plays) mejor = { desde, hasta: (desde + VENTANA) % 24, plays };
  }
  return mejor;
}

/**
 * Lo que pinta la ficha, o `null` si no hay dato que mostrar.
 * `barras[h]`, por hora argentina: `alto` y `media` van de 0 a 100 en la MISMA escala (la del mayor de los dos).
 * `media` es `null` sin `horasTodas`: el gráfico va sin raya y el título no la nombra.
 */
export function horarioDeArtista(horasArtista, horasTodas) {
  if (!son24Enteros(horasArtista)) return null;
  const plays = diaEnHoraLocal(horasArtista), total = suma(plays);
  const todas = son24Enteros(horasTodas) ? diaEnHoraLocal(horasTodas) : null;
  const totalTodas = todas && suma(todas);
  const parte = plays.map((n) => n / total);
  const parteTodas = todas && todas.map((n) => n / totalTodas);
  const tope = Math.max(...parte, ...(parteTodas || []));
  const v = ventanaFuerte(plays);
  return {
    titulo: `A qué hora lo escuchas${todas ? ' · la raya, tu media' : ''}`,
    frase: `Sobre todo de ${v.desde} a ${v.hasta} h: el ${pct(v.plays, total)} de sus ${num(total)} plays.`,
    barras: plays.map((n, h) => ({
      hora: h,
      plays: n,
      alto: (parte[h] / tope) * 100,
      media: parteTodas ? (parteTodas[h] / tope) * 100 : null,
      title: `${h} h: ${num(n)} play${n === 1 ? '' : 's'} (${pct(n, total)})`,
    })),
  };
}
