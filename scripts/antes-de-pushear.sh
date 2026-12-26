#!/usr/bin/env bash
# Lo que hay que correr ANTES de pushear un despliegue.  →  npm run prepush
#
# No es un hook instalado: no toca .git/hooks ni ninguna configuración. Si
# alguna vez se quiere como hook, alcanza con llamar a este archivo desde uno.
# Es de SOLO LECTURA: no modifica docs/ ni hace commit/add/push de nada.
#
# Corre TODAS las comprobaciones aunque alguna falle, para que se vea el cuadro
# entero de una vez, y sale con 1 si falló alguna.
#
#   1. node --check sobre todo src/ (la sintaxis, sin ejecutar nada)
#   2. npm test (todas las suites) y los bancos que se autocomprueban
#   3. docs/ está al día: un build de src/ en un directorio temporal da EXACTAMENTE
#      lo que hay en docs/ (el olvido más fácil: editar src/ y no correr build.sh)
#   4. el mismo ?v= en index.html (src y docs), en docs/callback.html y en el
#      nombre de la caché de docs/sw.js; y (4b) que NINGÚN recurso de src/ haya
#      quedado atrás del ?v= de app.js — no solo el de app.js, que es lo único
#      que se vigilaba hasta v=286
#   5. nada personal en lo que se va a subir: ni en el staging ni en los commits
#      que todavía no están en el remoto, comparado contra las reglas del
#      .gitignore (el repo es PÚBLICO; el 28/07/2026 se filtraron datos)
#      (5b es un AVISO, no un fallo: los archivos sin seguimiento que el .gitignore
#      no tapa, para que un volcado con otro nombre se vea antes de un `git add`)
set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$RAIZ"

FALLOS=0
ok()   { echo "  ✓ $1"; }
mal()  { echo "  ✗ $1"; FALLOS=$((FALLOS + 1)); }
# Un aviso se ve pero NO suma a FALLOS: un fallo bloquearía todo push mientras haya
# cualquier borrador en el árbol de trabajo.
aviso() { echo "  ! $1"; }

echo "1. node --check sobre src/"
MALOS=$(find src \( -name '*.js' -o -name '*.mjs' \) -print0 \
  | xargs -0 -n1 node --check 2>&1 \
  | grep -vE 'MODULE_TYPELESS|Reparsing as ES module|To eliminate this warning|trace-warnings' || true)
N=$(find src \( -name '*.js' -o -name '*.mjs' \) | wc -l)
if [ -z "$MALOS" ]; then ok "$N archivos parsean"; else mal "errores de sintaxis:"; echo "$MALOS" | sed 's/^/      /'; fi

echo "2. npm test"
if npm test --silent 2>&1 | tail -4 | sed 's/^/      /'; [ "${PIPESTATUS[0]}" -eq 0 ]; then ok "todas las suites"; else mal "hay suites que fallan (correr npm test para el detalle)"; fi

# Los bancos que se autocomprueban. `novedades` y `escrituras` entraron en v=275
# (la vista REAL contra una Spotify simulada: tests/banco/simulado.mjs).
# `mosaico` y `toasts` entraron en v=273:
# estaban en rojo desde antes del 04/10 y justamente por no estar acá nadie los
# miraba, igual que le había pasado a `barra` entre v=241 y v=261.
echo "2b. bancos (barra · pausa-search · toasts · mosaico · novedades · escrituras · ocultar-artista ×3 · covers-orden · calendario · import-guarda · ocultos-cache · mapa · puertas · cuota · letras · generos-cache · generos-escaneo · generos · mapa-artistas · versiones-deluxe · router-teardown · guard-ruta-vieja · postal · copia-completa · copia-importar · menos-salteas · rehacer-me-gusta · debug-ocultos-ancho · lluvia · siempre-y-play · listened-biblioteca · tamano-fijo · lluvia-dia · recs-estilo · likes-de-la-obra · preview-siguiente · preview-adelantar · ficha-y-teclas · skips-pill · preview-pill-fallo · wthree-me-gusta · repaso-likes · billboard · decadas · horario · limpiar-biblioteca · sin-lastfm · rabbit · nube · otra-persona)"
# Los dos de `ocultar-artista` entraron en v=276: las TRES vistas que ocultan
# artistas, reales, contra una Spotify simulada. Es el único sitio donde se puede
# probar ocultar sin escribir en la cuenta de Ian, y el de `-disco` es el que
# vigila que el control no rompa la barra de #discover-artists a dos filas (que a
# 1.356 px la rompía). Van separados porque juntos no se estabilizaban: ver el
# comentario de PRESUPUESTO en scripts/correr-banco.mjs.
# `ocultar-artista-novedades` entró en v=278: la quinta vista, #new-releases, y que
# comparte el almacén con #discover-artists en las dos direcciones.
# `covers-orden` entró en v=278: el orden por fecha de #covers, con los sin fecha al final.
# `calendario` entró en v=289: las puertas 3 y 4 de la vista nueva — que abrirla no haga
# ninguna lectura que no sea `GET /me`, y que la playlist de un día cueste EXACTAMENTE
# 1 + ceil(N/100) POST (2 con 30 temas, 3 con 150). Es el único sitio donde se puede probar
# el botón de playlist sin crear una playlist real en la cuenta de Ian — y no se pueden
# borrar por API.
# `import-guarda` entró en v=298: la guarda del import completo, en la app ENTERA. Con
# `/me` = owner las cuatro puertas al import completo dan la explicación (0 `input[type=file]`,
# sin «Borrarlo», y el panel de #calendario sin «Importar mi historial entero»); con un id de
# prueba, el selector de siempre; con `/me` caído, el cartel de identidad. Y al final, 0 claves
# `local_<owner>_history_*` que no sean `days` en la IndexedDB del perfil temporal.
# `ocultos-cache` entró en v=299: #discover-artists y #new-releases en la app ENTERA, contra
# una Spotify simulada con 900 + 12 ocultos y snapshot-contador. En caliente, 0 páginas de
# `/items` de las dos playlists de ocultos; en frío, las de siempre; si la otra compu cambia
# la playlist, se baja entera; 0 escrituras.
# `mapa` entró en v=304: #mapa en la app ENTERA contra un MusicBrainz simulado (nada sale a la red):
# abrir no escanea, el primer país sale con el primer artista, los 503 no se guardan, retomar no repite
# nada, salir para el escaneo, una sola pestaña escanea y «Limpiar caché» conserva lo buscado.
# `puertas` entró en v=308: #puertas en la app ENTERA con historiales inventados: abrir = 1 `/me` y nada
# más, las filas = la cuenta a mano en el orden de `universo()`, «Mostrar 100 más» con 150, el amigo con
# su v3 / con uno sin el tema de entrada / sin datos, y salir a mitad de la carga sin escribir en el DOM.
# `cuota` entró en v=310: el pie del menú enseña lo gastado de las dos cuotas de Spotify, en la app ENTERA
# contra la Spotify simulada: N búsquedas → N; un 429 de `/search` → el 429 y la pausa; una búsqueda durante la
# pausa no sube «peticiones» (sale como cortada); lo mismo con `/artists/{id}/albums`; las dos no se mezclan.
# `letras` entró en v=311: el botón «Letra» de la ficha de canción, en la app ENTERA contra la Spotify simulada y
# un lrclib SIMULADO (nada sale a lrclib.net): abrir la ficha no pide nada; tocar «Letra», 1 petición y 0 la segunda
# vez; el 404 se guarda; el 503 reintenta una vez y no guarda nada; otro artista no se muestra; el aviso de duración;
# cerrar con la respuesta en vuelo no escribe en el DOM; y el modal con 60 renglones entra a 1366×768 y a 390×844.
# (v=312 suma a `letras` la ficha del DUEÑO y la cabecera a 390 px.)
# `generos-cache` entró en v=312: las etiquetas de género en IndexedDB, por usuario y sin caducidad, en la app ENTERA
# contra la Spotify simulada y Last.fm, MusicBrainz y stats.fm SIMULADOS: abrir #genre con el blob viejo no pide nada a
# los terceros y migra también lo de hace 40 días; «Limpiar caché» lo conserva; recargar sin el blob da lo mismo; abrir
# cuesta 2 `/me` (el del arranque y el de la vista) y nada más.
# `generos-escaneo` entró en v=313: #generos en la app ENTERA contra la Spotify simulada y un Last.fm SIMULADO (nada sale a
# la red): abrir no pide nada a Last.fm y cuesta 1 `/me`; «Seguir» pide exactamente los que faltan; con 29 y 503 termina
# igual sin guardar ningún fallo; recargar a mitad no repite nada; salir para; dos pestañas no buscan a la vez; «Limpiar
# caché» conserva las etiquetas y borra el ritmo; con la IndexedDB rota lo dice y no ofrece buscar; a 390 px no desborda.
# `generos` entró en v=314: los géneros de #generos en la app ENTERA, con un historial y etiquetas INVENTADOS y un Last.fm
# SIMULADO: sin géneros, una línea y ninguna lista; abrir = 1 `/me` y 0 a Last.fm; desplegar, «Ver todos» y «Mostrar 100
# más» = 0 peticiones; el top 10 y la lista entera = la cuenta a mano (sin repartir minutos, sinónimos juntos, el
# autocorrect a otro artista afuera); las cinco filas; a 1366 y a 390 nada desborda; buscando, el género abierto sigue.
# `mapa-artistas` entró en v=315: #mapa-artistas en la app ENTERA con un grafo INVENTADO de 2.302 artistas y ~60.000 pares
# (la densidad medida en la tanda 63): abrir = 1 `/me` y 0 de lo demás; sin elegido 0 líneas por frame y con uno exactamente
# su grado (visto fallar con una copia que dibuja todas); tocar elige y el fondo suelta; arrastrar, la rueda, buscar y
# «Mostrar 50 más» = 0 peticiones y quieto 0 frames (visto fallar con una copia que repinta en bucle); el amigo sin mapa,
# una línea; a 1366 y 390 nada desborda; salir a mitad, 0 escrituras y 0 frames.
# `versiones-deluxe` entró en v=323 (tanda 70): la propuesta de «solo cambia la edición del disco» de
# #versions, en la app ENTERA contra la Spotify simulada y me gusta INVENTADOS: abrir = 0 peticiones (las de
# v=322); «Analizar» = las mismas de v=322, con la propuesta SOLO en el grupo que pasa (no en el remaster, ni
# a 3 s, ni con empate de pistas, ni con un single, ni en el oculto) y nada tildado; «Aceptar propuesta»
# tilda una pista y ningún botón acepta más de un grupo; «Borrar sobrantes» lista la que se va y el ÚNICO
# DELETE lo recibe la Spotify simulada, verificado; a 1366×591 y 390×844 nada desborda. Visto fallar contra
# v=322 en B (y en C con `XQ="&omitir=B"`).
# `router-teardown` entró en v=324 (tanda 71): el teardown de la ruta vigente no lo pisa el de una vieja que
# termina tarde. La app ENTERA: #puertas con su `/me` retenida, #mapa buscando contra el MusicBrainz simulado
# con una petición en vuelo, #puertas termina, #home; la petición en vuelo se ABORTA y el candado de la
# búsqueda queda libre (contra v=323: 0 abortadas y el candado tomado; 0 peticiones nuevas en los dos, por la
# vigencia del bucle). Y A → B → A con #discover-artists (teardown de módulo): la lista del render nuevo sigue
# viva cuando la vieja termina (de conservación; visto fallar con una copia que corre también el del mismo hash).
# Rehecho en v=345 (tanda 99): con la promesa en vuelo de `getCurrentUserId()`, retener la `/me` trababa también a
# #mapa (y al #discover-artists nuevo). Ahora la `/me` se contesta siempre y se retiene lo que solo espera la vieja,
# después del uid: la primera carga del JSON del historial de artistas (INVENTADO, servido por el caso; cualquier otro
# `/data/*` da 404 y tiene que ser 0) y la primera `GET` del snapshot de una W-Three INVENTADA. Rojo contra el router
# sin el arreglo de v=324 (3 de 3: 0 abortadas, candado tomado); verde 10 de 10, 41.523-42.048 ms de reloj virtual.
# `guard-ruta-vieja` entró en v=325 (tanda 72): la pantalla de error de una ruta vieja no tapa la vigente. La
# app ENTERA: #records con su `/me` retenida, #home, la `/me` se suelta (con 500, y otra vez bien) y #records
# TIRA (su `getElementById` sin guarda de vigencia da null); a los 2 s, #main-content sigue con #home y sin
# `.crash-screen` (contra v=324: la tarjeta «Se rompió algo al cargar esta página» encima de #home). Y de
# conservación, #records con la `/me` caída SIN salir: pinta lo suyo y nadie le pinta un error encima.
# `postal` entró en v=326 (tanda 73): la postal del año de #wrapped, en la app ENTERA contra la Spotify simulada
# y un historial INVENTADO, con las tapas fabricadas en el banco (nada sale a la red): abrir no baja el módulo;
# apretar da UN PNG de 1080×1350 (decodificado) con 5 pedidos de tapa y 0 a Spotify y a cualquier CDN; una tapa
# 404 y otra de otro origen sin CORS → el PNG sale igual (no se mancha), esas casillas con ♪ y el aviso dice «2»;
# nada pasa de su caja; en los cuatro presets solo --color-text/--color-text-secondary y ≥ 4,5:1; dos clics = una
# descarga; salir mientras genera = 0 descargas y 0 escrituras; sin desborde a 1366×591 y 390×844; y si `toBlob`
# tira, sale sin tapas y lo dice. Visto en rojo contra v=325 en B a I (no hay botón).
# `copia-completa` entró en v=333 (tanda 78): «Exportar todo» del ⚙ de #dashboard, en la app ENTERA contra la Spotify
# simulada y un perfil SEMBRADO con una clave INVENTADA por fila del censo (`util/copia-completa.js`): el archivo trae
# exactamente las claves del censo que entran (ni otro usuario ni lo sin censar), ningún canario de la sesión, 0
# peticiones a cualquier host durante el export, el MISMO sha256 de IndexedDB y localStorage antes y después, y la
# madre lo lee con un JSON.parse sin cargar nada de src/ (trae `_leeme`). Diez corridas el 22/10: 787-1.005 ms de reloj
# virtual (10/10), corre con el defecto de 45 s. Rojo contra v=332 (no hay botón).
# Desde v=345 (tanda 98), el caso `otra-cuenta`: otra cuenta entra con los me gusta de la anterior en caché; la copia
# sale firmada con la NUEVA, con 0 me gusta y la marca puesta (contra v=344: firmada con la anterior y con sus 40).
# `copia-importar` entró en v=334 (tanda 79): «Importar todo» del ⚙ de #dashboard, en la app ENTERA contra la Spotify
# simulada, con perfiles SEMBRADOS con datos INVENTADOS (cada caso vacía el almacenamiento del origen del banco): A exporta
# y B, vacío y con el mismo uid, importa → el sha256 de cada clave que entra es el de A y 0 peticiones a cualquier host
# entre el clic y el final; C, con estado propio, abre #skips antes (0 POST), importa y cada clave cumple el invariante y
# el oráculo de las uniones; C2 (la carga siguiente) abre #skips y lo agregado sube a SU playlist simulada; D (otro uid),
# el modal sin «Importar» y el navegador igual; E (el owner), de local_<owner>_history_* solo days; F (un token, la key
# de Last.fm y una clave inventada en el archivo), ninguna se escribe y las tres se nombran; G («Cancelar»), el navegador
# igual. Rojo contra v=333 (no hay «Importar todo»). Corre con el defecto de 45 s.
# `menos-salteas` entró en la tanda 90: #menos-salteas en la app ENTERA con historiales INVENTADOS: abrir = 1 `/me` y
# nada más; la lista del owner = la cuenta a mano (el 30 % justo dentro, el grupo sin nombre en su sitio); «Mostrar 25
# más» con 60 temas, 0 peticiones; un amigo con su v5, uno con datos de antes («vuelve a importar»), uno con pocos
# («Todavía no hay temas que cumplan esto.») y uno sin datos (el cartel de #records); la ficha de canción; salir a mitad
# sin escribir; sin desborde a 1366×591 y 390×844. Cinco corridas el 27/10: 6.809-7.110 ms de reloj virtual (5/5), corre
# con el defecto de 45 s. Visto rojo con las dos cargas en paralelo (2 `/me`).
# `rehacer-me-gusta` entró en v=349 (tanda 106): «Rehacer me gusta desde Spotify» del ⚙ de #dashboard, en la app ENTERA contra
# la Spotify simulada con `/me/tracks` paginado y copias INVENTADAS (cada caso vacía el almacenamiento del origen): abrir = 0 a
# /me/tracks; «Cancelar», Escape y clic afuera = 0 y la copia igual; con {u1..u120} contra {u21..u150}, «tenía 20 … y le
# faltaban 30», la caché con las 130 y exactamente 3 peticiones; un 500 en la página 2 y «Detener carga» en la página 2 dejan
# el sha256 de la caché igual y pintan el error de loadData, no el modal; sin desborde a 1366×591 y 390×844. Rojo contra v=348
# (no hay ítem). Presupuesto de 60 s (ver scripts/correr-banco.mjs).
# `debug-ocultos-ancho` entró en v=352 (tanda 109): #debug → «Salud de los ocultos» en la app ENTERA como el owner simulado,
# con dos almacenes de ocultos INVENTADOS (uno «sin-clasificar», la etiqueta más larga, con 2234 · 1234 · 1000): a 360×800 y
# a 390×844 el contenedor de la tabla cumple scrollWidth <= clientWidth y la página no desborda; 0 escrituras, 0 rutas sin
# simular, ningún JSON del repo, 0 errores. Rojo contra v=351 (a 360, 311 > 304). Corre con el defecto de 45 s.
# `lluvia` entró en v=358 (tanda 117): #lluvia en la app ENTERA como el owner simulado, con el historial local y la lluvia
# INVENTADOS, servidos por el caso: abrir = 1 `/me` y 0 de lo demás; las tarjetas, la frase, la tabla y los diez más lluviosos
# = la cuenta a mano; los tríos de la lluvia y del historial caídos; el amigo; salir a mitad; sin desborde; el pie con sus
# dos enlaces y el contraste en los cuatro presets.
# `siempre-y-play` entró en v=360 (tanda 119): el chip «Siempre» de #wrapped y el ▶ por fila de la ficha de artista, en la app
# ENTERA como el owner simulado, con el historial INVENTADO e iTunes simulado: elegir «Siempre» = 0 peticiones y ni la tarjeta del
# año ni la apertura; el ▶ de la fila 2 suena, ⏸ en esa fila, `#ac-preview` en «▶ Preview», sin abrir la ficha de canción y 0 a
# Spotify; 5, 2 y 0 filas; sin desborde a 1366×591 y 390×844.
# `listened-biblioteca` entró en v=363 (tanda 122): el chip «Solo los de tu biblioteca» de #listened, en la app ENTERA con la Spotify simulada
# y datos INVENTADOS: abrir no pide /me/albums; apretar, 3 páginas y los 9 por id; búsqueda; 500, rechazo y 200 con HTML sin ningún «0»; salir
# a mitad; el contraste en los cuatro presets; sin desborde a 1366×591 y 390×844.
# `tamano-fijo` entró en v=367 (tanda 130): el pill del reproductor y las tarjetas `.sc-card`, en la app ENTERA con la Spotify
# simulada, previews simulados y datos INVENTADOS, a 1366×591 y 390×844, con las animaciones en «siempre» y en «nunca», y con la
# columna de la grilla en su mínimo de 360: el pill con el mismo ancho (360 a más de 768) con tres nombres y en los cuatro estados,
# y el mismo alto en los cuatro; el nombre largo con `mq-on` y `--mq-shift` («siempre») o quieto con `title` («nunca»); `#skips` y
# `#zeroplays` con todas las tarjetas del mismo alto, también después de la segunda tanda, y cada botón entero dentro; sin desborde;
# 0 peticiones a otro host mientras mide. Rojo contra v=366 (el ancho y el alto del pill, el alto de las tarjetas).
# `lluvia-dia` entró en v=368 (tanda 131): qué escuchaste un día de lluvia, en la app ENTERA como el owner simulado, con el
# historial local, la lluvia y el detalle por día INVENTADOS (el detalle, del acumulador REAL, sembrado en la IndexedDB): abrir =
# 1 `/me` y no lee el detalle; «Todos los días con lluvia» = la cuenta a mano, de a 25, con «Mostrar 25 más» a 0 peticiones; tocar
# un día = 0 peticiones y el panel del día LOCAL (no el UTC); 0 min, sin entrada, detalle viejo y sin detalle; salir con el detalle
# leyéndose; sin desborde a 1366×591 y 390×844; el contraste en los cuatro presets. Rojo contra v=367 (puerta B).
# `recs-estilo` entró en v=369 (tanda 132): playlists por estilo en #recs, en la app ENTERA con la Spotify simulada y un Last.fm
# SIMULADO (en la madre), con usuario, artistas, etiquetas y temas INVENTADOS: abrir = 0; «Agrupar por estilo» pide exactamente los
# no buscados, no guarda el 29 ni el 503, la tercera vez 0; los estilos y la línea de «sin estilo» = la cuenta a mano; «Armar la
# lista» = la cuenta a mano y nunca más que el tope; un 429 a mitad para todo; «Crear playlist» = 1 POST + los de items con las
# uris tildadas; salir a mitad = 0 peticiones y 0 escrituras al DOM; sin desborde a 1366×591 y 390×844; el contraste en los cuatro
# presets. Rojo contra v=368 (puerta B: no hay botón).
# `likes-de-la-obra` entró en v=371 (tanda 134): la ficha de álbum y la tarjeta de #listened cuentan tus me gusta con UNA regla, en
# la app ENTERA con la Spotify simulada y la caché de me gusta SEMBRADA (datos INVENTADOS: registrado un disco, likeadas 3 pistas de
# su «(Deluxe Edition)»): la tarjeta ♥ 3; la ficha «2 de 6», ♥ lleno en las dos de otra edición y la línea de debajo; abrir la ficha
# pide solo el tracklist; sin «añadir» en las de otra edición; un disco sin likes, «0 de 4» y ninguna línea; la línea en un renglón
# y sin desborde a 1366×591 y 390×844; su contraste en los cuatro presets. Rojo contra 970d486 (puerta A: no hay línea).
# `preview-siguiente` entró en v=373 (tanda 136): con la ficha de un álbum abierta y un preview suyo sonando, el handler de
# `nexttrack` que la app registró en `navigator.mediaSession`, un `keydown` `MediaTrackNext` y un `mouseup` + `auxclick` con el botón 4
# hacen sonar, en orden, la 2.ª, la 4.ª (salta la 3.ª, sin preview) y la 5.ª de un disco INVENTADO, en la app ENTERA con la Spotify y el
# iTunes simulados: el pill y el ⏸ en cada paso, 0 peticiones a Spotify, nada en la última, el botón 3 nunca prevenido, y con la ficha
# cerrada sin handler y el botón 4 libre. Rojo contra 2553389 (puerta A: no hay handler).
# `preview-adelantar` entró en v=374 (tanda 137): adelantar dentro de los 30 s del preview con la barra del pill, en la app ENTERA con
# la Spotify y el iTunes simulados y el `<audio>` doblado (duración 30, `currentTime` de lectura y escritura): clic al 50 % → 15; arrastre
# del 20 % al 70 % → 21, sin que `timeupdate` pise el arrastre; ← → ↑ ↓ Home de a 5 s sin que ninguna flecha llegue a `document`; en
# pausa sigue en pausa; el tope en 29,5 sin cerrar el pill; el pill 360 × 62 en los cuatro estados y la pista de ≥ 16 px; 0 peticiones;
# el contraste del foco en los cuatro presets. Rojo contra e1a10cb (puerta A: el clic no mueve nada).
# `ficha-y-teclas` entró en v=403 (tanda 169): la ficha de un álbum INVENTADO en la app ENTERA, con 30 pistas a 1366×591 y 10 a 1366×647:
# «Añadir 1 a me gusta» entero, 0 px de salto al marcar y la última fila a la vista; → y ← mueven el preview 5 s y en un campo no; la L
# pide `contains`, `PUT` y `me/tracks`, llena el corazón y otra L no pide nada; en `#calendario`, → pasa de día; y la L en el modal de
# `#wthree`. Ningún DELETE. Rojo contra f0bbee60 (puerta A: el botón cortado; con `?medir=1`, 13).
# `skips-pill` entró en v=375 (tanda 138): en «Skips crónicos», el ▶ suena en el pill de abajo a la derecha, en la app ENTERA con la
# Spotify y el iTunes simulados, a 1366×591 y 390×844: con match, el pill con su barra y 0 <iframe> en la grilla; sin match, UN <iframe>
# del embed dentro del pill (`embed/track/<id>`) y 0 en la grilla, con el ▶ de la tarjeta marcado; las tarjetas del mismo alto que las de
# `#zeroplays`; 0 peticiones a Spotify y 0 errores. Rojo contra 6c2f87a (puerta B: el <iframe> nacía en la tarjeta).
# `preview-pill-fallo` entró en v=381 (tanda 144): en la app ENTERA con la Spotify y el iTunes simulados y el `<audio>` doblado, un
# `play()` que rechaza con NotSupportedError (en los dos órdenes con el `error`) deja el pill de error a la vista pasados 10 s, con un
# solo toast; con el `playing` retenido la fuente dice «cargando…» y al soltarlo «vía iTunes»; el AbortError del primero de dos ▶ seguidos
# no cierra el segundo; el contraste en los cuatro presets; nada desborda a 1366×591 ni a 390×844; 0 peticiones sin simular.
# Rojo contra e29048b (puerta B: «vía iTunes» antes del playing; A: el pill escondido).
# `wthree-me-gusta` entró en v=385 (tanda 149): añadir a me gusta desde el modal de un álbum de #wthree, en la app ENTERA como el
# owner simulado con una «w three» y me gusta INVENTADOS: abrir #wthree y el modal = las peticiones de siempre (el modal, solo el
# tracklist); la pista sin like tiene su ♥ hueco, marcarla dice «Añadir 1 a me gusta» y no tilda el pick; confirmar = exactamente 1
# `PUT /me/library?uris=` con esa uri, la celda pasa a quitar y el meta suma; «Cancelar» = 0; las filas y el modal no cambian de alto
# y el corazón pasa 3:1 en los cuatro presets. Rojo contra 6d453c2 (puerta B: no hay botón).
# `billboard` entró en v=392 (tanda 156): la vista nueva #billboard en la app ENTERA, con una década de 60 temas inventados. Abrir = 1
# `/me` y 0 `/search`; «Buscar 25» = 25, nunca de lo que ya conoces ni de lo ya buscado; un 429 para todo; crear y añadir a la playlist;
# salir a mitad; dos pestañas; «Limpiar caché»; un tema que falla siempre y uno dudoso (T163); contraste y desborde. Espera 18 s quieta a propósito: ver su `PRESUPUESTO`.
# `repaso-likes` entró en v=389 (tanda 153): la vista nueva #repaso-likes en la app ENTERA con la Spotify simulada, un usuario, sus
# playlists y sus me gusta INVENTADOS: abrir = /me + /me/playlists (0 en caliente) y ningún item ni contains; «Repasar» «w five» = snapshot +
# items + 1 contains, 3 faltan (1 con like de otra edición, sin marcar), 1 local y 1 episodio saltados; «Dar like a 2» = 1 PUT + 1 contains;
# cancelar = 0; contains en 500 = el aviso y ninguna fila; salir a mitad = 0 cambios en la vista vieja; contraste ≥ 4,5 en los cuatro
# presets; nada desborda a 1366×591 ni a 390×844; ningún DELETE. Rojo contra 5fed848 (A: «Página no encontrada»).
# `nube` entró en v=391 (tanda 155; hecho en la 123): «Nube…» del ⚙ de #dashboard, en la app ENTERA con la Spotify
# simulada y el perfil INVENTADO de `copia-completa`, contra el Worker REAL (`worker/index.js`) corriendo DENTRO del banco con
# un KV doblado: abrir el modal sin dirección = 0 peticiones (contra la versión vieja, con `BASE_SRC`); conectar = 1 POST
# /sesion + 1 GET /v1/me del Worker; guardar (doble clic) = 1 PUT; ver y bajar = 1 GET cada uno, y lo bajado = «Exportar todo»;
# 403, secreto (0 PUT), 500/rechazo/HTML (nunca «guardada»), «Cerrar sesión» (el token se va, la dirección queda), contraste en
# los cuatro presets y sin desborde a 1366×591 y 390×844, y la lista de KV atrasada. Con preflight y CORS como el navegador.
# v=393 (tanda 157) le suma I a L: sin unir, 0 peticiones; unido, se guarda sola (1 GET y 1 PUT) y al recargar 1 GET; traer desde
# otro navegador deja cada clave igual; el navegador vacío NO puede guardar encima; y la copia más nueva de otro navegador.
# v=404 (tanda 170): L la trae sola; N, IndexedDB vacía que se recupera; O, «Conectar» en uno nuevo sin confirmación.
# `decadas` entró en v=394 (tanda 160): la vista nueva #decadas en la app ENTERA, con 51 discos, sus años, un me gusta y una
# discografía INVENTADOS. Abrir = 1 `/me` y 0 de lo demás en 5 s; los números = la cuenta a mano y las tres filas suman el total;
# desplegar y «Mostrar 10 más» = 0; la lista de años y el historial caídos lo dicen; los amigos; salir a mitad; contraste y desborde.
# `horario` entró en la tanda 159: el horario de la ficha de artista y el mapa de calor del Dashboard en hora argentina, en la app ENTERA con
# el historial INVENTADO: barras, rayas y frase = la cuenta a mano, y abrir la ficha pide lo mismo que antes; con 19 plays, sin gráfico; lo del
# lunes a las 02 UTC, en el domingo a las 23; sin scroll a 1366×591 y sin desborde a 390×844; el contraste en los cuatro presets.
# `limpiar-biblioteca` entró en la tanda 162: «🧹 Limpiar biblioteca» de #listened en la app ENTERA, con una biblioteca simulada que cambia con
# el DELETE: qué sale marcado y qué no contra una tabla a mano; el registro escrito antes del primer borrado; los fallos a mitad con los números
# de verdad; lo que no se pudo leer, sin lista ni botón; volver a guardar deja la biblioteca igual; cerrar a mitad; contraste y desborde.
# `sin-lastfm` entró en v=399 (tanda 167): #similar y #recs con un Deezer simulado, en la app ENTERA: abrir = 0; los parecidos en su orden
# hasta «Crear playlist»; no encuentra, no tiene y no contestó, cada uno con su frase; salir a mitad de «Generar»; y el error 33 de Last.fm
# en «Agrupar por estilo», #rabbit y #genre (1 pedido cada uno, lo guardado intacto); contraste en los cuatro presets y sin desborde.
# (v=400, tanda 168: `generos-escaneo`, `generos`, `recs-estilo` y la puerta F de `sin-lastfm` van contra un MusicBrainz simulado.)
# `rabbit` entró en v=400 (tanda 168): #rabbit en la app ENTERA con un Deezer simulado: abrir = 0; un género = 16 a Deezer; el orden = la
# cuenta a mano, sin los del historial ni los ocultos; un artista, su playlist y «Seguir desde aquí»; uno, tres o todos sin contestar;
# Spotify que se corta; salir a mitad; sin historial y sin etiquetas; contraste en los cuatro presets y sin desborde a 390 px.
# `sin-spotify` entró en v=406 (tanda 172): la app ENTERA con una Spotify que se cae: abrir con 503, sin red y con `/me` colgado, con la
# sesión confirmada (el historial se ve) y sin confirmar (oculto); otra persona que entra por callback.html; la vuelta (la franja, la nube
# una vez, otra cuenta); `#sin-clasificar` al salir y volver, con «Actualizar» y colgada; el 403. Rojo contra 904d9093 (todas).
for B in sin-spotify barra pausa-search toasts mosaico novedades escrituras ocultar-artista ocultar-artista-disco ocultar-artista-novedades covers-orden calendario import-guarda ocultos-cache mapa puertas cuota letras generos-cache generos-escaneo generos mapa-artistas versiones-deluxe router-teardown guard-ruta-vieja postal copia-completa copia-importar menos-salteas rehacer-me-gusta debug-ocultos-ancho lluvia siempre-y-play listened-biblioteca tamano-fijo lluvia-dia recs-estilo likes-de-la-obra preview-siguiente preview-adelantar ficha-y-teclas skips-pill preview-pill-fallo wthree-me-gusta repaso-likes billboard decadas horario limpiar-biblioteca sin-lastfm rabbit nube otra-persona; do
  if node scripts/correr-banco.mjs "$B" 2>&1 | sed 's/^/      /'; [ "${PIPESTATUS[0]}" -eq 0 ]; then
    ok "banco $B en verde"
  else
    mal "banco $B falló (node scripts/correr-banco.mjs $B para el detalle)"
  fi
done

echo "3. docs/ está al día con src/"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir "$TMP/docs"
cp -r src "$TMP/src" && cp build.sh "$TMP/build.sh"
if (cd "$TMP" && bash build.sh >/dev/null 2>&1); then
  if DIF=$(diff -rq "$TMP/docs" docs 2>&1) && [ -z "$DIF" ]; then ok "docs/ es idéntico a lo que da build.sh"
  else mal "docs/ NO coincide con un build de src/ — falta correr build.sh:"; echo "$DIF" | head -8 | sed 's/^/      /'; fi
else
  mal "build.sh falla sobre una copia de src/"
fi

echo "4. una sola versión en todos lados"
V_SRC=$(grep -oE 'app\.js\?v=[0-9]+' src/index.html | head -1 | grep -oE '[0-9]+$' || true)
V_DOCS=$(grep -oE 'app\.js\?v=[0-9]+' docs/index.html | head -1 | grep -oE '[0-9]+$' || true)
V_SW=$(grep -oE "^const CACHE = 'fonoteca-sw-v[0-9]+';" docs/sw.js | grep -oE '[0-9]+' | head -1 || true)
V_CB=$(grep -oE '\?v=[0-9]+' docs/callback.html | sort -u | tr -d '?v=' | tr '\n' ' ' | sed 's/ $//')
echo "      src/index.html=$V_SRC  docs/index.html=$V_DOCS  docs/sw.js=$V_SW  docs/callback.html=$V_CB"
if [ -n "$V_SRC" ] && [ "$V_SRC" = "$V_DOCS" ] && [ "$V_SRC" = "$V_SW" ] && [ "$V_SRC" = "$V_CB" ]; then ok "todas en v=$V_SRC"
else mal "las versiones no coinciden"; fi
CUANTOS=$(grep -rhoE '\.js\?v=[0-9]+' docs/js | grep -oE '[0-9]+$' | sort -u | tr '\n' ' ')
[ "$CUANTOS" = "$V_SRC " ] && ok "un solo ?v= entre los imports de docs/js" || mal "hay ?v= mezclados en docs/js: $CUANTOS"

# 4b. NINGÚN recurso de src/ puede quedarse atrás, no solo `app.js`.
#
# POR QUÉ ESTA COMPROBACIÓN EXISTE. Hasta v=286 el punto 4 miraba el `?v=` de
# `app.js` y nada más, y eso dejaba un hueco con una forma muy particular:
# `build.sh` REESCRIBE el `?v=` de todo el HTML de `docs/`, así que un recurso
# atrasado en `src/` **sale bien en producción** y el fuente es el único que
# miente. Nadie lo ve, porque lo que se mira es producción. Encontrados así:
# las tres hojas de CSS de `src/index.html` en `?v=257` —29 versiones atrás— y
# los CUATRO recursos de `src/callback.html` en `?v=25`, que son 261.
#
# Se compara contra el `app.js?v=` de `src/index.html`, que es el número que se
# bumpea a mano y la única fuente de la verdad del despliegue. Falla solo con lo
# que está DETRÁS: un número por delante no puede salir de un olvido.
#
# ⚠️ Y el corolario para bumpear: ahora un despliegue pide poner ese número en
# los OCHO `?v=` de `src/` (los 4 de `index.html` y los 4 de `callback.html`),
# no solo en `app.js`. El mensaje de error los nombra con archivo y línea para
# que no haya que buscarlos.
echo "4b. ningún ?v= de src/ se quedó atrás"
if [ -z "$V_SRC" ]; then
  mal "sin versión en src/index.html no puedo comparar los demás ?v="
else
  V_EN_SRC=$(grep -rnoE "[^\"'[:space:]]+\?v=[0-9]+" src/ || true)
  N_SRC=$(printf '%s' "$V_EN_SRC" | grep -c . || true)
  ATRAS=$(printf '%s\n' "$V_EN_SRC" \
    | awk -v v="$V_SRC" '{ if (match($0, /\?v=[0-9]+$/)) { n = substr($0, RSTART + 3) + 0; if (n < v) print } }')
  if [ -z "$ATRAS" ]; then ok "los $N_SRC recursos con ?v= de src/ están en v=$V_SRC"
  else
    mal "recursos de src/ con el ?v= ATRASADO respecto de app.js?v=$V_SRC (build.sh los tapa en docs/: producción sale bien y el fuente miente):"
    echo "$ATRAS" | sed 's/^/      /'
  fi
fi

echo "5. nada personal en lo que se va a subir"
PERSONAL=$( { git diff --cached --name-only; git diff --name-only '@{u}..HEAD' 2>/dev/null; } | sort -u | git check-ignore --no-index --stdin 2>/dev/null || true)
if [ -z "$PERSONAL" ]; then ok "ningún archivo del staging ni de los commits sin subir cae en el .gitignore"
else mal "archivos que el .gitignore marca como personales/no subir:"; echo "$PERSONAL" | sed 's/^/      /'; fi

# 5b. El punto 5 mira lo que se va a subir; esto mira lo que TODAVÍA NO se agregó.
# Un volcado nuevo con un nombre que el .gitignore no conoce no cae en el punto 5
# hasta que alguien lo hace `git add`, y ese es justo el momento en que ya es tarde
# para mirarlo con calma. Solo avisa.
echo "5b. archivos sin seguimiento que el .gitignore NO tapa (aviso)"
SUELTOS=$(git ls-files --others --exclude-standard 2>/dev/null || true)
if [ -z "$SUELTOS" ]; then ok "ninguno"
else aviso "revisá que ninguno sea un volcado personal antes de agregarlo (el repo es PÚBLICO):"; echo "$SUELTOS" | sed 's/^/      /'; fi

echo
if [ "$FALLOS" -eq 0 ]; then echo "Todo en orden para pushear."; else echo "✗ $FALLOS comprobación(es) fallaron: NO pushear."; fi
exit $(( FALLOS > 0 ))
