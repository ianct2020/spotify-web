// Doble de TODO lo que `features/recommendations.js` importa y no se prueba en
// `tests/recs-estilo.test.mjs` (v=369, tanda 132). Todo INVENTADO: ni red, ni Spotify, ni Last.fm.
// El estado va en `globalThis.__T132` (lo arma el test). `spotifyFetch` anota CADA llamada con
// sus argumentos tal cual (cuántos y cuáles) y contesta con `__T132.spotify(url, opciones)`.
// Exporta la UNIÓN de lo que importa `recommendations.js` en ce8098a y en v=369: así el mismo test
// carga las dos versiones.
const s = () => globalThis.__T132;

export async function spotifyFetch(...args) {
  s().llamadas.push(args);
  return s().spotify(...args);
}
// Tanda 141 (sumado, sin cambiar lo de antes): si el test pone `__T132.escrituras = []`, las dos escrituras
// se anotan ahí en vez de tirar. Sin `escrituras`, tiran como siempre.
export const createPlaylist = async (...args) => {
  if (!s().escrituras) throw Error('doble t132: escritura prohibida');
  s().escrituras.push(['createPlaylist', ...args]);
  return { id: 'playlistinventadat141' };
};
export const addTracksToPlaylist = async (...args) => {
  if (!s().escrituras) throw Error('doble t132: escritura prohibida');
  s().escrituras.push(['addTracksToPlaylist', ...args]);
  return { snapshot_id: 'snapshot-inventado-t141' };
};
export const invalidatePlaylistsCache = () => {};
export const getAllLikedTracks = async () => s().likes;
export const getCurrentUserId = async () => 'uid-inventado-t132';

export const hasKey = () => true, setKey = () => {}, getKey = () => 'clave-inventada-t132';
export const hasUsername = () => true, getUsername = () => 'usuario-inventado-t132', setUsername = () => {};
// T167 (v=399): los más escuchados salen de `getMyTop` (Spotify) y los parecidos y los temas, de `api/deezer.js`, que
// el loader también manda acá. `getUserTopArtists` queda para cargar el código de antes con los MISMOS artistas.
// `__T132.top` es la lista (o una función que tira); `__T132.similares` puede ser una función por artista.
const top = async () => { const t = s()?.top; return typeof t === 'function' ? t() : t ?? [{ name: 'Fuente Inventada', playcount: 10 }]; };
export const getUserTopArtists = top, getMyTop = async (...args) => { s().pedidosTop?.push(args); return top(); };
export const TEXTO_PRO = 'frase-pro-inventada', TEXTO_DEEZER_NO_CONTESTA = 'Deezer no ha contestado. Vuelve a intentarlo.';
// Tanda 143 (sumado): `__T132.similares`, si está, es la lista; si no, la de siempre.
export const getSimilarArtists = async (n) => { const x = s()?.similares; return typeof x === 'function' ? x(n) : x ?? [{ name: 'Recomendado Inventado', match: 1, id: 1, puesto: 1 }]; };
export const getArtistTopTracks = async (nombre, limite, id) => s().topTracks(nombre, limite, id);
// Tanda 143 (sumado, sin cambiar lo de antes): si el test pone `__T132.lastfm = { pedir, registro, guardar }`, las
// cuatro de abajo van ahí (el Last.fm y el almacén de mentira de `tests/recs-estilo-candado.test.mjs`). Sin
// `lastfm`, hacen lo de siempre.
const lf = () => s()?.lastfm;
export const pedirLastfmCrudo = async (url) => { if (lf()) return lf().pedir(url); throw Error('doble t132: red prohibida'); };
export const cargarEtiquetas = async () => {}, registroEtiquetas = (n) => (lf() ? lf().registro(n) : null);
export const adoptarEtiquetas = (f) => lf()?.adoptar?.(f);   // T168 (v=400)
export const setCachedTags = async (...args) => (lf() ? lf().guardar(...args) : true);

export const showProgress = () => {}, hideProgress = () => {}, promptPlaylistName = async () => s().nombrePlaylist ?? null;
export const escapeHtml = (x) => String(x), pageHeader = () => '';
export const showToast = () => {}, getPreview = async () => null;
export const togglePreview = () => {}, playingKey = () => '', isPlayingAudio = () => false;
export const paintPlayingCard = () => {}, openTrackCard = () => {}, openAlbumCard = () => {};
export const vigilarRuta = () => ({ vigente: () => true });
export const recuperarUriDeArtistaKey = async () => null;
export const artistasOcultos = { size: 0, ready: () => new Promise(() => {}) };
export const alternarArtistaOculto = async () => false, artistaEstaOculto = () => false;
export const iconoPlay = () => '', iconoPausa = () => '', iconoFicha = () => '';
export const iconoDisco = () => '', iconoOjo = () => '', iconoOjoTachado = () => '';
export const pedirYCachear = async () => null, CUALQUIER_RESPUESTA = () => true;
// T168 (v=400): `#rabbit` lee el historial (`__T132.historial`, con la forma de `loadArtistTracks`).
export const loadArtistTracks = async () => s()?.historial ?? null, isOwner = async () => false, ownerLockedMessage = () => 'candado inventado';
