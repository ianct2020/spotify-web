// El contraste de un texto (la cuenta de WCAG), con el fondo compuesto capa por capa (v=400, tanda 168: la de los bancos
// `recs-estilo` y `sin-lastfm`, sacada acá para no copiarla una vez más).

const colorDe = (css) => {
  let m = String(css).match(/^color\(srgb\s+([\d.e-]+)\s+([\d.e-]+)\s+([\d.e-]+)(?:\s*\/\s*([\d.e-]+))?\)/);
  if (m) return [m[1] * 255, m[2] * 255, m[3] * 255, m[4] === undefined ? 1 : +m[4]];
  m = String(css).match(/rgba?\(([^)]+)\)/);
  const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
  return [p[0], p[1], p[2], p[3] ?? 1];
};
const lum = (c) => { const [r, g, b] = c.slice(0, 3).map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const sobre = (x, y) => [0, 1, 2].map((i) => x[i] * x[3] + y[i] * (1 - x[3])).concat(1);

/** El contraste de `el`, en la ventana `win`. Sin un fondo opaco detrás, tira: no se puede medir. */
export function contraste(win, el) {
  const capas = [];
  let opacidad = 1, opaco = false;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
    const cs = win.getComputedStyle(n);
    opacidad *= +cs.opacity;
    const c = colorDe(cs.backgroundColor);
    if (c[3] > 0 && !opaco) { capas.push(c); opaco = c[3] >= 1; }
  }
  if (!opaco) throw new Error('BANCO: no hay un fondo opaco detrás del texto');
  let fondo = capas.pop();
  while (capas.length) fondo = sobre(capas.pop(), fondo);
  const t = colorDe(win.getComputedStyle(el).color);
  const a = lum(sobre([t[0], t[1], t[2], t[3] * opacidad], fondo)), b = lum(fondo);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}
