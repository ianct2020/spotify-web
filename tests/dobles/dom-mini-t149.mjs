// tests/dobles/dom-mini-t149.mjs — un DOM mínimo para abrir el modal de W-Three en Node (tanda 149, v=385).
//
// En el repo no hay jsdom ni `node_modules`, y los tests corren sin red. Esto alcanza para el HTML que pinta `openAlbumModal()`
// de `features/wthree.js`, y para nada más:
//   · parsea etiquetas, atributos (con o sin comillas), texto y comentarios; las vacías (`input`, `img`…) y las que cierran con `/>`;
//   · `querySelector(All)` y `closest`/`matches` con listas separadas por comas, descendientes (espacio) y selectores compuestos de
//     `etiqueta`, `#id`, `.clase` y `[attr]` / `[attr="valor"]`;
//   · `classList`, `dataset`, `hidden`, `disabled`, `checked`, `title`, `textContent`, `innerHTML` (leer y escribir), `outerHTML`,
//     `replaceWith`, `remove`, `appendChild`, `firstElementChild`, `parentElement`, `isConnected`, `contains`;
//   · eventos con burbuja: `addEventListener`, las propiedades `on<tipo>`, `preventDefault`, `stopPropagation`; `click()` hace lo que hace
//     el navegador con un `<label>` que envuelve un checkbox (si nadie llamó a `preventDefault`, lo tilda y dispara `change`).
// Lo que no está, no está: un selector que no entiende TIRA en vez de no encontrar nada.

const VACIAS = new Set(['input', 'img', 'br', 'hr', 'meta', 'link', 'source', 'wbr', 'col', 'area', 'base', 'embed', 'param', 'track']);
const ENT = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&#x27;': "'", '&nbsp;': ' ' };
const decodificar = (s) => String(s).replace(/&(?:amp|lt|gt|quot|nbsp|#39|#x27);/g, (m) => ENT[m]);
const escTexto = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

class Texto {
  constructor(t) { this.nodeType = 3; this.data = t; this.parentNode = null; }
  get textContent() { return this.data; }
  serializar() { return escTexto(this.data); }
}

function parsear(html) {
  const raiz = [];
  const pila = [];
  const agregar = (n) => { if (pila.length) pila[pila.length - 1].agregarHijo(n); else raiz.push(n); };
  const re = /<!--[\s\S]*?-->|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:\s+[^\s=/>]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*)\s*(\/?)>|[^<]+|</g;
  for (const m of String(html).matchAll(re)) {
    const s = m[0];
    if (s.startsWith('<!--')) continue;
    if (m[1]) {
      const tag = m[1].toLowerCase();
      for (let i = pila.length - 1; i >= 0; i--) { if (pila[i].tagName.toLowerCase() === tag) { pila.length = i; break; } }
      continue;
    }
    if (m[2]) {
      const el = new Elemento(m[2]);
      for (const a of (m[3] || '').matchAll(/([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
        el.atributos.set(a[1].toLowerCase(), decodificar(a[2] ?? a[3] ?? a[4] ?? ''));
      }
      if (el.atributos.has('checked')) el._checked = true;
      agregar(el);
      if (!m[4] && !VACIAS.has(el.tagName.toLowerCase())) pila.push(el);
      continue;
    }
    agregar(new Texto(decodificar(s)));
  }
  return raiz;
}

// ── Selectores ───────────────────────────────────────────────────────────────
function compilarCompuesto(txt) {
  const partes = { tag: null, id: null, clases: [], attrs: [] };
  const re = /^([a-zA-Z][\w-]*|\*)|#([\w-]+)|\.([\w-]+)|\[([\w-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/y;
  let i = 0;
  while (i < txt.length) {
    re.lastIndex = i;
    const m = re.exec(i === 0 ? txt : txt);
    if (!m || m.index !== i) throw new Error(`dom-mini-t149: selector que no entiendo: «${txt}»`);
    if (m[1] && i === 0) partes.tag = m[1] === '*' ? null : m[1].toLowerCase();
    else if (m[1]) throw new Error(`dom-mini-t149: selector que no entiendo: «${txt}»`);
    if (m[2]) partes.id = m[2];
    if (m[3]) partes.clases.push(m[3]);
    if (m[4]) partes.attrs.push([m[4].toLowerCase(), m[5] ?? m[6] ?? m[7] ?? null]);
    i = re.lastIndex;
  }
  return (el) => (!partes.tag || el.tagName.toLowerCase() === partes.tag)
    && (!partes.id || el.atributos.get('id') === partes.id)
    && partes.clases.every((c) => el.classList.contains(c))
    && partes.attrs.every(([k, v]) => el.atributos.has(k) && (v === null || el.atributos.get(k) === v));
}
function compilar(selector) {
  const alternativas = selector.split(',').map((s) => s.trim()).filter(Boolean).map((s) => s.split(/\s+/).map(compilarCompuesto));
  return (el) => alternativas.some((cadena) => {
    if (!cadena[cadena.length - 1](el)) return false;
    let n = el.parentElement;
    for (let k = cadena.length - 2; k >= 0; k--) {
      while (n && !cadena[k](n)) n = n.parentElement;
      if (!n) return false;
      n = n.parentElement;
    }
    return true;
  });
}

class ListaDeClases {
  constructor(el) { this.el = el; }
  _lista() { return (this.el.atributos.get('class') || '').split(/\s+/).filter(Boolean); }
  _poner(l) { this.el.atributos.set('class', l.join(' ')); }
  contains(c) { return this._lista().includes(c); }
  add(...cs) { const l = this._lista(); for (const c of cs) if (!l.includes(c)) l.push(c); this._poner(l); }
  remove(...cs) { this._poner(this._lista().filter((c) => !cs.includes(c))); }
  toggle(c, forzar) { const on = forzar === undefined ? !this.contains(c) : !!forzar; if (on) this.add(c); else this.remove(c); return on; }
}

export class Elemento {
  constructor(tag) {
    this.nodeType = 1;
    this.tagName = String(tag).toUpperCase();
    this.atributos = new Map();
    this.hijos = [];
    this.parentNode = null;
    this.style = {};
    this.oyentes = {};
    this.classList = new ListaDeClases(this);
    this._checked = false;
    const el = this;
    this.dataset = new Proxy({}, {
      get: (_, k) => el.atributos.get('data-' + String(k).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())),
      set: (_, k, v) => { el.atributos.set('data-' + String(k).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), String(v)); return true; },
    });
  }
  agregarHijo(n) { n.parentNode = this; this.hijos.push(n); }
  get id() { return this.atributos.get('id') || ''; }
  set id(v) { this.atributos.set('id', String(v)); }
  get className() { return this.atributos.get('class') || ''; }
  set className(v) { this.atributos.set('class', String(v)); }
  get title() { return this.atributos.get('title') || ''; }
  set title(v) { this.atributos.set('title', String(v)); }
  get hidden() { return this.atributos.has('hidden'); }
  set hidden(v) { if (v) this.atributos.set('hidden', ''); else this.atributos.delete('hidden'); }
  get disabled() { return this.atributos.has('disabled'); }
  set disabled(v) { if (v) this.atributos.set('disabled', ''); else this.atributos.delete('disabled'); }
  get checked() { return this._checked; }
  set checked(v) { this._checked = !!v; }
  getAttribute(k) { return this.atributos.has(k.toLowerCase()) ? this.atributos.get(k.toLowerCase()) : null; }
  setAttribute(k, v) { this.atributos.set(k.toLowerCase(), String(v)); }
  removeAttribute(k) { this.atributos.delete(k.toLowerCase()); }
  hasAttribute(k) { return this.atributos.has(k.toLowerCase()); }
  get children() { return this.hijos.filter((n) => n.nodeType === 1); }
  get firstElementChild() { return this.children[0] || null; }
  get parentElement() { return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null; }
  get isConnected() { let n = this; while (n.parentNode) n = n.parentNode; return n === globalThis.document?.documentElement; }
  get textContent() { return this.hijos.map((n) => n.textContent).join(''); }
  set textContent(v) { this.hijos.forEach((n) => { n.parentNode = null; }); this.hijos = []; if (String(v)) this.agregarHijo(new Texto(String(v))); }
  get innerHTML() { return this.hijos.map((n) => n.serializar()).join(''); }
  set innerHTML(v) { this.hijos.forEach((n) => { n.parentNode = null; }); this.hijos = []; for (const n of parsear(v)) this.agregarHijo(n); }
  get outerHTML() { return this.serializar(); }
  serializar() {
    const tag = this.tagName.toLowerCase();
    const attrs = [...this.atributos].map(([k, v]) => (v === '' ? ` ${k}` : ` ${k}="${escAttr(v)}"`)).join('');
    if (VACIAS.has(tag)) return `<${tag}${attrs}>`;
    return `<${tag}${attrs}>${this.innerHTML}</${tag}>`;
  }
  appendChild(n) { if (n.parentNode) n.parentNode.quitarHijo(n); this.agregarHijo(n); return n; }
  append(...ns) { ns.forEach((n) => this.appendChild(typeof n === 'string' ? new Texto(n) : n)); }
  quitarHijo(n) { this.hijos = this.hijos.filter((x) => x !== n); n.parentNode = null; }
  remove() { this.parentNode?.quitarHijo(this); }
  replaceWith(nuevo) {
    const p = this.parentNode;
    if (!p) return;
    if (nuevo.parentNode) nuevo.parentNode.quitarHijo(nuevo);
    p.hijos = p.hijos.map((x) => (x === this ? nuevo : x));
    nuevo.parentNode = p;
    this.parentNode = null;
  }
  contains(n) { for (let x = n; x; x = x.parentNode) if (x === this) return true; return false; }
  *descendientes() { for (const h of this.hijos) { if (h.nodeType === 1) { yield h; yield* h.descendientes(); } } }
  querySelectorAll(sel) { const f = compilar(sel); return [...this.descendientes()].filter(f); }
  querySelector(sel) { const f = compilar(sel); for (const d of this.descendientes()) if (f(d)) return d; return null; }
  matches(sel) { return compilar(sel)(this); }
  closest(sel) { const f = compilar(sel); for (let n = this; n && n.nodeType === 1; n = n.parentNode) if (f(n)) return n; return null; }
  getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  addEventListener(tipo, fn) { (this.oyentes[tipo] ||= []).push(fn); }
  removeEventListener(tipo, fn) { this.oyentes[tipo] = (this.oyentes[tipo] || []).filter((x) => x !== fn); }
  dispatchEvent(ev) {
    let parado = false;
    const original = ev.stopPropagation?.bind(ev);
    try { Object.defineProperty(ev, 'stopPropagation', { value: () => { parado = true; original?.(); }, configurable: true }); } catch { /* ya definida */ }
    try { Object.defineProperty(ev, 'target', { value: this, configurable: true }); } catch { /* el Event de Node */ }
    for (let n = this; n && !parado; n = n.parentNode) {
      try { Object.defineProperty(ev, 'currentTarget', { value: n, configurable: true }); } catch { /* idem */ }
      for (const fn of [...(n.oyentes?.[ev.type] || [])]) fn.call(n, ev);
      const on = n['on' + ev.type];
      if (typeof on === 'function') on.call(n, ev);
      if (ev.bubbles === false && n === this) break;
    }
    return !ev.defaultPrevented;
  }
  click() {
    const ev = new Event('click', { bubbles: true, cancelable: true });
    this.dispatchEvent(ev);
    if (ev.defaultPrevented) return;
    // Lo que hace el navegador: un clic en un <label> (o dentro) tilda su checkbox; un clic en el checkbox, también.
    const cb = this.tagName === 'INPUT' ? this : this.closest('label')?.querySelector('input');
    if (cb && /checkbox/i.test(cb.getAttribute('type') || '') && !cb.disabled) {
      cb.checked = !cb.checked;
      cb.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
}

/** Instala `globalThis.document` y devuelve helpers. */
export function instalarDom() {
  const html = new Elemento('html');
  const body = new Elemento('body');
  html.agregarHijo(body);
  const documento = {
    documentElement: html,
    body,
    createElement: (tag) => new Elemento(tag),
    getElementById: (id) => body.querySelector(`#${id}`),
    querySelector: (s) => body.querySelector(s),
    querySelectorAll: (s) => body.querySelectorAll(s),
    addEventListener() {},
    removeEventListener() {},
    getAnimations: () => [],
  };
  globalThis.document = documento;
  return documento;
}
