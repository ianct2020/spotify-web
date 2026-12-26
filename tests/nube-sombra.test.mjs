// tests/nube-sombra.test.mjs — lo puro de la tanda 170: la foto, lo quitado, la copia sin lo quitado, y la unión de los colores.
// La simulación con tres navegadores, que es la que decide, está en `tests/nube-auto.test.mjs`. 🔴 Todo INVENTADO.
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const RAIZ = process.env.RAIZ_T170 || join(dirname(fileURLToPath(import.meta.url)), '..');
const u = (p) => pathToFileURL(join(RAIZ, 'src/js/util', p)).href;
const S = await import(u('nube-sombra.js'));
const { planDeImport } = await import(u('copia-importar.js'));
const { serializar } = await import(u('copia-completa.js'));

let bien = 0, mal = 0;
const ok = (c, n) => { if (c) { bien++; console.log(`  ✓ ${n}`); } else { mal++; console.log(`  ✗ ${n}`); } };
const igual = (a, b, n) => ok(JSON.stringify(a) === JSON.stringify(b), JSON.stringify(a) === JSON.stringify(b) ? n : `${n} (vino ${JSON.stringify(a)}, se esperaba ${JSON.stringify(b)})`);

const uid = 'usuario-a', P = (k) => `${k}__${uid}`, J = JSON.stringify;
const F = (ls, claves = []) => S.foto({ ls, claves, uid });
const Q = (quitados, foto, ls, extra = {}) => S.nuevosQuitados({ quitados, foto, ahora: F(ls, extra.claves), idbPerdida: extra.idbPerdida });
const copiaDe = (ls, idb = {}) => ({ _format: 'spotify-tools-data', _version: 3, spotifyUserId: uid, _censo: {}, navegador: { idb, localStorage: ls } });

console.log('· la foto');
{
  const f = F({ [P('discover_ocultos')]: '["a","b"]', [P('billboard_playlists_v1')]: '{"x":"1"}', [P('discover_ocultos_uris')]: '{"a":"u"}', [P('genre_sort_mode')]: 'plays', [P('ocultos_incidencias_v1')]: '[]', 'discover_ocultos__usuario-b': '["de otro"]', sp_access_token: 'x', spc_algo: 'x' }, [`local_${uid}_history_days`, 'local_usuario-b_history_days', 'mapa_area_v1_x']);
  igual([f.listas, f.ls, f.idb], [{ discover_ocultos: ['a', 'b'], billboard_playlists_v1: ['x'] }, ['genre_sort_mode'], [`local_${uid}_history_days`]], 'elementos, claves de mapa, presencia; sin uris, registros, secretos, cachés ni lo de otra cuenta');
  igual(F({ discover_ocultos: '["pelada"]', [P('discover_ocultos')]: '["prefijada"]' }).listas, F({ [P('discover_ocultos')]: '["prefijada"]', discover_ocultos: '["pelada"]' }).listas, 'pelada y prefijada son la misma, en cualquier orden');
  igual(F({ discover_ocultos: '["pelada"]', [P('discover_ocultos')]: '["prefijada"]' }).listas.discover_ocultos, ['prefijada'], 'y manda la prefijada');
}

console.log('· lo quitado');
{
  const k = P('discover_ocultos'), f = F({ [k]: '["a","b","c"]' });
  const q = Q(null, f, { [k]: '["a","c"]' });
  igual(q.listas, { discover_ocultos: ['b'] }, 'uno quitado');
  igual(Q(null, f, {}).listas, { discover_ocultos: ['a', 'b', 'c'] }, 'la lista que falta entera cuenta como vaciada');
  igual(Q(q, F({ [k]: '["a","c"]' }), { [k]: '["a","c","b"]' }).listas, {}, 'reponerlo lo saca de lo quitado');
  igual(Q(q, F({ [k]: '["a","c"]' }), { [k]: '["a"]' }).listas, { discover_ocultos: ['b', 'c'] }, 'lo de antes y lo nuevo se suman');
  igual([Q(null, f, { [k]: 'roto{' }).listas, Q(q, f, { [k]: '{"a":1}' }).listas], [{}, { discover_ocultos: ['b'] }], 'una lista ilegible no dice nada: ni quita ni agrega');
  igual(S.fotoParaGuardar(F({ [k]: 'roto{' }), f).listas, f.listas, 'y su foto sigue siendo la de antes');
  igual(Q(null, F({ [P('listened_dupes_dismissed')]: '[1,"1"]' }), { [P('listened_dupes_dismissed')]: '["1"]' }).listas, { listened_dupes_dismissed: [1] }, 'el número 1 y la cadena «1» no son lo mismo');
  igual(Q(null, F({ [P('billboard_playlists_v1')]: '{"x":"1","y":"2"}' }), { [P('billboard_playlists_v1')]: '{"y":"3"}' }).listas, { billboard_playlists_v1: ['x'] }, 'de un mapa, la clave');
  igual(Q(null, F({ [P('genre_sort_mode')]: 'x' }), {}).ls, ['genre_sort_mode'], 'una preferencia que ya no está');
  const h = F({}, [`local_${uid}_history_days`]);
  igual([Q(null, h, {}).idb.length, Q(null, h, {}, { idbPerdida: true }).idb.length], [1, 0], 'el historial que falta se quitó; si IndexedDB se vació, se perdió');
}

console.log('· la copia sin lo quitado');
{
  const ls = { [P('discover_ocultos')]: '["a","b"]', discover_ocultos: '["b"]', [P('discover_ocultos_uris')]: '{"a":"1","b":"2"}', [P('billboard_playlists_v1')]: '{"x":"1","y":"2"}', [P('genre_sort_mode')]: 'plays' };
  const copia = copiaDe(ls, { [`local_${uid}_history_days`]: 1, mapa_area_v1_x: 2 }), antes = J(copia);
  const { copia: c, n } = S.sinLoQuitado(copia, { listas: { discover_ocultos: ['b'], billboard_playlists_v1: ['x'] }, ls: ['genre_sort_mode'], idb: [`local_${uid}_history_days`] });
  igual(c.navegador, { idb: { mapa_area_v1_x: 2 }, localStorage: { [P('discover_ocultos')]: '["a"]', [P('discover_ocultos_uris')]: '{"a":"1"}', [P('billboard_playlists_v1')]: '{"y":"2"}' } }, 'pelada y prefijada, uris, mapa, preferencia e historial');
  igual([n, J(copia) === antes], [4, true], 'cuenta 4 cosas y no toca la copia que recibe');
  ok(S.sinLoQuitado(copia, null).copia === copia && S.sinLoQuitado(copia, { listas: { discover_ocultos: ['no está'] }, ls: [], idb: [] }).copia === copia, 'sin nada que sacar, la misma');
  igual([S.tienePropio(F({ [P('discover_ocultos')]: '["a"]' }), F(ls)), S.tienePropio(F({ [P('discover_ocultos')]: '["z"]' }), F(ls)), S.tienePropio(F({ [P('discover_ocultos')]: 'roto{' }), F(ls)), S.tienePropio(F({ [P('genre_sort_mode')]: 'x' }), F({}))], [false, true, true, false], 'tienePropio: las listas de clase 1 y 3; una ilegible, sí; una preferencia, no');
}

console.log('· los colores se unen');
{
  const K = 'mosaico_colores_v1', px = (n) => Array(27).fill(n);
  const base = (hosts, filas, extra = {}) => ({ value: { formato: 1, hosts, ids: filas.map((f) => f[0]), host: Uint8Array.from(filas.map((f) => f[1])), datos: Uint8Array.from(filas.flatMap((f) => px(f[2]))), fallidas: {}, rarasUrl: {}, ...extra }, storedAt: 5, expiry: null });
  const plan = (mia, suya) => planDeImport({ copia: JSON.parse(serializar(copiaDe({}, { [K]: suya }))), idb: { [K]: mia }, ls: { fonoteca_last_user_id: uid }, uid });
  const mia = base(['h1', 'h2'], [['a', 0, 1], ['b', 1, 2]], { fallidas: { c: 'HTTP 500' }, bytes: 9 });
  const p = plan(mia, base(['h3', 'h2', 'h1'], [['b', 0, 99], ['c', 1, 3], ['d', 0, 4], ['e', 2, 5]], { rarasUrl: { d: 'https://ejemplo.invalid/d' } }));
  const v = p.idb[0]?.[1].value;
  igual(v?.ids, ['a', 'b', 'c', 'd', 'e'], 'por id, primero la tuya');
  igual(v?.ids.map((_, i) => v.hosts[v.host[i]]), ['h1', 'h2', 'h2', 'h3', 'h1'], '🔴 el servidor de cada una, traducido');
  igual(v?.ids.map((_, i) => v.datos[i * 27 + 26]), [1, 2, 3, 4, 5], 'los colores de cada una; en la repetida, los tuyos');
  igual([v?.rarasUrl, v?.fallidas, v?.bytes, p.resumen.claves.unen.length], [{ d: 'https://ejemplo.invalid/d' }, {}, 9, 1], 'la url rara viaja, y la que acá falló ya no figura como fallida');
  igual(plan(mia, base(['h1'], [['a', 0, 7]])).idb, [], 'si no trae ninguna nueva, no se escribe');
  for (const [que, rota] of [['sin formato', { formato: undefined }], ['otro formato', { formato: 2 }], ['largos que no cuadran', { datos: new Uint8Array(5) }], ['un índice sin servidor', { hosts: [] }]]) {
    igual([plan(mia, base(['h1'], [['z', 0, 7]], rota)).idb, plan(base(['h1'], [['z', 0, 7]], rota), mia).idb], [[], []], `${que}, de cualquier lado: queda la tuya`);
  }
}
console.log(`\n${bien} asserts OK · ${mal} fallaron`);
process.exit(mal ? 1 : 0);
