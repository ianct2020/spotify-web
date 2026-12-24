// La hora argentina, en un solo lugar (tanda 159).
//
// Los datos del historial SIGUEN EN UTC; la hora la corre el navegador, al pintar. Argentina es UTC−3 fijo desde
// 2009, así que pasar una cuenta por horas a hora local es girarla tres lugares: da lo mismo que contar en hora
// local. Por eso el mapa de calor no pidió hornear nada, y también vale para un historial importado hace meses.
//
// 🔴 Es para HORAS (el mapa de calor del Dashboard y la ficha de artista). Las FECHAS no pasan por acá: van en UTC,
// como dice el dato (`util/fecha.js`). `#lluvia` tiene su propio archivo de días locales.
//
// Puro y sin imports. Lo que no tiene la forma se devuelve tal cual, y ninguna función muta lo que recibe.

const HORAS_ATRAS = 3; // UTC−3

/** 24 valores por hora UTC → 24 por hora argentina: la local `h` es la UTC `(h + 3) mod 24`. */
export function diaEnHoraLocal(horas) {
  if (!Array.isArray(horas) || horas.length !== 24) return horas;
  return horas.map((_, h) => horas[(h + HORAS_ATRAS) % 24]);
}

/** 7×24 (0 = lunes) en UTC → 7×24 en hora argentina. El día también se corre: el lunes a las 02 UTC es domingo a las 23. */
export function semanaEnHoraLocal(matriz) {
  if (!Array.isArray(matriz) || matriz.length !== 7 || !matriz.every((f) => Array.isArray(f) && f.length === 24)) return matriz;
  return matriz.map((fila, d) => fila.map((_, h) => {
    const i = (d * 24 + h + HORAS_ATRAS) % 168;
    return matriz[Math.floor(i / 24)][i % 24];
  }));
}
