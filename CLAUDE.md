# spotify-web: lo que hay que saber siempre

App web (HTML, CSS y JS sin frameworks) para administrar la biblioteca de Spotify de Ian. Este archivo se carga solo en cada
sesión: tiene las reglas y el índice. **El detalle de todo (cada tanda, lo medido, el porqué) está en `HISTORIAL.md`.**

## Cómo se usa HISTORIAL.md

- **«CLAUDE.md, «tal título»» significa `HISTORIAL.md`, con ese mismo título.** Vale para los encargos y para los comentarios del
  código escritos antes de la tanda 165: las secciones se mudaron enteras, sin cambiar una letra.
- No lo leas entero (pasa de 7.500 líneas). Buscá el título con `grep -n '^##.*palabra' HISTORIAL.md` y leé solo esa parte con
  `sed -n 'A,Bp' HISTORIAL.md`, hasta el título siguiente. Si no aparece como título, es una frase de adentro: `grep -n 'palabra'`.
- **Antes de tocar una vista o un módulo, buscá su nombre ahí** (`grep -n 'lazy-img' HISTORIAL.md`): casi todo tiene un porqué escrito.
- **Una tanda nueva escribe su sección en `HISTORIAL.md`, arriba de todo** (debajo del título), aunque el encargo diga
  «CLAUDE.md». Las tablas «💰 Cuánto cuesta» y «🤝 Qué anda sin los datos de Ian» también viven ahí. Acá se toca solo si cambia
  una regla o hace falta una línea del índice, y nunca pasa de 200 líneas (`tests/claude-corto.test.mjs`).
- Si este archivo y `HISTORIAL.md` se contradicen, gana la sección más nueva de `HISTORIAL.md`; corregí acá y decilo.

## Lo que no se hace nunca

- ⛔ **El repo es PÚBLICO.** `git add` con los archivos nombrados uno por uno. Nunca `git add -A`, `git add .`, `git add docs/` ni
  `npm run deploy` (desactivado a propósito).
- Nada personal: ni el export (`my_spotify_data/`), ni volcados, ni tokens, ni la dirección del Worker, ni `worker/wrangler.jsonc`.
  El detalle de escucha por día es privado: no se hornea ni se publica (`src/data/history-days.json` no existe, a propósito).
- No se borra la IndexedDB de Ian. No se lee su token, su caché ni su Chrome. Las pruebas no le piden nada a la Spotify real.
- `src/data/listening-history.json` no se toca: no se puede volver a generar.
- Hornear (`gen-stats.py`) exige la lista privada de artistas excluidos; ni un nombre de ella en este repo («Los artistas excluidos»).
- El Worker de la nube es el único respaldo de Ian: ni peticiones, ni `wrangler`, ni desplegar, salvo que el encargo lo pida.

## Dónde está cada cosa

- `src/`: el código. `src/js/app.js` (arranque, menú, rutas), `router.js`, `api.js` (toda la Spotify), `features/` (una vista por
  archivo), `util/` (reglas puras), `ui/` (piezas compartidas), `history-keys.js` (versiones de los datos), `css/`, `data/` (horneado).
- `docs/`: lo que sirve GitHub Pages. **Lo genera `build.sh` desde `src/`: no se edita a mano.**
- `tests/*.test.mjs`: suites de Node. `tests/banco/`: la app entera en Chrome contra una Spotify simulada. `scripts/`: herramientas.
- `worker/`: la copia en la nube (Cloudflare). No va a `docs/`.
- `fonoteca-migracion` (otro repo, privado): encargos, informes, `PENDIENTES.md`, `CONTEXTO-TECNICO.md`.

## Probar y publicar

- `npm test` (todas las suites) · `npm run banco -- <nombre>` (un banco) · `npm run prepush` (todo; solo lectura).
- Todo eso va dentro de `bwrap … --unshare-net`, con el export tapado; la línea entera está en cada encargo.
- **El test nuevo tiene que dar rojo contra el código de antes.** Lo que no se midió se escribe «no medido», nunca «0». Con 0 fallas
  en N corridas, la tasa puede ser hasta 3/N.
- Para publicar, en este orden: `npm run subir-version` → `bash build.sh` → `npm test` → `git add` archivo por archivo →
  `npm run prepush` → commit → push a `main`.
- **Cada despliegue lleva su propio `?v=`**, aunque el arreglo sea de dos líneas. Un cambio que no toca `src/` no sube versión.
- Que `curl` traiga la versión nueva prueba que Pages publicó, no lo que corre un navegador: `index.html` queda hasta 10 min en caché.
- Varios tests fijan el `sha256` de hojas, módulos o funciones. Si uno se pone rojo, no lo actualices sin entender por qué cambió:
  dejá un comentario con el número de la tanda.

## Reglas del código

- **La misma regla no se escribe dos veces.** Antes de escribir una comparación, un formateador o un cruce, buscá el que ya está y
  importalo: `util/album-resolver.js`, `util/likes-de-la-obra.js`, `util/registro-escuchados.js`, `util/fecha.js`,
  `util/track-match.js`, `util/release-size.js`, `util/borrado-verificado.js`.
- **Un `catch` no puede disfrazar un fallo de resultado** («no hay», «0», «hecho»). Se dice que falló, con el error crudo en
  `console.warn`. Un fracaso no se guarda en caché ni se memoiza.
- 🔴 **Solo `invalid_grant` (o no tener refresh token) cierra la sesión.** Un fallo pasajero (`e.pasajero`) nunca borra los tokens; un 401 o un 403 nunca
  se tapa con la identidad guardada (`util/sesion-confirmada.js`).
- **Después de cada `await`, y antes de tocar el DOM, preguntá si la ruta sigue vigente** (`vigilarRuta()` de `util/vigencia-ruta.js`).
- **Abrir una vista no gasta cuota ni escribe en la cuenta.** Lo caro va detrás de un botón que dice lo que cuesta. Si cambia lo que
  pide una vista, se actualiza su fila en «💰 Cuánto cuesta».
- **Fechas del historial**: el día que dice el dato, con `fmtDia()`; nunca se pasa a hora local (salvo `#lluvia`, que tiene su archivo).
  Las **horas** del mapa de calor y de la ficha de artista sí se muestran en hora argentina, con `util/hora-local.js`; las fechas, no.
- **Last.fm no da datos gratis desde el 1/12/2026**: nada nuevo se apoya en él. Lo de Deezer va por `api/deezer.js` y no se guarda en disco.
- **Los géneros nuevos salen de MusicBrainz** por `util/generos-mb.js`, con el candado de `#mapa`; un vacío no pisa etiquetas guardadas.
- **Borrar me gusta** va siempre por `util/borrado-verificado.js`, con su `guarda` explícita.
- **Sacar álbumes guardados** va siempre por `util/limpiar-biblioteca.js`, con su registro antes.
- **Me gusta en caché**: quien los lee o escribe mira `hayLikesDeOtro()` y `epocaDeLikes()`. `source === 'empty'` es «no están
  cargados», no «cero me gusta».
- **Un me gusta sin álbum no se mete en la caché**: con solo el id, `anadirLikePorId()` relee la entrada entera; si no aparece, no se inventa.
- **Claves de `localStorage` o IndexedDB nuevas**: van con `prefKey()` si son de la cuenta, y **siempre** en el `CENSO` de
  `util/copia-completa.js` (si no, la copia no las lleva). Si «Limpiar caché» no se las puede llevar, en `util/limpiar-cache.js`.
- 🔴 **Toda escritura de la base de la nube conserva `foto` y `quitados`** (`escribirBase()` de `api/nube-auto.js`): sin eso, lo quitado vuelve.
- **El detalle por día es lo único que un import reemplaza**: gana el `generated_at` más nuevo, en `planDeImport()`.
- **Si cambia la forma de un dato horneado**: subí su versión en `gen-stats.py`, `history-processor.js` y `history-keys.js` a la vez, con
  su `OWNER_PREV_KEYS` vacía. `songKey` está copiada en Python: si tocás una, tocá la otra.
- **Ocultos**: uno que no se puede sincronizar nunca se descarta. «No pude preguntar» no es «no existe»: ante la duda, no crear playlists.
- **Una clase de CSS es de un solo módulo.** `components.css` carga antes que `main.css`: a igual especificidad gana `main.css`, y una
  regla nueva en `components.css` que tenga que ganarle lleva dos clases. El `@media` va después de la regla general.
- **Colores**: textos secundarios en `--color-text-secondary`; nunca blanco sobre el acento (el elegido lleva anillo). Contraste de al
  menos 4,5 en los cuatro presets, componiendo la transparencia del fondo.
- **Animaciones**: las decide `animationsEnabled()`, no la media query (Ian tiene el movimiento reducido en el sistema).
- **Textos de la app**: castellano de España, de «tú», «solo» sin tilde. Números con `toLocaleString('es-ES')`. Los comentarios del
  código, en rioplatense.
- No se diseña para celular: alcanza con que a 390 px no desborde.

## La API de Spotify (cambió en febrero de 2026: no te fíes de la memoria)

- Items de playlist: `/playlists/{id}/items` (no `/tracks`), y la respuesta trae `items[].item`. Para borrar, el cuerpo es
  `{ items: [{ uri }] }`. Las playlists ajenas dan 403 al leer sus items: filtrá por dueño antes (`getOwnPlaylists()`).
- Guardar, quitar y preguntar (pistas, álbumes y artistas): `/me/library` y `/me/library/contains`, con `?uris=` en la dirección,
  **de a 40 como mucho**. `GET /me/tracks` y `GET /me/albums` quedaron solo para leer.
- Crear playlist: `POST /me/playlists`. Sale siempre pública y no se puede borrar por la API.
- `/artists/{id}/albums`: `limit` 10 como mucho, y corta tras unas 100 peticiones. `/search` corta tras unas 700 y esa cuota **la
  comparte toda la app**. Son medidas, no límites publicados.
- Dan 403: `/tracks`, audio features, recomendaciones, artistas parecidos, top tracks de un artista, varios álbumes o artistas juntos.
  No vienen más: `preview_url` y `popularity`.
- El `snapshot_id` va atrasado después de una escritura propia, sin cota conocida: usá el que devolvió el POST.

## Índice por tema

Cada nombre es un pedazo del título en `HISTORIAL.md`; no están todos (para el resto, el `grep` de arriba).

- **API y cuotas**: Decisiones de API · Cuánto cuesta abrir cada vista · La cuota a la vista · Crear playlists privadas · Scopes usados · Client ID · Redirect URIs
- **Rutas y errores**: Un corte de Spotify no te echa · Las tres vistas que faltaban de la vigencia de ruta · El router también pregunta por la vigencia · Dos `catch` que decían «hecho» · El candado dice cuando falló la lectura · El owner también lo ve · Barrido de vistas vivas
- **Historial y horneado**: Zona horaria · `stats.totals` NO trae · La primera escucha sale del pipeline · El export nuevo · Tapas: `gen-stats.py` NO las hornea · La definición de salto · La importación «solo el detalle»
- **Me gusta**: Los me gusta del usuario anterior · Tus me gusta de otra edición · El aviso «no tengo tus me gusta cargados» · Repaso de me gusta · Las CINCO vistas que borran me gusta
- **Ocultos y claves**: Los ocultos: la uri va GUARDADA · `findPlaylist()` · La clave de descubrir · Ocultar un ARTISTA · Claves de preferencia por usuario
- **Copias**: La copia completa · Importar todo · La copia en la nube · La nube se guarda sola · La nube trae sola lo que falta · El detalle por día entre navegadores
- **Descubrir**: Géneros desde MusicBrainz y Rabbit hole · Similares y recomendaciones sin Last.fm · Los filtros de descubrir comparaban · Ninguna apertura de vista gasta cuota · La vista pinta lo guardado · «Guardar» en la barra de selección · Seguir artistas · Playlists por estilo · Billboard por época
- **Álbumes y W-Three**: Un solo resolutor de id de álbum · «Por escuchar» en `#listened` · «Por escuchar» a pantalla completa · Limpiar biblioteca · Tamaño de la playlist «w three» · Añadir a me gusta desde el modal de W-Three
- **Reproductor**: El reproductor de previews · Pasar al preview siguiente · Adelantar dentro del preview · El ⏸ de las tarjetas pausa · El embed de previews
- **Vistas del historial**: El horario de cada artista · Tu década · `#calendario`: el detalle por día · `#lluvia`: cuando llueve · `#mapa`: tus países · `#generos`: buscar los géneros · `#mapa-artistas`: el mapa de artistas · `#puertas`: puertas de entrada · `#menos-salteas` · «Siempre» en `#wrapped` · La postal del año
- **Aspecto**: Paleta de colores · `--color-text-muted` pasa AA · Las reglas de `@media` que nadie aplicaba · El checkbox genérico · Animaciones de entrada al scrollear · El tope de `lazy-img` · El pill y las tarjetas
- **Compartir la app**: Qué anda sin los datos de Ian · Dos candados distintos
- **Textos y deploy**: Copy de la interfaz · NUNCA `git add -A` · La red en las pruebas · Cada despliegue, su propio `?v=`
