// Tanda 169: `ui/preview-player.js`, `api/preview-providers.js`, `api.js` y `features/like-del-preview.js` REALES en Node, juntos.
// La interfaz sale del doble de la 115 (`preview-t115-doble.mjs`) y la IndexedDB, del de la 98 (`idb-otra-cuenta-doble.mjs`).
// La red la dobla el test con `fetch`. Compara por el final de la ruta: sirve también para otra raíz (`RAIZ_T169`).
const UI = new URL('./preview-t115-doble.mjs', import.meta.url).href;
const IDB = new URL('./idb-otra-cuenta-doble.mjs', import.meta.url).href;
const MAPA = {
  '/src/js/ui/components.js': UI, '/src/js/ui/toast.js': UI, '/src/js/ui/bottom-layer.js': UI, '/src/js/ui/reveal.js': UI,
  '/src/js/idb.js': IDB,
};

export async function resolve(specifier, context, next) {
  const r = await next(specifier, context);
  for (const [real, doble] of Object.entries(MAPA)) if (r.url.endsWith(real)) return { ...r, url: doble, shortCircuit: true };
  return r;
}
