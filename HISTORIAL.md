# spotify-web — Notas técnicas

## 🔌 Un corte de Spotify no te echa ni te deja esperando (tanda 172, v=406)

Tres fallos: un corte de internet cerraba la sesión, «Sin clasificar» se quedaba con la ruedita, y con Spotify caído la app no abría.

- 🔴 **Renovar (`auth.js`)**: sesión muerta es SOLO `invalid_grant` o que no haya refresh token (`e.sesionMuerta`): ahí se borran los tokens y se va al
  login. Todo lo demás es pasajero (`e.pasajero`, con `e.causa`: `red`, `tope`, `servidor`, `limite`) y no borra nada. Tope de 10 s; reintentos a 1 y 3 s,
  salvo con el tope vencido o un 4xx que no sea 429. Va dentro de `navigator.locks` (`fonoteca-sesion`): dos pestañas, un pedido. Antes de guardar se mira
  que el refresh token siga siendo el mismo: cerrar sesión en otra pestaña no se deshace.
- 🔴 **La sesión confirmada (`util/sesion-confirmada.js`)**: `sp_sesion` es un valor al azar por cada entrada; `sp_sesion_confirmada = { id, sesion }` se
  escribe cuando `/me` contesta. `identidadConfirmada()` da el id solo si la sesión es la de ahora y el id es el de `fonoteca_last_user_id`. La sesión se lee
  ANTES del pedido y se compara al escribir. Las dos son clase 4 en el `CENSO`: en la 5, `contieneSecreto()` buscaría el id en la copia.
- **`getCurrentUserId()`**: con `/me` caído por algo pasajero devuelve el confirmado, sin memoizarlo. Con 401 (aunque después falle la renovación,
  `e.con401`), 403 o la sesión muerta, tira como siempre. Si el arranque ya fue degradado, no pide nada (`marcarArranqueDegradado()`).
- **Abrir sin Spotify (`app.js`)**: `/me` con tope de 10 s. 429, 5xx, sin red, tope y renovación pasajera abren con el perfil guardado; la franja dice la causa.
  El 403 va antes, también al reintentar. Al volver (también con el evento `online`): se confirma, se revisa el cambio de cuenta y arranca la nube; si es otra
  cuenta, se recarga. Si se abrió sin confirmar, el historial vuelve al recargar: `history-data.js` recuerda el fallo toda la carga, y no se tocó.
- **`spotifyFetch()`**: cada GET, tope de 20 s con el cuerpo incluido y un solo reintento. 🔴 POST, PUT y DELETE, igual que antes. El tope usa
  `AbortSignal.timeout()` y está escrito en `api.js`, sin módulo aparte: cuatro suites cargan `api.js` doblando todo lo que no conocen.
- **`#sin-clasificar`**: cada visita corre su `load()` y pinta solo si su ruta sigue vigente; lo que se comparte es el ESCANEO (`cruceDe()`). «Detener» y el
  primer fallo sueltan a todos en el acto. Volver con un «Actualizar» en curso, o ya terminado, muestra el resultado nuevo.

**Lo que NO resuelve:** en modo degradado sin confirmar se oculta el historial de escuchas, pero los me gusta, las playlists y el nombre guardados son los del
último que usó el navegador. Con 429 ya era así; ahora también con 5xx y sin red. Con `/me` caído a mitad de la carga, cada vista de historial espera los
reintentos (unos 16 s con 503) antes de usar la confirmada.

**No medido:** un corte real de Spotify y una renovación real.

## 👥 Otra persona entra y usa lo suyo (tanda 171, v=405)

Otra cuenta autorizada en Spotify entra, ve qué le falta cargar y usa la app con sus datos, también «Mis tapas» y W-Three. A Ian no le cambia nada:
los pedidos de `#home`, `#covers` y `#wthree` son los mismos que en a881914e (puerta E del banco `otra-persona`). `loadOne()` no se tocó.

- **403 en `/me`** (la cuenta no está entre las autorizadas): `mostrarSinPermiso()` de `app.js`, al arrancar y en «Reintentar». «Entrar con otra cuenta» es
  `entrarConOtraCuenta()` de `auth.js`: borra lo mismo que `logout()` (`borrarSesion()`) y va al login con `show_dialog=true`. ⚠️ `loginWithSpotify` se usa
  como `onclick` directo: el evento llega como primer argumento, y por eso compara `=== true`. `callback.html` pinta el error como TEXTO: antes `?error=`
  iba a `innerHTML`.
- **«Primeros pasos»** (`features/primeros-pasos.js`), arriba del inicio: me gusta, historial, tapas. 0 pedidos: el uid es el del `/me` del arranque. No
  sale con el dueño, en modo degradado, con los tres hechos ni tras «Ocultar» (`primeros_pasos_oculto_v1`, `prefKey()`, en el `CENSO`). Si IndexedDB
  falla, el paso dice que no se ha podido comprobar.
- 🔴 **`esCuentaDelDueno(id)`** (`history-data.js`) es la CUARTA comparación con `HISTORY_OWNER_ID`, y solo decide qué se MUESTRA: la tarjeta, y que «Cuando
  llueve» y «Mapa de artistas» no se ofrezcan a otros (las rutas siguen). Nunca decide si se entrega un dato: el id puede ser el guardado, sin confirmar.
- **`albumes`, el noveno payload** de `processStreamingHistory()`: `{ version, generated_at, albums: [{ a, ar, u, dt, min, y1, img }] }`, la forma de
  `listening-history.json`. `u` es la pista con más tiempo válido (empate: la uri menor). Entran los de 3 temas o más y todos los de `listened`. Va a
  `local_<uid>_history_albumes`; la copia y «Limpiar caché» la cubren por el prefijo. Los otros ocho no cambian un byte. «Solo el detalle» no la escribe.
- **Las tapas** (`util/tapas-propias.js`, puro; `features/tapas-propias.js`, lee, pide y escribe). El export no las trae. Dos fuentes: los me gusta ya
  cargados (0 pedidos, al importar y al abrir «Mis tapas») y `open.spotify.com/oembed`, con botón. Quedan en `albumes`, `listened` y `stats`.
  - De a una, 400 ms entre pedidos, guarda cada 25 y al terminar. El primer 429, 5xx o corte de red para, guarda y lo dice. Un 404 se anota
    (`sinTapa`) y no se repite. Salir de la vista la detiene.
  - Relee cada registro justo antes de escribir y mira la cuenta antes de cada escritura. Una tapa puesta no se pisa. Reimportar las conserva
    (`conservarTapas()`, antes de `saveMyHistory()`).
  - 🔴 Con el dueño: 0 lecturas, 0 escrituras y 0 pedidos. Una `local_` suya le ganaría a los JSON del repo.
  - ⚠️ `history-data.js` no puede importar estos módulos: varias suites lo cargan con un loader que reemplaza lo que no conocen.
- **`#covers`** pide los datos primero y pregunta por el dueño solo si no vino nada. **`#wthree`** al revés: primero si es el dueño. Con los datos primero, al
  dueño con la lectura caída le pedía `history-stats.json` dos veces. El resultado es el mismo para los dos.
- **Textos**: el candado, el import y la nota de la nube dicen quién ve qué; el 403 de la nube trae el id de la cuenta. Las miles van con
  `toLocaleString('es-ES')`: «1830», sin punto hasta cinco cifras, como en toda la app.

**Lo que NO resuelve** (tanda siguiente): «Álbumes escuchados» desde cero, crear la playlist de W-Three desde la app, el «anothertwo» de Sync Mirror, la base de
colores del mosaico (`#debug`), la lluvia y el mapa para otros, y el cupo: la app no sabe lo que gastan los demás.

**No medido:** el oEmbed de verdad con cientos de pedidos seguidos (solo 91, desde Python), el 403 real y una cuenta real.

## ☁️ La nube trae sola lo que falta (tanda 170, v=404)

Un navegador unido se pone al día al abrir, sin preguntar. Uno nuevo: entrar a Spotify, pegar la dirección y «Conectar». Lo que quitas en un
navegador no vuelve a ESE navegador por la nube. Nada se borra nunca, ni acá ni en la nube. El Worker y `api.js` no se tocaron.

- 🔴 **La foto y lo quitado** (`util/nube-sombra.js`, puro). La base `fonoteca_nube_base_v1` suma `foto` (lo que este navegador tenía la última vez
  que quedó igualado) y `quitados`. Siempre la misma cuenta: **(quitados + lo de la foto) − lo que hay ahora**; lo que se vuelve a agregar sale solo.
  Entran los elementos de cada `conjunto`, las claves de cada `mapa` y la presencia de lo demás; quedan afuera los registros y las `*_uris`. Una
  lista que falta entera cuenta como vaciada; una ilegible no dice nada. El plan se arma con la copia ya filtrada (`sinLoQuitado()`).
- 🔴 **Toda escritura de la base conserva `foto` y `quitados`**: la hace una sola función, `escribirBase()`. Si se pierden, lo quitado vuelve.
- **El testigo**: `nube_sombra_v1_<uid>` en IndexedDB (clase 4, no entra; «Limpiar caché» lo conserva). Si la base está y él no, IndexedDB se vació: se
  recupera primero de la copia propia y después de la más nueva, y lo que falta de `local_*` se perdió, no se quitó. Mientras tanto el botón no guarda.
- **Cuándo trae**: en la primera vuelta de cada carga (a los **10 s**; hasta v=403, 60), con el navegador unido, si hay una copia más nueva, si falta el
  testigo o si había me gusta y no queda ninguno. UNA `GET /copias` por vuelta. Si el import falla no se sella nada y no se reintenta hasta recargar. Con
  el mosaico armándose, queda para la próxima carga. En las vueltas siguientes solo avisa que se traerá al recargar.
- **Lo que se quita mientras se baja la copia tampoco vuelve**: `aplicarPlan()` relee justo antes de escribir y la copia filtrada es un getter.
- **El primer día**: una base de v=403 no tiene foto. Si la última copia es la suya, se baja una vez y lo que falta de sus listas se anota como quitado. Si es
  de otro navegador no se puede saber: avisa y se trae a mano una vez.
- **La foto pesa** unos 180 KB con el perfil sembrado del tamaño de Ian. Si no entra en `localStorage` queda `'no-entra'`: ese navegador sigue como en v=403,
  sin bajar la copia en cada carga, hasta que se traiga a mano.
- **La pantalla no se recarga sola**: los almacenes ya cargados unen lo que llegó (`unirLoDeLaCopia()`, el recorrido de siempre) y sale la franja de
  `ui/aviso-copia.js`. Si solo llegaron registros o uris, no sale.
- **«Conectar» en uno sin unir** trae ahí mismo. Pregunta solo si sus listas (clases 1 y 3) tienen algo que la copia no.
- **«Traer la última copia»** trae TODO, también lo quitado, lo avisa y vacía `quitados`.
- **Los colores del mosaico se unen** (`fusion: 'colores'`): por id de portada, primero la tuya, traduciendo `host`. Antes tres tapas nuevas tapaban la base
  buena. También en «Importar todo». `medidas()` cuenta portadas.

**Lo que NO resuelve:**
- 🔴 **Los seis almacenes de ocultos tienen otro dueño: su playlist de Spotify.** Si dejas de ocultar algo en A, B lo sigue teniendo y lo vuelve a subir a la
  playlist, y A lo baja de ahí. Pasaba y sigue pasando igual.
- Lo quitado en A no se quita en B; solo no vuelve a A. Un navegador nuevo que arranque de una copia de B lo va a tener.
- Lo que agregas en A llega a B con la copia siguiente de A: hasta un día. «Guardar copia en la nube» lo adelanta.
- Las preferencias que están en los dos no se pisan. Y lo que vuelves a agregar en B después de quitarlo en A no llega solo a A.
- Borrar los datos del sitio desde Chrome borra también la sesión y la conexión: hay que entrar y conectar una vez.

**La simulación** (`tests/nube-auto.test.mjs`, tres navegadores, semilla fija, el Worker real en memoria): 0 fallas en 6.400 vueltas con la lista al día y en
4.800 con 4 de cada 10 listas atrasadas (semillas 1-4). El control, sin la regla de lo quitado, da rojo. En la suite corren 800 y 800.

**Contra Cloudflare de verdad** (Worker y almacén de prueba, ya borrados; copia inventada de 5,41 MB, 25,4 sin comprimir; 10 idas y vueltas, 2026-12-26): nada
quitado volvió y nada se perdió. El otro navegador ve la copia nueva a los 26 s de mediana (23 a 28 en 20 mediciones, abriendo cada 2,5 s): la lista de KV se
atrasa. 281 pedidos sin fallos, así que la tasa puede ser hasta 3/281. CPU del Worker: `PUT` 6 ms de mediana y 9 de máximo; `GET` de una copia, 5 y 6.

**Cuánto traba**, en Chrome con el perfil sembrado del tamaño de Ian y la nube en la misma página: traer una copia más nueva, 1,9 s en total y la tarea más
larga 0,49 s; recuperar IndexedDB vacía, 2,1 s y 0,46 s. Una corrida de cada una.

Guardas: `nube-auto`, `nube-sombra`, `copia-completa`, `copia-importar`, `nube-cliente` y el banco `nube` (L cambió; N y O son nuevas).

## La ficha de álbum sin cortar, flechas y L en el preview (tanda 169, v=403)

**La ficha.** Con muchas pistas o la ventana baja, «Cancelar / Añadir N a me gusta» quedaba cortado: la ficha entera scrolleaba y la barra vive al final.
Desde 820 px **scrollea solo la lista de pistas** y la barra queda debajo, fuera del scroll (al final de `components.css`; `main.css` no se tocó).

- 🔴 **No es `sticky`**: taparía la última fila. Y el hueco de la barra sigue reservado sin nada marcado (`is-vacia`): si apareciera de golpe, las filas
  saltarían y el segundo clic caería en otra pista. Medido: 0 px al marcar. Debajo de 820 px no cambia nada.

**Las flechas.** ← y → mueven 5 s el preview que suena, en el `keydown` de `document` del player. No hacen nada en un campo, con Ctrl, Alt, Meta o Mayús,
con el embed ni si otro ya usó la tecla (`defaultPrevented`): por eso `#calendario` sigue pasando de día.

**La L** agrega a me gusta el tema del pill. **Nunca quita.** El player solo avisa (`previewlike`); lo hace `features/like-del-preview.js`, y al terminar sale
`likeanadido`, que escuchan la ficha de álbum y el modal de W-Three.

- **Dónde vive el id**: `getPreview()` devuelve `pista: { id, artists }`, el del tema **pedido**, no el del archivo de iTunes o Deezer. Las vistas que a propósito
  no mandan `spotifyId` (portadas, los top temas de la ficha de artista, el preview de un álbum en Descubrir) pasan `pistaId`, que no entra en la clave de caché ni abre el embed.
- 🔴 **Sin id lo dice y no adivina.** Pasa en `#records` (`history-records.json` no trae ids) y con el hit de un artista (`getArtistTopPreview()`).
- **La misma canción de otro disco** no se agrega de una: avisa cuál tienes y pide otra L. Dos «Intro» del mismo artista tienen la misma identidad.
- 🔴 **Por qué relee y no usa `anadirLikes()`**: esa mete en la caché la entrada que le dan, y acá solo hay id, nombre y artistas. Un me gusta sin álbum
  quedaría mal para siempre: la sincronización compara totales, le dan iguales y no lo corrige. `anadirLikePorId()` relee los 20 últimos y mete la entrada entera; si no aparece, no inventa una.
- `likeanadido` sale también cuando Spotify dice que ya estaba y la caché no lo sabía: el corazón se llena, porque es cierto.
- Dos L sobre el mismo tema en vuelo son una; sobre dos temas van en fila, para que no se pisen al escribir la caché.

**No medido**: si la Spotify de verdad devuelve el me gusta recién hecho en la relectura, y las teclas con audio de verdad.

Guardas: `tests/preview-teclas-t169.test.mjs` (contra v=402, 43 rojos de 99; verde, 99 de 99) y el banco `ficha-y-teclas` (contra v=402, 13 rojos; con la tanda,
5 de 5 verdes: con 0 rojas en 5, la tasa puede ser hasta 3/5).

## Billboard reconoce mejor lo que contesta Spotify (tanda 163, v=402)

`#billboard` dejaba afuera temas que Spotify sí había contestado y elegía alguno de otro. Todo el cambio está en `util/billboard.js`: lo ya buscado
se vuelve a mirar al pintar, sin gastar una búsqueda. `track-match.js` no se tocó (lo usan los previews, las letras, `#similar`, `#recs` y los me gusta).

- 🔴 **Un candidato es seguro, dudoso o ninguno.** El dudoso sale **sin marcar** y con «Puede ser de otro artista: …». Dudoso = la única relación es un
  nombre de UNA palabra contenido en otro («Alfa» y «Alfa Cosmos»: por el nombre no se sabe si es la misma persona), o solo coincide un **invitado**.
- 🔴 **Un invitado solo no alcanza para seguro**: dos temas homónimos con el mismo invitado son de dos personas distintas.
- **El artista se compara con CADA artista del candidato**, y además con todos juntos. «Igual» = igual sin espacios, puntos ni «The». Si es igual solo así y el
  título anuncia un invitado que el tema no tiene, es dudoso: apareció leyendo la lista, con dos artistas que solo se distinguen por un apóstrofo.
- **El título** acepta además «&» = «and» = «'n'», iguales sin espacios ni puntos, tapados con asteriscos y una sola palabra con coletilla de versión.
- **Imitaciones afuera** (karaoke, tribute, «in the style of»…), salvo que el tema lo diga. **Otra versión** avisa también sin marcador («- Fulano Soul Version»).
- **Los empates** dentro de cada grupo: la versión menos lejana, el que lo firma primero (un remake con el original de invitado no le gana) y el orden de Spotify.
- **«Alfa x Beta»**: se busca «Alfa», con `artistaDeBusqueda()`. Cambian 105 búsquedas de 32.778. 🔴 `artistaPrincipal()` no cambió: es la del horneado. No se
  rehorneó porque con la «X» como separador cambiaba un solo tema, y rehornear puede cambiar claves de lo ya buscado y enviado.
- **La cola ya no se traba**: la tanda sigue parando en el primer error, pero si no es un 429 ese tema va al final de la búsqueda siguiente (solo en memoria).

Medido sobre 1.511 respuestas de Spotify ya guardadas: de 1.344 temas con respuesta buena se elegían 1.318 y ahora 1.334 (1 dudoso, 43 con aviso de otra
versión); de 167 sin ella, 19 y ahora 23 (10 dudosos). 0 perdidos; 31 que salían marcados ahora no. Homónimos del Hot 100 (26.844 pares): 191 antes, 172
seguros y 54 dudosos ahora. `plan()` con 3.421 temas buscados: unos 157 ms antes, 215 ahora.

- **No medido**: cuánto encuentra la búsqueda de la app en la Spotify de verdad, y cuánto trae la de los artistas unidos con «X».

Guardas: `tests/billboard.test.mjs` (contra v=401, 38 rojos; verde, 241 de 241) y la puerta J del banco `billboard` (contra v=401, roja; con la tanda, 5 de 5
verdes: con 0 rojas en 5, la tasa puede ser hasta 3/5).

## El detalle por día entre navegadores, y el control del export nuevo (tanda 164, v=401)

Todo listo para el export de enero, sin tenerlo. No se horneó nada: los números de la app son los mismos. Los pasos, en `EXPORT-NUEVO.md` del repo privado.

- 🔴 **Al traer o importar una copia, el detalle por día (`local_<uid>_history_days`) es lo único que se REEMPLAZA**, y solo en la cuenta del owner: gana el
  que se cargó después (`value.generated_at`), en `planDeImport()`. Es la única excepción a «lo que ya tienes no cambia». Hasta v=400 un segundo navegador
  se quedaba con el viejo, `contiene()` lo daba por bueno y a los cinco días sus copias habían sacado al nuevo de la nube.
- **Por qué el más nuevo y no el más grande**: sacar artistas excluidos achica el detalle, y ese es el bueno. Sin fecha de un lado, no se reemplaza.
- `contiene()` exige además que no haya nada por reemplazar: con el viejo no se guarda, y el aviso dice «trae un detalle por día más nuevo».
- La confirmación dice qué cambia y hasta qué día llega cada uno; el final y el aviso «a medias» también. Un amigo sigue igual que antes.
- **`verificar-rehorneado.py --export-nuevo`**: con un export más largo, no falta, baja ni cambia nada de lo que ya estaba. `--respaldo` es el export VIEJO
  horneado con la lista de hoy. Excepciones: `'p'` (pendiente) puede resolverse, los récords pueden cambiar y una tapa que faltaba puede aparecer. Un artista
  «nuevo» con fecha vieja da rojo: puede ser un excluido renombrado. El modo de siempre suma `history-days-local.json`.
- 🔴 **El mapa de artistas ya no se escanea**: `reindexar` y `hornear`. El 33 de Last.fm es de la key y frena todo (`CODIGOS_KEY`).
- **`#similar`**: si Spotify deja de contestar mientras resuelve los temas, para en el primer error y lo dice arriba, como `#rabbit`; antes los pintaba
  «sin match» y seguía pidiendo. Su búsqueda no es `resolverTemaEnSpotify()`: esa no trae `albumTotal`.
- **No medido**: el Worker de verdad con dos navegadores, y el export de enero.

Guardas: `nube-auto`, `copia-importar`, `verificar-rehorneado`, `similar-corte`, `hornear-reindexar` y la puerta M del banco `nube` (con `?cuenta=owner`:
`/data/` contesta 404 y no carga un dato real).

## Géneros desde MusicBrainz y Rabbit hole sin Last.fm (tanda 168, v=400)

Desde el 1/12/2026 Last.fm no da etiquetas. Los géneros nuevos salen ahora de **MusicBrainz** en `#generos`, `#genre` y «Agrupar por estilo» de `#recs`,
y `#rabbit` sale de tus artistas de cada género y sus parecidos en Deezer. Con esto **ninguna vista le pide nada a Last.fm**.

- **Una sola regla, `util/generos-mb.js`** (pura). La búsqueda de artistas trae las etiquetas en la misma respuesta: un pedido por artista. La red (el
  `fetch`, el candado y la relectura) vive en `util/generos-mb-red.js`; el bucle, en `util/generos-escaneo.js`. `api/musicbrainz.js` se borró.
- 🔴 **Nunca el primero a ciegas.** El botón viejo de `#genre` pedía `limit=1`. Ahora: los que se llaman igual (`coincidentes()`, la de `#mapa`). Uno: ese.
  Varios: el que `#mapa` ya resolvió o el único que firma un tema tuyo. Si no se sabe, no hay etiquetas. Ninguno: se prueba por alias.
- 🔴 **Un vacío no pisa nada.** `fuentes.musicbrainz` lleva la marca `{ regla: 1, clase, mbid }`: «ya se preguntó con esta regla». Si la respuesta no trae
  etiquetas se guarda la marca y se dejan las que hubiera; las de Last.fm no se tocan. Un 503, un corte o un cuerpo raro no guardan nada.
- **A quién se le pregunta** (`faltaBuscar`): a quien no tiene ningún género de ninguna fuente ni la marca. Quien ya tiene género de Last.fm no se pide.
- **Entran con `count` 1 o más.** Son votos; el corte de 5 era de la escala de 0 a 100 de Last.fm y dejaba afuera a casi todos.
- 🔴 **El candado es el de `#mapa`** (`fonoteca-mapa-escaneo`): el ritmo es por IP, así que dos búsquedas a la vez en dos pestañas sumarían. 1.200 ms entre
  comienzos; un 503 o un 429 espera 10, 20, 40 y 80 s; a los 8 fallos seguidos, pausa. `mapa-escaneo.js` quedó byte a byte igual.
- **Lo que llega después de salir se guarda igual** si con eso alcanza para el artista; no se pide nada más.
- En `#recs` no hay tema tuyo: un homónimo queda «con varios artistas del mismo nombre», no se guarda y se vuelve a preguntar la próxima vez.
- **`#rabbit`** (`util/rabbit.js`): los 18 géneros que más escuchas; de uno, tus 8 artistas más escuchados y sus 20 parecidos en Deezer, sin los de tu
  historial ni los ocultos, hasta 30. El orden, el corte a los 3 fallos y «no ha contestado por 1 de tus 8» son de `juntarRecomendados()` (la de `#recs`),
  con todos pesando igual. «Seguir desde aquí» enseña los parecidos de ese artista. El título dice «Parecidos a tus artistas de…» porque un parecido puede
  ser de otro género. Nada de Deezer va a disco.
- Se fueron la búsqueda de etiquetas de `api/lastfm.js` y el ⚙ «API key de Last.fm» del Dashboard. El almacén sigue en ese archivo y las claves guardadas, en
  el navegador. `CENSO` no cambia.
- `NO_ES_GENERO` suma lo genérico que trajo la muestra de MusicBrainz (`[168: n]`).

**La puerta** (24/12/2026, 150 pedidos, muestra de 60 artistas del historial): el buscador de MusicBrainz contestó 503 a 102 (saturación general, no por
el ritmo propio). Contestó por 28 artistas: 23 con un solo coincidente, 3 con varios y 2 con ninguno; `tags` viene. **20 de esos 28 quedan con un género
solo con la búsqueda**; de los 32 restantes no se sabe. De los de un solo coincidente se pudo mirar a 16 y los 16 firman el tema: por eso la grabación se
pide solo cuando hay varios (con 0 de 16, la tasa real puede ser hasta 3 de 16).

**No medido**: cuánto tarda la búsqueda entera. Un pedido cada 1,2 s son 47 minutos para 2.332 artistas **si MusicBrainz contesta siempre**; con 7 de cada 10
rechazados, como en la puerta, es varias veces más y se pausa sola. Tampoco, cuánto del historial gana género.

Guardas (contra 9016e199): `tests/generos-mb.test.mjs` (34 rojos de 40), `tests/rabbit.test.mjs` (13 de 13) y los bancos `rabbit` (nuevo), `generos-escaneo`,
`generos`, `generos-cache`, `recs-estilo` y `sin-lastfm`, 5 de 5 cada uno: con 0 rojas en 5, la tasa de fallo puede ser hasta 3/5.

## Similares y recomendaciones sin Last.fm (tanda 167, v=399)

Desde el 1/12/2026 Last.fm contesta `{"error": 33}` (403): pide que el dueño de la clave tenga una cuenta Pro. Ian no la paga. Se cayeron `#similar`,
`#recs`, `#rabbit` y buscar etiquetas nuevas. Los parecidos y los temas salen ahora de **Deezer** (sin clave) y los artistas más escuchados, de
**Spotify** (`/me/top/artists`, 6 meses). `#similar` y `#recs` ya no piden clave ni usuario.

- **`api/deezer.js`**: `/search/artist`, `/artist/{id}/related` y `/artist/{id}/top`, por JSONP (Deezer no manda CORS). El JSONP es el que ya usaban los
  previews, mudado ahí; los previews no pasan por el ritmo. 150 ms como mínimo entre comienzos; el error 4 (cuota) espera 5 s y reintenta una vez.
- 🔴 **Lo de Deezer no se guarda en disco**: ni parecidos, ni temas, ni ids. El id de cada artista se recuerda solo hasta recargar. (La caché de
  direcciones de previews es de antes y no se tocó.)
- 🔴 **Los homónimos**: `buscarArtista()` compara el nombre y, si hay varios iguales, elige al de más seguidores. Nunca «el primero». Ninguno igual es
  «Deezer no encuentra a…». Los parecidos ya traen su id, así que sus temas no lo vuelven a buscar.
- 🔴 **Un fallo no es «no tiene»**: tira, no se recuerda y se dice («Deezer no ha contestado»), con el crudo en `console.warn`. En `#recs`, si no contestó
  por algunos, la lista sale con «Deezer no ha contestado por 3 de tus 30 artistas»; con 3 seguidos para; si no contestó por nadie, no hay lista.
- **El orden de `#recs`** (`util/recs-similares.js`): cuántos de los tuyos lo tienen entre sus parecidos y, a igualdad, la suma de (31 − puesto del
  tuyo) × (21 − puesto del parecido). Deezer da un orden y ningún porcentaje: por eso `#similar` dice «Parecido n.º 3».
- **El 33 en lo que sigue en Last.fm** (`CODIGO_PRO`, `TEXTO_PRO` en `api/lastfm.js`): se corta en el primer pedido y no se guarda. «Agrupar por estilo»
  agrupa con lo guardado; `#generos` dice que lo buscado sigue ahí; «Analizar» de `#genre` no dice «Listo» y nombra Stats.fm y MusicBrainz; `#rabbit`
  manda a `#similar` y a `#genre`. Las etiquetas guardadas, la clave y el usuario no se borraron.
- Al salir a mitad de «Generar», el artista en curso termina sus dos pedidos y ahí para; no se escribe nada en la vista nueva.

**Queda para la 168**: etiquetas nuevas desde MusicBrainz y `#rabbit` con otra fuente. **No medido**: cuánto tarda «Generar» de verdad (9 s como mínimo, por
el ritmo) y si las recomendaciones le gustan a Ian.

Guardas (contra 971085da): `tests/deezer.test.mjs` (26 rojos de 27), `tests/lastfm-pro.test.mjs` (15 de 23), `tests/recs-deezer.test.mjs` (18 de 19) y los bancos
`sin-lastfm` (nuevo, rojo en A), `recs-estilo` y `ocultar-artista`, 5 de 5 cada uno: con 0 rojas en 5, la tasa de fallo puede ser hasta 3/5.

## 🧹 Limpiar biblioteca (tanda 162, v=398)

Un botón en `#listened`, al lado de «📚 Por escuchar», que saca de tus **álbumes guardados** los que ya escuchaste y en los que ya diste me gusta. Enseña
la lista, confirmas, y comprueba con Spotify. No quita ningún me gusta ni toca la playlist de escuchados: nunca manda una uri de pista.

- **Dónde vive**: la regla, los lotes y el registro en `util/limpiar-biblioteca.js` (puro); el modal en `features/limpiar-biblioteca.js`. `listened.js` pone
  el botón y `alLimpiarBiblioteca()`, que corrige `idsGuardados` para que «Solo los de tu biblioteca» cuente bien. `api.js` y el CSS, sin tocar.
- **Entra** lo que `estaRegistrado()` da por registrado: es el complemento exacto de «📚 Por escuchar».
- 🔴 **Sale MARCADO solo el mismo disco, y con algún me gusta.** `estaRegistrado()` junta ediciones a propósito («X (Acoustic)» cuenta como «X»): para no
  enseñar algo está bien, para borrarlo no. El mismo disco es el mismo id, o el mismo nombre (`normalizarNombre`) **y** el mismo año. Lo demás va en
  «Míralos antes», sin marcar y con su motivo.
- 🔴 **Un single no es el disco que se llama igual.** Suelen salir el mismo año, así que nombre y año no alcanzaban: si se sabe el tipo de los dos
  (`tipoDe()`, con `releaseKind`) y no coincide, va aparte. No estaba en el encargo; solo puede desmarcar, nunca marcar.
- **«♥ 3 de 12»**: el `n` de `cruzarConTracklist()`, el de la ficha de álbum. Una canción de este disco cuenta aunque el me gusta lo hayas dado en otra
  edición. Con 2.000 guardados y 9.500 me gusta la regla tarda 0,2 s (Node).
- **De a 40** (`procesarPorLotes()`): sacar, preguntar por esos 40, y los siguientes. Lo que todavía aparece se vuelve a preguntar una vez, a los 2 s. **Al
  primer problema para.** «Sin comprobar» no es ni hecho ni fallado, y el aviso da cada número por separado.
- 🔴 **El registro va antes del borrado**: `albumes_quitados_log_v1` (con `prefKey()`, en el CENSO, 20 limpiezas). Se escribe y se vuelve a leer; si no
  quedó escrito no se saca nada. Una entrada no se modifica nunca (al importar quedarían dos): si una limpieza se cortó, la lista tiene de más.
- **Volver atrás**: «Lo que has sacado» → «Volver a guardarlos». Pregunta cuáles ya están y guarda solo los que faltan, con la fecha de hoy.
- Si la playlist, la biblioteca o los me gusta no se leyeron, no hay lista ni botón de sacar.
- ⚠️ **`hidden` no esconde un `.btn`**: el `display` de la clase le gana al atributo. Se usa `style.display`, y el banco mira lo que se ve (`seVe()`).
- «Sacar N» no lleva `.btn-danger` ni `.btn-primary`: el blanco da 3,76:1 y hasta 1,89:1. Los de `confirmModal()` siguen así en toda la app.

**No medido**: si `contains` va atrasado después de sacar en la Spotify real (si tarda más de 2 s, la limpieza para en el primer lote y lo dice), y
cuántos discos le salen a Ian en cada bloque.

Guardas: `tests/limpiar-biblioteca.test.mjs` (contra 5f00c608, 8 rojos; hoy, 54 de 54) y el banco `limpiar-biblioteca` (contra 5f00c608, rojo en A; 10 de 10).

## Tu década: años para casi todo el historial (tanda 166, v=397)

La vista `#decadas` no cambió; cambió de cuántos discos se sabe el año. Contando solo el JSON horneado, los minutos con año pasaron del **64,6 % al
78,8 %** (de 2.488 a 6.295 discos); los recopilatorios, del 1,6 al 2,0 %; sin año queda el 19,3 % (era el 33,7).

- **El corte bajó de 20 a 3 minutos** (`MINIMO_MS`, `scripts/hornear-anios.mjs`): 9.054 discos en vez de 3.231, el 96,0 % de los minutos. Más abajo no:
  son casi 7.000 discos más para ganar 4 puntos, y el JSON podría pasar del tope de 400 KB. Hoy pesa 217.315 bytes.
- **La tipografía**: MusicBrainz escribe ’ y ‐ donde Spotify pone ' y -. `igualarTipografia()` (`util/tu-decada.js`) iguala comillas, guiones y
  puntos suspensivos, y nada más; la usan `claveDeDisco()` (antes de quitar el agregado de edición) y `artistaNormal()`. 🔴 `album-key.js`,
  `edition-suffix.js` y `mb-pais.js` no se tocan: los usan otras vistas y hay claves guardadas con ellos.
- 🔴 **El avance vigente es `fonoteca-migracion/anios-discos/avance-t166.jsonl`**: los 9.054 discos, buscados de nuevo en el volcado del 23/12/2026. El
  `avance.jsonl` de la tanda 160 tiene claves de antes: no se usa más. Rehornear es igual que en «Tu década (tanda 160)», con este archivo.
- **Lo que ya tenía año no se movió**: los 2.546 discos del JSON anterior (con año o recopilatorio) dan lo mismo.
- De los discos de 3 a 20 minutos buscados, el 65,9 % de los minutos quedó con año; de los de 20 o más, el 85,3 %. Lo que falta es casi todo
  `sin-candidato`: MusicBrainz no lo tiene con ese título y ese artista. La regla no se aflojó.
- `ANIOS_VERSION` va en 3. **No medido**: cuánto completan los me gusta y las discografías de Ian (se ve recién en su Chrome).

Guarda: `tests/tu-decada.test.mjs`, parte 8 (contra `d79ad568`, 46 rojos; con el cambio, 140 de 140).

## El horario de cada artista y el mapa de calor en hora argentina (tanda 159, v=396)

**Qué se ve.** En la ficha de artista, debajo de «Minutos escuchados por año», «A qué hora lo escuchas · la raya, tu media»: 24 barras (el % de las
plays de ese artista en cada hora), una raya por hora (el % de todo tu historial, en la misma escala) y una frase, «Sobre todo de 19 a 23 h: el
39 % de sus 300 plays.» (las 4 horas seguidas con más plays, dando la vuelta a medianoche; a igualdad, la que empieza antes). Y el mapa de calor
del Dashboard, que estaba en UTC, va en hora argentina: lo del domingo a la noche ya no cae en lunes.

- 🔴 **El dato sigue en UTC; la hora la corre el navegador**, con `util/hora-local.js` y en ningún otro lado. Argentina es UTC−3 fijo desde 2009:
  correr tres horas una semana de 168 celdas es girarla, y da lo mismo que contar en hora local (el test lo cuenta con 20.000 fechas). Por eso
  el mapa de calor no pidió hornear nada y también se arregló para quien ya había importado su historial.
- 🔴 **Solo las HORAS.** Las fechas (calendario, récords, rachas, Wrapped, años y meses) siguen en UTC, como dice el dato. El pie de `#calendario`
  perdió «, igual que todo el historial», que dejó de ser cierto.
- **`history-artist-tracks` v4**: `totals[artista]` suma un noveno campo, **`[8]`**, 24 enteros: las plays válidas por hora UTC. Suman `[0]`. Va
  `null` con menos de **20** plays (`HORAS_MIN_PLAYS`, en los dos pipelines): con menos, el gráfico es ruido. Arriba, **`horas`**: lo mismo de todo
  el historial; suma `totals.plays_valid`. La clave de `history-keys.js` va en 6 y `OWNER_PREV_KEYS.artistTracks` sigue vacía. El JSON pasó de
  1.847.081 a 1.929.937 bytes; 1.009 artistas tienen horario. Los otros siete JSON, idénticos.
- **La cuenta y los textos, en `util/horario-artista.js`**; la ficha solo pinta, con estilo en línea (ninguna hoja de CSS cambió) y sin Chart.js. La
  raya lleva un filo de 1 px del color del fondo: sin él, en «Papel» se perdía encima de las barras. Algo que redondea a cero sin serlo dice «<1 %».
- **El alto**: con el gráfico, la caja de los años baja de 180 a 150 px. A 1366×591, con cinco temas, discos y la línea de stats.fm, la ficha mide 481
  de los 502 px que tiene y no scrollea.
- **Sin `[8]`** (menos de 20 plays, o un historial importado antes de esta versión) la ficha es byte a byte la de antes. Sin `horas`, va sin raya. A
  un amigo que abre la app no le aparece: la ficha ya no mostraba historial a quien no es el dueño.
- **Costo**: abrir la ficha pide lo mismo que antes (medido en el banco contra las dos versiones).
- **Tests**: `tests/horario.test.mjs` (283 asserts; 270 rojos contra v=395) y el banco `horario` (5 puertas, 12 fallos contra v=395; 10 de 10, 4.107-4.298
  ms de reloj virtual, corre con el defecto de 45 s; con 0 rojas en 10 la tasa puede ser hasta 3 de 10). ⚠️ En un banco, el modal se mide
  después de terminar su animación de entrada: con el reloj virtual quedaba al 95 % y todo medía de menos.
- Tocados: `puertas-pipeline` y `likes-cache-policy` (campos y versiones) y `tu-decada` (fijaba `history-processor.js`).

## Los artistas excluidos (tanda 158, v=395)

`gen-stats.py` saca del historial las reproducciones de una lista **privada** de artistas, anteriores a una fecha. Lo de esa fecha en adelante
queda, aunque el artista esté en la lista. La lista vive en el repo privado (`fonoteca-migracion/excluidos/artistas.json`, al lado de este);
`FONOTECA_EXCLUIDOS` cambia la ruta, y con el valor `ninguno` hornea el export entero y lo avisa.

- 🔴 **Este repo es público: ni un nombre de la lista en código, tests, comentarios ni commits.** Los scripts dicen cantidades y posiciones.
- 🔴 **Sin la lista no se hornea** (código 2, nada escrito): falta, está rota o tiene un nombre que no aparece ni una vez antes de la fecha. El
  próximo export trae otra vez esas reproducciones, y Spotify pudo renombrar a alguien: sin el corte volverían sin que nadie se entere.
- **La regla está en un solo lugar**, `separar_excluidas()`: igualdad exacta del nombre y `ts` anterior al corte. Corre **después** de la guarda
  «menos reproducciones que las horneadas», que mira el export entero, y antes de `build_stats()`, que no cambió.
- **`python3 scripts/excluidos.py export <carpeta nueva>`**: la copia del export sin esas filas. Es la que se carga en `#calendario` («importar
  solo el detalle»): el navegador lee el export crudo y no puede tener la lista. El original solo se lee.
- **`python3 scripts/excluidos.py sugerencias`** (después de hornear): saca de `listening-history.json` los discos de esos artistas que ya no
  están en el historial. Ese archivo alimenta «Quizás escuchaste y no registraste». 🔴 **Es la única vez que se tocó**: 39 filas menos (3.047 →
  3.008), las demás idénticas y en orden. Sigue sin poder regenerarse y la regla de no tocarlo sigue igual.
- **Cómo se comprobó**: con `ninguno`, los ocho JSON iguales a los publicados; con la lista, iguales a los que da el código anterior sobre un
  export recortado aparte. 2022 a 2026, idénticos. `verificar-rehorneado.py` da rojo en un caso así: espera los mismos totales.
- Totales: 106.038 válidas (eran 107.661), 216.510 crudas (218.390), 272.058,4 min (276.698,4), 6.927 artistas (7.013), saltos 64,4 % (63,8).
  Los números de historial escritos más abajo en este archivo son los de antes.
- El mapa de artistas y `anios-discos.json` se rehornearon sin red. Las versiones de `history-keys.js` subieron para que el navegador baje lo
  nuevo; las de dentro de los JSON no: el formato es el mismo.
- **El cruce de `tests/calendario-dias.test.mjs` contra el export** se corre ahora con `FONOTECA_HISTORY_DIR` apuntando a la copia limpia.

## Tu década (tanda 160, v=394)

Vista nueva **`#decadas`** (sección «General», después de «Cuando llueve»): tus minutos según el año en que **salió** cada disco, no el año en
que lo escuchaste. «Por década» del Dashboard es otra cosa (cuenta me gusta) y no se tocó.

- **De dónde sale el año**, en este orden: `src/data/anios-discos.json`, horneado desde MusicBrainz (el `first-release-date` del «release
  group», que junta las ediciones: el año ORIGINAL), para los discos con 20 minutos o más; y, lo que falte, de los me gusta y las discografías
  que ya están en el navegador (el año de ESA edición, por eso va segundo).
- **La regla, pura: `util/tu-decada.js`.** Igualdad de título (la clave de siempre, sin el agregado de edición, salvo una regrabación «…'s
  Version») y de artista (nombre, crédito o alias, sin el «The» inicial), nunca parecidos. Álbum antes que EP y que single; estudio antes que
  directo; el más viejo si no se alejan más de 2 años (si no, `ambiguo`). 🔴 `contradice`: nadie escucha un disco antes de que salga; si el
  año es posterior al de la primera escucha, no vale.
- 🔴 **Lo que no se sabe no se reparte.** Los recopilatorios van aparte (su año no es el de los temas) y lo sin año, en su fila: «Cuánto se sabe»
  suma exacto minutos, porcentaje y discos.
- **Cobertura del JSON solo**, sobre todo el historial (276.698 min): con año 63,6 % (2.490 discos), recopilatorios 2,0 % (65), sin año 34,4 %.
  De los minutos de los 3.277 discos buscados, el 79,7 % quedó con año.
- **Rehornear con un export nuevo** (`scripts/hornear-anios.mjs`, sin red): bajar el volcado `release-group.tar.xz` de MusicBrainz y
  comprobar su suma; `escanear` (busca solo los discos nuevos; el avance vive en `fonoteca-migracion/anios-discos/avance.jsonl`);
  `hornear`; subir `ANIOS_VERSION` (`history-keys.js`). ⚠️ **Por la API no**: el 24/12/2026 contestó 10 discos de 149 en 43 pedidos. El
  volcado son 1,3 GB, se lee en streaming y tarda unos 3 minutos.
- **Si algo falla, lo dice**: el historial ilegible, el aviso de siempre y ningún número; la lista de años, los me gusta o las discografías,
  una línea cada uno, y la vista sigue con lo demás.
- **Lo que NO hace**: no le pregunta años a Spotify ni a MusicBrainz desde el navegador, no da el año de cada tema, no guarda nada (`CENSO` sin
  cambios) y ninguna hoja de CSS cambió.
- ⚠️ MusicBrainz escribe ’ y ‐ donde Spotify pone ' y -: la clave no los iguala, y por eso 132 discos (3,4 % de los minutos) quedan sin año
  en el JSON. Está en `PENDIENTES.md`.
- **No medido**: cuánto completan los me gusta y las discografías de Ian (se ve recién en su Chrome).

Guardas: `tests/tu-decada.test.mjs` (`RAIZ_T160`; contra `8b495068`, rojo en 29 de 42; verde, 92 de 92) y el banco `decadas` (en `prepush`,
puertas A-G; contra `8b495068`, 3 de 3 rojas en A; con v=394, 10 de 10 verdes, 14.016-14.344 ms de reloj virtual, dentro de los 45 s). Con 0
rojas en 10, la tasa puede ser hasta 3/10 (la regla del tres). Contraste: el peor, Ámbar, 6,20. Cambió a propósito, con su comentario «T160»:
la lista de importadores de `mb-pais.js` en `mb-pais.test.mjs`.

## ☁️ La nube se guarda sola (tanda 157, v=393)

🔴 **Desde la tanda 170 (v=404) también trae sola lo que falta**: ver «☁️ La nube trae sola lo que falta», arriba. Dejó de ser cierto lo de acá sobre que nada
se trae sin preguntar, que lo quitado puede volver a ese mismo navegador, los 60 s de la primera vuelta y que la base de colores se queda como está.

La copia de «☁️ La copia en la nube (v=391; hecha en la tanda 123)» ahora se guarda sola, y desde otro navegador se trae con un botón,
«Traer la última copia» (⚙ del Dashboard → «Nube…»). El navegador sigue siendo el caché rápido.

- 🔴 **La regla, una sola para el botón y lo automático (`api/nube-auto.js`, `comprobarRegla()`): antes de guardar, este navegador tiene
  que CONTENER la última copia de la nube.** El Worker guarda 5: sin la regla, un navegador vacío subiría su nada cada día y en cinco días
  no quedaría ninguna copia buena. Se mira `GET /copias`; sin copias, o si la más nueva es la que ya conoce, puede guardar. Si no, la
  baja y arma el plan del import (`importarCopiaCompleta`) sin aplicarlo: si no agregaría ni uniría nada (`contiene(plan)`), puede. Si no,
  «La copia del <fecha> tiene cosas que aquí faltan. Tráela primero…». No hay forma de forzarlo.
- 🔴 **Los me gusta van aparte**, porque el import no los trae y el plan no los mira: si la última copia trae me gusta y este navegador no
  tiene su lista completa (`_likesSource === 'full'`), no guarda. Con la lista completa puede guardar aunque tenga menos.
- **La base**: `fonoteca_nube_base_v1` (`prefKey()`; en el `CENSO`, clase 4, no entra; `logout()` no la borra): qué copia contiene este
  navegador (`fecha`), cuándo se comprobó (`alDia`), su `huella`, sus `medidas`, si hay una más nueva (`vista`) y el último `fallo`. Sin
  base, o con otra dirección, el navegador está **sin unir** y no pide nada solo. Se une al apretar «Guardar» o al traer.
- **El ciclo** (`cicloDeNube()`; `arrancarNube()` de `app.js`, tras `showApp(profile)`, nunca en el modo degradado): a los 60 s de abrir y
  cada 30 min. La regla en la primera pasada de cada carga; el `PUT`, como mucho cada 20 h (`CADA_MS`), y solo si la huella cambió y no
  faltan de golpe cosas que estaban en la última copia (`faltanCosas()`: menos de la mitad). Un candado `navigator.locks` entre pestañas.
  Un fallo va a `console.warn('[nube] …')` y a la base, y no se reintenta hasta recargar; a los 3 días sin guardar, un toast por carga.
  El token se renueva solo cuando le faltan menos de 7 días, y solo con la sesión de Spotify vigente (`getValidToken()` cierra la sesión
  si su renovación falla: el ciclo no puede provocar eso).
- **Traer** usa el mismo modal, la misma aplicación y la misma recarga que «Importar todo» (`cargarCopia()`, `dashboard.js`): agrega y une,
  nunca borra. Suma los me gusta SOLO si este navegador no tiene ninguno, y pasa por `saveLikes` (la marca de otra cuenta y la época).
  «Importar todo» no cambió.
- **El Worker no se tocó.** Con 5 MB comprimidos algunos `PUT` pasan de los 10 ms de CPU del plan gratis y Cloudflare los toleró (la tabla
  de la 155). Si algún día corta uno, falla ese guardado, no pisa nada y la app lo dice.
- **Lo que NO hace**: no sincroniza borrados (lo quitado en un navegador puede volver desde el otro); lo que está en los dos con contenido
  distinto y no se une (preferencias, detalle por día, base de colores) se queda como lo tiene este navegador; no trae sin preguntar.
  🔴 **Cambió en la tanda 164 (v=401): el detalle por día del owner sí se reemplaza, si el de la copia se cargó después.**
- ⚠️ Una cuenta sin NINGÚN me gusta se ve igual que una caché sin cargar: si la nube los trae, queda frenada hasta traerlos. Y algo de la
  copia que el import no deja entrar por su forma puede frenar lo automático («faltan cosas»); el botón «Guardar» sigue andando.
- ⚠️ `carga` es un objeto y no dos `let` a propósito: `cache-solo-exitos` prohíbe asignar un `let` de módulo en un `catch`.
- **Cuánto traba**: con la copia sembrada del tamaño de la de Ian (19 MB), ~2 s en total y una tarea de 1,1-1,2 s, tres veces, en la compu de
  escritorio.
- **No medido**: el Worker de verdad con la copia real todos los días, y traer en un segundo navegador real.

Guardas: `tests/nube-auto.test.mjs` (`RAIZ_T157`; los módulos y el Worker REALES, varios navegadores y un reloj adelantable; contra
`92a58a7`, rojo en 5 de 10; verde, 92 de 92). Simula diez días con un navegador vacío: 0 `PUT` suyos. Y las puertas I-L del banco `nube`:
contra `92a58a7`, 3 de 3 rojas (en la K, el vacío guardaba encima); con v=393, 10 de 10 verdes, 406.557-407.176 ms de reloj virtual,
`PRESUPUESTO` 825 s. Con 0 rojas en 10, la tasa puede ser hasta 3/10 (la regla del tres). Cambiaron a propósito, con su comentario «T157»:
`nube-cliente`, `importar-a-medias`, `importar-recarga`, `copia-importar`, `lluvia-dia-detalle` y las puertas B, D y H del banco.

## Billboard por época (tanda 156, v=392)

Vista nueva **`#billboard`** (sección «Descubrir», después de «Novedades de tus artistas»): los temas del Hot 100 de un año o una década que
todavía no has escuchado, y una playlist con ellos. Por defecto, los años 80 y los puestos 51 a 100 («joyitas»).

- **El dato**: `src/data/billboard/hot100-<década>.json`, ocho archivos (1.631.692 bytes, 32.778 temas), horneados con
  `scripts/hornear-billboard.mjs` del CSV de `utdata/rwd-billboard-data` (MIT, `LICENCIA.md` al lado), con el `sha256` del CSV fijo: el
  mismo CSV da los mismos bytes. Un tema es `[titulo, artista, año, mejor puesto, semanas]`, una vez, en su año de entrada. Si se
  rehornea, sube `HOT100_VERSION` (`history-keys.js`). Son los únicos nombres reales que admite el repo.
- **La regla, pura: `util/billboard.js`.** Fuera lo que tiene ≥ 3 escuchas (`ESCUCHAS_PARA_SACAR`) o un me gusta, **antes** de gastar una
  búsqueda. Las escuchas salen de `loadDays()` (`dias`, nunca `diasLocal`: contaría doble); sin él, del respaldo `loadArtistTracks()`
  (solo tu top por artista); la vista dice cuál usó. Con los tres JSON sin leer, `avisoHistorialIlegibleHtml()`.
- 🔴 **Abrir no busca nada.** «Buscar N» = N `/search`, de una en una, con `{ _maxRetries: 0 }`, y **para en el primer error**, sea cual sea
  (`util/billboard-busqueda.js`): la cuota de `/search` la comparte toda la app. ⚠️ Si Spotify contestara siempre un error a UN tema
  concreto, la cola se quedaba en él: **resuelto en la tanda 163** (sigue parando, pero ese tema va al final).
- **Se guarda lo que contestó Spotify** (hasta 10 candidatos) en `billboard_tema_v1_<titulo|artista>` (IndexedDB, sin caducidad), antes de
  pedir el siguiente; qué candidato se elige se recalcula al pintar, así que mejorar la regla no gasta cuota. Vacío se guarda; ilegible, no.
  «Limpiar caché» lo conserva y la copia completa lo lleva, junto con `billboard_enviados_v1` y `billboard_playlists_v1`
  (`localStorage`, con `prefKey()`): lo ya mandado a una playlist y la playlist de cada selección.
- **Un candado** (`navigator.locks`, `fonoteca-billboard`): dos pestañas no buscan a la vez.
- **La playlist**: se anota apenas existe, y cada lote de 100 que sale bien pasa sus temas a «enviados»: un corte no los repite. Antes de
  añadir a una existente se mira que siga entre las tuyas (`getOwnPlaylists({ force: true })`). No borra nada en Spotify.
- ⚠️ `hidden` no esconde un `.btn` (trae su propio `display`): «Añadir» se esconde con `style.display`. La primera versión enseñaba un botón
  vacío y el banco no lo veía, porque preguntaba por `.hidden`; ahora mira lo que se pinta.
- **Lo no medido**: cuántos encuentra la Spotify de verdad y cuánto dura la cuota.

Guardas: `tests/billboard.test.mjs` (`RAIZ_T156`; contra `9426027`, rojo en 44 de 49; verde, 169 de 169) y el banco `billboard`
(en `prepush`, puertas A-I; contra `9426027`, 3 de 3 rojas en A; con v=392, 10 de 10 verdes, 47.509-47.905 ms de reloj virtual,
`PRESUPUESTO` 105 s). Con 0 rojas en 10, la tasa puede ser hasta 3/10 (la regla del tres). Contraste: el peor, Ámbar, 6,20. Cambiaron a
propósito, con su comentario «T156»: `CENSO_VERSION` en `nube-cliente` y la lista de clase 1 de `reset-login`.

## El ♥ lleno de W-Three, a 3:1 (tanda 154, v=390)

`.wthree-track-like` (`main.css`, en su lugar, dentro del bloque `/* T154 (v=390): `) cambia SOLO el `color`: del acento a secas a
`color-mix(in srgb, var(--color-accent) 80%, var(--color-text))`, la misma mezcla, carácter por carácter, que el ♥ hueco marcado de la T149
(`.wt-like-btn[aria-pressed="true"]`). Es el corazón de una pista que ya está en tus me gusta, en el modal de un álbum de `#wthree`: el botón
de quitar (`.wt-unlike-btn`) y el `<span>` de «otra versión». Los dos corazones se distinguen por el relleno, no por el color.

- **Contraste** (es un ícono: el umbral es 3:1, WCAG 1.4.11), antes → después. Los fondos con alfa, compuestos sobre `--color-surface` (el de
  `.modal`); el hover del botón, sobre la fila:
  | preset | la fila | fila con hover | sugerida | con pick | hover del botón de quitar |
  |---|---|---|---|---|---|
  | Violeta | **2,89** → 4,00 | **2,98** → 4,13 | **2,84** → 3,93 | **2,96** → 4,09 | **2,51** → 3,47 |
  | Ámbar | 5,71 → 6,71 | 5,67 → 6,67 | 5,17 → 6,07 | 5,89 → 6,93 | 4,34 → 5,10 |
  | Aguamarina | 8,53 → 9,22 | 8,19 → 8,84 | 7,19 → 7,76 | 8,80 → 9,50 | 5,83 → 6,30 |
  | Papel | 6,01 → 7,45 | 6,24 → 7,73 | 5,63 → 6,98 | 6,78 → 8,40 | 4,51 → 5,59 |
  El peor después: Violeta, el hover del botón, 3,47. Es la cuenta conservadora: con el mouse sobre el botón la fila también está en hover, y
  contra ese fondo da 3,55 (antes, 2,57).
- `.wt-like-btn` va DESPUÉS en la hoja con la misma especificidad: si se reordenan, el hueco sin marcar pierde su `--color-text-secondary`
  (lo vigila el test).
- **No cambió**: `display`, `align-items` y `justify-content` (la celda de 16 px, v=170), `.wt-unlike-btn[aria-pressed="true"]` (en
  `--color-error`), `.wthree-track-tag`, las reglas de la T149, ningún archivo de `src/js/`, `components.css` ni `theme.css`. **0 peticiones
  nuevas**: la tabla de costos no cambia.

Guardas: **`tests/wthree-corazon-t154.test.mjs`** (`RAIZ_T154`; saca los colores de la hoja y de `PRESETS`/`expandTheme`, y resuelve `color-mix`
con el alfa premultiplicado; la conservación vuelve la regla a la de antes y compara con `git show 66c7274`). Contra `66c7274`, rojo en **8 de
32** (los cinco fondos de Violeta y tres de la regla); verde, **32 de 32**. Y la **puerta E** del banco `wthree-me-gusta`, que ahora mide también
el ♥ lleno de la pista 1.1 (con pick). Contra `66c7274`, **3 de 3 rojas** en E («violeta lleno 2.96:1»); con v=390, **10 de 10 verdes** (Violeta
lleno 4,09), reloj virtual 3.494-3.605 ms. Con 0 rojas en 10, la tasa puede ser hasta 3/10 (la regla del tres). Cambió a propósito, con su
comentario «T154»: el `sha256` de `main.css`, de `8f4a7fb9…` a `67abce76…`, en `ficha-artista-play`, `guardar-tira-biblioteca`,
`likes-sin-cargar`, `lluvia-dia-detalle`, `preview-adelantar-t137`, `preview-player-t115`, `preview-siguiente-t136`, `recs-un-artista-corte`,
`skips-pill-t138` y `tamano-fijo-t130`; en `likes-de-la-obra`, `preview-pill-t144`, `recs-estilo-candado`, `disco-chip-anillo-t151` y
`sort-btn-anillo-t152`, que comparan contra un commit viejo, la regla T154 se vuelve a la de antes.

## Repaso de me gusta (tanda 153, v=389)

Pedido 9(c) de Ian: su playlist «w five» (las cinco mejores de cada artista) tiene una regla, «sí o sí tienen que tener like», y no había
cómo verlo. Vista nueva **`#repaso-likes`** («Repaso de me gusta», sección «Limpieza» del menú y del inicio, después de «Skips crónicos»;
icono propio `ICONS.repasolikes`, un corazón con un visto). Compara **UNA playlist tuya** contra tus me gusta y deja darle like a lo que
falta. Sirve para cualquier playlist propia; «w five» se elige sola. «Sync Mirror» (`#sync`) es otra cosa y no se tocó.

- **Abrir** = `getOwnPlaylists()` (`util/playlist-add.js`) y un `<select id="repaso-playlist">` con las propias, por nombre
  (`localeCompare('es')`). Se elige sola la primera cuyo nombre, en minúsculas, sin acentos y sin nada que no sea `[a-z0-9]`, es
  **exactamente** `wfive` («w five», «W Five», «wfive», «w-five»; «w fives», «w five 2» o «my w five», no). Sin ninguna, «Elige una
  playlist…» y «Repasar» deshabilitado. **Abrir no repasa nada.** Si `getOwnPlaylists()` tira: «No se han podido leer tus playlists de
  Spotify.» con el error crudo, nunca una lista vacía.
- **«Repasar»** (`#repaso-btn`; dos clics = un repaso): `getAllPlaylistItems` con la barra de siempre → `clasificarItems` →
  `checkLibraryContains(repasables)` → `getBestAvailableLikes()` (0 peticiones, solo para la marca de otra edición) → el resultado.
  🔴 **«Sin like» lo decide `contains`, NO la caché de me gusta**: la caché puede ir atrasada o estar vacía, y un «te falta el like» falso
  invitaría a likear dos veces. **Si `contains` tira, se para ahí**: «Spotify no ha contestado al preguntar qué canciones tienen like. No se
  ha marcado nada como «sin like».» con el error crudo, y **ninguna** lista (un repaso a medias se leería como resultado, la lección de v=154).
- **La regla, pura: `util/repaso-likes.js`** (sin red, DOM ni IndexedDB). **Repasable** = pista (`type` 'track' o sin `type`) con id de 22
  `[a-zA-Z0-9]`, no local (`is_local` ni uri `spotify:local:`), una vez por id (la primera aparición, en el orden de la playlist). **Saltadas**,
  contadas por motivo: `local`, `episodio` (también audiolibros y capítulos), `sin-id`, `repetida`; la vista dice cuántas y por qué
  («No se repasaron K: J archivos locales y L episodios, que no se pueden marcar con like desde aquí.», solo las partes que no son 0; y
  aparte «R estaban repetidas en la playlist y se cuentan una vez.»). **Otra edición**: un like de la caché con la MISMA
  `identidadDeCancion(nombre, artista principal)` (importada de `likes-de-la-obra.js`, la regla de v=371) y otro id: un remaster cuenta, un
  directo, un acústico o un remix no. Esas filas van **sin marcar** con «Ya tienes like en otra edición («<álbum>»).» (se pueden marcar a mano).
- **El resultado**: la cabecera («Las N canciones de «w five» tienen like.» / «A M de las N canciones de «w five» les falta el like.», con
  singulares), las líneas de arriba, «Marcar todas» / «Ninguna» y **«Dar like a N»** (`#repaso-like-btn`), y las faltantes con
  `renderTrackRow` dentro de un `<label class="repaso-fila">` con su `input.repaso-check` delante (sin acciones internas: no hace falta el
  `preventDefault` de v=164). Sin caché de me gusta, la línea de `avisoSinLikesHtml()` y todas marcadas.
- **«Dar like a N»**: `confirmModal` («Dar like a N canciones» / «Se añaden a tus me gusta de Spotify. No se cambia nada de la playlist.»);
  `anadirLikes(entradas, { origen: '#repaso-likes' })` con la pista adelgazada y su álbum (la forma de la caché); y **después, `contains` con
  las mismas** para ver que quedaron. Las confirmadas salen de la lista y la cabecera se recalcula; con todo confirmado, toast verde «N
  canciones con like.». Las que no aparecen se quedan, marcadas, con un toast amarillo «Spotify ha aceptado dar like a N, pero M todavía no
  aparecen. Vuelve a repasar en un rato.» (no se afirma que falló: **no se sabe si `contains` va retrasado después del `PUT`**, nadie lo
  midió con la Spotify real). Si la verificación tira, toast amarillo «No se ha podido comprobar si quedaron con like: …» y la lista como
  estaba; si `anadirLikes` tira, toast rojo «No se pudo dar like: …» y las marcas se quedan. Dos clics = una escritura (la bandera, en el
  mismo paso del clic, antes de la confirmación).
- **Vigencia de ruta** (`vigilarRuta()`, v=174/v=195): después de cada `await`, con la ruta ya no vigente, `return` sin tocar el DOM; la
  escritura en vuelo termina pero sin DOM ni toasts. (La barra de progreso, global, se queda hasta su cierre por inactividad, como en `#sync`.)
- **Lo que NO hace**: no borra nada, no saca nada de ninguna playlist, no reordena, no repasa varias a la vez, no recuerda la elegida (ningún
  `localStorage` ni IndexedDB nuevo). **Ninguna hoja de CSS cambió** (estilo en línea con `--color-text-secondary`; botones `btn-secondary`,
  nada de blanco sobre el acento). `api.js`, `likes-de-la-obra.js`, `playlist-add.js`, `components.js`, `sync.js`, `wthree.js` y
  `playlist-picker.js`, byte a byte como en `5fed848`.
- **Contraste** de los textos nuevos (la línea de arriba / las saltadas / la de otra edición), fondo compuesto: Violeta 6,99 / 6,36 / 6,99 ·
  Ámbar 6,87 / 6,20 / 6,87 · Aguamarina 6,82 / 6,27 / 6,82 · Papel 6,51 / 7,08 / 6,51; el peor, Ámbar saltadas, 6,20.
- **Costo**: abrir = `/me` + `/me/playlists` en frío, **0** en caliente; «Repasar» = 1 snapshot + `ceil(N/100)` items + `ceil(R/40)` `contains`;
  «Dar like a M» = `ceil(M/40)` `PUT` + `ceil(M/40)` `contains`; cancelar = 0. Ver la tabla de costos.
- ⚠️ `toLocaleString('es-ES')` **no agrupa cuatro cifras** (ICU: 1234 → «1234», 12345 → «12.345»): el encargo decía «1.234». Los números van
  con `toLocaleString('es-ES')` igual que en el resto de la app; el test afirma lo que da.

Guardas: **`tests/repaso-likes.test.mjs`** (`RAIZ_T153`; el módulo REAL con datos inventados: clasificar, faltantes, otra edición, el nombre por
defecto, los textos; y la lectura estática: la vista no importa nada que borre ni pide `DELETE`, llama a `vigilarRuta`, `render()` no repasa, y los
siete módulos de arriba byte a byte contra `git show 5fed848`). Contra `5fed848`, rojo en **23 de 30** (con assert, no con un `import` que revienta);
verde, **78 de 78**. Y el banco **`tests/banco/repaso-likes.html`** (+ `-caso.html` y `-datos.mjs`, en `prepush`): la app entera con la Spotify
simulada, un usuario que no es el owner y tres playlists propias más una ajena, todo inventado; puertas A (abrir, y en caliente) · B (repasar) · C
(dar like) · D (cancelar) · E (`contains` en 500) · F (salir a mitad con los items retenidos: 0 cambios en la vista vieja) · G (contraste) · H (1366×591
y 390×844 sin desbordar); ningún `DELETE` en todo el banco; `?medir=1` vuelca sin afirmar. Contra `5fed848`, **3 de 3 rojas** en A («la vista
#repaso-likes no aparece … «? Página no encontrada»»); con v=389, **10 de 10 verdes**, reloj virtual 29.193-29.415 ms (dentro de los 45 s por
defecto: sin `PRESUPUESTO`). Con 0 rojas en 10, la tasa puede ser hasta 3/10 (la regla del tres). Ningún candado ajeno cambió (`app.js` no tiene
`sha256` fijado en ningún test; las hojas no se tocaron). ⚠️ `guardar-verificado` (punto 7) exige que **solo `api.js` escriba `library/contains`**
fuera de comentarios: el primer `npm test` dio rojo por un texto de `console.warn` de la vista que nombraba la ruta. Se cambió el texto, no el
candado.

## El botón de orden elegido, con anillo (tanda 152, v=388)

`.sort-btn.sort-active` (`components.css`, en su lugar, dentro del bloque `/* T152 (v=388): `) ya no pinta blanco sobre el acento: va con el
molde de «Solo los de tu biblioteca» (`.btn.listened-chip-biblioteca.is-on`, v=363), su vecino en la fila: `background: var(--color-surface)`,
`color: var(--color-text)`, `border-color` y `box-shadow: 0 0 0 2px` del acento. Alcanza a los botones «Ordenar por» de **`#listened`** (seis),
**`#byartist`** y **`#genre`** (tres cada una); nadie más usa la regla. `#sk-toggle-hidden` y `#zp-toggle-hidden` llevan `sort-active` SIN
`sort-btn`: la regla no los alcanza y no se tocaron (en `PENDIENTES.md`).

- **Por qué por AFUERA aquí y `inset` en la T151**: medido por geometría (un `<style>` de prueba con el anillo de afuera, la franja de 2 px
  muestreada cada 0,5 px contra los recortes de `overflow` y los elementos que se pintan después), en las tres vistas la fila no tiene
  ningún ancestro con `overflow` y deja 6 px entre botones: se ve el **100 %** del anillo en los 12 botones. En la T151 los chips iban en un
  `.disco-chip-group` con `overflow: hidden` y pegados: del de afuera se veía el 0-19 %. Y así el elegido y el chip de la biblioteca hablan
  el mismo lenguaje.
- **Lo que hay detrás de la fila** es `--color-bg` del `body` (ningún ancestro tiene fondo; medido en las tres). El botón es OPACO
  (`--color-surface`): el texto no se compone con lo de atrás; el anillo sí se mide contra `--color-bg`.
- **Contraste del texto** (elegido / sin elegir; el banco y el test dan lo mismo):
  | preset | antes (blanco sobre el acento) | después |
  |---|---|---|
  | Violeta | 5,70 / 15,82 | 15,82 / 15,82 |
  | Ámbar | **2,84** / 15,73 | 15,73 / 15,73 |
  | Aguamarina | **1,89** / 15,88 | 15,88 / 15,88 |
  | Papel | 7,10 / 17,60 | 17,60 / 17,60 |
  El texto del elegido es el mismo que el del no elegido: lo distinguen el borde y el anillo (como el chip de la biblioteca).
- **El anillo, medido y NO afirmado** (no es texto, la regla de v=363): contra `--color-bg` (lo real) Violeta 3,47 · Ámbar 6,96 · Aguamarina
  10,27 · Papel 6,54; contra `--color-surface` 3,15 · 6,28 · 9,43 · 7,10. Todos ≥ 3:1.
- **Sin `font-weight`, relleno, ancho de borde, ancho, margen ni `outline`**: medido en el banco, los 7 botones de la fila de `#listened` en el
  mismo rectángulo con «Recientes», con «A-Z» y de vuelta, y la fila en 1 renglón. **Ninguna clase nueva**: la regla se cambió en su sitio y
  le gana a `.btn-secondary:hover` (misma especificidad, 0,2,0) por ir DESPUÉS en la misma hoja; `main.css` no redefine ninguna de las dos (lo
  vigila el test).
- **Costo: 0 peticiones** al cambiar de orden (medido: ni a la simulada, ni a `/data/`, ni a otro host). Qué ordena cada botón no cambió:
  `listened.js`, `by-artist.js`, `by-genre.js`, `skips.js` y `zero-plays.js` byte a byte como en `a201195`. La tabla de costos no cambia.

Guardas: **`tests/sort-btn-anillo-t152.test.mjs`** (`RAIZ_T152`; la forma del de la T151: lee la regla y `PRESETS`/`expandTheme`, saca los colores
de la hoja; la conservación vuelve la regla T152 y el comentario de ~2536 a los de antes y compara con `git show a201195`). Contra `a201195`, rojo en
**9 de 28**; verde, **28 de 28**. Y el **caso F** del banco `listened-biblioteca`, que medía `.sort-btn.sort-active` «sin puerta» desde la tanda 122
y ahora la tiene: el elegido y uno sin elegir ≥ 4,5 en los cuatro presets con el anillo de 2 px por afuera, ningún botón se mueve ni cambia de
renglón, 0 peticiones; `?medir=f` vuelca sin afirmar. Contra `a201195`, **3 de 3 rojas** en F («ambar orden elegido 2.84:1 … aguamarina orden
elegido 1.89:1», sin anillo en los cuatro); con v=388, **10 de 10 verdes**, reloj virtual 42.409-43.156 ms (antes 42.808 con `?medir=f`; el
presupuesto de 90.000 no se tocó). Con 0 rojas en 10, la tasa puede ser hasta 3/10 (la regla del tres). `#byartist` y `#genre` no tienen banco
de orden: los cubren el test, `guard-ruta-vieja` y `generos-cache` (verdes). Cambió a propósito, con su comentario «T152»: el `sha256` de
`components.css`, de `756b20e7…` a `1eb80d47…`, en `guardar-tira-biblioteca`, `likes-sin-cargar`, `preview-siguiente-t136` (el texto del assert
pasó de «v=386» a «v=388») y `recs-un-artista-corte`; en `preview-pill-t144` y `recs-estilo-candado`, que comparan contra un commit viejo, la
regla T152 se vuelve a la de antes (el comentario corregido se va solo con el bloque T150 que ya quitaban).

**El comentario de `components.css`** de los chips de «📚 Por escuchar» (~2536) decía que `.disco-chip.is-on` pinta blanco sobre el acento:
ahora dice que fue así hasta v=386 y que desde v=387 va con tinte y anillo por dentro. El de `listened.js` ~1351 (el mismo error) **no** se tocó:
movería el hash de `listened.js` por un comentario (en `PENDIENTES.md`).

**No cambió**: qué ordena cada botón, sus textos, su orden, el toggle que vuelve a «Recientes», cómo se guarda el orden, `.btn-secondary`,
`.btn-secondary:hover`, `.btn.listened-chip-biblioteca.is-on`, `.disco-chip…`, `.covers-chip…`, `.porescuchar-chip…`, `.cal-anio…`, el foco
visible (el del navegador) y `main.css`.

## El chip elegido de Novedades y Descubrir, con anillo (tanda 151, v=387)

`.disco-chip.is-on` (`main.css`, en su lugar, dentro del bloque `/* T151 (v=387): `) ya no pinta blanco sobre el acento: `background:
var(--color-accent-tint)`, `color: var(--color-text)` y `box-shadow: inset 0 0 0 2px var(--color-accent)`. Alcanza a los cuatro grupos de
`#new-releases` (`#newrel-likes`, `#newrel-months`, `#newrel-kind`, `#newrel-orden`) y al `#disco-kind` de `#discover-artists`; nadie más usa
la clase. Es la misma cuenta que `.covers-chip.is-on` antes de v=290: el blanco no pasaba AA en Ámbar ni en Aguamarina.

- **Por qué `inset`**: los chips van dentro de un `.disco-chip-group` con `overflow: hidden`, pegados con un `border-left`. Medido en el banco
  (por geometría, con un `<style>` de prueba con el anillo de afuera de `.covers-chip.is-on`): del anillo de afuera se veía el **0 %** en el
  primer chip de cada grupo y el **13-19 %** en los demás (solo la franja izquierda, pintada sobre el chip anterior); arriba y abajo los recorta
  el grupo y la derecha la tapa el vecino. El de adentro se ve entero (98-100 % de la franja de 2 px). Es el anillo de `.wr-ap-fila.uno .b` (v=363).
- **Por qué el tinte**: con la superficie a secas el elegido se distinguiría solo por el texto y el anillo. El tinte es lo de `.cal-anio.is-on`.
- 🔴 **Detrás del chip NO está `--color-surface`**: `.disco-chip-group`, `.disco-controls`, `.disco-topbar` y `.main` no tienen fondo; el tinte
  (alfa 0,14) se compone sobre `--color-bg` del `body`. El encargo pedía la cuenta sobre `--color-surface`; el test mide las dos.
- **Sin `font-weight`, relleno, borde, ancho ni margen**: la barra de `#new-releases` entra en una fila a 1366 por poco (v=241). Medido en el
  banco: los 15 chips en el mismo rectángulo con cualquier elegido, la barra de 30 px y una fila a 1351.
- `.disco-chip.is-on` va DESPUÉS de `.disco-chip:hover` (misma especificidad): si se reordenan, el hover le gana al elegido (lo vigila el test).
- **Contraste del texto** (elegido / sin elegir), con el fondo compuesto sobre `--color-bg` (lo real; el banco y el test dan lo mismo):
  | preset | antes (blanco sobre el acento) | después | (el tinte sobre surface, la cuenta del encargo) |
  |---|---|---|---|
  | Violeta | 5,70 / 6,36 | 15,91 / 6,36 | 14,24 |
  | Ámbar | **2,84** / 6,20 | 14,82 / 6,20 | 12,94 |
  | Aguamarina | **1,89** / 6,27 | 13,63 / 6,27 | 12,11 |
  | Papel | 7,10 / 7,08 | 12,92 / 7,08 | 13,96 |
  El peor después: Ámbar sin elegir, 6,20 (no cambió).
- **El anillo contra el tinte, medido y NO afirmado** (no es texto, la regla de v=363): sobre `bg` (lo real) Violeta 3,17 · Ámbar 5,90 ·
  Aguamarina 8,07 · Papel 5,21 (el banco; el test da 3,17 · 5,92 · 8,09 · 5,22). Sobre `surface` Violeta daría 2,84.
- **Costo: 0 peticiones** al elegir un chip (medido: ni a la simulada, ni afuera, ni un recurso). Filtrar da lo mismo que en `fa16e80` (la misma
  firma de tarjetas en los 15 chips). La tabla de costos no cambia.

Guardas: **`tests/disco-chip-anillo-t151.test.mjs`** (`RAIZ_T151`; lee la regla de la hoja y `PRESETS`/`expandTheme` de `theme-panel.js`, saca los
colores de la regla, no los supone; la conservación vuelve la regla T151 a la de antes y compara con `git show fa16e80`). Contra `fa16e80`, rojo en
**10 de 28**; verde, **28 de 28**. Y el **caso T151** del banco `novedades` (A contraste en los cuatro presets, B `inset` y nada se mueve, C 0
peticiones; `?medir=t151` vuelca sin afirmar; siempre mide la premisa del anillo de afuera y la firma de tarjetas). Contra `fa16e80`, **3 de 3
rojas** en A («en ambar … 2.84:1»); con v=387, **10 de 10 verdes**, reloj virtual 80.961-81.595 ms (al empezar el caso, 75.094-75.727; el caso
cuesta ~5,9 s; presupuesto 120.000, no se tocó). Con 0 rojas en 10, la tasa puede ser hasta 3/10 (la regla del tres). `#discover-artists` usa la
misma regla y no tiene banco de chips: lo cubren el test y `ocultar-artista-disco` (verde). Cambió a propósito, con su comentario «T151»: el
`sha256` de `main.css`, de `0e12cfec…` a `8f4a7fb9…`, en `ficha-artista-play`, `guardar-tira-biblioteca`, `lluvia-dia-detalle`,
`likes-sin-cargar`, `preview-siguiente-t136`, `preview-player-t115`, `tamano-fijo-t130`, `skips-pill-t138`, `recs-un-artista-corte` y
`preview-adelantar-t137` (en cinco, el texto del assert pasó de «v=385» a «v=387»); en `likes-de-la-obra`, `preview-pill-t144` y
`recs-estilo-candado`, que comparan contra un commit viejo, la regla T151 se vuelve a la de antes.

**No cambió**: qué filtra cada chip, sus textos, su orden, lo que se guarda, `.disco-chip`, `.disco-chip:hover`, `.disco-chip-group`,
`.covers-chip`, `.porescuchar-chip`, `.cal-anio`, `.wrapped-year-tab`, `new-releases.js` y `discover-artists.js` (byte a byte). ⚠️ Dos
comentarios quedaron viejos (dicen que `.disco-chip.is-on` pinta blanco sobre el acento): `components.css` ~2531 y `listened.js` ~1351. No se
tocaron (moverían el hash de esas hojas en otros seis tests por un comentario): en `PENDIENTES.md`, para la próxima tanda que toque esos archivos.
➜ El de `components.css` se corrigió en v=388 (tanda 152); el de `listened.js` sigue.

## Filtro por tipo en «📚 Por escuchar» (tanda 150, v=386)

Una fila nueva debajo de `.porescuchar-barra` y encima de `#porescuchar-cuenta`: `<div class="porescuchar-tipos" role="group"
aria-label="Tipo">` con cuatro `<button type="button" class="porescuchar-chip" data-tipo aria-pressed>`, «Todo (N)», «Álbumes (N)»,
«EPs (N)» y «Singles (N)». Desde v=301 «Guardar single» guarda en la biblioteca de álbumes, así que ahí se mezclaban discos enteros con
singles de una pista. Novedades y Descubrir ya tenían estos chips (Novedades, desde v=166).

- **La regla**, en `util/por-escuchar-vista.js` (pura): `TIPOS_POR_ESCUCHAR`, `TIPO_POR_DEFECTO`, `ROTULOS_TIPO`, `tipoDe`,
  `coincideTipo`, `cuentasPorTipo` y un cuarto argumento opcional de `textoCuenta` («Singles: N de M.», «Singles con «x»: N de M.»,
  «Ningún single coincide con «x».», «No te queda ningún single por escuchar.»; M es siempre el total; sin tipo, o con «todo», lo de
  antes). `tipoDe` es **`releaseKind` de `util/release-size.js`, importada** (la regla de v=219: la de Novedades y Descubrir). **La API no
  tiene tipo «ep»**: `album_type` solo admite `album`, `single` y `compilation` (verificado en la referencia de la Web API el 12/12/2026,
  «Get Album» y «Get Artist's Albums»); un EP es un `single` de `EP_MIN_TRACKS` (4) pistas o más. Un `single` sin `total_tracks` cuenta como
  single.
- 🔴 **`tipoDe` le pasa a `releaseKind` SOLO `{ album_type, total_tracks }`, no el álbum.** En el objeto álbum crudo de `/me/albums`
  (lo que da `getSavedAlbums()`), `type` es el tipo de OBJETO y vale siempre `"album"`, también en un single; `releaseKind` mira `type`
  antes que `album_type` (en descubrir le llega un lanzamiento recortado con `type: album_type`, `discover-common.js:80`). Con el álbum
  entero, toda la biblioteca saldría «álbum». El encargo pedía `releaseKind(entrada.album)`: la premisa era falsa y se decidió con Ian el
  12/12. Los datos del test y del caso M llevan `type: 'album'` en todos los álbumes, como la API: pasarle el álbum entero da 11 rojos en el
  test y rojo en M1 del banco («Álbumes (40) · EPs (0) · Singles (0)»; medido a propósito y vuelto atrás). `releaseKind` y `EP_MIN_TRACKS`
  no se tocaron.
- **El anillo, no `.disco-chip`**: clase propia `.porescuchar-chip` (`components.css`, dos clases). El elegido (`.is-on` +
  `aria-pressed="true"`) con el molde de `.covers-chip.is-on` (v=290): `--color-surface` de fondo, `--color-text` de texto, `border-color`
  y `box-shadow: 0 0 0 2px` del acento. Los otros, `--color-text-secondary`. `.disco-chip.is-on` pinta blanco sobre el acento, que falla
  AA en Ámbar y Aguamarina: no se copió y no se tocó (en `PENDIENTES.md`). ➜ Desde v=387 pasa: ver «El chip elegido de Novedades y
  Descubrir, con anillo (tanda 151, v=387)». Contraste del texto contra el fondo compuesto (elegido / sin
  elegir): Violeta 15,82 / 6,36, Ámbar 15,73 / 6,20, Aguamarina 15,88 / 6,27, Papel 17,60 / 7,08; el peor, Ámbar sin elegir, 6,20.
- 🔴 **Elegir un chip no rehace nada**: `aplicarVista` esconde con `hidden = !coincide(e, texto) || !coincideTipo(e, tipo)`, las mismas
  tarjetas, ningún `<img>` nuevo, y vuelve arriba. Se combina con el buscador y el orden. La cabecera dice siempre el total; la cuenta
  sale con texto **o** con un tipo elegido. «Ya lo escuché» recalcula los números (`pintarCuenta()` → `pintarChips()`). «Actualizar»
  conserva el chip; mientras lee (y si falla) los chips van sin número y `disabled`, nunca con un «0» inventado. Con 0 álbumes, `disabled`.
  Un chip con 0 se puede elegir. Arranca en «Todo» al abrir: **ningún `localStorage`, IndexedDB ni estado nuevo**.
- **Costo: 0 peticiones** al elegir un chip. Abrir, «Ya lo escuché», «Escuchar» y «Actualizar» cuestan lo de siempre (ver la tabla de costos).
- **No cambió**: qué álbumes salen, cómo se leen, «Ya lo escuché», `coincide`, `ordenar`, `ORDENES_POR_ESCUCHAR`, `ORDEN_POR_DEFECTO` (su
  texto, igual que en eaf5ee5), `registro-escuchados.js` (byte a byte), `release-size.js`, los chips de Novedades y Descubrir.

Guardas: **`tests/por-escuchar-tipo-t150.test.mjs`** (`RAIZ_T150`; el módulo y `release-size.js` REALES, datos inventados; el
`textoCuenta` de eaf5ee5 sacado con `git show` en 108 combinaciones). Contra eaf5ee5, rojo en **42 de 59**; verde, **59 de 59**. Y el
**caso M** del banco `listened-biblioteca` (`?biblio=m`, 40 inventados con tipos mezclados; M1-M7, antes de M1 la conservación; `?medir=m`
vuelca sin afirmar). Contra eaf5ee5, **3 de 3 rojas** en M1 («los cuatro chips de tipo están (0: ninguno)»); con v=386, **10 de 10
verdes**, reloj virtual de 41.949 a 42.561 ms (sin M, 41.395; presupuesto 90.000, no se tocó). Con 0 rojas en 10, la tasa puede ser hasta
3/10 (la regla del tres). Cambió a propósito, con su comentario «T150»: el assert de imports de `por-escuchar-vista.test.mjs` (de dos a
tres, con el OK de Ian) y el `sha256` de `components.css`, de `b99340a5…` a `756b20e7…`, en `guardar-tira-biblioteca`, `likes-sin-cargar`,
`preview-siguiente-t136` y `recs-un-artista-corte`; en `preview-pill-t144` y `recs-estilo-candado`, que comparan contra un commit viejo,
se compara sin el bloque T150.

## Añadir a me gusta desde el modal de W-Three (tanda 149, v=385)

En el modal de un álbum de `#wthree`, la celda ♥ de una pista **sin like y con id** es ahora un botón,
`<button class="wthree-track-like wt-like-btn" data-like-id aria-pressed>`, con el corazón **hueco**. Lo pinta `celdaCorazon(t)` en
su tercera salida. Marcarla deja el corazón hueco en el acento (mezclado un 20 % hacia `--color-text`) y le pone a la fila
`.wthree-track-sumar` (un `outline` del acento por dentro: no gasta alto ni pisa el `box-shadow` de las sugeridas). El pie suma
`#wt-like` («Añadir 1 a me gusta» / «Añadir N a me gusta», `btn btn-secondary`, `hidden` sin marcas), entre `#wt-unlike` y `#wt-save`.
Al apretarlo: `confirmModal('Añadir a tus me gusta', …)` («Esto NO guarda el álbum…»), y `anadirLikes(entradas, { origen: '#wthree' })`
de `api.js`, con las entradas en la forma de la caché y `album: { id, name, images }`. El id es `a.albumId`, y si falta (los «Sin
picks»), `idLocalDelAlbum()` sobre el índice de me gusta, 0 peticiones. Al terminar bien: toast verde, la fila pasa a `liked =
likedById = true` y su celda al **mismo** botón de quitar que pinta `celdaCorazon`, el «♥ N en me gusta» del meta se reescribe (también
desde 0, detrás de «en w-three») y se rehacen `likedIndex` y `renderBuckets`. Si tira: toast rojo «No se pudieron añadir a me gusta: …»,
las marcas se quedan.

- **Sin id**: el `<span>` vacío de siempre. **La «otra versión»** (`liked` sin `likedById`): el `<span>` con su título, sin «añadir»
  (sería un duplicado de otra edición, la regla de v=371). **El like propio**: el botón de quitar de siempre.
- **Por qué no se reusó `wireAnadirLikes`** (`album-card.js`): es otra UI (otra fila, otra barra, otro contador). Lo que se reusa es
  la REGLA, `anadirLikes()` (la ruta, el lote de 40, la caché con la marca y la época de v=345/v=348). `wthree.js` sigue importando
  de `album-card.js` solo `openAlbumCard`, y no usa `.album-modal-like-add` (la regla de v=219: el look se copió en `main.css`).
- **El botón de quitar de una fila recién añadida se RECONECTA**, no hay delegación: `wireQuitarLikes` devuelve `{ pintarBoton,
  conectar }` y la función nueva, `wireAnadirLikesWthree`, llama a `conectar(nuevo)`. Así los botones de siempre se conectan
  exactamente como en v=384.
- **Las dos marcas conviven** y cada botón escribe solo las suyas. Comparten un objeto `escritura = { activa, repintar }`: mientras uno
  escribe, el otro queda `disabled`. **Dos clics = una escritura** (la bandera se pone en el mismo paso del clic, antes de la
  confirmación). Con el modal cerrado o fuera de la ruta y la escritura en vuelo, la escritura termina pero no se toca el DOM ni se
  muestran toasts (`isConnected` después del `await`, v=174). `likedIndex` se rehace igual.
- **No cambió**: quitar de me gusta (el mismo `borrarLikesVerificado`, la misma confirmación), el «+» de añadir a una playlist, el
  pick y «Guardar cambios», ni el modal con todas las pistas ya likeadas (su HTML es el de 6d453c2).
- **Contraste del corazón** contra la fila (sin marcar / marcada): Violeta 5,83/4,00, Ámbar 5,64/6,71, Aguamarina 5,67/9,22, Papel
  5,99/7,45; el peor, Violeta marcada, 4,00. Con el acento puro, Violeta marcada daba 2,89: por eso la mezcla. ⚠️ El ♥ LLENO de
  siempre (`.wthree-track-like`, acento puro) da esos mismos 2,89 en Violeta: viene de antes y no se tocó (en `PENDIENTES.md`).
  ➜ Desde v=390 pasa: ver «El ♥ lleno de W-Three, a 3:1 (tanda 154, v=390)».
- **Costo**: `ceil(N/40)` `PUT /me/library` al confirmar, 0 al cancelar (ver la tabla de costos).

Guardas: **`tests/wthree-anadir-likes-t149.test.mjs`** (`RAIZ_T149`). Carga el `wthree.js` REAL como `data:`, con un `export` de
`openAlbumModal` agregado, con `dobles/loader-t110.mjs` y un DOM mínimo nuevo, `tests/dobles/dom-mini-t149.mjs` (no hay jsdom ni
red). `anadirLikes` es un doble que registra y corre el `anadirLikes` REAL extraído de `api.js`. Contra 6d453c2 da rojo en **58 de
86**; verde, **86 de 86**. La conservación compara contra el `wthree.js` de 6d453c2 sacado con `git show`. La otra guarda es el
banco **`tests/banco/wthree-me-gusta.html`** (+ `-caso.html` y `-datos.mjs`, en `prepush`), con las puertas A-E: la app entera como
el owner, con una «w three» inventada. Contra 6d453c2 dio **3 de 3 rojas** en B (no hay botón); con v=385, **10 de 10 verdes**,
con 3.348-3.689 ms de reloj virtual. Con 0 rojas en 10, la tasa puede ser hasta 3/10 (la regla del tres).
Cambió a propósito, con su comentario «T149»: el `sha256` de `main.css`, de `3f96a878…` a `0e12cfec…`, en `preview-adelantar-t137`,
`preview-player-t115`, `tamano-fijo-t130`, `lluvia-dia-detalle`, `ficha-artista-play`, `skips-pill-t138`, `likes-sin-cargar`,
`guardar-tira-biblioteca`, `recs-un-artista-corte` y `preview-siguiente-t136`. En `likes-de-la-obra`, `preview-pill-t144` y
`recs-estilo-candado`, que comparan contra un commit viejo, se compara sin el bloque T149. El doble a mano
`dobles/catch-92b-wthree-doble.mjs` suma `anadirLikes` (sin red).

## Mientras busca, el anterior se calla (tanda 148, v=384)

Al tocar el ▶ de OTRA tarjeta (`togglePreview`, la rama de una clave nueva), el preview anterior, sonando o en pausa, se corta
**antes** de `showPillAudio('Buscando preview…', …)` con una función interna, `cortarAudioAnterior()` (no exportada). La función
hace `clearStallTimer()`, pone `pausadoPorUsuario` en `false` y `audioPlaying` en `false` a mano, llama a `audio.pause()` y a
`audio.removeAttribute('src')`, y deja `lockedKey` y `hoverStartedKey` en `null`. **No emite ni esconde el pill**: eso es
`stopPreview()`, que emitiría `key: null` y soltaría la cola de «siguiente». El único `emit()` es el de la búsqueda, que ahora sale
`{ key: nueva, playing: false }`. `audioPlaying` baja ANTES del `pause()`: en los dobles el `pause` llega en el mismo turno, y así
su `setAudioPlaying(false)` no emite con la clave vieja; en Chrome llega en otro turno y tampoco emite.

Hasta v=383, el preview anterior seguía sonando mientras se buscaba el nuevo, y la búsqueda avisaba `{ key: nueva, playing: true }`:
la tarjeta nueva pintaba ⏸ sin tener nada. Con el anterior **en pausa** no volvía a sonar (`showPillAudio` ya bajaba
`pausadoPorUsuario`), pero **el `<audio>` conservaba el `src` de A** mientras buscaba. La condición del `.loading` de la 147 se queda
igual. Ninguna firma cambió, ni los ocho exports, ni la forma de `previewchange`. La cola de «siguiente» tampoco cambió: su listener no
mira `playing`. **El hover sigue igual**: `hoverIn` con otra clave busca con el audio viejo sonando (otro camino, FUERA).
**Cuesta 0 peticiones: la tabla de costos no cambia.**

Guardas: `tests/preview-busca-corta-t148.test.mjs` (`RAIZ_T148`). Contra `fe1a8a0` da rojo en 9 de 35; verde, 35 de 35. El rojo
fuerte es el caso 1 (A sonando: el `<audio>` sigue sin pausa y llega `playing: true` con la clave de B). Los casos 2 y 3 (A en
pausa por la tarjeta y por el pill) dan rojo solo por el `src`; su «ningún `play()`» es conservación y da verde también contra
`fe1a8a0`. La otra guarda es la puerta F del banco `skips-pill`: A en pausa, ▶ en el tercer tema con la búsqueda de iTunes retenida
(un `rutaExterna` async del propio caso) y ▶ otra vez mientras busca. Dio **3 de 3 rojas contra `fe1a8a0`**, solo por el `src` de A,
y **10 de 10 verdes** con 3.498-3.783 ms de reloj virtual. Con 0 rojas en 10, la tasa puede ser hasta 3/10 (la regla del tres).
Cambió a propósito, con su comentario «T148»: el 4d de `preview-pausa-tarjeta-t147` (antes afirmaba «buscando, el `<audio>` conserva
el `src` anterior») y el `sha256` 7i de `skips-pill-t138`.

## El ⏸ de las tarjetas pausa (tanda 147, v=383)

Con un preview SONANDO y fijado, el ⏸ de la tarjeta, fila o ficha que lo lanzó (`togglePreview`, rama `lockedKey === key`) lo **pausa**
como el ⏸ del pill: la misma clave, el pill a la vista con `.is-paused`, la barra donde quedó, y el ▶ de la misma tarjeta lo sigue desde
ahí (la rama de v=357) sin volver a buscar. Devuelve `false`, que los 11 llamadores ya pintaban como ▶. Hasta v=382 llamaba a
`stopPreview()`: cerraba el pill y el ▶ arrancaba de cero. **Con el embed, o todavía buscando, para como antes.** «Buscando» es el
`.loading` del pill y no «sin `src`»: mientras busca, el `<audio>` conserva el `src` del preview anterior y, con solo la condición de
`alternarPausa()`, el ⏸ de una tarjeta que busca pausaría el audio viejo. La pausa vive en UNA función interna, `pausar()` (más
`hayAudioPausable()`, la condición de siempre), que usan `alternarPausa()` y `togglePreview`; ninguna firma, ni los ocho exports, ni
`previewchange` (una pausa sigue siendo «misma clave, `playing: false`»), ni la cola de «siguiente» (una pausa no emite `key: null`).

Los textos de sonando dicen «Pausar»: `TITULO_PAUSA` y el aria-label de `track-card-row.js`, `#recs`, `#similar`, las filas de la ficha
de artista («Pausar preview de <tema>»), y `tc:` / `ac:` («⏸ Pausar»; al abrir la ficha, solo si `playingKey()` es la suya **y**
`isPlayingAudio()`; en pausa, o entre el `src` y el primer `play`, «▶ Preview»). El ✕ del pill sigue siendo «Parar preview» y para. Ningún ícono ni CSS cambió.
**Pausar cuesta 0 peticiones: la tabla de costos no cambia.**

Guardas: `tests/preview-pausa-tarjeta-t147.test.mjs` (`RAIZ_T147`; rojo contra `626e839` en 10 de 34, verde 34 de 34) y la puerta E del
banco `skips-pill` (⏸ y ▶ en la misma tarjeta: pausa en 0:12 y sigue desde 12 sin un `src` nuevo; el caso ahora dobla también `pause`,
`paused`, `currentTime` y cuenta las asignaciones de `src`): **3 de 3 rojas contra `626e839`, 10 de 10 verdes**, 2.674-2.929 ms de reloj
virtual. Con 0 rojas en 10, la tasa puede ser hasta 3/10 (la regla del tres). Lo que cambió a propósito, con su comentario «T147»: A10 de
`preview-player-t115`, el [13] de `preview-siguiente-t136` («el mismo ▶ otra vez: pausa»), los textos de `ficha-artista-play` y de los
bancos `siempre-y-play` (cuyo caso ganó un `pause` doblado: con el `play()` doblado el `<audio>` real nunca suena y no avisaba la pausa) y
`skips-pill`, y los `sha256` 7h (`track-card-row.js`) y 7i (`preview-player.js`) de `skips-pill-t138`.

## El lote «Guardar» corta al primer 429 (tanda 146, v=382)

`spotifyFetch` (`api.js`) suma la opción **`_max429`**: el tope de reintentos del 429 que no es de `/search` (`options._max429 ??
maxRetries`). Con 0 tira al primer 429 con «Spotify ha cortado por exceso de peticiones (429).» y `err.status = 429`; el 5xx y el corte de
red siguen con `maxRetries`. **No `_maxRetries: 0`**: cortaría también un 500 pasajero. `saveAlbumsToLibrary`, `albumsInLibrary` y
`guardarLanzamiento` aceptan `opciones` y las pasan tal cual; **solo `wireLoteGuardar` pasa `{ _max429: 0 }`**. Las tarjetas, la ficha de
`#similar` y todo lo demás, igual que en `79152ba` (el caso 4 de `guardar-lote` sigue dando 6 PUT con el «Guardar álbum» de una tarjeta).

Medido en el banco `novedades`, caso T142, puerta C (datos inventados): **antes** (`79152ba`, 3 de 3) 6 PUT del segundo, **25.040 ms** de reloj
hasta el corte y 100.846-101.066 ms el banco entero; **después** (10 de 10 verdes) **1 PUT**, **18-46 ms** y **75.757-76.254 ms**. Con 0 rojas en
10, la tasa puede ser hasta 3/10 (la regla del tres). Guardas: `tests/lote-429-sin-espera.test.mjs` (`RAIZ_T146` para otra copia; rojo contra
`79152ba` en 9 de 22) y `guardar-lote` (los `sha256` de la sección 9 al texto nuevo). Candados de texto que cambiaron por la firma con
`opciones`: `guardar-album-ficha` y `guardar-verificado`.

## El banco `escrituras` espera lo que usa (tanda 145)

Solo el banco, sin cambiar `src/` ni v=381. En `b87436de`, `escrituras.html:213` esperaba el toast del álbum, pero la acción todavía
podía tener pendiente su `cerrar()` (`similar-artists.js:399-400`). El banco quitaba la ficha a mano (:223) y abría el single; aquel
`closeTop()` pendiente cerraba la ficha nueva, y :234 pasaba una raíz nula a `botonConTexto`. Las esperas de :190 y :230 ya existían.
Ahora espera que la pila quede vacía tras guardar el álbum, antes de abrir el single, y limpia mediante `closeAll()`, sin quitar nodos
por fuera de la pila. `$$` y `botonConTexto` informan el selector de la raíz y el paso; el banco deja su reloj virtual al terminar.

Antes: **4 de 20 rojas** sobre la base intacta. Causa forzada: **10 de 10 rojas**, mismo error, y **10 de 10 verdes** con el arreglo.
Después: **30 de 30 verdes**, 425–2404 ms virtuales, con el presupuesto de siempre (45000 ms). Con 0 rojas en 30, la tasa puede ser
hasta **3/30 = 10 %**, por la regla del tres: no es «tasa cero». Ninguna afirmación de escrituras cambió; la tabla de costos tampoco.
Regla para los bancos: **«nunca una raíz que puede ser `null`: esperar el elemento y, si no aparece, decir cuál»**; también esperar
que termine el cierre anterior antes de abrir otra ficha. No se añadieron esperas por tiempo, reintentos ni presupuesto.

## Stack
- HTML + CSS + JS vanilla, sin frameworks
- Auth: Spotify Authorization Code Flow con PKCE
- Deploy: GitHub Pages
- Cache: localStorage con TTL 24h

## Decisiones de API (junio 2026 — post migración feb 2026)
- GET playlist items: `/playlists/{id}/items` (NO `/playlists/{id}/tracks` — da 403)
- POST/DELETE playlist items: `/playlists/{id}/items` (NO `/playlists/{id}/tracks`)
- playlist items response: `items[].item` (NO `items[].track`)
- saved tracks (GET /me/tracks) sigue usando `items[].track`
- Remove from library: `DELETE /me/library?uris=spotify:track:{id},...` (NO `DELETE /me/tracks` — da 403)
  - Máximo 40 URIs por request, usa query params (no body)
- Save to library: `PUT /me/library?uris=spotify:track:{id},...` — **por QUERY, igual que el DELETE** (verificado en vivo 2026-08-15: body `{ids}` y body `{uris}` dan 400 «Missing required field: uris»; el query da 200). Hasta v=142 `saveToLibrary()` mandaba `{ids}` en el body, así que «+ Biblioteca» de #discover-artists y #new-releases fallaba siempre. Chunks de 40, como el DELETE.
- **Guardar un ÁLBUM**: `PUT /me/library?uris=spotify:album:{id}` — **verificado en vivo 2026-08-18** con el ciclo completo sobre «Kind Of Blue» (`GET /me/albums` 33 → 34 → 33). `PUT /me/albums` da **403** en las DOS formas (body `{ids}` y query `?ids=`), y `GET /me/albums/contains?ids=` también da 403: para preguntar va `GET /me/library/contains?uris=spotify:album:{id}` → `[bool]`. `GET /me/albums` sí vive (lectura, paginado, con `added_at`). **La regla general**: `/me/library` es la ruta UNIFICADA post-migración y lo que cambia es el TIPO de la uri, no la ruta; las rutas por recurso (`/me/tracks`, `/me/albums`) quedaron para leer. Chunks de 40 como el resto. Ojo: **guardar el álbum NO likea sus pistas** y likear las pistas NO hace aparecer el disco en `/me/albums` — son dos escrituras distintas, y hasta v=147 la app tenía un solo botón («+ Biblioteca») que hacía lo segundo con nombre de lo primero. **Desde v=301 «Guardar single» usa este mismo `PUT`** (un single es un objeto álbum; `guardarLanzamiento()` de `features/discover-common.js` ya no decide por tamaño ni pide el tracklist): ⚠️ **con un lanzamiento de tipo `single` NO está verificado en vivo**, solo contra la Spotify simulada (`tests/banco/escrituras.html`, «F.3 bis»). Hasta v=300 un single iba a la playlist «fonoteca · sin escuchar».
  - 🔴 **Desde v=365 (tanda 128) «guardado» solo si Spotify dice que está.** Hasta v=364 `guardarLanzamiento()` daba por bueno el 200 del `PUT` sin preguntar nada. Ahora, después del `PUT`, pregunta con **`albumsInLibrary([al.id])`** (`api.js`, la de siempre; ninguna función nueva) y **tira** si no lo confirma: con `false`, «Spotify ha aceptado guardar «<nombre>», pero todavía no aparece en tu biblioteca de álbumes. Compruébalo en Spotify antes de volver a intentarlo.»; si la pregunta falla (red, 500, 429, respuesta corta o larga), «No se ha podido comprobar si «<nombre>» ha quedado guardado en tu biblioteca: » + el error crudo. Sin nombre, «el lanzamiento». El error crudo de cualquiera de los dos va a `console.warn('[guardar] …', e)`. Los tres llamadores (`saveAlbum` de `#new-releases`, `saveAlbumToLibrary` de `#discover-artists`, `guardarAlbumDeFila` de `#similar`) **no cambiaron**: ya pintaban en rojo lo que se tirara y devolvían el botón a su texto. ⚠️ Lo pintan con su prefijo de siempre («Error al añadir: » / «Error al guardar: »), que delante del «todavía no aparece» se lee más fuerte que el texto: anotado en `PENDIENTES.md` («Tanda 128»). **Sin reintentos y sin esperas**: 🔴 **no se sabe si `contains` va retrasado justo después del `PUT`** (como el `snapshot_id` de las playlists); nadie lo midió con la Spotify real. Si va retrasado, la app dirá «todavía no aparece» de algo que sí quedó, y por eso el texto no afirma que falló. Volver a apretar es seguro: el `PUT` es idempotente. Guardar cuesta **2** peticiones (ver la tabla de costos). Guardas: `tests/guardar-verificado.test.mjs` (los dos módulos REALES en Node con `dobles/loader-t110.mjs`; rojo contra v=364 en 21 de 30) y el caso de la tanda 128 del banco `novedades` (contains `[false]` → toast rojo, «Guardar single» y la tarjeta se queda).
  - **La lectura y su caché**: `getSavedAlbums()` (`api.js`) pagina `GET /me/albums?limit=50` (tope 40 páginas) con 60 min de caché en **`saved_albums_v2`** (desde v=364; hasta v=363, `saved_albums_v1`), que **no lleva el uid**. **Desde v=363 el cambio de usuario la borra** (`revisarCambioDeUsuario()`, sin esperar, como las de al lado: queda una carrera de milisegundos, en `PENDIENTES.md`), y **desde v=364 borra las dos claves**, la de hoy y la `v1`. La usan el filtro de descubrir y el chip «Solo los de tu biblioteca» de `#listened`. 🔴 **Desde v=364 devuelve la biblioteca ENTERA o TIRA** (tanda 127): una página que no es un objeto con `items` como array (el `null` que da `spotifyFetch` con un 200 que no es JSON, con un 204 o con un cuerpo vacío, o un objeto sin `items`) tira «La biblioteca de Spotify devolvió una respuesta que no se puede leer (página N).» y **no guarda nada**; la caché se escribe solo si se leyeron todas las páginas. Una biblioteca vacía de verdad es `[]`, se guarda y **no es un fallo**. `spotifyFetch` no se tocó. La clave cambió porque una `v1` escrita por la versión anterior puede ser un `[]` falso (o una mitad) todavía vigente. Si se llega al tope de 40 páginas con `next` puesto, se guarda igual y avisa por `console.warn('[biblioteca] …')` (el tope, sin arreglar, en `PENDIENTES.md`). Quién la lee: el chip (tira → la línea de fallo; `[]` → se aplica y dice «0 de M»; items sin ningún `album.id` → fallo) y `buildFilterContext()` (ver «Los filtros de descubrir…»). Guarda: `tests/biblioteca-lectura.test.mjs` (el `api.js` y `discover-filters.js` REALES en Node, `dobles/loader-t127.mjs`; rojo contra v=363 en 38 de 66) y los casos H e I del banco `listened-biblioteca`.
  - 🟩 **Desde v=372 (tanda 135) un guardado CONFIRMADO tira `saved_albums_v2`**: `guardarLanzamiento()`, solo cuando `albumsInLibrary` dio `true`, llama y espera a **`olvidarBibliotecaGuardada()`** (`api.js`, nueva: un `idbDel` de esa clave y nada más; `saved_albums_v1` no se toca). El chip «Solo los de tu biblioteca» y «📚 Por escuchar» de `#listened` lo ven al instante, sin esperar los 60 min ni recargar; la próxima lectura va a la red. **Un guardado que falla (el `PUT`, el `contains` o un `[false]`) no toca nada.** Si el borrado tira, el guardado sigue siendo un éxito (el disco sí quedó en Spotify): `console.warn('[guardar] …')` con el error crudo y el toast verde de siempre. El guardado sigue costando **2** peticiones. El contexto de los filtros de descubrir (`ctxCache`) **no** se toca: ver «El cruce por id (v=370)». Guardas: `tests/guardar-tira-biblioteca.test.mjs` (`discover-common.js` y `api.js` REALES con `dobles/loader-t110.mjs`; `RAIZ_T135` para otra copia; rojo contra v=371 en 10 de 29) y las puertas A, B y C del caso T135 del banco `novedades`.
- **`GET /me/playlists` trae también las que SEGUÍS, y las ajenas están 403 para leer sus items.** Medido en vivo el 2026-08-23: 97 playlists en total, 41 propias, 56 ajenas, y `GET /playlists/{id}/items` de una ajena devuelve 403 (8 de 8 probadas). Cualquier barrido que recorra playlists tiene que filtrar por `owner.id === me.id` ANTES de pedir items, o gasta una request condenada al catch por cada ajena. El filtro compartido es `getOwnPlaylists()` de `util/playlist-add.js` (lo usan #dedupe, el picker de «Añadir a playlists» y, desde v=153, #zombies — que hasta entonces escaneaba las 97 y no terminaba nunca). Medido en #zombies con las 42 propias: **431 s la primera pasada** (caches de items fríos, se baja cada playlist entera con 600 ms de sleep entre páginas) y **20,4 s la segunda**, validando por snapshot contra el cache de IDB. O sea que el cuello de botella que queda no es el filtro sino el primer barrido.
- **Likes sin NINGÚN metadato** (los ex «0000 · Unknown» de #versions, 6 en la biblioteca de Ian): `/me/tracks` los devuelve con `name`, `artists[0].name` y `album.name` en **cadena vacía**, `duration_ms: 0`, `is_playable: false`, sin tapa y `release_date: "0000"`. Verificado el 2026-08-23: **NO son archivos locales** —la uri es `spotify:track:…` normal, así que se pueden añadir a una playlist y de hecho se hizo— y `GET /me/library/contains` los da por guardados. El nombre **no se puede recuperar por ningún lado**: `oEmbed` devuelve `title: ""` y `GET /albums/{id}` devuelve un álbum de «Various Artists» con `name: ""`, `release_date: "0000"`, sin tapa y con sus 14 pistas igual de vacías. Ojo con agruparlos: cualquier normalización por nombre+artista los manda a todos a la misma clave y los hace parecer versiones del mismo tema (era el bug de #versions hasta v=153, donde «Borrar sobrantes» habría borrado likes sin relación entre sí).
- Create playlist: `POST /me/playlists` (NO `POST /users/{id}/playlists`)
- Rate limit 429: esperar mínimo 5 segundos, Retry-After header no visible por CORS
- Endpoints deprecados (403): Audio Features, Audio Analysis, Recommendations, Related Artists, Featured Playlists, Get Several Albums/Artists, Get Artist Top Tracks, Get New Releases, GET /users/{id}, GET /users/{id}/playlists
- **Get Track / Get Several Tracks** (`GET /tracks/{id}`, `GET /tracks?ids=`): **403 confirmado 2026-07-25** (probado en vivo con token válido). NO usar para resolver tapas/metadata. Para tapas usar **oEmbed** (`https://open.spotify.com/oembed?url=spotify:track:{id}` → `thumbnail_url`, público sin auth) — así se hornean en data/listening-history.json. Ver [[spotify-web-historial-reproduccion]].
- **`preview_url`** en el objeto track: **REMOVIDO en la migración feb 2026** (confirmado 2026-07-29 con `/me/tracks?limit=5` en vivo — el campo ni siquiera aparece en la respuesta). Para reproducir 30s de preview usar el **embed iframe oficial**: `<iframe src="https://open.spotify.com/embed/track/{id}" width="100%" height="80">` — funciona sin auth, tanto para free como Premium. Usado en features/skips.js.
- **Previews 30s vía iTunes Search API** (v=88, 2026-07-29): `api/itunes.js` — `https://itunes.apple.com/search` con **CORS abierto** (`access-control-allow-origin: *`), sin auth ni key. El preview m4a arranca en el estribillo y NO suma plays al historial de Spotify. Cache en localStorage (`itunes_preview_cache_v1`, 600 entradas). Player global único en `ui/preview-player.js` (pill flotante + hover-play + evento `previewchange`). El embed iframe queda solo como fallback si iTunes no tiene el tema.
- **Match de previews contra TODOS los artistas del track** (v=142): `util/track-match.js` acepta una lista de artistas y da por bueno el candidato si coincide **cualquiera** (los umbrales y la regla de títulos cortos NO se tocaron). Dos motivos, los dos reales en VULTURES 1, acreditado al alias «¥$» (= Kanye West + Ty Dolla $ign): (1) contra «¥$» no matchea nadie, porque iTunes/Deezer lo listan como "Kanye West & Ty Dolla $ign"; (2) **«¥$» normalizado queda en la cadena vacía** (`normText` tira todo lo que no sea `[a-z0-9 ]`), así que cuando el ALIAS viene del lado del candidato —Deezer lista las pistas así— tampoco hay comparación posible: para eso está la igualdad exacta del nombre crudo. Además se prueban hasta 2 búsquedas por track (`preferredQueryArtists` manda primero un nombre buscable: «Kanye West CARNIVAL», no «¥$ CARNIVAL»). Medido en la app: VULTURES 1 pasó de **0/13 pistas con audio** (13 embeds) a **13/13** (11 Deezer + 2 iTunes). Los callers tienen que pasar `artists: [...]` — `artist` suelto sigue andando.
- **`GET /playlists/{id}?fields=snapshot_id`**: CONFIRMADO vivo (2026-07-29). `getAllPlaylistItems` lo usa para cachear items en IDB (`playlist_items_{id}`) validando por snapshot: si no cambió, carga instantánea; si nosotros escribimos, `updatePlaylistItemsCache` actualiza en el lugar (add/removeTracksFromPlaylist devuelven el snapshot nuevo).
  - ⚠️ **VA RETRASADO respecto a nuestras propias escrituras** (medido 2026-08-13). Justo después de un POST devuelve el snapshot **anterior**. Aquella medición decía 5-10 s, pero **re-medido el 2026-08-16 seguía viejo 40 SEGUNDOS después del PUT**: el retraso **no tiene cota conocida**. `/items` es correcto al instante. Por eso: (1) para cachear tras escribir, usar el snapshot que devolvió el POST, **nunca re-leerlo** (re-leerlo guarda el snapshot viejo con los items nuevos y corrompe el cache); (2) **no confiar en el cache validado por snapshot de una playlist recién escrita** — dentro de esa ventana valida contra contenido que ya cambió. `util/playlist-add.js` lleva un `escritasEnEstaSesion` por esto: sin ello el chequeo de duplicados daba por repetida una canción que ya no estaba y no la añadía; (3) **para saber si tus posiciones siguen válidas, no preguntes el snapshot: preguntá por las posiciones** con un `GET /items?offset=minPos&limit=N` dirigido (~600 ms, lo mismo que costaba el snapshot, y encima detecta ediciones de otro cliente). Es lo que hace W-Three desde v=147.
- **Cache de items: parchear, no borrar (v=147).** `updatePlaylistItemsCache(id, null, null)` hace `idbDel`. Llamarlo "para invalidar" al final de un flujo que se repite deja el cache borrado para siempre, y la operación siguiente se come un refetch entero — era el bug del guardado de W-Three (41 s el segundo guardado de la sesión, 39,6 s de ellos en 31 páginas). `util/playlist-cache-patch.js` aplica al array cacheado el mismo diff que se le mandó a Spotify: `patchPlaylistItems(items, { addItems, addInsertPos, removeUris, moves })`, en ese orden, y se guarda con el snapshot de la ÚLTIMA escritura. `applyMoveToItems` replica la semántica de `PUT /items` (`insert_before` exclusivo, corregido solo si el destino está después del origen). Para los items nuevos, `buildCachedItem(track, album)` arma la forma de la API — los campos que los lectores consumen de verdad son `uri`/`id`/`name`, `album.name` + `artists[0].name` (`util/album-heard.js`) y `album.images` (`features/covers.js`). Tests en `tests/wthree-cache-patch.test.mjs`.
- **`GET /me/top/{artists|tracks}?time_range=short|medium|long_term`**: **CONFIRMADO vivo (2026-07-29, 200 con token real)**. Usado en el Wrapped lite para users sin Extended Streaming History (wrapped.js `renderLite`). Scope `user-top-read` ya pedido.
- **Stats.fm API** (`api.stats.fm/api/v1`, CORS abierto, sin key): usada en Por género. Más endpoints investigados en /home/ian/fonoteca/consumido/STATSFM-API-2026-07-29.md (per-track stats actuales posibles vía `/search/elastic` → id interno → `/users/{u}/streams/tracks/{id}/stats`).
- **`/me/library/contains?uris=…`** (post-migración): CONFIRMADO vivo (2026-07-28). Devuelve `[bool, ...]`. El clásico `/me/tracks/contains?ids=…` está 403. **El máximo son 40 uris por request** (re-verificado en vivo 2026-08-28 con token real: 40 → 200; **41, 42, 43, 44, 45, 48, 49, 50 y 60 → 400 «Too many uris requested»**; 100 ni llega, da **414** porque se pasa del largo de URL). Mismo tope para `spotify:track:` y para `spotify:album:` — el 41 falla igual en los dos. O sea que es el mismo 40 que ya usan el PUT y el DELETE de `/me/library`: **`/me/library` entero va de a 40**. Decía «chunks de 50» y era falso — con 50 el request fallaba **siempre**. Usado en features/versions.js para verificación de borrados y en `albumsInLibrary()`, que **desde v=365 tiene llamador**: `guardarLanzamiento()` de `features/discover-common.js` (hasta v=364 no la llamaba nadie en `src/`). **CORREGIDO el 2026-08-28**: el número vive ahora en una sola constante, `LIBRARY_URIS_POR_REQUEST` (api.js), que usan los seis puntos que pegan a `/me/library` (los dos `contains`, el PUT y el DELETE de pistas, y el PUT y el DELETE de álbumes). **Lo que estuvo roto y por qué importa**: hasta esa fecha los dos `contains` iban de a 50, o sea que **fallaban siempre**, y el único llamador (`versions.js`) atrapaba la excepción y la reportaba con `console.warn` — que la extensión de Chrome no captura. Resultado: **todo borrado de más de 40 versiones se dio por verificado sin haberse verificado**, con toast verde. Ese es el patrón a no repetir: una verificación con un `catch` que deja seguir el flujo es peor que no tener verificación, porque da la misma cara que un resultado limpio. Ahora `checkLibraryContains()` tira también si la respuesta no trae exactamente un booleano por id, y `versions.js` aborta con toast rojo en vez de degradar.
- DELETE playlist items: body `{ items: [{uri}] }` (NO `{ tracks: [...] }` → da 400 "No uris provided")
- Campo `popularity` en `/me/tracks`: **removido en la migración feb 2026**. Confirmado 2026-07-17 con 9548 tracks reales → 100% null. No usar más. Chart de popularidad sacado del Dashboard en v=41.
- **Búsqueda** (`/search?type=album|track|artist`, con filtros `artist:"..."`): CONFIRMADO vivo (se usa en Similar y en Álbum similar v=45).
- `GET /artists/{id}/albums`: **el limit máximo bajó a 10** (re-verificado en vivo 2026-08-11: `limit` 11..20 devuelven 400 "Invalid limit", `limit=10` devuelve 200 y pagina bien con `next`/`offset` — Taylor Swift, `total: 112`). Antes (2026-08-05) 20 andaba. Nunca mandar `market=from_token`. Usado en `#discover-artists` y `#new-releases`. **Cuota propia (medido 2026-09-16, v=225): 429 `QUOTA_EXCEEDED` después de exactamente 100 requests en ~33 s (~20 artistas), y sigue en 429 más de 23 minutos. Es SOLO ese endpoint**: en el mismo minuto `/artists/{id}`, `/albums/{id}/tracks`, `/search` y `/me` dan 200. `Retry-After` ilegible (solo se leen `cache-control` y `content-type`). `getArtistAlbumsConFuente()` (api.js, v=226) va sin reintentos; ante 429 pone el nativo en **pausa de 5 min que se dobla** (tope 60) y mientras tanto usa `/search?q=artist:"X"&type=album`; ante 400/403 lo abandona para la sesión y lo dice en pantalla. **La app corta `/search` en 40** (`SEARCH_MAX_PAGES = 4`, no es la API: medido 2026-09-18, sin tope llega al 77 % del nativo y el tope real es `limit + offset ≤ 1000`), y **`/search` tiene su propia cuota**: 429 `QUOTA_EXCEEDED` tras ~700 requests, y la comparte toda la app. Desde v=229 cada discografía vive en la **base sin caducidad** `discover_disco_base_v1_{id}` (unión por id de Spotify, nunca por `albumKey`; ver `util/disco-base.js`), con su fuente y si está cortada, y `#new-releases` avisa cuántas lo están. **Nada puede borrar la base**: «Actualizar» tira solo el caché de escaneo y «Limpiar caché» la conserva; si agregás otro camino que borre IndexedDB, conservá el prefijo `DISCO_BASE_PREFIX` **y, desde v=300, `LOCAL_HISTORY_PREFIX` (`local_`, en `history-keys.js`)**: el historial que el usuario importó (ver «La importación "solo el detalle"»). La lista de lo que se conserva es una sola, `util/limpiar-cache.js`. Se mueve entre máquinas con «Exportar base» / «Importar base». El diagnóstico de la sesión se lee desde la pestaña: `sessionStorage.fonoteca_artist_albums_diag` (o `artistAlbumsDiag` exportado). **Desde v=310 lo gastado de esta cuota (y de la de `/search`) se ve además en el pie del menú**, sin abrir la consola: ver «📏 La cuota a la vista (v=310)». ⚠️ Con el `_maxRetries: 0` del nativo, un 429 tira ANTES de `avisarRateLimit()`, así que **`esperas429` no recibe los 429 del nativo** (quedan en `cambios`); el pie sí los cuenta.
- `GET /albums/{id}/tracks?limit=50`: **CONFIRMADO vivo (2026-08-16, 200 con token real)**. Lo usan W-Three (tracklist del modal por álbum), `#discover-artists` / `#new-releases` (pista representativa para el preview y para «+ Biblioteca») y, desde v=144, la **ficha de álbum**: sin el tracklist completo el ♥ marcaba todas las filas por igual, porque la lista eran solo los likes de ese disco. Ojo con el `albumId`: casi ningún llamador de `openAlbumCard()` lo trae (el mosaico, el Dashboard y el Wrapped mandan nombre + artista), así que hay que resolverlo. **Desde v=219 eso lo hace `util/album-resolver.js` y nadie más** — ver su sección más abajo; antes vivía en `album-card.js` y tenía un gemelo con `limit=1` dentro de `wthree.js`. Si no se resuelve, la ficha degrada a la lista vieja (solo likes, todos con ♥) **y ahora lo DICE en pantalla**, en vez de por `console.warn`.

## Skips crónicos: el veredicto NO va en el pipeline (v=146)
`scripts/gen-stats.py` emite **dato crudo**, no decisiones:
`{id: [ok, skip, fwd_ms[], close_ms[], gid]}`. El motivo es que decidir si un
`fwdbtn` fue un skip de verdad pide saber **qué porcentaje de la pista** se
escuchó, y eso necesita el `duration_ms`, que solo está del lado del navegador
(viene de los likes). El veredicto se arma en `src/js/features/skips.js`, con
tres toggles encendidos por defecto (juntar versiones / next al final no es
skip / cerrar cuenta como escucha).

- `gid` agrupa los ids del **mismo tema** (single, álbum, remaster, remix).
  Se calcula en el pipeline **solo por peso**: mandar los 51.335 pares
  nombre+artista para agrupar en el browser llevaba el JSON a 6,3 MB.
- La identidad vive en `src/js/util/song-identity.js` (`songKey`) y está
  **portada a Python** en `gen-stats.py` (`song_key`). **Si tocás una, tocá la
  otra** o el import BYOH agrupa distinto que el historial horneado. Verificadas
  contra 3.853 pares reales del export: 0 discrepancias.
- El filtro de emisión es `total >= 1 **or** tiene cierres`. El `or` no es
  cosmético: un id que siempre terminó en `endplay`/`logout` tiene `total = 0`
  y se caía con todos sus cierres — 5.177 ids y 6.212 cierres, el 14 % de la
  señal del mecanismo 3, que al agrupar le suma `ok` a temas que sí son
  candidatos.
- Al bumpear `SKIP_STATS_VERSION`, `OWNER_PREV_KEYS.skip` va **vacía**: reciclar
  un JSON viejo deja los toggles sin datos y sin fallar, o sea en silencio.

## Tamaño de la playlist «w three» (medido 2026-08-16)
**3.011 pistas → 31 páginas de 100.** Un refetch entero (`getAllPlaylistItems`
con `useCache:false`) cuesta 31 × ~626 ms de request + 30 × 600 ms de `sleep`
entre páginas = **~37 s**. Es el paso más caro de todo W-Three con diferencia:
cualquier camino que lo dispare convierte un guardado de 3 s en uno de 40-60 s.
Ver la sección del guardado en `fonoteca-migracion/PENDIENTES.md`.

## El checkbox genérico le gana a `.keep-check` (v=153)
`src/css/components.css` define un `input[type="checkbox"]` custom de **19x19**
para toda la app. Su especificidad (0,1,1) **le gana a una clase suelta**
(0,1,0): el bloque `.keep-check` de #versions —24x24, verde, con su propio ✓—
perdía casi todo. Medido en vivo: la caja quedaba de **24x19** (el ancho salía
del `min-width`, que no tenía rival; el alto, del genérico) y el ✓ dibujado era
el genérico, con su `left: 6px` clavado para una caja de 19 → tilde corrido
hacia la izquierda. Por eso ahora esas reglas van con
`input[type="checkbox"].keep-check` y el `::after` con un nivel más, y el ✓ es
un SVG centrado con `inset: 0` + `background-position: center` en vez de una L
rotada con offsets a mano. **Si agregás otro checkbox custom por clase, acordate
de la especificidad del genérico**, y si le pisás el `::after` anulá también su
`width`/`height`/`border`/`transform` o `inset: 0` queda sobre-restringido.

## Un solo resolutor de id de álbum (v=219)

`src/js/util/album-resolver.js` es **EL** resolutor. Hasta v=218 había dos: el de
`features/album-card.js` (`limit=5`, `limpiaParaQuery`, comparaba el resultado) y
la búsqueda de adentro de `fetchAlbumTracks()` en `features/wthree.js`
(`limit=1`, `items[0]` a ciegas, sin limpiar el apóstrofo, sin comparar nada).
El que no verificaba era el que rompía: el tracklist del modal de W-Three salía
del primer resultado que Spotify quisiera devolver.

⚠️ **Si escribís el criterio dos veces, vuelve a divergir.** El caso es
didáctico: el resolutor bueno llevaba treinta líneas de comentario explicando
por qué el apóstrofo rompe la query y por qué hay que comparar después, y a diez
archivos de distancia vivía la copia que no había aprendido nada.

El criterio, entero: `limit=5` como mínimo (nunca 1), `limpiaParaQuery` aplicado
por el resolutor —no por el llamador, que es como `wthree.js` se lo olvidaba—, y
el candidato se acepta solo si el nombre normalizado es igual, el artista pedido
está de verdad entre los del álbum, y **no trae marcadores de versión que el
pedido no traía**.

### La regla de versión va al REVÉS que la de las pistas

`util/album-version-guard.js`. Es la **simétrica** de `versionesCompatibles()`
de `util/track-match.js`, a propósito:

| | pedido SIN versión |
|---|---|
| **pistas** (`versionesCompatibles`, v=185) | acepta cualquier versión del candidato |
| **álbumes** (`candidatoTraeVersionDeMas`, v=219) | **rechaza** al candidato con versión |

**No importes aquella función ni la inviertas con un flag.** Los dos asserts
están consecutivos en `tests/album-resolver.test.mjs` para que quien las
«unifique» rompa las dos juntas.

Hace falta porque **`normText` borra los paréntesis enteros**: «Harry's House» y
«Harry's House (Piano Version)» normalizan las dos a `harrys house`, así que la
igualdad de nombre no las distingue. La regla mira el nombre **crudo** del
candidato.

Vocabulario: `VERSION_MARKERS` de `util/versions-guard.js` (la lista más
completa del repo — ya trae «piano version», «instrumental» y «karaoke») más el
de tributo, que no existía: tribute, tributo, covers, cover version, made famous
by, performed by, in the style of, homenaje.

⚠️ **Esto NO afloja `albumKey`.** El cambio es a qué id apunta la clave, no la
clave. Cuatro asserts comprueban que American Football LP2/LP3, Crystal Castles
I/II y el ÷/=/+ de Ed Sheeran siguen separados.

⚠️ **Los fracasos no se memoizan.** Un `null` guardado en el memo se lee después
como «este álbum no existe» y se queda pegado hasta recargar: un rate limit o un
corte de red condenaba la ficha a degradar el resto de la sesión. El memo guarda
solo los éxitos, y `albumTracksCache` de W-Three ya no cachea `[]` cuando la
resolución falla.

⚠️ **Pasá el `albumId` si lo tenés.** `wthree.js` lo tiene a mano cuando el
álbum tiene picks (sale de `picksByAlbum`) y hasta v=218 no se lo pasaba a
`openAlbumCard`: la ficha se comía un `/search` entero (~590-780 ms) para
averiguar algo que el llamador ya sabía. `#discover-artists` sí lo pasaba
siempre, y por eso ese camino nunca estuvo roto.

## `.wt-play-btn` es de W-Three y de nadie más (v=219)
Dos módulos no pueden ser dueños de la misma clase. `album-card.js` pintaba su
botón con `class="wt-play-btn album-modal-like-play"` para heredar el look, y
eso lo metía dentro del `document.querySelectorAll('.wt-play-btn')` del listener
de `previewchange` de `wthree.js`. Las claves de ese listener son `wt:${id}` y
**nunca** matchean el `alb:${id}` de la ficha, así que cada evento del `<audio>`
—playing, pause, waiting, ended— le borraba el ⏸ a una pista que seguía sonando.

**El look se comparte en `main.css`; la identidad no.** Si otro módulo quiere
este botón, que copie el selector en la hoja, no la clase en el HTML. Y el
arreglo va en la propiedad, **nunca** en un `:not()` dentro del listener ajeno:
eso deja la clase compartida en pie, esperando al tercer módulo.

Revisados los diez listeners de `previewchange` del repo: los otros nueve están
acotados a su contenedor por id, o barren una clase de la que su módulo es dueño
único (`.dcard-play`, que solo pinta `discover-common.js`). Este era el único
choque.

## La ficha de álbum nunca pidió el tracklist (v=154)
`resolveAlbumId()` en `features/album-card.js` usa `limpiaParaQuery`, y el
`import` **faltaba**. Como la llamada vive dentro de un `try`, el
ReferenceError caía en el `catch` y salía por consola como
`[album-card] no pude resolver el álbum: limpiaParaQuery is not defined`:
un mensaje que se lee como «Spotify no encontró el disco». Resultado: el
tracklist completo de v=144 **no se pidió NUNCA** y la ficha se caía siempre al
camino degradado de v=142 — solo tus likes, todas las filas con el ♥ lleno, y
el contador diciendo «10 pistas» en vez de «9 de 17».
Medido en producción el 2026-08-23: 6 fichas abiertas → 6 warnings.
**La lección**: un `catch` que traduce cualquier excepción a un mensaje de
dominio («no encontré el álbum») esconde los errores de programación con el
disfraz de un resultado normal. Si el `try` envuelve más que la llamada de red,
el mensaje del catch tiene que incluir el error crudo — este lo incluía, y aun
así pasaron nueve versiones sin que nadie mirara la consola.

**Costo real de la ficha de álbum**, medido en vivo el 2026-08-23 (una vez
arreglado el import):
- El modal + el esqueleto: **1-2 ms**. Aparece entero (tapa, título, artista,
  stats, botones) en el mismo paso sincrónico.
- Las pistas de verdad: **750-1.220 ms** para un álbum frío — `/search` (~590-780 ms)
  para resolver el id + `/albums/{id}/tracks` (~460-500 ms). Con el id ya
  memoizado y los tracks en IDB baja a **60-90 ms**.
  ⚠️ **Corregido el 2026-09-29**: ningún tracklist de álbum vive en IndexedDB,
  ni el de esta ficha (se pide cada vez) ni el de W-Three (un `Map` en memoria,
  `albumTracksCache`, que se vacía al recargar). Comprobado sobre las 1.049
  claves de `kv`: no hay ningún prefijo de tracklist. Los 60-90 ms de arriba no
  pueden venir de ahí; no se volvieron a medir.
  **Y W-Three ya no resuelve por `/search` los álbumes sin picks** (v=258): el
  id sale del caché de me gusta (`util/album-id-local.js`).
- O sea que la espera real que tapa el esqueleto es **~1 segundo**, no 5. Lo de
  «5 segundos mostrando nada» que reportó Ian no es esta ficha: es el modal de
  álbum de `#listened` (otro código) o la vista entera de `#covers`, que con
  2.449 tapas tarda bastante más.

## Tus me gusta de otra edición (v=371)

La tanda 134. Ian, el 16/11/2026: la ficha de un disco de `#listened` decía «0 de N pistas en tus me gusta» y la tarjeta del mismo
disco decía «♥ K» con K > 0. Era **el mismo número calculado con dos reglas**:

- **La ficha** (`features/album-card.js`, hasta v=370): `likesInAlbum()` (164-200) filtraba los likes «de este disco» por id de álbum,
  tapa (`coverId`), `albumKey(nombre, artista)` de `util/album-key.js` o el mismo nombre + `artistMatches`. Después `hydrateLikes()`
  cruzaba el tracklist por id o por `trackNameKey()` (225), que solo quitaba lo de entre paréntesis. `albumKey` saca «(Deluxe
  Edition)» pero **no «Disco Deluxe»**, y `trackNameKey` **no junta «Tema - Remastered 2011» con «Tema»**: un like de otra edición
  se quedaba afuera.
- **La tarjeta** (`features/listened.js`, `attachLikes()`, 377-451): agrupaba por `album.id`, fusionaba con **la `albumKey` de
  `listened-shared.js`** (otra función: borra «deluxe», «edition», «version»… en cualquier posición, y entre paréntesis también
  «acoustic», «instrumental», «unplugged») y contaba nombres distintos con `norm`, que **no** junta un remaster (contaba dos veces
  «Tema» y «Tema - Remastered» likeadas en dos ediciones).

⚠️ El caso de la deluxe con las pistas con el mismo nombre ya funcionaba: «0 de N» sale con el «Deluxe» pegado, con colas de edición
en el nombre de la pista o con otro artista principal.

**La regla, una sola: `util/likes-de-la-obra.js`** (pura: sin red, sin DOM, sin IndexedDB). La importan la ficha y la tarjeta, y
nadie más escribe el cruce (la regla de v=219).

- **Qué likes son «de esta obra»**, por cualquiera de cinco criterios:
  1. el mismo id de álbum;
  2. la misma tapa;
  3. la misma `albumKey(nombre, artista principal)`;
  4. el mismo nombre (`albumKey(nombre, '')`) con `artistMatches`, o el disco sin artista;
  5. **la misma `albumKey(baseDeEdicion(nombre), '')` de los dos lados, con `artistMatches`**.

  Los cuatro primeros son los de la ficha de antes y el quinto es el nuevo. `baseDeEdicion` (importada) solo saca colas cuyas
  palabras están todas en su lista: «(LP2)», «II» o «÷» siguen separados (el test lo afirma).
- **Qué pistas del tracklist cuentan**:
  - **(a)** su id está en tus me gusta (en toda la caché);
  - **(b)** es **la misma canción** que un like de la obra: la misma **identidad**, que es `songKey(nombre, artista principal)` más
    el conjunto de marcadores de **`VERSION_MARKERS`** (`util/versions-guard.js`, importada) del nombre crudo.
- **Por qué el marcador**: `songKey` junta «Tema - Live» y «Tema - Acoustic» con «Tema» (`REMIX_TAIL` y la `EDITION_TAIL` de
  `normText`). `VERSION_MARKERS` tiene remix, live, acoustic, en vivo, sped up, slowed, instrumental, karaoke, taylor's version,
  extended… y **no** tiene remaster, deluxe ni bonus. Por eso **un remaster, una deluxe o una bonus cuentan y un acústico, un en
  vivo, un remix o un sped up no**.
- **Por qué no `tokensDeVersion`**: cuenta «remaster» como versión, así que hubiera dejado afuera justo lo que se buscaba.
- 🔴 **`songKey` y `REMIX_TAIL` no se tocaron** (están portadas a Python en `gen-stats.py`): el test compara su `sha256` de texto
  contra 970d486.
- La regla **no filtra `isJunkTrack`**: si lo filtrara un lado y el otro no, volverían a contar distinto. `likesByKey`, el cruce de
  **registro** («Sin registrar», `__unregDiag`), lo sigue filtrando y no se tocó.

**La ficha**:
- «N de M pistas en tus me gusta» cuenta (a) y (b). Las de (b) llevan el ♥ lleno, y por eso no ofrecen «añadir» (`wireAnadirLikes`
  ya lo ofrecía solo en las `!liked`): likearlas sería un duplicado de otra edición.
- Debajo va **una línea de texto plano**, `.album-modal-otra-edicion`, en `--color-text-secondary`, y solo si K > 0 o J > 0:
  - «K de ellas están en otra edición» (K = las que cuentan solo por (b));
  - «y J más que este disco no tiene» (J = las canciones likeadas de la obra, una por identidad, que no corresponden a ninguna
    pista del tracklist: la bonus de la deluxe);
  - con K = 0: «J canciones que te gustan de este disco no están en esta edición»;
  - en singular cuando toca.
- La clase es nueva, en `components.css`, con dos clases (`.album-modal-likes .album-modal-otra-edicion`) para ganarle a `.modal p`.
- **Sin tracklist**: la lista de la obra, una fila por canción, todas con ♥, sin la línea.
- **Con la caché fría**: lo de antes, sin la línea.

**La tarjeta**: `a.likes` (el «♥ N», el orden «Más likeados ♥» y la lista «De este álbum en tus Liked Songs») sale de
`cancionesDeLaObra()`: las canciones likeadas de la obra, una por identidad. `abrirFichaDeAlbum` no le pasa nada a la ficha: con la
misma regla sobre la misma caché, las dos dan lo mismo.

Lo que cambia en la tarjeta, a propósito:
- un disco «(Acoustic)» o «(Unplugged)» ya no se junta con el normal;
- la misma canción en dos ediciones cuenta una vez;
- los likes «basura» de un disco registrado ahora suman.

🔴 **El invariante**: para el mismo disco y los mismos likes, **♥ de la tarjeta = canciones distintas del tracklist que cuentan +
J**. Se cumple por construcción, porque la tarjeta deduplica y J se calcula con la misma identidad.

**Cuesta 0 peticiones**: los likes salen de la caché (`getBestAvailableLikes()`, sin `allowFetch`) y el tracklist es el que ya se
pedía. En el banco, abrir la ficha pide `GET /albums/{id}/tracks?limit=50` y nada más, igual que en 970d486. La tabla de costos no
cambia.

**Guardas**:
- **`tests/likes-de-la-obra.test.mjs`**: `album-card.js`, `listened.js` (por `_attachLikes`, exportada solo para el test) y la regla
  REALES, con `dobles/loader-t110.mjs` y datos inventados. Cubre los casos 1-10 de la tanda (deluxe, remaster, «Deluxe» pegado, lo
  que no cuenta, conservación, otro artista, dos ediciones, sin tracklist, caché fría, el invariante y las lecturas estáticas).
  `RAIZ_T134` lo corre contra otra copia. Rojo contra 970d486 en 37 de 59 asserts; verde con 62 de 62.
- **El banco `tests/banco/likes-de-la-obra.html`** (+ `-caso.html` y `-datos.mjs`, en `prepush`): la app entera con la Spotify
  simulada y la caché de me gusta sembrada. Tiene las puertas A-E: la tarjeta, la ficha, sus peticiones, el botón de añadir, la
  conservación, 1366×591 y 390×844, y el contraste en los cuatro presets. `?medir=1` vuelca sin afirmar (así se midió el «antes»).
  Rojo contra 970d486 en 3 de 3 corridas (puerta A: no hay línea). La primera tanda de 10 corridas contra el código nuevo dio **rojo
  10 de 10** (puerta D: a 390 la línea partía en dos renglones, 33,6 px contra 16,8). Desde entonces la línea va a **11 px por debajo
  de 480 px** (`components.css`) y la segunda tanda dio **verde 10 de 10** (reloj virtual de 4.149 a 4.680 ms; a 390, un renglón de
  15,4 px y la ficha +19 px). El contraste de la línea da Violeta 6,36, Ámbar 6,20, Aguamarina 6,27 y Papel 7,08.

## Dos `catch` que decían «hecho» (v=341, tanda 86)

La lección de v=154 aplicada a dos sitios que seguían rompiéndola:

- **«Borrarlo» (`clearMyHistory()`, `features/history-data.js`)**: cada `idbDel` de las ocho claves
  `local_<uid>_history_*` llevaba su `.catch(() => {})`, así que una clave que no se borraba no se
  enteraba nadie y el handler de `#ih-clear` anunciaba «Historial local borrado» y recargaba. Ahora va
  con `Promise.allSettled`: se intentan las ocho igual y, si alguna falló, **tira** («No se ha podido
  borrar 1 de las 8 partes…» / «No se han podido borrar N de las 8…»), con el error crudo de cada una en
  `err.fallos` (`{ clave, error }`) y en `console.warn('[history] no se pudo borrar', …)`. `memCache` se
  vacía igual. La guarda (`motivoSinImportCompleto()` / `errorImportBloqueado()`) sigue primero y sin
  tocar. El handler no cambió: ya pintaba en rojo lo que se tirara (v=309).
- **La pantalla de inicio de `#genre` (`renderStartScreen()`, `features/by-genre.js`)**: si
  `cargarEtiquetas()` falla, ya no dice «0 artistas con tags» ni ofrece «Ver mis géneros» (que lleva a
  analizar con un almacén que no guarda). Dice «No se han podido leer las etiquetas de género que ya
  están guardadas en este navegador.» y pide recargar; el error crudo va a `console.warn` como antes.
  Queda solo el botón de importar JSON (`renderStartScreenSinAlmacen()`), que al terminar vuelve a
  `renderStartScreen()` (reintenta la carga) en vez de ir a `start()`. Con el almacén cargado, la
  pantalla es la de siempre, byte a byte con el espacio aplanado (un almacén cargado y vacío sigue
  diciendo «0»: eso sí es un resultado).

Guarda: `tests/errores-que-dicen-hecho.test.mjs` (los dos módulos REALES en Node con dobles nuevos:
`loader-errores-hecho.mjs`, `api-errores-hecho-doble.mjs`, `idb-borrado-falla-doble.mjs`,
`lastfm-genre-doble.mjs`, `vista-genre-doble.mjs`). Rojo contra la versión anterior en 9 de 29.

**Tanda 92A (v=342): stats.fm en «Sin plays» y «Skips crónicos».** En `features/zero-plays.js` y `features/skips.js`,
`loadTopLifetime()` llevaba `.catch(() => null)`: con «Cruzar con Stats.fm» marcado y stats.fm caído, la lista salía sin
el cruce y sin decirlo (temas escuchados después del export quedaban como «sin plays»). Ahora el error crudo va a
`console.warn` con el prefijo del módulo (`[zeroplays]` / `[skips]`) y la vista sigue sin stats.fm, con una línea en
`--color-text-secondary`: «No se pudieron leer tus datos de stats.fm: la vista sigue sin ellos.». ⚠️ Esa línea salía también
encima de la tarjeta de sin me gusta y del candado de un amigo sin datos. 🟩 **Desde v=347 no sale en las tres salidas
tempranas** (sin me gusta, bloqueo y «No pude cargar el historial…»): ahí no hay nada que cruzar con stats.fm, así que su
fallo no cambia lo que se ve. El `console.warn` con el error crudo se queda, y con la lista de resultados el aviso sale
igual. Guarda: `tests/statsfm-aviso-salidas-tempranas.test.mjs` (dobles `loader-t104.mjs` y `vista-t104.mjs`), rojo contra
v=346 en 6 de 28 asserts. Guarda:
`tests/catch-que-tapan-92a.test.mjs` (dobles `loader-catch-t92a.mjs` y `vista-catch-t92a.mjs`), rojo contra v=341 y verde
después, con el HTML de la vista sana conservado.

**Tanda 92B (v=342): me gusta en «Recomendaciones» y álbumes escuchados en «W-Three».** `features/recommendations.js`
hacía `getAllLikedTracks().catch(() => [])`: con `[]`, `knownArtists` y `likedUris` quedaban vacíos y podía recomendarte
lo que ya tenés. Ahora, si falla, **no calcula**: el error crudo va a `console.warn('[recs] …')` y la vista dice «No se han
podido leer tus me gusta. No se han calculado recomendaciones.», en `--color-text-secondary`. `features/wthree.js` tapaba
`loadListenedAlbums()` con `null` y `crossWithHistory` daba por no escuchado lo escuchado; ahora el error va a
`console.warn('[wthree] …')`, la vista sigue con el resto y avisa arriba de los cubos, también en
`--color-text-secondary`: «No se han podido leer tus álbumes escuchados: la vista sigue sin ellos.». ⚠️ **Ese aviso de W-Three
estuvo muerto hasta v=351**, por la misma causa que el de la 94A (abajo): `loadListenedAlbums()` no tiraba nunca, así que
su `.catch` no corría y `falloHistorialEscuchas` quedaba en `false`. 🟩 Desde v=351 la llamada es
`loadListenedAlbums({ tirarSiFalla: true })` (la única de `wthree.js`; el `.catch` y el aviso no cambiaron). Guarda:
`tests/escuchadas-caidas-92b.test.mjs` (`wthree.js` y `history-data.js` REALES; rojo contra v=350 en 6 de 19; el HTML sano,
el mismo `sha256` que `catch-que-tapan-92b-wthree`). En pantalla, no medido (W-Three no entró en las capturas). 🟩 **`features/mosaico-colores.js`
lo cerró la 94A en v=343** (ver abajo): hasta ahí `armarCatalogo()` tapaba el fallo de `loadListenedAlbums()` y el aviso
se tenía que pintar en `#debug`, que se arma en `app.js` (fuera del alcance de la 92B). Guardas:
`tests/catch-que-tapan-92b-recs.test.mjs` y `tests/catch-que-tapan-92b-wthree.test.mjs` (cuatro archivos en
`tests/dobles/`), rojos contra v=341 y verdes después, con el HTML sano conservado.

**Tanda 94A (v=343): álbumes escuchados en la base de colores del mosaico.** En `features/mosaico-colores.js`,
`armarCatalogo()` hacía `loadListenedAlbums().catch(() => null)`: un fallo de lectura salía igual que «no hay historial» y el
catálogo quedaba solo con los me gusta sin decirlo. Ahora el fallo se registra (el error crudo a
`console.warn('[mosaico-colores] …')`) y queda marcado en `cuentas` (`escuchadasFallo: true`); `app.js`
(`montarBaseMosaico()`) muestra en `#debug`, en `--color-text-secondary`, «No se han podido leer tus álbumes escuchados: el
catálogo sale solo con tus me gusta.», también después de construir (lo trae el resumen de la tanda). El `null` válido y la
lectura correcta conservan el resultado previo. Guarda: `tests/catch-que-tapan-94a.test.mjs` (dobles `catch-94a-doble.mjs` y
`loader-catch-94a.mjs`), rojo contra v=342 en 5 de 14 y verde después. ⚠️ Visto solo en Node con un DOM inventado.
⚠️ **Mirado en la app entera en la tanda 107B (v=350): el aviso no salía, y con la app de entonces no podía salir.**
`loadListenedAlbums()` → `loadOne()` (`features/history-data.js`) no tiraba nunca: con una cuenta que no es el owner devuelve
`null` sin pedir el JSON, y con el owner atrapaba el fallo del `fetch` (500, corte, JSON roto) y también devolvía `null`. O
sea que `escuchadasFallo` solo lo ponía un doble que tiraba.
🟩 **Desde v=351 (tanda 108) el aviso SÍ sale**, con una opción: `loadOne(kind, campo, sanity, url, opciones = {})` y
`loadListenedAlbums(opciones = {})`. Con `opciones.tirarSiFalla === true`, **solo el `catch` final del `fetch` del owner**
hace su `console.warn` de siempre y re-tira el mismo error; todo lo demás sigue igual (identidad sin confirmar → `null`; no
owner sin historial → `null` sin pedir nada; lecturas de IndexedDB que fallan, ignoradas; el fracaso no se memoiza). La pasan
**solo** `armarCatalogo()` y el `loadAndRender()` de W-Three (92B, abajo). ⚠️ **`loadOne()` no tira para todos, a
propósito**: pasan por ella 9 cargadores, `loadListenedAlbums()` tiene 8 llamadores que cuentan con el `null`
(`discover-filters.js`, `album-stats.js`, `artist-albums.js`, `mosaico-colores.js`, `covers.js`, `wthree.js` y dos en
`dashboard.js`), y `loadDays()` DEPENDE de ese `catch` (su `fetchUrlForOwner` tira porque `days` es privado: si `loadOne()`
tirara siempre, el panel del día de `#calendario` se rompería para el owner). Guarda: `tests/escuchadas-caidas-94a.test.mjs`
(`history-data.js` y `mosaico-colores.js` REALES, el owner simulado con `/me` doblado, la IndexedDB vacía y `fetch` con 500,
rechazo y 200 no-JSON; rojo contra v=350 en 7 de 30). Los otros `catch` de `history-data.js` están nombrados en
`PENDIENTES.md` (tanda 108), sin arreglar. Visto en la app entera, con el owner simulado y el JSON en 500: capturas de la
tanda 108 (`fonoteca-migracion/informes/tanda-108/`).

**v=351, el resto de `#debug`.** «Salud de los ocultos» (`tablaDeOcultos()`, `app.js`) tiene cinco columnas (ícono, vista,
aquí, playlist, huérfanas); «sin uri» y «cuáles» pasaron a una fila de detalle propia (`<td colspan="5">`, a la izquierda)
debajo de cada fila con error, huérfanas o sin uri, con cada clave en un `.debug-oc-clave`: a 390 px se lee sin deslizar la
tabla y a 1366 no queda debajo de los toasts. Relleno lateral de las celdas, 6 px (con 10, a 390 la tabla pedía 346 de 344).
«1 oculto solo en este navegador» / «1 oculto está…» (`ocultosSueltos()`). `#debug-log` nace con `hidden` y «Correr tests»
lo muestra. Guarda: `tests/debug-ocultos-390.test.mjs`.

**v=352, la tabla de ocultos lejos de los toasts y con margen a 360.** La tarjeta lleva `.debug-oc-caja` (`components.css`):
en escritorio, `max-width: max(340px, min(560px, calc(100vw - 488px)))`. En `#debug` el menú va oculto y `.main` deja 72 px a la
izquierda; los toasts van a 20 px del borde derecho y miden como mucho 380: a 1366 su borde izquierdo queda en x ≥ 966 y el de la
tarjeta en x ≤ 632 (el `calc` es 72 + 400 + 16 de margen, para pantallas más angostas). La celda de la vista lleva `.debug-oc-vista`
(`overflow-wrap: anywhere`): la etiqueta puede partirse en dos renglones, y con eso la tabla entra a 360 px con los peores datos
(«sin-clasificar» con 2234 · 1234 · 1000) sin achicar letras ni rellenos. Guarda: el banco `tests/banco/debug-ocultos-ancho.html`
(en `prepush`), que afirma `scrollWidth <= clientWidth` del contenedor de la tabla a 360 y a 390; rojo contra v=351 (a 360, 311 > 304).

### El candado dice cuando falló la lectura (v=352)

La tanda 109, sobre los `catch` de `features/history-data.js` que la 108 dejó marcados. Tres de ellos convertían un FALLO de
lectura en el mismo `null` / `false` que «no hay historial», y el candado le ofrecía importar a un amigo que ya había importado
y cuyo navegador no lo podía leer.

- **El registro**: `fallosDeLectura` (variable de módulo, memoria de esta carga), una anotación por `kind`:
  `{ uid, kind, origen, error }`. **`falloDeLecturaDelHistorial()`** (exportada, sincrónica) devuelve la del uid de ahora o `null`.
  Una lectura de ese `kind` que sale bien (aunque no traiga datos: «no hay» es un resultado) borra su anotación; un cambio de uid
  (`ensureFreshMem`) vacía todo. Nada se memoiza: `memCache` sigue guardando solo éxitos, y **ningún `catch` cambió lo que devuelve**.
- **Quién anota**, cada uno con su `console.warn('[history-data] …', e)` (o el `No se pudo cargar …` de siempre en el último):
  el `catch` de la lectura BYOH de `loadOne()` (`origen: 'byoh'`), el de IndexedDB de `hasLocalHistory()` (`'hasLocalHistory'`) y el
  `catch` final del `fetch` del owner, con `tirarSiFalla` o sin ella (`'fetch-owner'`).
- **Por qué `loadDays()` no**: su `fetchUrlForOwner` tira a propósito (`days` no tiene URL). `loadOne()` ahora pide la URL en un
  `try` APARTE, antes del `fetch`: si tira, sale como hasta v=351 (el mismo `console.warn`, `null` o, con la opción, el mismo error)
  sin anotar nada. No es una lectura que falló, es que no hay fuente; anotarlo le pondría al owner «no se ha podido leer» en
  `#calendario`.
- **`ownerLockedMessage()` es el único que lo lee**: después de la rama de `identidadSinConfirmar()` (que va primero y no cambió), si hay
  un fallo devuelve otra `.olm-card` (`data-fallo-lectura`): «No se ha podido leer tu historial» / «Ha fallado una lectura de este
  navegador, así que no podemos saber si tienes historial guardado. Recarga la página para volver a intentarlo.», **sin el botón de
  importar**. Sin fallo, el HTML de siempre (el test lo compara por `sha256`). Ningún llamador se enteró.
- **Lo que quedó fuera, a propósito**: el `.catch(() => null)` de `getCurrentUserId()` en `hasLocalHistory()` (con `/me` caído el candado
  ya enseña la tarjeta de identidad: `#menos-salteas` pasa antes por `loadSkipStats()`/`isOwner()`, que marcan el modo degradado); el aviso
  del modal del import (`import-history.js:79`): para que avise habría que tocar ese llamador; y las lecturas del caché IndexedDB del owner
  (siguen ignoradas). ⚠️ **Para el owner el registro no se ve en ninguna vista**: con el `fetch` caído ninguna llega a
  `ownerLockedMessage()`; diez pintan su «No he podido cargar…» (`#mapa`, `#records`, `#skips`, `#calendario`, `#zeroplays`,
  `#mapa-artistas`, `#puertas`, `#generos`, `#menos-salteas`, `#wrapped`) y otras pintan vacío, «—» o, en la ficha de canción,
  «Este tema no aparece en tu historial…» (la lista, en `fonoteca-migracion/PENDIENTES.md`, tanda 109).

Guarda: `tests/fallo-lectura-historial.test.mjs` (`history-data.js` REAL en Node; dobles `loader-fallo-lectura.mjs` y
`fallo-lectura-doble.mjs`, con una IndexedDB que tira por clave). Rojo contra v=351 en 8 de 36.

### El owner también lo ve (v=353)

La tanda 110. El registro de v=352 lo leía solo el candado, que el owner no ve nunca: con su `fetch` caído, la ficha de
canción le decía «Nunca lo escuchaste entero desde 2018» y otras vistas se escondían o salían vacías.

- **La consulta**: `falloDeLecturaDelHistorial(kind)`. **Sin argumento, lo de v=352** (el candado no cambió: su `sha256`
  con y sin fallo es el de v=352). Con `kind`, la anotación de ese `kind` para el uid de ahora o `null`. Se lee **en el
  sitio que pinta**, sincrónica, después del `await` del cargador y antes de pintar, y solo si el cargador dio `null`.
  **Ningún cargador cambió lo que devuelve.**
- **El texto único**: `AVISO_HISTORIAL_ILEGIBLE` («No se ha podido leer tu historial, así que esta parte sale sin él.
  Recarga la página para volver a intentarlo.»), pintado con `avisoHistorialIlegibleHtml(estiloExtra)` (un
  `<p class="aviso-historial-ilegible">` en `--color-text-secondary`; nunca el muted). Los dos en `history-data.js`.
- **La ficha de canción** (`track-card.js`): si `plays` o `detail` dieron `null` **y** hay anotación de su `kind`, en vez
  de «Este tema no aparece…» dice «No se ha podido leer tu historial, así que no sé cuántas veces escuchaste este tema.
  Recarga la página para volver a intentarlo.» Sin anotación, la frase de siempre. Con `detail` caído y el tema en
  `plays`, la línea va donde iría la curva (en vez de «Curva mensual disponible solo para temas con 5+ plays.»).
  ⚠️ El encargo decía que la curva salía de `loadHistoryStats().catch`: **no**, ese `loadHistoryStats()` es el de «Ir al
  álbum»; la curva sale de `detail`.
- **Las que usan la línea**: `#dashboard` «Del historial de reproducción» (se muestra con la línea en vez de los seis
  tiles y sin los gráficos; antes se escondía) y «Álbumes escuchados por año» (la línea en vez de los años, sin la ⓘ);
  `#covers` (la línea arriba de la grilla, y en vez de «Todavía no hay álbumes en tu historial…» cuando sin el historial
  no queda ninguna tapa); `#wthree` (la línea arriba de los cubos si `stats` falló; la vista sigue igual); la ficha de
  artista (el cuerpo, que quedaba vacío, con `stats` caído; con `artistTracks` caído, la línea debajo de las stats, y en
  vez de «No aparece en tu historial…»).
- **Las que NO entraron** (en `fonoteca-migracion/PENDIENTES.md`, tanda 110): el contador «Álbumes escuchados» del
  `#dashboard` (el «—» lo pisa el conteo de la playlist apenas llega y la frase no entra en un tile); la ficha de álbum
  («Sin datos de escucha», `util/album-stats.js`), por margen; `#discover-artists` / `#new-releases`
  (`util/discover-filters.js`: arreglarlo es tocar los dos llamadores o lo que devuelve `buildFilterContext()`);
  `util/album-heard.js` (3 importadores) y `util/artist-preview.js` (5) por la misma regla, y `util/artist-albums.js`
  (1 llamador, «Sus álbumes» de la ficha de artista), por margen.
- **El modal del import** (`import-history.js`, el único archivo tocado para esto): después de `hasLocalHistory()`, si da
  `false` y hay anotación de `stats` con `origen: 'hasLocalHistory'`, el modal NO ofrece importar (ni zona de arrastre ni
  `<input type="file">`) ni «Borrarlo», y dice «No se ha podido comprobar si ya tienes un historial guardado en este
  navegador. Recarga la página antes de importar.» (`data-import-bloqueado="lectura"`). Importar encima de un historial
  que no se pudo leer podría pisarlo. Sin anotación, el modal de siempre (`sha256`).

Guardas: `tests/ficha-cancion-historial-caido.test.mjs`, `tests/historial-caido-vistas.test.mjs` (las dos funciones del
Dashboard sacadas del fuente), `tests/historial-caido-wthree.test.mjs` (el loader y el doble de la 92B sin tocar) y
`tests/import-historial-caido.test.mjs`. Los módulos REALES en Node; el resto de `src/js/` lo dobla
`tests/dobles/loader-t110.mjs`, que arma cada doble leyendo los nombres que exporta el módulo real (stubs en
`globalThis.__T110`). Con 500, rechazo y 200 no-JSON; rojos contra v=352 en 48 asserts; con el historial bien, el mismo
`sha256` que en v=352. En pantalla: `tests/banco/historial-caido-caso.html?vista=ficha|artista|dashboard|covers` (la app
entera como el owner; los JSON los contesta con 500 el conductor de capturas; **no va en `prepush`**).

**v=354 (tanda 111).**
- **`#wthree` y `#covers` con W-Three, mirados en pantalla** (el caso de banco ganó `?vista=wthree|covers-wthree&caido=…`, con
  una playlist «w three» INVENTADA de 20 pistas y el historial inventado sembrado en la caché del owner, salvo el JSON que se
  cae). En `#wthree`, con `history-stats.json` en 500, la línea va entre la tarjeta «Playlist activa» y los contadores, entera,
  en `--color-text-secondary`; los cubos siguen, sin minutos ni plays (cada tarjeta dice el año). En `#covers` con
  `history-listened-albums.json` en 500, la línea va entre las pastillas de año y la grilla, y la grilla trae solo las tapas de
  W-Three. A 390 la línea parte en dos renglones y no se corta. En Node, `tests/covers-wthree-historial-caido.test.mjs`
  (el trío; con el JSON bien, el mismo `sha256` que en v=353).
- **El cero inventado de la ficha de canción**: con `plays` caído y el tema en `detail`, «plays válidas» y «minutos totales»
  ya no dicen 0 / 0m: van como «—» con `AVISO_HISTORIAL_ILEGIBLE` en el `title` (el mismo «—» que llevan «días distintos» y
  «récord en un día» cuando falta `detail`), y a la línea de Stats.fm no se le pasa un 0 para comparar. Lo de `detail` (la
  curva, los días) sigue igual. Solo `track-card.js`.
- **La ficha de álbum** (`album-card.js`, la fila 9 de la 110): si `lookupAlbumStats()` dio vacío **y** hay anotación de
  `plays` (el `kind` de donde salen sus números) **y** la ficha estaba diciendo «Sin datos de escucha», en su lugar va
  `AVISO_HISTORIAL_ILEGIBLE` en la misma `.album-modal-no-data`. Si el llamador trajo números, quedan (la regla de siempre).
  `util/album-stats.js` no cambió. Guarda: `tests/ficha-album-historial-caido.test.mjs`.

**v=355 (tanda 112).**
- **`#wthree` con `history-stats.json` sin leer** (`falloHistorialStats`, la anotación de `stats`): el cubo ya no se titula
  «Sin picks — priorizados por tiempo escuchado» (no hay tiempo; el orden cae al año de los escuchados y a la playlist):
  queda «🔴 Sin picks». El pie ya no dice «0 álbumes del top historial»: dice «N detectados en tu historial de escucha»
  (de `history-listened-albums.json`, que se leyó; sin el «más», que era relativo al top) y «N álbumes en la playlist»
  (de Spotify), más los ocultos y los sin like de siempre. Sin la anotación, los dos textos de siempre. Solo `renderBuckets()`.
- **`#covers` con W-Three y `history-listened-albums.json` sin leer** (`avisoEscuchados`): el rótulo dice «N están en
  W-Three» y ya no «N solo ahí» (sin los escuchados, todas salían «solo ahí»). Solo `buildSourcesLine()`.
- Guardas: `tests/historial-caido-wthree-112.test.mjs` (nuevo: dos discos inventados en los escuchados para que el cubo se
  pinte) y `tests/covers-wthree-historial-caido.test.mjs` (asserts nuevos). El trío; rojos contra v=354; con el historial
  bien, el mismo `sha256` que en v=354.
- **`#wthree` a ≤600 px: la tapa quedaba debajo del nombre, y venía de antes** (no de la 110): `main.css` agranda
  `.wthree-album-cover` a 40 px por debajo de 600 y la columna de `.wthree-album-row` seguía en 18 px. Medido a 390×844
  en v=354 con el conductor (`getBoundingClientRect` de la tapa y del nombre de cada tarjeta): 10 de 10 superpuestas con
  el historial bien y 10 de 10 caído; a 1366, 0 de 10. Arreglo en `components.css` (`@media (max-width: 600px)`,
  `.wthree-album-list > .wthree-album-row` con la primera columna en 40 px; dos clases porque esa hoja carga ANTES que
  `main.css`). `main.css` no se tocó. A más de 600 px no cambia nada.

**v=356 (tanda 113).**
- **Sin `data/`, 0 de 33 rutas se rompen al entrar.** Medido con la app entera en Chrome headless, como el owner, con
  Spotify simulada y todos los `data/*.json` caídos a la vez, en los tres casos (500, `fetch` que rechaza y 200 con HTML):
  ninguna termina en la pantalla de `guardRoute`, con el banner del crash-guard, con un error no atrapado, colgada ni vacía
  (y tampoco con `data/` sano). Los tres casos dan el mismo HTML ruta por ruta. Las que cambian son 12: las diez del
  historial pintan su «No he podido cargar…» / «No pude cargar…» (`#wrapped`, `#records`, `#calendario`, `#mapa`,
  `#puertas`, `#menos-salteas`, `#generos`, `#mapa-artistas`, `#zeroplays`, `#skips`), `#covers` pinta
  `AVISO_HISTORIAL_ILEGIBLE` y `#debug` su base de colores. ⚠️ Mide **la entrada** a cada ruta: lo que pasa detrás de un
  botón (el «Usar los de la caché» de `#dashboard`), con W-Three configurada o en las fichas no entra en este barrido. No
  hubo nada que arreglar en la entrada; lo que miente (no rompe) está en `fonoteca-migracion/PENDIENTES.md` («Tanda 113»).
  El barrido es `fonoteca-migracion/barrido-t113-2026-11-01.mjs` (`MODO=500|rechazo|html|sano`, `RAIZ_APP`, `RUTAS`).
- **`#covers` con W-Three y `history-listened-albums.json` sin leer**: la frase de fuentes ya no dice «Álbumes dados por
  escuchados (…) y la playlist «w three»»: dice «La playlist «w three» · N están en W-Three» (la única fuente que se leyó;
  la línea de arriba de la grilla dice lo que falta). Solo `buildSourcesLine()`. Guarda:
  `tests/covers-wthree-historial-caido.test.mjs` (asserts nuevos, el trío; el `sha256` sano no cambió).

## Zona horaria: las fechas del historial NO se pasan a local (v=154 + v=231)

**Medio arreglo en v=154.** Récords decía «9 ene 2026» y Wrapped «8 ene 2026»
para el mismo récord. No era el pipeline: los dos leen `"2026-01-09"`.
`new Date("2026-01-09")` —la forma **date-only**— la parsea el estándar como
medianoche **UTC**, y `getDate()` la lee en local: en Argentina (UTC−3) cae a
las 21:00 del día 8. `records.js` no se lo comía porque parte el string a mano.

Aquel arreglo dejó escrito que el timestamp completo «es un INSTANTE y
convertirlo a local es lo correcto». **Esa premisa era falsa, y costó 27
versiones.** La baldosa «Primera play» del Wrapped 2026 decía **31 dic 2025**:
la primera play del año es `"2026-01-01T00:00:28Z"` y en UTC−3 se va al año
anterior. Con el dato del repo mentían también 2018, 2023 y 2025.

⚠️ **La regla, para CUALQUIER fecha que venga de `gen-stats.py` o de
`history-processor.js`, sea del largo que sea:**

**Se enseña el día que dice el dato, y no se mueve de zona nunca.** El pipeline
agrupa todo en **UTC** (`getUTCDate`/`getUTCHours`; `peak_day`, `days.from`, el
mapa de calor y las rachas son cadenas `YYYY-MM-DD` en UTC). Pasar `first_play`
a hora local le da a esa única fecha un criterio que no usa ninguna otra fecha
de la app, y el resultado es una baldosa de un año enseñando otro año.

- `fmtDia(iso)` de **`util/fecha.js`** es la única función para esto. Lee los
  10 primeros caracteres y no construye un `Date`. Vale para las dos formas.
- `fmtDiaCorto(iso)` sigue convirtiendo a local, y es correcto: lo usan los
  cuatro sitios que formatean **`added_at`** de los me gusta
  (`sin-clasificar.js`, `artist-card.js`, `zero-plays.js`, `search-likes.js`),
  que sí es un instante — el momento en que le diste al corazón.
- **No escribas un tercer formateador.** `wrapped.js` tenía su propia
  `fmtDate()` —copia de esta, con el mismo regex— y fue la copia la que mintió;
  se borró en v=231 y la vista importa `fmtDia`. `records.js fmtDayShort` y
  `track-card.js fmtDay` parten el string y reciben solo días sueltos: no
  tienen el bug, pero son ejemplares de lo mismo y el día que se toquen, que
  sea para borrarlos.
- Guarda: **`tests/fecha-dia-del-dato.test.mjs`**, contra el JSON real del repo
  y con `TZ` fijada a Buenos Aires (en una máquina en UTC el bug no se ve).
- **La única salvedad (v=358): `#lluvia`.** Cruza con la lluvia, que viene en días de Mar del Plata, así que usa un
  archivo APARTE horneado en hora local (`history-days-local.json`). No cambia esta regla: las demás vistas siguen en
  UTC y ninguna lee ese archivo. Ver «🌧️ `#lluvia`: cuando llueve (v=358)».

## `stats.totals` NO trae first_play ni last_play
`gen-stats.py` las emite **solo por año**. `totals` tiene `plays_valid`,
`plays_raw`, `min`, `days_active`, `longest_streak`, `unique_artists`,
`unique_albums`, `unique_tracks` y `skip_pct`, nada más. El rango global sale de
`stats.years`, que viene **ordenado ascendente** (`years[0].first_play` y
`years[last].last_play`). En `wrapped.js` los `stats.totals?.first_play ||
years[0].first_play` de siempre funcionaban por el fallback, así que la primera
versión de `daysCovered()` (v=154) leyó `totals.last_play`, dio `undefined`, y
se fue callada al camino «devolver el año entero»: el tile seguía diciendo «de
365» y había que mirarlo en vivo para darse cuenta. Arreglado en v=155.

## Los dos «artistas» que no coinciden (v=154)
El Dashboard decía 3.353 y «Por artista» 2.211. **No es un bug y no es historial
contra likes**: los dos cuentan los MISMOS likes.
- `dashboard.js computeStats()` cuenta **todos los artistas acreditados** de cada
  track (`t.artists.forEach`), o sea con colaboraciones y «feat.».
- `by-artist.js build()` agrupa por el **artista principal** (`t.artists[0].name`),
  o sea una canción = un artista.

Medido en vivo sobre el mismo cache de 9.254 likes el 2026-08-23:
**3.351 acreditados contra 2.215 principales**, 1.136 de diferencia — artistas
que en la biblioteca de Ian solo aparecen como invitados. (Las diferencias
chicas contra los números que reportó Ian son el filtro de `isJunkTrack` del
dashboard y el `if (!t?.uri) return` de by-artist.) Desde v=154 las etiquetas
dicen «Artistas acreditados» y «artistas principales», con el porqué en el
`title`.

## El shimmer del esqueleto y prefers-reduced-motion (v=155)
`ui/skeleton.js` + el bloque `.skel` de `components.css`. El brillo es un
`background-image` con `background-size: 200%` que se desplaza un 100 % (un
ciclo entero, loop sin costura — la misma cuenta que el shimmer del sidebar).

⚠️ El primer intento de atenuarlo bajo `prefers-reduced-motion` fue un keyframe
aparte que animaba **`background-color`**, y no se veía NADA: el
`background-image` mide el 200 % del ancho y va `no-repeat`, así que **tapa el
color de fondo entero**. Atenuar por color ahí es apagar la animación sin
enterarse — justo lo que v=141 dice que no hay que hacer, y encima en silencio.
Lo que se atenúa es el **gradiente** (menos contraste entre el brillo y el
gris), conservando el mismo keyframe de `background-position` a 6,4 s en vez de
1,6 s. Verificado en vivo: bajo reduced-motion el `background-position` va de
`100%` a `81,25%` en 1,2 s — se mueve.

Ian tiene `enable-animations=false` en GNOME, o sea que el camino atenuado es
**el suyo**, no el caso raro: cualquier `animation: none` que se escriba acá lo
ve él primero.

## El menú de Home no tenía vuelta atrás (v=154)
En Home el sidebar es parte del layout (va **sin** `body.sidebar-hidden`).
Cerrarlo ponía esa clase, y **lo único que la saca es `applyRouteSidebar`, que
corre en `hashchange`**. Con el hash ya en `#home` no había ningún hashchange
que disparar: ni el hamburguesa ni el logo «Fonoteca» (un `<a href="#home">`
apuntando al hash actual). Reproducido en producción el 2026-08-23 — el menú
volvía, pero como **overlay con backdrop** encima del contenido, y el
hamburguesa quedaba **tapado debajo** (x=72, dentro de los 240px del sidebar).
Para recuperar el menú acoplado había que irse a otra ruta y volver, o recargar.

Desde v=154 el hamburguesa tiene dos comportamientos: en **Home** acopla y
desacopla (nunca overlay); en el **resto** abre overlay como siempre. Y la ✕
—que es un botón de cerrar overlay— se esconde mientras el menú está acoplado:
```css
@media (min-width: 769px) { body:not(.sidebar-hidden) .sidebar-close { display: none } }
```
Va dentro del `min-width: 769px` **por el mismo motivo que la regla de v=101**:
en mobile el sidebar es SIEMPRE overlay y ahí la ✕ tiene que quedarse.

## Marcar la vista activa: `data-route`, no `.nav-link` (v=154)
`markActiveRoute()` en `router.js` recorre **`[data-route]`**, no `.nav-link`, y
corre en el `hashchange` — el `<aside>` se arma una vez en `app.js` y no se
repinta nunca. Cubre los nav-links, las `.home-card` de `HOME_SECTIONS` y el
header del sidebar (que lleva `data-route="home"`, porque Home se entra por el
logo y era la única ruta sin marcar — justo aquella en la que el menú está
siempre a la vista).

⚠️ Se llama **dos veces**: antes del handler y después. Las `.home-card` nacen
DENTRO del handler de Home, así que con una sola pasada Home no marcaba nada.
🟩 **Desde v=309 la segunda pasada pregunta por la vigencia** (`if (rutaVigente(gen))`):
si saliste a mitad de la carga, la ruta vieja ya no marca nada al terminar. Ver «El router
también pregunta por la vigencia (v=309)».

⚠️ `data-route` tiene que coincidir con el hash **exacto**. Hasta v=153 dos no
coincidían (`discoverartists` contra `#discover-artists`, `newreleases` contra
`#new-releases`) y esos dos links no se marcaban nunca. Si agregás una ruta,
copiá el hash tal cual.

## La primera escucha sale del pipeline, no del JSON de álbumes (v=157)
Las fichas de artista y de álbum muestran «primera vez» con la fecha entera. El
dato **no existía**: `gen-stats.py` emitía solo el AÑO (`artist_first_year`), y
la `date` de `history-listened-albums.json` es el primer día que el álbum cumplió
el umbral de «escuchado» (4 pistas o 25 min el mismo día), que es otra cosa.

Ahora el pipeline emite el día de la primera play **válida (≥30 s)**:
- `history-artist-tracks` **v2**: `totals[artista]` pasa de 5 a **6** campos, el
  último es `"YYYY-MM-DD"`.
- `history-track-plays` **v5**: cada entrada de `albums` pasa de 4 a **5** campos,
  el quinto es `"YYYY-MM-DD"`.
Los dos son **append**, así que un lector viejo que desestructure los primeros
campos sigue andando. `history-processor.js` (el import BYOH) hace lo mismo.
Las dos `OWNER_PREV_KEYS` van **vacías**: reciclar el JSON anterior dejaría la
ficha sin fecha y sin fallar, o sea en silencio.
**Desde v=308 (`history-artist-tracks` v3) `totals[artista]` tiene OCHO campos**: el 7.º es
el tema de entrada y el 8.º el día del segundo tema (ver «🚪 `#puertas`», abajo).

⚠️ **La fecha del álbum se resuelve por `coverId()`, no por `albumKey()`.** Es el
mismo motivo que los plays de v=140: el export parte los discos colaborativos en
varias claves y cada una tiene SU primera vez. VULTURES 1 da **10 feb 2024** como
«Kanye West» y **16 feb 2024** como «¥$». `lookupAlbumStats` devuelve el
**mínimo** de las claves que comparten tapa — verificado en producción: la ficha
dice 10 feb 2024.

**No se muestra «última vez» en las fichas de artista/álbum, a propósito**: el
export termina en julio, así que la última escucha registrada no es la última de
verdad. La ficha de canción sí la muestra, pero ahí el par primera/última se lee
como el rango del historial y estaba desde antes.

## «Sus álbumes» de la ficha de artista (v=157)
`util/artist-albums.js`. La lista sale del historial (`history-track-plays.json`,
campo `albums`), **no de `/artists/{id}/albums`**: ese pagina de a 10
post-migración, cuesta una ristra de requests por ficha y trae discos que nunca
sonaron.

Las tapas salen de dos fuentes locales, las dos ya descargadas:
`history-listened-albums.json` primero y, si falta, el **cache de likes**
(`album.images`). La segunda no es un lujo: la primera solo cubre los discos que
alguna vez cumplieron el umbral de «escuchado», y **los singles no lo cumplen
nunca** — 2 de los 7 álbumes de «¥$» salían con el placeholder ♪.

⚠️ El truco del layout: la columna es `position:absolute` dentro de su celda del
grid (`.ac-albums` relativa, `.ac-albums-inner` con `inset: 0`). Si estuviera en
el flujo normal, sus 26 tapas definirían la altura de la fila y el modal se iría
a 85vh **siempre**. Así la altura la fija la columna izquierda y la lista
scrollea adentro. Medido en producción con Kanye West: columna 375 px, contenido
3.774 px. Abajo de 900px el mismo markup pasa a horizontal (`flex-direction: row`
+ `overflow-x: auto`), verificado en un viewport de 696 px.

## Paleta de colores (v=157)
`ui/theme-panel.js` + el botón «Paleta» del footer del sidebar. Escribe las
variables de `theme.css` **inline en `:root`** (le gana a la hoja) y las guarda en
`localStorage['fonoteca_theme_v1']`. `applyStoredTheme()` se llama en `app.js`
ANTES de armar nada: si se llamara después del primer render, el tema elegido
entraría como un flash de la paleta vieja.

Se eligen **8** colores; el resto se **deriva**, y ahí está lo que importa:
- `--color-accent-hover/soft/tint/glow` salen del acento. Dejarlas fijas
  significa un tema ámbar con el halo violeta de las tarjetas seleccionadas
  (`--color-accent-tint` se usa en 15 sitios).
- `--color-surface-hover` se mezcla hacia el **texto**, no hacia el blanco: en un
  tema claro «más claro» no se ve y el hover desaparecía.

**El tema claro se probó en producción** (preset «Papel»): Dashboard con los
cinco charts, Récords, Wrapped, buscador, sidebar, modales y las tres fichas.
Los `box-shadow` y los backdrops son negros con alpha y sobre claro quedan bien.
Lo que NO acompaña al tema, y sigue legible igual: los ticks de los charts
(`#8888A0` hardcodeado en `dashboard.js` y en las fichas) y el tooltip del
mosaico (`rgba(20,20,28,.95)` con texto blanco, que trae su propio fondo).

## `--color-text-muted` pasa AA en los cuatro presets, y los temas ya guardados se migran (v=290)

La tanda 38 midió el muted contra `--color-surface` en **2,48 · 3,00 · 3,02 · 3,52**
(violeta, ámbar, aguamarina, papel) y AA pide 4,5:1; contra `--color-elevated` era peor
(2,27 · 2,73 · 2,73 · 2,98). Lo usan **116 reglas de CSS** (106 de `color`, 2 de `border-color`
—`.cluster-dismiss:hover` y `.skips-chip:hover`—, 1 de `background` —la perilla de
`.theme-switch-knob`—…) **y 173 estilos en línea de JS** (57 solo en `listened.js`).

| preset | viejo | nuevo | bg · surface · elevated |
|---|---|---|---|
| violeta | `#55556A` | `#858595` | 5,44 · 4,95 · 4,54 |
| ámbar | `#6B6353` | `#8E8678` | 5,49 · 4,96 · 4,50 |
| aguamarina | `#4E6A63` | `#748D86` | 5,44 · 5,00 · 4,52 |
| papel | `#8B85A0` | `#6D6880` | 4,90 · 5,33 · 4,51 |

El criterio: ≥ 4,5:1 contra los TRES fondos, el mismo tono (solo se mueve la luminosidad,
mezclando hacia `--color-text`, como `expandTheme()` con el hover), el más cercano al viejo
que cumpla, y por debajo de `--color-text-secondary`. **En Violeta el margen es mínimo** —
secondary da 5,71 · 5,20 · 4,77 — y los dos niveles quedan a 0,27 · 0,25 · 0,23 de contraste:
casi iguales. Se pagó igual (la tarea era llegar a 4,5 y nada más); unificarlos o inventar un
tercer tono es otra decisión. Vive en DOS sitios para Violeta, que tienen que quedar iguales
(`css/theme.css` y `ORIGINAL` de `ui/theme-panel.js`; lo vigila el test).

🔴 **`write()` guarda los OCHO colores y `applyStoredTheme()` los repinta tal cual**, así que
cambiar `PRESETS` no le cambia nada a quien ya eligió un preset. `migrarTemaGuardado()`
(`theme-panel.js`) migra **solo si los ocho colores guardados coinciden exactamente** (hex
sin distinguir mayúsculas) con los ocho VIEJOS de uno de los cuatro presets —hasta v=290, la tabla
`MUTED_ANTERIOR` (los siete colores de hoy más el muted de antes); desde v=291, `PALETAS_ANTERIORES`, ver abajo—. Un solo color distinto es
una paleta tocada a mano: no se toca, **diga lo que diga el campo `preset`**. Es lo único de
la tanda que escribe sobre un estado del usuario. Sigue siendo SINCRÓNICA. ⚠️ **Si alguna
vez se cambia OTRO color de un preset, hay que ampliar esa tabla a los ocho viejos enteros.**

`tests/tema-contraste.test.mjs` (89 en v=290; 161 desde v=291): la cuenta (WCAG 2.x) y las ramas de la migración —preset
intacto migra, un color distinto no, `preset: null` a mano no, sin tema no hace nada, hex en
minúsculas, guardado corrupto, siete de ocho colores, idempotencia—. Antes de él ninguna puerta
medía el contraste de los tokens del tema: `familia-color.test.mjs` mide las doce pastillas de
`#covers`, que son colores fijos.

### En Violeta el secundario sube a `#9494A9` (v=291)

Con el atenuado de v=290, en Violeta los dos niveles quedaron a **0,27 · 0,25 · 0,23** de
contraste: el mismo gris (en los otros tres presets, 1,13 a 1,75). Se **sube el secundario**, no
se baja el atenuado: legible gana sobre bonito, y el atenuado acaba de llegar a AA.

| Violeta | color | bg · surface · elevated | separación con el atenuado | hasta el texto `#F0F0F5` |
|---|---|---|---|---|
| secundario antes | `#8888A0` | 5,71 · 5,20 · 4,77 | 0,27 · 0,25 · 0,23 | 11,67 · 10,62 · 9,74 |
| secundario ahora | `#9494A9` | 6,65 · 6,05 · 5,55 | **1,21 · 1,10 · 1,01** | 10,74 · 9,77 · 8,96 |
| atenuado (no cambió) | `#858595` | 5,44 · 4,95 · 4,54 | — | — |

El criterio es el de v=290: el mismo tono (240°, violáceo), mezclado hacia `--color-text`, **el
más cercano al viejo que deja ≥ 1,0 de separación contra los tres fondos**. El margen contra
`--color-elevated` es mínimo (1,01): el paso anterior (`#9393A9`) no llega. Vive en los mismos
DOS sitios (`css/theme.css` y `ORIGINAL` de `ui/theme-panel.js`). Los otros tres presets no se
tocaron. ⚠️ Los `#8888A0` **hardcodeados** de los ticks de los charts (`dashboard.js`,
`artist-card.js`, `track-card.js`) NO siguen al tema y no se tocaron.

**v=293 (tanda 42): el secundario sube otra vez, a `#9898AD`.** El 1,01 contra `--color-elevated`
pasaba raspando: el criterio de v=291 era «el más cercano al viejo que deje ≥ 1,0» y se quedó en
el primer color que cumplía. `#9898AD` es el mismo tono (240°), sobre la misma recta de mezcla de
`#8888A0` hacia `--color-text`:

| Violeta | bg `#0A0A0F` · surface `#16161F` · elevated `#1E1E2A` | separación con el atenuado | hasta el texto `#F0F0F5` |
|---|---|---|---|
| secundario de v=291 `#9494A9` | 6,65 · 6,05 · 5,55 | 1,21 · 1,10 · **1,01** | 10,74 · 9,77 · 8,96 |
| secundario de v=293 `#9898AD` | 6,99 · 6,36 · 5,83 | 1,55 · 1,41 · **1,29** | 10,40 · 9,46 · 8,68 |

Mismos DOS sitios (`css/theme.css` y `ORIGINAL`). El piso general del test sigue en 1,0 (los otros
tres presets dan 1,13 y no se tocaron); **solo Violeta** lleva además un piso de 1,25 contra los
tres fondos. Los `#8888A0` hardcodeados de los charts siguen sin tocarse.

🔴 **La migración ya no es «el muted de antes»: son las paletas viejas ENTERAS**
(`PALETAS_ANTERIORES`, los ocho colores escritos a mano; `MUTED_ANTERIOR` ya no existe). Es la
advertencia que dejó v=290, cumplida. Violeta tiene **dos**: la de v=157-v=288 (atenuado
`#55556A`) y la de v=290 (atenuado `#858595`, secundario todavía `#8888A0`). Las dos terminan en
la de hoy **en una sola carga** —la migración no encadena pasos, va directo de cualquier paleta
vieja a la actual— y solo reescribe los colores que cambiaron. La regla no cambió: **los ocho
tienen que coincidir exacto**, o no se toca. Probado en el navegador el 11/10 con tres perfiles
(v=288, v=290 y uno con el borde tocado a mano, que no migró). ⚠️ **Al cambiar otro color de
cualquier preset: agregar a esa tabla la paleta de HOY, entera, antes de tocar `PRESETS`.**

🔴 **Desde v=293 Violeta tiene TRES paletas viejas**: a las dos de arriba se suma la de
v=291-v=292 (secundario `#9494A9`, atenuado `#858595`, `hasta: 292`). Las tres terminan en la de
hoy en una sola carga. Probado en el navegador el 11/10 con otros tres perfiles: la de v=290 y la
de v=291 migran a `#9898AD`; la de v=291 con el borde tocado a mano no migra y conserva su
`#9494A9`. La advertencia de arriba se cumplió otra vez, y sigue valiendo para el próximo cambio.

`tests/tema-contraste.test.mjs` pasó de 89 a 161: la separación ≥ 1,0 en los cuatro presets, el
secundario en AA y por debajo del texto, y los dos Violeta viejos. Visto fallar con `#8888A0`.
En v=293, 186: el piso de 1,25 de Violeta y el tercer Violeta viejo. Visto fallar con `#9494A9`
y sin la entrada `hasta: 292`.

## `.covers-chip.is-on`: el anillo en vez del blanco sobre el acento (v=290)

Toda pastilla elegida de `#covers` pintaba `color: white` sobre `background: var(--color-accent)`:
violeta 5,70 · **ámbar 2,84** · **aguamarina 1,89** · papel 7,10 — fallaba AA en dos de los
cuatro presets. Ahora `.covers-chip.is-on` conserva el fondo y el texto (`--color-surface` y
`--color-text`) y marca la selección con `border-color: var(--color-accent)` y
`box-shadow: 0 0 0 2px var(--color-accent)`, igual que las pastillas de color desde v=288.
Alcanza a TODA `.covers-chip.is-on`: las de año y el «Todos» de cada fila. `.covers-chip-color.is-on`
y `.covers-chip-sincolor.is-on` la pisan (misma especificidad, van después: **si se reordenan
dejan de pisarla**; lo vigila `tests/covers-chip-elegida.test.mjs`). El `:hover` de una elegida no
hace nada, igual que antes de este cambio. **Solo esta regla**: hay ~30 `color: white`/`#fff` más en
las hojas (inventario en `fonoteca-migracion/PENDIENTES.md`) que no se tocaron.

## PENDIENTES anotados en v=157
- ~~**La clave del tema no tiene prefijo por usuario.**~~ ✅ **Resuelto en
  v=159**: `prefKey()` en `storage.js`, aplicado a `fonoteca_theme_v1` y
  `fonoteca_anim_v1`, con migración del valor guardado. **Siguen sin prefijo las
  otras ~8 claves de preferencia** — ver la sección de arriba.
- **Los cuatro .txt gitignoreados de la raíz** (`RESUMEN-MAESTRO.txt`,
  `FONOTECA-funciones-y-pendientes.txt`, `FONOTECA-PROMPT-PARA-OTRA-IA.txt`,
  `NEXT-PROMPT.txt`) **NO se borran**: son doc viva y se actualizan cada tanda.
  `FONOTECA-funciones-y-pendientes.txt` es el único inventario de funciones,
  bugs abiertos y pendientes que existe. (En la tanda 8 se pidió borrarlos y
  después Ian retiró el pedido: seguí actualizándolos.)
- ~~**#covers congela el renderer** con 2.449 tapas (viene de la tanda 7).~~
  ✅ Cerrado en v=181 (2026-09-01) — **y REABIERTO el 2026-09-03**: el arreglo
  de v=181 metió un bucle de carga/descarga que dejaba la grilla vacía en Mini y
  Chico. ✅ **Cerrado de verdad en v=193/194**, ver la sección «El tope de
  `lazy-img` no puede blanquear lo que se está viendo». Tabla completa
  antes/después en `/home/ian/fonoteca/consumido/mediciones/MEDICION-COVERS-2026-09-03.txt`.
- **La playlist «fonoteca · sin escuchar» no existe en la cuenta de Ian**
  (verificado 2026-08-28 contra sus 39 propias). El criterio `sinescuchar` de
  v=165 la cruza igual y descarta 0 hasta que aparezca. Falta saber dónde
  fueron a parar los singles que Ian dice haber guardado desde la tanda 4.
- **El gate del arranque es una sola request a `/me`, y `/me` es lo que se
  rate-limitea.** El 2026-08-29, con `/me` en 429 `QUOTA_EXCEEDED`, `GET
  /albums/{id}/tracks` devolvía **200**: la app entera estaba caída con el resto
  de la API sana. Como el user id ya está en `fonoteca_last_user_id`, el
  arranque podría degradar a ese valor en vez de mostrar la pantalla de bloqueo.
- **Zapear de ruta rápido con los caches fríos dispara el crash-guard**:
  «Algo falló por detrás: Cannot set properties of null (setting 'onclick')».
  Es el render asíncrono de alguna vista terminando DESPUÉS de que el router ya
  cambió de ruta y escribiendo un `onclick` sobre un nodo que ya no está.
  Reproducido el 29/08 saltando entre 8 vistas pesadas cada 200 ms; con los
  caches calientes no aparece. No se identificó cuál de las vistas es.
- **El `<audio>` de `ui/preview-player.js` no tiene listener de `error`.** Una
  URL de preview muerta deja el pill diciendo «vía iTunes» sin sonar y sin
  avisar. Medido el 29/08 sobre las 59 URLs de `#skips`: 59/59 cargan, así que
  hoy no molesta — pero el día que moleste, el síntoma va a ser silencio y no
  un error.
- ~~**Queda flojo el match de un tema pedido SIN versión contra un candidato CON
  versión**~~ ✅ **Apretado en v=185 (2026-09-01)**. Medido ANTES de tocar
  código, con el mismo método de la tanda v=150 (100 tarjetas al azar de
  `#skips`, 100 de `#sin-clasificar`, secuencial y con pausa contra iTunes —
  no en paralelo, que en v=150 le hizo cortar a Apple y falseó la medición):

  | | itunes | deezer | embed |
  |---|---:|---:|---:|
  | `#skips` antes | 77 | 20 | 3 |
  | `#skips` después | 79 | 20 | **1** |
  | `#sin-clasificar` antes | 79 | 19 | 2 |
  | `#sin-clasificar` después | 79 | 19 | 2 |

  Dos cambios en `track-match.js`: `EDITION_TAIL` suma «from…» como cola de
  atribución a película/serie (no es una versión distinta, es ruido — se borra
  igual que "remaster"), y `versionesCompatibles()` deja de exigir que las dos
  colas de versión estén vacías: un pedido SIN versión ahora acepta cualquier
  versión del candidato. La dirección contraria no se tocó — pedir un remix
  sigue sin aceptar el original.

  **Los únicos dos cambios reales de los 200** fueron «Honest - From The
  Amazing Spider-Man 2 Soundtrack» (The Neighbourhood) y «Time - From the
  Motion Picture "Amsterdam"» (GIVĒON), los dos de embed a iTunes.
  **Verificados a mano contra lo que devolvió iTunes**: la misma canción, el
  mismo artista, sin ningún falso positivo. El resto de los 200 —incluidos
  los que ya resolvían por iTunes/Deezer antes del cambio— resolvió por el
  MISMO proveedor que antes, id por id: la vía nueva (`versionesCompatibles`)
  no desplazó ningún match existente por uno distinto. `preview_provider_map`
  sube a v5 porque la comparación cambió. 8 asserts nuevos en
  `tests/track-match-version.test.mjs` (26 en total). Ver la sección de v=167
  para el caso que dejó esto documentado originalmente.
- ~~**`#new-releases` no tiene los chips de tipo** (Todo / Álbumes / EPs /
  Singles). Los de v=165 se pusieron solo en `#discover-artists`, que era donde
  el EP quedaba escondido; en Novedades no hay filtro por tipo y no esconde
  nada, pero las dos vistas ya no ofrecen lo mismo.~~
  ✅ **Falso desde v=166** (corregido en la tanda 150): `new-releases.js` tiene
  `KINDS` / `KIND_LABEL` y los chips `data-kind` desde el commit `11850fe7`
  (29/08/2026, `git log -S "KIND_LABEL"`). Desde v=386 «📚 Por escuchar» de
  `#listened` también los tiene: ver la sección de la tanda 150, arriba de todo.

## Animaciones de entrada al scrollear (v=159)
`src/js/ui/reveal.js`. Un `IntersectionObserver` compartido, `unobserve` al
revelar, solo opacidad + `translateY(16px)` en 520 ms. Lo usan Dashboard (29
elementos) y Wrapped (26).

⚠️ **La regla dura: si algo falla, el contenido queda VISIBLE — y se garantiza
por ESTRUCTURA, no por cuidado.** El CSS **no oculta nada**: `.reveal-armed` es
la clase que esconde y la pone el JS en el mismo paso en que llama a `observe()`.
Si el módulo no se importa, tira al importarse, `IntersectionObserver` no existe
o `observe()` falla, la clase **nunca se agrega**. **Nunca escribas
`.algo { opacity: 0 }` en la hoja esperando una clase que puede no llegar**: ese
es exactamente el fallo que esta estructura evita. Probado en producción
rompiendo `observe()` a propósito: 26 fallos de armado y la vista intacta.

Al terminar la transición se **quitan** las clases y el `transition-delay`
inline. No es cosmético: `.reveal-in` y `.year-tile` tienen la misma
especificidad (0,1,0), así que una `.reveal-in` residual le ganaría por orden de
hoja a la transición propia del `:active`.

**Los charts se animan por el CONTENEDOR, ya instanciado.** Un contenedor en
`opacity: 0` **sigue midiendo**, así que Chart.js no se entera (verificado: los
7 canvas conservan 565/1202 px). Lo que sí lo rompe es instanciarlo dentro del
callback del observer o con el contenedor en `display: none`, donde mide 0. Por
eso `armRevealAll` va **después** de `buildCharts()`.

**Armá donde el elemento NACE.** `renderDashboard` arma lo que pinta, pero los 5
stat tiles del historial los escribe `hydrateHistorySection` después: hasta v=160
la sección entraba a medias (los charts animaban, los tiles aparecían de golpe).

**`releaseReveal(root)` antes de repintar**: un `IntersectionObserver` mantiene
referencia FUERTE a lo que observa, así que los nodos que se van con un
`innerHTML = …` no se liberan solos (caso: cambiar de año en el Wrapped).

El toggle vive en `ui/theme-panel.js` con tres estados (`auto` / `siempre` /
`nunca`) y **un cartel que dice cuándo está apagado porque el sistema pide
movimiento reducido** — sin él se lee como roto, igual que las barritas del
player de v=88. Por eso las reglas nuevas de `main.css` **no** llevan
`@media (prefers-reduced-motion)`: quién anima lo decide `animationsEnabled()`
en JS, porque el toggle puede forzar por encima del sistema. Los 10 bloques de
reduced-motion que ya existían **no se tocaron**.

## Los filtros de descubrir comparaban por título exacto (v=165)

`#discover-artists` y `#new-releases` dejaban pasar tres cosas distintas que
son el MISMO problema: el cruce se hacía por el título tal cual, y cualquier
agregado lo esquivaba.

**Medido en producción el 2026-08-28**, sobre los **1.097** que veía Ian (chip
«Todo», ventana «Últimos 5 años», 150 artistas escaneados). Quedan **948**:
un recorte del **13,6 %**, muy por debajo del 40 % que Ian puso como techo.

| criterio nuevo | se caen |
|---|---|
| `edicion` — otra edición de un disco tuyo | **1** (5 con la ventana en «Cualquier año») |
| `single` — el tope de pistas y la clave BASE | **30 más** de los que ya se caían |
| `repetido` — el mismo tema repetido en la lista | **118** (56 grupos) |
| `sinescuchar` — ya está en la playlist | **0**, ver abajo |

### `util/edition-suffix.js` — el agregado de edición
`baseDeEdicion(titulo)` devuelve el título sin su cola de edición (Deluxe,
Expanded, Bonus, Anniversary, Remastered, Complete Edition, 10th Anniversary…),
en las **tres** formas de escribirla: entre paréntesis o corchetes, detrás de un
guion, y **pegada sin separador** («Igor Deluxe», «Sombras Complete Edition»),
que es la que `albumKey` no cubría.

⚠️ **Esto NO es aflojar `albumKey`.** El trozo se saca solo si **TODAS** sus
palabras están en la lista (`NUCLEO` + `RELLENO` + año + ordinal) y al menos una
es del núcleo. Por eso `American Football (LP2)`, `Crystal Castles II`, `÷` y
`eternal sunshine (slightly deluxe and also live)` salen intactos: les sobra una
palabra que no está en la lista. La cola sin separador va con una lista **más
corta todavía**, porque sin delimitador una palabra ambigua se come parte del
nombre real (`Midnight Gold` → `Midnight`).

El criterio es **simétrico por construcción**: se le saca el agregado a los dos
lados y se comparan las bases, así que da igual si el deluxe es el candidato o
el que ya escuchaste. Y solo suma cuando la clave exacta NO alcanzó, para que el
contador del chip diga cuántos descarta ÉL y no los de al lado.

### El filtro de singles no estaba roto: miraba para otro lado
«Timeless (Remix)» de The Weeknd seguía apareciendo con el filtro encendido.
El índice **sí** tenía `timeless||the weeknd`; lo que fallaba era el tope:
`MAX_PISTAS_SINGLE = 2` y ese lanzamiento tiene **3 pistas** (verificado contra
el caché de escaneo real). Un filtro que no descarta nada se lee como roto y
estaba funcionando: el candidato ni siquiera llegaba a la comparación.

Dos cambios:
- el tope pasa a `< EP_MIN_TRACKS` (menos de 4), o sea el **mismo** umbral de
  `util/release-size.js`. Un número menos que inventar, y coherente con los
  chips «Álbumes / EPs / Singles»: lo que el chip llama single es exactamente
  lo que este criterio mira;
- el índice `temaEnAlbum` ya no se limita a los likes cuyo álbum figura en
  `history-listened-albums.json`. Ese JSON es un subset por umbral y **termina
  donde termina el export**, así que los temas de 2025-2026 —justo los que
  tienen remixes dando vueltas— no estaban. Ahora también entra el like que vive
  en un álbum de 4+ pistas: 5.823 → **7.494 temas**.

### `songKeysCandidatas` / `songKeyBase` (`util/song-identity.js`)
⚠️ **`songKey` NO se tocó**: está portada a Python en `scripts/gen-stats.py` y
verificada contra 3.853 pares. Lo nuevo es una capa ENCIMA, que solo usan los
filtros de descubrimiento.

`songKey` ya cubría «Tema (Remix)» (lo tira `normText` con los paréntesis) y
«Tema - X Remix» (lo tira `REMIX_TAIL`). Lo que no cubría es la tercera forma:
la cola **pegada sin separador** — «Timeless Sped Up», «Die For You Acoustic».

Devuelve **varias** claves y no una porque el nombre del remixero va DELANTE de
la palabra («Timeless DEVAULT Remix») y sin separador no hay forma de saber
dónde termina el título: se prueban también los prefijos más cortos. El recorte
se corta en **2 tokens**, para que «One More Time VIP» no pueda matchear un
«One» cualquiera — un falso positivo acá es SILENCIOSO y uno negativo es
visible, la misma asimetría de v=152.

### El mismo tema cuatro veces (`dedupPorTema`)
Agrupa por `songKeyBase` —que incluye el artista, así que dos artistas nunca se
fusionan— y deja un representante. **El representante es el lanzamiento MÁS
GRANDE**, no el primero: un álbum y su single pueden compartir título, y
quedarse con el que tiene más pistas garantiza que el disco no se pierda por
culpa de su propio adelanto. A igualdad de pistas gana el más viejo, que es el
criterio que ya usaba `dedupDisco`.

El caso real que lo justifica: **«Desire» de Calvin Harris son ONCE entradas**
en la lista (VIP Mix, Sub Focus Remix, Steve Aoki & Kaaze, Don Diablo, MEDUZA,
Acoustic, Cedric Gervais, Hannah Laing, Alok, Extended y el pack de 11).

Va **al final** y sobre lo que sobrevivió a los demás: es el único criterio que
no mira un lanzamiento sino la lista entera.

### Tres divisiones, no dos (`releaseKind`)
Spotify no tiene tipo «EP»: `album_type` solo vale album/single/compilation y un
EP de 6 temas viene marcado como 'single'. Los chips pasan a
**Todo / Álbumes / EPs / Singles**, con el mismo `EP_MIN_TRACKS = 4` de v=127.
Medido: **79 EPs** que estaban mezclados entre 882 singles.

⚠️ Y de paso: `processArtist` repartía lo no escuchado en `unheardAlbums`
(`type === 'album'`) y `unheardSingles` (`type === 'single'`). Los
**recopilatorios no caían en ninguna de las dos** y la vista no los mostraba
nunca, con ningún chip. Ahora se guarda también `unheard` entero; los dos campos
viejos siguen ahí porque el caché de escaneo de 7 días los tiene y no vale la
pena forzar un rescán de 150 artistas.

### Si la biblioteca no se pudo leer, el filtro lo dice (v=364)
«Fuera los de tu biblioteca» cruza contra `getSavedAlbums()`. Hasta v=363, si esa lectura fallaba, `buildFilterContext()` lo
avisaba solo por `console.warn`, el chip dejaba de descartar **sin decirlo en pantalla** y el contexto fallido quedaba en
`ctxCache` hasta recargar. Desde v=364 (tanda 127):
- el contexto lleva **`bibliotecaFallo`**: `true` si la lectura tiró, `false` si salió bien **aunque esté vacía**;
- **un contexto con `bibliotecaFallo: true` no se memoiza** (la regla de v=219): la próxima apertura de la vista vuelve a pedir.
  Dentro de la misma apertura no se reintenta: un repintado usa el contexto que ya tiene;
- las dos vistas llaman a `pintarAvisoBibliotecaFiltros(state.filterCtx, state.filtros)` (`features/discover-common.js`) en su
  `refreshList()`. Con el fallo **y** el chip encendido pinta UNA línea justo debajo de `#disco-filtros`, en
  `--color-text-secondary`: «No se ha podido leer tu biblioteca de Spotify: «Fuera los de tu biblioteca» no está descartando
  nada.». Con el chip apagado o la lectura bien, **no queda ningún nodo** (el DOM de la vista sana no cambió). Clase propia,
  `.disco-filtros-aviso-biblioteca` (`components.css`).

Guardas: `tests/biblioteca-lectura.test.mjs` y el caso nuevo del banco `tests/banco/novedades.html` (`/me/albums` en 500: la
línea con el chip encendido, nada con el chip apagado ni con la lectura sana, la segunda apertura vuelve a pedir, y el contraste
en los cuatro presets: 6,51 a 6,99). ⚠️ En pantalla se midió `#new-releases`; `#discover-artists` usa la misma función y no
tiene banco propio para esto. ⚠️ «Guardar álbum» / «Guardar single» **no invalida este contexto**: lo recién guardado sale de la
lista por `markAlbumResolved()`, no por este chip (`PENDIENTES.md`, «Tanda 127»). 🟩 La caché de `getSavedAlbums()` sí la tira desde
v=372 (ver «Guardar un ÁLBUM»).

#### El cruce por id (v=370)

La tanda 133. **Antes**, `buildFilterContext()` guardaba de cada álbum de la biblioteca solo `albumKey(nombre, artista principal)` (en
`guardados`) y su base de edición (en `basesTuyas`), y **tiraba el `alb.id`**. C2 de `motivosDeDescarte()` cruzaba el lanzamiento solo por
`albumKey(al.name, artista)`, donde `artista` es el artista que estás explorando (el `a.name` que pasan `#discover-artists` y
`#new-releases`), no el del lanzamiento. **Ahora** el contexto lleva además **`idsEnBiblioteca`**: los `alb.id`, en el MISMO bucle (si la
lectura tira, queda vacío como `guardados` y `bibliotecaFallo` dice lo mismo que antes; el memo de v=364 no cambió). C2 descarta por
«biblioteca» si la clave está en `guardados` **o** si `al.id` existe y está en `idsEnBiblioteca`.

- **Lo que arregla** (las formas 2 y 3 de la tanda 127): el mismo lanzamiento guardado como «X - Single» (mismo id, otro nombre) y el
  guardado a nombre de **otro artista principal**. Las dos daban «0» en la cuenta del chip.
- **Lo que NO arreglaba**: lo recién guardado sin recargar (la caché de 60 min de `saved_albums_v2` y el `ctxCache` memoizado; la forma 1).
  🟩 **Desde v=372 (tanda 135) sí**, para quien lo podía ver: un guardado confirmado tira `saved_albums_v2`, y el chip «Solo los de tu
  biblioteca» y «📚 Por escuchar» de `#listened` lo ven al instante (ver «Guardar un ÁLBUM», en «Decisiones de API»). El `ctxCache` no se
  toca, a propósito: en `#new-releases` y `#discover-artists` el disco guardado sale por `markAlbumResolved()` y `albumIsUnheard()` ANTES de
  los filtros, así que el contador de «Fuera los de tu biblioteca» no lo contaba ni lo contaría con el id anotado (medido contra v=371:
  4 → 4 al guardar).
- **El cruce por nombre se quedó tal cual.** Un item de la biblioteca sin `album.id` entra solo por nombre; un lanzamiento sin `id` (la
  base guarda los que llegan sin id en `unirItems`, aunque `slimDe` siempre copia `al.id`) se cruza solo por nombre, sin tirar. C2 usa
  `ctx.idsEnBiblioteca?.has(…)`: un contexto armado a mano sin el conjunto tampoco tira.
- ⚠️ **El movimiento de «edicion» a «biblioteca».** Un lanzamiento guardado con su MISMO id y un agregado en el nombre guardado («X Deluxe»
  en la biblioteca, «X» en la discografía) caía hasta v=369 por `edicion` (C4) y ahora por `biblioteca`: C4 no suma si ya cayó por C2. Se
  esconde igual con los dos chips encendidos; lo que cambia son los contadores, y que con «Fuera los de tu biblioteca» APAGADO ahora se ve
  (antes lo escondía «edicion»). En el banco sembrado: con fd3f085, biblioteca 1 y edicion 1, 10 tarjetas con el chip y 11 sin él; con
  v=370, biblioteca 4 y edicion 0, 8 con el chip y 12 sin él. Se movió 1 (el «Deluxe»).
- **Cuesta 0 peticiones**: el id ya venía en la respuesta de `/me/albums`. Medido en el banco contra fd3f085 y contra v=370: abrir
  `#new-releases` = `[GET /me/albums?limit=50]`, apagar y encender el chip = `[]`. La tabla de costos no cambia.
- Ninguna otra regla cambió: ni `listened`, `edicion`, `single`, `repetido`, `sinescuchar`, ni `albumKey`, `claveBaseDeEdicion`,
  `getSavedAlbums()` o la caché. El chip «Solo los de tu biblioteca» de `#listened` no usa este contexto (tiene su propio cruce por
  `album.id`, `idsDeBiblioteca()` en `listened.js`) y no se tocó.

Guardas: **`tests/biblioteca-por-id.test.mjs`** (`api.js` y `discover-filters.js` REALES con `dobles/loader-t127.mjs`, datos inventados;
los casos (a)-(h) y la conservación (i): sobre 36 lanzamientos con todos los criterios ejercitados, los mismos motivos que fd3f085 —sacado
con `git show` y cargado en el mismo proceso como `data:`— en los 32 que no están por id. `RAIZ_T133` para correrlo contra otra copia;
rojo contra fd3f085 en 7 de 32) y el caso T133 del banco **`tests/banco/novedades.html`** (la app entera con la Spotify simulada y cuatro
álbumes guardados inventados; `?medir=t133` solo cuenta, sin afirmar: así se midió el «antes»). El banco: rojo contra fd3f085 en 3 de 3
corridas, y verde en **10 de 10** corridas contra v=370 (reloj virtual 44.275-44.448 ms, dentro de los 120 s de su presupuesto).

### La playlist «fonoteca · sin escuchar» NO EXISTE
🟩 **Desde v=301 la app ya no escribe en ella**: «Guardar single» va a la
biblioteca de álbumes, como «Guardar álbum» (ver «Guardar un ÁLBUM» en
«Decisiones de API»). El criterio `sinescuchar` la sigue leyendo por lo que ya
tenga; lo que haya ahí no se movió.

El criterio `sinescuchar` cruza contra los items de esa playlist —la que escribía
`guardarLanzamiento` para los lanzamientos de menos de 4 pistas hasta v=300—. Verificado en
vivo el 2026-08-28 contra las **39 playlists propias** de Ian: **no está**. Hay
seis `fonoteca · ocultos (…)` y ninguna `fonoteca · sin escuchar`. Por eso el
chip descarta 0. El código degrada en silencio y avisa por consola; el día que
la playlist exista, el filtro empieza a contar solo.

### La ficha de álbum de descubrir es la compartida
No había «una versión aparte»: `#discover-artists` ya llamaba a
`openAlbumCard()`. Lo que se veía distinto eran dos cosas:
1. `.album-modal-no-data` **no tenía NINGUNA regla de CSS** —se buscó en las
   tres hojas y no existía—, así que «Sin datos de escucha en tu historial» se
   pintaba con el cuerpo del modal y gritaba. En estas dos vistas lo hace
   SIEMPRE, porque ahí ningún álbum tiene datos por definición. Ahora es una
   línea de 12 px gris, la misma que «Primera vez»;
2. faltaban los botones de la vista. `openAlbumCard` acepta
   `acciones: [{label, title, onClick}]` y las pinta detrás de las dos de
   siempre. **Cada acción aprieta el botón real de la tarjeta**
   (`accionesDeLaTarjeta` en `discover-common.js`), así que el guardado, el
   likeo, el picker y los dos stores siguen viviendo en un solo sitio y la
   ficha no puede desincronizarse de la grilla.

### «Volver arriba» ya estaba y funciona
Se verificó en producción en **las dos** vistas: aparece pasadas dos pantallas
(~1.300 px) y la capa de abajo lo mantiene por encima de la barra de selección
(medido con una tarjeta marcada: el botón en y=583 y la actionbar en y=579, sin
solaparse). `installBackToTop()` descubre el scroller solo y acá el que scrollea
es el documento, así que no hacía falta enchufar nada. **Ojo al medir**: fijar
`scrollingElement.scrollTop` desde la consola NO lo dispara de forma fiable —
hay que scrollear con la rueda de verdad.

## Claves de preferencia por usuario (v=159)
`prefKey(base)` y `migratePrefKey(base)` en `src/js/storage.js`. Aplicado a
`fonoteca_theme_v1` y `fonoteca_anim_v1`; las otras ~8 preferencias siguen
globales.

⚠️ **El prefijo sale de `fonoteca_last_user_id`, NUNCA de `getCurrentUserId()`.**
El segundo es **async** (`api.js:829`, hace `GET /me` la primera vez) y
`applyStoredTheme()` corre **sincrónico** en `app.js:648`, antes del primer
frame: prefijar con un id async pinta la paleta de fábrica y salta a la elegida
un instante después, o sea **flash de tema**. `fonoteca_last_user_id` lo escribe
`getCurrentUserId()` de forma sincrónica en `api.js:848`.

⚠️ **Al prefijar una clave que ya está en uso, MIGRÁ el valor.** Leer la clave
prefijada sin mudar la vieja primero devuelve vacío y la preferencia se pierde
**sin fallar**. `migratePrefKey()` copia y borra, y solo migra si la prefijada
está vacía. Suite: `tests/pref-key.test.mjs`, 13 asserts.

## El cruce de #listened usaba dos claves distintas (v=164)
`groupItemsByAlbum()` (`features/listened-shared.js`) sacaba el artista de
`album.artists[0].name` —el del ÁLBUM— y `attachLikes()` (`features/listened.js`)
del artista principal **más frecuente entre las pistas likeadas**. Para un
recopilatorio, una banda sonora o un disco donde lo likeado son colaboraciones
los dos **no coinciden**, y `albumKey(nombre, artista)` daba claves distintas
para el mismo disco. Con otra **edición** ya registrada tampoco lo salvan las
otras dos redes del cruce: otra edición es otro id de álbum (falla
`registeredIds`) y otras pistas (falla `registeredUris`). Resultado: «Quizás
escuchaste y no registraste» ofrecía discos ya añadidos, al añadirlos quedaban
registrados **dos veces** y aparecían en «Duplicados» — o sea que **el bug de
cruce se leía como un bug de otra vista**. Desde v=164 los dos lados llevan
`artistAlts` (todos los artistas principales vistos) y se cruzan por cualquiera.
⚠️ `artistAlts` viaja como **array, no como Set**: `albums` se guarda en IDB con
`JSON.stringify` y un `Set` se serializa como `{}`. ⚠️ Y al cambiar la forma de
algo cacheado hay que bumpear la clave: `cacheKeyFor` pasó a
`listened_grouped_{id}_v2`, sin eso el caché de 24 h seguía con la clave vieja.
Suite: `tests/listened-cruce.test.mjs`, 10 asserts.
➜ **Desde v=371 el ♥ de la tarjeta ya no sale de `attachLikes` a solas**: `a.likes` lo cuenta `util/likes-de-la-obra.js`, la misma
regla que la ficha de álbum (ver «Tus me gusta de otra edición (v=371)»). `likesByKey` y este cruce de registro no cambiaron.

## 📚 «Por escuchar» en `#listened` (v=366)

La tanda 129, pedido de Ian: los álbumes de su biblioteca de Spotify que todavía no están en su registro de escuchados, para oírlos
con los previews, darle ♥ a lo que guste y marcarlos.

- **Qué hace.** En la cabecera de `#listened`, junto a «🎧 Sin registrar», un botón **«📚 Por escuchar»** (`#listened-porescuchar-btn`),
  **sin número**: un número obligaría a pedir la biblioteca al abrir la vista. Abre un modal (`openPorEscuchar()`, `listened.js`) con los
  álbumes de `getSavedAlbums()` que NO están en el registro, del guardado más nuevo al más viejo (`added_at`). Arriba, «N álbumes de tu
  biblioteca que todavía no has marcado como escuchados.» y «Actualizar» (`getSavedAlbums({ force: true })`). Cada fila: tapa, nombre,
  artistas, **«Escuchar»** (la ficha de álbum con `albumId`, o sea sin `/search`, con la acción «Ya lo escuché» por `acciones`;
  `album-card.js` no se tocó) y **«Ya lo escuché»** directo.
- **La regla del cruce, en UN sitio: `util/registro-escuchados.js`** (pura, no importa nada; la clave `albumKey` se la pasa quien
  llama). `indiceDelRegistro(albums, claveDe)` y `estaRegistrado(indice, { claves, ids, uris })` los usan **las dos listas**:
  `computeUnregistered()` (que ya no arma su propio índice; lo descartado a mano se queda en ella porque es de esa lista) y
  `pendientesDeBiblioteca()` (para un álbum de la biblioteca, las señales son el id y la clave con CADA artista del álbum). ⚠️ **No
  escribas otra copia del cruce** (la regla de v=219). `window.__unregDiag` conserva una copia vieja **a propósito**: mide el cruce de
  antes de v=164 y no decide nada en pantalla.
- **Por qué no hay playlist nueva ni estado nuevo.** Lo pendiente se CALCULA (biblioteca menos registro) y «escuchado» es la playlist de
  escuchados de siempre. Ian había propuesto una playlist con una canción de cada álbum que se fuera vaciando: no se hizo, a propósito,
  para no escribir en su cuenta nada que no fuera el registro. Ni IndexedDB ni `localStorage` nuevos.
- **La pista representativa** (`elegirPista()`, en este orden): (a) una tuya de ese álbum en me gusta (`likesByKey`, por id del álbum o
  por clave; 0 peticiones); (b) la primera de `album.tracks.items` si `/me/albums` la trajo (0 peticiones); (c) la primera de
  `getAlbumTracks(id)` (1 GET). ⚠️ **Si `/me/albums` trae las pistas en la Spotify real NO lo verificó esta tanda.** El comentario de
  `getSavedAlbums()` dice que el 22/08/2026 se vio en vivo «con el tracklist adentro», pero nadie lo volvió a mirar: de eso depende que
  «Ya lo escuché» cueste 1 o 2 peticiones cuando el disco no tiene me gusta. En la simulada se ejercitan (b) y (c); (a), solo en Node.
- **«Ya lo escuché»** (`marcarEscuchado()` + el modal): `addTracksToPlaylist(playlistInfo.id, [uri])` **sin confirmación** (como los
  otros «añadir a escuchados» de la vista), toast verde ««X» añadido a escuchados», la fila se va, el número baja, `addAlbumsLocally()`
  con id, nombre, artista, `artistAlts`, año y tapas, y si venía de la ficha, la ficha se cierra. **Dos clics = un POST**: el id entra
  en `enCurso` y el botón se deshabilita en el mismo paso del clic. **No se comprueba después del POST** que la pista quedó (los otros
  «añadir a escuchados» tampoco lo hacen).
- **Si algo falla.** Sin pista, el POST en 403 o la red: toast rojo «Error al añadir: » + el error crudo (y `console.warn('[listened]
  …')`), la fila se queda y el botón vuelve a «Ya lo escuché». Si `getSavedAlbums()` tira (o trae elementos sin ningún `album.id`):
  «No se ha podido leer tu biblioteca de Spotify.» con el error crudo debajo y `console.warn('[listened] …')`; **nunca «0 álbumes»**
  (`leerPorEscuchar()` devuelve `{ fallo }`, no una lista vacía). Biblioteca vacía de verdad, o todo registrado: «No te queda ningún
  álbum de tu biblioteca por marcar.». Sin playlist de escuchados configurada el botón no existe (la vista enseña su pantalla de «no
  configurada»).
- **Guardas.** `tests/por-escuchar.test.mjs` (la función pura con álbumes INVENTADOS; la conservación de `computeUnregistered()` contra
  la de c537fa7, sacada con `git show`, en 15 combinaciones de mínimo y tipo; las tres fuentes; «Ya lo escuché» con el `api.js` REAL y
  `fetch` doblado: 1 POST con esa uri, el 403 que tira; `getSavedAlbums()` REAL ilegible → `{ fallo }`. Usa `dobles/loader-t127.mjs`;
  `listened.js` NO se carga en Node: lo de pantalla lo mira el banco. `RAIZ_T129` la corre contra otra copia. Rojo contra c537fa7 en 11
  de 15 asserts; uno de los 11 era un dato mal escrito en el propio test, corregido después, así que con el test de hoy deberían ser 10:
  eso no se volvió a medir) y el caso J del banco `listened-biblioteca` (la app entera con la Spotify simulada; rojo contra c537fa7, verde después, y los
  casos A–I verdes en las dos). ⚠️ El marco `j403` deja a propósito el `console.error` del 403 de `spotifyFetch`: el banco lo exige ahí
  y sigue exigiendo 0 errores en los demás marcos.
- ➜ **Desde v=376 es a pantalla completa**, con buscador y orden: ver «📚 «Por escuchar» a pantalla completa (v=376)».

## 📚 «Por escuchar» a pantalla completa (v=376)

La tanda 139, pedido 7(b) de Ian: el modal de 560 px con filas pasa a una **grilla de tapas a pantalla completa**, con un buscador y un orden.
**Cambia cómo se VE; no cambia qué álbumes salen, ni cómo se leen, ni qué hace «Ya lo escuché».**

- **Lo que NO cambió**: `getSavedAlbums()`, `leerPorEscuchar()`, `pendientesDeBiblioteca()`, `elegirPista()`, `marcarEscuchado()` (el test fija el
  `sha256` de su texto contra 9a26fef), `abrirFicha()`, «Actualizar», los textos de fallo y de nada, y los ids y clases que mira el caso J
  (`#porescuchar-cabecera`, `#porescuchar-actualizar`, `#porescuchar-error`, `#porescuchar-lista`, `.porescuchar-fila[data-id]`,
  `.porescuchar-escuchar`, `.porescuchar-ya`): cada tarjeta ES la `.porescuchar-fila`. Ningún `localStorage`, IndexedDB ni estado nuevo: el texto y el
  orden vuelven a su valor al abrir.
- **El modal**: sigue siendo `openModal` con `.modal.modal-picker` y suma `porescuchar-pantalla` (`components.css`, al final y con dos clases:
  `calc(100vw - 32px)` × `calc(100vh - 32px)`, sin `max-width`). `.modal.modal-picker` y `main.css` no se tocaron.
- **La barra**: `#porescuchar-cabecera` (siempre el total), `#porescuchar-buscar` («Buscar por álbum o artista»), `#porescuchar-orden` (Guardados:
  más nuevos / más viejos primero; Lanzamiento: más nuevos / más viejos primero; por defecto el primero, que es el orden de siempre) y
  «Actualizar», en una fila a 1366. Debajo, `#porescuchar-cuenta` solo con texto: «Con «x»: N de M.» o «Ningún álbum coincide con «x».».
  Leyendo, con fallo o con 0, el buscador y el orden van `disabled`. **No hay «fecha de escucha»**: el registro no la guarda.
- **La regla, pura: `util/por-escuchar-vista.js`** (`coincide`, `ordenar`, `textoCuenta`, `ORDENES_POR_ESCUCHAR`, `ORDEN_POR_DEFECTO`). Normaliza con
  `normalizarNombre` de `util/mb-pais.js` (importada; «contiene», en el álbum o en cualquier artista) y lee el lanzamiento con `releaseTs` de
  `util/release-date.js` (importada; «0000» cuenta como sin fecha). Lo que no tiene fecha va **al final en los dos sentidos**. 🔴 **El desempate es el
  guardado más nuevo y después el orden en que vino** (sort estable), no el nombre: el encargo pedía nombre e id y eso rompía la conservación,
  porque `pendientesDeBiblioteca()` deja a igual `added_at` el orden de la biblioteca (el caso J tiene 111 con la misma fecha). Decidido con Ian el
  27/11. Así `ordenar(…, 'guardado-nuevo')` es exactamente el orden de antes.
- 🔴 **Escribir no rehace las tarjetas.** `pintar()` arma la grilla UNA vez por lista (al cargar y con «Actualizar»); el buscador pone y saca `hidden`
  y el orden MUEVE los mismos nodos (`append`). Así no se crea otro `<img>` ni se vuelve a pedir la tapa por una tecla. «Ya lo escuché» quita del DOM
  solo esa tarjeta (`quitarTarjeta()`); el texto y el orden se quedan. Al cambiar el texto o el orden, la grilla vuelve arriba.
- **La tarjeta**: tapa cuadrada (`tapaParaCelda(tapaGrande(al), 200)` de `util/cover-size.js`: la de 300), el nombre en dos renglones como mucho, los
  artistas en uno con «…» (enteros en el `title`), y los dos botones lado a lado. Sin tapa, el «♪» en `--color-text-secondary`.
- **La columna mínima es de 200 px, no de 168** (decidido con Ian el 27/11): «Ya lo escuché» a 13 px pide un botón de 94 px (con el relleno lateral
  en 8 px), o sea una tarjeta de 194. Con 168 el texto se salía. Medido a 1366×591: **5 columnas de 237 px**, el modal de 1318×559 y el botón
  115/115. (Con 168 eran 6 columnas de 195 px y el botón entraba con 1 px de margen.)
- **Contraste** (la cuenta, el nombre, los artistas, el «♪» y el placeholder, con el fondo compuesto): el peor es el «♪» en los cuatro presets,
  Violeta 5,83, Ámbar 5,64, Aguamarina 5,67 y Papel 5,99.
- **Cuesta lo mismo**: abrir, `getSavedAlbums()` (1 GET en el banco con la caché fría); escribir y ordenar, **0** peticiones. La tabla de costos no
  cambia.
- ⚠️ Dos candados de «no se tocó nada más» de otras tandas fijan el `sha256` de `components.css` entero (`guardar-tira-biblioteca.test.mjs` y
  `preview-siguiente-t136.test.mjs`): se actualizaron al de v=376 con el OK de Ian del 27/11.

Guardas: **`tests/por-escuchar-vista.test.mjs`** (el módulo y `registro-escuchados.js` REALES; `coincide`, los cuatro órdenes contados a mano, las tres
formas de `release_date`, la conservación sobre 30 inventados con fechas repetidas, `textoCuenta` y la lectura estática; `RAIZ_T139` para otra copia;
rojo contra 9a26fef en 50 de 60, verde 60 de 60) y el **caso K** del banco `listened-biblioteca` (otra biblioteca inventada de 40, `?biblio=k`, tapas
en `data:`: K1 pantalla completa, K2 buscador, K3 los cuatro órdenes contra lo que calcula la madre, K4 los mismos nodos y ningún `<img>` nuevo, K5 0
peticiones, K6 «Ya lo escuché» con texto y orden, K7 contraste; `?medir=k` vuelca sin afirmar). Rojo contra 9a26fef («K: el buscador y el orden
existen»; el antes: modal de 560×502 y una columna); verde 10 de 10 con A–J sin tocar, reloj virtual de 38.346 a 40.104 ms (presupuesto 90.000).
`tests/mb-pais.test.mjs` suma `util/por-escuchar-vista.js` a quien importa `normalizarNombre`. No se diseñó para celular: a 390 no desborda.
➜ **Desde v=386, los chips de tipo** (Todo / Álbumes / EPs / Singles): ver «Filtro por tipo en «📚 Por escuchar» (tanda 150, v=386)», arriba de todo.

## 🫙 El aviso «no tengo tus me gusta cargados» (v=377)

La tanda 140. `getBestAvailableLikes()` no baja nada nunca: con la caché de me gusta de este navegador vacía (o de otra cuenta, la marca de
v=345) devuelve `{ items: [], source: 'empty' }`. Siete vistas ya lo decían con `tarjetaSinLikes()`; en `#listened` el cero se colaba como
resultado (♥ 0 en cada tarjeta) y en descubrir el vacío quedaba memoizado (la regla de v=154 y la de v=219).

- **La señal es `source === 'empty'`, y nada más.** Nunca `items.length === 0`: varios dobles de los tests (`catch-92b-wthree-doble.mjs`,
  `fallo-lectura-doble.mjs`, los de `historial-caido-*`…) devuelven `{ items: [] }` sin `source` y fijan el `sha256` del HTML de su vista.
  Que la lectura TIRE tampoco cuenta: es otro fallo.
- **Una función: `avisoSinLikesHtml(queSaleSin)`** (`ui/components.js`, al lado de `tarjetaSinLikes()`): un `<p class="aviso-sin-likes"
  role="status">` de una línea, «No hay me gusta en la caché de este navegador, así que <queSaleSin>. Cárgalos desde el Dashboard.», con el
  enlace a `#dashboard` subrayado en el mismo color. Estilo en línea, en `--color-text-secondary` (nunca el muted): **ninguna hoja de CSS
  cambió**. La clase no tiene reglas; está para que la encuentren el test y el banco.
- **`#listened`**: `attachLikes()` guarda el `source` en `likesVaciosListened` (fuera del `catch`: `cache-solo-exitos` no deja escribir una
  variable de módulo ahí) y `buildUI()` pinta `#listened-likes-aviso` entre `#listened-biblioteca-aviso` y `#listened-grid-holder`, con
  «los ♥ de estas tarjetas no cuentan tus me gusta». Con me gusta, el template es byte a byte el de antes (la interpolación va pegada a la
  línea anterior: no deja ni un espacio). Lo que calcula `attachLikes()` no cambió.
- **Descubrir (`#new-releases`, `#discover-artists`)**: 🔴 el encargo pedía una línea bajo `#disco-filtros` («lo que ya conoces por tus me
  gusta puede salir aquí como no escuchado») y **la premisa era falsa**: los artistas de las dos vistas SALEN de los me gusta
  (`idx.likesByArtist`), así que sin ellos no hay ningún disco. Decidido con Ian el 27/11: **ninguna línea**; `#new-releases` ya decía
  «Todavía no tengo tus likes cargados…» en la lista, y `#discover-artists`, que cortaba con «Guarda más canciones y vuelve» (falso con la
  caché vacía), corta con `tarjetaSinLikes()` cuando `idx.likesVacios`. No existe `pintarAvisoSinLikes`.
- **El vacío no se memoiza.** `buildAlbumHeardIndex()` y `buildFilterContext()` suman `likesVacios` (misma regla) y, con `true`, no dejan
  nada en `cache` / `ctxCache`. Antes, cargar los me gusta en el Dashboard y volver sin recargar seguía sin artistas.
- **El costo** (medido en el banco `novedades`, caso T140, con una «w three» inventada): con la caché vacía cada apertura arma el índice
  **dos veces** (la vista y `buildFilterContext()`), así que paga **2 snapshots** de «w three» (y sus páginas si cambió: la primera vez, 1).
  Con me gusta, abrir cuesta lo mismo que en 1389edd (en el banco, 0). `#listened` pide lo mismo con y sin me gusta (`/me`, snapshot,
  `/items`), igual que en 1389edd. Ver la tabla de costos.
- **Contraste** (línea y enlace, fondo compuesto; el peor es la línea): Violeta 6,99, Ámbar 6,87, Aguamarina 6,82, Papel 6,51.

Guardas: **`tests/likes-sin-cargar.test.mjs`** (los módulos REALES con `dobles/loader-t110.mjs`; los de 1389edd por `git show`, como
`data:`; `RAIZ_T140` para otra copia; rojo contra 1389edd en 25 de 42, verde 42 de 42), el **caso L** de `listened-biblioteca` (los casos
A–K corren con la caché de me gusta VACÍA, como siempre, y desde v=377 ven la línea; L siembra `LIKES_L` con `?likes=llenos`) y el **caso
T140** de `novedades`. Rojos contra 1389edd (L1; N5), verdes 10 de 10 (reloj virtual 40.906-41.276 ms y 59.181-59.493 ms). Para que
`biblioteca-lectura` y `biblioteca-por-id` siguieran probando el memo de la biblioteca sana, su `escenario()` siembra UN me gusta inventado
(`meGusta: true`, con el OK de Ian del 27/11; los asserts no cambiaron).

## 🗂️ «Guardar» en la barra de selección (v=379)

La tanda 142, pedido 6(c) de Ian: guardar en la biblioteca varios lanzamientos de `#new-releases` y de `#discover-artists` sin ir
tarjeta por tarjeta.

- **El botón**: `#<prefijo>-sel-guardar` (`newrel` / `disco`), `btn btn-secondary btn-sm`, «Guardar», con el `title` «Guarda los
  lanzamientos seleccionados en tu biblioteca de Spotify (álbumes y singles). Cuesta 2 peticiones por cada uno.», justo antes de
  `-sel-hide`, en todos los modos. **Sin CSS nuevo**: la barra ya es `flex-wrap` (a 1366×591 sigue en una fila; a 390×844, cuatro, sin
  desbordar).
- **La función, una sola**: `wireLoteGuardar(content, { prefix, selection, findEntrada, onFin })` en `features/discover-common.js`, al
  lado de `wireLoteOcultos` y con su forma; las dos vistas la llaman con el mismo `onFin` (`updateSelectionUi` + `refreshList`).
  `GUARDAR_LOTE_MAX = 50` (exportada).
- **Al apretar**: los ids pasan por `findEntrada` (los que no están van a fallos con «ya no está en la discografía escaneada»), se
  deduplican por `al.id`, y si hay más de 50 se toman los primeros 50 en el orden de la selección (los demás quedan seleccionados, sin
  tocar). **Confirmación antes de pedir nada** (`confirmModal`): «Guardar en tu biblioteca» / «Vas a guardar N lanzamientos en tu
  biblioteca de Spotify. Son 2N peticiones, de una en una.» (singular cuando toca; con tope, «Los otros M siguen seleccionados para otra
  vez.») / «Guardar». **Cancelar = 0 peticiones.** Si todos son «perdidos», no hay confirmación: va directo a la caja.
- **De a uno**: `guardarLanzamiento(al)` (la de siempre, **sin** `ConAviso`), sin reintentos ni esperas nuevas. Cada uno bien:
  `markAlbumResolved()` y sale de la selección. La barra entera deshabilitada y el botón «Guardando i/N…»; dos clics = un lote (una
  bandera en el mismo paso del clic, antes de la confirmación).
- 🔴 **El 429**: la condición de `fijarOcultosDeAlbumes` (`e.status === 429 || /\b429\b|rate limit/i`). 🟩 **Desde v=382 (tanda 146) el
  lote corta al PRIMER 429, sin esperar**: llama a `guardarLanzamiento(al, { _max429: 0 })` y `spotifyFetch` tira el 429 en el acto
  («Spotify ha cortado por exceso de peticiones (429).», `err.status = 429`). Hasta v=381 lo reintentaba 5 veces (5 s cada vez, ~25 s y 6
  PUT del que fallaba). Ahí se para: ese con su error y los que faltan con «no lo he intentado: Spotify ha cortado por exceso de
  peticiones (429). Vuelve a probar en un rato». El «Guardar álbum» de cada tarjeta NO cambió (sigue con los 5 reintentos). Un 5xx o un
  corte de red en el lote siguen con sus reintentos de siempre (`_max429` toca solo el tope del 429). **Cualquier otro error** (403, 500
  agotado, «todavía no aparece…», «no se ha podido comprobar…») es de ESE lanzamiento: se anota y se sigue.
- **Al terminar**: los que fallaron siguen seleccionados y la caja `#<prefijo>-lote-fallos` los lista con la estructura del molde
  (`.disco-lote-fallos-titulo` «No se ha/han podido guardar (M). Vuelve a pulsar «Guardar» para reintentarlo:» y un `<ul>` con nombre,
  artista y motivo); **un** toast «N guardados en tu biblioteca.» (`success`, solo con N > 0) y, con fallos, «M de T no se han podido
  guardar. Siguen seleccionados y el motivo está en la barra.» (`warning`; T = los del lote + los perdidos); `onFin()`.
- **La ruta**: `vigilarRuta()` al apretar. Si deja de estar vigente, el que está en vuelo termina (si salió bien, se marca resuelto y sale
  de la selección: es estado), no se pide el siguiente y no se toca el DOM (ni barra, ni caja, ni toasts, ni `onFin`). Lo mismo si cambia
  con la confirmación abierta.
- **Lo que no cambió** (byte a byte, por `sha256` de su texto contra 838d963): `guardarLanzamiento`, `guardarLanzamientoConAviso`,
  `wireLoteOcultos`, `fijarOcultosDeAlbumes`; `api.js` entero. `saveAlbum` y `saveAlbumToLibrary` no se tocaron. Ninguna hoja de CSS.
- **Contraste** de la caja con un fallo de guardar (fondo compuesto; el peor es la fila): Violeta 6,99, Ámbar 6,87, Aguamarina 6,82,
  Papel 6,51.
- **Costo**: 2 por lanzamiento (tope 50 = 100) en el camino normal. Ver la tabla de costos.
- **Lo que quedó FUERA, a propósito**: likear las pistas en lote o cualquier otro botón nuevo; reintentos automáticos, esperas, un
  «Reintentar los que fallaron»; esperar el `contains` retrasado; la ficha de álbum de `#similar`, `#listened` y «📚 Por escuchar»; el
  repaso de playlists contra me gusta; el «sin match» de `#similar` y `#rabbit`; diseñar para celular.

Guardas: **`tests/guardar-lote.test.mjs`** (`discover-common.js` y `api.js` REALES con `dobles/loader-t110.mjs`, una barra de mentira
que registra cada escritura, datos inventados; los diez casos de la tanda más el singular, el 403/500 y la ruta con la confirmación
abierta; `RAIZ_T142` para otra copia; **rojo contra 838d963 en 21 de 27, verde 71 de 71**) y el **caso T142** del banco
`tests/banco/novedades.html` (puertas A-F; E en dos iframes del mismo banco con `?marco=t142e`, porque la barra es `fixed` y se
acomoda al viewport; `?medir=t142` vuelca sin afirmar y `?paso=t142&tema=…` se queda en la caja para fotografiarla). Rojo contra
838d963 (puerta A: no hay botón); **verde 11 de 11**, reloj virtual de 100.542 a 100.983 ms (presupuesto 120.000; la puerta C gasta
~25 s en los reintentos del 429 y 10 s de espera; antes de la T142, 62.140 ms).

## Una fila `<label>` se marca desde cualquier hijo (v=164)
Las filas de ese modal son un `<label>` que **envuelve** el checkbox, así que un
click en cualquier descendiente lo tilda aunque el descendiente tenga su propio
handler. Para meter una acción que NO sea marcar —abrir la ficha de álbum— hace
falta **`preventDefault()` además de `stopPropagation()`**; solo con el segundo
la acción corre y el álbum queda marcado igual.

## «Borrar sobrantes» no puede borrar una marcada (v=164)
`computeRemovals()` (`features/versions.js`) decide `hasKeep` y filtra
`!keepIds.has(id)` **sobre el mismo objeto cluster**: un desajuste de índices
puede hacer que se procese el cluster equivocado, pero el que se procesa
**siempre conserva su propia marcada**. Comprobado por fuerza bruta con una
réplica de la máquina de índices en Node (con un DOM de mentira donde **solo lo
renderizado** aparece en `querySelectorAll`, como en el real) sobre los 253
clusters reales: **3.000 sesiones, 61.475 acciones, 13.863 ids, 0 incidencias**.
⚠️ Y lo que más importa: `analyze()` filtra con `g.length > 1`, así que **un like
sin otra versión NUNCA entra en `allClusters`** — las 15 pistas que
desaparecieron enteras el 26/08 eran todas singletons y esta vista no las podía
tocar. Cuando algo desaparece «entero», mirar primero si la vista sospechada lo
llegaba a mostrar.
**El botón sigue INHABILITADO** (`BORRADO_BLOQUEADO = true`): lo que hay es una
exculpación, no una identificación.

## El doble de borrado de #versions (v=164)
`localStorage['versions_dry_run'] = '1'` hace que «Borrar sobrantes» corra el
flujo entero —`computeRemovals`, confirmación, mutación de `allClusters`,
remapeo— sustituyendo la llamada a la API por un registrador
(`window.__versionsDryLog` + `versions_dry_run_log_v1`). Con el doble encendido
el botón se habilita aunque `BORRADO_BLOQUEADO` siga en `true`: **no hay ninguna
ruta a un DELETE**. Además hay un **guarda duro** antes de tocar la API que
aborta el borrado entero si una id marcada se coló en la lista.

## Las CINCO vistas que borran me gusta van por un solo helper (2026-08-29)
`#versions`, `#zombies`, `#zero-plays`, `#skips` y `#sin-clasificar` son las
únicas que borran me gusta. Hasta el 29/08 **sólo `#versions` verificaba algo**
—y su verificación fallaba en silencio (ver el bullet de `/me/library/contains`
más arriba)—, así que las otras cuatro llamaban a `removeLikedTracks()` y daban
el borrado por hecho sin preguntarle nada a Spotify.

La secuencia vive ahora una sola vez, en **`src/js/util/borrado-verificado.js`**:
registro previo (lo escribe `removeLikedTracks`, v=162) → DELETE → verificación
con `checkLibraryContains` → **tira** si no se pudo verificar, si alguna pista
sigue dentro, o si la respuesta viene corta. Las cinco vistas ya tenían la forma
correcta alrededor (un `catch` que pinta toast rojo y un camino de éxito
después), así que tirar basta para que no se diga «hecho» sin saberlo.

**La guarda del último ejemplar sólo aplica en `#versions`, y es a propósito.**
Es un invariante de DEDUPLICACIÓN: ahí borrás una versión *porque hay otra*, y
quedarse en cero copias es siempre un fallo (es lo que pasó con las 123). En las
otras cuatro el usuario borra la canción *porque no la quiere*: quedarse en cero
es el resultado pedido. En `#skips` sería directamente lo contrario de la
función de la vista, que expande a propósito a **todas** las versiones del tema
(`r.ids`) para que no sobreviva ninguna — si dejás una viva, el tema reaparece
con los mismos números.

Para que esa ausencia no vuelva a parecer un olvido, el parámetro `guarda` es
**obligatorio y sin valor por defecto**: o `'ultimo-ejemplar'` (y entonces exige
`items` + `libraryByKey`, y la corre de verdad, en la última instrucción antes
del DELETE) o `'ninguna'` (y entonces exige `motivoSinGuarda` por escrito). Una
vista nueva que borre me gusta no compila mentalmente sin decidir cuál de las
dos es. Tests: `tests/borrado-verificado.test.mjs` (19) y
`tests/versions-guard.test.mjs` (16), los dos sin navegador ni token.

## 🧩 `#versions`: la propuesta de edición (v=323)

La tanda 70, por un pedido de Ian del 16/10 («uno que haga automático con deluxes y yo solo confirme»). En muchos
grupos de «Versiones duplicadas» la única diferencia es el disco: el mismo tema en «X» y en «X (Deluxe Edition)».
Ahí la vista **propone** qué edición queda, cuál se borra y por qué. **Solo propone.**

- 🔴 **Hace falta «Analizar»**: la propuesta no aparece al entrar (`render()` no cambió; abrir sigue costando 0).
- 🔴 **Nada sale tildado**: `keepIds` arranca vacío en cada análisis. Cada grupo con propuesta lleva **su** botón
  «Aceptar propuesta», que tilda «quedarme» en la pista que queda **disparando el mismo `change` del checkbox** (el
  camino del clic a mano) y nada más. **No hay ningún «Aceptar todas»** ni nada que tilde varios grupos de un clic. El
  borrado es el de siempre: «Borrar sobrantes», su lista pieza por pieza, `borrarLikesVerificado` y `'ultimo-ejemplar'`.
- Arriba del listado, «N grupos solo cambian la edición del disco» (o «Ningún grupo es solo de edición.») y el
  interruptor «Ver solo los que tienen propuesta (N)». Los ocultos y los fantasmas no llevan propuesta. Clases propias
  (`.ver-propuesta…`, en `components.css`), el «por qué» en `--color-text-secondary`.

**La regla** (`util/deluxe-propuesta.js`, PURA; si un solo miembro no cumple, el grupo queda a mano):

- por nombres (`motivosPorNombre`, la parte que se midió): el mismo artista principal y el mismo título tras la
  limpieza MÍNIMA (`limpiarNombre`: NFC, minúsculas, espacios, apóstrofos tipográficos al recto; nada más: «X» y «X -
  2011 Remaster» no son el mismo); ningún título con marcador de versión (`VERSION_MARKERS` **importado** más la lista
  propia: remix, mix, en vivo, live, acústico/a, acoustic, remaster/ed/izado/a, radio edit, edit, demo, regrabación,
  re-recorded, sped up, slowed, reverb, nightcore, 8d, instrumental, karaoke, a cappella, version/versión, mono,
  stereo, bonus, session(s), unplugged, rework, reimagined, cover, commentary; palabra entera, sin mayúsculas ni
  acentos); los discos con nombres distintos, la misma `baseDeEdicion()` (exacta, no vacía) y al menos uno con
  `tieneAgregadoDeEdicion()` (las dos **importadas** de `util/edition-suffix.js`); y, **apretado por la medición**,
  ningún disco cuyo nombre diga otra grabación (`discoDeOtraGrabacion`: remaster, extended, regrabación, remezcla o
  «<alguien>'s Version»);
- lo que solo trae la API: ids de disco distintos; todos `album_type === 'album'` (el single contra el álbum NO
  entra); la duración, el más largo menos el más corto **≤ 2.000 ms**; el mismo `explicit`; el ISRC, si **todos** lo
  traen, igual (si falta en alguno, sigue sin él y la vista dice «ISRC: no está en tu caché»; nunca con ISRC
  distintos);
- queda la edición de **más `total_tracks`**, si es única (a igualdad, a mano); con tres o más, se borran las demás.

**El umbral, medido contra el export** (REAL, tanda 70, solo por nombres, sin red; con los nombres en
`fonoteca-migracion/deluxes/`): 3.796 grupos de dos uris o más, partidos por el `sha256` de la clave antes de mirar. La
mitad A marcó 47 con 4 falsos positivos (un remaster, un «Extended», dos versiones posesivas de otra persona): se apretó
la regla. La mitad B, que no se usó para apretarla, marcó 45 con **0 falsos positivos: la tasa puede ser hasta 3/45
(6,7 %)** (la regla del tres; nunca «tasa cero»). 🔴 **Es una COTA ALTA**: la regla de la app es la de nombres más ids,
`album_type`, duración, `explicit`, ISRC y el desempate por pistas, así que marca un subconjunto. **La medición no mide**
la duración, el `explicit`, el ISRC, el `album_type`, qué edición tiene más pistas (cuál propone conservar) ni los me
gusta que nunca sonaron (el export son escuchas, no me gusta).

`slimTrack` (`api.js`) ya guardaba todo lo que la regla lee (`album.id`, `album_type`, `total_tracks`, `explicit`,
`duration_ms`, `external_ids.isrc`): no hizo falta tocar la caché. ⚠️ La guía de migración de febrero de 2026 lista
`external_ids` como quitado y «reverted — see March 2026 changelog»: si vuelve a venir no está verificado; la regla
funciona igual sin él.

Guardas: `tests/deluxe-propuesta.test.mjs` (cada condición, un caso que pasa y uno que falla, con pistas inventadas),
`tests/versions-propuesta.test.mjs` (lectura estática: un solo `keepIds.add`, el del checkbox; «Aceptar propuesta» no
sale de su tarjeta; ningún «aceptar todas»; `render()` no calcula nada) y el banco `tests/banco/versiones-deluxe.html`
(en `prepush`, el vigésimo segundo). Las dos suites y el banco, vistos fallar contra v=322.

### «Le faltan datos» no es «ninguno» (v=335)

La caché de me gusta es incremental y no caduca: los me gusta guardados antes de v=127 no traen `album_type` ni
`total_tracks`, y la regla los exige en TODOS los miembros. Hasta v=334 un grupo con un me gusta viejo caía por
`no-es-album` o `sin-total-de-pistas` y la vista decía «Ningún grupo es solo de edición.»: un resultado del dominio tapando
un dato que falta (la familia de v=154). **La regla no cambió**: `motivosPorNombre`, `motivosDeLaRegla` y
`propuestaDeGrupo` quedaron byte a byte (el `sha256` del texto de cada una está como constante en el test).

- **Qué cuenta** (`faltanDatos` / `resumenDeFaltantes`, nuevas en `util/deluxe-propuesta.js`, puras): a un miembro le
  falta un dato si `album.album_type` es null/undefined/`''` (`'single'` y `'compilation'` son valores), si
  `album.total_tracks` no es un entero > 0, si `duration_ms` no es > 0 o si `explicit` no es booleano (el ISRC no cuenta).
  Un grupo cuenta si pasa por NOMBRES y algún miembro tiene un dato faltante: es una COTA (con los datos completos puede
  seguir sin propuesta). M = me gusta distintos con un dato faltante en esos N grupos.
- **El texto**: con 0 propuestas y N > 0, «Ningún grupo tiene propuesta todavía: a N grupos les faltan datos que tu caché
  de me gusta guardó con una versión vieja de la app (M me gusta). Pulsa «↻ Re-analizar» para volver a bajarlos: lee tus
  me gusta de Spotify y no cambia nada en tu cuenta.»; con propuestas, debajo y en `--color-text-secondary`
  (`.ver-propuestas-faltan`), «A N grupos más les faltan datos para decidir: pulsa «↻ Re-analizar».». «Ningún grupo es
  solo de edición.» queda SOLO con N = 0 y 0 propuestas. Es cierto lo que dice: el «↻ Re-analizar»
  (`getAllLikedTracks({ force: true })`) vacía el parcial y vuelve a paginar `/me/tracks` con `slimTrack`, que guarda los
  dos campos desde v=127; solo lee.
- **Qué no hace**: no aprieta el botón, no baja nada, no toca la caché. Cuenta sobre `allClusters` en
  `renderClusterList()`: 0 peticiones. El `title` del botón pasó de «usalo» a «úsalo».

Guardas: `tests/versions-faltan-datos.test.mjs` (cada campo de a uno; el single no falta; un grupo que falla por nombres
no cuenta; el texto con la función DE LA VISTA, `pintarResumenPropuestas` sacada del fuente con un `document` de mentira;
los tres `sha256`; la lectura estática. Rojo contra v=334: 50 de 62) y el caso F del banco `versiones-deluxe` (la caché
SEMBRADA con el deluxe de G1 sin `album_type` ni `total_tracks`: «Analizar» = 0 peticiones, las mismas que con v=334, y el
cartel nuevo; contra v=334, «Ningún grupo es solo de edición.»).

**Las filas a 390 px (v=343, tanda 94C).** `versions.js` pasó el marcado secundario de cada fila (el disco y las insignias)
de `style` en línea a clases propias, `.version-row-body`, `.version-row-extra` y `.version-row-album` (en `components.css`,
con las mismas medidas de antes en escritorio), y puso el nombre entero del disco en el `title` de `.version-row-album`. Por
debajo de 600 px la fila parte: el cuerpo y el bloque del disco ocupan cada uno el ancho entero y nada desborda. Guarda: el
banco `tests/banco/versiones-deluxe.html` (puerta E, a 1366×591 y 390×844).

## El embed de previews: medido tarjeta por tarjeta (v=167)

Ian reportaba que en `#zero-plays` y en `#skips` «la mayoría» le abría el embed
de Spotify. En la tanda 3 se había medido **4-5 %** sobre una muestra al azar y
se dio por bueno. **Las dos cosas eran ciertas** y no se contradicen.

**Metodología** (la misma antes y después): las **60 primeras filas de cada
vista en el orden por defecto**, resueltas de a una con la llamada EXACTA que
hace el botón ▶ de cada vista (`onPlayClick`), y contando el `provider` que
devuelve `getPreview`. El arnés es `window.__filasZeroPlays` /
`window.__filasSkips` (v=166): la vista no exponía sus filas, y leerlas del DOM
no sirve porque la tarjeta muestra los artistas **ya unidos en un string** y la
cadena de proveedores necesita la lista.

| vista | iTunes | Deezer | embed | sin preview |
|---|---|---|---|---|
| `#skips` antes | 48 | 11 | 1 | 0 |
| `#skips` después | **49** | **11** | **0** | 0 |
| `#zero-plays` antes | 45 | 8 | 7 | 0 |
| `#zero-plays` después | **49** | **5** | **6** | 0 |

⚠️ **Los 7 embeds de `#zero-plays` no estaban repartidos: CINCO eran las cinco
primeras tarjetas.** O sea la primera pantalla entera. El orden por defecto de
la vista es **por fecha de like ascendente**, y los likes viejos que nunca
sonaron son justo remixes y ediciones «slowed / sped up / Lo-Fi» de 2018-2022
subidas por cuentas que ningún proveedor indexa. Esa es la reconciliación: la
muestra al azar de la tanda 3 medía el promedio de 659 filas y **el promedio no
es lo que Ian ve** — él ve la cabecera de la lista, que es el peor tramo por
construcción. Cuando algo «pasa siempre» y la métrica dice 4 %, mirar si la
métrica está muestreando donde el usuario mira.

⚠️ ~~**`#skips` y `#zero-plays` NO piden el preview igual**: `#skips` **no manda
`spotifyId` a propósito** (su embed va inline en la tarjeta, no en el pill), así
que ahí `getPreview` devuelve `null` y el embed lo abre la vista. En
`#zero-plays` sí lo manda y el embed sale de la cadena. Las dos cosas cuentan
como «embed» al medir, pero son dos códigos distintos.~~
🟩 **Ya no vale desde v=375 (tanda 138)**, a pedido de Ian: `#skips` manda
`spotifyId` como `#zero-plays`, y el embed lo abre el pill. Ver «🎧 `#skips` usa
el pill (v=375)».

### Los tres sospechosos, uno por uno
1. **Que las vistas pasaran solo el primer artista** (el bug de la tanda 2):
   **descartado leyendo el código**. Las dos pasan la lista entera
   (`artistList` en `#zero-plays`, `r.track.artists` mapeado en `#skips`).
2. **Caché envenenado de v=149**: **real pero chico**. De los 18 veredictos
   `spotify-embed` que había en el caché de Ian, **3** eran anteriores al 19/08.
   Purgado igual (ver abajo), que era lo pedido.
3. **El apóstrofo**: **descartado midiendo**. Es un problema de la sintaxis
   `campo:"…"` del `/search` de Spotify, y iTunes y Deezer son búsqueda de texto
   libre. Probado en vivo contra las dos APIs el 2026-08-29: «Guns N' Roses
   Sweet Child O' Mine», «Sinéad O'Connor Nothing Compares 2 U» y «The Weeknd I
   Can't Feel My Face» devuelven lo mismo con apóstrofo y sin él.
   **Pero sí estaba en otro lado**: `#recs` y `#similar` mandaban el título
   crudo a `/search?q=track:"…"`, así que cualquier tema con apóstrofo caía en
   «sin match» — que se lee como «Spotify no lo tiene». Arreglado en las dos.

### Lo que sí estaba roto: la cola de versión (`util/track-match.js`)
«A Different Way - DEVAULT Remix» (DJ Snake) caía al embed **teniendo el tema
exacto en iTunes y en Deezer**:

```
pedido:    "A Different Way - DEVAULT Remix"              → "a different way devault remix"
candidato: "A Different Way (feat. Lauv) [DEVAULT Remix]" → "a different way"
similitud: 0,696   (el umbral es 0,86)                    → rechazado
```

La causa es una **asimetría de `normText`**: el corte de `feat.` se lleva **todo
hasta el final de la cadena**, así que al candidato le borra de paso el
`[DEVAULT Remix]` que va DETRÁS del `(feat. Lauv)`. El pedido, que escribe el
remix detrás de un guion, se lo queda. Los dos lados dicen lo mismo y quedan en
cadenas distintas.

No alcanza con reordenar los cortes: **Spotify escribe la versión detrás de un
guion y los proveedores entre corchetes**, así que hay que tratar las dos formas
como la misma cosa. Y no se puede simplemente borrar la cola en los dos lados:
ahí «Tema - X Remix» matchearía el «Tema» original y sonaría la canción
equivocada, que es justo lo que esta unidad existe para evitar. Por eso la
versión se compara **aparte**:

- `tituloBase(s)` — el título sin su cola de versión;
- `tokensDeVersion(s)` — lo que dice esa cola (`{devault, remix}`), mirando
  paréntesis, corchetes y cola detrás de guion, y **solo** si el trozo trae una
  palabra de versión (así `(feat. Lauv)` no cuenta y «Tema (feat. A)» sigue
  matcheando «Tema (feat. B)»);
- dos títulos matchean por esta vía solo si las bases coinciden **Y** los dos
  conjuntos de versión son compatibles: uno contenido en el otro, y **si uno
  está vacío el otro también**. Un pedido sin versión nunca acepta un remix y un
  remix nunca acepta el original.

⚠️ **El cambio es ADITIVO por estructura**: la vía nueva solo corre si la
comparación estricta de siempre ya falló, así que no puede romper ningún match
que antes funcionaba. Los umbrales y la regla de los títulos cortos son los
mismos, aplicados sobre la base (por eso «Tema - Slowed» no entra: la base
«tema» son 4 caracteres). Suite: `tests/track-match-version.test.mjs`, 18
asserts.

⚠️ **Lo que queda flojo, a propósito**: por el mismo corte de `feat.`, pedir
«A Different Way» a secas SÍ matchea «A Different Way (feat. Lauv) [DEVAULT
Remix]», y pedir «Burning Piles (Slowed)» matchea «Burning Piles». Es el
comportamiento de siempre —`normText` tira los paréntesis a propósito— y
apretarlo sacaría previews en vez de agregarlos. Anotado, no tocado.

### El caché de veredictos sube a v4
`preview_provider_map_v4`, y al cargarlo **borra las tres versiones anteriores**
(v1, v2 y v3 seguían enteras en el localStorage de Ian: **no caducan solas**).
Sube porque cambió la comparación de títulos y todo `spotify-embed` o `none`
guardado con la regla vieja puede ser un rechazo que hoy no se haría. Los caches
de URL de iTunes y de Deezer **no se tocan**: el proveedor que sirvió sigue
sirviendo.

### Lo que NO era: las URLs muertas
Se comprobó que las 59 URLs de audio de `#skips` cargan (`loadedmetadata` en un
`<audio>` de prueba): **59/59 ok**, ninguna caída. Vale saber que si alguna vez
fallan, **el síntoma NO es el embed sino silencio**: el `<audio>` de
`ui/preview-player.js` **no tiene listener de `error`**, así que una URL muerta
deja el pill diciendo «vía iTunes» sin sonar y sin avisar. Pendiente anotado.

### Medir con la pestaña de la extensión
La pestaña del grupo MCP corre **oculta**, y Chrome clampea los `setTimeout` de
una pestaña oculta a **uno por minuto**. Un bucle de medición con `await
sleep(300)` entre ítems avanza 1 ítem por minuto y parece colgado. Los
veredictos no cambian —el trabajo de red no se throttlea—, pero el bucle hay que
manejarlo **por tandas desde afuera**, sin sleeps encadenados. Es la otra cara
de [[fonoteca-pestana-extension-hidden]].

## 🎧 El reproductor de previews (v=357)

**No es Spotify.** `ui/preview-player.js` es un solo `<audio>` para toda la app con previews de **30 s** de iTunes o
Deezer (`api/preview-providers.js`); si ninguno tiene el tema, cae al **embed** de Spotify (un `<iframe>` dentro del
mismo pill, que no nos avisa nada: ahí no hay pausa, ni barra, ni `playing`). La app no pide permisos de reproducción y
no hace falta premium. Canciones enteras serían el Web Playback SDK (premium, permisos nuevos): no está, a propósito.

El pill (`.preview-pill`) nace en el **primer** preview y vive en el slot `player` de la capa de abajo. Sus estados:

| estado | etiqueta / fuente | controles |
|---|---|---|
| buscando (desde v=384, el audio anterior se corta al empezar a buscar: en pausa y sin `src`) | «Buscando preview…» / «buscando…» | ✕ |
| cargando o trabado | «nombre — artista» / «cargando…» hasta el primer `playing` (desde v=381; antes, «vía iTunes») | ⏸, barra, ✕ |
| sonando | igual, barritas moviéndose | ⏸, barra, ✕ |
| en pausa (v=357; desde v=383 también por el ⏸ de la tarjeta) | igual, barritas quietas, `.is-paused` | ▶ «Seguir preview», barra donde quedó, ✕ |
| embed | la nota, el iframe y «Abrir en Spotify ↗» | ✕ |
| error | se queda a la vista: «no se pudo reproducir — <motivo>», con el borde y el motivo en rojo, más UN toast, hasta el ✕ o el preview siguiente (v=381) | ✕ |

**Lo que arregló la tanda 115**, todo dentro de `preview-player.js` y `components.css`, sin cambiar ninguna firma ni el
evento `previewchange` (`{ key, provider, playing }`):
- **Pausa**: `.preview-pill-toggle` («Pausar preview» / «Seguir preview», con los `iconoPausa`/`iconoPlay` de
  `ui/icons.js`) deja el pill a la vista y sigue desde donde estaba. Una pausa es `previewchange` con el mismo `key` y
  `playing: false` (el camino que las tarjetas ya pintaban). `pausadoPorUsuario` la separa de un `pause`/`waiting` del
  navegador: con él, el ▶ de una tarjeta con su preview en pausa **sigue** en vez de parar (`togglePreview` devuelve
  `true`), un `stalled` en pausa no arma el corte de 8 s y el AbortError del `play()` que pausaste mientras cargaba no
  cierra el pill. El ✕ sigue parando y cerrando. **Desde v=383 (tanda 147) el ⏸ de la tarjeta fijada y sonando también
  PAUSA** (la misma `pausar()` del pill, devuelve `false`), salvo con el embed o buscando, que paran como antes.
- **La barra de los 30 s**: `.preview-pill-progress` (`role="progressbar"`, `aria-valuetext` «0:12 de 0:30, faltan
  0:18») con lo que va a la izquierda y lo que falta a la derecha («0:12 ━━── −0:18»), movida por `timeupdate`. La
  transición del relleno solo existe con `.preview-pill-anim`, que pone el JS según **`animationsEnabled()`**, no el
  media query. Sin animación salta de a pasos y el texto dice igual lo que falta. Buscando, con el embed y con error,
  sin botón ni barra.
- **El nombre entero** en el `title` de `.preview-pill-label` (se corta con «…» a 420 px: a 1366 se cortaba incluso con
  50 caracteres). ➜ **Desde v=367 el pill mide siempre lo mismo y el nombre que no entra se mueve**: ver «📏 El pill y las
  tarjetas, siempre del mismo tamaño (v=367)».
- **«Abrir en Spotify ↗»** del embed en `--color-text-secondary` subrayado (con el acento daba 2,89:1).

⚠️ **La especificidad**: el CSS de siempre del pill vive en `main.css` (`.preview-pill…`), que **no se toca** (importa
Google Fonts). Lo nuevo va en `components.css`, que carga ANTES: todo con **dos clases** (`.preview-pill .x`), o pierde
por orden contra una regla de una clase de `main.css`. Es lo mismo que la regla de `#wthree` de la tanda 112.

Guarda: `tests/preview-player-t115.test.mjs` (el `preview-player.js` REAL en Node, con `dobles/loader-t115.mjs`,
`dobles/preview-t115-doble.mjs` y `dobles/dom-preview-doble.mjs`; `RAIZ_T115` para correrlo contra otra raíz). Rojo
contra v=356. Lo que quedó medido y sin arreglar (el trabado que dice «vía iTunes», el pill que a 390 tapa la ficha, el
pill de error que no se ve) está en `fonoteca-migracion/PENDIENTES.md`, «Tanda 115».

**El ▶ por fila de la ficha de artista (v=360, tanda 119).** Cada fila de «Tus 5 tracks más escuchados» (`#ac-top-tracks`, venga del
historial, del fallback o de stats.fm) lleva un `.ac-track-play`, armado por `botonPlayFila()` y conectado por `conectarPlayFilas()`.
- 🔴 **La clave es `acf:<fila>:<artista>:<tema>` y NUNCA puede empezar con `ac:`.** El listener de `previewchange` de `artist-card.js`
  que vuelve `#ac-preview` a «▶ Preview» solo actúa si la clave **no** empieza con `ac:`: con `ac:…`, el botón del artista se quedaría
  en «⏹ Parar» con una fila sonando. Lo vigila un assert, y una copia con `ac:…` lo pone rojo.
- Clase propia por la regla de `.wt-play-btn` (v=219). El estado lo pinta UN listener, sobre `#ac-top-tracks .ac-track-play` con
  `querySelectorAll`: con dos fichas apiladas hay dos `#ac-top-tracks`.
- **Sin `spotifyId`, a propósito**: con él, un tema sin preview abriría el embed de Spotify, y este botón no le pide nada a Spotify. Así
  `togglePreview` da `null` y la fila queda deshabilitada, con «Sin preview». Va con `artists: [artista]`: el índice del historial solo
  sabe el artista de la ficha, no los demás del tema (la regla de v=142 se cumple con lo que hay).
- ~~⚠️ **El ⏸ de la fila PARA y cierra el pill, no pausa** (como el de `#skips` o `#zeroplays`): `togglePreview` no pausa, y
  `preview-player.js` no se tocó.~~ 🟩 **Desde v=383 (tanda 147) el ⏸ de la fila PAUSA** y el texto dice «Pausar preview de <tema>» /
  «Pausar el preview»: ver «El ⏸ de las tarjetas pausa» arriba de todo. Lo que sigue es la historia de v=360/361. La pausa de verdad es la del pill. **Desde v=361 (tanda 120) el texto lo dice**: sonando, `aria-label`
  «Parar preview de <tema>» y `title` «Parar el preview», lo mismo que `#recs` y `#similar`; en reposo, «Escuchar preview de <tema>» y el
  `title` de `#recs` («Preview de 30 s — no suma reproducciones»). **No se agregó una pausa**: pide una función que `preview-player.js` no
  exporta. El ícono sigue siendo `iconoPausa`, el de todas las vistas que paran; cambiarlo en una sola las haría distintas entre sí. Medido
  también el caso de **una sola fila** (un botón, que suena, dice «Parar» y vuelve a ▶ al pararlo), en el test y en la puerta C.
- El CSS, en `components.css` con dos clases. `margin: -4px` para que la fila no crezca con un botón de 32 px.

Guardas: `tests/ficha-artista-play.test.mjs` y las puertas B, C y D del banco `tests/banco/siempre-y-play.html`. El banco reemplaza
`HTMLMediaElement.prototype.play` y `Chart`: un `.click()` no es un gesto de usuario, y el caso no carga el CDN.

### ⏭ Pasar al preview siguiente (v=373)

La tanda 136, pedido de Ian del 18/11/2026: «pasar de pista con la tecla o el next del mouse, y que suene el preview siguiente». Con la
ficha de un álbum abierta y un preview suyo sonando, la tecla de medios «siguiente» y el botón «adelante» del mouse hacen sonar el preview
de la pista siguiente de ESE álbum.

- **La regla: «siguiente» es apretar el ▶ de la fila siguiente de la ficha.** Ni más, ni menos. El cuerpo del click vive en
  `tocarFila(btn)` (`features/album-card.js`), que lo llama el click y lo llama `siguiente()`: la misma clave `alb:`, el mismo
  `togglePreview`, el mismo ⏸ y el mismo «Sin preview». `siguiente()` recorre las filas que siguen a la ÚLTIMA QUE SONÓ (el botón, no la
  clave: sobrevive a la pausa y al `ended`) en el orden de la ficha (`matched`): una ya deshabilitada se salta; una que da `null` queda con
  «Sin preview» y se prueba la próxima; en la última no hace nada (no vuelve a la primera). Mientras una «siguiente» busca, otra se ignora.
  En pausa pasa igual a la siguiente, y después de un `ended` también, mientras la ficha siga abierta. `ended` **sigue sin avanzar solo**.
- **La cola es de la ficha, y el dueño de la cola y de los tres listeners es `ui/preview-player.js`** (ningún otro archivo escucha
  `nexttrack`, `MediaTrackNext`, `mouseup` ni `auxclick`). La ficha la registra con el evento **`previewcola`** en `document`
  (`{ duena, esMia(key), siguiente }`; sin `siguiente`, la suelta), **no con un export**: los ocho exports del player son un contrato que
  vigilan `preview-player-t115` (A1) y `tamano-fijo-t130` (D1), y un noveno los pone rojos. Es el mismo camino que `routeteardown` y
  `modalstackempty`. El player solo la acepta si lo que suena es de la ficha y no es el embed.
- **Cuándo se va la cola** (`soltarCola()`): suena algo que la ficha dice que no es suyo (cualquier clave de otra vista); el proveedor pasa
  al embed; el ✕ del pill; `modalstackempty`; `routeteardown`; el cierre de ESA ficha aunque queden otras debajo (`openModal` le pasa un
  `onClose` que manda la baja: `modalstackempty` solo sale con la pila vacía); y una dueña que ya no está en el DOM. **No se va con
  `key: null` a secas**: `ended`, el ⏸ de una fila y el `null` de una sin preview (que llama a `stopPreview()`) la dejan.
- **De dónde llega, y por qué se oye UNA vez.** Las tres vías van a `pedirSiguiente(via)`:
  - medios: `navigator.mediaSession.setActionHandler('nexttrack', …)` al registrar la cola y `('nexttrack', null)` al soltarla. Se lee
    `navigator.mediaSession` en el momento y va en un `try`: sin `mediaSession` no tira, y el teclado y el mouse andan igual;
  - teclado: `keydown` en `document` con `e.key === 'MediaTrackNext'`, por si el navegador lo manda a la página;
  - mouse: `mouseup` y `auxclick` en `document` con `button === 4`, **solo con cola**: `preventDefault()` (que el navegador no vaya
    «adelante» en el historial) y «siguiente».
  Una vía **distinta** de la última aceptada, dentro de **400 ms** (`MISMA_PULSACION_MS`), es la misma pulsación y no avanza (en el mouse
  igual se hace el `preventDefault()`): así `mediaSession` + `keydown` de la misma tecla, o `mouseup` + `auxclick` del mismo clic, suenan
  una vez. La misma vía dos veces son dos pulsaciones. El costo: una tecla y un clic lateral de verdad a menos de 400 ms cuentan como uno.
  Se eligió la hora y no «lo que esté en curso» porque la segunda vía puede llegar después de que la primera terminó de buscar.
- **Sin cola, el mouse no se toca**: el botón 4 hace lo de siempre. 🔴 **El botón de atrás (el 3) no se toca NUNCA**, con cola o sin ella:
  cambiaría de ruta y cerraría la ficha. Ni aparece en el player.
- **El embed.** Si la siguiente cae al embed de Spotify, se abre como con un click y ahí se corta la cola: el iframe no avisa nada (ni
  `playing` ni `ended`), así que después de él no hay «siguiente». ⚠️ **En la ficha, una pista CON id que no está en iTunes ni en Deezer NO
  da «Sin preview»: da el embed** (`getPreview` con `spotifyId`, `api/preview-providers.js`). O sea que «salta la que no tiene preview»
  solo pasa con filas ya deshabilitadas o sin id (casi nunca con tracklist); lo normal, ante una pista sin audio, es que «siguiente» abra
  el embed y la cadena se corte ahí. El banco usa una pista SIN id para ejercitar el salto.
- **Cuesta lo mismo que apretar el ▶ de esa fila**: un `getPreview` (caché de iTunes/Deezer o una búsqueda). 0 a Spotify. **La tabla de
  costos no cambia.**
- **Lo que quedó FUERA, a propósito**: adelantar dentro de los 30 s (🟩 hecho en v=374); el player de `#skips` (el iframe de `toggleEmbed()`; 🟩 hecho en v=375: ahora abre el pill); «📚 Por
  escuchar» a pantalla completa; el repaso de playlists contra me gusta; «anterior» (ni `previoustrack`, ni la tecla de atrás, ni el botón
  de atrás); pausa y play con la tecla de medios; avanzar solo al terminar; «siguiente» en cualquier otra vista (W-Three, `#skips`,
  `#zeroplays`, `#sin-clasificar`, la ficha de artista, `#recs`, `#similar`, descubrir); atajos con flechas u otras teclas; y los abiertos
  del reproductor que ya estaban en `PENDIENTES.md`.
- 🔴 **Lo que el banco NO puede probar** (es «no medido», nunca «0»): que una tecla de medios REAL llegue a la página (ni por `mediaSession`
  ni por `keydown`: ninguna de las dos vías se probó con una tecla física), y que el botón lateral REAL no
  navegue después del `preventDefault()`. Un evento sintético no hace navegar al navegador. Lo prueba Ian.

Guardas: **`tests/preview-siguiente-t136.test.mjs`** (`preview-player.js` y `album-card.js` REALES en Node con `dobles/loader-t110.mjs`,
las funciones de `dobles/preview-t115-doble.mjs` y `dobles/dom-preview-doble.mjs`, que ganó `dataset` y los selectores `#id` sin cambiar
lo que hacía; `loader-t115.mjs` no sirve acá porque cambia `components.js` para cualquier importador y la ficha necesita `confirmModal`;
los 14 casos de la tanda; `RAIZ_T136` para otra raíz; rojo contra 2553389 en 31 de 62, verde 62 de 62) y el banco
**`tests/banco/preview-siguiente.html`** (+ `-caso.html` y `-datos.mjs`, en `prepush`; la app entera con la Spotify y el iTunes simulados,
la ficha abierta desde la tarjeta de `#listened`; el handler de `mediaSession` se captura envolviendo `setActionHandler`; puertas A-D;
`?medir=1` vuelca sin afirmar). Rojo contra 2553389 en 3 de 3 corridas (puerta A: no hay handler de `nexttrack`); verde en 10 de 10
contra v=373, reloj virtual de 6.365 a 6.822 ms (corre con el defecto de 45 s). En el banco, cada «siguiente» pide lo mismo que el ▶ de
esa fila: una búsqueda en iTunes (la que salta la sin preview, dos en iTunes y un intento de Deezer por JSONP) y 0 a Spotify.

### ⏩ Adelantar dentro del preview (v=374)

La tanda 137, pedido de Ian del 18/11/2026: «poder adelantar dentro del preview». Con un preview de iTunes o Deezer en el pill, sonando o
en pausa, la barra de los 30 s se toca: con un clic, arrastrando o con el teclado.

- **La regla: adelantar es poner `audio.currentTime` donde dice el usuario.** Ni más, ni menos: ni `play()`, ni `pause()`, ni
  `pausadoPorUsuario`, ni `emit()`. Por eso en pausa sigue en pausa (en el tiempo nuevo), lo que suena sigue sonando y adelantar **no emite
  ningún `previewchange` nuevo**. Todo vive en `ui/preview-player.js` (`conectarAdelantar()`, llamada desde `ensurePill()`) y el CSS en
  `components.css`. Ninguna firma ni la cantidad de exports cambió (siguen ocho).
- **Cuándo se puede**: solo con la barra a la vista (buscando, con el embed o con el error sigue escondida, como antes). Sin una duración
  finita y mayor que 0 (antes de `loadedmetadata`) la barra no mueve nada y lleva `aria-disabled="true"` (lo pone `actualizarBarra()`).
- **El mouse o el dedo**: los listeners van en la PISTA (`.preview-pill-progress-bar`) y la fracción se mide contra ella, no contra el
  renglón (que lleva «0:12» y «−0:18» a los costados). `pointerdown` (solo `button === 0`) toma el puntero con `setPointerCapture`,
  `pointermove` mueve el relleno, el texto y `aria-valuenow`, y `pointerup` fija el tiempo donde se soltó. Un clic es el mismo camino, sin
  un listener de `click` aparte. **Mientras se arrastra, `actualizarBarra()` pinta el punto del usuario (`arrastre.t`) y no
  `audio.currentTime`**: un `timeupdate` a mitad del arrastre no lo pisa. `pointercancel` o `lostpointercapture` sin `pointerup` no fijan
  nada. Los botones 3 y 4 siguen de largo hasta `document`, donde los maneja la 136 sin cambios.
- **El teclado**: la barra (`.preview-pill-progress`) tiene `tabindex="0"`. → y ↑ suman 5 s, ← y ↓ restan 5 s, Home va a 0 y End no hace
  nada. Las seis llevan `preventDefault()` (la página no scrollea) y `stopPropagation()` (no llegan a los otros `keydown` de `document`). Con
  Alt, Ctrl o Meta siguen su camino (Alt+← es «atrás» del navegador), y cualquier otra tecla también: `MediaTrackNext` llega a la 136. De
  los otros `keydown` de `document` ninguno mira flechas (todos miran `Escape`); el de captura de `artistas-ocultos.js` corre antes que la
  barra, pero solo existe con su menú abierto y solo actúa con `Escape`.
- **El tope**: el tiempo nunca pasa de `duration − 0,5 s` ni baja de 0. Así un salto al final **no dispara `ended`** y el pill no se
  cierra solo por adelantar. Avanzar solo al terminar sigue FUERA.
- **A11y**: la barra pasó de `role="progressbar"` a **`role="slider"`**, con los mismos `aria-*`. **La única excepción en la 115**: el
  selector de su línea 95 (`[role=progressbar]` → `[role=slider]`) y el texto de C1. Y, con el OK de Ian del 20/11, el `sha256` de
  `components.css` de la línea 352 de la 136 (un candado de «no se tocó nada más» de esa tanda), al del archivo nuevo. Foco visible: contorno
  de 2 px del acento **mezclado un 25 % hacia `--color-text`** (`:focus-visible`): el acento a secas sobre `--color-elevated` da 2,89:1 en
  Violeta (lo midió el banco) y un indicador de foco pide 3:1. Y cursor de mano en la pista.
- **El tamaño**: la pista mide **16 px de alto** para el toque, con márgenes de −6,5 px arriba y abajo, así su caja de márgenes sigue en 3 px
  y el pill sigue en **360 × 62** (la 130). La línea que se ve (3 px; 5 px con el mouse encima o con el foco) la dibujan el `::before` y el
  relleno. `touch-action: none` en la pista: con el dedo, arrastrar no scrollea la página.
- **Cuesta 0 peticiones** a Spotify, a iTunes y a Deezer. Lo que el `<audio>` le pida al servidor del archivo al saltar (rangos) es «no
  medido». **La tabla de costos no cambia.**
- **Lo que quedó FUERA, a propósito**: el player de `#skips` (el iframe de `toggleEmbed()`; 🟩 hecho en v=375: ahora abre el pill); «📚 Por escuchar» a pantalla completa; el repaso
  de playlists contra me gusta; el aviso «no tengo tus me gusta cargados»; «anterior»; avanzar solo al terminar; que «siguiente» se salte las
  pistas que caerían al embed (decidido que sí, otra tanda); adelantar o pausar con la tecla de medios (`seekforward`, `seekbackward`,
  `seekto`); adelantar en el embed de Spotify (un iframe ajeno); y los abiertos del reproductor que ya estaban en `PENDIENTES.md`.
- 🔴 **Lo que el banco NO puede probar** (es «no medido», nunca «0»): que un audio real de iTunes o Deezer salte bien (el banco no reproduce
  audio), cuántos bytes pide el `<audio>` al saltar, y el arrastre con el dedo en un celular real. Con audio real, un salto puede disparar
  `waiting`/`playing` del navegador, y con eso los `previewchange` de siempre: no lo emite el adelantar.

Guardas: **`tests/preview-adelantar-t137.test.mjs`** (`preview-player.js` REAL con los dobles de la 115; `dobles/dom-preview-doble.mjs`
ganó `getBoundingClientRect` por `__medidas.rect`, la captura del puntero, la propagación de los eventos con `bubbles: true` hasta el
`document` y `evento()`, sin cambiar lo que hacía; `RAIZ_T137` para otra raíz; rojo contra e1a10cb en 29 de 60, verde 60 de 60) y el banco
**`tests/banco/preview-adelantar.html`** (+ `-caso.html` y `-datos.mjs`, en `prepush`; la app entera con la Spotify y el iTunes simulados y
el `<audio>` doblado en el prototipo: `duration` 30 después de `play()` y `currentTime` de lectura y escritura; puertas A-F).

### 🎧 `#skips` usa el pill (v=375)

La tanda 138, pedido de Ian del 16/11/2026: «el player de skips abajo a la derecha, como los demás». **Revierte la decisión de v=167**,
que decía que `#skips` «no manda `spotifyId` a propósito (su embed va inline en la tarjeta, no en el pill)»: hasta v=374, sin match en
iTunes ni en Deezer, `getPreview` daba `null` y la vista abría su propio `<iframe>` del embed de Spotify en un renglón al final de la
tarjeta (`toggleEmbed()`).

- **La regla**: el ▶ de la tarjeta llama a `togglePreview(\`sk:${r.id}\`, …)` con `getPreview({ name, artists, spotifyId: r.id })`: la
  misma clave y la misma lista de TODOS los artistas que antes, más el `spotifyId`. Sin match, la cadena devuelve el embed
  (`spotify-embed`) y **lo abre el pill de abajo a la derecha**, como en `#zeroplays`. La tarjeta no abre nada. El ▶ queda marcado por
  el listener de `previewchange` de siempre: `paintPlayingCard` lo pinta con el título del embed («Reproductor de Spotify abierto
  abajo»). Si `togglePreview` da `null` (casi imposible con `spotifyId`: un tema sin nombre o un `none` en caché), un toast
  «Sin preview disponible de «…»», el mismo de `#zeroplays`.
- **Lo que se borró**: `closeEmbeds()`, `toggleEmbed()`, el `extra` con `.skips-preview-slot` de `renderRow`, el `paintEmbedCard` del
  `import` y las dos reglas `.skips-preview-slot` de `components.css`.
- **`paintEmbedCard` (`ui/track-card-row.js`) quedó exportada y SIN llamadores, a propósito**: la exportan también dos dobles
  (`tests/dobles/vista-catch-t92a.mjs` y `vista-t104.mjs`) y sacarla es otra limpieza (en `fonoteca-migracion/PENDIENTES.md`).
  `track-card-row.js`, `preview-player.js` y `preview-providers.js` no se tocaron.
- **El alto de las tarjetas**: 136 px en `#skips`, el mismo que `#zeroplays` en la misma pantalla, a 1366×591 y a 390×844. Con
  6c2f87a medía 148 y 146 (el renglón del embed cerrado más el hueco de la grilla), y con el embed abierto, 234-236.
- **La clave de caché de `getPreview` cambia con `spotifyId`** (`…|<id>`): lo que estaba cacheado para `#skips` sin id no se reusa,
  así que la primera vez cuesta una búsqueda más por tema (el caché de URL de iTunes sí sirve). **La tabla de costos no cambia**: tocar ▶
  cuesta lo mismo que en `#zeroplays`, un `getPreview` y 0 a Spotify. El `<iframe>` del embed pide `open.spotify.com`, como pedía el de
  la tarjeta.
- **Lo que quedó FUERA, a propósito**: «📚 Por escuchar» a pantalla completa; el repaso de playlists contra me gusta; el aviso «no
  tengo tus me gusta cargados»; el «sin match» de `#recs`; el ⏸ de las tarjetas que para en vez de pausar (en `#skips` y en todas; 🟩 hecho en v=383);
  los otros abiertos de `preview-player.js` que ya estaban en `PENDIENTES.md`; que «siguiente» se salte las pistas que caerían al embed
  (y `#skips` no tiene cola); sacar `paintEmbedCard`; cualquier otra vista.
- 🔴 **Lo que el banco NO puede probar** (es «no medido», nunca «0»): que el embed cargue y suene de verdad dentro del pill; si el
  embed del pill suma reproducciones al historial de Spotify (el comentario viejo de `toggleEmbed` decía que el de la tarjeta sí); el
  audio real de iTunes o de Deezer.

Guardas: **`tests/skips-pill-t138.test.mjs`** (`skips.js` REAL en Node con `dobles/loader-t104.mjs` + `vista-t104.mjs`, que ganó
`__T104.ganchos` sin cambiar lo que hacía, y el DOM de `dobles/dom-preview-doble.mjs`, que ganó las clases después del atributo y el
selector descendiente; `RAIZ_T138` para otra raíz; rojo contra 6c2f87a en 19 de 37, verde 37 de 37) y el banco
**`tests/banco/skips-pill.html`** (+ `-caso.html` y `-datos.mjs`, en `prepush`; la app entera con la Spotify y el iTunes simulados, un
usuario BYOH sembrado; puertas A-D a 1366×591 y 390×844; `?medir=1` vuelca sin afirmar). Rojo contra 6c2f87a en 3 de 3 corridas
(puertas B, C y D: el `<iframe>` nacía en la tarjeta) y verde en 10 de 10 contra v=375, reloj virtual de 2.158 a 2.389 ms (corre con
el defecto de 45 s). Cada marco arranca con el `localStorage` vacío: los dos son del mismo origen, y sin eso el de 390 reusaba el
preview de iTunes del de 1366. El `<iframe>` del embed se cuenta con su `src` y no sale: el corredor va
dentro de `bwrap --unshare-net` y con `--host-resolver-rules`, y un fallo de carga de un iframe no es un error de la página. ⚠️ El
«ResizeObserver loop completed with undelivered notifications» que pasa por el crash-guard a 390 px sale también con 6c2f87a: el banco
lo cuenta aparte y no lo afirma (en `PENDIENTES.md`).

### El fallo a la vista y «cargando…» (v=381)

La tanda 144 cierra dos abiertos de la 115, dentro de `ui/preview-player.js` (ninguna firma, los ocho exports, `previewchange` y cuándo
se emite, sin cambios):

- **El fallo se queda a la vista.** El `catch` del `play()` de `playAudio` y el de `reanudar()` (el ▶ del pill en pausa, que ahora guarda
  la clave que sonaba antes del `play()`) empiezan con **`if (currentKey !== key) return;`**, antes del toast de `NotAllowedError` y de todo
  lo demás. Un rechazo de una reproducción que ya no es la de ahora (el AbortError que da el navegador cuando un `src` nuevo interrumpe al
  anterior, o el de un `fail()` que ya pasó) no toca nada; hasta v=380 cerraba el pill del preview NUEVO. Con la clave vigente,
  **`NotSupportedError` → `fail()`** (por `fallarPorRechazo()`, con `MOTIVO_MEDIA[audio.error?.code]` o «motivo desconocido»), no
  `stopPreview()`. Cualquier otro rechazo, lo de siempre. Los dos órdenes posibles terminan igual, con el pill de error a la vista y UN
  toast: si el `error` llega antes, `fail()` deja la clave en `null` y el `catch` corta; si llega después, el listener encuentra el `src`
  vacío. `mostrarFalloEnPill`, `fail`, `MOTIVO_MEDIA` y `STALL_TIMEOUT_MS` no cambiaron. El pill de error se va con ✕, con el preview
  siguiente (`showPillAudio` saca `.preview-pill-error`), o al cambiar de ruta o cerrar la última ficha; **nunca solo** (ningún temporizador).
- **«cargando…» hasta que suena.** `playAudio` escribe `TEXTO_CARGANDO` («cargando…») en `.preview-pill-provider` justo después de
  `showPillAudio` (que es interna y no cambió de firma; el «buscando…» de cuando se busca el preview tampoco). El listener de `playing`
  la pasa a `PROVIDER_LABEL[currentProvider] || ''` si hay clave y el pill no está en error. Un `waiting` o un `stalled` después de haber
  sonado no vuelve a «cargando…» (queda FUERA). La pausa no toca el texto: antes del primer `playing` sigue «cargando…» y después, «vía X».
  Con el embed no cambia nada. El `title` y el texto de la etiqueta tampoco.
- **El color del motivo** (con el OK de Ian del 29/11): `main.css` lo pinta con `--color-error` (`#EF4444`), que sobre `--color-elevated`
  daba 4,38 · 4,31 · 4,28 · 3,18 (Violeta, Ámbar, Aguamarina, Papel); hasta v=380 no se veía. Una regla en `components.css`, con cuatro
  clases (`main.css` carga después y la suya tiene tres): `.preview-pill.preview-pill-error .preview-pill-main .preview-pill-provider { color:
  color-mix(in srgb, var(--color-error) 75%, var(--color-text)); }` → **5,64 · 5,57 · 5,49 · 4,77**. Ni `main.css` ni `--color-error`
  cambiaron. «cargando…» va en el color de siempre: 4,54 · 4,50 · 4,52 · 4,51.
- **Cuesta 0 peticiones**: la tabla de costos no cambia.
- **Quedó FUERA**: a 390 px el pill tapa el pie de la ficha; el ⏸ de las tarjetas que para (🟩 hecho en v=383); el trabado DESPUÉS de haber sonado; avanzar
  solo, «anterior», pausar con la tecla de medios; `STALL_TIMEOUT_MS`, `MOTIVO_MEDIA` y el texto del toast; cerrar el pill de error solo.
  Lo que apareció (un rechazo viejo de la MISMA clave, y las barritas que se mueven con `play` y no con `playing`), en `PENDIENTES.md`,
  «Tanda 144».

Guardas: **`tests/preview-pill-t144.test.mjs`** (el player REAL con los dobles de la 115, sin tocarlos; el de e29048b por `git show`, en el
mismo proceso, para la conservación de `NotAllowedError`, un rechazo cualquiera, la pausa del usuario y la secuencia de `previewchange`;
`RAIZ_T144` para otra raíz; **rojo contra e29048b en 37 de 84, verde 84 de 84**) y el banco **`tests/banco/preview-pill-fallo.html`** (+ `-caso.html`
y `-datos.mjs`, en `prepush`; la app entera con la Spotify y el iTunes simulados y el `<audio>` doblado: A1/A2 los dos órdenes, B «cargando…»,
C el rechazo viejo, D el contraste, E 1366×591 y 390×844, F la red; `?medir=1` vuelca sin afirmar). Rojo contra e29048b (B: «vía iTunes» antes
del `playing`); **verde 10 de 10**, reloj virtual de 22.345 a 22.850 ms (corre con el defecto de 45 s). Candados que cambiaron SOLO por esto:
el 7i de `skips-pill-t138` (el `sha256` de `preview-player.js`: `1d6c071e…2f29`, el viejo `1c01cd3b…5c57` en un comentario «T144») y, por la
regla de `components.css`, el `sha256` de esa hoja en `preview-siguiente-t136`, `guardar-tira-biblioteca`, `likes-sin-cargar` y
`recs-un-artista-corte` (`b99340a5…b0b5`; el viejo `43018fe3…b645`, en un comentario), más `recs-estilo-candado`, que la compara sin ese bloque.

## 📏 El pill y las tarjetas, siempre del mismo tamaño (v=367)

La tanda 130, pedido de Ian del 12/11/2026: «debería tener siempre el mismo tamaño y las letras se mueven de lado a lado o
para un lado y vuelven, así no varía el tamaño del player». Medido sobre v=366 (Chrome headless, la app entera con la Spotify
simulada, datos INVENTADOS): a 1366 el pill medía **210 (buscando), 271, 310 o 420 px** de ancho según el nombre, y **47 px de
alto buscando contra 62** en los otros estados; las tarjetas de `#zeroplays` iban de **118 a 136** en la misma grilla (de 94 a
136 a 390) y las de `#skips`, a 390, de 105 a 119.

**El pill** (`ui/preview-player.js` + `components.css`; `main.css` no se tocó):
- **Ancho: 360 px a más de 768**, en los cuatro estados del audio y con el embed (360 era el tope que ya tenía el embed). Con
  360 la etiqueta se queda con **241 px** (275 buscando, sin el ⏸): sobra para los 140 que se pedían. A 768 o menos no hizo falta
  nada: la capa de abajo lo estira (`align-items: stretch`, v=322) y ya medía 360 con cualquier nombre a 390. El centro
  (`.preview-pill-main`) crece, así ⏸ y ✕ quedan contra el borde derecho también con un nombre corto.
- **Alto: 62 px en los cuatro estados** (buscando, cargando, sonando, en pausa). Buscando la barra va `hidden` y el pill perdía
  su renglón; con `.loading` (que solo tiene «buscando») el renglón se RESERVA con `visibility: hidden`. Se eligió así y no un
  `min-height` medido porque es el mismo marcado con la misma hoja: el alto no depende de la fuente ni de un número a mano. El
  embed tiene su propio alto (el iframe, 161) y no entra.
- **El nombre**: `.preview-pill-label` lleva el marcado de `hoverMarqueeSpan` (`.mq > .mq-t`) y lo mueve
  `prepararMarquesinaFila()` de **`ui/hover-marquee.js`, sin esperar al mouse**: se mide al cambiar el nombre
  (`showPillAudio`) y en el `resize` de la ventana (solo con el pill a la vista), y se para al esconder el pill y al pasar al
  embed (`pararMarquesinaFila`). El `textContent` de la etiqueta sigue siendo el nombre a secas (lo leen `fail()` y el banco
  `siempre-y-play`) y el `title` también (v=357). Ninguna firma, ningún export ni el evento `previewchange` cambiaron.

**Las tarjetas `.sc-card`** (`#skips`, `#zeroplays`, `#sin-clasificar`; solo la tarjeta compartida, nada por vista):
- **Un solo alto por grilla, que NO sale de lo pintado**: las tarjetas llegan de a tandas de 80, y una más alta en la tanda
  siguiente movía las de arriba (por eso no vale `grid-auto-rows: 1fr`). Sale del **peor caso medido**, reservado por partes
  con dos clases: el texto en tres renglones con altos de línea en px (18 + 14 + 14 = **46**, con o sin `.sc-meta-sub`) y las
  acciones en dos renglones de botones (26 + 6 + 26 = **58**, la etiqueta «N plays cortas» más los seis botones, el peor caso
  desde 320 px). Medido: **136 px** en `#zeroplays` a 1366, a 390 y con la columna en su mínimo de 360 (el marco a 1208 sin
  barras de desplazamiento); ~~**148 en `#skips` (146 a ≤480)**, porque su tarjeta lleva el renglón del embed cerrado y el hueco
  de la grilla de la tarjeta se suma (pasaba igual antes: 130 contra 118)~~ — 🟩 **desde v=375 (tanda 138), 136 también en
  `#skips`**, a 1366×591 y a 390×844, lo mismo que `#zeroplays` en la misma pantalla (medido por el banco `skips-pill`; con
  6c2f87a, 148 y 146): el renglón del embed se fue con el embed, que ahora abre el pill. Son MÍNIMOS, no un alto clavado: ningún botón se
  corta ni se esconde (nada de `overflow` en `.sc-actions`), y si algún día no entraran en dos renglones la tarjeta crecería.
  ~~El embed de `#skips` ABIERTO dentro de la tarjeta sí la agranda mientras está abierto.~~ (Hasta v=374: con 6c2f87a la
  tarjeta pasaba a 234-236 px con el embed abierto. Desde v=375 ya no hay embed en la tarjeta.)
- **El título** pasa de `marqueeSpan` a `hoverMarqueeSpan`, y `wireTrackCardGrid` cablea `wireHoverMarquee(grid, '.sc-card')`
  (por delegación: vale para las tandas que todavía no llegaron). **En hover, no solo**: una grilla de decenas de tarjetas
  moviéndose a la vez es la marea que v=215 vino a evitar. `activateMarquee` se fue de las tres vistas (no le quedaba nada que
  mover); en `#wrapped` y `#dashboard` sigue como estaba.

**Por qué `hover-marquee.js` y no `marquee.js`**: la vieja arranca sola en loop, corta a mitad de letra sin «…» y la apaga
`@media (prefers-reduced-motion: reduce)` de `main.css`, o sea que **para Ian no se movía nunca** (tiene las animaciones del
sistema apagadas). La de v=215 tiene «…» en reposo, va y vuelve con pausa en los dos extremos y la decide
**`animationsEnabled()`**, el interruptor de la app. Ninguna regla nueva lleva la media query, no hay ningún `@keyframes` nuevo
(se reusa `mq-slide`) ni una tercera marquesina (la regla de v=219).

**Sin animaciones** (interruptor en «nunca»): el nombre quieto con «…», y entero en el `title` (de `.mq`, que lo pone
`prepararMarquesinaFila`, y en el pill también en el de la etiqueta).

**Lo que cuesta: nada.** 0 peticiones nuevas a cualquier host (lo afirma el banco): **la tabla de costos no cambia**.

**Lo que quedó FUERA** (en `fonoteca-migracion/PENDIENTES.md`, «Tanda 130»): a 390 el pill tapa el pie de la ficha (esto le
fija el tamaño, no dónde va); el pill de error que no se ve, el trabado que dice «vía iTunes», el ⏸ de las tarjetas que para;
el alto del embed; `marquee.js` en `#wrapped` y `#dashboard` (quieto para Ian); las otras tarjetas (`.smart-card`, descubrir,
`#wthree`, `#listened`); el título de la tarjeta con el teclado (`wireHoverMarquee` no mira el foco).

**Guardas**: `tests/tamano-fijo-t130.test.mjs` (el `preview-player.js` y el `track-card-row.js` REALES en Node con los dobles de
la 115; `dobles/dom-preview-doble.mjs` ganó `style.setProperty`, `scrollWidth`/`clientWidth` por `globalThis.__medidas`,
`closest`/`contains` y los listeners de `window`, sin cambiar lo que ya hacía; `RAIZ_T130` para correrlo contra otra raíz; rojo
contra v=366 en 25 de 43) y el banco **`tests/banco/tamano-fijo.html`** (+ `-caso.html` y `-datos.mjs`, en `prepush`; la app
entera a 1366×591 y 390×844, con «siempre» y «nunca», y la columna en su mínimo, que el banco busca en el momento porque
depende de si el Chrome pinta barras; `?medir=1` vuelca todas las medidas sin afirmar; rojo contra v=366 con 59 fallos;
reloj virtual 18,9 s, corre con el defecto de 45).

## #recs: preview y las dos fichas por fila (v=167)
`features/recommendations.js`. Las filas son un `<label>` que envuelve el
checkbox, así que **cualquier click en un descendiente lo tilda**: las tres
acciones nuevas van por un delegado que hace `preventDefault()` **además de**
`stopPropagation()` (v=164). Verificado en producción: con el ▶ y con las dos
fichas el checkbox no se mueve.

El botón de preview reusa `.sc-play` y `paintPlayingCard()` de la tarjeta
compartida. Para eso `paintPlayingCard` dejó de exigir `.sc-card` en su
selector y busca `[data-id="…"] .sc-play`: las vistas que sí usan la tarjeta no
notan nada (su `.sc-card` es la que lleva el `data-id`).

Los top tracks por artista pasan de **20 a 30** (`TOP_TRACKS_POR_ARTISTA`). Cada
uno cuesta una búsqueda en Spotify, así que la resolución va con **120 ms entre
búsquedas** — sin eso, 30 requests seguidas son un 429 esperando.

La resolución además **verifica** el candidato (`titleMatches` + `artistMatches`)
y pide `limit=5` en vez de 1: al limpiar el apóstrofo la query queda más laxa, y
la regla de `limpiaParaQuery` dice que el que llama tiene que comparar contra el
nombre real. Medido después del cambio: Sumo 20/20 con match, bleood 30/30.

## 🎨 Playlists por estilo en Recomendaciones (v=369)

La tanda 132, pedido de Ian: «playlist por estilo en Recomendados, 10-15 temas por artista». En `#recs`, con las recomendaciones a la
vista (modo normal, 2 o más artistas), **«Agrupar por estilo»** → los estilos → un estilo → **«Armar la lista»** → **«Crear playlist»**.
➜ **Desde v=380 «Agrupar por estilo» toma el candado de `#generos`** y relee lo que otra pestaña guardó: ver «🔒 Un solo escaneo de géneros a
la vez, también desde Recomendaciones (v=380)».

**En qué se diferencia de `#rabbit`, y por qué no es duplicarlo** (leído en `features/rabbit-hole.js` el 15/11/2026):

| | `#rabbit` | lo nuevo de `#recs` |
|---|---|---|
| de dónde salen los artistas | `getTopArtistsByTag(tag, 50)`: los más populares de una etiqueta en Last.fm, de todo el mundo | **los que `#recs` ya te recomienda**: los primeros 50 no ocultos de `recommendations`, en su orden (similares a lo que scrobbleás, que no están en tus me gusta) |
| qué es el estilo | lo escribís a mano («Género / tag»), o elegís una de las sugeridas fijas (`SUGGESTED_TAGS`) o una de las relacionadas que calcula con las etiquetas de sus 8 primeros artistas | sale de las etiquetas de **tus** recomendados, con la regla de `#generos` |
| la playlist | **un** artista, sus 20 top tracks (`getArtistTopTracks(…, 20)`) | **varios** artistas del estilo (hasta 6), **10 a 15 temas de cada uno** |

`#rabbit` no se tocó.

**Los artistas y los estilos.**
- Los artistas son los que la vista enseña: `shown` de `renderRecommendations()` (los primeros 50 no ocultos), en su orden.
- Las etiquetas viven en el **almacén de `#generos`** (v=312): `cargarEtiquetas(await getCurrentUserId())` y, por artista, `yaBuscado(registroEtiquetas(nombre))`, los dos importados. **Lo ya buscado no se vuelve a pedir**: tampoco lo que `#generos` o `#genre` ya trajeron.
- El estilo de un artista son sus `generos` canónicos de **`generosDeArtista`** (`util/generos-regla.js`, importada; ninguna lista nueva). Puede tener varios y aparece en cada uno.
- Se enseñan los estilos con **2 o más** artistas, ordenados por cuántos tienen y, a igualdad, por nombre (la comparación simple de `universo()`). Cada uno es una pastilla `.recs-estilo-pastilla`; la elegida lleva el anillo del acento (el molde de `.covers-chip.is-on`), nunca blanco sobre el acento.
- Debajo, una línea dice lo que no entró: «N sin estilo: X sin etiquetas de género, Y que Last.fm no tiene, Z sin buscar (Last.fm no contestó).», solo con las partes que no son cero. Dos partes son **más de lo que pedía el encargo**, para que ningún artista desaparezca sin decir por qué:
  - «W sin buscar (paraste antes de llegar)», cuando se apretó «Parar»;
  - «V con un estilo que no comparte ningún otro recomendado.», los que tienen estilo pero de uno solo.
- Si ningún estilo tiene 2 artistas: «Tus recomendados no comparten ningún estilo.».

**Qué cambia en `#generos`, `#genre` y la copia completa** (el almacén ahora recibe artistas que no son del historial):
- `#generos`: nada. «Cuánto se sabe» y los géneros recorren `universo()` (el historial). Un registro de alguien que no está en el historial no entra en ninguna fila, y si ese artista entra después en el historial, ya está buscado.
- `#genre`: lee las etiquetas por artista de los me gusta. Un recomendado que después likeás ya tiene sus etiquetas: 0 peticiones por él. ⚠️ **El «N artistas con tags» de su pantalla de inicio (`contarEtiquetasGuardadas()`) cuenta TODO el almacén**, así que sube con los recomendados agrupados. Es el número de registros guardados, no un error. Visto leyendo el código, no medido en pantalla.
- La copia completa: `exportarEtiquetas()` exporta todo el almacén, también estos. Más entradas, mismo formato. Leído, no medido.

**Qué se guarda y qué no de Last.fm** (la regla de `#generos`: `clasificar` y `etiquetasDe` de `util/generos-escaneo.js`, importadas):
- **Se guarda**:
  - una respuesta con `toptags`, aunque traiga 0;
  - el «no encontrado» (6), como `[]`.
  - En los dos casos va con **el nombre que devolvió Last.fm** (`toptags['@attr'].artist`), por `setCachedTags(nombre, tags, 'lastfm', { artista })`, para que el autocorrect a otro artista no cuente, igual que en `#generos`.
- **No se guarda nunca**: un 29, un 5xx, un 429, un corte o un temporal. Ese artista queda «sin buscar» y la línea lo dice.
- **Sin reintentos automáticos**: volver a apretar «Agrupar por estilo» pide solo esos.
- Un 10 o un 26 (la key) paran y lo dicen.
- Ritmo: de a una, **1.000 ms entre comienzos** (`INTERVALO_MS`, importado), con barra, «N de M» y «Parar».
- Lo que ya llegó **se guarda antes** de mirar si hay que seguir: salir de la ruta o «Parar» no pierden una respuesta en la mano. Después de salir, 0 peticiones y 0 escrituras en la vista.
- `getArtistTopTags` **no cambió** (lo afirma un test). La petición cruda es una función nueva, **`pedirLastfmCrudo(url)`** (`api/lastfm.js`): devuelve `{ status, datos }` sin decidir nada. Va con la URL de `urlEtiquetas`, la misma consulta.
- Por qué no `lastfmFetch`: tira un `Error` pelado con el código solo en el texto, así que un 6 y un 29 no se distinguen. Por qué no `escanearGeneros`: reintenta solo.

**El módulo puro y la resolución compartida.**
- **`util/recs-estilo.js`**: sin red, DOM ni IndexedDB; todo inyectado. Tiene:
  - `pedirEtiquetas`, `pendientesDeEtiquetas`;
  - `agruparPorEstilo`, `textoSinEstilo`;
  - `planDeLista`, `armarLista`;
  - los textos (`textoCoste`, `TITULO_COSTE`, `textoCabecera`, `textoCorte`, `textoSinBuscar`, `nombreSugerido`, `descripcionPlaylist`);
  - y las constantes.
  - Va en `util/` como los otros puros de la regla de géneros (`generos-regla.js`, `generos-escaneo.js`), que son de los que depende.
- **`util/resolver-tema.js`** (`resolverTemaEnSpotify(t, opciones)`): la búsqueda de UN tema, sacada del bucle de `resolveTracksOnSpotify()` sin cambiarle nada:
  - la query `track:"…" artist:"…"` con `limpiaParaQuery`;
  - `limit=5`;
  - `titleMatches` + `artistMatches` entre los 5;
  - la misma fila.
- Distingue **tres** salidas: `encontrado` (con la fila), `sin-match` (Spotify contestó y no está) y **`error`** (tiró).
- 🟩 **Desde v=378 (tanda 141) el camino de UN artista (`pickArtist`) también para en el primer error.** Hasta v=377 trataba `error` como «sin match»: un 429, la pausa de `/search` o un corte se pintaba como «Spotify no tiene ese tema», y como la pausa corta las búsquedas siguientes sin salir a la red, el resto de la lista salía entera como «sin match». La regla de hoy:
  - en `resolveTracksOnSpotify()`, con `estado: 'error'` **no se busca nada más** (ni el `sleep` de después). Se guarda el corte en `corteResolucion`: las búsquedas hechas **contando la que falló** (como `armarLista`), el error crudo y los temas sin resolver (el que falló y los que no se buscaron, en el orden de Last.fm). El crudo va a `console.warn('[recs] Spotify dejó de contestar al resolver los temas de un artista:', error)`;
  - 🔴 **los reintentos son los de siempre**: la llamada sigue siendo `resolverTemaEnSpotify(t)` sin opciones, **sin `_maxRetries`** (el de un estilo sí manda `{ _maxRetries: 0 }`). Un 5xx o un corte de red llegan como error después de sus 5 reintentos de `spotifyFetch`;
  - `renderResolvedTracks()` pinta arriba de las estadísticas **la tarjeta del camino de un estilo, reusada**: `<div class="card recs-estilo-corte" data-recs-corte="error">` con `textoCorte({ tipo: 'error', busquedas })` (importada), el crudo en `.recs-estilo-crudo` y `textoSinResolver(nombres)` («Sin resolver: A, B.», nueva y pura en `util/recs-estilo.js`, con la forma de `textoSinBuscar`) en `[data-recs-sin-resolver]`. **Ninguna hoja cambió**: las tres clases ya existían;
  - **«Sin match» es honesto**: los sin resolver no son filas ni suman. Con corte **no** sale «Todos los top tracks de este artista ya están en tus likes…». Lo encontrado antes del corte queda tildado y «Crear playlist» va como siempre;
  - 🔴 **sin error, el HTML es byte a byte el de v=377**: la tarjeta se interpola pegada al backtick y queda vacía.
  - Guardas: **`tests/recs-un-artista-corte.test.mjs`** (los módulos REALES con `dobles/loader-t132.mjs`; `RAIZ_T141` para otra copia; corte a mitad, el error primero, un 5xx y un corte de red, el `sha256` sin error contra c627756, `textoSinResolver`, «Crear playlist» y las lecturas estáticas; rojo contra c627756 en 26 de 41, verde 41 de 41), el **caso [7] de `tests/recs-estilo.test.mjs`, dado vuelta** (afirmaba el defecto; ahora la tarjeta y «Sin match» = 1; `HASH_PICK_CORTE_T141`; rojo contra c627756 en 4 de 56) y la **puerta J del banco `recs-estilo`** (tocar un artista con un 429 en su 2.ª búsqueda: J1 la tarjeta, J2 0 búsquedas en 10 s después, J3 «Crear playlist», J4 otro artista sin errores, J5 contraste, J6 1366×591 y 390×844; `?medir=j` vuelca sin afirmar; rojo contra c627756 en J1, verde 10 de 10 con reloj virtual de 70.422 a 70.698 ms, presupuesto 150 s). Contraste de la tarjeta, el peor por preset: Violeta 6,36, Ámbar 6,20, Aguamarina 6,27, Papel 7,08.
- `#similar` y `#rabbit` tienen sus propias copias de la resolución, de antes: no se tocaron.

**El tope** (`ARTISTAS_POR_ESTILO = 6`, temas de 10 a 15, por defecto 12, y `temas + 3` búsquedas por artista).
- La búsqueda de Spotify tiene su propia cuota y la comparte toda la app: **429 `QUOTA_EXCEEDED` tras unas 700** (medido una vez, el 18/09/2026; no es un límite publicado).
- El peor caso de una lista es 6 × (15 + 3) = **108** búsquedas: entran unas 6 listas antes de chocar.
- Antes de buscar, la línea «Hasta N búsquedas en Spotify.» (N = artistas × (temas + 3)) lo dice, con el porqué en su `title`. Nada se busca solo.
- 🔴 **No subas ninguno de los tres números sin decirlo.**

**La lista.**
- Por artista: `getArtistTopTracks(nombre, 30)` (1 llamada a Last.fm) y se resuelven **en orden** hasta juntar `temas` temas nuevos (en Spotify y no en tus me gusta), o agotar los candidatos, o gastar `temas + 3` búsquedas en ese artista.
- 120 ms entre búsquedas (`PAUSA_ENTRE_BUSQUEDAS`, la de siempre). Si un tema ya salió para otro artista, se cuenta como repetido.
- Las filas son las de siempre (`filaHtml`, `accionesDeFila`, `paintPlayingCard`), agrupadas por artista con una cabecera que dice cómo quedó: «8 de 12: 3 sin match en Spotify, 2 ya en tus me gusta.», más «Last.fm solo tiene N temas» o «se llegó al tope de N búsquedas» cuando es por eso.
- Si `artist.gettoptracks` falla, ese artista dice «Last.fm no contestó» y se sigue (no gasta cuota de Spotify).
- Todos tildados al terminar, la misma barra de selección (`barraSeleccionHtml()` y `cablearSeleccion()`, sacadas de `renderResolvedTracks` sin cambiarlas).
- 🔴 **Si `/search` FALLA, no es «sin match»**: se para toda la lista ahí, con 0 búsquedas más (sin reintentos: `{ _maxRetries: 0 }`), y se queda lo encontrado. Arriba sale: «Spotify dejó de contestar después de N búsquedas: la lista está incompleta.», con el error crudo debajo y «Sin buscar: …» con los que no se llegaron a buscar. El error crudo va también a `console.warn('[recs] …')`.
- «Parar» corta igual, pero diciendo «Paraste después de N búsquedas…».
- «Volver a los estilos» no vuelve a pedir etiquetas.

**«Crear playlist».** Es el mismo cuerpo de siempre, ahora `crearPlaylistDeSeleccion(sugerido, descripcion)` (`createPlaylistFromPicks()` lo llama con «Discover: <artista>»):
- usa `promptPlaylistName`, `createPlaylist`, `addTracksToPlaylist` e `invalidatePlaylistsCache`;
- sugiere «Recomendados: <estilo>» y la descripción «Recomendado desde tus scrobbles · <estilo>»;
- solo escribe con el botón y con el nombre confirmado;
- sale **pública** aunque se pida privada (ver «Crear playlists privadas — NO SE PUEDE»), igual que siempre.
- Se probó solo contra la Spotify simulada del banco.

**Por qué no `tag.gettoptracks`.** Medido el 14/11/2026 desde otra sesión: contesta, pero concentra (en un estilo, 200 temas de 62 artistas y dos artistas con 30 temas cada uno). No sirve para «10-15 por artista» y no sale de tus recomendados. Tampoco se usa `tag.gettopartists`, ni los similares horneados (`history-artist-similares.json`), ni ningún endpoint retirado de Spotify.

**Lo que cuesta**: ver las `↳` de `#recs` en la tabla de costos.
- Abrir: 0. «Generar recomendaciones»: igual que antes.
- «Agrupar por estilo»: k `artist.gettoptags` a 1 s, 0 a Spotify; la segunda vez, 0.
- Elegir un estilo, el selector y «Volver»: 0.
- «Armar la lista»: hasta 6 `gettoptracks` y hasta artistas × (temas + 3) `/search`.
- «Crear playlist»: 1 + ceil(n/100).

**Lo que quedó FUERA**:
- `#rabbit`;
- más de 6 artistas o de 15 temas;
- cualquier reintento automático;
- estilos para el historial (eso es `#generos`);
- agrupar subgéneros (`rap` y `hip hop` siguen aparte);
- tocar `generos-regla.js`;
- MusicBrainz o stats.fm;
- la playlist privada.

**Las guardas.**
- **`tests/recs-estilo.test.mjs`**: el módulo puro, la resolución, `getArtistTopTags` y `pickArtist` REALES en Node, con `tests/dobles/loader-t132.mjs` y `t132-doble.mjs` y datos inventados. Rojo contra ce8098a.
- **El banco `tests/banco/recs-estilo.html`** (+ `-caso.html` y `-datos.mjs`, en `prepush`): la app ENTERA con la Spotify simulada y un Last.fm simulado en la madre. Puertas A a I: abrir, las etiquetas, los estilos, la lista, el 429, «Crear playlist», salir a mitad, 1366×591 y 390×844, y el contraste en los cuatro presets (de 6,20 a 17,60).
  - Rojo contra ce8098a (puerta B: no hay botón).
  - Reloj virtual: ~56 s, así que tiene presupuesto propio de 150 s en `scripts/correr-banco.mjs`.
  - ⚠️ La puerta G mira solo `#main-content`: el pie de cuota del menú (`p.sidebar-cuota-linea`) se actualiza con la búsqueda en vuelo que llega después de salir, y está bien que lo haga.
- `tests/dobles/catch-92b-recs-doble.mjs` ganó los nombres nuevos que importa `recommendations.js` (solo para que el módulo cargue; sus asserts no cambiaron).
- `util/generos-escaneo.js` solo ganó un `export { etiquetasDe };` al final, aparte. La declaración de la función quedó como en v=313: `tests/generos-regla.test.mjs` hashea su texto, y un `export ` delante de `function` lo ponía rojo (pasó en la primera corrida de `npm test` de la tanda).
- El comentario nuevo de `components.css` no puede nombrar literalmente la media query de movimiento reducido: `tamano-fijo-t130` y `lluvia-dia-detalle` cuentan esas líneas en la hoja (6) y un comentario suma una (también pasó).

## 🔒 Un solo escaneo de géneros a la vez, también desde Recomendaciones (v=380)

La tanda 143, del registro de pendientes. «Agrupar por estilo» de `#recs` y la búsqueda de `#generos` piden lo mismo a Last.fm
(`artist.gettoptags`) y guardan en el MISMO almacén (`generos_artista_v1_<uid>_…`), pero hasta v=379 solo `#generos` se cuidaba de la otra:
con las dos a la vez en dos pestañas se pedía el doble del ritmo de 1 s, y un artista que la otra ya había buscado se volvía a pedir (y su
respuesta pisaba la anterior), porque el `Map` de `cargarEtiquetas()` está memoizado por uid y no ve lo que otra pestaña escribió después.

- **Dos funciones, una sola vez** (la regla de v=219), nuevas en `util/generos-escaneo.js`, al lado de `conCandado` y en declaraciones aparte
  (las de antes, byte a byte):
  - `leerFrescos(uid, entradasEnRango)`: lo guardado para ese uid, releído de IndexedDB (`idbEntriesEnRango` inyectado), en un `Map` por
    `v.nombre`, solo `v.uid === uid`, con nombre de texto y `fuentes`. Es la de `generos.js` hasta v=379, movida.
  - `registroConFrescos(registroPropio, frescosDe)`: el registro de un artista; el propio si está buscado, si no el fresco si está buscado,
    si no `propio ?? fresco ?? null`. 🔴 **`frescosDe` es una FUNCIÓN que devuelve el `Map`**, no el `Map`: `#generos` arma `st.registro` al
    abrir y reasigna `st.frescos` recién adentro del candado; con el `Map` pasado de una, se quedaría con el vacío.
- **`#generos` no cambió de comportamiento**: `st.registro = registroConFrescos(registroEtiquetas, () => st.frescos)`, y su `leerFrescos(uid)`
  quedó como envoltura de una línea de la importada. ⚠️ **No se borró, a propósito**: `tests/generos-regla.test.mjs` fija el `sha256` del texto
  de `arrancar`, que la llama; así `arrancar` sigue byte a byte. El hash de `leerFrescos` en ese test se actualizó (con el OK de Ian del 28/11;
  el viejo queda en un comentario). Mismos textos, mismas peticiones, el mismo orden: los bancos `generos-escaneo` y `generos` siguen verdes
  sin tocarlos.
- **`#recs`** (`agruparPorEstiloDe`): después de `cargarEtiquetas(uid)` (y su `catch`, igual), lo que pide va dentro de
  `conCandado(navigator.locks, …)`, importada: el mismo nombre, `fonoteca-generos-escaneo`, con `ifAvailable`. Adentro: `leerFrescos(uid,
  idbEntriesEnRango)` (si falla, el mismo texto que el fallo de `cargarEtiquetas` y no se pide nada), `registroConFrescos(registroEtiquetas, …)`,
  y ESE registro va a la barra, a `pedirEtiquetas` y a `estiloCtx.registro`; `renderEstilos()` agrupa con `estiloCtx.registro`, así lo que buscó la
  otra pestaña cuenta en los estilos. El candado se suelta al terminar `pedirEtiquetas`: no mientras miras los estilos ni mientras armas la lista.
  `pedir`, `guardar`, el ritmo, `key`, `no-guarda` y `noContesto`, sin cambios; `util/recs-estilo.js` entero, sin cambios (`sha256`).
- **«Ocupado»**: **0 peticiones a Last.fm** y la tarjeta de `pintarFalloEstilo` (la de los otros fallos, con «← Volver»): «Ya hay una búsqueda de
  géneros en marcha en otra pestaña de este navegador. Para no pedirle el doble a Last.fm, aquí no se agrupa. Cuando termine allí, vuelve a pulsar
  «Agrupar por estilo».». Sin `navigator.locks` (`'sin-soporte'`), como antes, pero con el registro combinado. **Y al revés**: con `#recs`
  agrupando, `#generos` pinta su «Ya hay una búsqueda de géneros en marcha en otra pestaña de este navegador.» y no pide nada (ese texto no cambió).
- **Contraste** de la tarjeta de «ocupado» (fondo compuesto; el peor): Violeta 6,36, Ámbar 6,20, Aguamarina 6,27, Papel 7,08. Ninguna hoja de
  CSS cambió.
- **Lo que quedó FUERA, a propósito**: `#genre` y `#rabbit` (también le piden a Last.fm sin candado, pero otras cosas); los demás llamadores de
  Last.fm (`#similar`, los similares de «Generar recomendaciones», los `gettoptracks` de «Armar la lista»); esperar a que la otra pestaña termine,
  reintentar solo o un «Esperar y seguir»; un `force` en `cargarEtiquetas` o tocar `util/generos-artista.js`; diseñar para celular (a 390 px no
  desborda).

Guardas: **`tests/recs-estilo-candado.test.mjs`** (`recommendations.js`, `generos-escaneo.js` y `recs-estilo.js` REALES con `dobles/loader-t132.mjs`;
`t132-doble.mjs` suma `__T132.lastfm` y `__T132.similares` sin cambiar lo de antes; datos inventados; ocupado, frescos, sin `locks`, la
conservación contra el `recommendations.js` de 7299dfb cargado con `git show`, las dos funciones y la lectura estática; `RAIZ_T143` para otra copia;
**rojo contra 7299dfb en 17 de 36, verde 44 de 44**) y la **puerta K del banco `tests/banco/recs-estilo.html`** (marcos `?owner=1` con un historial
inventado: K1 `#generos` busca con una respuesta retenida y `#recs` agrupa → «ocupado», 0 `artist.gettoptags` en 10 s, y al terminar `#generos` la
segunda vez pide solo los 7 que `#generos` no buscó, con «niebla pop» en 4; K2 al revés; K3 el contraste; K4 1366×591 y 390×844; `?medir=k` vuelca
sin afirmar). **Rojo contra 7299dfb** (K1: no hay tarjeta); **verde 10 de 10**, reloj virtual de 104.813 a 105.142 ms (presupuesto 150.000; antes
de la T143, ~70.700). `catch-92b-recs-doble.mjs` suma las cuatro funciones que `recommendations.js` importa ahora. ⚠️ El «antes» con `?medir=k`
contra 7299dfb no terminó («ausente» en K1, a los 71 s): no quedó medido entero.

## Nombres largos en las tarjetas de la grilla (v=167)
`.smart-card-title` (`#similar`, `#recs`, `#by-artist`, `#by-genre`,
`#rabbit-hole`). La tarjeta es un flex column con `align-items: center`, y ahí
el ancho del hijo es su `max-content`: se salía por los dos costados sin que
nadie lo clippeara. Ahora `min-width: 0` + `max-width: 100%` + `-webkit-line-clamp: 2`
(elipsis donde empezaría el tercer renglón) + `overflow-wrap: anywhere` para el
nombre de una sola palabra más ancho que la tarjeta. El `min-height` de dos
renglones es lo que iguala la altura **entre filas** (dentro de una fila ya la
igualaba el stretch del grid).

**Se descartó el marquee**, que ya existe (`ui/marquee.js`): su animación va
`none` bajo `prefers-reduced-motion`, y ese es **el camino de Ian** —tiene
`enable-animations=false` en GNOME—, así que el nombre quedaría cortado a secas
y sin elipsis, que es peor que ahora.

⚠️ **`minmax()` NO se puede anidar.** El primer intento fue
`repeat(auto-fill, minmax(140px, minmax(0, 1fr)))` y es **CSS inválido**: el
navegador descarta la declaración ENTERA y la grilla se cae a **una sola columna
a lo ancho de la página** (visto en producción en `#recs`, v=167 → arreglado en
v=168). La regla de «`minmax(0, 1fr)` y nunca `1fr` pelado» apunta al **mínimo
automático de una pista `1fr` que no tiene mínimo propio**; estas ya lo tienen
puesto a mano en 140px / 120px, así que el contenido no puede ensanchar la
columna y no hacía falta tocar nada. Lo que desbordaba estaba dentro de la
tarjeta.

## El presupuesto de alto del modal de W-Three ya no tiene excepción (v=170)
El botón «Añadir los N sugeridos» (`.wt-suggest-btn`) se sacó por decisión de
Ian: con que la meta de la cabecera diga cuántos hay, alcanza.

Lo importante es lo que costaba. Medido en la app el 2026-08-29, con el modal
fijado a **502 px** (que es `min(85vh, 620px)` en el viewport de 591 px de la
pantalla de Ian) y 20 pistas:

| | alto de la tracklist | contenido | ¿scroll? |
|---|---|---|---|
| con el botón (v=169) | **245 px** | 264 px | **sí** |
| sin el botón (v=170) | **285 px** | 264 px | no, sobran 21 px |

O sea que el botón costaba **exactamente 40 px** (33 de alto + 4 de margen +
gap) y esos 40 salían del presupuesto de la tracklist. El resultado era que un
álbum **con** sugerencias metía 20 pistas en 245 px y aparecía scroll, y el
mismo álbum **sin** sugerencias entraba justo: dos presupuestos distintos para
el mismo modal, según un botón que aparecía o no. Ahora hay uno solo.

Comprobado a 502 px con 10, 12, 20 y 27 pistas: las tres primeras entran sin
scroll y **27 desborda a propósito** (390 px de contenido), que es el diseño de
v=144 — con más de 20 el scroll vive DENTRO de la tracklist y el modal no crece.

⚠️ **Cómo medirlo sin la pantalla de Ian**: la pestaña del grupo MCP tiene el
viewport clavado (647 px en una ventana nueva) y `resize_window` no lo cambia,
así que el `85vh` de acá no es el de Ian. Se reproduce fijando
`modal.style.height = 591 * 0.85 + 'px'`, que es la restricción que importa.
⚠️ Y `getBoundingClientRect().height` del modal da **477** y no 502: la
animación de apertura le deja un `scale(.95)`. Para el presupuesto hay que mirar
`offsetHeight` y los `clientHeight` / `scrollHeight` de la tracklist, que son de
layout y no los toca el transform.

Los sugeridos se siguen viendo: `.wthree-track-suggested` pasó del **6 %** de
alpha —invisible— al **14 %** con una marca lateral de 2 px, que no gasta alto.

## El drag & drop del panel de orden (v=170)
Ian arrastraba la última fila al primer lugar, la soltaba y volvía sola.

**La zona de drop era cada FILA, no la lista.** Sin un `dragover` que llame a
`preventDefault()`, el navegador rechaza el drop y la fila vuelve a su sitio con
la animación de «acá no se puede». Todo lo que no fuera una fila era zona
muerta. Medido en la app con 3 picks y el panel abierto:

- **117 px de espacio vacío** debajo de la última fila — todo muerto;
- los 4 px de relleno de arriba y los huecos de 4 px entre filas — muertos;
- para insertar en la posición 0 había que acertarle a la **mitad de arriba de
  la primera fila: una franja de 17 px**. Eso es lo que Ian describía como
  «hay que hacerlo en dos pasos».

Ahora `dragover` / `drop` / `dragleave` viven en la **lista**, y el índice sale
de comparar el puntero con el CENTRO de cada fila. Comprobado con `dragover`
sintéticos: los seis puntos del panel —relleno de arriba, borde de la fila 0,
sus dos mitades, un hueco entre filas y el vacío del final— dan destino válido
(`defaultPrevented = true`) y el índice correcto.

⚠️ **El indicador de «va arriba de todo» caía fuera de la caja.** La línea verde
es un `::before` en `top: -3px` de la fila; sin relleno arriba, la primera fila
empieza justo en el borde del contenedor, así que los 3 px quedaban **enteros
por fuera** (medido: 0 de 3 px dentro; con `padding-top: 4px`, 3 de 3). Mientras
la lista no desborda Chrome los pinta igual, pegados al borde, pero en cuanto
hay más picks de los que entran el `overflow-y: auto` los clipea y el único
movimiento sin señal ninguna es justamente el que no andaba.

⚠️ **El drop nativo NO se puede disparar con un ratón sintético**: el navegador
solo arranca un arrastre real desde un gesto de usuario. Por eso la aritmética
se sacó a `util/reorder-drop.js` (`insercionPorPuntero`, `moverA`,
`indicadorPara`) y se verifica sin DOM: `tests/wthree-drop-index.test.mjs`, 22
asserts, con una pasada de fuerza bruta 5×6 que comprueba que la lista nunca
pierde ni duplica un elemento. Lo que queda en `wthree.js` es medir rectángulos.
Los ▲▼ siguen siendo la vía de respaldo y no se tocaron.

✅ **PROBADO POR IAN A MANO (2026-08-29): el arrastre anda bien.** Es la única
verificación que vale para esto —el drop nativo no se puede disparar desde acá—
así que queda cerrado. Si vuelve a fallar, lo primero es `tests/wthree-drop-index.test.mjs`
(la aritmética, sin DOM) y recién después los rectángulos de `wthree.js`.

## «Volver arriba» no animaba: `behavior: 'smooth'` y el movimiento reducido (v=170)
`ui/back-to-top.js` usaba `scrollTo({ top: 0, behavior: 'smooth' })` desde
v=141. **Chrome trata `prefers-reduced-motion: reduce` como una orden sobre el
scroll suave nativo y salta de golpe.** Ian tiene `enable-animations=false` en
GNOME, así que el camino sin animación era **siempre el suyo**.

Medido en la app el 2026-08-29: con `matchMedia('(prefers-reduced-motion:
reduce)').matches === true`, al llamar a `scrollTo({behavior:'smooth'})` desde
4000 px la **primera muestra, en t=0 ms, ya daba `scrollTop === 0`**. No hay
frames intermedios: es un salto.

Ahora el scroll se hace a mano con `requestAnimationFrame` (easeOutCubic,
420 ms) y quién anima lo decide **`animationsEnabled()`**, igual que las
animaciones de entrada de v=162: el media query no manda, porque el toggle de
tres estados del panel de paleta puede forzar por encima del sistema.
Verificadas las dos ramas en la app: con el toggle en «nunca» salta de una, y
con «siempre» —que es como lo tiene Ian— el scroll queda gobernado por frames.

Dos detalles que no son de adorno:
- **`evaluate()` sale temprano mientras hay animación en curso.** El botón se
  esconde al hacer clic, pero los `scroll` que dispara la propia animación
  volvían a encenderlo durante los 420 ms y lo apagaban al final. Con el salto
  de golpe ese parpadeo no existía porque no había frames intermedios.
- La rueda, el touch y el teclado **cancelan** la subida: si no, la animación le
  pelea el scroll al usuario hasta terminar.

## La vista activa SÍ se marcaba: lo que no se veía era el link (v=171)
`markActiveRoute()` funciona. Comprobadas **las 23 rutas una por una** en la app:
en todas queda exactamente un `[data-route].active` y es el correcto (los
`data-route` del `<aside>` y los `hash` de `HOME_SECTIONS` coinciden con las
rutas registradas — el desajuste de v=153 no volvió).

⚠️ **El problema era el scroll del menú.** `.sidebar-nav` tiene `overflow-y:
auto` y arranca siempre en `scrollTop: 0`. Medido con el menú abierto en
`#skips` (viewport 879): el `<nav>` mide **585 px de alto para 1076 px de
contenido**, y el link activo estaba en **y=1075, o sea 490 px por debajo del
final del menú**. Estaba marcado y era imposible verlo — y las vistas del final
de la lista (`#skips`, `#zeroplays`, `#versions`, `#sin-clasificar`) son
justamente las que Ian usa. En su pantalla, con 591 px de viewport, el nav es
todavía más corto y el problema es peor.

`mostrarActivoEnElMenu()` (router.js) mueve el `scrollTop` del `<nav>` para
dejar el activo centrado. ⚠️ **A mano y NO con `scrollIntoView()`**: ese
scrollea TODOS los ancestros scrolleables, incluido el documento, así que en una
vista larga te movería la lista de abajo del cursor por abrir el menú.
Verificado en las 20 rutas del `<aside>`: el activo queda dentro de la caja
visible del nav, que se mueve solo a 0, 271 o 491 según haga falta.

Y ya que se mira, se ve más: barra de 3 px (era 2), texto a 600 y el icono en
color de acento. El fondo sigue siendo el acento al 10 % de alpha.

## El crash al zapear de ruta era #skips (v=174, reproducido 2026-08-29)
«Cannot set properties of null (setting 'onclick')» zapeando rápido entre rutas
con los cachés fríos. Lo cazó la instrumentación de v=173 y lo nombró sola.

**La causa**: `analyze()` de `features/skips.js` espera a
`getBestAvailableLikes()`, que con el caché vacío se baja ~9.500 me gusta (185
requests, minutos). Al volver del `await` seguía adelante sin preguntar nada, y
`renderResults()` re-consultaba `#skips-content` — que en la ruta nueva ya no
existe.

⚠️ **El `teardown` que devuelve `render()` NO alcanza, y esto es lo importante**:
el router lo llama, pero **un `teardown` no puede interrumpir un `await` que ya
está en vuelo**. Sirve para soltar observers y timers, no para abortar trabajo
asíncrono. Hay que preguntar por la vigencia DESPUÉS de cada espera larga:
`generacionActual()` antes, `rutaVigente(gen)` después (los dos en `router.js`).

**Medido zapeando 40 veces con los cachés fríos**: 452 renders quedaron abiertos
después del cambio de ruta, en SEIS vistas — `#skips`, `#sin-clasificar`,
`#covers`, `#discover-artists`, `#wthree`, `#zeroplays`. El más viejo seguía
abierto **39 segundos** después de haber salido. Las livianas (`#versions`,
`#zombies`, `#listened`, `#dashboard`) no aparecen nunca. **Solo se arregló
`#skips`, que es la que crasheó**; las otras cinco tienen el mismo patrón y
todavía no la guarda.

Arreglado también, del mismo tipo: `track-card.js` ponía `previewBtn.onclick`
sin comprobar null, siendo la única de las tres vecinas sin guarda —
`routeteardown` cierra la pila de modales, así que una ficha abriéndose durante
un cambio de ruta se queda sin overlay.

**Cómo reproducirlo**: borrar IndexedDB y la Cache API (NO localStorage, ahí
están los tokens), recargar, zapear entre las seis vistas lentas con esperas de
40-300 ms, y después **parquear en `#home` y esperar** — el crash no es al
zapear, es cuando el render huérfano aterriza. Y ojo: **la extensión de Chrome
no captura `console.warn`**, hay que envolver `console.warn` en la página para
ver los avisos del router.

⚠️ **El `curl` del despliegue NO prueba que el navegador tenga la versión
nueva.** Mordió el 2026-08-29: `curl` devolvía `app.js?v=174` y la pestaña
seguía corriendo v=173, con los caches y la IndexedDB ya borrados.
⚠️ **La causa que se escribió entonces —«el service worker sirve `index.html` de
su propio cache»— estaba MAL** (corregido el 2026-09-29, v=257). El SW navega
red-primero, pero ese `fetch` pasa por la **caché HTTP del navegador**, y GitHub
Pages manda `cache-control: max-age=600` en `index.html`. Medido en Chrome contra
un servidor con esas cabeceras **y en producción**: tras un deploy, una
navegación normal muestra el index VIEJO con 0 peticiones al servidor
(`transferSize: 0`, `deliveryType: "cache"`), **con service worker o sin él**; F5
lo revalida. Para verificar de verdad en el navegador: recargar con **F5** o con
un query distinto (`index.html?frio=N`, URL nueva = otra clave de caché HTTP) y
leer `app.js?v=` desde dentro de la página. Desregistrar el SW y borrar la Cache
API **no hace falta para eso** (en v=257 un F5 sin desregistrar trajo la versión
nueva). **Confirmado en el deploy de v=258** (2026-09-29, pestaña de Ian):
navegación normal a los 17 s de publicar → v=257; otra pasados 10 min desde la
última descarga del index → v=258 sin F5 ni `?frio`, y el SW nuevo limpió solo la
Cache API vieja. O sea: **F5, `?frio=N` o esperar 10 min**; nada más. Lo que
nunca se toca es la IndexedDB. ⚠️ Y **Pages ignora el query**: `x.js?v=257`
devuelve el archivo ACTUAL, así que una pestaña vieja mezcla módulos nuevos con
viejos en vez de dar 404. El `curl` prueba que GitHub Pages publicó; no
prueba qué está ejecutando el cliente.

Aparte, desde v=257 el nombre de la caché del SW lleva la versión
(`fonoteca-sw-v<N>`, lo estampa `build.sh`) y su `activate` limpia las de los
despliegues anteriores: hasta v=256 valía siempre `fonoteca-sw-v1` y esa limpieza
no corrió nunca. Eso arregla la acumulación, **no** el `index.html` viejo de arriba.

**Tests y antes de pushear**: `npm test` corre las 39 suites de `tests/*.test.mjs`
(un proceso por suite, sale con 1 si alguna falla; `-- --orden=inverso|azar:N` y
`-- --paralelo` para cazar dependencias de orden) y `npm run prepush` comprueba,
sin modificar nada, sintaxis, tests, `docs/` al día, versiones parejas y que no
haya nada personal en el staging. **Desde v=316 la PUERTA 1 real de `calendario-dias` solo corre con
`FONOTECA_LEER_EXPORT=1`**: sin la variable, `npm test` no abre `my_spotify_data/` (ni lo mira); lo
vigila `tests/export-a-pedido.test.mjs`.

## `#covers` estuvo ROTA nueve versiones — `a.sources.has is not a function` (RESUELTO en v=176)
> ⚠️ **Corregido el 2026-08-30**: esta sección decía «PENDIENTE... sin
> arreglar, a la espera del OK de Ian». El fix está en el commit siguiente
> (`72914fc`, v=176, 80 minutos después del commit que escribió esta
> sección) — quedó desactualizada desde entonces. Verificado hoy contra
> `features/covers.js`: `sources` sigue siendo `Set` en todo el archivo, sin
> ninguna conversión a array.

Encontrado el 2026-08-29, roto **desde v=164** (nueve versiones, 27/08→29/08)
sin que nadie lo notara hasta el barrido de vistas. **No era intermitente: la
vista estaba muerta.** Comprobado entrando a `#covers` y dejándola renderizar
entera, sin zapear — pantalla de error, el mosaico no se pintaba nunca. Salía
por `guardRoute`, o sea que era un crash normal de la vista, no una escritura
tardía.

**Diagnóstico, con las dos rutas de construcción a la vista:**
- Los CUATRO productores tratan `sources` como `Set`: líneas 90 y 120
  (`new Set([...])`), 108 (`.add()`) y 155 (`for (const s of a.sources) prev.sources.add(s)`).
- El comentario del contrato, línea 58, decía literalmente «sources (Set)».
- Los DOS consumidores, 353 y 354, hacen `.has()` — o sea, quieren un `Set`.
- El ÚNICO sitio donde dejaba de serlo era la línea 165: `sources: [...a.sources]`.
- Esa línea existe por `years`, que en el mismo objeto **sí necesita** ser array:
  la línea 333 hace `flatMap(a => a.years)` y la 433 `a.years.some(...)`, y
  `.some()` no existe en `Set`. `sources` se había colado en la misma
  conversión.
- La lista **no se serializa nunca** (no pasa por IDB ni localStorage), así que
  no había ningún motivo para aplanarla a array.

**El arreglo: se sacó solo la conversión de `sources` en la línea 165**, se
dejó la de `years`. NO se tocaron 353/354: cambiarlas a `.includes()` habría
arreglado el síntoma dejando el contrato documentado mintiendo y a los cuatro
productores construyendo algo que nadie consume como tal.

`features/covers.js:165` construía el objeto con **`sources: [...a.sources]`**
—un array— y `covers.js:353-354` la consumían como **Set**
(`a.sources.has('wthree')`). Hoy las dos rutas coinciden: `sources` es `Set`
de punta a punta.

## Barrido de vistas vivas: `#debug` → «Barrer vistas» (v=178)
**Antes de cada deploy, correrlo.** Está en `#debug`, botón «Barrer vistas (N
rutas)». Entra a TODAS las rutas registradas, una por una, espera hasta 75 s por
cada una y comprueba que **pinta contenido** en `#main-content` — no el marcado
del menú, no que el módulo cargue. Deja la tabla en la misma vista y la guarda en
`localStorage['fonoteca_barrido_v1']`, así que volver a `#debug` muestra el
último barrido sin repetirlo (tarda minutos). Los estados son `PINTA`, `CRASH`,
`VACIA` y `COLGADA` (se pasó de los 75 s).

⚠️ **La lista sale de `rutasRegistradas()` (router.js), que devuelve las claves
del registro real.** No hay ningún array escrito a mano y ningún número que se
pueda quedar viejo: una ruta nueva entra al barrido por el solo hecho de
llamar a `registerRoute()`. Es exactamente lo que falló en v=171 — «las 23
rutas» ya eran 25, y las dos que faltaban en la cuenta eran `#new-releases` y
`#sin-clasificar`.

⚠️ **No se puede automatizar en headless ni meter en `tests/`**: haría falta el
token de Spotify de Ian, y sacarlo del navegador no es una opción. Por eso vive
dentro de la app, corriendo con la sesión real. Es un botón, no un test de CI.

⚠️ **Dejá la pestaña VISIBLE mientras corre.** Chrome clampea `setTimeout` en
pestañas ocultas, así que los sondeos de 500 ms se estiran: medido el 2026-08-30
en una pestaña de fondo, el tope de 75 s por vista tardó **119 s** en dispararse.
El resultado es correcto igual — solo tarda más y las vistas lentas pueden
marcarse `COLGADA` con menos margen del que parece.

**Probado de punta a punta el 2026-08-30 (v=178)**: 25 rutas, 24 `PINTA` + 1
`COLGADA` (`#sin-clasificar`, ver abajo), vuelve solo a `#debug` al terminar, y
al re-entrar muestra «24 de 25 pintan» sin repetir el barrido.

## Resultado del primer barrido (2026-08-30, v=177) — 25 rutas, no 23
Después de que `#covers` estuviera muerta nueve versiones, se comprobaron **las
25 rutas una por una, entrando y mirando que PINTEN**. Resultado completo en
`/home/ian/fonoteca/consumido/mediciones/BARRIDO-VISTAS-2026-08-30.txt`.

**24 pintan · 1 colgada · 0 rotas.** `#covers` era la única muerta.

Dos cosas que dejó el barrido:

**Son 25 rutas.** La cuenta de «las 23» de v=171 se quedó vieja: faltan
`#new-releases` y `#sin-clasificar`. Un barrido que se apoya en un número
escrito a mano deja fuera justo lo último que se añadió — el listado sale de
`registerRoute()` en `app.js`, no de la memoria.

**~~PENDIENTE~~ 🟩 CERRADO en v=406 (tanda 172): `#sin-clasificar` se colgaba para toda la sesión.** Eran DOS causas: la de abajo (un
pedido que nunca contesta deja el candado puesto) y otra que no pide ningún corte: salir a mitad y volver. La visita nueva salía por
`if (scanning) return` y la vieja terminaba sin pintar, porque su ruta ya no era la vigente. Lo que decía: con la familia
de endpoints de playlists en 429, la vista se queda con el spinner «Cruzando tus
likes con tus playlists…» **para siempre**: sin mensaje, sin error, sin toast, y
sin salida salvo recargar. Medido: **cero peticiones nuevas** en 15 s, y cero
peticiones **y cero logs** al salir y volver a la ruta — o sea que ni arranca.

La causa es el `if (scanning) return;` del principio de `load()`: el primer
`load()` se queda esperando una promesa que nunca se resuelve, nunca llega a su
`finally { scanning = false }`, y el lock queda puesto para el resto de la
sesión. Cada render posterior devuelve al instante y deja el spinner del render
nuevo. **No es una regresión de la vigencia de ruta de v=175**: esas guardas son
`return`, y un `return` ejecuta el `finally` y suelta el lock.

Comparar con `#listened` y `#wthree`, que en las MISMAS condiciones de 429
pintan una tarjeta de error: la vista renderiza y dice qué pasa. El arreglo
natural es un timeout en el cruce y soltar el lock pase lo que pase. ~~Sin hacer.~~ Hecho en v=406.

## El tope de `lazy-img` no puede blanquear lo que se está viendo (v=193/194)

Regresión de v=181, en producción hasta v=192: `#covers` con celdas Mini o Chico
dejaba la grilla vacía, las tapas titilaban y no terminaba de cargar nunca.

`podar()` (`ui/lazy-img.js`) soltaba la `<img>` más vieja de la LRU **sin mirar
dónde estaba**, y `unload()` la volvía a observar en el observer de carga. Si esa
`<img>` seguía dentro de la zona de carga —lo normal apenas entran más de
`maxLoaded` (250) tapas en una pantalla, que a 28 px son **cientos**— el observer
la reportaba intersectando en el frame siguiente, se recargaba, el tope se pasaba
otra vez y volvía a podar. **Bucle cerrado, un ciclo entero por frame, para
siempre.** Medido en producción con el filtro 2020-2023 (429 tapas), sin tocar
nada: **1.253 cargas y 1.253 descargas POR FRAME** en Mini, 5.639 sin filtro.

**La regla, y es de estructura, no de cuidado: lo que está a la vista no se
poda.** `enVista` sale del propio observer de carga, que desde v=193 **sigue
observando después de cargar** (antes se desobservaba ahí y se re-observaba en
`unload()` — esa vuelta ERA el bucle). Si con esa regla no se llega al tope, **el
tope no se honra** y queda anotado en `sobreCupo`. Quedarse por encima del cupo
cuesta memoria; blanquear lo que el usuario está mirando cuesta la vista entera,
y entre los dos gana el primero.

⚠️ **Y la métrica que lo tapó**: v=181 midió `firstBatchMs` —el primer lote
sincrónico— y dio 3,7 ms. Ese número **seguía dando 3,8 ms con la vista rota**,
porque termina de tomarse antes de que el bucle arranque. Para una vista que
pinta de a lotes y carga en diferido, un número de arranque no describe nada:
hay que contar **ciclos de carga/descarga con la geometría quieta**, que tiene
que ser 0. Es la misma familia que la regla del `curl`: medir la capa
equivocada da la misma cara que un resultado limpio.

Tests: `tests/lazy-img-poda.test.mjs` (26 asserts, sin navegador, con un doble de
`IntersectionObserver` que cuenta ciclos en vez de medir tiempo — **contra el
módulo viejo desborda la pila**, que es el bucle en su forma sincrónica).

### La celda pide la tapa de SU tamaño (`tapaParaCelda`, util/cover-size.js)
Como consecuencia de lo de arriba, en Mini pueden quedar 656 tapas cargadas a la
vez. A 300×300 eso son 339 MB de bitmap decodificado — el pozo de memoria que
documenta `ui/lazy-img.js`. `tapaParaCelda(url, ladoCss)` pide la variante de 64
cuando `lado × devicePixelRatio <= 64`, y la de 300 si no. Medido: 2,5 KB por
tapa en vez de 25 KB, y el renderer queda en **322 MB** con las 2.451 celdas en
el DOM y 943 tapas cargadas.

⚠️ **El cambio de tamaño NO repinta**: `setItems` destruye los nodos y los nuevos
nacen sin `src`, o sea mosaico gris mientras bajan las tapas del tamaño nuevo —
la misma grilla vacía por otro camino (pisado y corregido dentro de esta misma
tanda). Se usa `lazy.cambiarFuente(img, url)`, que asigna el `src` **directo**
sobre la `<img>` ya pintada: el navegador sigue mostrando la tapa vieja hasta que
decodifica la nueva.

⚠️ **Y el `onerror` de `#covers` reintenta con la original antes de sacar la
celda.** El prefijo de tamaño del CDN es una convención **no documentada**: sin
el reintento, un cambio del lado de Spotify borraría álbumes del mosaico en
silencio. Una tapa que no carga es un hueco, nunca un álbum menos.

## Las tres vistas que faltaban de la vigencia de ruta (v=195)

`recommendations.js`, `sync.js` y `rabbit-hole.js` eran las tres que nunca
pasaron por `util/vigencia-ruta.js` — la lista de sospechosos que dejó anotada
el cierre de la investigación del crash de `#covers`/`album-card`. Ian lo vio en
producción **en `#recs`**: «Algo falló por detrás: Cannot set properties of null
(setting 'innerHTML')».

**Reproducido antes de tocar nada**, con un arnés headless que carga los módulos
reales de `src/` con los `import` desviados a dobles por **import map** (queda en
`/home/ian/fonoteca/consumido/mediciones/REPRO-VIGENCIA-2026-09-03/`: `node serve.mjs` y
`google-chrome --headless=new --virtual-time-budget=40000 --dump-dom
http://127.0.0.1:5599/repro.html`). No necesita token ni extensión: el zapeo se
simula subiendo la generación de ruta y reemplazando `#main-content`, que es
exactamente lo que hace `handleRoute()`.

| escenario | v=194 | v=195 |
|---|---|---|
| `#recs` · clic en un artista y salir mientras busca sus top tracks | `Cannot set properties of null (setting 'innerHTML')` | limpio |
| `#recs` · salir mientras resuelve los temas en Spotify | `Cannot set properties of null (setting 'innerHTML')` | limpio |
| `#recs` · salir mientras baja los similares | silencioso (lo come el `catch`) | limpio |
| `#rabbit` · clic en un artista y salir mientras busca sus top tracks | `Cannot set properties of null (setting 'innerHTML')` | limpio |
| `#sync` · salir mientras baja los likes | `Cannot set properties of null (setting 'onclick')` | limpio |

Y tres controles **sin** zapear (las tres vistas resuelven y pintan su lista):
pasan igual antes y después, o sea que la guarda no toca el camino normal.

**Lo que rompía en `#recs` es la mitad que el cierre de la investigación había
dado por inofensiva**: escribir sobre un nodo *capturado* que quedó desconectado
no tira —y por eso `panel.innerHTML` pasa desapercibido—, pero
`document.getElementById('recs-tracks').innerHTML` **vuelve a preguntar por el
id** y en la ruta nueva devuelve `null`. `pickArtist()` lo hace en las dos
ramas, la del `try` y la del `catch`, así que la del `catch` tira **sin nadie
que la agarre**: llega al `unhandledrejection` y de ahí al banner.

⚠️ **En `#sync` los tres crashes estaban TAPADOS por el `catch` de `analyze()`**,
que los convertía en un toast rojo con el mensaje del navegador —
«Cannot set properties of null (setting 'onclick')» como si fuera un error de
Spotify, y encima pintado sobre la ruta a la que te acabás de ir. Un `catch`
ancho no arregla una escritura tardía: la disfraza de error de dominio. Misma
familia que el `catch` de `resolveAlbumId` de v=154.

⚠️ **Y la trampa de este cambio**: `renderRecommendations` y `renderArtistGrid`
pasaron a recibir `ruta` con `= vigilarRuta()` por defecto (el idiom de
`showSetup`/`loadAndRender` en `wthree.js`), y las dos estaban enchufadas
**directo** como `onclick` — o sea que el primer argumento habría sido el
`Event` y `ruta.vigente` no existe. Van envueltas en una flecha. Si le ponés el
parámetro `ruta` a una función, mirá quién la usa de handler.

Los bucles cortan entre ítems, como `scanArtists()` de `#discover-artists`: las
30 búsquedas en Spotify de `#recs` (120 ms entre cada una), su barrido de
similares (150 ms), las 20 de `#rabbit` y los 8 artistas de `computeRelatedTags`
(200 ms). En `#sync`, en cambio, **la escritura en Spotify se termina igual** y
el toast la anuncia — lo único que se saltea es pintar el resumen.

## El router también pregunta por la vigencia (v=309)

`handleRoute()` (`router.js`) hacía `currentCleanup = await guardRoute(main, handler)` y
después la segunda pasada de `markActiveRoute(hash)` **sin preguntar si la ruta seguía
vigente**. La regla de v=174 («un teardown no interrumpe un `await`: preguntá por la vigencia
después») valía para las vistas y se le había escapado al propio router. Dos consecuencias,
las dos con una vista lenta de la que salís a mitad de la carga:

1. **La marca tardía — VISTA FALLAR y ARREGLADA.** Cuando el render viejo terminaba, la segunda
   pasada le ponía `active` a la tarjeta y al link de la ruta que ya habías dejado, y se lo
   sacaba a la que estabas mirando. La midió el banco `puertas` (tanda 56: 1 marca tardía; en
   la 57, `[data-route].active` = `puertas` dos veces estando en `#home`). Arreglo: **la segunda
   pasada solo si `rutaVigente(gen)`**. Vive en `handleRoute()` y en ningún otro lado (ni en
   `markActiveRoute`, ni en las vistas, ni con un `:not()`): es el único sitio que sabe qué
   generación terminó. Con la ruta vigente, todo igual que antes (Home sigue marcando su
   tarjeta: `tests/inicio-censo.test.mjs`, sin tocar).
2. **El teardown pisado — ARREGLADO en v=324 (tanda 71).** Con A lenta y B rápida: B dejaba
   `currentCleanup = teardownB`; A terminaba tarde y lo pisaba con `teardownA` (o con `null`). Al
   salir de B corría el de A y **el de B no corría nunca** (sus observers, timers, el aborto del
   escaneo de `#mapa`, el `releaseReveal`… quedaban vivos). Lo reprodujo la 57 en Node
   (`fonoteca-migracion/router-vigencia-repro-2026-10-15.mjs`). Arreglo, en `handleRoute()` y
   en ningún otro lado: después del `await guardRoute(…)`, **si `rutaVigente(gen)`, todo como
   antes** (`currentCleanup = lo que devolvió`); **si no, `currentCleanup` no se toca** y el
   teardown que devolvió la ruta vieja **se corre ahí mismo**, en un `try/catch` con el mismo
   `console.warn('[router] teardown:', e)`, **salvo que la vieja tenga el MISMO hash que la
   actual** (A → B → A, y el A viejo terminó tarde): ahí no se corre. 🔴 **El porqué del mismo
   hash**: hay teardowns de MÓDULO, no de cada render (`discover-artists.js`, `new-releases.js`,
   `skips.js`, `zero-plays.js`, `sin-clasificar.js` sueltan `list`/`lazyCovers`, que son
   variables del archivo): correr el del A viejo destruiría la lista del A nuevo, y el A nuevo ya
   lo llama al empezar su `render()`. Lo que se pierde es el teardown de un render viejo de cierre
   PROPIO de la misma ruta; hoy ninguno llega a devolverlo (las cinco async con cierre propio
   —`#mapa`, `#generos`, `#mapa-artistas`, `#covers`, `#mosaico`— no tienen un `await` entre su
   última guarda de vigencia y el `return`). La tabla de las 32 rutas (quién devuelve teardown, de
   qué es y si su `render()` lo llama al empezar) está en `fonoteca-migracion/PENDIENTES.md`
   (tanda 71). ⚠️ `#dashboard` tiene teardown de módulo y su `render()` no lo llama al empezar,
   pero es SINCRÓNICO: nunca termina tarde. Si algún día pasa a `async`, mirar esto.

Guarda de la 1: el banco `tests/banco/puertas.html` (PUERTA 6) exige 0 marcas tardías del router
y que lo único activo en el documento sea la ruta nueva; visto ponerse rojo sacándole la
condición a la segunda pasada.

Guardas de la 2 (v=324): `tests/router-teardown.test.mjs` (el `router.js` real en Node con rutas
INVENTADAS: A lenta → B → A termina → C; A → B → A2 con el viejo terminando durante A2 y después
de A2; la vieja sin teardown; la vieja con un teardown que tira; y la conservación. Rojo contra
v=323 en 7 asserts) y el banco `tests/banco/router-teardown.html` (en `prepush`, el vigésimo
tercero: la app ENTERA, `#puertas` con su `/me` retenida, `#mapa` buscando con una petición en
vuelo, `#home`: la petición en vuelo se aborta y el candado de la búsqueda queda libre — contra
v=323, 0 abortadas y el candado tomado —; y A → B → A con `#discover-artists`, de conservación,
visto fallar con una copia que corre también el del mismo hash). ⚠️ **«0 peticiones a MusicBrainz
después de salir» NO distingue el arreglo**: el bucle de `#mapa` ya pregunta por la vigencia antes
de cada petición; lo que el teardown perdido dejaba vivo era la petición EN VUELO y el candado.

🔁 **El banco, rehecho en v=345 (tanda 99).** Con la promesa en vuelo de `getCurrentUserId()` (v=345, ver «LA
CONVENCIÓN DEL `/me`»), retener la `/me` de `#puertas` trababa también a `#mapa`: su `render()` espera el uid
(`loadArtistTracks()` → `loadOne()` → `getCurrentUserId()`) ANTES de pintar, así que no aparecía ni el botón «Buscar
países» y el banco quedaba «ausente» en el paso 2 (la tanda 98 paró por eso). Ahora **la `/me` se contesta siempre** y
lo retenido es algo que solo espera la ruta vieja, DESPUÉS del uid: en la escena del mapa, la PRIMERA carga de
`history-artist-tracks.json` (el caso la contesta con el historial INVENTADO de `mapa-datos.mjs`, que ya no se siembra
en IndexedDB; `loadOne()` no comparte esa petición entre rutas —el `memCache` se llena al terminar—, así que `#mapa`
pide la suya y pinta); en la de `#discover-artists`, la primera `GET /playlists/{W-Three}?fields=snapshot_id` de
`buildAlbumHeardIndex()`, con una W-Three INVENTADA y vacía (`getAllPlaylistItems()` tampoco comparte). Cualquier otro
`/data/*` se contesta 404 y la madre exige 0: la primera versión dejaba pasar el JSON REAL del repo porque `loadOne()`
pide con un objeto `URL`, no con un texto. **Lo que prueba no cambió, y se volvió a ver**: contra el `router.js` sin el
arreglo de v=324 y con la promesa en vuelo puesta, 3 de 3 rojos con «abortadas: 0 de 1 en vuelo · candado TOMADO a los 30006 ms» (el mismo texto las tres); con el de hoy, 10 de 10 verdes, 41.523-42.048 ms de reloj virtual (el presupuesto del banco sigue en 120 s). `/me` = 2 en la carga (el del arranque y el de la vista).
⚠️ ~~**No arreglado, solo anotado**: si la ruta vieja TIRA después de que te fuiste, `guardRoute()`
le pinta la pantalla de error a `main`, encima de la vista vigente~~ → arreglado en v=325 (el punto 3).

3. **La pantalla de error de una ruta vieja ya no tapa la vigente — ARREGLADO en v=325 (tanda 72).**
   `guardRoute()` pinta en `container`, que es `#main-content`: el MISMO para todas las rutas. Con A
   lenta que TIRA después de que te fuiste a B, su `catch` le pintaba a B la pantalla de error de A
   (y con A terminando sin pintar mientras `main` tenía el esqueleto de B, «Esta página quedó
   vacía»). Arreglo: `guardRoute(container, handler, { vigente })`, y `handleRoute()` le pasa
   `{ vigente: () => rutaVigente(gen) }` (nada más cambió en el router). **Con la ruta NO vigente no
   se pinta nada** en `container`; el error va crudo a
   `console.warn('[crash-guard] la ruta vieja falló después de que saliste:', err)` y se devuelve lo
   de siempre: `null` si tiró, el cleanup si no (incluso si `main` quedó «en blanco»: el router de
   v=324 decide qué hacer con él). **Sin el tercer argumento, o con la ruta vigente, todo igual que
   antes.** `alFallar()`, `installCrashGuard()`, el banner y `pantallaDeError()` no se tocaron.
   La ruta REAL del banco es **`#records`**: hasta v=328 su `render()` esperaba `loadRecords()` (→
   `GET /me`) y después hacía `getElementById('records-content')` sin guarda de vigencia, así que si
   te ibas tiraba «Cannot set properties of null» (con la `/me` caída **o contestada bien**: no le
   hacía falta un fallo de red). Era un defecto de la vista (el arreglo de v=325 es del contenedor).
   🟩 **Arreglado en v=329 (tanda 75), en `#records` y en `#byartist`**: ver «`#records` y `#byartist`
   preguntan por la vigencia (v=329)», abajo. La tanda 72 leyó los 19 `render` async: solo `#records` y
   `#byartist` podían tirar después de un `await` (desde v=329, ninguno), y **ninguno de los 32 hace un `await` antes
   de escribir en `container`**, así que el segundo camino («quedó vacía» sobre la vigente) no se da
   con las rutas de hoy: lo cubre solo el test de Node. Guardas: `tests/guard-ruta-vieja.test.mjs`
   (el `router.js` y el `crash-guard.js` reales con rutas INVENTADAS; rojo contra v=324 en 9
   asserts) y el banco `tests/banco/guard-ruta-vieja.html` (en `prepush`, el vigésimo cuarto:
   `#records` con su `/me` retenida → `#home` → la `/me` se suelta con 500 y, aparte, bien; a los
   2 s `#main-content` sigue con `.home-grid` y sin `.crash-screen`. Contra v=324, la tarjeta «Se
   rompió algo al cargar esta página» / «Cannot set properties of null (setting 'innerHTML')»
   encima de `#home`. Y de conservación, `#records` con la `/me` caída sin salir: pinta lo suyo).
   ⚠️ La conservación «una ruta VIGENTE que tira → pantalla de error» no tiene caso real: ninguna de
   las 32 tira hoy estando vigente. La cubre el test de Node.

Ninguna de las tres cambia una petición: la tabla de costos no se toca.

### `#records` y `#byartist` preguntan por la vigencia (v=329)

La tanda 75, al tercer aviso. Las dos vistas hacían `document.getElementById(…)` después de un `await` sin preguntar si la
ruta seguía vigente: si salías mientras cargaban, `null.innerHTML` y la vista TIRABA (desde v=325 sin taparle la pantalla a
la ruta nueva, pero tiraba: el `console.warn('[crash-guard] la ruta vieja falló después de que saliste:', …)`). Arreglo, el
patrón de v=195: `const ruta = vigilarRuta()` al empezar `render()` y `if (!ruta.vigente()) return;` después de cada
`await` y antes de tocar el DOM. Los `await`, uno por uno:

- `records.js`: `loadRecords()` (después, `getElementById('records-content')`) e `isOwner()` de la rama sin récords (hasta
  v=328 iba DENTRO de la asignación `content.innerHTML = (await isOwner()) ? …`: si salías durante esa espera, pintaba
  en el nodo viejo; ahora se espera aparte y se pregunta).
- `by-artist.js`: `getBestAvailableLikes()` en `render()` (después, `renderStart()` o `build()`, los dos con
  `getElementById`) y `getAllLikedTracks()` en `loadLikes()`. ⚠️ `loadLikes` va enchufada directo como `onclick` del
  botón «Cargar likes»: la ruta se toma DENTRO de `loadLikes`, al hacer clic, y no por parámetro (el primer argumento
  sería el `Event`: la trampa de v=195). Si saliste a mitad de la descarga, lo bajado se guarda igual
  (`getAllLikedTracks`), el overlay se cierra (`prog.done()` / `hideProgress()`, que son globales) y la vista no escribe.
  Hasta v=328 ese camino no tiraba: `build()` tiraba y el `catch` de `loadLikes` se lo comía y escribía «Cannot set
  properties of null…» en el nodo viejo, desenganchado (la familia de `#sync` en v=195).
- **No se tocan** los `await` de `createPlaylistFromSelection()` (`promptPlaylistName`, `createPlaylist`,
  `addTracksToPlaylist`): después escriben en globales (overlay, toast) y en `renderGrid()`/`updateActionBar()`, que ya
  preguntan `if (!holder …) return`. La escritura en Spotify se termina igual y el toast la anuncia (la regla de `#sync`).

Ningún `catch` nuevo: si algo tira por otra razón con la ruta vigente, sigue llegando a `guardRoute`. 0 peticiones nuevas.

Guardas: `tests/vigencia-records-byartist.test.mjs` (los `records.js` y `by-artist.js` REALES en Node con los `import`
desviados a un doble, `tests/dobles/loader-vigencia-vistas.mjs` + `vigencia-vistas-doble.mjs`; las esperas se resuelven
DESPUÉS de subir la generación y reemplazar `#main-content`; datos inventados. Rojo contra v=328 en 7 asserts: cuatro
«Cannot set properties of null (setting 'innerHTML')» y tres escrituras en el nodo viejo) y el banco `guard-ruta-vieja`:
las puertas de A y B se dieron vuelta (hasta v=328 afirmaban que el aviso traía el error crudo de `#records`; ahora, **0**
avisos de ruta vieja, el render terminó sin tirar y 0 errores en la página) y dos casos nuevos, **D** `salir-byartist`
(60.000 me gusta INVENTADOS sembrados en IndexedDB con `?likes=`, para que la lectura tarde; se sale mientras lee) y **E**
`quedarse-byartist` (conservación: pinta sus 400 tarjetas). Como la vista ya no tira, el banco sabe que la vieja terminó
por un **espía** (`tests/banco/guard-ruta-vieja-espia.mjs`): el caso pone un import map que desvía
`/js/features/records.js` y `/js/features/by-artist.js` al espía, que importa el módulo REAL (el scope `/banco/` lo deja
pasar) y envuelve solo su `render` (anota fin y error, y re-tira el mismo error). Contra v=328, A, B y D rojas en 10 de 10
corridas (D con la lectura todavía en curso al salir en las 10); con v=329, 10 de 10 verdes, 43.382-44.275 ms de reloj
virtual (el presupuesto del banco sigue en 90 s).

🔁 **El «ausente» de D (tanda 100, v=345).** D cambiaba a `#byartist`, esperaba ver el spinner con la lectura de los 60.000
me gusta en curso y recién ahí salía: apostaba a que la lectura TARDARA. Dura pocas vueltas de `esperarReal` y a veces menos
de una: el render terminaba antes de que la madre viera el spinner, esa espera (`guard-ruta-vieja.html`, la del spinner) no se
cumplía nunca y Chrome cortaba a los 90 s sin `data-banco` («ausente»). Lo midió una sonda que escribe en el `<pre>` la espera
en curso: 3 de 60 rojas, las tres ahí, con el espía diciendo que el render ya había terminado sin tirar. **No era un `await`
de IndexedDB sin anclar** (la madre está siempre dentro de un `esperarReal`) ni la siembra (`anclar`, < 80 vueltas en las 60).
Arreglo, solo en el banco: el import map del caso desvía también `/js/idb.js` a `tests/banco/guard-ruta-vieja-idb.mjs`, que
re-exporta el real y **retiene** la próxima `idbGetCachedRaw('all_liked_tracks')` del render de `#byartist` hasta que `#home`
pintó (como la `/me` de A y B); la espera del spinner también termina si el render terminó, así que si vuelve a pasar es un
`error` con su texto, no un «ausente». Tasa: antes 1 de 10 (la 99) y 1 de 20 (la 100), siempre «ausente» en D; después, 20 de 20
verdes, 43.165-44.322 ms de reloj (puede fallar hasta 3 de cada 20: la regla del tres; el presupuesto sigue en 90 s). Contra
`by-artist.js` sin los `if (!ruta.vigente()) return;`, 3 de 3 rojos por la puerta de D («Cannot set properties of null»).

## 📏 La cuota a la vista (v=310)

El pie del menú (`.sidebar-footer`, al final, debajo de «Cerrar sesión») enseña siempre, en todas las
rutas, dos renglones: lo gastado en ESTA pestaña de las dos cuotas de Spotify que la app ya choca.

- **Qué cuenta** (`util/cuota.js`, puro; `ui/cuota-pie.js` pinta): por cuota (`busqueda` = `/search`,
  `discografia` = `/artists/{id}/albums`), las peticiones que salieron a la red y volvieron con una
  respuesta (**un 429 también cuenta**: salió), los 429 con la hora del último, la pausa que puso `api.js`
  y, aparte, los pedidos que la pausa **cortó antes de salir** («cortada por la pausa»: no gastaron cuota,
  y por eso no suman a «peticiones»).
- **De dónde**: un solo punto, `spotifyFetch` (`cuotaDeEndpoint(endpoint)` decide la cuota), más la
  cortada de la guarda de `/search`, la cortada del nativo en `getArtistAlbumsConFuente` y las dos pausas.
  **No lee de `artistAlbumsDiag`** ni lo toca: el diag cuenta solo los 200 (`nativoRequests`) y su
  `esperas429` no ve los 429 del nativo (ver el bullet de `/artists/{id}/albums`); contar en
  `spotifyFetch` da la misma regla a las dos cuotas. El respaldo por `/search` de una discografía cuenta
  en **búsqueda**, que es la cuota que gasta. Contar no cambia ninguna espera, pausa, reintento ni ritmo,
  y no pide nada: la tabla de costos no se toca.
- **Por pestaña y por carga, a propósito** (como el diag): nace en cero en cada carga y se guarda en
  `sessionStorage.fonoteca_cuota_v1`. No alimenta nada de vuelta (la pausa sigue en memoria de `api.js`).
  La cuota es de la CUENTA: el `title` lo dice.
- 🔴 **El tope medido va en el `title`, nunca en el renglón** («Spotify cortó la búsqueda tras unas 700
  peticiones el 18/09/2026 …; es un número medido una vez, no un límite publicado»). «37 de 700» sería
  mentir con formato de dato. Lo vigila `tests/cuota.test.mjs` (lectura del cuerpo de `textoRenglon`).
- Se repinta con el evento `cuotachange` (sobre `window`), sin intervalo; el «hace N min» del último 429
  lleva UN `setInterval` de 60 s, solo mientras haya un 429. Contenedor `role="status"` +
  `aria-live="off"`; 12 px en `--color-text-secondary` (nunca el muted). Números con
  `toLocaleString('es-ES')` (12.345; las de cuatro cifras van sin separador: 1234).

**El alto del pie** (SEMBRADO, `fonoteca-migracion/driver-capturas-cuota-2026-10-16.mjs`, menú abierto,
en `#home`). El pie vive DENTRO del `<nav>` que scrollea (v=220), como último bloque: crecer alarga el
contenido del nav, no achica su caja, y **no se pierde ningún link** visible.

| | `.sidebar-footer` | bloque de la cuota | `<nav>` caja / contenido | links enteros sin scroll (de 27) |
|---|---|---|---|---|
| 1366×768, antes | 221 | — | 695 / 1.487 | 14 |
| 1366×768, sin peticiones | 302,2 | 69,2 | 695 / 1.568 | 14 |
| 1366×768, con un 429 en pausa | 319 | 86 | 695 / 1.585 | 14 |
| 390×844, antes | 221 | — | 771 / 1.487 | 16 |
| 390×844, sin peticiones | 302,2 | 69,2 | 771 / 1.568 | 16 |
| 390×844, con un 429 en pausa | 319 | 86 | 771 / 1.585 | 16 |

⚠️ El pie no entra sin scrollear el menú en ninguno de los dos, ni antes ni ahora: hay que bajar hasta el
final del menú para verlo. Guardas: `tests/cuota.test.mjs` (Node) y el banco `tests/banco/cuota.html` (en
`prepush`, el decimosexto), que vio el pie vacío contra v=309.

## 🎤 Letras (v=311)

La ficha de canción (`features/track-card.js`, la abren diez vistas) tiene un botón **«Letra»** en la fila de
«▶ Preview» y «Abrir en Spotify ↗». Al tocarlo le pide a **lrclib.net** la letra de ESE tema, la guarda y la
enseña en un bloque plegable debajo de la cabecera. Tres archivos:

| archivo | qué | probado en |
|---|---|---|
| `util/letras.js` | PURO (sin red, reloj, IndexedDB ni DOM): la URL, la clase de la respuesta, la verificación de nombres, las marcas de tiempo fuera, el aviso de duración, el registro que se guarda y el copy | `tests/letras.test.mjs` |
| `ui/letra-ficha.js` | la red, la caché y el bloque (`botonLetraHtml`, `bloqueLetraHtml`, `conectarLetra`); la ficha solo los llama | `tests/banco/letras.html` (en `prepush`, el decimoséptimo) |
| `main.css` | `.tc-letra`, `.tc-letra-texto`, `.tc-letra-aviso`, `.tc-letra-estado`, `.tc-letra-fuente`: clases propias, no reusa ninguna de otro módulo (v=219) | el banco (sección M) |

- 🔴 **Abrir la ficha NO le pide nada a lrclib** (la regla de v=261 aplicada a un tercero). Se pide al tocar
  «Letra», de a un tema. Nunca en lote, ni de fondo, ni «para precargar».
- **Una sola consulta**: `GET https://lrclib.net/api/get?artist_name=<artista principal>&track_name=<nombre tal cual>`.
  **Sin `album_name` ni `duration`**: es la consulta que midió la tanda 58, y con `duration` el servidor exige
  ±2 s, así que una diferencia mayor entre Spotify y lrclib daría 404 donde hoy hay letra (no medido; no se
  arriesga). **Ninguna cabecera propia** en el `fetch` (una no simple provoca una `OPTIONS` previa) y ningún
  token. CORS abierto (`access-control-allow-origin: *`) y `access-control-expose-headers: retry-after`
  (curl de la tanda 58): el `retry-after` se puede leer.
- **Lo que dice el servidor** (leído el 16/10/2026 en `github.com/tranxuanthang/lrclib`, rama `main`; la
  documentación es una SPA sin texto):
  - `server/src/routes/get_lyrics_by_metadata.rs`: `track_name` y `artist_name` obligatorios (no vacíos),
    `album_name` opcional, `duration` opcional y entre 1 y 3600. La respuesta trae `id`, `name`, `trackName`,
    `artistName`, `albumName`, `duration`, `instrumental`, `hasWordSync`, `plainLyrics`, `syncedLyrics` y
    `lyricsfile`. El error de carga es `OverloadedError` (`acquire_load_permit()`: el servidor se quedó sin
    permisos de carga): **es carga del servidor en ese momento, no un límite por cliente**. Que se convierta
    en un 503 con `retry-after: 1` está en `errors.rs`, que no se leyó: lo midió la tanda 58. Y el servidor
    **cachea también los 404** (`get_metadata_cache`, con un test `cached_miss_avoids_db_on_retry`): «Buscar
    de nuevo» enseguida puede devolver el mismo 404 de su caché.
  - `server/src/repositories/track_repository.rs`, `get_track_by_metadata`: `tracks.name_lower = ?` y
    `tracks.artist_name_lower = ?` (**igualdad**, en minúsculas); con `duration`, `tracks.duration >= dur - 2.0`
    y `<= dur + 2.0`; `ORDER BY tracks.id LIMIT 1` (el comentario dice «Prefer tracks with synced lyrics»,
    pero ordena por id: si hay varios con el mismo nombre, gana el más viejo).
- **La verificación, después de la respuesta**: el `trackName` que vuelve tiene que pasar `titleMatches` y el
  `artistName` `artistMatches` (cualquiera de los artistas de la ficha), **importadas** de `util/track-match.js`
  (la regla escrita dos veces diverge, v=219). Antes de `titleMatches` va una igualdad cruda (minúsculas,
  espacios colapsados): `normText` deja vacío un título en japonés y `titleMatches` diría que no a un título
  idéntico; la igualdad es la misma comparación que hace el servidor, más estricta que la de bigramas. Si no
  pasa, es «no hay letra» y **no se muestra** (un falso positivo es silencioso).
- **La duración avisa, no filtra**: si el tema es un me gusta, su `duration_ms` sale del caché de me gusta
  (`getBestAvailableLikes()`, 0 peticiones, como `irAlAlbum`). Más de **2 s** de diferencia (el margen del
  servidor) → la letra se muestra con «Puede ser de otra versión: esta dura 3:20 y la tuya 3:23.» encima. 2 s
  justos, sin aviso. Sin duración propia, sin aviso.
- 🔴 **No se sincroniza nada con la reproducción**: la app no sabe en qué segundo va Spotify (no pide permisos
  de reproducción) y el preview de 30 s es de iTunes o Deezer, que arranca en otro punto. Se muestra
  `plainLyrics`; si solo viene `syncedLyrics`, la misma sin las marcas (`[mm:ss]`, `[mm:ss.xx]`, una o varias al
  principio del renglón). Con `instrumental: true`, «Es instrumental.». Debajo, «Letra de lrclib.net» en el
  secundario.
- **La caché**: IndexedDB, `letras_v1_<trackId>` (**sin uid**: es dato público, como `mapa_area_v1_`), sin
  caducidad. Guarda **lo que contestó lrclib, recortado** (`id`, `trackName`, `artistName`, `duration`,
  `instrumental`, el texto que se muestra y la fecha) o `{ noHay: true, fecha }` para un 404; la decisión (qué
  mostrar, el aviso) se recalcula al pintar. Un 200 de otro artista también se guarda (es lo que contestó) y al
  pintar sigue siendo «no hay». Segunda apertura del mismo tema: **0 peticiones**. **«Limpiar caché» la BORRA**
  (no está en `CONSERVAR_PREFIJOS`: es re-pedible, una por tema) y `LO_QUE_SE_CONSERVA` no cambió. El cambio
  de usuario no la toca (no es de nadie).
- **Los errores, sin silencio y sin guardarlos**:
  - **404** → «lrclib no tiene la letra de este tema.», guardado como «no hay», con «Buscar de nuevo» (pide
    otra vez y pisa lo guardado).
  - **503** → **un** reintento automático, esperando `retry-after` (1 s si no viene o no se lee; tope 10 s). Si
    vuelve a fallar: «lrclib no contesta ahora. Prueba otra vez en un rato.» con «Reintentar». **Nada guardado.**
    Si la ficha se cerró durante la espera, el reintento no se pide.
  - **Corte de red, 429, otro 5xx, un 200 que no es JSON** → el mismo mensaje y «Reintentar», sin reintento
    automático y sin guardar nada.
  - El `try` de la red envuelve SOLO el `fetch`. El de afuera (caché, decisión, DOM) manda el error crudo a
    `console.warn` y el bloque dice «No se pudo enseñar la letra: algo falló en la app…», **nunca «no hay
    letra»** (v=154).
- **La ficha cerrada con la respuesta en vuelo**: después de cada `await` se pregunta si el bloque sigue en el
  documento (un teardown no corta un `await`, v=174): no se escribe en el DOM, y lo que llegó **sí** se guarda
  si es un éxito o un 404.
- ⚠️ **`.modal p` (0,1,1) le gana a una clase suelta** (0,1,0): los textos del bloque van con `.tc-letra`
  delante, si no salían a 14 px y con 20 px de margen de abajo (la familia de v=153).
- La fila de botones de la cabecera ganó `flex-wrap: wrap`: a 390 px, sin él, «▶ Preview» y «Abrir en
  Spotify ↗» ya desbordaban su columna (83 px de caja para 163 de contenido, medido en el banco); con el tercer
  botón se apilaban y la cabecera pasaba de 171,5 a 247,5 px de alto. A 1366 no cambia (78,5). **Desde v=312 la
  cabecera a 390 se reacomoda** (ver «La cabecera a 390 px y el dueño (v=312)», abajo).

**El modal, medido** (SEMBRADO: el banco `letras`, sección M, con quien NO es el dueño —el cuerpo es un
párrafo— y una letra inventada de 60 renglones; `.modal` tiene `max-height: 80vh` y, desde v=322, a 600 px o menos
`92vh`: hasta v=321 la regla del móvil iba antes en la hoja y perdía):

| | modal cerrado | con la letra abierta | caja / contenido de la letra | ¿el modal scrollea? |
|---|---|---|---|---|
| 1366×768 | 189,5 | 571,5 (tope 614,4) | 292 / 1.255 | no: entra |
| 390×844 | 230 | 507,1 (tope **776,5**) | 169 / 1.255 | no: entra |

⚠️ La fila de 390 se re-midió en la tanda 68 (v=322, el banco `letras`, sección M). Hasta v=321 decía «354 · 631,1 (tope
675,2)»: el 354 y el 631,1 eran de v=311 (la cabecera de v=312 ya los había bajado a 230 y 507,1, y nadie actualizó esta
tabla); el tope pasa de 675,2 a 776,5 porque el `max-height: 92vh` del celular ya no lo pisa la regla general `.modal`.

El alto máximo de la letra es `min(300px, 38vh)` y, por debajo de 520 px, `min(170px, 20vh)` (la primera
versión, `min(300px, 36vh)` en los dos y con el margen de `.modal p` todavía encima, a 390 scrolleaba: 842 de
contenido en 673).

### La cabecera a 390 px y el dueño (v=312)

**Medido con el dueño** (tanda 60; SEMBRADO: `letras-caso.html?uid=owner` siembra en las claves del dueño un
historial INVENTADO, `historialDuenio()` de `letras-datos.mjs`, y un `Chart` de mentira que llena la caja de 200 px:
Chart.js viene de jsDelivr y el banco no sale a la red). Sin stats.fm (el banco no tiene usuario de stats.fm): con
él, el cuerpo del dueño suma el renglón de «Stats.fm hoy» (~45 px) debajo de la curva. Alto del modal · si scrollea
(`scrollHeight`/`clientHeight`) · cabecera · renglones de la fila de botones · artista (`scrollWidth`/`clientWidth`)
· la caja de la letra (del aviso a «Letra de lrclib.net») dentro del área visible del modal, con su scroll en 0:

| v=311 (antes) | cerrada | con la letra abierta | cabecera | botones | artista | caja de la letra |
|---|---|---|---|---|---|---|
| no dueño 1366×768 | 189,5 | 571,5 (tope 614,4), entra | 78,5 | 1 | entero 340/340 | 133,5 → 475,5 de 570 |
| no dueño 390×844 | 354 | 631,1 (tope 675,2), entra | 247,5 | **3** | **cortado** 114/83 | 290,5 → 527,6 de 629 |
| dueño 1366×768 | 443,5 | 614,4, **scrollea** 824/612 | 78,5 | 1 | entero 330/330 | 133,5 → 475,5 de 612 |
| dueño 390×844 | 675,2, **scrollea** 715/673 | 675,2, **scrollea** 992/673 | **286** | **3** | **cortado** 114/73 | 329 → 566,1 de 673 |

| v=312 (después) | cerrada | con la letra abierta | cabecera | botones | artista | caja de la letra |
|---|---|---|---|---|---|---|
| no dueño 1366×768 | 189,5 | 571,5, entra | 78,5 | 1 | entero 340/340 | 133,5 → 475,5 de 570 |
| no dueño 390×844 | 230 | 507,1, entra | **123,5** | 1 | entero 247/247 | 166,5 → 403,6 de 505 |
| dueño 1366×768 | 443,5 | 614,4, scrollea 824/612 | 78,5 | 1 | entero 330/330 | 133,5 → 475,5 de 612 |
| dueño 390×844 | 554,5, entra | **776,5**, scrollea 890/**774** | **184** (123,5 cerrada) | 2 | entero 237/237 | 227 → 464,1 de **774** |

⚠️ Las dos filas de 390 de esta tabla se re-midieron en la tanda 68 (v=322, banco `letras`, sección M). Cambió solo la del
dueño con la letra abierta: hasta v=321 decía «675,2, scrollea 890/673 … de 673». El modal llega ahora a su tope de 776,5
(92vh de 844) en vez de 675,2 (80vh) porque el `max-height: 92vh` del celular ya no lo pisa la regla general `.modal`; el
contenido (890) no cambió, así que sigue scrolleando, con 101 px más de caja. La del no dueño no cambió (507,1 entra con los
dos topes). La tabla de v=311 (antes), de arriba, es historia y no se tocó.

- **La caja de la letra entera ya quedaba a la vista al abrirla, en los cuatro casos** (va justo debajo de la
  cabecera y las stats van después): el alto de `.tc-letra-texto` no se tocó.
- 🔴 **Con el dueño el modal SCROLLEA con la letra abierta**, a 1366 y a 390: la curva y las stats quedan debajo.
  **Se acepta, a propósito** (no se achica la curva, no se pliegan las stats, no se mueve la letra); anotado en
  `PENDIENTES.md` con los números.
- **La cabecera**: hasta v=311 eran estilos inline. Pasó a clases (`.tc-cabecera`, `.tc-cabecera-texto`,
  `.tc-titulo`, `.tc-botones`, `.tc-tapa`, `.tc-ir-album`, `.tc-cerrar`) con los MISMOS valores en el escritorio
  (78,5 a 1366, dueño o no). Por debajo de **520 px** (el corte de `.tc-letra-texto`) es una grilla: el título al
  lado de la tapa, «Ir al álbum» y ✕; el artista debajo, a todo lo que queda de ancho; la fila de botones debajo de
  todo, a lo ancho del modal. La columna del texto se vuelve `display: contents`: **el orden del DOM no cambia**, ni
  los botones ni sus textos.
- ⚠️ Con el dueño a 390, al abrir la letra aparece la barra de scroll del modal, el ancho baja y la fila de botones
  pasa a 2 renglones (la cabecera, de 123,5 a 184). En las capturas (`--hide-scrollbars`) no se ve: 123,5.
- La regla `.modal { max-height: 92vh }` del móvil sigue perdiendo contra la base (80vh): no se tocó. ⚠️ **Arreglado en v=322**
  (ver «Las reglas de `@media` que nadie aplicaba (v=322)», abajo).

Guardas: la sección M del banco `letras` mide los cuatro casos, cerrada y abierta, y afirma la caja de la letra a
la vista (los cuatro), la cabecera a 390 (≤ 2 renglones de botones, el artista entero, < 247,5 px) y la de 1366 en
78,5. Contra v=311 dio rojo en lo de 390; una copia sin la regla de 520 px, también. Capturas sembradas:
`fonoteca-migracion/driver-capturas-ficha-2026-10-16.mjs`.

**Costo**: ver la nota debajo de la tabla de «💰 Cuánto cuesta abrir cada vista». Abrir la ficha cuesta lo
mismo que antes (0 a lrclib, 0 a Spotify más); tocar «Letra», 1 (2 con el reintento del 503); la segunda vez, 0.
Comprobado contra el servicio de verdad el 16/10 con 5 temas (6 peticiones, 0 errores de CORS; el detalle, en
el repo privado).

Guardas: `tests/letras.test.mjs` (78) y el banco `tests/banco/letras.html` + `letras-caso.html` +
`letras-datos.mjs` (Spotify y lrclib simulados, letras INVENTADAS): abrir = 0 a lrclib; tocar = 1 y 0 la
segunda vez; el 404 guardado y «Buscar de nuevo»; 503+200 y 503+503 sin guardar; otro artista no se muestra;
el aviso a 3 s y no a 1 s; cerrar en vuelo sin escribir en el DOM; el modal a 1366×768 y 390×844. Las cuatro
puertas vistas fallar en una copia (guardar ante un 503, sacar la verificación, pedir al abrir, no leer la
caché). `letras-caso.html?foto=violeta|nohay|papel` es el instrumento de las capturas sembradas (conductor en
`fonoteca-migracion/driver-capturas-letras-2026-10-16.mjs`).

## Las reglas de `@media` que nadie aplicaba (v=322)

La tanda 68. Una declaración dentro de un `@media` tiene la MISMA especificidad que la misma regla fuera de él: si la regla
general viene **después** en la cascada, gana siempre y la del `@media` no se aplica nunca, en ningún ancho. Pasaba con dos
reglas, las dos de `main.css` y las dos del celular:

| la regla del `@media` | qué la pisaba | lo que no se aplicaba |
|---|---|---|
| `.blayer-right { align-items: stretch; margin-left: 0 }` en `@media (max-width: 768px)` | la general `.blayer-right { align-items: flex-end; margin-left: auto }`, que iba después | los widgets de la capa de abajo estirados a lo ancho |
| `.modal { max-height: 92vh; border-radius: … 0 0 }` en `@media (max-width: 600px)` | la general `.modal` (`max-height: 80vh`, `border-radius: var(--radius-xl)`), que iba después | el modal al 92vh y con las esquinas de abajo rectas |

Las contó `fonoteca-migracion/css/detector-media-pisada-2026-10-20.mjs` con las hojas **en el orden de carga de
`index.html`** (`theme.css`, `components.css`, `main.css`): **4 declaraciones en 2 reglas** (en otro orden el número es otro).
**El arreglo fue por ORDEN**: cada bloque `@media` quedó después de la regla general que lo pisaba, entero y sin cambiar una
declaración (en la capa se movieron las dos reglas generales antes del bloque; en el modal, el bloque después de `.modal`).
**Ni `!important` ni más especificidad.** Medido (SEMBRADO, Chrome headless, `mobile: false`; conductor
`fonoteca-migracion/css/driver-media-t68-2026-10-20.mjs`): a 390×844, `.modal` pasa de `max-height` 675,2 px y `border-radius`
20 px a 776,48 px y `10px 10px 0 0`, y `.blayer-right` de `align-items: flex-end` a `stretch` (`margin-left` computado, 0 en los
dos: el ancho del toast ya era 360 de 360); a 1366×591 las cuatro propiedades y las capturas, idénticas (`cmp`). **Solo se ve
en el celular.** Guarda: `tests/css-media-pisada.test.mjs` (lee los `<link rel="stylesheet">` de `src/index.html`, comprueba que
`callback.html` carga lo mismo y afirma 0; rojo contra v=321 con las 4). `tests/css-clases-duplicadas.test.mjs` cita las líneas
nuevas de `.blayer-right` (`main.css:791 y :799`).

## 🏷️ Las etiquetas de género, permanentes (v=312)

La vista de géneros (la tanda 61) necesita las etiquetas de TODOS los artistas del historial. Hasta v=311 vivían en
**un blob de `localStorage`**, `lastfm_artist_tags_cache` (`{ [artista en minúsculas]: { tags: [{name, count}], at } }`),
y `getCachedTags()` las daba por inexistentes **pasados 30 días** (`TAGS_CACHE_TTL_MS`, al leer: las vencidas seguían
en el blob). Lo de hace un mes se volvía a pedir y una vista de 2.000 artistas no terminaba nunca de estar completa.

| archivo | qué | probado en |
|---|---|---|
| `util/generos-artista.js` | PURO (sin imports): la clave, la mezcla (`mezclarEtiquetas`), la decisión (`decidirEtiquetas`) y el almacén con la IndexedDB, el blob y el reloj inyectados (`crearAlmacenGeneros`) | `tests/generos-artista.test.mjs` |
| `api/lastfm.js` | arma el almacén con `idb.js` y el blob; `cargarEtiquetas(uid)`, `getCachedTags`, `setCachedTags`, `mergeCachedTags`, `contarEtiquetasGuardadas`, `exportarEtiquetas`, `importarEtiquetas` | ídem (con `idb.js` doblado) |
| `features/by-genre.js`, `features/listened.js`, `api.js` | cargan el `Map` y leen de él (nadie lee el blob crudo) | el banco `tests/banco/generos-cache.html` (en `prepush`, el decimoctavo) |

- **La clave**: IndexedDB, **una por artista**, `generos_artista_v1_<uid>_<nombre en minúsculas>`. El uid va en la
  clave (la lista de artistas es dato de escucha: la misma razón que `mapa_artista_v1_`) **y dentro del valor**
  («abc» es prefijo de «abc_x»: al leer el rango de «abc» aparecen los de «abc_x» y se descartan por el uid). El
  nombre es `toLowerCase()` **tal cual**, sin normalizar más: la clave que ya escribió el blob y la que leen todos.
  **Sin caducidad.** En `CONSERVAR_PREFIJOS`, y `LO_QUE_SE_CONSERVA` suma «las etiquetas de género que ya buscaste».
  El cambio de usuario no las borra (van por uid). Desde v=348 «Reset + Login» es `logout()` y no borra nada fuera de las
  cinco claves del login (ver «La época y Reset + Login (v=348)»).
- 🔴 **Se guarda lo que contestó CADA fuente, por separado, y se decide al leer** (el molde del mapa):
  `{ uid, nombre, fuentes: { lastfm, musicbrainz, statsfm, migrado } }`, cada una `null` (no se pidió) o
  `{ tags: [{name, count}], fecha }` (`tags: []` = «pregunté y no hay»). `getCachedTags` devuelve la mezcla de las
  fuentes en el orden en que se escribieron (por `fecha`; a igualdad, `migrado`, `lastfm`, `musicbrainz`,
  `statsfm`), o `null` si ninguna contestó.
- **Una sola función de mezcla**: la de `mergeCachedTags` de v=311, sin cambiar una coma, sacada a
  `mezclarEtiquetas` (minúsculas, una vez cada nombre, gana el `count` mayor, uno nuevo sin `count` vale 100). La
  importa `lastfm.js`; no hay una segunda copia (v=219). El test lo afirma de conservación: las mismas mezclas dan
  lo mismo que en v=311.
- ⚠️ **Cada fuente guarda su ÚLTIMA respuesta.** Volver a pedirle a Last.fm reemplaza lo de Last.fm y nada más
  (hasta v=311 `setCachedTags` pisaba la entrada entera, lo de MusicBrainz y stats.fm incluido); dos
  sincronizaciones de stats.fm ya no se suman, la segunda reemplaza. Las firmas no cambiaron: `setCachedTags` y
  `mergeCachedTags` suman un **tercer argumento opcional**, la fuente (sin él, Last.fm y stats.fm, que eran quienes
  las llamaban así); los dos de MusicBrainz de `by-genre.js` la pasan.
- **El `Map` en memoria**: los lectores siguen siendo sincrónicos. `cargarEtiquetas(uid)` trae **una vez** todo el
  prefijo del uid con `idbEntriesEnRango` (no `idbEntriesByPrefix`, que recorre la base entera). La llaman
  `renderStartScreen()` de `#genre`, `loadAlbums()` de `#listened` y, por las suyas, `exportarEtiquetas` /
  `importarEtiquetas`. Una escritura cambia el `Map` al instante y va a IndexedDB; **si la escritura falla, el `Map`
  vuelve a lo que había** (solo si nadie escribió encima mientras tanto) y se avisa por consola.
- **La migración del blob, sin perder nada**: la primera vez, se lee el blob y CADA entrada —**también las de más de
  30 días**— se escribe como registro con `fuentes.migrado = { tags, fecha: at }` (el blob no dice de qué fuente vino
  cada etiqueta: no se inventa). **El blob NO se borra** (si hay que volver atrás, sigue ahí). Todo va en **una sola
  transacción** (`idbSetVarios`, nueva en `idb.js`) junto con la marca `generos_artista_migrado_v1`
  (`{ uid, fecha, entradas }`, también en `CONSERVAR_CLAVES`). **La marca decide**, no que falten claves: una
  migración que falló no escribió nada y se reintenta en la carga siguiente; una que salió no se repite, aunque el
  usuario no tuviera ninguna etiqueta. ⚠️ **La marca es una por navegador**: con dos usuarios, el blob va al primero
  que abre `#genre` o `#listened` (no hay forma de saber de quién era; anotado en `PENDIENTES.md`).
- **Exportar e importar, el formato de siempre**: `tags.entries` = `{ nombre: { tags, at } }` con `tags` = la
  decisión y `at` = la fecha más nueva de sus fuentes, así un archivo de v=312 se importa en v=311 y al revés.
  `importAllData` escribe lo importado como `fuentes.migrado` (todo, también lo vencido), en una transacción.
  `exportAllData` sin uid sale sin etiquetas (y lo avisa). `importTagsCache` de `lastfm.js` **no lo usa nadie**
  (grep del 16/10) y se dejó como estaba: es lo único que todavía escribe el blob.
- ⚠️ **El `[]` de MusicBrainz ahora es para siempre.** `api/musicbrainz.js` busca con `limit=1` a ciegas y guarda
  `[]` cuando no encuentra al artista; antes caducaba a los 30 días, ahora no. Como va por fuente, una tanda futura
  puede volver a pedirle solo a MusicBrainz. Anotado en `PENDIENTES.md`. El `count >= 5` de Last.fm tampoco se tocó.
- **El costo: `#genre` pasó de 0 a 1 `/me`** al abrirse (su `getCurrentUserId()` estaba solo en `handleExport()`);
  medido en el banco. `#listened` ya pagaba el suyo (el de `isOwner()`, memoizado): **no suma** (leído del código).
  **0 peticiones nuevas** a Last.fm, MusicBrainz y stats.fm: qué se pide, cuándo y a qué ritmo no cambió.

🔴 **Para la tanda 61: «el universo de la vista de géneros son los artistas del HISTORIAL (`universo()` de
`mapa-paises.js`, ≥ 10 min), no los de los me gusta, que es lo que recorre `#genre` hoy».** (Hecho en v=313: ver «🔎 `#generos`», abajo.)

Guardas: `tests/generos-artista.test.mjs` (lo vencido se lee —rojo contra v=311—, la mezcla conservada, las fuentes
separadas, la migración, el uid, exportar/importar, la escritura que falla y la lectura estática) y el banco
`generos-cache` (A: abrir con un blob de hace 40 días → 0 a los terceros, cuenta como cacheado y la clave nueva está;
B: «Limpiar caché» la conserva; C: recargar sin el blob da lo mismo; D: abrir = 2 `/me` y nada más). Las cuatro
puertas vistas fallar en una copia: el TTL de vuelta, sin el prefijo en `CONSERVAR_PREFIJOS`, migrar solo lo
fresco, la clave sin uid.

## ⛔ Cada despliegue, su propio `?v=` — dos contenidos no pueden compartir versión
Pisado el 2026-09-03. El arreglo del cambio de variante salió como un **segundo
commit encima de v=193 sin bumpear**, así que `covers.js?v=193` pasó a servir dos
contenidos distintos y el navegador se quedó con el primero. Se detectó midiendo:
al pasar de Medio a Grande `__coversPerf.t0` seguía moviéndose, o sea que
repintaba — el camino viejo, con el arreglo ya desplegado.

⚠️ **Y la comprobación que lo tapaba**: un `fetch()` del módulo con cache-buster
devolvía los bytes NUEVOS. Eso prueba lo que sirve GitHub Pages, **no lo que la
página importó al arrancar**. Es la regla del `curl` en otra forma. Para saber
qué corre de verdad hay que preguntarle a un EFECTO del código nuevo (acá:
«¿repintó o no?»), no al servidor.

## 🔁 Tapas: `gen-stats.py` NO las hornea, hay que hornearlas aparte (2026-09-04)
`load_album_images()` **solo hace lookup** contra el índice de
`src/data/listening-history.json`, que está congelado en el **2026-07-25** y
**no se puede regenerar** (el horneador original no existe y no está en git).
Todo álbum que entre con un export posterior sale con **`img: null`** — eran 91,
82 de ellos de 2026, y se veían como ♪ en `#wthree`.

`scripts/bake-covers.py` resuelve **solo las que faltan** por
`open.spotify.com/oembed`, usando la URI del track **más escuchado** de cada
álbum (estas filas no traen `albumId`; el horneado original tampoco lo usó), y
las escribe en `src/data/covers-extra.json`. `gen-stats.py` lo mergea **solo
donde la clave no existía**.

⚠️ **`listening-history.json` NO SE TOCA NUNCA.** Es el único de los tres JSON
que es irreemplazable —los otros dos son salida de `gen-stats.py`— y lleva
correcciones hechas a mano sobre el dato que no están en ningún script («Birds
In The Trap Sing McKnight», v=151). `bake-covers.py` lo abre en modo lectura y
nada más; el `if k in idx: continue` del merge es lo que impide pisarlas.
Al terminar, comprobar que su `sha256` no se movió.

⚠️ **Si cambian `history-listened-albums.json` o `history-stats.json`, subí
`LISTENED_VERSION` / `STATS_VERSION` en `src/js/history-keys.js` y dejá sus
`OWNER_PREV_KEYS` VACÍAS**. Esa versión es el cache-buster de la URL **y** la
clave de IndexedDB: sin el bump el navegador sirve el JSON viejo del caché **sin
fallar y sin avisar**, y con las `PREV` pobladas el fallback migra justo el
archivo que el bump venía a reemplazar.

El procedimiento completo con el próximo export (los DOS `gen-stats.py`, y qué
verificar) está en `fonoteca-migracion/CONTEXTO-TECNICO.md`, sección «Con cada
export nuevo: hornear las tapas que falten».

## 📦 El export nuevo (v=340)
`src/data/` se horneó con el export que Ian pidió en octubre de 2026 (tanda 84) y se publicó en la
85, tal cual, verificado por `sha256`: **218.390 crudas, 107.661 válidas, hasta el 22/10/2026**,
`totals.skip_pct` 63,8, línea base de saltos 2023-2026 67,9 (`lineaBaseSaltos()`: 122.382 / 180.140)
y 270 tapas en `covers-extra.json`. **2018 a 2025 no cambiaron** (los años de `history-stats.json`,
idénticos campo por campo); solo crece 2026. `listening-history.json` y
`history-artist-similares.json` son los de siempre, byte a byte.

⚠️ Las cifras viejas que aparecen en otras secciones de este archivo (212.491 crudas, 104.147
válidas, 64,2 de total, 68,5 de base…) son de cuando se escribieron: no se reescribieron.

⚠️ **Al mapa de artistas le faltan 60 del universo nuevo** (≥ 10 min: 2.362 artistas contra los
2.302 del mapa, el 0,66 % de los minutos). Se reescanea en otra tanda; `SIMILARES_VERSION` sigue en 2.

Los tres asserts que el dato nuevo dejaba en rojo por redondeo (no eran defectos): los dos «el divisor
viejo NO da el total» (`skip-por-anio`, PUERTA 2 real de `calendario-dias`) comparan ahora los cocientes
sin redondear y prueban la puerta con un caso INVENTADO (44,4 contra 40,0); el de la rama de 2025
(`corte-saltos`) afirma la regla de hoy contra la base en vez de la rama de la referencia de v=291.

## Los ocultos: la uri va GUARDADA con la clave (v=205)
`util/hidden-sync.js` reconcilia el caché local con una playlist de Spotify por
unión, y para re-subir una clave necesita la **uri** de la pista que la
representa. Hasta v=204 esa uri vivía en un `Map` **en memoria** que nacía vacío
en cada carga: una clave huérfana que nadie volviera a tocar **no se podía subir
nunca**, se quedaba en un `pendingNoUri` que tampoco se guardaba, y el día que
ese navegador perdiera sus datos el oculto desaparecía **sin dejar rastro**.

Desde v=205 la uri se persiste en `${lsKey}_uris`, y hay tres formas de
conseguirla, en este orden: la guardada, la **deducida de la clave** cuando la
clave ES el id de la pista (`uriDeTrackId`, para #skips / #zero-plays /
#sin-clasificar) y la **buscada y confirmada** (`util/hidden-recover.js`, para
las claves de álbum y de artista).

Las reglas que hay que respetar al tocar ese archivo:

- **Un oculto que no se puede sincronizar NUNCA se descarta.** Ante la duda,
  gana lo que preserve el dato: se anota en `ocultos_sin_uri_v1`, se avisa, y se
  queda donde está.
- **Un candidato solo vale si su clave RECALCULADA coincide exacto.** Subir un
  «parecido» deja en la playlist una pista que al releerla da otra clave: el
  oculto sigue perdido y encima la playlist queda sucia.
- **Antes de escribir en la playlist, se borra el caché de items; nunca se
  parchea** (v=299). `antesDeEscribir()` borra `ocultos_items_v1_<id>` antes de
  cada una de las cuatro escrituras (`pushMissing`, `fijarVarios`, `toggle`,
  `clear`), y antes y no después para que una escritura que tira no deje un
  caché que la contradiga. El porqué es el caso C4 de
  `tests/ocultos-cache.test.mjs`: caché `{A}`, la otra compu agrega Y, acá se
  oculta Z. El snapshot que devuelve el POST ya incluye a Y; parchear `{A}` con
  Z y sellarlo con ese snapshot deja a Y afuera hasta que la playlist vuelva a
  cambiar. Es lo contrario de W-Three («parchear, no borrar», v=147), y es a
  propósito: allá la playlist la escribe solo esta app.
  **El contador (v=300):** `escriturasDe(playlistId)` lleva, por playlist y para
  todo el módulo, `empezadas` y `enVuelo` (de `antesDeEscribir()` a
  `despuesDeEscribir()`, que va en un `finally`); `sync()` no guarda lo que bajó
  si al empezar o al terminar la bajada había una escritura en vuelo, o si empezó
  alguna mientras bajaba. Hasta v=299 contaba solo las empezadas y por almacén:
  no veía un POST que ya estaba en vuelo (caso C9 de `tests/ocultos-cache.test.mjs`).
  ⚠️ Dos pestañas no se ven entre sí: cada una tiene su módulo.
- **Cambiar de usuario borra `ocultos_items_v1_` (v=300).** El bloque de
  `getCurrentUserId()` (`api.js`) que ya borraba `history_`, `playlist_items_` y
  el top de Stats.fm suma `idbDelByPrefix(OCULTOS_ITEMS_PREFIX)`: son las
  canciones de las playlists de ocultos de la otra persona. Nadie las lee con
  otro usuario (la clave va por id de playlist), pero hasta v=299 se quedaban en
  su navegador. ⚠️ El prefijo vive en `util/ocultos-items-clave.js` (sin
  imports) y `hidden-sync.js` lo re-exporta: `api.js` no puede importar
  `hidden-sync.js` sin el ciclo `api.js → hidden-sync.js → playlist-add.js →
  api.js`, que revienta al cargar (`playlist-add.js` llama a
  `onPlaylistsInvalidated()` antes de que `api.js` cree su `Set`). Lo vigila
  `tests/likes-cache-policy.test.mjs`.
- **Nada en silencio.** Cada montón (la playlist perdió algo / nunca subió /
  no se puede representar) lleva `console.warn`, toast y línea en
  `ocultos_incidencias_v1`. Ese registro es la versión de `likes_borrados_log_v1`
  para ocultos, y existe porque de «La La La» no quedó **ninguna** huella.
- **Y `console.warn` no alcanza**: la extensión de Chrome no lo captura (v=163).
  Por eso está `#debug` → «Salud de los ocultos», que compara las seis playlists
  contra el navegador y nombra cada huérfana con su motivo. Si agregás un aviso
  nuevo a este mecanismo, que se pueda mirar desde ahí.
- **Lo que llegó con «Importar todo» no es «la playlist lo perdió» (v=335).** Las
  claves importadas traen su uri en `<lsKey>_uris`, así que `reconciliar()` las
  cuenta como `perdidas`. `aplicarPlan` (`api.js`, `alTerminarImport`) deja
  `ocultos_desde_copia_v1` (con `prefKey`, `{ <lsKey pelado>: [claves] }`: lo que
  la app LEE de cada almacén después del import menos lo que leía antes, unido a
  la marca que hubiera; el lector vive en `util/ocultos-desde-copia.js`, puro y sin
  imports). `sync()` parte `perdidas` en las de la marca (`deLaCopia`) y las de
  verdad: estas, con su toast amarillo y su `resubida` de siempre; las de la copia,
  DESPUÉS de que `pushMissing` vuelve sin tirar, con un toast `'info'` («he subido
  a tu playlist de Spotify N ocultos que venían de tu copia») y una incidencia
  `desde-copia`, y salen de la marca (si el POST tira, quedan para el próximo). En
  cada `sync()` se podan de la marca de ese almacén las que ya no están «solo en
  local». 🔴 **La marca NUNCA decide qué se sube**: `subir` sigue armándose con
  `perdidas` ENTERA, en el mismo orden; corrupta = vacía y no se reescribe. Las
  escrituras de v=334 y v=335, comparadas byte a byte en cinco suites (los
  C1-C10 de `ocultos-cache` incluidos): iguales. En el `CENSO` va con `entra:
  false` y clase 4 (perderla no pierde nada; los registros entran todos). Guarda:
  `tests/ocultos-desde-copia.test.mjs` (las escrituras de cada caso, constantes
  medidas contra v=334; rojo contra v=334: 12 de 32).

## `findPlaylist()`: «no existe» y «no pude preguntar» NO son lo mismo (v=287)

`util/hidden-sync.js`. Hasta v=286 el camino del id guardado de la playlist
espejo tenía **un solo `catch` para todos los fallos** y el `olvidarId(lsKey)`
colgaba **FUERA del `try`**: se ejecutaba tanto si Spotify contestaba «esa
playlist no es tuya» como si no contestaba nada.

**Lo que eso costaba, y no es el atajo.** Sin id, la playlist se rebusca **por
nombre**; si por nombre no aparece —la lista vino del caché de 24 h, o Ian la
renombró en Spotify y entonces el nombre no la encuentra NUNCA y el id era el
único vínculo—, `findPlaylist()` devolvía `null`, que es la señal que autoriza a
`ensurePlaylist()` a **CREAR**. O sea: **un corte de red podía terminar en una
playlist espejo DUPLICADA en la cuenta real**, con los ocultos repartidos entre
las dos y la mitad invisible desde la app. Y las playlists **no se pueden borrar
por API** post-migración, así que eso se limpia a mano.

🟥 **Ya había pasado la mitad**: el 08/10, con el driver cortando
`api.spotify.com`, abrir `#skips` y `#zeroplays` borró los dos
`fonoteca_hidden_pl_*` de una copia del perfil. Los ocultos sobrevivieron; el id
no. Lo que no se vio entonces es que la otra mitad del camino llega a `POST`.

### La frontera, que ya existía y nadie miraba

No hizo falta cambiar cómo se guarda el id —**ninguna migración**—: la
información para distinguir los dos casos ya viajaba en el error.

| el fallo | qué tira `api.js` | ¿confirma? |
|---|---|:---:|
| 404 | `err.status = 404` (`api.js:125-131`) | **sí** |
| la respuesta dice que no es tuya | no tira: contesta | **sí** |
| corte de red | `Error` PELADO, sin `status` (`api.js:84`) | no |
| 5xx agotado | `Error` PELADO, sin `status` (`api.js:107`) | no |
| 403 / 429 / 401 | `err.status` = ese código | **no** |

⚠️ **Solo el 404 confirma.** En particular **403 NO**: post-migración un 403 es
la respuesta normal de media docena de endpoints retirados (ver «Decisiones de
API»), así que leerlo como «la playlist no existe» es justo el error que esto
viene a evitar.

### Las tres reglas que quedan

1. **Un fallo sin respuesta NUNCA borra el id guardado.** Se conserva y se
   avisa. Es el único atajo a la playlist espejo y lo único que la ata cuando el
   nombre ya no coincide.
2. **`null` significa «confirmo que no existe»**, y es lo único que habilita a
   crear. Si el id quedó sin comprobar y por nombre tampoco aparece,
   `findPlaylist()` **tira** (`err.ocultosIndeterminado = true`) en vez de
   devolver `null`. `ensurePlaylist()` reintenta una relectura fresca y, si
   sigue sin saber, propaga: **no crea**.
3. **Un id guardado sin comprobar no se pisa** con el que salga del nombre. Las
   dos playlists son reales y para esa sesión da igual cuál se use; lo que no da
   igual es dejar escrito un puntero nuevo apoyado en que el viejo «no contestó».

Arriba de `ensurePlaylist()` nada tira: `ready()` sigue sin lanzar nunca (la
vista anda con el caché local), `toggle()`/`fijarVarios()` reportan la clave en
`fallidas` **con el motivo**, y `auditar()` lo deja en `fila.error`, que es lo
que enseña `#debug` → «Salud de los ocultos».

⚠️ **Coste**: en el camino de fallo `ensurePlaylist()` vuelve a sondear el id
guardado (antes no, porque ya lo había borrado). Es **+1 petición solo cuando
algo ya está fallando**; en el camino feliz no cambia nada.

🟥 **Lo que NO se hizo, a propósito**: un «no pude preguntar» **no** escribe en
`ocultos_incidencias_v1`. Ese registro tiene 100 huecos y una red que parpadea
los llenaría echando las pérdidas reales, que es para lo que existe. Queda en
`console.warn` y en la fila de `#debug`.

**Guardas**: `tests/hidden-sync-id-playlist.test.mjs` (36 asserts, los tres
casos; comprobado que da **17 fallos** contra el módulo de v=286) y, en la app
real con el driver, `fonoteca-migracion/driver-cdp-ocultos-sin-red-2026-10-08.mjs`.
⚠️ Y de paso se arregló el doble: `tests/dobles/api-doble.mjs` tiraba
`new Error('404 Not Found')` **sin `status`**, o sea que fingía un 404 que el
código nuevo leería como «no pude preguntar». Un doble que no respeta el
contrato del servicio es exactamente lo que su propia cabecera documenta que no
hay que hacer.

## La clave de descubrir: las dos direcciones, juntas (v=210/v=211)

✅ **El agujero hermano del de la uri, CERRADO.** `#discover-artists` escribía la
clave con el artista **que estás explorando** y `keyOfTrack` la releía con el
`artists[0]` **de la pista**. En colaboraciones, soundtracks y discos de remixes
no coinciden («CARNIVAL Pack» es de **¥$**, no de Kanye West) y esa clave no se
podía reconciliar por ningún camino. Eran 7 de 189.

Las dos direcciones viven ahora **en un archivo propio, `util/discover-key.js`**,
y las dos van por **el artista que FIRMA el álbum**: es el único dato que las dos
puntas tienen y que no depende de por dónde llegaste al disco. Si alguna vez hay
que tocar una, la otra está tres líneas más abajo — que es el punto del archivo.

⚠️ **NO es la convención de `#wthree`**, que va por el artista de la PISTA en las
dos direcciones (su índice de álbumes se arma desde las pistas de la playlist de
picks). Las dos son consistentes consigo mismas; lo que no puede pasar es
mezclarlas dentro de una misma vista. Por eso `recuperarUriDeAlbumKey` lleva
`porFirmaDelAlbum` y `#wthree` sigue con el default.

**Las siete no estaban rotas por la misma mitad, y eso decidió el arreglo**: seis
rompían al ESCRIBIR y «USB002 Remixes» rompía al LEER, porque ninguna de sus 50
pistas tiene a Fred again.. como `artists[0]`. Tocar solo `cardKey` habría dejado
esa séptima igual de rota.

⚠️ **Cambiar cómo se escribe una clave SIN migrar es una regresión, no un
arreglo**: los álbumes marcados con la forma vieja vuelven a la lista como si
nunca se hubieran tocado. Hay dos migraciones y hacen falta las dos:
- `migrarClavesViejas` (la vista), que necesita que el álbum aparezca en la
  discografía escaneada del artista;
- **el saneo por uri de `sync()`** (v=211), que no necesita ninguna tarjeta: si
  una clave local no está en la playlist pero su uri sí —y ahí dentro
  reconstruye otra clave—, la clave está vieja y se renombra. Es la prueba más
  dura de que dos claves son el mismo disco, porque una pista pertenece a un
  álbum y a uno solo, y no cuesta ni una petición.

⚠️ **El saneo por uri no es un lujo: sin él la playlist acumula duplicados sin
fin.** v=210 salió sin él y `reconciliar` leía esas claves como «la playlist
perdió un oculto del que conozco la uri»: **4 pistas duplicadas en la playlist de
descubrir, una más por cada sync**, hasta que lo cazó la verificación en la app.
Al cambiar cómo se lee una clave, preguntarse siempre qué pasa con las claves
que YA están escritas de la otra forma.

⚠️ **Y el renombrado es LOCAL a propósito.** Un `toggle` de la clave vieja haría
un `removeTracksFromPlaylist` con la uri que tuviera guardada — que es la misma
que representa a la clave nueva: se llevaría por delante justo el oculto que
venía a salvar. La uri se hereda y la pista no se mueve.

**Medido en la app real, con el ritual del SW** (2026-09-08): las huérfanas de
`#discover-artists` pasan de **7 a 1**, y de las 7 hay **6 con uri y viajando**.
La que queda es `3vil reflection||osamason`: el disco está firmado por
Glokk40Spaz y **ya no aparece en la discografía de Osamason**, así que ninguna
tarjeta la puede migrar y no tiene uri con la que sanearla. Queda anotada, con
su motivo a la vista en `#debug` — que es la regla: un oculto que no se puede
sincronizar nunca se descarta.

## Ninguna apertura de vista gasta cuota (v=261)
`#new-releases` y `#discover-artists` **no escanean al abrirse ni al cambiar el chip de
umbral de likes**, ni solas ni preguntando: se pintan con el caché del escaneo y lo que
falta se pide con «Elegir más artistas para escanear…». Los únicos caminos que piden
discografías son actos explícitos con su cartel: ese botón, «Actualizar» y «Base…».
`tests/sin-escaneo-automatico.test.mjs` lee el fuente y falla si un `render()` o un chip
vuelve a llamar a `scanArtists()`. ⚠️ **No toques la cola** (`util/cola-escaneo.js`,
`colaAutomatica`) «porque parece un bug»: v=259 lo hizo y gastó cuota de Ian sin preguntar.
Si ves algo raro ahí, anótalo en `PENDIENTES.md`. Un artista cuyo escaneo falló queda
marcado con el día (`util/escaneo-fallos.js`); un acto explícito lo reintenta igual.

## La vista pinta lo guardado, con el caché del escaneo vencido (v=262)
El caché del escaneo (`discover_scan_*`, 7 días) es la MARCA de «cuándo miré si salió algo nuevo»,
no los datos: las discografías viven en la base (`discover_disco_base_v1_*`, sin caducidad). Las dos
vistas de descubrir leen la marca CRUDA (`leerEscaneoGuardado`: sin `idbGetCached`, que borra lo
vencido al leerlo y se llevaba la fecha) y pintan desde la base con `restaurarDesdeLaBase` (0
peticiones, `leerBase`). Tres estados (`util/frescura-escaneo.js`): al día, **vencida** (se pinta lo
guardado y una línea con su botón dice cuándo fue la última comprobación y que puede faltar lo
reciente) y sin base. ⚠️ `saveScanCache` no adelanta la fecha mientras la vista muestre lo guardado
(`crearMarcasDeFrescura`): un escaneo PARCIAL la rejuvenecería y la próxima apertura diría «al día»
con 350 artistas sin mirar. No metas en ese camino nada que llame a `getArtistIdCached` o a
`getArtistDiscoCached`: pueden ir a `/search`. `tests/frescura-escaneo.test.mjs` lo vigila.

## El modal de W-Three reparte el ancho a favor de las pistas (v=264)
`.wt-modal` mide 1140 px (antes 920) y `.wt-body` es `minmax(0, 1fr) 280px`: el panel «Orden dentro del
álbum» —una lista de COMO MUCHO tres ítems— tiene ancho fijo y las pistas se llevan lo que sobra
(nombre de pista de 74 a 262 px, medido en el DOM con 4SZNZ y «BLING BØI EP 2»). ⚠️ **Con 240 px el
corte se MUDABA al panel de orden** (2 de 3 nombres con «…»): por eso 280 px y los nombres del orden en
dos renglones (`.wt-col-right .wthree-order-name`, solo dentro del modal). ⚠️ **#wthree NO usa
`.modal-picker`/`.picker-scroll`**: tiene su propia `.wt-modal` (flex column + overflow hidden, cabecera
y pie fijos); no se unificaron. El subtítulo de las tarjetas (`.wthree-album-artist`) va en
`--color-text-secondary` y **sin `opacity`** (antes muted + `opacity: .6` en las filas `is-weak`:
2,27:1 y 1,60:1; ahora 4,77:1 en Violeta). `tests/wthree-ancho-modal.test.mjs` lee la hoja y vigila las
dos decisiones.

## Tipografía de las tarjetas de #wthree (v=266)
Nombre del álbum a **12 px** (era 9: quedaba MÁS CHICO que su subtítulo de 10), etiquetas de los contadores
(`.wthree-stat-l`) a **10 px** (eran 7,5; en el `@media` de 600 px siguen en 9 a propósito: a 420 px «✅ completos»
con 10 px sobra 0,4 px). Las columnas son `repeat(5, …)` a mano y no se movieron. Las filas `is-weak` ya no dicen
«escuchado en 2026 · fuera del top 1000» en el renglón: solo el año, y el texto entero va al `title` de la fila
(`tituloFila` en `renderAlbumRow`; las filas normales no llevan `title`). Medido en el DOM de la copia, 1366 px:
alto de fila 24,9 → 28,2; tarjetas enteras a 591 px de alto 45 → 40; nombres cortados de 60: 3 → 5; subtítulos
cortados: 48 → 0. ⚠️ **40 es el piso**: la fila siguiente no entra y cualquier pixel más de alto de fila
(o de los contadores) baja ese número. `tests/wthree-ancho-modal.test.mjs` vigila el tamaño y el renglón.

## ⛔ NUNCA `git add -A` ni `git add .` — archivo por archivo
**Este repo es PÚBLICO.** El 2026-07-28 se filtraron datos personales y hubo que
hacer `filter-branch` + force push. Desde entonces la regla es `git add` **con
los archivos nombrados uno a uno**, siempre, sin excepción y sin importar lo
inocente que parezca el cambio.

La regla vivía solo en `fonoteca-migracion/PROMPT-INICIAL.md`, que **no se
autocarga**: el 2026-08-29 se usó `git add -A` en ocho commits seguidos sin que
nadie la viera (auditados después: no hubo filtración, pero la regla existe para
no depender de auditar después). Por eso está copiada acá, que sí se carga solo
al trabajar en este repo. Ver el porqué en `fonoteca-migracion/CONTEXTO-TECNICO.md`,
«una regla que no está donde se lee, no existe».

### La red en las pruebas

Todo `npm test`, `prepush`, banco o conductor corre con `bwrap … --unshare-net`,
tapando el export, y se pega la línea entera: sin eso, la red es «no medida», nunca «0».
Desde esta tanda, el corredor también corta los nombres externos en Chrome.
Para la tanda 44 vale la copia de la 93, `fonoteca-migracion/driver-capturas-linea-base-sin-fuentes-t93-2026-10-28.mjs`: corta y cuenta las fuentes; el original las deja pasar sin contarlas.

Deploy completo: `npm run subir-version` (tanda 88, `scripts/subir-version.mjs`), que sube de una
**los OCHO `?v=` de `src/`** —los 4 de `src/index.html` y los 4 de `src/callback.html`— al actual + 1
(`-- --a N` para otro número, que tiene que ser mayor; `-- --revisar` para ver qué haría sin
escribir). **Se niega sin escribir nada** si no son 4 y 4 o si no están todos en el mismo número:
eso es lo que caza el 4b, y el bueno lo elige una persona, a mano. Cambia solo esos dígitos (el
resto de los dos archivos queda byte a byte) y no toca `docs/`, `sw.js` ni `git`. Lo vigila
`tests/subir-version.test.mjs`, sobre copias. →

⚠️ **Hasta v=286 acá decía que «los otros tres `?v=` de `src/index.html` pueden
quedar atrasados», y eso era el bug de A.2 (v=287).** Es cierto que `build.sh`
reescribe el `?v=` de todo el HTML de `docs/` desde v=235 (y el nombre de caché
de `sw.js` desde v=257), así que **producción sale bien**. Pero el fuente queda
mintiendo, y nadie lo ve porque lo que se mira es producción: las tres hojas de
`src/index.html` llevaban **29 versiones** de atraso (`?v=257`) y los cuatro
recursos de `src/callback.html`, **261** (`?v=25`). Ahora lo vigila el punto
**4b** de `npm run prepush`, que falla con cualquier `?v=` de `src/` por detrás
del de `app.js` y lo nombra con archivo y línea. →
`bash build.sh` → `npm test` → `git add` archivo por archivo → `npm run prepush`
→ commit → push. **`npm run deploy` está desactivado a propósito** (v=258: hacía
`git add docs/`). Y **el `curl` no verifica el
despliegue**: ver la regla del service worker en `CONTEXTO-TECNICO.md`.
**Un arreglo encima de un despliegue lleva su propio `?v=`**, aunque sean dos
líneas: ver la sección de arriba.

## Copy de la interfaz: castellano de España `[v=190-192]`

Los textos que ve el usuario van en **castellano peninsular**, formas de «tú».
Los **comentarios del código NO** — esos siguen en rioplatense, que es la voz de
quien escribe. El pase de v=190 cambió 191 sitios de copy y dejó los ~142 de
comentarios intactos a propósito.

Reglas al escribir copy nuevo:

- «solo» **sin tilde**, siempre.
- Nada de voseo: «tienes», no «tenés»; «puedes», no «podés»; «aquí», no «acá».
- Ojo con los imperativos con pronombre pegado: «cárgala», no «cargala».
- Léxico: «escribir» y no «tipear», «al instante» y no «al toque», «navegador» y
  no «browser», «caché» (femenino) y no «cache» cuando es prosa — pero **no
  renombrar identificadores**, que ahí `cache` es código.
- Formateo de números: **`toLocaleString('es-ES')` explícito**. Sin el locale se
  usa el del NAVEGADOR (es-AR en las máquinas de Ian) y salen «9.357» y «9357»
  en la misma pantalla. En español los números de cuatro cifras van sin
  separador de millares.

⚠️ **Trampa de un reemplazo masivo, ya pisada una vez**: «pedí» puede ser
primera persona («yo pedí 3 ids»), que en España se dice igual. Convertirlo a
«pide» rompe la frase — lo cazó `tests/borrado-verificado.test.mjs`. Mismo caso
con «creé», «borré», «encontré», «marqué». Revisar el diff, no confiar en el
`sed`.

## «días de música»: el punto y la coma (v=287)

El mismo dato, con el mismo copy, formateado de dos maneras **en la misma
pantalla del Dashboard**: `556h · 23.2 días de música` en el tile de los me
gusta (`dashboard.js`, `renderDashboard`) y `4455h · 185,6 días de música` en el
del historial (`hydrateHistorySection`), tres tiles más abajo. v=282 arregló el
segundo y dejó el primero.

**Se unificó a la COMA**, que es lo que corresponde: el copy visible es
castellano de España (ver «Copy de la interfaz»), y ahí el separador decimal es
la coma. `toFixed(1)` da «23.2» con el punto del inglés y **no falla nunca** —el
número que imprime es correcto—, así que esto solo se ve mirando la pantalla.
Va con `toLocaleString('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 })`,
con el locale **explícito**: sin él se usa el del navegador, que en las máquinas
de Ian es `es-AR`, o sea que el bug se ve en su Chrome y no en una máquina en
inglés.

⚠️ **Había una TERCERA copia**, y viva: `fmtDays()` de `features/wrapped.js`
(`«398.4 días equivalentes»`), que pintan los dos héroes de `#wrapped`.
Arreglada en el mismo commit — es el mismo dato con el mismo copy.

🟥 **Lo que queda abierto, anotado en `PENDIENTES.md` y NO hecho acá:**
- **`Skips 64.1%`**, en la MISMA fila de tiles (`dashboard.js`, `${t.skip_pct}%`
  crudo del JSON). Mismo defecto, otra magnitud. Y `#wrapped` ya lo pinta con
  coma (`fmtPct` de `wrapped-apertura.js`), así que las dos vistas enseñan el
  mismo porcentaje de dos formas.
- **Cuatro formateadores decimales privados, ninguno compartido**:
  `records.js fmtNum()`, `mosaico.js fmt1()`, `app.js fmtMB()` y el
  `toFixed(dec).replace('.', ',')` de `wrapped-apertura.js` —que además clava la
  coma a mano en vez de pedirle el separador al locale—. Es la misma forma que
  tenía `fmtDate()` cuando v=231 lo borró: **la copia fue la que mintió**.
  Centralizarlos toca cuatro features y es su propio encargo.

**Guarda**: `tests/dias-coma-decimal.test.mjs` (9 asserts). Afirma los tres
sitios, comprueba que `Intl` tiene ICU de verdad —si no, la suite no significa
nada— y lleva una regla ancha que caza cualquier `toFixed()` pegado a la palabra
«días», que es la forma que tenían las tres. Comprobado que se pone roja.

## `util/mb-pais.js`: la regla del país (v=302, arreglada en v=303)

Para el mapamundi de escucha (todavía no existe: esto es la fase 1, medir). Spotify
no da el país de un artista; MusicBrainz sí, y la búsqueda `/ws/2/artist/?query=…`
lo trae en la misma respuesta (`country`, `area`), sin el lookup. `util/mb-pais.js`
es un módulo hoja, **sin imports y sin red**: recibe respuestas ya bajadas y decide.
**Desde v=304 lo importa `util/mapa-paises.js`** (la vista `#mapa`, ver abajo) y
lo usa la medición, que vive en `fonoteca-migracion/mapa/`: una sola regla, no una
copia (el resolutor de álbumes de v=219). El comentario de cabecera de `mb-pais.js`
decía «hoy no lo importa nadie» hasta v=305 (quedó viejo en v=304); **se corrigió en
v=306**, y es lo único que cambió en ese archivo: la consulta (`queryArtista`) sigue
siendo `artist:"…"` — ver «Los nombres y el ritmo (v=306)», más abajo.

**v=307: la consulta de siempre NO cambió** (`queryArtista()` byte a byte, y sus dos asserts
del caso 9 de `tests/mb-pais.test.mjs` tampoco). Se SUMA una segunda,
`queryArtistaConAlias()` = `artist:"…" OR alias:"…"` (mismas comillas y escapes, caso 15), que
`#mapa` pide **solo como respaldo**, cuando la de siempre no trae a nadie que se llame así. La
regla (`clasificar`, `comoCoincide`) no se tocó: con lo que traiga el respaldo se clasifica
igual. Ver «El alias de respaldo y el rango (v=307)», más abajo.

`clasificar(nombre, artistasMB, idsDeGrabacion)` da una de cinco clases, comparando
por **igualdad** de `name`, `sort-name` o algún alias después de `normalizarNombre`
(nunca por `score` ni por parecido):

| clase | cuándo | país |
|---|---|---|
| `sin-candidato` | ninguno se llama igual | ninguno |
| `unico` | uno solo | el suyo, si lo tiene |
| `varios-mismo-pais` | varios, y **TODOS** traen `country`, el mismo (v=303) | ese |
| `desempatado` | varios sin eso (países distintos, o alguno sin país) y la búsqueda de la grabación nombra a uno solo | el de ese |
| `ambiguo` | varios sin eso y la grabación no desempata | ninguno |

🔴 **Nunca se adivina**: lo que no se puede atribuir con certeza queda sin país. Un
país equivocado se ve igual que uno correcto. Y `unico` no quiere decir «correcto»
(puede ser un homónimo); `corroborado()` mide eso, no cambia la clase.

🔴 **`varios-mismo-pais` exige país en TODOS los coincidentes (v=303).** Hasta v=302
bastaba con que «todos los que tienen `country` tengan el mismo», y la medición
encontró el caso que eso rompe: el artista de verdad **sin** `country` (su área es
una subdivisión) y dos homónimos de otro país con `country`. Salía el país de los
homónimos, y como esa clase no pide la grabación, nada lo corroboraba. **El
homónimo sin país puede ser el de verdad.** Ahora, si alguno no trae `country`, va
por la grabación como cualquier otro caso de varios (`necesitaGrabacion: true`).

⚠️ **No usa `normText`** (`util/track-match.js`): tira todo lo que no sea
`[a-z0-9 ]` y «¥$» le queda en la cadena vacía (v=142). `normalizarNombre` es NFKD,
sin diacríticos, **los apóstrofos `’` (U+2019), `‘` (U+2018) y `ʼ` (U+02BC) pasados
al recto `'`** (v=303: MusicBrainz escribe muchos nombres con el tipográfico y el
nombre pedido viene con el recto), minúsculas y espacios colapsados, nada más. El
resto de la puntuación no se toca. Lo vigila el caso 7 de `tests/mb-pais.test.mjs`
(visto ponerse rojo con `normText`) y el 12 (visto rojo sin el reemplazo).

### El país que sale del área (v=303)

MusicBrainz **no manda `country` cuando el área es una subdivisión o una ciudad**.
La búsqueda trae del área su `id`, `type` y `name`, **pero ningún código ISO**. El
lookup `/ws/2/area/<id>?inc=area-rels` trae las relaciones «part of»: el padre va
con `direction: "backward"` (las «forward» son los hijos) y el área del padre viene
**con su `type` y sus códigos ISO**. O sea que se sube de a un lookup por salto.

- 🔴 **Nada de tablas de nombres de áreas o de países**, escritas o bajadas: es una
  regla escrita dos veces. El país sale de lo que contesta MusicBrainz, o no sale.
- La **decisión** vive acá, pura: `paisDeArea(areaId, areas)` recibe las respuestas
  de área ya bajadas (Map u objeto, por id) y sube hasta un área `type: "Country"`
  con **un único** `iso-3166-1-codes` de dos letras. **Dos padres, cadena cortada,
  más de `TOPE_SALTOS_AREA` (3) saltos o un país sin código único → sin país.** Si
  falta bajar un área, lo dice (`falta`) y la red la pone quien llama.
- `completarConArea(resultado, areas)` se lo aplica a un `unico` o `desempatado` sin
  `country`; no cambia la clase ni el `mbid`, y marca **`paisDe: 'area'`** (contra
  `'country'`) para poder contarlos aparte. `clasificar` devuelve además `areaId`.
- **El costo es por ÁREA DISTINTA, no por artista**: un área se pide una vez y sirve
  para todos los artistas que la traen. Quien haga la red guarda cada respuesta y
  no la vuelve a pedir.
- Un país que sale del área **necesita la misma corroboración** (la búsqueda de la
  grabación) que uno que vino en `country`.

`api/musicbrainz.js` y `by-genre.js` **no se tocaron**: siguen con su `limit=1` a
ciegas (anotado en `fonoteca-migracion/PENDIENTES.md`).

## 🗺️ `#mapa`: tus países (v=304)

La fase 2 del mapa: una LISTA, no un dibujo (el mapamundi llegó en v=305, sobre esta
misma ruta: ver «El mundo (v=305)», abajo). Tus países ordenados por minutos, con cuántos artistas tiene cada uno, y
un bloque de cobertura que dice cuánto se sabe y cuánto no. Ruta `#mapa`, menú
General, detrás de «Calendario», icono propio (`ICONS.mapa`, un globo); la cabecera
dice «Tus países». La medición vive en `fonoteca-migracion/mapa/`.

Tres archivos, para que lo que importa se pruebe sin navegador:

| archivo | qué | probado en |
|---|---|---|
| `util/mapa-paises.js` | PURO: el universo (≥ 10 min, por minutos y a igualdad por nombre con comparación simple), el próximo pedido de cada artista, los países y las cinco filas | `tests/mapa-paises.test.mjs` |
| `util/mapa-escaneo.js` | el bucle, con la red, el reloj, el guardado y el candado INYECTADOS | `tests/mapa-escaneo.test.mjs` (MusicBrainz y reloj de mentira) |
| `features/mapa.js` | la vista: enchufa `fetch`, IndexedDB, `navigator.locks` y `setTimeout`, y pinta | `tests/banco/mapa.html` (en `prepush`) |

Las decisiones, y por qué:

- 🔴 **Abrir la vista NO escanea** (la regla de v=261, aplicada a MusicBrainz). Abrir
  cuesta el `/me` de `loadOne()` y **0** peticiones a MusicBrainz: pinta la caché. El
  escaneo arranca solo con el botón («Buscar países», «Seguir», «Parar»). Son miles de
  peticiones y más de una hora; nadie puede gastarlas por abrir una pantalla.
- 🔴 **La regla es `util/mb-pais.js`, importada y sin tocar.** «Tiene país» es la
  definición **estricta** de las tandas 50 y 51: `unico` CORROBORADO por la grabación,
  `varios-mismo-pais`, o `desempatado` con país (de `country` o del área). Un `unico` con
  país sin corroborar va a su propia fila, «sin confirmar», y no suma a ningún país: un
  homónimo se ve igual que el de verdad.
- 🔴 **Los desconocidos NO se reparten** entre los países, ni en proporción ni de ninguna
  forma, y el % de cada país es del TOTAL del historial (también los de < 10 min), no del
  total con país. Repartir haría que un 70 % conocido se leyera como un 100 %.
- **Las cinco filas** (con país · sin país · sin confirmar · sin buscar todavía · menos
  de 10 min) suman **exactamente** el total: se cuentan en décimas de minuto, enteros.
- 🔴 **La caché guarda lo que CONTESTÓ MusicBrainz, recortado, no la decisión.** Por
  artista: los candidatos con lo que lee `clasificar` (id, name, sort-name, los nombres
  de los alias, country, area con id/name/type, disambiguation), los ids de la
  grabación (o `null`: no se pidió; `[]` es «pregunté y no hay») con el título buscado,
  y la fecha. Por área: `type`, `iso-3166-1-codes` y las «part of» hacia el padre
  (`backward`; las `forward` son los hijos y la regla no las lee). La decisión se
  recalcula al pintar (pura, gratis): si la regla cambia, la caché sigue sirviendo sin
  repetir una petición. Y por eso el progreso se guarda a medias (una búsqueda sin su
  grabación) sin marca de «terminado»: `proximoPaso()` deduce lo que falta.
- **Las claves**: `mapa_artista_v1_<uid>_<nombre>` lleva el uid porque la lista de
  artistas es dato de escucha (el uid va también DENTRO del valor: «abc» es prefijo de
  «abc_x»); `mapa_area_v1_<id>` no, porque un área es dato público y se comparte. Sin
  caducidad. Las dos están en `CONSERVAR_PREFIJOS` (`util/limpiar-cache.js`) y en
  `LO_QUE_SE_CONSERVA`: «Limpiar caché» no se puede llevar horas de escaneo. **El cambio
  de usuario no las borra**, y no hace falta: el bloque de `getCurrentUserId()`
  (`api.js`) borra `history_`, `playlist_items_`, los ocultos y Stats.fm; las de artista
  no se cruzan entre usuarios (van por uid) y las de área no son de nadie.
- **El ritmo** (lo que midieron la 50 y la 51; el ajuste fino es de otra tanda): una
  petición por vez y **1.200 ms como mínimo entre comienzos**. Un 503, 429, 5xx o corte
  de red es de MusicBrainz: se espera **10 s** y se reintenta **el mismo pedido**, luego
  20, 40, 80 y de ahí 80 fijos; nunca se guarda y nunca salta al artista (la regla de
  `util/cache-solo-exitos.js`, escrita a mano porque acá hay tres salidas: guardar,
  reintentar o soltar al artista). **8 fallos seguidos sin un 200** → se pausa solo
  («MusicBrainz no contesta ahora…»), sin descartar nada. Un 4xx que no es 429 es del
  artista: «no se pudo consultar» en la sesión, sin guardar, y se sigue. Cada respuesta
  buena se guarda ANTES de la petición siguiente, y un área se pide una sola vez en toda
  la vida de la caché.
- **Las URLs son las de la medición de la 51** (búsqueda `limit=10`; grabación del tema
  con más minutos, `limpiarTitulo`, `limit=25`; área `inc=area-rels`) y en el mismo
  orden: lo que mida la app se puede comparar con aquello.
- **Sin ninguna cabecera propia en el `fetch`**: una cabecera no simple provoca una
  `OPTIONS` previa por pedido (el doble contra MusicBrainz), y el `User-Agent` no se puede
  fijar desde `fetch` en Chrome.
- **Una sola búsqueda a la vez en el navegador**: `navigator.locks.request('fonoteca-mapa-escaneo',
  { ifAvailable: true }, …)`. Si otra pestaña lo tiene, esta no escanea y lo dice; con
  el candado en la mano se relee la caché (lo que resolvió la otra no se vuelve a pedir).
- **Al salir de la ruta el escaneo para**: el `teardown` aborta la señal y el bucle
  pregunta por la vigencia después de cada `await` (un teardown no corta un `await`,
  v=174). Ninguna escritura al DOM después de salir.
- ⚠️ **Las esperas no van encadenadas** (Chrome espacia los `setTimeout` encadenados de una
  pestaña oculta hasta uno por minuto): antes de cada `fetch` hay como mucho UNA espera.
  🟥 **Pero la pestaña oculta NO está verificada**: en headless no se puede comprobar. La
  pantalla pide dejarla a la vista y enseña el ritmo medido (peticiones por minuto de los
  últimos 3 minutos) para que, si se frena, se vea. La estimación de lo que falta usa lo
  medido, nunca un número fijo (el cartel de `#genre`, que NO se tocó, calcula 1,1 s por
  artista y son dos). Hasta v=305 eran los totales **de la sesión**; desde v=306, lo
  ACUMULADO entre cargas y por lo alto (ver «Los nombres y el ritmo (v=306)»).
- Se repinta a lo sumo una vez por frame (`requestAnimationFrame` con un `setTimeout` de
  respaldo, porque rAF no corre en una pestaña oculta ni en headless con `--dump-dom`) y
  solo las secciones que cambiaron (los botones van en la suya: si no, «Parar» se
  recrearía en cada petición). Los `<details>` abiertos siguen abiertos al repintar.
- `idb.js` suma `idbEntriesEnRango(prefijo)`: lee solo el rango de claves del prefijo. El
  `idbEntriesByPrefix` de siempre recorre con cursor la base entera, me gusta y base de
  colores incluidos (megas), y abrir `#mapa` lee una clave por artista.
- Los nombres de los países salen de `Intl.DisplayNames(['es-ES'], { type: 'region' })`:
  ninguna tabla. Sin banderas, sin colores por país, sin animaciones nuevas.

El banco (`tests/banco/mapa.html` + `mapa-caso.html` + `mapa-datos.mjs`, historial y
MusicBrainz INVENTADOS, el MusicBrainz vive en la madre para sobrevivir a la recarga de un
iframe) afirma: abrir = 0 MusicBrainz y 1 `/me`; el primer país sale con el primer artista;
con 503 en un patrón fijo termina igual y nadie queda sin país por un 503; recargar a mitad
y «Seguir» no repite nada contestado; salir para (0 peticiones en 30 s de reloj) sin
errores; dos iframes: uno busca y el otro lo dice; las cinco filas = la cuenta a mano;
«Limpiar caché» conserva las dos claves. `mapa-caso.html?foto=1` es el instrumento de la
captura sembrada y de la medida del repintado (con `&artistas=N`), con un conductor
externo y sin reloj virtual.

### El mundo (v=305)

La fase 3: un mapamundi en SVG dentro de la MISMA vista, entre «Cuánto se sabe» (que sigue
primero) y «La búsqueda». No cambia qué se busca, cómo, ni la regla del país: cambia lo que
se ve. Cuatro archivos:

| archivo | qué | probado en |
|---|---|---|
| `scripts/generar-mundo.mjs` | el generador (Node, sin dependencias) | `tests/mundo-geometria.test.mjs` (la proyección) |
| `util/mundo-110m.js` | GENERADO y commiteado: `ANCHO`, `ALTO`, `VIEWBOX` y `FORMAS = [{ iso, d }]` | `tests/mundo-geometria.test.mjs` |
| `util/mapa-mundo.js` | PURO: el tono de cada país, los que no tienen forma, la línea de detalle, la leyenda | `tests/mapa-mundo.test.mjs` |
| `features/mapa.js` | carga la geometría, arma el SVG una vez y aplica los tonos | `tests/banco/mapa.html` (seis puertas más) |

Lo decidido, y por qué:

- **La geometría se genera una vez y se commitea; la app no baja nada.** Fuente: Natural Earth,
  «Admin 0 – Countries» 1:110m, **v5.1.2**, **dominio público**
  (`https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/ne_110m_admin_0_countries.geojson`,
  `sha256 6866c877d39cba9c357620878839b336d569f8c662d3cfab4cb1dbe2d39c977f`, 838.726 bytes, 177
  países). **Para regenerarla**: bajar ese archivo a una carpeta `tmp-*/` (la tapa el
  `.gitignore`; el GeoJSON NO se commitea) y `node scripts/generar-mundo.mjs <ruta>`. El
  generador comprueba el sha256 y **para** si no coincide: otra versión es otro mapa.
- **Va en `src/js/util/`, no en `src/data/`**: así `build.sh` le estampa el `?v=` al
  `import()` (un módulo de datos viejo servido de la caché no falla, miente), y `src/data/`
  es el horneado del historial. Pesa ~73 KB (tope que se puso: 150 KB).
- **Se carga solo al abrir `#mapa`**, con `import('../util/mundo-110m.js')` al principio de
  `render()`, en paralelo con el historial: abrir la app no lo baja. 🔴 **La lista nunca
  depende del dibujo**: si el `import()` falla, la sección dice en una línea que no se pudo
  cargar el dibujo y que la lista está completa, y todo lo demás sigue.
- 🔴 **El código del país sale de `ISO_A2_EH`, nunca de `ISO_A2`.** En ese archivo `ISO_A2`
  trae `-99` en Francia, Noruega y Kosovo, y `CN-TW` en Taiwán (visto al hacer fallar la puerta
  del generador). Los que dan `-99` también en `ISO_A2_EH` (Northern Cyprus y Somaliland) se
  escriben con `iso: null`: se dibujan en gris, sin código y sin poder elegirse. **Ninguna tabla
  de corrección a mano.**
- **La Antártida (`AQ`) afuera**: ocupa el fondo del dibujo y nadie hace música ahí. Es la
  única exclusión (176 formas: 174 con código y 2 sin). El `viewBox` sigue siendo el del mundo
  entero, con el (0°, 0°) en el centro: abajo queda una franja vacía, a propósito.
- **Proyección Equal Earth** (Šavrič, Patterson y Jenny, 2018). Conserva las áreas: en un mapa
  pintado por cantidad, Mercator o la equirrectangular agrandan Canadá, Rusia y Groenlandia y
  un color pesa más de lo que vale. Constantes A1 = 1,340264, A2 = −0,081106, A3 = 0,000893,
  A4 = 0,003796 y M = √3/2: **confirmadas contra el código de `equalEarthRaw` de d3-geo** (leído
  de una copia local; la tanda 53 no tenía red para el artículo). Dan ±2,7066 × ±1,3174, y el
  test lo afirma. `viewBox` de 1000 × 486,7.
- **Coordenadas a 1 decimal y en comandos relativos** (`M x y l dx dy … z`). El redondeo va
  sobre las ABSOLUTAS (en décimas, enteras) y los relativos son restas de enteros: no se
  acumula error. Un anillo que el redondeo deja en menos de 3 puntos se omite (pasa con una
  islita de Corea del Norte; el país conserva su forma principal). Relleno `evenodd`: los
  huecos (Lesoto dentro de Sudáfrica) salen bien sin depender del sentido de los anillos.
- **Los cinco cortes son FIJOS**, sobre TODO el historial (el mismo % de la lista): tono 5
  desde el 10 %, 4 desde el 3 %, 3 desde el 1 %, 2 desde el 0,3 % y 1 por encima de 0. No son
  cuantiles ni dependen del máximo: la leyenda se lee en palabras («10 % o más») y un país no
  cambia de color porque otro creció. La cuenta es con enteros (`tonoDe`: décimas × 1000 contra
  total × el corte en décimas de punto). ⚠️ En el borde, la lista redondea a un decimal: un país
  con el 9,99 % va en el tono 4 y la línea de detalle dice «10,0 %».
- 🔴 **Un país sin minutos asignados va «sin datos», aunque tenga artistas sin confirmar**: lo
  «sin confirmar» y lo «sin país» no se pintan en ningún país, igual que en la lista.
  `mapa-mundo.js` solo lee `mapa.paises`; nunca `sinPais` ni `filas`.
- **Lo que no se ve**: un país con minutos sin forma a esta escala (Malta, Singapur, Hong Kong,
  Mónaco, Andorra, Baréin, Barbados…) o con `-99` va en «No se ven en el mapa: …», con su
  nombre de `Intl.DisplayNames`. **Nunca desaparece de la lista**: sigue arriba, con sus minutos.
- **Los colores salen del tema, ninguno escrito a mano.** Los cinco tonos son
  `color-mix(in srgb, var(--color-accent) P%, var(--color-surface))` con P = 33 · 50 · 67 · 83 ·
  100 (`--mm-t1`…`--mm-t5` en `.mapa-mundo`); «sin datos» es `--color-elevated`; los bordes,
  `--color-border`; el texto de la leyenda, el detalle y «no se ven», `--color-text-secondary`
  (nunca el muted). Las proporciones se eligieron para que en Violeta —el preset con menos
  distancia entre «sin datos» y el acento (2,89:1 en total)— los pasos queden parejos. El 1,2:1
  de piso lo puso el encargo de la tanda 53, no es un estándar. Contraste WCAG 2.x (todos
  opacos: no hay alfa que componer), «sin datos»/1 y cada tono con el siguiente:

  | preset | sin datos/1 · 1/2 · 2/3 · 3/4 · 4/5 | contra la tarjeta: sin datos · 1 · 2 · 3 · 4 · 5 |
  |---|---|---|
  | violeta | 1,23 · 1,23 · 1,24 · 1,23 · 1,24 | 1,09 · 1,35 · 1,65 · 2,06 · 2,54 · 3,15 |
  | ámbar | 1,58 · 1,42 · 1,41 · 1,35 · 1,34 | 1,10 · 1,74 · 2,47 · 3,47 · 4,68 · 6,28 |
  | aguamarina | 1,91 · 1,54 · 1,49 · 1,40 · 1,38 | 1,11 · 2,12 · 3,26 · 4,87 · 6,83 · 9,43 |
  | papel | 1,51 · 1,40 · 1,44 · 1,42 · 1,40 | 1,18 · 1,78 · 2,50 · 3,59 · 5,08 · 7,10 |

  Los cinco van en orden en los cuatro (del más parecido a la tarjeta al más fuerte). Lo
  recalcula `tests/mapa-mundo.test.mjs` leyendo las proporciones de la hoja y los colores de
  `PRESETS`: si alguien cambia una proporción o un preset, la tabla se vuelve a medir sola.
  ⚠️ Un tema hecho a mano con el acento muy parecido a la superficie puede no llegar: no se
  vigila (son los colores del usuario).
- **Tocar el mapa escribe en la LÍNEA DE DETALLE, debajo**, no en una caja flotante (en el
  móvil, el dedo la tapa): nombre, minutos, % y artistas; un país sin datos, «sin datos». Con el
  dedo, el `pointerleave` llega al soltar, así que solo el ratón limpia la línea al salir.
  **Clic en un país con datos → su fila de la lista se abre (`<details open>`) y se lleva a la
  vista** (`scrollIntoView`, sin animación); sin datos, solo la línea.
- **Accesibilidad por la lista**: el SVG va con `role="img"` y un `aria-label` («Mapa de tus
  países: N países con minutos», N = los de la lista). **Los países NO son focusables** (serían
  174 paradas de tabulador): la versión accesible del mapa es la lista de países, que ya existe.
- **Mientras busca, sin rehacer el SVG**: el SVG se arma una vez por render y cada repintado (el
  mismo, a lo sumo uno por frame) solo cambia el `data-tono` de los países que cambiaron. Al
  armarse usa la última cuenta del repintado (`st.ultimoMapa`) y no vuelve a llamar a
  `armarMapa`. Medido en el banco con 2.302 artistas sintéticos (Chrome headless, sin reloj
  virtual): ver `fonoteca-migracion/CONTEXTO-TECNICO.md`.
- Sin animaciones nuevas, sin banderas, sin zoom ni arrastre, ninguna librería de mapas.

El banco suma seis puertas (con un artista INVENTADO en Malta y otro con pocos minutos en
Uruguay): al abrir con la caché vacía el SVG está y todo va «sin datos» (0 MusicBrainz, 1
`/me`); al final cada país pintado tiene el tono de la cuenta a mano y los pintados son los de
la lista menos los sin forma; Malta está en la lista y en «No se ven»; clic en un país pintado
abre su fila; con el primer artista resuelto ya hay un país pintado; 0 errores.

### Los nombres y el ritmo (v=306)

La fase 4. No cambia lo que se ve (el mundo, los tonos, la leyenda, la lista): cambia cómo se
calcula la estimación de «lo que falta». **La búsqueda del artista NO cambió**, y eso también es
un resultado. ⚠️ **Desde v=307 hay dos cosas de esta parte que ya no valen tal cual**: la consulta
por alias SÍ se pide, pero como respaldo y no como reemplazo, y la estimación es un rango, no un
número por lo alto. Ver «El alias de respaldo y el rango (v=307)», abajo; lo de acá queda como el
porqué.

**La consulta: medida, probada y revertida.** Hay artistas que se quedan `sin-candidato` aunque
están en MusicBrainz, porque `artist:"…"` **no mira los alias ni el sort-name**: un artista que
cambió de nombre y conserva el viejo como alias, o uno que MusicBrainz escribe con otra
puntuación y tiene la de Spotify como sort-name o alias. `comoCoincide()` ya acepta un alias igual
desde v=302 (lo afirma, como conservación, el caso 14 de `tests/mb-pais.test.mjs`, con un artista
inventado): lo que falla es **la consulta**, no la comparación. Lo midió la tanda 54
(`fonoteca-migracion/mapa/medir-nombres-2026-10-15.mjs` y su JSON):

- `artist:"n" OR alias:"n"` encuentra a los renombrados, pero a un nombre corto y común le quita
  los coincidentes de los 10 primeros (los que salen por nombre Y por alias suman las dos partes y
  se adelantan).
- `artist:"n" OR (alias:"n" AND NOT artist:"n")` (los que salen por nombre puntúan como antes)
  encuentra a los renombrados y conserva ese caso, **pero sobre los 200 de la muestra le quitó el
  país a un artista que lo tenía** (con un apóstrofo en el nombre: con la consulta nueva dejó de
  aparecer en los 10 primeros; el control con la consulta vieja, el mismo día, sí lo encontraba), y
  pasó a varios `unico` a `desempatado` (el mismo país, pero una grabación más por artista). **Por
  la regla de siempre —un país perdido o equivocado se ve igual que uno correcto— se revirtió.** El
  intento entero queda en `fonoteca-migracion/mapa/` (parche y medición) para la tanda que lo
  retome. (v=307 lo retomó: la consulta `artist:"n" OR alias:"n"`, pero **solo detrás** de una
  búsqueda de siempre que no encontró a nadie. El problema era reemplazar, no la consulta.)
- Los que **no arregla ninguna consulta** sin aflojar la igualdad, y no se hace: un nombre que
  MusicBrainz escribe con otro carácter (una letra griega donde Spotify pone `/\`) y sin el de Spotify
  como alias, y uno al que Spotify le agrega un punto final que MusicBrainz no tiene ni como alias.
  Y los que **no están en MusicBrainz** (0 resultados por nombre y por alias): eso no se arregla con
  una consulta. Ninguna tabla de nombres escrita a mano, ninguna corrección por `score`.

**La estimación de lo que falta** (`estimarLoQueFalta`, `util/mapa-escaneo.js`):

- 🔴 **Se ACUMULA entre cargas.** Hasta v=305 usaba los totales de la SESIÓN, y una recarga la ponía
  en cero: la sesión nueva arrancaba sin 503 y prometía menos de la mitad. Ahora lo medido
  (peticiones, 503, artistas, y la suma de la duración de cada artista y de sus cuadrados) vive en
  `mapa_ritmo_v1_<uid>` (`claveRitmo()` de `util/mapa-paises.js`), se guarda en cada respuesta y en
  cada artista resuelto, y la vista lo lee al abrir: recargar o volver sigue desde ahí, y la línea
  se enseña también con la búsqueda a medias, antes de apretar «Seguir». La duración de un artista
  es el tiempo de búsqueda activa desde el anterior (o desde el clic): nunca el que la página estuvo
  quieta. Con el uid también dentro del valor, como la del artista.
- **«Limpiar caché» la BORRA, a propósito** (no está en `CONSERVAR_PREFIJOS`): es una medición, no un
  dato; sin ella la pantalla dice «se estimará cuando se hayan buscado N artistas», que es lo
  correcto, y rehacerla son unos pocos artistas. El cambio de usuario no la toca: va por uid.
- 🔴 **Por lo alto, nunca al centro.** La duración de cada artista varía mucho (un 503 son 10 s de
  espera, y vienen en ráfagas), así que se enseña el extremo alto de lo que pueden sumar los que
  faltan: `media·p + 2·σ·√(p + p²/n)` (p = los que faltan, n = los medidos; es el intervalo de
  predicción de una SUMA: el `p²/n` es lo que no se sabe de la media y el `p`, lo que varía cada
  uno), **redondeado hacia arriba** al minuto. Texto: «Quedan ~N peticiones: unas 3 horas y 50 min,
  calculado por lo alto con el ritmo medido.» (Hasta v=306: desde v=307 esto es la cota alta de un
  rango, con una racha de 503 entera sumada; el texto cambió. Ver abajo.)
- **Nada con menos de 5 artistas medidos** (`MIN_ARTISTAS_ESTIMAR`): con dos o tres duraciones la σ
  no dice nada (un arranque tranquilo da σ≈0).
- El criterio con el que se eligió (lo puso el encargo, **no es un estándar**): desde la primera
  lectura con número, lo enseñado no queda por debajo del 90 % de lo que faltaba de verdad, en
  ninguna lectura. Comprobado REPRODUCIENDO la línea de tiempo de una corrida real ya medida
  (`fonoteca-migracion/mapa/reproducir-estimacion-2026-10-15.mjs`: la función vieja falla, la nueva
  no) y con líneas de tiempo inventadas en `tests/mapa-escaneo.test.mjs` (503 repartidos, una
  recarga a mitad, un arranque sin 503).
- ⚠️ **Lo que no arregla**: un cambio de humor de MusicBrainz (un día con 3 % de 503 y otro con 16 %)
  no lo ve lo medido antes; y si la búsqueda arranca en un tramo tranquilo largo, el primer número
  sale bajo hasta que llega la primera ráfaga. El ritmo, la espera tras un 503, la pausa de 8 y el
  candado **no se tocaron**.

El banco suma dos puertas: cerrar a mitad y volver (otro documento) y la estimación sigue desde lo
acumulado sin apretar nada (no vuelve a «se estimará…» ni baja a la mitad), y «Limpiar caché» borra
`mapa_ritmo_v1_` y conserva los artistas y las áreas.

### El alias de respaldo y el rango (v=307)

La fase 5. El mundo, los tonos, la leyenda, la lista y la cobertura no cambian. Cambian dos cosas:
**cuándo** se le pregunta a MusicBrainz por un alias, y **cómo se enseña** lo que falta.

**El alias, como RESPALDO, nunca como reemplazo.** La búsqueda de siempre (`artist:"…"`,
`queryArtista()`/`urlBusqueda()`) queda **byte a byte igual**. Si da `sin-candidato` (nadie con ese
nombre), `proximoPaso()` pide `{tipo: 'respaldo'}`: **una petición más**, `artist:"…" OR alias:"…"`
con `limit=10` (`queryArtistaConAlias()`/`urlBusquedaConAlias()`), por el mismo bucle, al mismo ritmo y
con el mismo botón. Con su respuesta se clasifica con la **MISMA** regla (`clasificar`, igualdad de
`comoCoincide`), la grabación va con el nombre que pidió el usuario y un `unico` se corrobora igual.
Nada de `score`, de parecido ni de tablas de nombres.

- **Por qué respaldo y no reemplazo.** El caso, inventado: «Faro Viejo» sale `unico`, con su país y
  corroborado, con la búsqueda de siempre; con la consulta por alias puesta EN LUGAR de esa, los que
  salen por nombre y por alias se adelantan y «Faro Viejo» queda fuera de los 10 primeros: pierde el
  país. Es lo que encontró la tanda 54 con un artista de verdad, y por eso lo revirtió. Detrás de un
  `sin-candidato` eso no puede pasar: no hay ningún país que perder.
- 🔴 **La garantía, por construcción**: con `unico`, `varios-mismo-pais`, `desempatado` o `ambiguo`
  en la de siempre, el respaldo **no se pide** y, si el registro lo trajera, **no se lee**. Un artista
  que hoy tiene país, «sin confirmar» o `ambiguo` no puede cambiar por esto. La vigilan
  `tests/mapa-paises.test.mjs` (sección 10: las cuatro clases, con un respaldo que traería a otro) y
  las cuatro puertas vistas fallar (pedirlo siempre, no pedirlo nunca, usarlo también con `ambiguo`,
  volver a pedir la búsqueda entera para un registro viejo).
- **La caché** guarda lo que contestó, recortado como los candidatos: el registro de
  `mapa_artista_v1_<uid>_<nombre>` suma `respaldo` (`null` = no se pidió, `[]` = se pidió y no trajo
  nada) y `respaldoConsultado`. **El prefijo de la clave NO cambió**: cambiarlo dejaría inalcanzable
  lo que ya se buscó. La decisión se sigue recalculando al pintar.
- **Los registros viejos** (v=304-306, sin el campo): uno `sin-candidato` pide **solo** el respaldo,
  nunca la búsqueda otra vez, y mientras tanto cuenta en «Sin buscar todavía» (le falta un paso, como
  a uno a medias). Nada se pide al abrir la vista (la regla de v=261): se pide con «Seguir». Los demás
  registros no se tocan.
- `proximoPaso()` devuelve además `porRespaldo` (para contarlos al medir). «Limpiar caché» sigue
  conservando `mapa_artista_v1_` y `mapa_area_v1_`. El ritmo, la espera tras un 503, la pausa de 8 y el
  candado no se tocaron.

**La estimación, como un RANGO** (`estimarLoQueFalta` → `minutosBajo`/`minutosAlto`;
`textoLoQueFalta`, en `util/mapa-escaneo.js` para poder probar el texto en Node):

- **Cota baja** = `media·p`, hacia abajo (como mínimo 1): lo que tarda si no vienen más 503 de los que
  ya venían.
- **Cota alta** = lo de v=306 (`media·p + Z·σ·√(p + p²/n)`, Z = 2) **más una racha entera**, hacia
  arriba. 🔴 **La racha sale de las constantes, no está escrita**: `RACHA_MS` = la suma de las
  esperas que hace `escanear()` entre el primer fallo y el que dispara la pausa, con `ESPERAS_MS` y
  `FALLOS_PARA_PAUSAR` (hoy 10 + 20 + 40 + 80 + 80 + 80 + 80 s = 390 s: el octavo fallo seguido ya no
  espera, pausa). Si cambia una de las dos, cambia la racha (una puerta lo vio fallar con la racha a
  mano). El 1,2 s del ritmo no se suma: la espera de antes de un reintento es la mayor de las dos.
- **Por qué**: ninguna cota hecha solo con la dispersión de lo ya medido ve venir una racha que
  todavía no pasó, y en los últimos artistas una sola racha es más larga que todo lo que falta (la
  tanda 54 lo encontró reproduciendo su propia corrida: subir la z no lo cubría sin inflar el escaneo
  entero). `Z_ESTIMACION` (2) y `MIN_ARTISTAS_ESTIMAR` (5) no cambiaron, ni el acumulado ni su clave.
- **La condición** (la puso el encargo, es la que promete un rango): desde la primera lectura que
  enseña un rango, **la cota alta no queda NUNCA por debajo del tiempo real que faltaba**. La baja sí
  puede. Comprobada reproduciendo las corridas de las tandas 53 y 54
  (`fonoteca-migracion/mapa/reproducir-estimacion-rango-2026-10-15.mjs`: la función de v=306 falla con
  la de la 54, la de v=307 no) y con líneas de tiempo inventadas en `tests/mapa-escaneo.test.mjs` (la
  forma del problema: un tramo tranquilo largo y una racha al final). ⚠️ No prueba dos rachas seguidas
  en un tramo final corto, ni la pestaña oculta. Y en el tramo final el rango es ancho a propósito
  (la cota alta lleva siempre la racha entera).
- **Texto**: «Quedan ~N peticiones: entre 3 horas y 27 min y 5 horas y 13 min, según cuántos 503 dé
  MusicBrainz.» (si las dos cotas dan el mismo texto, una sola). «Lo que falta se estimará cuando…»
  no cambió.

El banco suma cuatro puertas: un artista inventado renombrado sale con país por el respaldo (pedido
una vez); uno `unico` no lo pide nunca; un registro viejo sembrado pide solo el respaldo al «Seguir»;
y la estimación es un rango también tras recargar.

## 🚪 `#puertas`: puertas de entrada (v=308)

Para cada artista que escuchaste **10 minutos o más**: por qué tema entraste (la primera
reproducción válida), si ese tema **sigue siendo tu top** de ese artista y **cuántos días**
tardaste en escuchar un segundo tema suyo. Ruta `#puertas`, menú General, detrás de «Mapa»,
icono propio (`ICONS.puertas`, una puerta entreabierta: no había ninguno libre que sirviera);
la tarjeta de inicio y la cabecera dicen «Puertas de entrada». Pedido por Ian el 10/10.

| archivo | qué | probado en |
|---|---|---|
| `util/puertas-entrada.js` | PURO: el universo (`universo()` de `mapa-paises.js`, IMPORTADO), «sigue siendo el top», los días y sus textos; desde v=328, el resumen (`resumenPuertas`), el filtro (`filtrarPuertas`, `cuentasPuertas`, `FILTROS`) y la barrita (`anchoBarra`, `maxDias`, `textoMediana`) | `tests/puertas-entrada.test.mjs` |
| `features/puertas.js` | la vista: `loadArtistTracks()`, el candado, el resumen, los chips y la tabla de a 100 | `tests/banco/puertas.html` (en `prepush`) |
| `scripts/gen-stats.py` + `history-processor.js` | los dos campos nuevos de `totals` | `tests/puertas-pipeline.test.mjs` |

**El dato: el pipeline emite CRUDO y el navegador decide** (la regla de v=146).
`history-artist-tracks` sube a **v3** y `totals[a]` suma dos campos al final (append: los seis de
antes no se mueven ni cambian de valor):

- **`[6]` = `[nombre, trackId]` del TEMA DE ENTRADA**: la primera reproducción **válida** del artista
  —con `spotify_track_uri`, sin basura (`is_junk_track`/`isJunkTrack`), `ms_played ≥ 30 s`—, o sea la
  MISMA que fija `[5]`. Se llena en el MISMO sitio del bucle que `artist_first_day`/`artistFirstDay`:
  no puede haber dos definiciones de «primera». `trackId` sin el prefijo `spotify:track:`.
- **`[7]` = `"YYYY-MM-DD"` (UTC) o `null`**: el día de la primera reproducción válida de un tema
  **DISTINTO**. «Distinto» es **otro `song_key`/`songKey`**, no otro id: un remaster o la versión del
  álbum del mismo single NO es un segundo tema. `null` si nunca sonó otro. `[7] ≥ [5]` siempre.
- 🔴 **El desempate**: si dos reproducciones válidas del mismo artista tienen el **mismo `ts`**, gana
  la de **menor `trackId`** (orden de cadena), escrito igual en los dos lenguajes. El orden de
  llegada depende del orden de los archivos y del sort, y un dato nuevo no se deja al azar. No cambia
  `[5]` (el día es el mismo con cualquier desempate).
- El día de la entrada **no** se emite otra vez: es `[5]`.
- 🔴 **Versión, los tres sitios a la vez** (`gen-stats.py`, `history-processor.js`, `history-keys.js`:
  2 → 3) y **`OWNER_PREV_KEYS.artistTracks` VACÍA** (ya lo estaba): el v2 PASA el `sanityCheck`
  (`d => !!d.artists`) y migrarlo pintaría la vista sin los campos, sin fallar y sin avisar (v=157, v=208).
- **Un BYOH importado antes de v=308** tiene su `artistTracks` en `local_<uid>_history_artistTracks`
  **sin** `[6]` ni `[7]` (esa clave no lleva versión). `armarPuertas()` lo detecta (`totals` de menos
  de ocho campos) y la vista dice «Para ver esto, vuelve a importar tu historial», con el botón de
  importar; ni una lista vacía ni una con huecos.
- **Lo que se publica**: `history-artist-tracks.json` está en Pages y en un repo público. Ya publicaba,
  por artista, plays, minutos, la curva por año, el día de la primera escucha y los seis temas top; lo
  nuevo (cuál fue el primero y el día del segundo) es la misma clase de dato, por artista, sin la
  granularidad del diario por día de `#calendario`.

**La vista decide:**

- 🔴 El universo es **`universo()` importado**, no copiado (una regla escrita dos veces diverge, v=219).
  Las filas van en su orden; sin ranking ni ordenar por otra columna (desde v=328, con un filtro: abajo).
- 🔴 **«¿Sigue siendo tu top?»** compara por **`songKey`** el tema de entrada con el **primero de
  `artists[a]`** (el top de la ficha de artista: más plays, a igualdad más minutos). «Sí», o «No:
  ahora «X»» con el top de hoy.
- 🔴 **Los días** entre `[5]` y `[7]` se cuentan sobre las cadenas `YYYY-MM-DD` con `Date.UTC` de las
  partes, nunca con la hora local; el día se enseña con **`fmtDia()`**. 0 → «el mismo día», `null` →
  «solo un tema», si no «N días» (`toLocaleString('es-ES')`).
- **«Sí» / «Ahora: «X»» (v=328; hasta v=327, «Sí» / «No: ahora «X»»)**: «Sí» es una pastilla (`.puertas-pastilla`)
  con el ANILLO del acento y el texto en `--color-text` sobre `--color-surface`: el molde de `.covers-chip.is-on`
  (v=290), **nunca blanco sobre el acento**. Cuando cambió, texto en el secundario: «Ahora: «X»».
- **Paginada**: 100 filas y «Mostrar 100 más» (miles de filas de golpe es mucho DOM). A 600 px o menos
  la tabla se apila: cada fila son DOS renglones (artista y tema de entrada; «¿sigue?» y «hasta el
  segundo tema»), con la etiqueta de cada celda encima (`data-et`).
- 🔴 **El candado es el de `#records`** («pide los DATOS primero»), no el de `#covers`: con BYOH la
  vista se abre con los datos del amigo; sin datos, el cartel de bloqueo de siempre.
- **Abrir cuesta 1 `/me`** (el de `loadOne()`) y 0 de lo demás. Vigencia de ruta después de cada
  `await` (v=195). **Filtrar y «Mostrar 100 más» cuestan 0** (medido en el banco, v=328).

**El embellecimiento (v=328, tanda 74)**. Pedido de Ian del 22/10: «se podría embellecer un poco no? osea está bien que son
datos nada más». **Los datos no cambiaron: cambió cómo se ven.** Todo sale de las MISMAS filas de `armarPuertas()`.

- **El resumen de arriba**, tres tarjetas (`.puertas-resumen`) calculadas por `resumenPuertas(filas)` (pura):
  «**N** de **M** artistas siguen teniendo su tema de entrada como el más escuchado» (`sigue === true`), «**N** te ganaron el
  mismo día: el segundo tema sonó el mismo día que el primero» (`dias === 0`) y «**N días**: la mediana hasta el segundo
  tema (de los K que lo tienen)». 🔴 **La mediana es SOLO de los que tienen segundo tema** (`dias !== null`): un «solo un
  tema» no es un cero. Con N par, el promedio de los dos del medio (`textoMediana`: «2,5 días», con la coma de es-ES); sin
  ninguno, «—». Los números a 30 px en `--color-text`; las etiquetas en `--color-text-secondary` (nunca el muted). **Con el
  JSON del repo** (REAL, contado el 22/10 sin nombres): **2.302** artistas, **1.043** siguen, **603** el mismo día, **343**
  solo un tema, **mediana 40 días** (de 1.959), máximo 2.817.
- **Cada fila con jerarquía**: el artista a 15 px y 700 (protagonista); el tema con la fecha DEBAJO, más chica; la pastilla
  o «Ahora: «X»»; y en «Hasta el segundo tema», el texto de siempre y debajo una **barrita** (`.puertas-barra`, 4 px, hasta
  160 px de ancho) del acento sobre `--color-elevated`, con `aria-hidden="true"` (el número ya está escrito), de ancho
  **`log1p(días) / log1p(máximo)`** (`anchoBarra`): con una escala lineal el que tardó años aplasta a todos contra el cero.
  No sale en «solo un tema»; «el mismo día» es la pista vacía. 🔴 **La escala es la de TODAS las filas** (`maxDias(filas)`),
  no la del filtro: una barrita no cambia de largo por apretar un chip.
- **El filtro de tres chips** (`.puertas-chip`): Todos / Siguen siendo su top / Cambiaron, cada uno con su cuenta
  (`cuentasPuertas`); el elegido con el anillo del acento y `aria-pressed`. Una fila con `sigue: null` solo sale en «Todos».
  🔴 **Filtrar va ANTES de paginar**: elegir un chip vuelve a la primera página DE LO FILTRADO, «Mostrar 100 más» sigue
  sobre lo filtrado y el pie dice «N de M artistas» con M = los del filtro; el orden sigue siendo el de `universo()`. Un
  filtro sin filas: «Ningún artista en este filtro.».
- A 600 px o menos, la fila apilada de siempre (dos renglones), con la pastilla y la barrita; el resumen en una columna,
  con el número a la izquierda de su etiqueta.
- Clases propias `.puertas-…` (`tests/css-clases-duplicadas.test.mjs`, verde); sin animaciones nuevas; las fechas siguen
  con `fmtDia`.

Medido en el banco (SEMBRADO, datos INVENTADOS), contraste peor de la pastilla, las etiquetas del resumen, los chips, sus
cuentas, el día y «Ahora: …» (WCAG 2.x, el fondo compuesto capa por capa): **violeta 6,36 · ámbar 6,20 · aguamarina 6,27 ·
papel 6,51**. A 1366×591 y 390×844, nada desborda.
- 🔴 **SIN marca de «puede ser de antes de tu historial».** Las entradas de la primera semana del export
  podrían ser artistas que ya escuchabas de antes, pero **Ian dijo el 15/10/2026 que antes de 2018 no usaba
  esta cuenta**, así que se toman como reales. ⚠️ **Es una premisa de Ian, no un dato medido**: el
  export no dice cuándo se creó la cuenta. Si algún dato la contradice, la vista tiene que cambiar
  (anotado en `PENDIENTES.md`, igual que un amigo, que sí podría tener la cuenta más vieja que su export).

Un ejemplo, INVENTADO: «Banda Inventada» sonó por primera vez con «Tema Uno» un 30 de enero (`[5]`),
el single y su remaster son el mismo tema, y el 2 de febrero sonó «Tema Dos» (`[7]`). Fila: «Tema
Uno · 30 ene» · si su top de hoy es «Tema Uno - Remastered», «Sí»; si es «Tema Dos», «Ahora: «Tema
Dos»» (hasta v=327, «No: ahora «Tema Dos»») · «3 días».

**Lo que quedó AFUERA, y por qué:**
- 🔴 **El ranking de «los temas que te abrieron más artistas»** (colaboraciones): **el export trae UN
  artista por reproducción** (`master_metadata_album_artist_name`). Una colaboración no abre tres
  artistas en el dato: abre uno. No se puede hacer bien y no se hace a medias.
- 🔴 **«Artistas de un solo tema de entrada que después explotaron»**: no está definido qué es
  «explotar», y no se define a ojo.
- La ficha de artista no muestra el tema de entrada (otro encargo, si Ian lo quiere). El detalle por
  día de IndexedDB no se usa (depende de que Ian lo cargue a mano).

Guardas: `tests/puertas-pipeline.test.mjs` (los dos pipelines sobre las mismas reproducciones
inventadas, la sección UTC también con `TZ` de Buenos Aires, la versión en los tres sitios y la
conservación de los seis campos viejos); `tests/puertas-entrada.test.mjs` (la cuenta de la vista,
con `TZ` de Buenos Aires; desde v=328, el resumen con N par e impar, sin los de «solo un tema», sin
ningún segundo tema, el filtro con su cuenta y la barrita; rojo contra v=327); el banco
`tests/banco/puertas.html` + `puertas-caso.html` + `puertas-datos.mjs` (la app ENTERA en nueve
iframes; `puertas-caso.html?uid=owner&foto=1[&tema=papel]` es el instrumento de la captura sembrada, y
`window.__ponerTema(id)` aplica un preset). v=328 suma las puertas 8 (el resumen = la cuenta a mano:
7 de 10, 1, 2,5 días), 9 (cada chip a su cuenta, y con 260 artistas mezclados «Mostrar 100 más» sobre
lo filtrado: 100 → 173; filtrar = 0 peticiones), 10 (el contraste en los cuatro presets) y 11 (sin
desborde a 1366×591 y 390×844); contra v=327, rojas desde la 2 (el «No: ahora») y la 8. Capturas:
`fonoteca-migracion/driver-capturas-puertas-t74-2026-10-22.mjs`. `scripts/verificar-rehorneado.py` suma `--permitir-en ARCHIVO
REGEX` para el rehorneado de un JSON que TIENE que cambiar. Medición y paridad sobre el export real
en `fonoteca-migracion` (`medicion-puertas-*-2026-10-15.*`).

## ✅ `#menos-salteas`: las que menos te saltas (v=342)

La salida que quedó de «las infalibles» (la tanda 69 midió la definición de Ian y daban **0**). Ian, el 25/10: «bueno
hagamos ese entonces». Ruta `#menos-salteas`, menú General, detrás de «Puertas de entrada», icono propio
(`ICONS.menossalteas`, la «badge-check» de Lucide: ninguna otra ruta la usa). Tarjeta de inicio y cabecera: **«Las que
menos te saltas»** (es-ES peninsular; «Las que menos salteas» quedó descartada por el encargo).

| archivo | qué | probado en |
|---|---|---|
| `util/menos-salteas.js` | PURO: la vara, la agrupación por `gid`, el orden, los nombres y los textos | `tests/menos-salteas.test.mjs` |
| `features/menos-salteas.js` | la vista: el candado, los cuatro carteles, la lista de a 25 y la ficha | `tests/banco/menos-salteas.html` (en `prepush`) |
| `scripts/gen-stats.py` + `history-processor.js` | los dos campos nuevos de `tracks[id]` | `tests/menos-salteas.test.mjs` (sección 3) |

**La regla (decidida ANTES de mirar el dato):**

- **Salto** = la definición única de v=291 (`skipped === true || (fwdbtn && ms < 30 s)`), sobre las crudas deduplicadas
  con uri y sin basura. **Completa** = `trackdone` que **no** es salto. Un `endplay`, un `logout` o un `fwdbtn` de 30 s o
  más sin `skipped` no suman a nada.
- **Solo desde el 15/10/2022 a las 00:00 UTC** (`CORTE_SKIPPED` en `gen-stats.py`; en JS, `PRIMER_SKIPPED_TRUE` de
  `util/corte-saltos.js` + `T00:00:00Z`, importado). Antes el export trae `skipped: false` en todas las filas.
- **El mismo tema** = el `gid` (el `songKey` del pipeline), como `#skips`. La fila se enseña con el id del grupo con más
  reproducciones desde el corte (a igualdad, el menor id).
- **Porcentaje** = saltos / (completas + saltos). **Entra** con completas ≥ 10 y porcentaje ≤ la mitad de
  `lineaBaseSaltos(years).pct` (IMPORTADA; 67,9 con el export de octubre → la mitad, 33,95).
- 🔴 **La comparación es en enteros**: `2000 × saltos ≤ round(base × 10) × (completas + saltos)`. En coma flotante
  14 / 125 × 100 = 11,200000000000001 y un 11,2 % justo (base 22,4) quedaba fuera.
- **Orden**: porcentaje de menor a mayor (comparado en cruz, en enteros) y, a igualdad, completas de mayor a menor.

**El dato: `history-skip-stats` v5.** `tracks[id]` suma **dos enteros al final** (append; `skips.js:221` desestructura
los cinco primeros y no se entera): `[ok, skip, fwd[], close[], gid, completas, saltos]`, **por id**; la agrupación la
hace el navegador. El filtro de emisión NO cambió (`total ≥ 1 or cierres`). Medido (REAL): de los 37 grupos que pasan,
**0** pierden un id por ese filtro; en todo el JSON, los ids que no se emiten llevan 1.811 saltos desde el corte que no
están en el horneado (130.158 contados en el export, 128.347 emitidos), ninguno de un grupo que entra.

- **Versiones, las tres a la vez**: `SKIP_STATS_VERSION` 4 → 5 (`gen-stats.py` y `history-processor.js`), `SKIP_VERSION`
  5 → 6 (`history-keys.js`), `OWNER_PREV_KEYS.skip` **vacía** (ya lo estaba; vive en `features/history-data.js`).
- 🔴 **La guarda de `loadSkipStats()` se queda en `>= 4`, A PROPÓSITO.** El encargo decía subirla a 5 «si hace falta», y
  no hace falta: los dos campos van al final y un v4 le sirve entero a `#skips`. Subirla se probó y **dejaba sin `#skips`
  a un amigo con un historial importado antes** (el v4 llegaba como `null`): el caso H2 del banco `copia-importar` (que
  siembra justo eso) se colgaba, 3 de 3, y volvió a verde al bajarla. El comentario de `history-processor.js` («tiene que
  ir a la par del guarda») solo obliga a guarda ≤ versión. ⚠️ **Si algún día se cambia el `gid`, ahí sí hay que subirla**
  (la regla de v=270/v=271).
- **Un BYOH viejo en `#menos-salteas`**: llega con `tracks[id]` de cinco campos, `faltanCampos()` lo detecta y la vista
  dice «Para ver esto, vuelve a importar tu historial», con el botón. Sin `skip` y con historial propio
  (`hasLocalHistory()`), lo mismo; sin nada, el cartel de `#records`. El dueño no corre ese riesgo: su import solo escribe
  `days` (lo afirma el caso E de `copia-importar`).
- Rehorneado con la copia y `verificar-rehorneado.py --permitir-en history-skip-stats.json '.*'`: 110.111 rutas
  distintas, todas en ese archivo. `gen-stats.py` reescribió los otros seis por el `generated_at`: restaurados desde la
  copia, los diez restantes de `src/data/` idénticos byte a byte (`listening-history.json` en `53011e62…`).
- **Paridad Python/JS sobre el export real** (REAL, 27/10): 55.055 ids de 55.055, **0 diferencias** en `[5]`/`[6]` y 0
  en los cinco de antes; Σ completas 54.329 y Σ saltos 128.347 en los dos.

**Lo medido antes de construir** (REAL, `tmp-t90/medir.py`, sin red): **37 grupos pasan la vara**. Completas de los que
entran: mínimo 10, mediana 16, máximo 40; porcentaje: mínimo 16,0, mediana 28,6, máximo 33,3; ninguno con 0 saltos.

| completas | ≤ 25 % | ≤ la mitad de la base (33,95) | ≤ 50 % |
|---|---|---|---|
| ≥ 5 | 47 | 107 | 554 |
| ≥ 10 | 8 | **37** | 251 |
| ≥ 20 | 3 | 12 | 69 |

**La vista:**

- Arriba: «Temas que escuchaste enteros al menos 10 veces desde el 15/10/2022 y que saltas como mucho la mitad que tu
  promedio (67,9 %).». 🔴 **El «N %» es el promedio (la línea base), no su mitad**: la mitad de 67,9 es 33,95 y con un
  decimal no hay forma limpia de escribirla. La fecha sale de `PRIMER_SKIPPED_TRUE`.
- Lista numerada, **top 25** y «Mostrar 25 más» (0 peticiones). Cada fila: puesto, tema, artista, «N enteras, M
  saltadas» (singular cuando toca) y el porcentaje con un decimal en es-ES («28,6 %», espacio duro). Tocar el tema abre
  `openTrackCard`. Sin gráficos ni animaciones; clases propias `.menos-salteas-…`; a 600 px o menos las cuentas bajan
  debajo del artista.
- Vacía: «Todavía no hay temas que cumplan esto.». Sin dos años con los saltos anotados: «Tu historial no tiene dos años
  con los saltos anotados: no puedo calcular tu promedio.».
- 🔴 **Los nombres NO están en ningún JSON horneado por id** (el `meta` se sacó por peso en v=146;
  `history-track-plays` y `history-track-detail` no los traen). Salen, sin pedir nada, de: (1) la caché de me gusta
  (`getBestAvailableLikes()` **sin** `allowFetch`, lo que usa `#skips`) y (2) los seis temas top por artista de
  `history-artist-tracks`. **Con solo (2), 5 de los 37 grupos REALES quedan sin nombre** (puestos 6, 11, 12, 19 y 24); con
  la caché de me gusta de Ian no se midió (su IndexedDB no se lee). Un grupo sin nombre se enseña igual, en su sitio, con
  «Sin nombre en tus datos» y la ficha por id: sacarlo cambiaría el ranking en silencio.
- **Abrir cuesta 1 `/me`** y 0 de lo demás (medido en el banco). ⚠️ **Las dos primeras cargas van EN SERIE**:
  `getCurrentUserId()` (`api.js`) memoiza el id pero no la promesa, y `loadSkipStats()` + `loadHistoryStats()` con
  `Promise.all` y el `/me` frío pedían **2** `/me` (visto rojo en el banco). Vigencia de ruta después de cada `await`.

Guardas: `tests/menos-salteas.test.mjs` (58: la vara con sus bordes —9/10 completas, el 30 % justo, el 11,2 % de coma
flotante, el 14/10/2022 a las 23:59:59 que no cuenta y el 15/10 a las 00:00:00 que sí—, `trackdone` con `skipped`,
`fwdbtn` de 10 s y de 40 s, `endplay`, el `gid`, los dos pipelines sobre las mismas reproducciones INVENTADAS, las
versiones en los tres sitios, la guarda en 4, `OWNER_PREV_KEYS.skip`, el corte de Python = el de JS, el horneado v5, el
orden, los textos y los nombres; **rojo contra v=341 en 21**) y el banco `tests/banco/menos-salteas.html` +
`-caso.html` + `-datos.mjs` (en `prepush`; abrir = 1 `/me`, la lista del owner = la cuenta a mano, 25 → 50 → 60 con
0 peticiones, amigo v5 / viejo / pocos / sin datos, la ficha, salir a mitad sin escribir, sin desborde a 1366×591 y
390×844; 5/5, 6.809-7.110 ms de reloj virtual, corre con el defecto de 45 s). `tests/likes-cache-policy.test.mjs`
afirma `history_skip_stats_v6`.

## 🔎 `#generos`: buscar los géneros de tu historial (v=313) y enseñarlos (v=314)

La primera mitad de la vista de géneros (tanda 61): el escaneo que llena el almacén de la tanda 60 con las etiquetas
de Last.fm de **todos los artistas del historial**, con su botón, como «Buscar países» del mapa. Ruta `#generos`, menú
General, detrás de «Puertas de entrada», icono propio (`ICONS.generos`, dos etiquetas superpuestas: la «tags» de Lucide;
la de `#genre` es una sola etiqueta), tarjeta de inicio y cabecera «Tus géneros». 🔴 **Enseña dos secciones y nada
más**: «Cuánto se sabe» y «La búsqueda». **Ningún género, ningún top, ningún porcentaje por género, ninguna lista de
etiquetas**: eso es la tanda 62, con la regla que salga de la medición (ver «Last.fm, medido (tanda 61)», abajo).
`#genre` (la vista vieja, sobre los me gusta) no se tocó. ⚠️ **Desde v=314 enseña tres secciones** («Cuánto se sabe»
con cinco filas, «Tus 10 géneros» y «La búsqueda», que no cambió): ver «Los géneros (v=314)», más abajo. Lo de esta
parte sigue valiendo para el escaneo, que no se tocó.

| archivo | qué | probado en |
|---|---|---|
| `util/generos-escaneo.js` | el bucle (`escanearGeneros`), con la red, el reloj, el guardado y el candado INYECTADOS; `yaBuscado`, `clasificar`, `urlEtiquetas`, `armarCobertura`, `conCandado` (el suyo), `claveRitmo`, `textoLoQueFalta` | `tests/generos-escaneo.test.mjs` (Last.fm, reloj y artistas de mentira, con el almacén de verdad) |
| `util/generos-artista.js` | suma `filtrarEtiquetasLastfm` (el `count >= 5`, sacado de `getArtistTopTags` sin cambiar una coma), `registro(nombre)` en el almacén y un cuarto argumento opcional de `guardar` (campos de más para el registro de esa fuente) | ídem y `tests/generos-artista.test.mjs` (sin tocar) |
| `api/lastfm.js` | `getArtistTopTags` importa el filtro; `setCachedTags(nombre, tags, fuente, extra)`; `registroEtiquetas(nombre)` | ídem |
| `features/generos.js` | la vista: enchufa `fetch`, IndexedDB, `navigator.locks` y `setTimeout`, y pinta | `tests/banco/generos-escaneo.html` (en `prepush`, el decimonoveno) |

- **El universo es `universo()` de `mapa-paises.js`, importado** (≥ 10 min, por minutos): los artistas del HISTORIAL,
  no los de los me gusta. Solo se leen `totals[a][1]` y los nombres: un historial importado antes de v=308 sirve igual.
- 🔴 **El candado es el de `#records`/`#mapa`/`#puertas`** («pide los datos primero»): con BYOH se abre con los datos
  del amigo; sin datos, el cartel de bloqueo de siempre, **sin botón de buscar**.
- 🔴 **Abrir la vista NO le pide nada a Last.fm** (la regla de v=261). Abrir cuesta el `/me` de `loadOne()`;
  `cargarEtiquetas(await getCurrentUserId())` va por el memo. El escaneo arranca **solo** con el botón («Buscar
  géneros», «Seguir», «Parar»).
- 🔴 **Si `cargarEtiquetas()` falla, la vista LO DICE y no ofrece buscar.** Con el almacén sin cargar `guardar()` no
  escribe, y enseñar «0 con etiquetas» sería un resultado de dominio tapando un error de la app (v=154). El error
  crudo va a `console.warn` y no se pinta ninguna fila. 🟩 Desde v=341 `#genre` hace lo mismo (tanda 86).
- 🔴 **«Ya buscado»** (`yaBuscado`, una sola función pura): `fuentes.lastfm` no es `null` (aunque sea `tags: []`), **o**
  `fuentes.migrado` trae **al menos una** etiqueta. Si no, se le pide a Last.fm. Un `migrado` con `[]` se vuelve a
  pedir: pudo ser el `[]` de MusicBrainz de un `limit=1` a ciegas (el blob viejo no decía de qué fuente era) y no se
  sabe. `musicbrainz` y `statsfm` solos no cuentan. Lo que ya trajo `#genre` desde Last.fm cuenta y no se vuelve a pedir.
- **La consulta es la de `getArtistTopTags`**: `artist.gettoptags` + `autocorrect=1`, la key de `getKey()`,
  `format=json`, **sin ninguna cabecera propia**. El filtro (`count >= 5`) es **una sola función**,
  `filtrarEtiquetasLastfm`, importada por los dos (v=219). Lo que devuelve `getArtistTopTags` no cambió (el test lo
  afirma de conservación).
- **Se guarda con `setCachedTags(nombre, tags, 'lastfm', { artista })`**: `artista` es el nombre que devolvió Last.fm
  (`toptags['@attr'].artist`), un campo opcional del registro de esa fuente. 🔴 **La decisión (`getCachedTags`,
  `decidirEtiquetas`) NO lo lee**: es para que la 62 decida si un autocorrect que cambió el nombre vale. Un registro sin
  ese campo (los de `#genre`) se lee igual.
- **Qué se guarda y qué no** (`clasificar`: si el cuerpo trae `error`, manda el código, sea cual sea el status):
  - un 200 con `toptags` → sus etiquetas filtradas (puede ser `[]`);
  - **«no encontrado» (error 6, que Last.fm manda con HTTP 200) → `tags: []`**: es una respuesta definitiva;
  - 🔴 **un 29 (cuota), un 5xx, un 429, un corte de red, los temporales 8/11/16 o un 200 sin `toptags` NO se guardan
    nunca**: se espera y se reintenta el MISMO artista con `esperaTrasFallo` del mapa (10, 20, 40, 80 y 80 fijos), y
    `FALLOS_PARA_PAUSAR` (8) seguidos sin una respuesta pausan solos («Last.fm no contesta ahora…»);
  - **un 10 o un 26 (la key) paran TODO**, sin guardar esa respuesta: «La clave de Last.fm no funciona (código N)…».
    ⚠️ **Sin link**: en la app no hay dónde cargar una key propia (los campos de `#genre` y `#similar` solo salen sin
    ninguna key, y con la del código siempre hay una); anotado en `PENDIENTES.md`;
  - cualquier otro código o 4xx es del artista: «no se pudo consultar» en la sesión, sin guardar, y se sigue.
  - Si la IndexedDB no escribe (`guardar` da `false`), el escaneo para (`no-guarda`): seguir sería gastar peticiones.
- **El ritmo**: una petición por vez y **1.000 ms como mínimo entre comienzos** (`INTERVALO_MS`). Las condiciones de
  la API no dan un número y la medición de la tanda 61 no vio ni un error a ese ritmo: nada obliga a ir más lento, y
  no se va más rápido (lo puso el encargo). **Retomable**: cada respuesta buena se guarda ANTES de la siguiente.
- **Una sola búsqueda a la vez**: `navigator.locks` con `fonoteca-generos-escaneo` (no el del mapa: son dos fuentes).
  `conCandado` del mapa tiene el nombre fijo adentro, así que este módulo tiene el suyo (las mismas seis líneas). Con
  el candado en la mano se relee lo guardado: el `Map` del almacén de esta pestaña no ve lo que escribió otra.
- **Al salir de la ruta el escaneo para**: el `teardown` aborta la señal (eso corta la petición en vuelo; sin él, una
  colgada queda viva con el candado tomado) y el bucle pregunta por la vigencia después de cada `await` (v=174).
  Ninguna escritura al DOM después de salir. Las esperas no van encadenadas: antes de cada `fetch`, como mucho una.
- **Importado de `mapa-escaneo.js` tal cual**: `esperaTrasFallo`, `FALLOS_PARA_PAUSAR`, `peticionesPorMinuto`,
  `ritmoVacio`/`ritmoDesde`/`sumarPeticion`/`sumarArtista`, `estimarLoQueFalta`, `MIN_ARTISTAS_ESTIMAR` y
  `duracionCorta`. **No** se importan, y por qué: `escanear()` (es de MusicBrainz), `conCandado` (el nombre fijo) y
  `textoLoQueFalta` (dice «503 dé MusicBrainz»; el de acá dice «fallos dé Last.fm» con la misma `duracionCorta`).
  Como las esperas y la pausa son las mismas, **la racha que suma la cota alta (`RACHA_MS`, 390 s) es la misma que
  hace este bucle**. Ningún archivo del mapa cambió y su banco sigue en verde.
- **La estimación**: la del mapa, como un rango, con lo ACUMULADO en **`generos_ritmo_v1_<uid>`** (uid en la clave y
  dentro del valor). **«Limpiar caché» lo BORRA** (no está en `CONSERVAR_PREFIJOS`: es una medición); las etiquetas
  (`generos_artista_v1_`) se conservan, como desde v=312. Con menos de 5 artistas medidos, «se estimará cuando…».
- **«Cuánto se sabe»** (`armarCobertura`; ⚠️ **cinco filas desde v=314**, ver abajo): cuatro filas que **suman exactamente** los minutos de todo el historial (en
  décimas, enteras): con etiquetas (alguna fuente con al menos una: también lo de `#genre` y lo migrado) · Last.fm
  dice que no tiene (buscado y vacío) · sin buscar todavía · menos de 10 min; cada una con artistas y minutos
  (`toLocaleString('es-ES')`). Un artista con etiquetas SOLO de MusicBrainz o stats.fm va en «con etiquetas» y el
  escaneo igual lo pide (no está «ya buscado» en Last.fm).
- Repintado a lo sumo una vez por frame (rAF con un `setTimeout` de respaldo), solo las secciones que cambiaron, los
  botones en la suya. Las piezas de texto y la tabla son las del mapa (`.mapa-h2`, `.mapa-filas`, `.mapa-num`…, que
  son presentación); el contenedor `.generos` es suyo. Secundario en `--color-text-secondary`; sin animaciones nuevas.
- 🔴 **Lo que NO hacía en v=313** (desde v=314 enseña los géneros y lee el `artista`: ver abajo): ningún género, ningún top, ningún porcentaje por género; no le pregunta nada a MusicBrainz ni
  a stats.fm; no completa con otra fuente lo que Last.fm no tiene; no usa el `artista` del autocorrect para nada.
- **El costo**: abrir = **1 `/me`** (+1 del arranque) y **0 a Last.fm**; «Buscar géneros»/«Seguir» = **1 petición por
  artista** del universo sin buscar (más los reintentos), a 1 s, **0 a Spotify** (ver la tabla de costos).
- ⚠️ **La pestaña oculta NO está verificada** (como en `#mapa`): la pantalla pide dejarla a la vista y enseña el ritmo.

Guardas: `tests/generos-escaneo.test.mjs` (55: «ya buscado», qué se guarda y qué no, los reintentos con
`esperaTrasFallo`, la pausa, la key, el ritmo, retomable, las cuatro filas a mano, el filtro único y la conservación
de `getArtistTopTags`; rojo contra v=312) y el banco `tests/banco/generos-escaneo.html` + `-caso.html` + `-datos.mjs`
(historial, etiquetas y Last.fm INVENTADOS; el Last.fm vive en la madre): A abrir = 0 a Last.fm en 5 s de reloj y 1
`/me`, también al volver y tras recargar; B pide exactamente los que faltan (con el migrado vacío), una respuesta
definitiva por artista, y las filas a mano; C con 29 y 503 en un patrón fijo termina sin guardar ningún fallo; D
recargar a mitad no repite nada; E salir aborta la petición en vuelo y deja 0 en 30 s; F dos iframes; G «Limpiar caché»;
H la IndexedDB rota → lo dice y sin botón; I a 390 px no desborda. Las cuatro puertas vistas fallar en una copia
(abrir arranca, «ya buscado» ignorado, la cuota guardada como `[]`, el teardown sin abortar). `generos-escaneo-caso.html?foto=1`
es el instrumento de las capturas sembradas (conductor en `fonoteca-migracion/driver-capturas-generos-2026-10-17.mjs`).

### Last.fm, medido (tanda 61)

Medido el 17/10/2026 desde Node, con la consulta de la app, sobre una muestra de 51 artistas del historial (la regla y
el detalle, con los nombres, en `fonoteca-migracion/generos/`; acá no va ninguno). REAL.

- **Lo que dicen las condiciones** (`https://www.last.fm/api/tos`, cláusula 4.4, textual): «Rate Limit: Last.fm sets
  and enforces limits on use of the API to prevent abuse and ensure reliability of service (e.g. limiting the number of
  API requests that you may make or the number of users you may serve), in our sole discretion.» **No dan un número**
  (ni por segundo, ni por IP, ni promediado). La 4.3.4 pide «implement suitable caching in accordance with the HTTP
  headers» y pone un tope de 100 MB de datos guardados («Reasonable Usage Cap»).
- **Los códigos** (`https://www.last.fm/api/errorcodes` y `https://www.last.fm/api/show/artist.getTopTags`): 6
  «Invalid parameters», 8 «Operation failed … Please try again», 10 «Invalid API key», 11 «Service Offline … Try again
  later», 16 «temporary error … Please try again», 26 «Suspended API key», 29 «Rate limit exceeded - Your IP has made
  too many requests in a short period». **«No encontrado» llega como HTTP 200 con `{"error": 6, "message": "The artist
  you supplied could not be found"}`** (medido con un nombre inventado).
- **El ritmo y la red**: 51 de 51 en 200 a una por segundo (60,75 por minuto), 0 errores, 0 reintentos; latencia
  198 / 233 / 281 / 474 ms (mín. / mediana / p90 / máx.). **`access-control-allow-origin: *` en todas**: el navegador
  puede pedir.
- **La forma de las etiquetas**: **como mucho 10 por artista**, con la primera en `count` 100; el `count >= 5`
  dejó afuera 176 de las 427 que vinieron (se quedan 251: 4,9 por artista). 50 de 51 con al menos una ≥ 5 (el que no, sin ninguna: 200 con `tag: []`).
  Al leerlas de a una (una LECTURA de la sesión, no un dato medido): en 12 de los 50 la primera **no es un género**
  (un país o una ciudad, «dj», un instrumento, basura como un número de fax o un lote de un programa); aparecen
  nacionalidades en minúscula y mayúscula y como país («canadian»/«canada», «spain»/«spanish»), décadas («80s»),
  «female vocalists», etiquetas personales («5 stars», «my ladies»), el nombre de OTRO artista o de un grupo, y
  sinónimos que la mezcla no junta («hip-hop»/«hip hop», «drum and bass»/«dnb»/«drum n bass»). «seen live» no salió.
- **El autocorrect**: en 9 de 51 el nombre devuelto difiere del pedido; 8 son solo mayúsculas y 1 es **otro nombre**
  (y sus etiquetas, las de otro artista). Por eso se guarda `artista`, y la decisión todavía no lo lee.
- **La proyección (no es una medición del escaneo entero)**: a 1 s por artista, el universo entero (2.302 artistas
  con ≥ 10 min el 17/10) son unos 38 min sin ningún fallo, ~45 min con una racha entera; menos los que ya estén
  guardados en el navegador de quien busque.

### Los géneros (v=314)

La segunda mitad (tanda 62): **qué se enseña** con lo que el escaneo de la 61 ya guarda. El escaneo no cambió
(`escanearGeneros`, `yaBuscado`, `clasificar`, `urlEtiquetas`, el ritmo, las esperas, la pausa, el candado, el teardown y
la estimación, byte a byte: `tests/generos-regla.test.mjs` compara el `sha256` del texto de cada función con el de v=313).
Tampoco `decidirEtiquetas`, `mezclarEtiquetas`, `leer`, `filtrarEtiquetasLastfm` ni el almacén.

| archivo | qué | probado en |
|---|---|---|
| `util/generos-regla.js` | PURO, sin red: `NO_ES_GENERO`, `PATRONES_NO_GENERO`, `SINONIMOS`, `esGenero`, `canonico`, `generosDeArtista` (los géneros de un artista y por qué no tiene) y `armarGeneros` (por género: minutos, artistas, %) | `tests/generos-regla.test.mjs` |
| `util/generos-escaneo.js` | `armarCobertura` cambia EN EL LUGAR: cinco filas, decidiendo con `generosDeArtista` (`pendientes` sale igual que en v=313, de `yaBuscado`) | ídem y `tests/generos-escaneo.test.mjs` (los dos asserts de las filas, de cuatro a cinco) |
| `features/generos.js` | «Tus 10 géneros», «Ver todos (N)» y los artistas de cada género de a 100 | `tests/banco/generos.html` (en `prepush`, el vigésimo) |

Las decisiones, y por qué:

- 🔴 **Qué es un género sale de lo que midió Last.fm, no de la primera etiqueta.** En la 61, en 12 de 50 artistas la
  primera no era un género. Cuentan **todas** las etiquetas que ya pasan el `count >= 5` de siempre, **menos** las de
  `NO_ES_GENERO` (escrita a mano, en minúsculas) y las que cazan los `PATRONES_NO_GENERO`, pasadas por `SINONIMOS` a
  una forma canónica y **sin repetir** (un artista con «hip-hop» y «hip hop» cuenta una vez, en «hip hop»). **Ningún otro
  corte de `count`** («solo las de 50 o más» sería un número inventado).
- 🔴 **Las listas las escribió la sesión LEYENDO las etiquetas de a una**, nunca un modelo de lenguaje, nada bajado ni
  generado. Cada entrada dice de dónde sale: `[61: n · 62A: n · 62B: n]` (en cuántos artistas de cada muestra) o
  `[como X]` (no se vio y se agregó por ser de la misma clase que X: las **sospechosas**, 27).
- 🔴 **Qué hay en la lista y qué no** (el repo es público): solo lo **genérico**: países, gentilicios, ciudades y
  regiones, instrumentos y cómo suena («piano», «acoustic», «instrumental»), quién canta («female vocalists»), etiquetas
  personales, oficios y formatos («seen live», «dj», «producer», «podcast»…). Las décadas, las notas («5 stars»), las
  listas personales («my …»), la basura con `_`, con cuatro dígitos seguidos o de cinco palabras o más van como
  **patrones**, cada uno con su fuente y sin el texto que lo motivó. **Los nombres propios (otro artista, un grupo, un
  colectivo, un programa) NO se escriben y se quedan contando como género**: es un defecto conocido. ⚠️ El encargo decía
  que son géneros de uno o dos artistas que no llegan al top: **en la mitad B de la medición uno llegó al puesto 10 del
  top de la muestra** (de un solo artista con muchos minutos). En el historial entero no está medido. Y ninguna regla
  del tipo «si se llama como un artista de tu historial no es un género»: hay artistas que se llaman como un género.
- **Los sinónimos son variantes de ESCRITURA del mismo nombre** (`hip-hop`/`hip hop` → `hip hop`, como lo escribe la
  RAE; `dnb`/`drum n bass` → `drum and bass`; `synth pop` → `synthpop`; `rhythm and blues`/`r&b` → `rnb`; y seis
  más). Nada de agrupar subgéneros en un padre: `rap` y `hip hop`, `trap` y `hip hop`, `house` y `dance` siguen aparte.
- 🔴 **Los minutos NO se reparten**: cada artista suma sus minutos ENTEROS a CADA uno de sus géneros (repartir por el
  `count` sería inventarse pesos), y el % de un género es sobre **todo el historial** (también los de menos de 10 min),
  como el mapa. **Los porcentajes suman más de 100**, y la pantalla lo dice en una línea. Los «sin buscar todavía» no
  están en ningún género y no se reparten; con la búsqueda a medias, otra línea lo dice.
- 🔴 **El autocorrect que devuelve OTRO artista no cuenta.** Si `fuentes.lastfm.artista` existe y, con
  **`normalizarNombre` importado de `util/mb-pais.js`** (una sola; `tests/mb-pais.test.mjs` suma `generos-regla.js` a
  los que la importan), no es el nombre pedido, lo de Last.fm de ese artista no se usa (se decide sobre una copia con
  `lastfm: null`) y va a «Last.fm dice que no tiene». Lo de otras fuentes sigue valiendo. Sin `artista` (lo de `#genre`,
  lo migrado), como siempre. En la medición de la 62, 3 de 196 devolvieron otro artista (16 de 19 cambios eran solo mayúsculas).
  🟩 **Desde v=316 (tanda 65) «el mismo» lo decide UNA regla, `mismoArtistaAutocorregido(pedido, devuelto)`
  (`util/autocorrect-lastfm.js`), que comparte con el horneado del mapa de artistas.** Sin `devuelto` o igual según
  `normalizarNombre`: el mismo. Si no, el mismo **solo si** las dos **claves de escritura** son iguales y no vacías:
  `normalizarNombre` → cada `$` a `s` → cada `&` a ` and ` → fuera todo lo que no sea letra, número o espacio
  (`/[^\p{L}\p{N} ]/gu`) → fuera un `the ` del principio → espacios colapsados. **Nada más**: ni tablas de nombres, ni
  distancia de edición, ni `score`, ni el `mbid`. Es una regla de escritura del mismo nombre, como `SINONIMOS`: un
  autocorrect que cambia el NOMBRE («Los X» → «X», un dúo por su nombre corto, una sigla por otra) **sigue descartado**,
  aunque sea el mismo artista (el precio de no aceptar a ciegas; los que se pierden, con sus minutos, en `PENDIENTES.md`).
  Sobre los 42 autocorrects a otro nombre del escaneo de la 64: **17 aceptados y 25 descartados**; entre los aceptados,
  el 4.º artista más escuchado, que con la regla vieja iba a «no tiene» y ahora tiene sus 6 géneros (REAL, sin red, sobre
  el registro guardado). ⚠️ La regla no sabe si dos artistas que se escriben igual son el mismo: los dudosos de la
  lectura están en `PENDIENTES.md`. ⚠️ Y no arregla el «+»: Last.fm devuelve «A + B» como «A   B» (tres espacios) y con
  0 similares y 0 etiquetas; aceptarlo no le da nada propio. `generos-regla.js` ya no importa `normalizarNombre` (la usa
  a través de la regla; `tests/mb-pais.test.mjs` cuenta `autocorrect-lastfm.js` en su lugar). La decisión se recalcula
  al pintar: no hace falta volver a pedir nada (el registro guardado ya trae el `artista`).
- ⚠️ **De qué fuentes salen las etiquetas**: de `decidirEtiquetas` de siempre (todas las fuentes del registro, mezcladas):
  lo mismo que lee `#genre`. **Eso incluye lo que `#genre` trajo de MusicBrainz con su `limit=1` a ciegas y lo migrado de
  fuente desconocida**: defecto conocido (en `PENDIENTES.md`), no se arregló.
- ⚠️ **Un import circular a propósito**: `generos-regla.js` importa `yaBuscado` de `generos-escaneo.js` (para «no tiene»
  contra «sin buscar»: una sola función decide «ya buscado») y `generos-escaneo.js` importa `generosDeArtista` de
  `generos-regla.js` (para «Cuánto se sabe»). Es seguro porque ninguno usa lo del otro al cargarse.

- 🟩 **Una etiqueta igual al nombre del PROPIO artista no es un género (v=320, tanda 67)**: `esNombreDelArtista(etiqueta,
  nombre)` (`claveEscritura` de `util/autocorrect-lastfm.js` IMPORTADA: igual y no vacía; «contiene» no alcanza); en
  `generosDeArtista` cuenta como una de `NO_ES_GENERO` (con el nombre del historial o, si no viene, `reg.nombre`). **Solo el
  propio**: contra otros artistas del historial no se compara (un género que también es nombre de banda). Medido (REAL, los
  nombres en `fonoteca-migracion/generos/`): sobre la muestra de **diseño** (61 + 62, 247 artistas, la que se leyó para
  proponerla) 9 aciertos y 0 falsos; sobre una muestra **nueva** de 200 (índices `8 + 11·j`, sin los de la 61 y la 62, huella
  `8cf968d8…`) **9 aciertos, 0 falsos positivos**, y ningún artista pasa a «sin género» (los 9 tienen otros). Con 0 falsos en
  200 la tasa puede ser hasta 3/200 = 1,5 % (la regla del tres): 0 no es nunca. **`#genre` no la usa**: `generosDeArtista` y
  `armarGeneros` los importan solo `util/generos-escaneo.js` y `features/generos.js`. Solo se nota en artistas con etiquetas
  guardadas.

**Medido, en dos mitades** (REAL; la medición, con los nombres, en `fonoteca-migracion/generos/`; acá no va ninguno). Una
segunda muestra de Last.fm de 196 artistas del universo (índices `5 + 11·j` sin los de la 61), partida en A (98) y B
(98). Las listas se escribieron con la 61 + A (**versión 1**) y se midieron sobre B, que no se usó para escribirlas:
**a la versión 1 se le escapaban en B 34 etiquetas que la sesión lee como no-género, en 29 artistas y 3.729,6 min de los
10.289,4 de B** (22 genéricas —ciudades, países, gentilicios, «composer», «podcast», adjetivos— y 12 nombres propios o
basura que no se pueden escribir), y un sinónimo que el mapeo no juntaba (`neo soul`/`neo-soul`, 1 artista). **La
versión 2 (la del código) suma las 22 genéricas y el sinónimo; sobre ella no hay medición fuera de muestra.** El top 10
de B con la v2 sigue teniendo un nombre propio en el puesto 10.

**Las cinco filas de «Cuánto se sabe»** (suman exactamente el total, en décimas): con géneros · con etiquetas, pero
ninguna de género (para que esos minutos no se mezclen con «no tiene») · Last.fm dice que no tiene (incluye el
autocorrect a otro) · sin buscar todavía · menos de 10 min.

**La vista**: debajo de «Cuánto se sabe», «Tus 10 géneros» (nombre, minutos, % con un decimal `es-ES` y artistas), la
línea de que los % suman más de 100 (en `--color-text-secondary`), y «Ver todos (N)» si hay más de 10 (un `<details>`;
la lista se pinta solo abierta). Cada género es un `<details>` de verdad (foco y teclado): al abrirlo, sus artistas
por minutos, de a 100 con «Mostrar 100 más» (como `#puertas`). **Mientras la búsqueda avanza, cada género es el MISMO
`<li>`**: el repintado (el de la 61, una vez por frame) solo le cambia el resumen, sus artistas si está abierto y, si
hace falta, el sitio; lo abierto sigue abierto y con su foco. Sin ningún género, una línea («Tus géneros saldrán aquí a
medida que avance la búsqueda.»; con la búsqueda terminada y ninguno, «Ninguno de los artistas buscados tiene una
etiqueta de género.») y nada más. Las piezas son las de la lista de países (`.mapa-lista`, `.mapa-pais`…); lo suyo es
«Ver todos» y el pie (`.generos-todos`, `.generos-pie`). Sin colores por género, sin gráfico, sin animaciones. La
tarjeta de inicio: «Los géneros que más escuchas, según las etiquetas de Last.fm.» (61 caracteres).

**El costo**: abrir, igual que en v=313 (1 `/me` + el del arranque, 0 a Last.fm); **desplegar un género, «Ver todos» y
«Mostrar 100 más» = 0 peticiones** a cualquier host (medido en el banco).

Guardas: `tests/generos-regla.test.mjs` (82: `esGenero`, `canonico`, el autocorrect, que los minutos no se reparten y el %
es de todo el historial, las cinco filas a mano, `pendientes` de conservación, la lectura estática de lo que no se toca,
`normalizarNombre` una sola y la fuente de cada entrada; rojo contra v=313) y el banco `tests/banco/generos.html` +
`-caso.html` + `-datos.mjs` (historial, etiquetas y Last.fm INVENTADOS): F sin géneros, una línea; A abrir = 0 a Last.fm
y 1 `/me`, también al volver y tras recargar, y desplegar los 13 géneros y «Ver todos» = 0 peticiones; B el top 10 y la
lista entera a mano; C las cinco filas; G a 1366 y 390 nada desborda; D buscando, el género abierto es el mismo elemento
tras tres respuestas; E «Mostrar 100 más» con 130. Las seis puertas vistas fallar en una copia (la primera etiqueta,
repartir minutos, sin la lista, sin el autocorrect, «sin género» sumado a «no tiene», desplegar pide a la red).
`generos-caso.html?foto=1` es el instrumento de las capturas sembradas (conductor en
`fonoteca-migracion/driver-capturas-generos-t62-2026-10-17.mjs`).

## 🕸️ `#mapa-artistas`: el mapa de artistas (v=315)

Los ~2.300 artistas de tu historial (`universo()`: ≥ 10 min) acomodados en un plano por parecido, según los «similares»
de Last.fm, con el tamaño de cada uno según sus minutos: continentes, islas y puentes. Ruta `#mapa-artistas`, menú
General, detrás de «Tus géneros», icono propio (`ICONS.mapaartistas`, tres nodos unidos: la «share-2» de Lucide),
tarjeta de inicio y cabecera «Mapa de artistas» («Tus artistas acomodados por parecido, según Last.fm.», 52 caracteres).
Pedido por Ian; lo midió la tanda 63 y lo hizo la 64.

| archivo | qué | probado en |
|---|---|---|
| `scripts/hornear-similares.mjs` | el escaneo (`escanear`, con red, retomable, con tope) y el horneado (`hornear`, sin red: las aristas y el layout de `d3-force` en Node) | la tanda 64, contra Last.fm de verdad (ver abajo) |
| `src/data/history-artist-similares.json` | HORNEADO: `{ version, fuente, fecha, limit, nombres, pos: [x0, y0, …], aristas: [i, j, match, mutua, …] }`, compacto | `tests/mapa-artistas.test.mjs` (sección 9: la forma, y que no lleva minutos) |
| `util/mapa-artistas.js` | PURO: leer el JSON, los vecinos por `match`, el toque, el pan y el zoom con sus topes, qué nombres se dibujan, el buscador | `tests/mapa-artistas.test.mjs` |
| `features/mapa-artistas.js` | la vista: el `<canvas>`, los eventos (puntero, rueda, pellizco, botones) y el panel | `tests/banco/mapa-artistas.html` (en `prepush`, el vigésimo primero) |
| `history-keys.js` / `features/history-data.js` | `SIMILARES_VERSION = 3` (v=343; era 2), `OWNER_KEYS.similares`, `loadArtistSimilares()` con `OWNER_PREV_KEYS.similares` VACÍA | `tests/likes-cache-policy.test.mjs` (ocho claves del owner, con la v3) |
| `util/autocorrect-lastfm.js` (v=316) | PURO: `mismoArtistaAutocorregido` y `claveEscritura`, la regla del autocorrect que comparte con `#generos` | `tests/autocorrect-lastfm.test.mjs` |

**Lo que no se reabre** (lo midió la 63 y lo decidió el encargo de la 64):

- 🔴 **El layout se calcula UNA vez, en Node, y se hornea.** El navegador no corre ninguna simulación ni carga d3: lee
  posiciones. Acomodar 2.302 nodos con `d3-force` son 5,2-5,5 s a velocidad normal y 30-41 s con la CPU seis veces más
  lenta (SINTÉTICO, la 63): en la netbook no se puede pagar al abrir. `index.html` no ganó ningún `<script>`.
- 🔴 **Cada frame dibuja los puntos, los nombres de los grandes y, como mucho, las líneas del artista ELEGIDO.** Sin
  elegido, 0 líneas. Un frame con todas las líneas del grafo eran 270 ms (3,2 s a ×6, con frames sueltos de 41 s); sin
  líneas, 8 y 49 ms (SINTÉTICO, la 63). Nada de «las fuertes», «las de los más escuchados» ni una capa precalculada
  (rehacerla en cada zoom cuesta lo mismo). El banco lo vigila con `window.__mapaArtistasDibujo` (puerta B, vista fallar
  con una copia que dibuja todas: «se dibujaron 60141»).
- **Se repinta solo cuando algo cambió**, a lo sumo una vez por frame (rAF con un `setTimeout` de 100 ms de respaldo:
  rAF no corre en una pestaña oculta ni en headless con `--dump-dom`). Quieto, 0 frames (puerta D, vista fallar con una
  copia que repinta en bucle: 70 frames en 5 s).
- 🔴 **El JSON horneado no lleva minutos, plays ni radios**: los minutos salen de `history-artist-tracks.json`
  (`totals[nombre][1]`), que la vista ya carga, y el radio se calcula al leer (`2 + 18·√(minutos / máximo)`, el MISMO del
  layout: `forceCollide` acomodó con él). Lo nuevo que se publica son los pares de artistas de tu historial que Last.fm
  da por parecidos, su `match` y dónde cae cada uno; los nombres ya eran públicos en `history-artist-tracks.json`, y los
  pares se reproducen con esa lista y la API pública. Las respuestas crudas (con los similares que NO están en tu
  historial) viven solo en `fonoteca-migracion/mapa-artistas/`.
- **Las condiciones de Last.fm** (`https://www.last.fm/api/tos`, 3.1, 4.1, 4.2 y 4.3.4) dan licencia para publicar sus
  datos sin fines comerciales, con crédito y por debajo de 100 MB: la vista lleva «Parecidos según Last.fm» con su enlace.
  ⚠️ El botón «powered by AudioScrobbler» de la 2.7 no está (anotado en `PENDIENTES.md`, para toda la app).
- 🔴 **Los amigos (BYOH) no tienen mapa.** El horneado es del historial de Ian; `gen-stats.py` y el import no lo producen.
  Con historial y sin mapa, la vista dice «El mapa todavía no existe para tu historial.» y nada más. El escaneo en el
  navegador para ellos es otro encargo.

**El horneado** (`node scripts/hornear-similares.mjs escanear <avance.jsonl>` y después `… hornear <avance.jsonl>
<d3.min.js>`):

- La consulta: `artist.getsimilar`, **`limit=250`** (con el `limit=50` de la app la media dentro del historial baja de 52
  a 15 y los aislados suben de 9 a 16 de 200: medido por la 63), `autocorrect=1`, `format=json`, la key leída del fuente
  y nunca escrita, sin ninguna cabecera propia, de a una y 1.000 ms como mínimo entre comienzos.
- Definitivo = lo de `clasificar` de `generos-escaneo.js` con `similarartists` en lugar de `toptags`: un 200 con
  `similarartists` (aunque traiga 0) y el error 6. Un 29, un 5xx, un 429, un corte de red (o 30 s), los temporales
  8/11/16 o un 200 sin `similarartists` se reintentan con el mismo artista tras `esperaTrasFallo` del mapa; 8 seguidos
  paran. Un 10 o un 26 paran todo. Retomable (una línea por petición en el avance, escrita apenas termina) y con tope.
- **«Está en tu historial»** es la regla de la 63: igualdad de `normalizarNombre` entre el similar y un nombre del
  universo, sin el propio artista; si dos nombres del universo normalizan igual, gana el primero. **El autocorrect
  (v=316)**: si devolvió otro nombre, decide `mismoArtistaAutocorregido` (la regla de `#generos`, ver «🔎 `#generos`»).
  **Aceptado** (la misma escritura): aporta sus salientes **y su `devuelto` normalizado es una segunda clave suya** al
  buscar los similares de los demás (los otros lo nombran como lo escribe Last.fm), salvo que esa clave ya sea de otro
  artista del universo: gana el del universo. **Descartado** (otro nombre): sin salientes y sin segunda clave, como en
  v=315; recibe las de los demás si lo nombran con el nombre del historial. Sin dirección: el par existe si uno apunta al otro; su peso es el MAYOR `match` de las dos direcciones, en
  entero de 0 a 1.000, y `mutua` dice si están las dos. **Ningún corte de `match` ni de grado.**
- El layout: `d3@7.9.0` (bajado una vez, verificado por sha256, cargado con `vm`; NO está en `package.json`), las
  fuerzas de la 63 sin tocar (`forceLink`, `forceManyBody`, `forceCenter`, `forceCollide(r)`, todo lo demás por defecto,
  el `randomLcg(1)` de d3), 300 ticks a mano, posiciones a 1 decimal. Determinista: dos corridas, el mismo sha256.
  🔴 **Desde v=316 a la simulación entra SOLO el componente conexo más grande**; los demás («los sueltos») van en una
  franja debajo, sin simulación (`colocarSueltos`, ver «Los sueltos, los nombres y el radio (v=316)», abajo).
- Solo se hornea con al menos el 95 % del universo con respuesta definitiva. Tope de 3 MB (si lo pasa, cada artista
  conserva sus 40 aristas de mayor `match`).
- ⚠️ **Con un export nuevo** el universo cambia y los índices del avance quedan corridos (`definitivas()` tira y `escanear`,
  que salta por índice, le pediría a otro artista). El procedimiento (tanda 95): (1) `reindexar <avance viejo> <avance
  nuevo>` (sin red; el viejo no se toca); (2) `escanear <avance nuevo>`: pide solo a los que no tienen respuesta definitiva;
  (3) `hornear`; (4) subir `SIMILARES_VERSION` con `OWNER_PREV_KEYS.similares` vacía. ⚠️ Con el avance reindexado `hornear`
  ya no se niega si los nuevos son menos del 5 %: hornearía con ellos aislados. No hornear antes de escanear. `TOPE = 2460`
  cuenta todas las líneas del avance: con el de la 95 (2.365) quedan 95.
- `src/data/README.md` NO lo menciona: el encargo exigía que los diez archivos de `src/data/` quedaran byte a byte, y el
  README es uno de ellos (anotado en `PENDIENTES.md`).

**Lo que dio el escaneo** (tanda 64, REAL; el detalle, con los nombres, en `fonoteca-migracion/mapa-artistas/`; acá no va
ninguno): 2.302 de 2.302 con respuesta definitiva, **2.305 peticiones** (2.302 `getsimilar` + 3 `gettoptags`), todas 200, un
error 6, 0 reintentos, CORS `*` en todas; 39,2 min escaneando en dos sesiones, a 58,7 por minuto (el ritmo es el de nuestro
sleep). **77.420 pares** sin dirección (la 63 proyectaba 60.013-120.026), el 51,5 % mutuos; grado sin dirección mediana 65,
p90 128, máx. 236; grado SALIENTE medio 51,9 (la muestra de la 63: 52,14). **77 aislados** (grado 0), con el 2,4 % de los
minutos. 42 artistas con el autocorrect a otro nombre (no aportan salientes). Layout en Node ≈12 s, dos corridas con el mismo
sha256. El JSON pesa **1,17 MB** (sin recorte). ⚠️ Eso es la v1 (v=315). La v2 (v=316), rehorneada sin red con la regla
del autocorrect y los sueltos aparte: ver «Los sueltos, los nombres y el radio (v=316)», abajo.

**La vista**:

- Un `<canvas>` con todos los artistas como círculos, arrancando con todo el mapa a la vista (los sueltos incluidos,
  en su franja). **Nombres** (v=316): de más minutos a menos, como mucho 60 por frame, solo de círculos con el centro
  dentro del lienzo y sin pisarse (gana el de más minutos); **sin umbral de radio** (hasta v=315 pedían 12 px y a
  «todo el mapa» no salía ninguno). El radio en pantalla es `max(r · escala, 1 + 4·√(minutos / máximo))` px: ver abajo.
- Pan arrastrando (pointer events, también el dedo), zoom con la rueda (al puntero), con dos dedos y con «+», «−» y
  «Ver todo»; entre «todo el mapa» y 40 veces eso. `touch-action: none` en el lienzo: dentro, el dedo mueve el mapa; la
  página se scrollea tocando fuera (el lienzo mide `clamp(300px, 62vh, 720px)`).
- **Tocar** elige el círculo de borde más cercano si el punto cae dentro de su radio en pantalla (el mismo que se
  dibuja, con su piso) más 4 px; el fondo lo suelta. Con un elegido: sus líneas, sus parecidos en el acento y el resto atenuado.
- **El panel**, debajo: el nombre, sus minutos (`es-ES`), «N artistas parecidos en tu historial» y la lista por `match`
  de mayor a menor (a igualdad, por minutos), de a 50 con «Mostrar 50 más»; cada uno, un botón que lo elige y lo
  encuadra (v=318; hasta v=317, lo centraba).
  «Ver ficha» abre `openArtistCard({ name })` (lo que cueste la ficha es de la ficha).
- **El buscador**: igualdad de `normalizarNombre` o, si no, el primero cuyo nombre normalizado empiece igual; sin
  resultados, «No está en tu mapa.». `normalizarNombre` y no `normText` (que deja «¥$» vacío): `tests/mb-pais.test.mjs`
  suma `mapa-artistas.js` a los que la importan (cuatro).
- Una línea con cuántos artistas no tienen ningún parecido en tu historial, y «Parecidos según Last.fm» con su enlace.
- **Colores del tema**, ninguno escrito a mano, leídos con `getComputedStyle` en cada frame (y `themechange` pide uno):
  los puntos con `--color-accent` (el elegido y sus parecidos) y una mezcla del acento con `--color-surface` para el resto
  (60 % del acento sin elegido, 22 % con uno); las líneas con `--color-text-secondary`; los nombres con `--color-text` y
  un borde de `--color-bg`. Sin animaciones.
- Accesible por el buscador y el panel (HTML, foco y teclado); el `<canvas>` es `role="img"` con su `aria-label` («Mapa
  de tus artistas: N artistas, M parecidos»). Elegir desde el panel o el buscador lleva el foco al nombre.
- El `teardown` suelta los listeners, el `ResizeObserver`, el rAF y el respaldo pendientes; `pintar()` además pregunta
  por la vigencia de la ruta. Clases propias (`.artmapa-…` desde v=317; hasta v=316, `.mapa-artistas-…`, y dos chocaban
  con las de `#mapa`/`#generos` y les ganaban; lo vigila `tests/css-clases-duplicadas.test.mjs`), sin reusar las de otro módulo.

**El costo**: abrir = **1 `/me`** (+1 del arranque) y **0 a Last.fm y a cualquier CDN** (los dos JSON salen del propio
Pages); tocar, arrastrar, hacer zoom, buscar y «Mostrar 50 más» = **0**. Medido en el banco.

Guardas: `tests/mapa-artistas.test.mjs` (lo puro con un grafo inventado de cinco artistas, la lectura estática de que
la vista no carga d3 ni simula, y la forma del JSON horneado; rojo contra v=314: el módulo no existía) y el banco
`tests/banco/mapa-artistas.html` + `-caso.html` + `-datos.mjs` (un grafo INVENTADO de 2.302 artistas y 60.141 pares, la
densidad medida): A abrir = 1 `/me` y 0 de lo demás, también al volver; B sin elegido 0 líneas y con uno su grado; C
tocar elige, el panel en el orden esperado, el fondo suelta; D arrastrar, rueda, botones, buscar y «Mostrar 50 más» = 0
peticiones y quieto 5 s = 0 frames; E el amigo sin mapa, la línea y 0 puntos; F a 1366 y 390 nada desborda; G salir a
mitad, 0 escrituras y 0 frames, y salir con un frame pendiente, 0 frames después del teardown. B y D vistas fallar en
una copia. **v=316**: el grafo inventado suma una pareja (dos de los nueve aislados, con un solo par entre ellos: 60.142
pares, siete aislados) y los sueltos colocados como franja; y la puerta **H**: a «Ver todo», TODOS los puntos dentro del
lienzo (con el radio que se dibuja) y al menos un nombre, el del artista de más minutos (vista fallar contra v=315:
«salieron 0»). `mapa-artistas-caso.html?modo=foto&uid=owner&datos=real|inventado[&tema=papel]` es el instrumento de las
capturas y de la medición de frames (conductor en `fonoteca-migracion/mapa-artistas/driver-mapa-artistas-2026-10-18.mjs`;
el de v=316, `driver-mapa-artistas-t65-2026-10-18.mjs`). 🟩 **Arreglado en la tanda 66: los 38 `tests/banco/*.html` llevan
la `<meta name="viewport">` de `src/index.html`** (hasta la 65 no la tenían, y con `mobile: true` Chrome los maquetaba a
~980 px: el «390» de la 64 era un lienzo de 874×720); con la meta, 390 es 390 con `mobile: true` o `false`.

**Tanda 95 (v=343): el mapa de artistas con los 60 del export nuevo.** Cambia **un JSON de `src/data/`**,
`history-artist-similares.json` (v2 → v3), y es la única del grupo 94A-D/95 que toca `src/data/`. Sube
`SIMILARES_VERSION` a 3 con `OWNER_PREV_KEYS.similares` **vacía** (la v2 pasa el `sanityCheck` y enseñaría el mapa viejo sin
avisar). Números (REAL): 60 peticiones `artist.getsimilar` nuevas, las 60 definitivas; 2.362 nombres (los 2.302 de la v2,
todos); 81.520 pares (+3.065: 942 por la respuesta del nuevo, 621 gratis de respuestas viejas, 1.459 en las dos direcciones,
43 entre dos nuevos); 65 aislados (3 de los 60); 1.232.516 bytes, sin recorte; sha256
`11469c131685734fa12d3b076d6dee116a0baf8b68e510cd3464b0582942259f`, igual en dos horneados. Modo nuevo
`node scripts/hornear-similares.mjs reindexar <avance viejo> <avance nuevo>`: con cada export nuevo, **antes** de `escanear`,
pasa cada línea del avance al índice de su `pedido` en el universo de hoy (igualdad exacta), descarta y cuenta lo que ya no
está y nunca escribe sobre el viejo. Guarda: `tests/hornear-reindexar.test.mjs`.

### Los sueltos, los nombres y el radio (v=316)

La tanda 65. Al abrir v=315 el mapa era una mancha oscura en el medio, sin un solo nombre, por tres causas que se arreglan
juntas: (1) **los aislados formaban un anillo** lejos de todo (`forceManyBody` los empuja y ningún enlace los retiene): el
plano medía **6.212,8 × 6.150,7** unidades para un grafo que entra en bastante menos; (2) **con cualquier encuadre no salía
ningún nombre**: pedían 12 px de radio y a «todo el mapa» el más grande medía unos pocos px; (3) **el 4.º artista más
escuchado estaba aislado** por el autocorrect (Last.fm lo escribe con «$», su respuesta se descartaba y los demás lo
nombraban así: tampoco recibía). La (3) es la regla del autocorrect (ver «🔎 `#generos`»); las otras dos, esto:

- **Los sueltos, fuera de la simulación** (`colocarSueltos` y `componentes`, puras, en `scripts/hornear-similares.mjs`).
  Entra a `d3-force` solo el componente conexo más grande, con las fuerzas de siempre sin tocar. Los demás —aislados y
  componentes chicos— van en una **grilla debajo**: primero los componentes de más de uno (de más grande a más chico, y
  adentro en el orden de `universo()`, así quedan juntos), después los aislados en el orden de `universo()`; celda de
  **48** unidades (más que el diámetro del más grande, 40); columnas = `floor(ancho del componente grande / 48)`, como
  mínimo 1; la primera fila con su centro **96** por debajo del borde inferior del componente grande (contando radios),
  alineada a su borde izquierdo; a 1 decimal. Lo prueba `tests/mapa-artistas.test.mjs` (secciones 10 y 11, con un grafo
  inventado y un d3 de mentira que cuenta cuántos nodos simula).
- 🔴 **Los nombres no dependen del radio**: de más minutos a menos, como mucho 60, solo con el centro dentro del lienzo y
  sin pisarse (gana el de más minutos). Así el más escuchado que se vea siempre tiene nombre. `RADIO_NOMBRE_PX` no existe
  más. Siguen en `--color-text`, con el borde de `--color-bg`, sin animación.
- **El radio en pantalla tiene un piso**: `max(r · escala, 1 + 4·√(minutos / máximo))` px (`radioEnPantalla`, el mismo
  para dibujar, para el anillo del elegido y para tocar). De cerca manda el plano (el horneado acomodó con `r`); de lejos,
  el piso, que mantiene el orden de tamaños (el más grande, 5 px; el más chico, ~1,2). **Es una decisión de diseño, no una
  medida.**
- Elegir (desde el mapa, el panel o el buscador) **centra pero no cambia la escala**, como en v=315. ⚠️ **Desde v=318 el
  buscador y el panel ENCUADRAN** (ver «El encuadre del elegido (v=318)», abajo); tocar el lienzo sigue sin moverse.

**El rehorneado** (REAL, **0 peticiones**: del archivo de avance de la 64, con el mismo d3; dos corridas, el mismo
sha256 de posiciones y de archivo, ~14,6 s cada una; `bwrap --unshare-net` para probar que no sale a la red): **78.455
pares** (v1: 77.420), 40.372 mutuos (v1: 39.845); **63 aislados** con 2.439,7 min (v1: 77 con 6.120,8) y **dos parejas**
fuera del componente grande (67 sueltos en total); de los 42 autocorrects a otro nombre, 17 aceptados y 25 descartados
(ninguna segunda clave pisada); el 4.º más escuchado pasa de grado 0 a **175**. El plano: **3.571,7 × 4.090,4** (el
componente grande, 3.571,7 × 3.987,8). El JSON pesa 1.185.500 bytes (v1: 1.171.258).

**A «Ver todo»** (SEMBRADO, el JSON real servido en local, Chrome headless, la letra de reserva: Google Fonts cortado):

| | lienzo | escala | nombres | de los 10 más escuchados, con nombre | puntos fuera del lienzo |
|---|---|---|---|---|---|
| 1366×768 | 1.198 × 476 | 0,1105 | 60 | 7 (1, 3, 5, 6, 7, 8, 9) | 0 de 2.302 |
| 390×844 | 368 × 523 | 0,0963 | 49 | 6 (1, 3, 5, 6, 7, 9) | 0 de 2.302 |

Los que no tienen nombre se pisan con uno de más minutos: los grandes están juntos. El detalle (y los frames) en
`fonoteca-migracion/mapa-artistas/`.

**Los frames** (SINTÉTICO: CPU ×1 y ×6 de esta máquina, no la netbook; el método de la 64, 60 frames sin elegido y 60 con
el de más grado, tres corridas; la carga de la máquina estaba por encima de 1,0): dibujar hasta 60 nombres por frame
cuesta. A ×6 y 1366, mediana **35–36 ms** sin elegido y 34–38 con elegido (la 64, sin nombres: 21–22). **Decidido de
antemano: si pasaba de 100 ms, `MAX_NOMBRES` bajaba a 30. No pasó: queda en 60.**

⚠️ **Visto en las capturas, sin arreglar** (en `PENDIENTES.md`): un nombre con el centro dentro pero la caja fuera se
corta en el borde del lienzo; y dos cajas pueden quedar pegadas (no se pisan, pero sin aire). El elegido sin prioridad
para su nombre se arregló en v=318 (abajo).

### El encuadre del elegido y las clases propias (v=317 y v=318)

La tanda 66. Dos cosas, en dos versiones:

**`.artmapa-*` es de esta vista y de nadie más (v=317).** Hasta v=316 la vista usaba `.mapa-artistas-…`, y dos de esas
clases (`.mapa-artistas` y `.mapa-artistas-lista`) eran también de `#mapa` y `#generos` (la línea de conteo de «Cuánto se
sabe» y las listas de artistas de cada país y de cada género). Las reglas nuevas iban después en `main.css` y les ganaban:
desde v=315, en `#mapa` la línea de conteo salía en **cuatro renglones apilados (100 px)** y en `#generos` en **dos (44
px)**, y las listas perdían sus rellenos; en `#mapa-artistas` la lista de parecidos salía en una columna. Es la regla de
`.wt-play-btn` (v=219) rota otra vez, y nadie la vio. Ahora todas las clases de la vista son `.artmapa-…` (`.artmapa`,
`.artmapa-lienzo`, `.artmapa-lista`…); **la ruta, el `data-route`, los `data-mapa-artistas`, el id `mapa-artistas-content`,
`window.__mapaArtistasDibujo` y los nombres de archivo NO cambiaron**, y `#mapa`/`#generos` no se tocaron. Guardas:
`tests/css-clases-duplicadas.test.mjs` (una clase suelta, una sola regla de nivel superior en `src/css/*.css`; las 10
duplicadas de antes, partidas a propósito, en una lista de exclusión con su nombre, una por una, y en `PENDIENTES.md`) y
la puerta **K** de los bancos `mapa`, `generos` y `mapa-artistas` (vistas fallar contra v=316).

**El encuadre (v=318).** Al elegir desde el **buscador** o un **botón del panel** (`data-elegir`), `encuadrarElegido`
(`util/mapa-artistas.js`, pura) deja al elegido en el centro del lienzo con la **mayor escala que deja a sus 30 primeros
parecidos** (en el orden del panel) **con el punto entero dentro** (el radio que se dibuja, con su piso) y **24 px de
margen** por lado. Pasa por `limitarEscala` (nunca menos que «Ver todo» ni más de 40 veces eso): si ni a «Ver todo» entran,
queda esa escala, centrada, y `entraron` dice cuántos. Grado 0: como `centrarEn` (centra y conserva la escala). **Tocar el
lienzo NO encuadra**: elige sin moverse (quien explora con el dedo no se queda sin piso). Sin animación.
`ENCUADRE_PARECIDOS = 30` y `MARGEN_ENCUADRE_PX = 24` son **decisiones de diseño, no medidas**: con todos los parecidos, un
artista de grado 175 se encuadra casi como «Ver todo». ⚠️ El encuadre solo ACERCA: si los 30 entran centrados a «Ver
todo», también entraban con v=317; lo que cambia es la escala (el elegido deja de ser un punto de 5 px entre 2.302).
`centrarEn` sigue: lo usa `encuadrarElegido`.

**El nombre del elegido con prioridad (v=318)**: si hay un elegido y su círculo está entero dentro del lienzo, su nombre
sale primero y les gana el lugar a los demás (cuenta en el tope de 60); si no, va en su turno, como cualquiera.

Medido (SEMBRADO, el JSON real, Chrome headless con `mobile: false`, la letra de reserva), eligiendo desde «Ver todo»:

| | v=317: escala · 30 primeros dentro · todos dentro · nombre | v=318: escala (veces «Ver todo») · 30 primeros · todos · nombre |
|---|---|---|
| Travis Scott (grado 175), buscador, 1366×768 | 0,1105 · 30/30 · 175/175 · no | 0,9382 (8,49) · 30/30 · 157/175 · sí |
| Travis Scott, buscador, 390×844 | 0,0963 · 30/30 · 174/175 · no | 0,5868 (6,09) · 30/30 · 162/175 · sí |
| el más escuchado (grado 211), panel, 1366×768 | 0,1105 · 30/30 · 211/211 · sí | 0,6367 (5,76) · 30/30 · 210/211 · sí |
| el más escuchado, panel, 390×844 | 0,0963 · 30/30 · 211/211 · sí | 0,1760 (1,83) · 30/30 · 210/211 · sí |

Guardas: `tests/mapa-artistas.test.mjs` (secciones 5 y 12: el centro, los 30 dentro con el margen y que es la MAYOR escala,
grado 0, el caso que no entra con `entraron`, el tope de 40, el nombre del elegido; rojo contra v=317) y la puerta **I** del
banco `mapa-artistas` (desde «Ver todo» buscar a uno de grado ≥ 30 acerca con sus 30 dentro, también desde un zoom de 20
veces, el nombre sale y 0 peticiones; vista fallar contra v=317: «acerca (1.00 veces)»).

### El mapa en la pantalla de Ian (v=319)

La tanda 67. Todas las mediciones del mapa hasta la 66 eran a **1366×768**, y la ventana de Ian mide **1366 × 591** de alto
útil (ver «El presupuesto de alto del modal de W-Three», v=170). Ahí el lienzo de `clamp(300px, 62vh, 720px)` medía **366
px**. Cuatro reglas, todas puras en `util/mapa-artistas.js` (la vista solo mide y llama):

1. **El alto del lienzo al alto disponible**: `altoDelLienzo(altoVentana, topLienzo, anchoVentana)`. Por debajo de **769
   px** de ancho, `null` y manda el CSS de siempre (**a 390 no cambia nada**: 368×523). Si no,
   `max(hoy, min(720, altoVentana − topLienzo − 16))` redondeado, con `hoy = min(720, max(300, 0,62 · altoVentana))`:
   **nunca más bajo que antes ni más de 720**. `topLienzo` es la posición del lienzo en la PÁGINA (scroll en 0). La vista
   lo mide al abrir y en el `resize` de la VENTANA (`ajustarAlto`), **nunca en el `ResizeObserver` del lienzo** (cambiar
   el alto lo dispara: sería un bucle; medido, 0 cambios de alto y 0 frames en 5 s quieto). El CSS no cambió: es el
   respaldo. ⚠️ El `top` se mide una vez al abrir: si la cabecera cambiara de alto después (la letra que llega tarde), el
   lienzo no se reajusta hasta un `resize`.
2. **Nombres enteros**: si el centro del círculo está dentro pero la caja se sale por un borde, la caja se **corre hacia
   adentro** hasta quedar a **2 px** (`BORDE_NOMBRE_PX`), en x y en y; la colisión se calcula con la caja ya corrida y
   `nombresVisibles` devuelve el centro de la caja corrida (la vista pinta ahí). Si la caja no entra ni con 2 px a cada
   lado, se queda centrada.
3. **Aire**: dos cajas se pisan si quedan a menos de **3 px** (`AIRE_NOMBRE_PX`; hasta v=318, solo si se superponían).
4. **Los sueltos, fuera del cupo**: `leerMapa` agrega `principal` (`Uint8Array`, 1 en el componente conexo más grande por
   `vecinos`; a igualdad de tamaño, el del índice más chico). Un suelto **no lleva nombre**, salvo el elegido.

El **16**, el **3** y el **2** son decisiones de diseño, no medidas.

**A 1366×591** (SEMBRADO, el JSON real, Chrome headless con `mobile: false`, la letra de reserva; conductor
`fonoteca-migracion/mapa-artistas/driver-mapa-artistas-t67-2026-10-20.mjs`, que comprobó que el `top` del lienzo es **173**
en `mapa-artistas-caso.html` y en la app, `index.html#mapa-artistas`):

| 1366×591 | lienzo | escala | nombres | de los 10 más escuchados, con nombre | cajas cortadas | pares a < 3 px | nombres de sueltos |
|---|---|---|---|---|---|---|---|
| «Ver todo», v=318 | 1.198 × 366 | 0,0836 | 44 | 5 (1, 3, 5, 6, 9) | 0 | 27 | 6 |
| «Ver todo», v=319 | 1.198 × 402 | 0,0924 | **34** | 5 (1, 3, 5, 6, 9) | 0 | 0 | 0 |
| Travis Scott desde el buscador, v=318 | 1.198 × 366 | 0,6971 | 60 | 7 | 4 | 11 | 0 |
| Travis Scott desde el buscador, v=319 | 1.198 × 402 | 0,7760 | 60 | 7 | 0 | 0 | 0 |

⚠️ **A «Ver todo» salen MENOS nombres (44 → 34)**: el aire de 3 px deja afuera a los que antes quedaban pegados. Decidido de
antemano: no se revierte; está en `PENDIENTES.md`. La escala sube un 10,5 % (lo que da el alto: 366 → 402). A 1366×768:
1.198×476 → 1.198×579, 0,1105 → 0,1357, 60 nombres los dos, 7 de 10 los dos. A 390×844: alto y escala iguales (368×523,
0,0963); nombres 49 → 35 y de los 10, 6 → 5. Frames (SINTÉTICO, esta máquina, 1366×591, el método de la 65): mediana a ×6
**30,8–33,2 ms** sin elegido y 30,4–32,2 con el de más grado (tope decidido: 100). La rueda sobre el título mueve la página
(`scrollY` 0 → 76) y sobre el lienzo hace zoom sin moverla. **0 peticiones nuevas**: la tabla de costos no cambia.

Guardas: `tests/mapa-artistas.test.mjs` (sección 13, y tres fixtures de la 5 con un par para que no sean sueltos; rojo
contra v=318) y el banco: la puerta **J** (un marco de 1366×591: el lienzo mide más que antes y su borde de abajo entra
con el scroll en 0; uno de 390×844, lo mismo que antes; ninguna caja de nombre fuera; vista fallar contra v=318: «366
contra 366.4») y la puerta **I apretada** (una `ESTRELLA` inventada con 30 parecidos a entre 6 y 20 unidades: tiene que
acercar al menos 3 veces; vista fallar contra v=317: «1.00 veces»; con v=319, 40,00). El grafo del banco pasa a 60.170 pares.

### Los nombres en la pantalla de Ian (v=321)

La tanda 68. Tres reglas, puras en `util/mapa-artistas.js` (la vista solo mide y llama). **La colocación del nombre NO
cambió**: sigue centrado en su círculo (corrido solo para no salirse del borde), con 3 px de aire, 12 px de letra y el tope
de 60.

1. **Los sueltos, con el cupo que sobra.** `nombresVisibles` coloca primero a los del componente grande (`principal[i] ===
   1`) en el orden de siempre, y **recién después**, si quedó cupo, a los sueltos, en el orden del universo y con la misma
   colisión, aire y borde. **Un suelto nunca desplaza a uno del componente grande**: esa lista sale idéntica con sueltos y
   sin ellos. El elegido sigue primero, sea suelto o no. (La regla de v=319 —«un suelto no lleva nombre»— tenía sentido a
   1366×768, donde se llena el cupo de 60; a 1366×591 salen 34 de 60 y sacarles el nombre no le liberaba lugar a nadie.)
2. **Los botones de zoom ocupan lugar.** `nombresVisibles(…, elegido, ocupadas = [])`: cajas `{ x0, x1, y0, y1 }` en
   coordenadas del lienzo; un nombre cuya caja, con el aire, toque una no sale. La vista pasa la caja de `.artmapa-zoom`,
   medida en `medirLienzo` cuando cambia el tamaño, **nunca en cada frame**.
3. **`nombresAjenos(mapa, v, etiquetas)`**: cuántos nombres son **ajenos**. Para cada nombre, el centro de su caja (ya
   corrida: donde se pinta) y `d(j) = hypot(cx − sxⱼ, cy − syⱼ) − radioEnPantalla(mapa, j, escala)`; es ajeno si **algún**
   otro artista `j ≠ i` tiene `d(j) < d(i)`. Un nombre ajeno **miente** sobre qué punto nombra. Cuesta `N` por nombre: la
   usan el test, el banco y el conductor, **la vista no**.

🔴 **La caída de 44 a 34 nombres a «Ver todo» en 1366×591 es el precio de no tener nombres pegados.** Sobre el mismo lienzo
de 402 px, las reglas de v=318 dan 48: de los 14 que faltan, 6 son sueltos (los devuelve la regla 1) y 8 se pierden por el
aire. Se midieron cuatro variantes para recuperarlos y **las cuatro quedaron descartadas** (SEMBRADO, la `nombresVisibles`
real, el JSON real e Inter 600 12px; las midió quien escribió el encargo de la 68, no esta tanda):

| «Ver todo», SEMBRADO | 1366×591: nombres · de los 10 · ajenos | 390: nombres · de los 10 · ajenos |
|---|---|---|
| v=319/v=320 | 34 · 5 · **0** | 35 · 5 · **1** |
| aire 2 | 38 · 5 · 0 | 39 · 5 · 1 |
| fuente 11 | 40 · 5 · 0 | 42 · 5 · 1 |
| fuente 10 | 44 · 5 · 0 | 46 · 6 · 1 |
| el nombre corrido al costado del punto | 48 · 7 · **33** | 50 · 7 · **31** |

Aire y fuente no ganan ni uno de los 10 más escuchados y achican la letra o vuelven a juntar nombres; el nombre corrido gana
dos de los 10 porque **miente** (33 ajenos de 48). A «Ver todo», en la pantalla de Ian, 5 de 10 es el techo sin mentir.

**Los sueltos son 67: 63 aislados y 2 parejas** («63» era el número de los aislados). Con el buscador se encuentra, se
encuadra, sale el nombre y se elige tocando a cada uno de los 67 (lo comprobó el encargo de la 68 con la función real; la
puerta **L** lo vigila con el grafo inventado).

Medido (SEMBRADO, el JSON real, Chrome headless con `mobile: false`, **Inter instalada en la máquina**: Google Fonts
cortado, pero `document.fonts.check('600 12px Inter')` da `true`; conductor
`fonoteca-migracion/mapa-artistas/driver-mapa-artistas-t68-2026-10-20.mjs`):

| «Ver todo» | nombres v=320 → v=321 | de los 10 | sueltos con nombre | desplazados por un suelto | ajenos | tocan los botones |
|---|---|---|---|---|---|---|
| 1366×591 | 34 → **40** | 5 → 5 | 0 → 6 | 0 | 0 → 0 | 0 → 0 |
| 1366×768 | 60 → 60 | 7 → 7 | 0 → 0 | 0 | 0 → 0 | 0 → 0 |
| 390×844 | 35 → 40 | 5 → 5 | 0 → 5 | 0 | 1 → 2 | 0 → 0 |
| Travis Scott (buscador), 390×844 | 60 → 60 | 6 → 6 | 0 → 0 | 0 | 3 → 4 | **1 → 0** |

Decidido de antemano: la regla 1 entraba si a 1366×591 salían al menos 40 con 0 ajenos y a 1366×768 seguían 60 con 0
desplazados. Entró. Frames (SINTÉTICO, esta máquina, 1366×591, el método de la 65): mediana a ×6 **32,4–36,9 ms** sin elegido
y 31,7–34,3 con el de más grado (tope decidido: 100). **0 peticiones nuevas**: la tabla de costos no cambia.

Guardas: `tests/mapa-artistas.test.mjs` (sección 14, y los asserts de los sueltos de la 5 y la 13 reescritos con su porqué;
rojo contra v=320) y tres puertas del banco: **L** (los siete aislados y la pareja del grafo inventado: el buscador los
encuentra, los centra, su nombre sale y tocarlos los elige; **de conservación**: contra v=320 también da verde), **M** (a
390×844 con la `ESTRELLA` elegida desde el buscador, ninguna caja de nombre toca `.artmapa-zoom`; con el grafo de manchas no
fallaba contra v=320, así que el grafo suma un artista inventado, `DEBAJO_DE_LOS_BOTONES`, a (+12,7, −33,2) de la estrella,
que cae justo ahí; vista fallar contra v=320: «tocan 1 de 14») y **N** (a «Ver todo» en 1366×591, 0 ajenos; **de
conservación**). El grafo del banco pasa a 2.303 artistas y 60.171 pares (los 60.170 de antes no cambian: el azar sigue
siendo el de los 2.302).

### Las letras, segunda vuelta (v=330)

La tanda 76, la segunda y **última** vuelta de las letras del mapa (Ian: «más que nada las fuentes»). La 75 había probado
tres cambios y ninguno pasó el umbral:

| la 75, 1366×591, «Ver todo» | escala | nombres | de los 10 más escuchados | ajenos | por qué no entró |
|---|---|---|---|---|---|
| v=329 | 0,0924 | 40 | 5 | 0 | — |
| A: letra de 11 a 16 px según los minutos | 0,0924 | 40 | **4** | 0 | pide al menos 5 de 10 |
| A2: letra de 11 a 14 px | 0,0924 | 44 | 5 | **1** | pide 0 ajenos (y a 390 dio 3; el tope es 2) |
| B: peso 500 y borde de 2 px | 0,0924 | 40 | 5 | 0 | el contraste contra el acento puro (2,50 · 1,68 · 2,48 en Ámbar, Aguamarina y Papel): el borde es lo que deja leer |
| C: el plano girado 90° | **0,1058 (+14,5 %)** | 58 | 6 | 0 | a 390×844 la escala baja −12,7 % (el tope era −10 %) |

**El umbral, el mismo de la 75**: a 1366×591, al menos 5 de los 10 más escuchados con nombre, 0 ajenos, 0 cajas sobre
`.artmapa-zoom`, 0 cajas fuera del lienzo y la mediana de frames a ×6 ≤ 100 ms; a 390×844, ajenos ≤ 2 y 0 sobre los botones.
Además, C′: la escala de «Ver todo» a 1366×591 sube al menos un 10 % y a 390×844 todo queda idéntico; A3: a 1366×768 siguen
60 nombres y 7 de 10. Y las puertas del banco que miran la geometría siguen verdes.

La 76 probó dos ideas (SEMBRADO: el JSON real servido en local, Chrome headless con `mobile: false`, Inter instalada; el
conductor de la 75, `fonoteca-migracion/mapa-artistas/driver-mapa-artistas-t75-2026-10-22.mjs`; frames SINTÉTICO, CPU ×6 de
esta máquina, el método de la 65):

| la 76, «Ver todo» | 1366×591: escala · nombres · de los 10 · ajenos · frames ×6 (sin · con elegido) | 1366×768: nombres · de los 10 | 390×844: escala · nombres · de los 10 · ajenos |
|---|---|---|---|
| v=329 | 0,0924 · 40 · 5 · 0 · 31,5–32 · 31,3–32,8 | 60 · 7 | 0,0963 · 40 · 5 · 2 |
| **C′: el giro solo con el lienzo más ancho que alto** | **0,1058 · 58 · 6 · 0** · 25,7–28,4 · 18,1–18,3 | 60 · 7 | **0,0963 · 40 · 5 · 2** (idéntico) |
| A3: letra de 11 a 14 px y un nombre ajeno no se coloca | 0,0924 · 43 · 5 · 0 · 75,5–89,4 · 75,1–87,5 | 60 · 7 | 0,0963 · 45 · 4 · 0 |
| C′ + A3 | 0,1058 · 60 · 6 · 0 · 70,6–76 · 60,7–62,2 | 60 · 7 | 0,0963 · 45 · 4 · 0 |

🔴 **Entró C′. A3 NO entró**: pasa el umbral con el JSON real, pero **pone roja la puerta I** del banco («el nombre del
elegido sale»). La regla de «ajeno» mira la distancia al BORDE de cada círculo: un punto chico dentro de uno grande queda
más cerca del grande aunque su nombre esté centrado encima del suyo. La `ESTRELLA` inventada (51 min) está dentro de un
parecido de 1.114 min, y A3 le escondía el nombre al elegido, que desde v=318 sale siempre. **Con esto, el tema de las
letras del mapa queda cerrado**: no hay tercera vuelta (otra escala, otro peso, otro borde, otro tope) sin un dato nuevo.

**C′, cómo es** (`util/mapa-artistas.js`, puro; la vista solo mide y llama):

- `girarMapa(mapa)` devuelve una COPIA con el plano girado un cuarto de vuelta, `x' = −y`, `y' = x`, sus `limites` y
  `girado: true`; los vecinos, los minutos, los radios (y su piso), `principal`, los nombres y el orden son los mismos
  objetos. La franja de los sueltos, que el horneado deja debajo, queda a la izquierda, lejos de los botones de zoom.
- `girarSiAncho(ancho, alto)` → `ancho > alto`. **La decide la vista con el tamaño del LIENZO**: al abrir (después de
  `ajustarAlto`) y en el `resize` de la VENTANA (`orientar()`, junto a `ajustarAlto`), **nunca en el `ResizeObserver` del
  lienzo** (la regla de v=319). A 1366 el lienzo es 1.198 × 402: gira. A 390 es 368 × 523: no gira y queda **idéntico a
  v=329** (y las capturas, byte a byte). Si un `resize` cruza la proporción: el mapa en la otra orientación y, con un
  elegido, `encuadrarElegido` sobre la «Ver todo» nueva; sin elegido, «Ver todo». Sin animación.
- 🔴 **Se hace al leer, en el navegador. `history-artist-similares.json` NO se rehornea** y no cambió un byte. El plano
  horneado es más alto que ancho (3.571,7 × 4.090,4): girado, en una pantalla ancha entra más grande.
- El buscador, el toque, el panel y la ficha no cambiaron: trabajan por índice. `window.__mapaArtistasBanco.mapa` es un
  *getter*: el mapa que se dibuja, girado o no.
- ⚠️ Si al abrir el lienzo mide 0 (el contenedor oculto), no gira hasta un `resize` de la ventana.
- **0 peticiones nuevas**: la tabla de costos no cambia.

Guardas: `tests/mapa-artistas.test.mjs` (sección 15: un mapa más alto que ancho, girado, sale más ancho que alto con los
mismos vecinos, minutos, radios y orden; los límites; que es una copia; la decisión con un lienzo ancho, uno alto y uno
cuadrado; la escala de «Ver todo»; el toque sobre el girado. Rojo contra v=329) y la puerta **O** del banco (a 1366×591 el
mapa que se dibuja es el horneado girado y «Ver todo» tiene su escala; a 390×844, el horneado tal cual y la escala de
antes; y el cruce de la proporción con un `resize`, con la estrella elegida y de vuelta sin elegido. Rojo contra v=329; 10
de 10 verdes con v=330, 13.643–14.306 ms de reloj virtual). ⚠️ En headless con reloj virtual el `resize` del marco no llega
solo (no corren los pasos de pintado): la puerta lo dispara a mano después de cambiarle el tamaño. ⚠️ **El grafo inventado
es un anillo casi redondo: girarlo no gana lugar.** Lo que vale de la escala sale de la tabla con el JSON real, no de las
capturas.

## El «Álbum del año» a 390 px (v=343)

La tanda 94C. En el Wrapped, por debajo del corte móvil de `main.css`, `.wrapped-album-hero` apila la tapa y el texto
(`flex-direction: column`) y `.wrapped-album-hero-name` usa el ancho entero de la tarjeta y se corta en tres renglones como
mucho (`-webkit-line-clamp: 3`, con `overflow-wrap: anywhere` para un nombre de una sola palabra). En escritorio, igual que
antes. Guarda: `tests/wrapped-album-390.test.mjs` (lectura del CSS). 🟩 **v=344 (tanda 97): el nombre recortado lleva `title`
con el nombre entero**, escapado igual que el texto (`escapeHtml`), en `features/wrapped.js`. Guarda: el mismo test, que pinta el
renglón del nombre tal como está en `wrapped.js` con un nombre INVENTADO de 131 caracteres y afirma el `title` (rojo contra
v=343). ⚠️ Solo el «Álbum del año»: la tarjeta «Álbum de siempre» usa la misma clase y ~~sigue sin `title` (fuera del encargo)~~ → 🟩 **hecho en v=345** (tanda 98): el mismo `title` con el nombre entero, escapado igual que el texto. Guarda: `tests/wrapped-album-390.test.mjs` (rojo antes en 2 asserts).

## «Siempre» en `#wrapped` (v=360, tanda 119)

El primer chip de la barra de años, «Siempre» (`.wrapped-year-tab` con `data-siempre`, no `data-year`): `#wrapped-year-card` vacío, y en
`#wrapped-alltime` la tarjeta «DE SIEMPRE» de siempre (`renderAllTime()`, byte a byte). Desde v=362, encima de ella, en `#wrapped-apertura`,
el recorrido de todo el historial (ver la nota de abajo; hasta v=361 ese hueco quedaba vacío). La elección vive en `selectedYear`
(`'siempre'`), en memoria de esta carga, como la de un año. Sin postal: la postal es de un año.

- 🔴 **Con un año elegido, la vista es la de v=359 byte a byte, salvo el botón del chip.** El chip vive dentro de `#wrapped-content`, así
  que el HTML entero no puede dar igual: lo que se compara es ese HTML sin el chip, y da el `sha256` de `f6f4df1` (el año por defecto y
  el más viejo). La 119 lo probó con datos inventados; **la 120 lo probó con el dato real** (fuera de este repo, que es público: el año por
  defecto y 2018 difieren de v=359 en una sola inserción, el botón, y nada más).
- ⚠️ **La apertura del año se destruye al elegir «Siempre»**: no alcanza con no montarla. Tiene oyentes de `document` y `window` que
  recién se irían con `routeteardown`. `montarAperturaSiempre()` corre `destruirVivo()` primero, y `montarApertura(host, null)` también
  (el camino de una pestaña con el módulo viejo en caché: destruye y no pinta nada).
- El deslizamiento: «Siempre» cuenta como más nuevo que cualquier año, sin tocar `deslizar()`.

Guardas: `tests/wrapped-siempre.test.mjs` (`wrapped.js` REAL con `dobles/loader-t110.mjs` y `dobles/dom-t119-doble.mjs`, un DOM de
mentira que parsea lo que se pinta; rojo contra `f6f4df1`) y las puertas A y D del banco `tests/banco/siempre-y-play.html`.

**v=362 (tanda 121): el recorrido de siempre.** Ian pidió el chip Y el recorrido por pasos (05/11/2026). La misma mecánica que el de un
año: `pasosDeSiempre(ctx)` arma los pasos, sin DOM, y `montarAperturaSiempre(host, ctx)` los monta con `montarRecorrido()`, **el mismo montaje
del año** (solo cambia la lista de pasos y el `aria-label`, «Recorrido de todo tu historial»; no se copió, por lo de v=219). `visualMeses`
pasó a ser `visualBarras` más la etiqueta del mes. Los pasos, todos de `history-stats.json`, sin hornear nada:

| paso | de qué campo sale |
|---|---|
| `horas` | `totals.min`, `totals.plays_valid`, `years[0].first_play`; el ⓘ, `years[last].last_play` |
| `anios` | `years[].min` (barras); el más alto, de todos; el más bajo, de los completos; el ⓘ, la ventana de los años a medias |
| `artista` | `top_artists_all_time`, los 8 primeros; la bajada, `first_year` del primero |
| `album` | `top_albums_all_time[0]`, con `img` como tapa si la trae |
| `racha` | `years[].days` encadenados, comparados con `totals.longest_streak`; el cuerpo, `totals.days_active` |

- 🔴 **El más bajo sale solo de los años COMPLETOS.** Completo = su ventana de `days` va del 1/1 al 31/12 (sin `days`, `first_play` y `last_play`).
  Con menos de dos completos, no se nombra. Los años a medias se dicen en el cuerpo, a la vista, y sus fechas en el ⓘ: la barra de un año
  a medias, sola, se lee como un año flojo.
- 🔴 **La racha, o es `totals.longest_streak`, o no sale.** Sale de una cuenta propia (`rachaDeLosDias()`): `rachaVigente()` mira los días que
  terminan en el último de un año y no sirve para la más larga sin cambiarle la salida. Con ventanas despegadas o un año sin `days`, tampoco
  sale. Los días con música, solo si `totals.days_active` es igual a los días con minutos encadenados, y sin denominador.
- **Lo que no entra, a propósito** (el porqué, encima de `pasosDeSiempre()`): el calendario (no entran ~3.000 días en una pantalla), «dentro de
  todo» (compara un año con el total, y acá el total es lo que se mira), los saltos (el corte del 15/10/2022) y la postal (es de un año).
- 🔴 **El recorrido de un año no cambió.** Con el dato real, el HTML de los nueve años, con animaciones y sin ellas, da el `sha256` de v=361
  (`fonoteca-migracion/prueba-wrapped-siempre-t121-2026-11-05.mjs`, que hace falta porque los volcados de DOM solo traen el paso «dentro de
  todo»); con datos inventados, lo afirma el test. Ninguna regla de CSS cambió: `main.css` sigue igual.
- ⚠️ **`wr-con-apertura` no pega la barra, ni con un año ni con «Siempre», desde v=244.** `contenedor = host.parentElement` es `#wrapped-slide`,
  y `.wrapped-year-bar` es su hermana: `.wr-con-apertura .wrapped-year-bar` no casa con nada. Medido: `position: static` con el recorrido armado, también
  en v=361. Queda sin arreglar: es del recorrido de un año. Ver `fonoteca-migracion/PENDIENTES.md` (tanda 121).
- ⚠️ **La tapa del disco de siempre sí se pide al CDN**, y ya se pedía en v=360: la tarjeta «DE SIEMPRE» lleva esa misma `img`. El banco medía el «0» con
  `img: null`. La puerta K lo mide con una remota: 1 recurso, esa tapa, antes y después de esta tanda.

Guardas: `tests/wrapped-siempre-recorrido.test.mjs` (los dos módulos REALES; rojo contra `d10e6a48`) y las puertas A y F-K del banco
`siempre-y-play`. Dos cosas se dieron vuelta, porque codificaban «el recorrido de siempre todavía no existe»: los asserts de `#wrapped-apertura` en
`tests/wrapped-siempre.test.mjs` y la puerta A. Con el dato real, en `fonoteca-migracion/` (este repo es público).

**v=363 (tanda 122): el contraste de la etiqueta y del primer nombre.** Las dos clases son compartidas con el recorrido de un año, así que el
defecto estaba vivo en el Wrapped de cada año desde antes y en «Siempre» desde v=362. Medido con el dato real, en los dos recorridos, en lista
quieta y con el paso clavado, con las transiciones terminadas; da lo mismo en los cuatro casos:

| clase | | violeta | ámbar | aguamarina | papel |
|---|---|---|---|---|---|
| `.wr-ap-label` | antes | **3,47** | 6,96 | 10,27 | 6,54 |
| | después | 4,80 | 8,17 | 11,09 | 8,10 |
| `.wr-ap-fila.uno .nom` | antes | 5,70 | **2,84** | **1,89** | 7,10 |
| | después | 13,04 | 11,64 | 10,78 | 11,94 |

- **La etiqueta**: `color-mix(in srgb, var(--color-accent) 80%, var(--color-text))`. **P = 80** es el mayor múltiplo de 5 que da ≥ 4,5:1 en los
  cuatro presets contra el fondo donde se pinta de verdad, que es `--color-bg` en todos los pasos (con P = 85, Violeta da 4,39). Sigue en el tono del
  acento; en Papel, donde el texto es oscuro, la mezcla oscurece.
- **El primer nombre**: `.wr-ap-fila.uno .b` ya no pinta el acento lleno (queda el `--color-accent-tint` de las demás filas, que es el acento al 14 %) y
  lleva el anillo `box-shadow: inset 0 0 0 2px var(--color-accent)`; `.nom` va en `--color-text` y conserva el 600. Es la regla de v=290 y v=361: nada de
  blanco sobre el acento.
- **El anillo no es texto y no lleva puerta.** El acento contra la pista con el tinte compuesto da 2,60 · 4,65 · 6,40 · 4,82. En Violeta queda por
  debajo de 3:1: la primera fila se distingue además por el puesto y el peso.
- ⚠️ **`color-mix()` hace que `getComputedStyle().color` devuelva `color(srgb r g b)`, no `rgb(…)`.** Un medidor que solo lee `rgb()` da «sin color»: los de
  la puerta L, la F de `listened-biblioteca` y el conductor de capturas de la 122 leen las dos formas. La puerta E no lo necesita porque mide otro elemento.
- 🟥 **Medido y sin tocar**: `.sort-btn.sort-active` de `#listened` pinta blanco sobre el acento y da 5,70 · **2,84** · **1,89** · 7,10. En `PENDIENTES.md`. ➜ Desde v=388 pasa: ver «El botón de orden elegido, con anillo».

Guarda: la puerta L del banco `siempre-y-play` (los cuatro presets, los dos recorridos, lista quieta y paso clavado, el tinte compuesto; roja contra v=362).
`main.css` lleva el `sha256` fijado en `tests/ficha-artista-play.test.mjs` y en `tests/preview-player-t115.test.mjs`.

**v=361 (tanda 120): el chip elegido con anillo.** Hasta v=360 `.wrapped-year-tab.active` pintaba blanco sobre el acento, en cualquier año
elegido y en «Siempre», y fallaba AA en dos presets. Ahora es el patrón de `.covers-chip.is-on` (v=290): `--color-surface` de fondo,
`--color-text` de texto, y la selección la dicen `border-color` y `box-shadow: 0 0 0 2px` del acento. Sin el anillo de 3 px de
`--color-accent-soft`: con el de 2 px no aporta nada que se vea. `.wrapped-year-tab.active:hover` ya no existe: el hover de un elegido no hace nada, porque `.active` va después de
`:hover` con la misma especificidad (**si se reordenan, deja de ganarle**; lo vigila la puerta E). El foco pasó de `box-shadow` a `outline`
de 2 px con 3 de separación, como `.cal-anio`: si no, el anillo de `.active` lo pisaba. `#wl-range-tabs`, del Wrapped lite, usa la misma clase pero sin `.active`,
con estilo en línea, y no cambió. Medido con las transiciones terminadas, igual para un año y para «Siempre»:

| | violeta | ámbar | aguamarina | papel |
|---|---|---|---|---|
| antes, en reposo | 5,70 | **2,84** | **1,89** | 7,10 |
| antes, con `:hover` | 7,28 | **3,84** | **2,61** | 8,80 |
| después, en reposo y con `:hover` | 15,82 | 15,73 | 15,88 | 17,60 |

⚠️ Los «2,93 y 1,90» que anotó la 119 estaban medidos a mitad de transición. Guarda: la puerta E del banco `siempre-y-play` (el contraste
con los colores del tema de cada preset y el anillo; contra v=360, roja). `main.css` tiene el `sha256` fijado en
`tests/ficha-artista-play.test.mjs` y `tests/preview-player-t115.test.mjs`: **si tocás esa hoja, esos dos tests se ponen rojos**, y hay que
actualizar el número.

## 🖼️ La postal del año: «El año en días» (v=344; la de las tapas fue v=326-v=343)

En «Wrapped», con un año elegido, el botón **«Descargar postal (PNG)»** (debajo de `.wrapped-hero-sub`) dibuja una imagen
de **1080×1350** con ese año y la baja como **`fonoteca-<año>.png`**. Pedido de Ian del 16/10, textual: «pngs para exportar,
con metricas o cosas interesantes». 🔴 **Que sea UNA POSTAL POR AÑO, en «Wrapped», fue NUESTRA lectura del pedido, no lo dijo
él.** En la tanda 91 se probaron tres diseños como prototipos de banco e **Ian eligió el B, «El año en días»**; la tanda 97 lo
llevó a la app en lugar de la postal de las tapas. El prototipo sigue en la rama local `t91b-postal-calendario` (no se
mergeó ni se borró; las `t91a-*` y `t91c-*`, tampoco). La postal de un artista, de un disco o «de siempre» no existen.

| archivo | qué | probado en |
|---|---|---|
| `util/postal-anio.js` | PURO (sin DOM, red ni lienzo): los textos, el recorte con la medida INYECTADA, la posición de cada texto y de cada día (`planPostal`), los tonos (`tonosPostal`) y el contraste de cada texto contra el punto peor detrás de su caja (`contrastePostal`) | `tests/postal-anio.test.mjs` (131) |
| `features/wrapped-postal.js` | lee los colores, espera la letra, dibuja (los días con las esquinas redondeadas, el contorno del pico, los textos), `toBlob('image/png')`, `descargarBlob`; deja `window.__postalDibujo` para el banco | `tests/banco/postal.html` (en `prepush`) |
| `features/wrapped.js` | el botón y nada más: lo pide con `import()` **al apretar** (no cambió con la postal B) | ídem |
| `main.css` | `.wrapped-postal-btn`, clase propia (la regla de `.wt-play-btn`, v=219; no cambió) | ídem (puerta H) y `tests/css-clases-duplicadas.test.mjs` |

**Qué lleva**: arriba, «EL AÑO EN DÍAS» (lo traía el prototipo y se dejó), el año grande (148 px) y, a la derecha, los minutos
del año y «de música»; en el medio, **los doce meses** en cuatro filas de tres («01 / ENERO»…), cada uno con sus días en columnas
de **lunes a domingo**, coloreados por minutos; abajo, la **racha más larga** («47 días» · «racha más larga») y el **día pico**
(«9 mar 2025» · «día pico · 11h 8m»), y «Fonoteca · <año>». **Ni tapas ni nombres. Nada más.**

**De dónde sale cada dato**, todo de `years[]` de `history-stats.json` (o del historial importado, que tiene la misma forma):
`year`, `min`, `longest_streak`, `peak_day` (`date` y `min`) y `days` (`from` y `min`, el minuto a minuto de cada día del tramo).

- 🔴 **El tono de cada día es el NIVEL del calendario**: `tercilesDelTramo` de `ui/calendario-anual.js`, **importada** (y `aMs`
  y `diaSemanaLunes`, también). La postal y el calendario pintan el mismo día con el mismo nivel: el test lo compara día por
  día con `calendarioAnual()` para 2025 y 2018 del JSON del repo (365 de 365 y 139 de 139, solo cuentas).
- Los días del año que el tramo **no cubre** (antes del export o después del último día) van con un tono propio, **«fuera»**:
  no es lo mismo «no se registró» que «se registró y no sonó nada» (el nivel 0). 2018 lleva 226 días «fuera» (arranca el
  15/08). El **día pico**, si cae dentro del tramo, lleva un contorno de 2 px de `--color-text`.
- **Sin `days`, o con `days` vacío**, la postal sale igual: los 365 (o 366) días «fuera», sin contorno, y los textos de siempre.
- 🔴 **Los saltos NO van**, ni el porcentaje ni la palabra: antes del 15/10/2022 el export no los anotaba igual (ver «La
  definición de salto»), y una imagen que circula sola no puede llevar el aviso. El test lo afirma («skip», «salt», «%»).
- 🔴 **Las fechas con `fmtDia`** (el día que dice el dato, sin `Date`), y la trama se cuenta en UTC: el 1/1 es el 1/1 en
  cualquier huso (el bug de v=231). **Los minutos con el `fmtMinutes` de `wrapped.js`**, pasados por contexto: no hay un
  segundo formateador (el prototipo tenía una copia propia: no se llevó). Números con `toLocaleString('es-ES')`.
- **El recorte**: cada texto tiene el ancho de su caja y se corta con «…» **midiendo con la letra ya puesta** (`recortar`).
- **La letra**: antes de medir, `document.fonts.load` de los pesos que usa (400, 500, 600, 700 y 800) con un tope de 3 s; si
  no carga, la de reserva, sin avisar.

**Los colores, ninguno escrito a mano**, leídos con `getComputedStyle` al apretar y normalizados a `#rrggbb` con un lienzo:
fondo `--color-bg`, texto `--color-text`, el secundario `--color-text-secondary` (**nunca el muted**) y los tonos de los días,
que `tonosPostal` mezcla con la superficie, el fondo y el acento (**una sola mezcla en el archivo**, `mezclar`, la que usaba el
degradé de v=327; la `mezcla` del prototipo no se llevó): nivel 0 = `--color-surface` hacia el fondo al 0,3; niveles 1 a 3 =
el fondo hacia el acento al 0,27 · 0,54 · 0,84; «fuera» = el fondo hacia la superficie al 0,48 (los números del prototipo).
`contrastePostal` da el contraste de cada texto contra el punto PEOR detrás de su caja (el fondo y cada día, con su contorno,
que la toque; con esta trama ningún texto toca un día, así que el peor es el fondo). La cuenta es la de WCAG 2.x de
`tests/tema-contraste.test.mjs`; el test rehace los tonos y la cuenta por su lado. **Medido** (contraste peor de toda la
postal, el «EL AÑO EN DÍAS» en el secundario sobre el fondo): **del test, violeta 6,99 · ámbar 6,87 · aguamarina 6,82 · papel
6,51** (los mismos que midió el prototipo) y **contra los píxeles del PNG** (los píxeles de fondo de cada caja, a menos de 1,5
del fondo puro) **6,94 · 6,82 · 6,78 · 6,42**. El piso es `PISO_CONTRASTE` = 4,6. ⚠️ En Papel el nivel 0 y «fuera» quedan
casi iguales a ojo (los dos, casi blancos): es el diseño elegido y no se tocó.

🔴 **0 peticiones al CDN de tapas, siempre**: la postal no llama a `conTapa()` ni baja ninguna imagen. Se fueron con ella
`TOPE_TAPA_MS` (el tope de 8 s por tapa de v=331), `conTapaConTope`, el aviso «N tapas no se pudieron bajar…» y el redibujo
sin tapas en un lienzo nuevo. **Si `toBlob` devuelve `null` o tira, se tira el error crudo**: `wrapped.js` lo pinta en un toast
rojo («No pude generar la postal: …») y **no se descarga nada** (sin tapas, el lienzo no puede quedar manchado).
`covers-wallpaper.js` no cambió (el mosaico y «Mis tapas» siguen usando `conTapa`); la postal usa de él solo `descargarBlob`.

**Las dos guardas del botón**: dos clics rápidos = **una** postal (se deshabilita y dice «Generando…» en el mismo paso del
clic, y `postalEnCurso` frena el que se cuele); y **salir de la ruta mientras genera** (hoy, lo único que espera es la letra):
con la ruta ya no vigente (v=174), **no se descarga nada y no se escribe en el DOM** (ni el toast, ni el botón, ni el `<a>` de
la descarga). `postalEnCurso` guarda la vigencia de la ruta que la pidió: al volver a «Wrapped» el botón nace habilitado.

**El costo**: abrir «Wrapped», **igual que antes** (1 `/me` + el del arranque; 0 del módulo de la postal); apretar, **0 a
Spotify y 0 al CDN**, más los dos módulos de la app la primera vez. Ver la fila `↳` de `#wrapped` en la tabla de costos.

Guardas: `tests/postal-anio.test.mjs` (131, con `TZ` de Buenos Aires y años INVENTADOS más el JSON del repo para los tonos: las
fechas con `fmtDia` y el 1/1 en su columna, los minutos con el `fmtMinutes` pasado, sin saltos, el recorte, lo que pasa sin
`days` o sin pico, ninguna caja fuera ni pisada y cada día dentro de su mes, el contraste en los cuatro presets, el nivel de
cada día contra `calendarioAnual`, «fuera» y el contorno del pico, y que ningún módulo pida tapas; rojo contra v=343 en 54) y
el banco `tests/banco/postal.html` + `-caso.html` + `-datos.mjs` (la app ENTERA, historial INVENTADO): **A** abrir sin el módulo;
**B** un PNG de 1080×1350 decodificado, 0 a Spotify, 0 pedidos de tapa, los textos contados a mano, 365 días y un pico, y con
2024 (arranca el 15/06) el 1/1 con el tono «fuera» en los píxeles; **D** ningún `fillText` más ancho que su máximo; **E** en los
cuatro presets, solo `--color-text` y `--color-text-secondary`, cada caja de texto en los píxeles es solo tinta sobre el fondo
(ningún día detrás) con el fondo ≥ 4,6, el centro de cada día con el tono que el banco calcula por su lado y el contorno del
pico; **F** dos clics; **G** salir con la letra retenida (`document.fonts.load` que no contesta): 0 descargas, 0 avisos, 0
escrituras; **H** sin desborde a 1366×591 y 390×844; **J** con 2023 (sus `img` con la forma del CDN), **0 pedidos a `/image/`**
desde que se aprieta. **Se sacaron** C (tapas que fallan), I (`toBlob` que tira → el plan B sin tapas), la J de v=327 (la
variante de 300) y K (la tapa que no contesta): ya no hay tapas. Contra v=343 el banco cae en la puerta B (5 pedidos de tapa);
con v=344, 3 de 3 verdes, ~17,4 s de reloj virtual (antes, 22-25 s; `PRESUPUESTO` sigue en 60 s).
`postal-caso.html?modo=foto[&tema=papel]` es el instrumento de las postales de ejemplo (conductor de la tanda 97:
`fonoteca-migracion/driver-capturas-postal-t97-2026-10-28.mjs`, que además lee el contraste de los píxeles). ⚠️ **Ninguna postal
se hizo con el JSON real** y ninguna se commiteó.

**La historia (v=326-v=343), en un párrafo.** La primera postal (v=326) y su rediseño (v=327) llevaban el año, el rango, los
minutos como número héroe sobre un degradé del tema, una franja con reproducciones, días con música, racha y día pico, los
cinco artistas con barras y los cinco discos con sus tapas (el primero grande, 380 px, desde la variante de 300), los nombres
en hasta dos renglones (`partir`). Las tapas se bajaban con `conTapa()` (CORS, `force-cache`), con un tope de 8 s por tapa
desde v=331, un ♪ en la casilla de la que no bajaba y un plan B sin tapas en un lienzo nuevo si `toBlob` fallaba. Todo eso se
fue en v=344. 🟩 **Lo que sigue valiendo para el mosaico y «Mis tapas»: el CORS del CDN para la variante de 300 ESTÁ MEDIDO, el
26/09/2026** — fuente: **`fonoteca-migracion/RESUMEN-CORS-TAPAS-2026-09-26.md`, sección «## 2. La prueba de CORS»** (en la
pestaña de Ian, desde `https://ianct2020.github.io`, 3 de 3 de 300; con `curl`, `access-control-allow-origin: *` en los tres
hosts, sobre la de 64, sin `Vary`), y el 22/10/2026 Ian bajó desde producción (v=329) la postal con las cinco tapas reales de
300. Nada obliga a Spotify a mantener el `*`. 🔴 Antes de afirmar algo sobre el CDN de tapas, se busca en `fonoteca-migracion`
con `grep -ril cors` (v=326 y v=327 lo afirmaron y lo negaron sin buscar ese archivo).

## 👤 Los me gusta del usuario anterior (v=345)

Las tandas 98 (el arreglo) y 99 (el banco del router y la publicación). La caché de me gusta (`all_liked_tracks`, su
parcial `all_liked_tracks_partial` y la heredada `spc_all_liked_tracks` de `localStorage`) **no lleva el uid en la
clave**. Hasta v=344, si en el mismo navegador entraba otra cuenta, el borrado era un `idbDel(…).catch(() => {})` que
nadie esperaba (`invalidateLikesCache()`, que ya no existe), y había vistas que leían la caché antes de que nadie
preguntara quién sos. La cuenta nueva podía ver y descargar los me gusta de la anterior.

**El caso del banco** (`tests/banco/copia-completa.html`, `?caso=otra-cuenta`, la app ENTERA, SEMBRADO): a v=344,
«Exportar todo» entrando con la otra cuenta descargaba un archivo **firmado con la cuenta ANTERIOR y con sus 40 me
gusta**. No con la nueva: el Dashboard no pregunta por la cuenta antes del clic, así que `fonoteca_last_user_id` seguía
en la anterior y no se había intentado ningún borrado. Con v=345: firmado con la nueva, 0 me gusta y la marca puesta.

**La marca y el orden** (`util/likes-de-otro.js`, sin imports; `revisarCambioDeUsuario()` y `borrarLikesDeOtro()` en
`api.js`):

1. **marca**: `localStorage['fonoteca_likes_de_otro_v1'] = <uid anterior>`, sincrónica, ANTES del primer borrado;
2. **borrado** de las tres copias (la completa y el parcial de IndexedDB con `Promise.allSettled`, y la heredada);
3. **quitar la marca**, solo si salieron todas. Si una falla, la marca queda y el error crudo va a
   `console.warn('[likes] …')`.

Una pestaña cerrada a mitad, un borrado que falla o una lectura que llega en el medio encuentran la marca y hacen como
si no hubiera caché. `borrarLikesDeOtro()` **nunca tira** (la llama `getCurrentUserId()`, de la que cuelga media app).

**Los dos sitios que revisan el cambio de cuenta**, con UNA sola función (`revisarCambioDeUsuario(id)`, idempotente: si
`fonoteca_last_user_id` ya es ese id, no hace nada):

- **el arranque** (`app.js`, `init()` y el reintento de la pantalla de cuota): con el id del `/me` que ya hizo
  `testConnection()`, antes de `showApp`. 0 peticiones nuevas; no memoiza `getCurrentUserId()`;
- **`getCurrentUserId()`**: después de su `/me` y ANTES de escribir `_cachedUserId`, así que quien recibe el id ya
  encuentra la marca puesta (o la caché borrada).

El borrado de los me gusta se **espera**, con un **tope de 3 s** (`TOPE_BORRADO_LIKES_MS`): si se pasa, se sigue (el
borrado continúa y, si termina bien, quita la marca igual). Los demás borrados del cambio de usuario (playlists,
historial del owner, ocultos, stats.fm) siguen como antes, sin esperarlos. `fonoteca_last_user_id` se escribe igual
que siempre, también si el borrado falló.

**La promesa en vuelo**: `getCurrentUserId()` guarda la promesa del `/me` + la revisión (`_userIdEnVuelo`). Dos
llamadas a la vez con el memo frío piden UN `/me`. 🔴 **Todo lo que pide el uid espera el MISMO `/me`: si se cuelga, se
cuelga todo lo que lo espera** (ver «LA CONVENCIÓN DEL `/me`»). Por eso hubo que rehacer el banco `router-teardown`
(ver «El router también pregunta por la vigencia (v=309)»).

**Los seis caminos que leen la caché**, y qué hacen con la marca puesta:

| | camino | con la marca |
|---|---|---|
| L1 | `leerLikesCacheados()` (`getBestAvailableLikes`, `syncLikesIncremental` y sus ~60 llamadores) | reintenta el borrado (`borrarLikesDeOtro`) y devuelve «no hay caché» |
| L2 | `likesDe()` (`util/copia-completa.js`, «Exportar todo») | la copia sale con 0 me gusta (`_likesSource: 'empty'`), sin reintentar ni escribir: leer no escribe. La marca no entra en la copia (`entra: false` en el `CENSO`) |
| L3 | `startLikesLoad()` / `loadPartial()` (la reanudación del parcial) | no retoma; reintenta el borrado; si no sale, tira con «No se han podido borrar los me gusta de la otra cuenta…»; si sale, la descarga empieza en 0 |
| L4 | `getLikesPartialInfo()` (el Dashboard ofrece retomar) | `null` |
| L5 | `getLikesCacheTimestamp()` («última sincronización») | `null` |
| L6 | `registrarBorradoDeLikes()` | **ESTRUCTURAL**: no lee la clave y guarda los ids pelados. Un id de pista es la misma canción en cualquier cuenta: no había nada que se viera |

`migrateLikesFromLocalStorage()` (la heredada que entra a IndexedDB) también pregunta. Quién atrapa el error de L3: todos
sus llamadores (la tabla está en el reporte de la tanda 98).

**La guarda de lectura estática** (`tests/me-gusta-de-otra-cuenta.test.mjs`, `PERMITIDOS`): cada mención de la caché
fuera de comentarios tiene que estar en la lista (archivo y función) **y**, si lee, preguntar por la marca
(`hayLikesDeOtro(`). 🔴 **Una mención nueva de la caché tiene que entrar a esa lista Y preguntar por la marca**: si no,
el test se pone rojo con archivo y línea. Probada con mutantes (un séptimo lector en `api.js`, una vista que lee la
clave por su nombre, un lector de la lista que deja de preguntar).

**«Limpiar caché»** borra también las `spc_*` de `localStorage` (`cacheClearAll()`, `storage.js`, antes de
`idbClearAll(CONSERVAR_CLAVES, CONSERVAR_PREFIJOS)`): se lleva la heredada. La marca **sobrevive** porque no empieza
con `spc_`; no hizo falta conservarla a mano.

**Lo que quedó FUERA, a propósito** (anotado en `fonoteca-migracion/PENDIENTES.md`):

- ~~**«Reset + Login»** (`app.js`, la pantalla «Error al conectar», `localStorage.clear()`): se lleva
  `fonoteca_last_user_id` y la marca, y deja la caché de me gusta en IndexedDB. La cuenta que entre después no ve
  «cambio de usuario» (no hay contra qué comparar) y lee lo que haya.~~ 🟩 Arreglado en v=348: ver «La época y Reset +
  Login (v=348)», abajo.
- **El modo degradado** (sin `/me` al arrancar): no revisa el cambio de cuenta.
- ~~**«Importar JSON»** (v2, `importAllData`): escribe en la caché los me gusta del archivo sin mirar la marca; y si se
  importa con la marca puesta, el reintento siguiente borra lo importado.~~ 🟩 Arreglado en v=346: ver «Los que escriben
  (v=346)», abajo.
- **La base de colores del mosaico** (`mosaico_colores_v1`): se arma con los me gusta (vía L1). Si se armó con los de
  otra cuenta, sobrevive al cambio (está en `CONSERVAR_CLAVES` y el cambio de usuario no la borra). No es un lector de
  la caché: es un derivado.

Guardas: `tests/me-gusta-de-otra-cuenta.test.mjs` (el `api.js` REAL en Node, con `tests/dobles/idb-otra-cuenta-doble.mjs` y
`loader-otra-cuenta.mjs`, datos INVENTADOS; rojo contra v=344 en 22 de 45; desde la tanda 99, 51 asserts con el de la
marca fuera de la copia, visto rojo poniendo la fila del `CENSO` en `entra: true`), `tests/copia-completa.test.mjs`
(ya NO siembra la marca: por eso el assert de L2), `tests/likes-cache-policy.test.mjs` y el caso `otra-cuenta` del banco
`copia-completa`.

### Los que escriben (v=346)

La tanda 103. La 98 miró solo a los que LEEN; del lado de los que ESCRIBEN quedaban dos agujeros, los dos en «Importar
JSON» (`importAllData` → `importLikesData`): con la marca puesta escribía igual y el lector siguiente borraba lo recién
importado (el toast ya había dicho «Importado: N likes»), y los me gusta de un archivo de OTRA cuenta entraban en tu caché.

**La regla, en UN sitio**: `saveLikes()` no escribe la completa si `hayLikesDeOtro()`; devuelve
`{ ok: false, likesDeOtro: true }` y avisa por `console.warn('[likes] …')`. `savePartial()` sigue la misma regla para el
parcial. Es estructural: un escritor nuevo que pase por ellas queda cubierto sin acordarse.

**«Importar JSON» con la marca**: hace lo mismo que `startLikesLoad`, con la misma línea
(`if (hayLikesDeOtro() && !(await borrarLikesDeOtro())) throw new Error(TEXTO_LIKES_DE_OTRO);`), ANTES de pedir nada (antes
de `getLikesTotal()`). Si el borrado sale, la marca se va y el import escribe; si no, tira sin escribir y sin peticiones. Y
si `saveLikes()` devuelve `ok: false`, `importLikesData` **tira**: el toast de «Importado» no sale con 0 escrituras.

**De quién es el archivo**: los me gusta entran SOLO si el `spotifyUserId` del archivo es la cuenta de ahora. El uid de
ahora lo resuelve `importAllData` (el `currentUserId` que le pasen o `getCurrentUserId()`: así queda cubierto `#genre`, que
no pasa nada). Si no entran, `result.likesSkipped` dice por qué, y los dos toasts (`handleImportAll` del Dashboard y
`handleImport` de `#genre`) lo dicen con `TEXTOS_LIKES_SIN_IMPORTAR` (`api.js`); si no entró ninguna otra cosa, en rojo, y si
entraron etiquetas o preferencias, `info`:

| `likesSkipped` | cuándo | el toast |
|---|---|---|
| `'otra-cuenta'` | el archivo es de otro uid | «Los me gusta del archivo no se han importado: el archivo es de otra cuenta.» |
| `'sin-dueno'` | formato viejo `spotify-tools-likes` o `spotifyUserId: null` | «…: el archivo no dice de qué cuenta es.» |
| `'sin-identidad'` | `getCurrentUserId()` tira | «…: no se ha podido comprobar con qué cuenta has entrado.» |

El porqué del sin dueño: los me gusta se vuelven a bajar de Spotify («Cargar desde Spotify»), así que rechazar un archivo
viejo no pierde nada; mezclar los de otra persona sí. Un archivo sin me gusta no avisa de nada. Las etiquetas y `_config`
siguen con su regla de siempre, con una salvedad: un archivo con `tags.entries` VACÍO ya no pregunta por la cuenta (hasta
v=345 tiraba si fallaba el `/me` sin tener nada que guardar, y eso tapaba el aviso `'sin-identidad'`). «Importar todo» (v3,
`aplicarPlan`) no se tocó: no escribe la caché (las dos filas del `CENSO` van con `entra: false`).

**Los escritores** (con la tabla de lecturas y `await` de la tanda, en `fonoteca-migracion/informes/tanda-103/lectura.md`):

| escritor | qué escribe | la marca | `await` entre leer y escribir | con `ok: false, likesDeOtro` |
|---|---|---|---|---|
| `saveLikes` | la completa | **pregunta (v=346)** | — | — |
| `savePartial` | el parcial | **pregunta (v=346)** | — | — |
| `migrateLikesFromLocalStorage` | las dos, desde la heredada | pregunta (v=345) | — | — |
| `startLikesLoad` → `saveLikes` | la completa | al arrancar, y `saveLikes` al final | toda la paginación | tira (ya miraba el resultado; dice «el navegador no ha podido guardarlas», salvo con la marca llegada a mitad: desde v=347 tira `TEXTO_LIKES_DE_OTRO`, ver abajo) |
| `syncLikesIncremental` → `saveLikes` | la completa | por la lectura, y `saveLikes` | `getLikesTotal` y `getRecentLikes` | **tira con `TEXTO_LIKES_DE_OTRO` (v=346)**: hasta v=345 el Dashboard decía «+N likes nuevos traídos» sin haberlos guardado |
| `importLikesData` → `saveLikes` | la completa | **la línea de `startLikesLoad` (v=346)**, y `saveLikes` | `getLikesTotal` y `getRecentLikes` | **tira (v=346)** |
| `removeFromLikesCache` → `saveLikes` | la completa | por la lectura, y `saveLikes` | la lectura de IndexedDB | no dice nada y no hace falta: el borrado en Spotify se hizo, y la caché se rehace (con la marca, el lector siguiente la borra) |
| `addToLikesCache` → `saveLikes` | la completa | ídem | ídem | ídem |

~~⚠️ **Lo que NO cierra**: la marca solo vive mientras dura el borrado de la pestaña que cambió de cuenta. Si esa pestaña
borra bien y quita la marca mientras un escritor de ESTA pestaña espera, el escritor ya no ve marca y escribe los me gusta de
la cuenta vieja. Leído en el código, no medido; anotado en `PENDIENTES.md` (tanda 103).~~ 🟩 Cerrado en v=348 con la época:
ver «La época y Reset + Login (v=348)», abajo. 🟩 `startLikesLoad` con la marca
llegada a mitad de la descarga decía el motivo equivocado («el navegador no ha podido guardarlas… el progreso queda guardado
para retomarlo»: las dos cosas eran falsas, y con la marca `savePartial()` tampoco escribe). **Desde v=347** tira
exactamente `TEXTO_LIKES_DE_OTRO` (sin sufijo) cuando la descarga cuadró y `saveLikes()` devolvió `likesDeOtro`, con un
`console.warn('[likes] …')`; los otros dos motivos (descarga cortada, navegador que no guarda) quedaron igual. Guarda:
`tests/start-likes-motivo.test.mjs`, rojo contra v=346 en 4 de 16 asserts.

**La guarda de escritura estática** (`tests/me-gusta-de-otra-cuenta.test.mjs`, `ESCRITORES_IDB`): en `src/js/`, todo
`idbSet…(` cuyo primer argumento sea la caché de me gusta (`LIKES_CACHE_KEY`, `LIKES_PARTIAL_KEY` o la clave por su nombre,
también dentro de `idbSetVarios([[…`) tiene que estar dentro de `saveLikes`, `savePartial` o `migrateLikesFromLocalStorage`,
y las tres tienen que preguntar `hayLikesDeOtro(`. A diferencia de la de lectura, una escritura nueva se pone roja AUNQUE su
función esté en `PERMITIDOS`. Probada con mutantes dentro del test (un `idbSetCached(LIKES_CACHE_KEY, …)` en `clearPartial`,
una vista que escribe la clave por su nombre, `saveLikes` sin la pregunta) y con dos copias del repo mutadas (tanda 103).
🔴 Un escritor de `localStorage` (`cacheSet`) no lo ve: hoy no hay ninguno de la caché de me gusta.

Guardas: `tests/importar-json-me-gusta.test.mjs` (el `api.js` REAL en Node con los dobles de la 98, y los dos handlers
REALES sacados del fuente; datos INVENTADOS; rojo contra v=345 en 32 de 54, con la conservación —un archivo tuyo importa lo
mismo, con las mismas peticiones y la misma caché— medida contra v=345 y verde antes y después) y la guarda de escritura.

### La época y Reset + Login (v=348)

La tanda 105 cerró los dos agujeros que quedaban.

**La época** (`epocaDeLikes()`, `api.js`, sincrónica, nunca tira). La marca solo vive mientras dura el borrado de la pestaña
que cambió de cuenta; si la otra pestaña borraba bien y la quitaba mientras un escritor de ésta esperaba, el escritor ya no veía
nada y guardaba los me gusta de la cuenta vieja. La época de un escritor es el `fonoteca_last_user_id` que había **cuando
empezó** (no es una clave nueva: la escribe `revisarCambioDeUsuario()` en cada cambio de cuenta, sincrónica con la marca y
también si el borrado falla). La regla, en `saveLikes(items, { complete, total, epoca })`:

- **sin el campo** (`undefined`): tira `Error('saveLikes sin epoca')`. Es un error de programación, y que tire es lo que hace
  que un escritor nuevo no se la pueda olvidar en silencio;
- **con una época no nula y distinta del `fonoteca_last_user_id` de ahora**: no escribe, `{ ok: false, likesDeOtro: true }` y
  `console.warn('[likes] …')`, igual que con la marca. Los llamadores ya mostraban lo que tiran: `TEXTO_LIKES_DE_OTRO` sale
  donde ya salía;
- 🔴 **con `epoca === null`** (cuando empezó no había cuenta guardada): vale **solo la marca**. Después del arranque no pasa
  (`init()` escribe la cuenta antes de `showApp`), pero **NO está cubierto**: un escritor que arrancó sin cuenta guardada y
  durante el que otra pestaña entró y borró bien, escribe.

El parcial sigue la misma regla: `paginateAll` recibe `epoca` y se la pasa a `savePartial(key, payload, epoca)`, que la mira
**solo con la clave de me gusta** (sin ella, tira sin escribir); las demás claves (las playlists) no cambian.

**Los seis escritores**, cada uno toma la época **antes de su primer `await`**:

| escritor | dónde toma la época | la espera que cubre |
|---|---|---|
| `startLikesLoad` | al entrar, antes del IIFE | el reintento del borrado, la paginación entera (el parcial cada 10 páginas) y `saveLikes` |
| `syncLikesIncremental` | primera línea | la mudanza, la lectura, `getLikesTotal` y `getRecentLikes` |
| `importLikesData` | primera línea | el reintento del borrado, `getLikesTotal` y `getRecentLikes` |
| `removeFromLikesCache` | primera línea | la lectura de IndexedDB (`leerLikesCacheados`) |
| `addToLikesCache` | primera línea | ídem |
| `migrateLikesFromLocalStorage` | primera línea | escribe directo en IndexedDB: compara ella misma antes de la segunda mudanza (y la marca) |

⚠️ `migrateLikesFromLocalStorage` **no tenía la carrera**: el parcial heredado se lee DESPUÉS del `await` de la primera mudanza,
y la otra pestaña ya lo borró de `localStorage`, que es compartido. Su caso del test dio verde contra v=347 y queda de guarda.
⚠️ Lo que un escritor ya mandó a IndexedDB no se puede parar: la época se mira ANTES de pedir la escritura; si la otra pestaña
borra mientras la transacción está en vuelo, gana la que IndexedDB comprometa última (el lector siguiente, con la cuenta B, lee
lo que haya). No medido.

**La guarda estática** (`tests/me-gusta-de-otra-cuenta.test.mjs`, junto a `ESCRITORES_IDB`): en `src/js/`, cada llamada a
`saveLikes(` pasa `epoca` entre sus argumentos, y `saveLikes`, `savePartial` y `migrateLikesFromLocalStorage` llaman a
`epocaDeLikes(`. Probada con mutantes (un `saveLikes(items, { complete: true })` nuevo en `api.js`, un `saveLikes(v)` en una vista,
`savePartial` sin la comparación) y con una copia del repo con el `saveLikes(` de `importLikesData` sin `epoca`: rojo con
archivo y línea. `saveLikes` se exporta solo para `tests/likes-epoca.test.mjs`.

**«Reset + Login» = `logout()`**. La pantalla «Error al conectar» (`app.js`, el `catch` de `init()`) tenía
`onclick="localStorage.clear();location.reload()"`. Ahora el botón lleva `id="reset-login-btn"` y se conecta con
`document.getElementById('reset-login-btn').onclick = logout;`, como «Cerrar sesión» (un `onclick="…"` en línea corre en el
ámbito global y no ve los `import`). El texto no cambió. `logout()` borra las cinco del login (`sp_granted_scopes`,
`sp_access_token`, `sp_refresh_token`, `sp_token_expiry`, `sp_code_verifier`) y recarga. **Ya no borra** (la lista de clase 1
en `localStorage` del `CENSO`, peladas y con `prefKey()`): `discover_escuchados`, `discover_escuchados_uris`,
`listened_unreg_dismissed`, `listened_dupes_dismissed`, `listened_history_dismissed`, `versions_dismissed`,
`genre_hidden_tags`, `discoverart_elegidos`, `newrel_elegidos`, `likes_borrados_log_v1` y
`versions_supervivientes_perdidas_v1`; ni nada más del `localStorage` (los ocultos, las preferencias, los registros),
**ni `fonoteca_last_user_id` ni la marca**: si después entra otra cuenta, `revisarCambioDeUsuario()` ve el cambio, pone la marca
y borra la caché, como en cualquier cambio de cuenta. **Ningún `localStorage.clear(` en `src/js`** (fuera de comentarios).

Guardas: `tests/reset-login.test.mjs` (la plantilla y la conexión sacadas del FUENTE, con un DOM de mentira que compila el
`onclick` en línea en el ámbito global y el `logout()` REAL; la lista sale del `CENSO` y está escrita a mano; cada clave,
nombrada, con su valor byte a byte; y lo mismo contra «Cerrar sesión», de conservación) y `tests/likes-epoca.test.mjs` (el
`api.js` REAL con los dobles de la 98/103; «la otra pestaña» = A → B, la marca, el borrado de las dos claves de IndexedDB y de las
dos heredadas, y la marca fuera, en el medio de la espera de cada escritor; con ella, 0 escrituras de la caché después del
cambio; sin ella, escribe como siempre). Los números, en el informe de la tanda 105 (`fonoteca-migracion/informes/tanda-105/`).

### Rehacer me gusta desde Spotify (v=349)

La tanda 106. Las tandas 98, 103 y 105 cerraron los caminos por los que se podían colar los me gusta de otra cuenta, pero
una copia que **ya** tenía mezcla de antes de v=345 no se puede detectar: ningún ítem dice de qué cuenta es (`slimTrack`
guarda `added_at` y la pista). La única forma es comparar contra Spotify, y comparar cuesta lo mismo que rehacer. Ian no sabe
si alguna vez entró con otra cuenta en su navegador.

**Qué hace.** Un ítem del ⚙ de `#dashboard`, debajo de «Actualizar datos»: «Rehacer me gusta desde Spotify», con la pista
«vuelve a bajar todos» (`data-act="rehacer"` → `handleRehacerLikes()`, `features/dashboard.js`):

1. lee la copia con `getBestAvailableLikes()` (0 peticiones) y guarda en memoria **solo el conjunto de `track.uri`**;
2. pregunta (`alertModal`, «Rehacer» / «Cancelar»): «Vuelve a bajar todos tus me gusta de Spotify (unas P páginas, varios
   minutos) y reemplaza la copia de este navegador. No cambia nada en tu cuenta de Spotify. Si se corta o la detienes, la
   copia que ya tienes queda como estaba.» P = `ceil(L/50)` en `toLocaleString('es-ES')`; con P = 1, «(una página, varios
   minutos)»; sin copia, sin el paréntesis. **«Cancelar», Escape o un clic afuera = 0 peticiones y 0 escrituras**;
3. baja por el camino de siempre, `loadData(true, { rehacer: true })`, con su barra y «Detener carga». La línea de debajo
   del botón dice «Si la detienes, la copia que ya tienes queda como estaba.» (con `force`, «la próxima vez retoma desde
   donde quedó» sería falso); para los demás llamadores, la de siempre. **`loadData` devuelve** la lista si salió bien y
   `null` si no (lo que pinta no cambió, y los demás la ignoran);
4. compara por `track.uri` distintas con `diferenciaDeLikes(viejos, nuevos)` → `{ deMas, faltaban }`
   (`util/likes-diferencia.js`, puro y sin imports; los ítems sin `uri` no cuentan) y lo dice en un `infoModal`:
   - con diferencias: «Listo: N me gusta. Tu copia anterior tenía X que Spotify ya no tiene y le faltaban Y. Si quitaste me
     gusta desde la app de Spotify, esos cuentan entre los X.» (con Y = 1, «le faltaba 1»; con X = 1, la última frase es
     «Si quitaste un me gusta desde la app de Spotify, puede ser ese.»; con X = 0, «Listo: N me gusta. A tu copia anterior le
     faltaban Y.»; con Y = 0, sin «y le faltaban…»);
   - sin diferencias: «Listo: N me gusta. Tu copia coincidía con Spotify.»;
   - sin copia anterior: «Listo: N me gusta. No había una copia anterior con la que comparar.».

   🔴 **Ninguno dice «cuenta» (la palabra), «mezcl» ni «otra persona»**: lo vigila un assert sobre todas las variantes (con
   `\bcuenta\b`, porque «esos cuentan» sí está).

No escribe nada más que lo que ya escribe `saveLikes` por dentro. Ninguna clave nueva de `localStorage` ni de IndexedDB.

**Qué cuesta**: `ceil(L/50)` peticiones a `/me/tracks`, **unas 186 con 9.281**, y varios minutos (600 ms entre páginas), más
lo de pintar el Dashboard al terminar. Ver la fila `↳` de `#dashboard` en «💰 Cuánto cuesta abrir cada vista».

🔴 **No distingue mezcla de un me gusta quitado en Spotify.** Un me gusta que la copia tiene y Spotify no puede ser de otra
cuenta **o** uno que Ian quitó desde la app; desde el navegador las dos cosas se ven igual. Por eso el texto cuenta y no
promete qué eran: si X es chico, lo más probable es lo segundo.

**Si se corta** (un error de red o un 429 agotados, «Detener carga», la marca o la época que cambian, o 399 de 400): la copia
queda **igual byte a byte** (`startLikesLoad` tira antes de `saveLikes`, que además exige `complete` y la época), sale el error
de siempre de `loadData` y no sale el modal del final. ⚠️ Lo que sí se escribe es el **parcial** de la descarga cortada
(`all_liked_tracks_partial`, la red de seguridad de `paginateAll`; con la época cambiada, tampoco). **Volver a apretar arranca
de 0** (`force` borra el parcial al empezar); el «Reintentar» del cartel de error es `loadData(false)`, que con la copia
completa la usa tal cual y no baja nada (el cartel dice «al reintentar se retoma donde se quedó»: con este botón no es así; no se
tocó). 🟩 **Arreglado en v=350**: ver «v=350 (tanda 107)», abajo.

**Dos clics = una descarga.** `_rehaciendo` (de módulo) cubre el clic con el modal abierto y con la descarga en marcha, y
`hayCargaDeLikesEnVuelo()` (`api.js`, nueva: `likesInFlight !== null`, no lee la caché) cubre una carga de otra vista: en los
dos casos no arranca y lo dice un toast `info`, «Ya se están descargando tus me gusta. Espera a que termine.». Se pregunta antes
y después de la confirmación. El porqué: `loadLikesShared` cuelga un `force` de la carga que ya esté en vuelo aunque esa no
sea `force`, y esa pudo retomar un parcial. «Rehacer» dos veces en el modal: `alertModal` resuelve una sola vez.

**Salir de la ruta a mitad**: `render()` no aborta `_loadController` y `loadData` no pregunta por la vigencia, así que la
descarga **sigue** hasta el final y, si cuadra, guarda (no se cambió). El handler pregunta por la vigencia
(`vigilarRuta()`) después de cada espera: el modal del final no sale sobre otra vista. ⚠️ **Lo que ya pasaba antes del botón**:
si la descarga FALLA después de que saliste, el `catch` de `loadData` pinta en el nodo viejo y
`document.getElementById('dash-retry-btn').onclick` da `null` → «Cannot set properties of null (setting 'onclick')», que sube
como promesa sin atrapar (el banner chico de crash-guard sobre la vista nueva). Pasa igual con «Descargar de Spotify»; anotado
en `PENDIENTES.md` (tanda 106), sin tocar. 🟩 **Arreglado en v=350** (ver abajo).

⚠️ **La base de colores del mosaico** (`mosaico_colores_v1`) se arma con los me gusta y **no se rehace sola** después del
botón: si se armó con una copia mezclada, sigue así hasta que se vuelva a construir.

⚠️ Si pintar el Dashboard tira después de una descarga buena (p. ej. Chart.js que no cargó del CDN), `loadData` cae en su
`catch`: la copia **ya** se reemplazó, pero devuelve `null` y el modal del final no sale (y el cartel dice «No se han podido
descargar los me gusta»). Leído del código y visto en el banco antes de ponerle un `Chart` de mentira. 🟩 **Arreglado en
v=350** (ver abajo).

**Guardas**:

- `tests/likes-diferencia.test.mjs` (la función pura: listas inventadas, repetidas, sin `track` o sin `uri`, vacías, que no
  muta);
- `tests/rehacer-me-gusta.test.mjs` (el handler y `loadData` REALES sacados del fuente con `tests/dobles/rehacer-dashboard.mjs`
  y un DOM de mentira, con el `api.js` REAL y la IndexedDB doblada de la 98: los textos palabra por palabra, «Cancelar» /
  Escape / clic afuera, el cartel de la barra, dos clics y la ruta que cambia);
- `tests/rehacer-me-gusta-corte.test.mjs` (el corte a mitad con el `api.js` REAL, copia de 300 contra 400: el `sha256` de la
  copia igual y 0 escrituras en e1-e4; contra v=348, esa parte da verde también —la copia ya estaba protegida— y lo rojo es
  el modal y el `null`, que no existían);
- el banco `tests/banco/rehacer-me-gusta.html` (en `prepush`, el vigésimo noveno: la app ENTERA, nueve iframes, ver el
  comentario de `scripts/antes-de-pushear.sh`).

🔴 **El botón no se aprieta con la cuenta de Ian** en ninguna prueba: todo va con dobles y la Spotify simulada. Lo aprieta Ian
cuando quiera.

**v=350 (tanda 107): salir a mitad, el cartel y pintar separado de descargar.** Los tres ⚠️ de arriba quedaron cerrados en
`loadData`:

- **Salir a mitad ya no tira.** Después de cada espera (`getAllLikedTracks` y el `getBestAvailableLikes()` del `catch`), si
  `#dash-content` ya no está en el documento (`!content.isConnected`), no escribe nada y sale: la lista si la descarga salió
  bien, `null` si no. Los botones del cartel se buscan con `content.querySelector`, no en el documento. La descarga sigue igual
  que antes (el teardown no aborta `_loadController`) y, si cuadra, guarda; `api.js` no se tocó.
- **El cartel con «Rehacer»**: «La copia que ya tenías queda como estaba. Para volver a intentarlo, usa «Rehacer me gusta desde
  Spotify» en el ⚙.» y **sin** «Reintentar» (`loadData(false)` solo volvería a cargar la copia vieja, que ya se pinta debajo);
  «Volver a empezar» se queda. Sin `rehacer` (los otros tres llamadores), el cartel es byte a byte el de v=349.
- **Pintar no es descargar.** `computeStats` + `renderDashboard` van en un `try` propio, fuera del de la descarga. Si pintar
  tira después de una descarga buena: el error crudo a `console.warn('[dashboard] …')`, en pantalla «Se han descargado tus me
  gusta, pero no se ha podido pintar el panel.» con el error, y `loadData` **devuelve la lista** (el modal de «Rehacer» sale y
  dice la verdad: la copia sí se reemplazó). «No se han podido descargar los me gusta.» queda solo para la descarga que falló.
- `_loadController = null` va en el `finally` del `try` de la descarga, **no dentro del `catch`**: así lo había dejado la 107 y
  `tests/cache-solo-exitos.test.mjs` (el barrido «nadie escribe en una caché desde un catch», que no deja asignar un `let` de
  módulo en un `catch`) dio rojo en el `npm test` de la 107B. En el fallo se suelta al terminar el `catch` (como en v=349); en el
  éxito, antes de pintar. El test no se tocó.

Guarda: `tests/dashboard-salir-a-mitad.test.mjs` (el `loadData` y el handler REALES con `dobles/rehacer-dashboard.mjs`, que
sumó `querySelector('#id')` a su DOM de mentira; s1-s5 salir a mitad y conservación, c1-c4 el cartel, c2 comparando byte a byte
contra el `loadData` de 37d71c2 sacado con `git show`; `DASHBOARD_FUENTE=<ruta>` lo apunta a otro fuente). Rojo contra v=349 en
s1, s2, s4, c1, c3 y c4.

**El banco `rehacer-me-gusta`, arreglado en la 107B.** `rehacer-me-gusta-caso.html` esperaba `#dash-retry-btn` («Reintentar»):
en D y E (la descarga que falla y «Detener carga», los dos con «Rehacer») y, como salida de la espera, en C y F. Codificaba el
cartel viejo, justo lo que este cambio vino a sacar, y con v=350 D se quedaba esperando un botón que ya no está («ausente», la
parada de la 107). Ahora las dos esperas buscan `#dash-back-btn` («Volver a empezar», que sigue), y D y E comprueban además que
**no** hay `#dash-retry-btn`. Contra el `dashboard.js` de v=349, rojo en D y E («el cartel no lleva «Reintentar»»); con v=350,
10 de 10 verdes (24.519-24.868 ms de reloj virtual).

⚠️ **Lo que sabemos de «Rehacer», textual**: del botón, lo que probó la 106 es el modal y el `null`; que la copia quede igual
ante un corte **ya era cierto antes del botón** (los e1-e4 de `rehacer-me-gusta-corte` daban verde contra v=348), y el banco
`rehacer-me-gusta` contra v=348 dio «ausente», no rojo en C.

## Client ID
0c8c92ad128e4b89be7097c6b8082797

## Scopes usados
user-library-read user-library-modify playlist-read-private playlist-read-collaborative playlist-modify-public playlist-modify-private user-top-read user-read-recently-played user-follow-read user-follow-modify

⚠️ `user-follow-modify` se añadió en v=268 y **no lo tienen las sesiones
anteriores**: el `scope` que devuelve el refresh es el de la concesión vieja.
Comprobado el 03/10 en una copia del perfil real: `sp_granted_scopes` existía ya
y **venía sin `user-follow-modify`**. Por eso `#follow-artists` enseña «Dar
permiso en Spotify» y deja el botón de guardar apagado hasta reconectar.

## Redirect URIs
- Dev: http://127.0.0.1:5500/callback.html
- Prod: https://ianct2020.github.io/spotify-web/callback.html

---

## PALETA DE COLORES — ELEGIR UNA

### Opción A: "Electric Violet"
- Acento primario: `#7C3AED` (violeta eléctrico)
- Acento hover: `#6D28D9`
- Acento suave (backgrounds): `#7C3AED1A` (10% opacity)
- Fondo principal: `#0A0A0F`
- Fondo card/surface: `#16161F`
- Fondo elevado: `#1E1E2A`
- Texto principal: `#F0F0F5`
- Texto secundario: `#8888A0`
- Borde: `#2A2A3A`
- Vibe: nocturno, premium, elegante. Como un dashboard de control.

### Opción B: "Acid Orange"
- Acento primario: `#FF6B2C`
- Acento hover: `#E85A1E`
- Acento suave: `#FF6B2C1A`
- Fondo principal: `#0C0A08`
- Fondo card/surface: `#1A1714`
- Fondo elevado: `#242018`
- Texto principal: `#F5F0E8`
- Texto secundario: `#A09880`
- Borde: `#332E25`
- Vibe: cálido, energético, distinto a cualquier app de música. Contraste fuerte.

### Opción C: "Saturated Cyan"
- Acento primario: `#06D6A0`
- Acento hover: `#05B888`
- Acento suave: `#06D6A01A`
- Fondo principal: `#080F0D`
- Fondo card/surface: `#0F1A17`
- Fondo elevado: `#152420`
- Texto principal: `#E8F5F0`
- Texto secundario: `#80A098`
- Borde: `#1E3530`
- Vibe: matrix meets mint, tech-forward, fresco. Diferente al verde Spotify (más aguamarina/turquesa).

---

## Tipografía
- Inter (Google Fonts) — sans-serif moderna, excelente legibilidad
- Weights: 400 (body), 500 (medium), 600 (semibold), 700 (bold)

## Build
- Dev: `npm run dev` (python http.server en :5500)
- Build: `npm run build` (copia src/ a docs/)

## Crear playlists privadas — NO SE PUEDE (verificado 2026-08-09)
`POST /me/playlists` **ignora el campo `public`**: se creó
`fonoteca · ocultos (skips)` con `{public: false}` y quedó `public: true`.
`PUT /playlists/{id}` con `{public:false}` devuelve **200 sin efecto**.
No hay forma de crear ni convertir una playlist a privada por API
post-migración. Si una feature necesita privacidad, el usuario tiene que
pasarla a privada a mano desde la app de Spotify.

## Ocultar un ARTISTA, en cinco vistas y con un solo almacén (v=276, 2026-10-06; la quinta, #new-releases, v=278)

`#similar`, `#discover-artists` y `#follow-artists` no dejaban ocultar artistas
(puntos 10, 12 y 13 del feedback de Ian del 04/10). Ahora las tres lo hacen, y
`#recs` —que ya lo hacía desde v=205— pasó a usar la misma pieza.

**NINGÚN SÉPTIMO ALMACÉN, y la decisión está medida.** La pregunta no era «cómo
oculto un artista» sino «dónde vive», porque cada almacén re-pagina su playlist
entera en cada sesión de página (`useCache:false`). La respuesta: **`recs_ocultos`
ya ES un almacén de artistas** —clave = nombre en minúsculas, con su playlist
espejo y su `recuperarUriDeArtistaKey`—, así que se mudó de `recommendations.js` a
`features/artistas-ocultos.js` y lo comparten las cinco (cuatro en v=276, `#new-releases` en v=278). Un séptimo habría
costado **lo mismo al abrir** (`1 /playlists/{id}` + `ceil(Ha/100)`) **más** una
playlist nueva en la cuenta, y encima habría dejado que un artista oculto en
`#similar` siguiera saliendo en `#recs` — el mismo bug que `discover-common.js`
evita compartiendo `hiddenAlbums` entre las dos de descubrir.

⚠️ **El `lsKey` y el `playlistName` no se tocaron, y no es un detalle.** Ian tenía
**12 artistas ocultos** el 06/10. Cambiarle la clave no los borraría: los dejaría
**inalcanzables** —la vista preguntaría por una clave que nadie escribió— y eso
pasa sin una sola excepción en consola. Por el mismo motivo la clave sigue siendo
`name.toLowerCase()` **sin normalizar** (sin colapsar espacios, sin sacar
acentos), aunque no sea la mejor clave: es la que escribieron esos 12.
`tests/artistas-ocultos.test.mjs` lo afirma byte a byte.

**El costo:** `#similar` **sigue en 0** al abrirse (el `ready()` va dentro de
`pickSourceArtist`, detrás del acto del usuario, como el de `#recs` va dentro de
`run()`); `#discover-artists` **+2** (43 → 45) y `#follow-artists` **+2** (9 → 11).

**La uri representativa sale GRATIS en dos de las tres.** Una playlist solo guarda
pistas y un artista no es una pista, así que hace falta una pista suya de
representante. `#follow-artists` y `#discover-artists` arman su lista **desde los
me gusta**, o sea que ya tienen ids de pistas de ese artista en memoria:
`artistasDeBases()` devuelve el `repTrackId` que antes calculaba y tiraba, y
`#discover-artists` lo saca de `state.likesByArtist`. Sin eso, podar los 183 de
`#follow-artists` costaría **183 `/search`**. En `#similar` no hay forma —un
similar de Last.fm es por definición alguien que NO está en tus likes— y ahí se
paga 1 `/search` por ocultamiento, como `#recs` desde v=205.

⚠️ **`recuperarUriDeArtistaKey` devuelve `{ uri, motivo, definitivo, reglas }`, no
una cadena.** El almacén desenvuelve las dos formas, pero **solo dentro de
`sync()`**: en el camino de `toggle()` hay que hacerlo en quien llama. Pasarle el
objeto entero guardaría un objeto donde va un `spotify:track:…` y el oculto se
subiría roto sin que nada se queje — `toggle` no valida la forma. El banco lo caza.

### El control: un botón ⋮ VISIBLE, y FUERA de la barra de `#discover-artists`

El click derecho **no** se reemplazó (Ian lo propuso): es el que trae copiar,
abrir en pestaña nueva e inspeccionar, y un gesto que no se ve no se descubre
solo. El botón se ve siempre; el click derecho sobre la fila abre el mismo menú
como propina. El icono es `iconoPuntosVertical` (⋮) y **no** reusa `iconoPuntos`
(···), que ya significa «buscando preview» y vive dentro del botón de play — en
`#similar` los dos conviven a centímetros.

⚠️ **El botón «Artistas ocultos N» NO va en `.disco-controls`, y está medido.**
Mide **143 px** con el contador en una cifra y **159 px con tres** («Artistas
ocultos 183», el techo plausible). Medido en `tests/banco/ocultar-artista.html`
el 06/10, bisecando el ancho de `main`:

| | con el botón DENTRO de `.disco-controls` |
|---|---|
| contador de 1 cifra (143 px) | dos filas por debajo de **1.317 px** |
| contador de 3 cifras (159 px) | dos filas por debajo de **1.366 px** |

O sea que a **1.356 px** —el ancho real de `main` en la pantalla de 1.366 de Ian,
medido el 03/10— la barra pasaba a **DOS FILAS**. Sin el botón: una. Concuerda con
lo que ya decía la sección de `#follow-artists`: esa barra tenía 18 px de margen.

Así que el control vive en **su propia línea** (`.disco-linea-artistas`), un
bloque aparte que no compite con nada, y sale vacía cuando no hay ningún artista
oculto. El banco afirma que la barra tiene las **mismas filas** antes y después
del control y con el contador en 183, así que un botón nuevo ahí vuelve a fallar.

### La quinta vista: `#new-releases` (v=278, 2026-10-07)

Se reusó la pieza SIN tocarla: `alternarArtistaOculto`, `claveDeArtista`,
`artistaEstaOculto`, `botonMenuArtistaHtml` y `conectarMenuArtista` siguen con
**una sola definición** y `tests/artistas-ocultos.test.mjs` cuenta cinco vistas.

- **No hay cabecera de artista**: la grilla es plana, una tarjeta por lanzamiento.
  El ⋮ va **en cada tarjeta, al lado del nombre del artista**, y `renderAlbumCard`
  recibe el botón ya hecho por la vista (`menuArtistaHtml`, opt-in: `#discover-artists`
  no lo pasa y su tarjeta no cambia). El click derecho solo abre el menú sobre esa
  línea (`.dcard-artista-fila`), nunca sobre la tapa.
- **El control NO está en `.disco-controls`** (quedó con 69 px libres el 05/10 y el
  botón mide 143/159): va en `.disco-linea-artistas`, igual que en
  `#discover-artists`, y sale vacío con 0 ocultos. El banco
  `ocultar-artista-novedades` afirma que la barra tiene las mismas filas y la
  misma altura antes y después, a 1.351 y a 1.356 px.
- **Modo «Artistas ocultos»** (`state.mode === 'artistas'`): invierte el filtro y es
  desde donde se devuelve. Los modos son excluyentes con «Ocultos» (álbumes).
- **Costo: +2** peticiones al abrir (`1 /playlists/{id}` + `ceil(Ha/100)`), medido
  contra una Spotify simulada con la forma de Ian: 5 → 7. La fila de la tabla lo dice.

### Lo que NO se hizo

- ~~**`#new-releases` no poda artistas.**~~ **Hecho en v=278 (07/10):** es la quinta
  vista de la misma pieza y costó los **+2** peticiones al abrir que decía acá
  (ver la tabla de costos). Ocultar un álbum **y** ocultar un artista valen ya en
  las dos vistas de descubrir.
- **El `useCache:false` sigue tal cual** (ver más arriba). Lo que costaría tocarlo
  está medido, pero es su propio encargo.

## El orden de `#covers`: «Más nuevas primero» y los sin fecha al final (v=278, 2026-10-07)

`util/orden-tapas.js` (puro, testeable en Node) tiene el orden de la vista; `covers.js` ya
no tiene `sortList`. Cuatro órdenes: `date-asc` (defecto), `date-desc`, `min-desc`,
`artist-asc`.

- ⚠️ **La fecha de una tapa es la de su PRIMERA ESCUCHA**, no la de lanzamiento (sale de
  `history-listened-albums.json`). Un álbum que solo viene de «w three» y nunca se escuchó
  entero **no tiene fecha** (`date: ''`).
- ⚠️ **Los sin fecha van al final en los DOS órdenes** (decisión de Ian, 07/10): un álbum sin
  fecha es desconocido, no el más nuevo. Hasta v=278 quedaban al final en ascendente **por
  accidente** (`x.date || '9999'`), así que invertir el comparador habría puesto lo
  desconocido arriba de todo. Se separan, se ordenan los que tienen fecha y se pegan al final.
- El descendente es el ascendente **dado vuelta** (empates incluidos), no un comparador
  invertido: con dos álbumes del mismo día, el invertido los deja en el orden de entrada.
- `util/release-date.js` no se tocó ni sirve acá: compara `.release` de lanzamientos.
- Banco `covers-orden` (en `prepush`) y `tests/orden-tapas.test.mjs`. 🟥 **Cuántos álbumes
  reales no tienen fecha NO está medido** (ver `RESUMEN-CERRAR-C2-2026-10-07.md`).

## Seguir artistas en Spotify (v=268, 2026-10-03)

`#follow-artists`, en el menú Descubrir, trabaja sobre las discografías guardadas
(en esta tanda: 351), ordenadas por likes locales. Seguir NO cambia los datos de
Novedades ni Sin escuchar: el beneficio es en Spotify. La vista lo dice.

- `/me/following/contains` y `PUT /me/following` están retirados para Development
  Mode. Se usan `GET /me/library/contains?uris=spotify:artist:…` y
  `PUT /me/library?uris=spotify:artist:…`, de a **40**, con la constante compartida.
  351 necesitan **9 consultas**, no 7. `GET /me/following?type=artist&limit=50`
  sigue vigente: se usó para obtener el censo completo con el presupuesto de esta tanda.
- Lectura actual contrastada en vivo: 40 booleanos, todos coincidentes con la lista
  completa de seguidos. Escritura: **solo simulada**, la prueba real le toca a Ian.
  La guía oficial incluye `spotify:artist` en el ejemplo de escritura aunque la
  referencia de `save-library-items` lo omite: inconsistencia documentada, no prueba real.
- Hace falta `user-follow-modify`: auth lo pide y guarda los scopes concedidos en
  `sp_granted_scopes`. Para sesiones anteriores se ofrece reconectar; no se sigue
  automáticamente a nadie. El permiso no se concede por código.
- Los controles «Los primeros N / Marcar / Ninguno» se comparten desde
  `discover-common.js`. Abrir deja todo sin marcar, confirmar muestra la cantidad,
  y los lotes confirmados se retiran de la lista sin recargar. Fallo parcial:
  conservar éxitos, dejar pendientes y mostrar el error; sin reintentos automáticos.
- Referencias: https://developer.spotify.com/documentation/web-api/tutorials/february-2026-migration-guide
  y https://developer.spotify.com/documentation/web-api/reference/check-library-contains

### Por qué es una vista propia y no un botón en la barra de `#discover-artists`

Medido el 03/10 sobre el DOM real (copia del perfil, 1366×768, `.disco-controls`
con sus ocho hijos y `gap: 10px`):

| | ancho que necesita la barra | debajo de ese ancho de ventana pasa a dos filas |
|---|---:|---:|
| hoy | **1.100 px** | **1.214 px** |
| con un botón «Seguir artistas…» más (**134 px** + 10 de hueco) | **1.234 px** | **1.348 px** |

En la pantalla de 1.366 px quedarían **18 px** de margen: una etiqueta un poco
más larga, un paso de zoom o un contador más y rompe. ⚠️ El «~1.190 px» que se
venía diciendo era aproximado; el número medido es **1.214**. La barra lateral
**no quita ancho** (va por encima, `main` mide 1.356 con ella abierta o cerrada).

## 📅 `#calendario`: el detalle por día, y por qué es PRIVADO (v=289, 2026-10-10)

Cada día del historial, coloreado por los minutos que sonaron, con un panel por
día que dice qué escuchaste. Ruta `calendario`, sección General, detrás de
«Récords».

➜ **Desde v=368 el payload `days` trae también `diasLocal`** (el mismo detalle por día de Mar del
Plata, para `#lluvia`), y `DAYS_VERSION` es 2. **`#calendario` no lo lee**: sigue con `dias`, en UTC, y
su panel es byte a byte el de v=367. Las listas del panel viven en `ui/dia-escuchado.js`. Ver
«🌧️ Qué escuchaste los días de lluvia (v=368)».

### Un solo calendario: `ui/calendario-anual.js`

El dibujo tipo GitHub era `visualCalendario()`, **privada** de
`features/wrapped-apertura.js` (el paso «Días con música» de la apertura del
Wrapped). Ahora vive en `src/js/ui/calendario-anual.js` y lo usan las DOS
vistas. No se copió: en este repo hay un resolutor de álbum que se escribió dos
veces y divergió (v=219) y un `fmtDate()` que se copió y fue la copia la que
mintió durante 27 versiones (v=231).

⚠️ **SIN OPCIONES, `calendarioAnual()` emite EXACTAMENTE el marcado de v=288**,
clases `.wr-ap-*` incluidas. Eso no es pereza de nomenclatura: es lo que hace
comprobable que la apertura no cambió. Las referencias de
`tests/fixtures/calendario-apertura-{2025,2018}.html` se generaron **con el
código viejo, antes de tocar nada**, sobre el `history-stats.json` real.
**La referencia NO se regenera nunca con el código nuevo**: si
`tests/calendario-anual.test.mjs` se pone rojo, se arregla el código. Regenerar
el fixture convierte la puerta en un sello de goma.

⚠️ **Desde v=290 ya no es «EXACTAMENTE» para un tramo que no arranca un día 1** (el rótulo
del primer mes). Hasta v=289 una etiqueta de mes solo salía donde caía el día 1, así que
2018 (arranca el 15/08) no rotulaba agosto, su primera columna. Ahora el mes de `D.from`
se rotula en la columna 0 si hay **al menos 2 columnas** (`MIN_COLS_PRIMER_MES`) hasta la
siguiente etiqueta; por debajo no, porque el mes visible tiene menos de dos semanas y su
rótulo se pisaría con el siguiente. **Medido a 1.366 px con Inter cargada**: agosto termina
en x=313,2 y septiembre empieza en x=361,7, o sea 48,5 px de aire, y no se pisan. A
**340 px** de ancho de contenedor (un móvil), con columnas de 13,3 px, quedan a **0,5 px**:
se rozan pero no se pisan. Es el límite; con un mínimo de 1 columna ya se pisarían. Cambia
el Wrapped de 2018 y de ningún otro año: los que arrancan un día 1 (2019–2026) siguen
idénticos byte a byte a v=289 (`tests/fixtures/calendario-apertura-hashes.json`) y 2018,
quitándole la etiqueta nueva, es la referencia de la 38 (`tests/calendario-anual.test.mjs`,
sección 7). **Por eso 2018 salió del byte a byte de la sección 1**: el fixture no se tocó.

⚠️ **`#calendario` NO redefine ninguna regla de `.wr-ap-*` desde su hoja.** Pide
`claseContenedor: 'cal-anual'` y todo lo suyo cuelga de esa clase. Es la regla
de `.wt-play-btn` (v=219): el look se comparte en `main.css`, la identidad no.
Una regla `.wr-ap-cal i { … }` escrita para la vista nueva le cambiaría el
dibujo al Wrapped.

Los formateadores siguen llegando por `ctx` (`fmtDia` de `util/fecha.js`,
`fmtMinutes` de `wrapped.js`): importarlos ahí dentro sería reintroducir el bug
de las fechas por la puerta de atrás.

### El dato nuevo: `days`, el octavo payload, y NO se hornea

🔴 **`src/data/history-days.json` NO EXISTE Y NO SE BUSCA, a propósito.** Todo
lo que viva en `src/data/` se publica en GitHub Pages **y en un repo PÚBLICO**, y
esto es el diario de escucha de Ian día por día con los temas de cada día.
`scripts/gen-stats.py` **no se tocó** y no emite nada nuevo.

El dato vive solo en `localKey(uid, 'days')` en IndexedDB, por `loadDays()`
(`features/history-data.js`), que pasa por `loadOne()` y respeta el candado del
owner igual que los otros siete. Sin dato local devuelve `null` y la vista lo
dice.

Lo produce `crearAcumuladorDeDias()` (`history-processor.js`), una función
**propia e incremental**: `agregarArchivo(arr)` recibe **un archivo por vez**, lo
acumula y lo suelta, y `cerrar()` arma el payload. Comparte con el pipeline las
tres reglas que tienen que ser las mismas o los minutos no cuadran:

1. la deduplicación (`` `${ts}|${uri}|${ms_played || 0}` ``, con el `Set`
   **compartido entre archivos**, porque los `_N` del export se solapan);
2. el descarte de lo que no tiene `spotify_track_uri` (episodios, audiolibros) y
   de la basura funcional (`isJunkTrack`);
3. la agrupación por día **en UTC**.

El orden de los temas dentro del día sale del `ts` **mínimo** de cada uno, así
que **no hace falta el `sort` global** de `processStreamingHistory()`. Y esa
función la usa por dentro para producir `days` en el import de un amigo: **una
sola implementación**. Los otros siete payloads no cambian ni un byte
(`tests/calendario-dias.test.mjs`).

**Medido sobre el export real de Ian** (19 archivos `Streaming_History_Audio_*`,
158,3 MB, en Node, 2026-10-10): **1.950 días con detalle**, **46.260 temas** en
el diccionario, 100.400 filas (día, tema), **4,05 MB** serializado, **2,7 s** y
**369 MB de RSS** máximo. Contra el `history-stats.json` que horneó el Python:
`plays_raw` 212.491 ✓, `plays_valid` 104.147 ✓, `skip_pct` 64,1 ✓,
`days_active` 1.856 ✓, y **2.935 días comparados día por día con 0 diferencias**.

### 🟩 La definición de salto: UNA sola desde v=291 (hasta v=290 eran dos y se llamaban igual)

Un salto es

```
r.skipped === true   ||   (r.reason_end === 'fwdbtn' && ms_played < 30 s)
```

contado sobre las reproducciones **crudas** (todas las deduplicadas con uri), **antes** del
corte de 30 s. Es la cuenta de `totals.skip_pct` (64,1 hasta v=294; **64,2 desde v=295**, ver
más abajo), la de `days[].saltos` del `#calendario` y, **desde v=291, también la de
`years[].skip_pct`**: `round(skips / max(1, plays_raw) * 100, 1)` con los dos contadores del año,
que `years[]` lleva al final (`plays_raw`, `skips`) —desde v=295 el divisor es
`plays_raw − plays_junk`—. Σ de los años = el total, exacto, y la suma de los
días de cada año da el porcentaje de ese año, exacto, los nueve.

**Lo que había hasta v=290**: `years[].skip_pct` era `yb.skipped / (yb.plays + yb.skipped)`,
con `yb.skipped` contando `fwdbtn || skipped` **después** del `if ms < MIN_MS: continue` (se
perdía los saltos cortos, que son la mayoría) y el divisor sumando los saltos dos veces.
Daba **9,3 · 6,1 · 16,5 · 11,2 · 35,5 · 34,7 · 26,8 · 25,2 · 21,9** (2018-2026) donde hay
**10,6 · 7,2 · 35,8 · 27,2 · 60,0 · 74,9 · 71,8 · 66,7 · 58,4**. Ninguna puerta lo miraba, y
el paso «dentro de todo» del Wrapped decía en los nueve años «este año aguantas mucho más».

⚠️ **Vive en DOS sitios que tienen que quedar iguales**: `scripts/gen-stats.py`
(`year_raw` / `year_skips`, al lado de `total_skipped`) y `src/js/history-processor.js`
(`yearRaw` / `yearSkips`). Paridad medida el 11/10 sobre el export real: los nueve años
idénticos en `skip_pct`, `plays_raw` y `skips`.

🟩 **Desde v=295 numerador y divisor filtran lo mismo** (tanda 43). Hasta v=294 **el divisor
contaba la basura funcional y el numerador no**: `total_plays = len(plays)` y `year_raw` cuentan
antes de `is_junk_track` y los saltos después, así que esas reproducciones (sonidos que no son
música) sumaban abajo y nunca arriba. Eran 227 de 212.491 (0 · 0 · 0 · 19 · 5 · 2 · 74 · 49 · 78
de 2018 a 2026; 31 de ellas saltadas) y v=291 lo dejó anotado sin tocarlo porque era del
planificador. Ahora:

```
years[].skip_pct = round(skips / max(1, plays_raw − plays_junk) × 100, 1)
totals.skip_pct  = round(total_skipped / max(1, total_plays − total_junk) × 100, 1)
```

- `plays_junk` es un contador nuevo, por año y en `totals`, que sube **en el mismo sitio en que
  la basura se saltea** (dentro del `if is_junk_track(…)` / `if (isJunkTrack(…))`, justo antes
  del `continue`) y en ningún otro. Va **al final** (append) de cada `years[]` (detrás de
  `skips`) y de `totals`. Σ de los años = el total (227).
- ⚠️ **`plays_raw` NO cambió**: sigue siendo «las crudas» (212.491), que es lo que se enseña en
  pantalla («de 212.491 crudas») y lo que suman las crudas por día de `#calendario`. **El
  calendario no se tocó**: su «N saltadas de M» sigue contando la basura en M, y por eso los
  tests que comparan los días contra el JSON lo hacen como `saltos / (crudas − plays_junk)`.
- Lo que se movió: el total **64,1 → 64,2** (64,086 → 64,154) y **cinco años**: 2021
  27,2 → 27,3 · 2022 60,0 → 60,1 · 2024 71,8 → 71,9 · 2025 66,7 → 66,8 · 2026 58,4 → 58,5.
  2018, 2019, 2020 (sin basura) y 2023 (2 de 34.315) se quedan. Ninguna rama del paso «dentro
  de todo» cambió.
- Versiones, las tres a la vez: `STATS_VERSION` 4 → **5** en `gen-stats.py` y en
  `history-processor.js`, 5 → **6** en `history-keys.js`; `OWNER_PREV_KEYS.stats` sigue vacía.
- Rehorneado con la copia y `verificar-rehorneado.py` (18 rutas distintas, las 18 esperadas; los
  otros seis JSON, idénticos). Paridad Python/JS sobre el export real: los nueve años y el total
  idénticos en `skip_pct`, `plays_raw`, `skips` y `plays_junk`.
- ⚠️ La referencia `tests/fixtures/dentro-de-todo-v291.json` trae los porcentajes de antes y **no
  se regeneró**: `tests/corte-saltos.test.mjs` compara contra ella después de reemplazar
  exactamente los porcentajes movidos, con la tabla viejo→nuevo escrita en el test.

🔴 **Los años anteriores al 15/10/2022 salen bajos por el INSTRUMENTO.** El export trae
`skipped: false` (no vacío) en todas las reproducciones anteriores a esa fecha —el primer
`true` es del `2022-10-15T01:06:42Z`—, así que hasta entonces un salto solo se ve si fue con
el botón y antes de los 30 s. De 2023 en adelante `skipped: true` cubre todo lo anterior y
además los saltos de más de 30 s (9.206 en 2023). O sea que 7,2 (2019) contra 74,9 (2023) **no
es solo un cambio de costumbre**. El número de cada año es correcto para lo que el export
registra; lo que no se puede es leerlo como una serie homogénea. Anotado en `PENDIENTES.md`.

🟩 **Desde v=295 el TOTAL dice que mezcla dos formas de contar** (tanda 43). `totals.skip_pct`
suma años sin el campo `skipped` con años que lo tienen. **El número no se recalcula sobre menos
años** (se llama total): se avisa donde se muestra. La frase es `AVISO_MEZCLA` de
`util/corte-saltos.js` («mezcla dos formas de contar»), la misma de la pista del tile «Skips» del
año del corte, y **ningún sitio la escribe a mano** (lo vigila `tests/corte-saltos.test.mjs`,
sección 5). Los tres sitios que muestran el total:

| sitio | qué quedó | por qué |
|---|---|---|
| Dashboard, tile del historial | valor «64,2% skips», etiqueta «mezcla dos formas de contar» | la etiqueta va en un renglón con `nowrap` + elipsis (170 px a 1.366, 155 a 390): «Skips · mezcla dos formas de contar» mide 188,9 y se cortaba; la frase sola, 151,2 |
| Wrapped, paso «dentro de todo», 2023-2026 | «…contra el 64,2% histórico, que mezcla dos formas de contar.» (las tres ramas). 🟩 **Desde v=296 ya no compara contra el total**: ver «la línea base», abajo. El aviso queda solo en el camino de reserva | pegada a la mención del total; 2018-2022 no nombran el total y no la llevan |
| Wrapped «de siempre», tile «Plays válidas» | 🟩 **desde v=296 (tanda 44)**: «de 212.491 crudas · 64,2% skips · mezcla dos formas de contar». En v=295 quedó **SIN CAMBIO** | la pista admite 220 px en un renglón; «de 212.491 crudas · 64,2% skips» ya mide 183,5 y la frase 165: con las tres cosas el tile y su fila crecen de 160,1 a 168,2 px. Los textos que entran tiran las crudas o la palabra «skips». No se tocó el CSS. **v=296**: el planificador levantó la regla del alto para este tile; a 1.366 su fila crece a 168,2 y la de ARRIBA baja de 161,3 a 153,2 (el disco ocupa las dos filas: la grilla sigue en 349,4); a 390, 3 renglones, tile 102, grilla +16,2 |

🟩 **La LÍNEA BASE (v=296, tanda 44): los años con el campo se comparan contra esos años, no
contra el total.** El paso «dentro de todo» de 2023-2026 decía «74,9% contra el 64,2% histórico»: un
año bien medido contra un promedio que incluye cinco años (2018-2022) sin el campo, que lo bajan, así
que la frase **exageraba** cuánto se corta de más. Ahora compara contra `lineaBaseSaltos(years)`
(`util/corte-saltos.js`, la que sabe qué años tienen el campo):

```
base = round1( Σ skips / Σ (plays_raw − plays_junk) × 100 )   sobre los años con anioSinCampoSkipped(year) === false
```

- Es la misma cuenta que `totals.skip_pct` restringida a esos años (incluye el año que se mira, como
  el total). **No es el promedio de los porcentajes**: los años no pesan lo mismo (2026 es medio año);
  el promedio daría 68,0 y la base es **68,5** (119.278 / 174.241 = 68,456). Sin sacar la basura
  daría 68,4: el divisor de hasta v=294.
- **Se calcula en el navegador** con `skips`, `plays_raw` y `plays_junk` de `years[]`: no se
  rehornea nada y ningún JSON cambió.
- Texto: «…74,9% contra el 68,5% de 2023 a 2026, los años en que Spotify ya anotaba los saltos.» Sin
  `AVISO_MEZCLA` (ya no mezcla nada). `desde`/`hasta` salen del dato. La frase «de cada 10» dice «En
  esos años cortas N…» y con la base sale en 2026 (7 contra 6). Ramas, umbral y nombres, iguales.
- Si `lineaBaseSaltos()` da `null` (menos de dos años con el campo, o un BYOH sin `plays_junk` /
  `skips`), el paso queda **exactamente** como en v=295: contra el total, con el aviso.
- Guardas: `tests/corte-saltos.test.mjs` secciones 2 (tabla de reemplazos sobre la referencia de
  v=291, que no se regenera) y 6, y el «de cada 10» de `tests/skip-por-anio.test.mjs` sección 4.

**Versiones, las tres a la vez** (misma lógica que el `gid`): `STATS_VERSION` 3 → 4 en
`gen-stats.py` (el sello del JSON), 2 → 4 en `history-processor.js` (el BYOH; estaba
desfasado) y 4 → 5 en `history-keys.js` (la clave de IndexedDB y el `?v=` del JSON), con
`OWNER_PREV_KEYS.stats` **vacía**. Un BYOH ya importado conserva el número viejo en su
IndexedDB hasta reimportar (anotado, no migrado).

**El copy que nació del número malo** (`pasoDentroDeTodo`, `wrapped-apertura.js`): la rama del
medio dice «aguantas más» (sin «mucho»: entra con 3 puntos) y «En todo tu historial cortas N de
cada 10 canciones; este año, M» en vez de «Antes cortabas…; ahora…» —el total incluye el año
que se mira— y solo cuando N ≠ M. El umbral de 3 puntos no se tocó.

**Antes de hornear, la copia; después, `python3 scripts/verificar-rehorneado.py --respaldo …`**
(sale con código ≠ 0; probado en rojo contra un horneado de ceros). `gen-stats.py` sin el
export sigue imprimiendo «OK» y escribiendo ceros.

Guardas: `tests/skip-por-anio.test.mjs` (103; 135 desde v=295) y
`tests/calendario-dias.test.mjs` (73; 76 desde v=295), que hasta v=290 afirmaba **las dos**
fórmulas y ahora afirma que coinciden.

### La importación «solo el detalle» (para el owner)

⚠️ **El owner no puede pasar por `saveMyHistory()`.** Escribe las ocho claves
`local_{uid}_history_*`, y `loadOne()` las consulta **antes** que los JSON
horneados del repo: a Ian le pisaría las siete vistas de historial con datos
recalculados en el navegador, sin las correcciones a mano de los JSON («Birds In
The Trap Sing McKnight», v=151) ni las tapas de `bake-covers.py`. Y pasaría sin
fallar.

Por eso `importarSoloElDetalle()` (`features/import-history.js`) **no corre
`processStreamingHistory()`**, lee archivo por archivo y guarda **una sola
clave** por `guardarSoloDias()`. Lo ofrece el panel del día cuando no hay
detalle.

🟩 **Y desde v=298 (tanda 46) es un candado, no una advertencia.** Hasta v=297
ningún paso del camino lo impedía: `openImportHistory()` abría el selector para
cualquiera, `handleFiles()` procesaba sin mirar el uid y `saveMyHistory()`
escribía sin preguntar. La regla vive **una sola vez**, en
`motivoSinImportCompleto()` (`features/history-data.js`, exportada): devuelve
`'owner'` si `/me` es `HISTORY_OWNER_ID`, `'identidad'` si la identidad está sin
confirmar (`/me` caído, el id viene de `fonoteca_last_user_id`) y `null` si se
puede. No suma ningún `/me` (va por el memo de `getCurrentUserId()`). **Tres
capas, y las tres llaman a esa función** (ninguna compara contra
`HISTORY_OWNER_ID` por su cuenta; en `src/js/` hay 3 comparaciones: `isOwner()`,
`loadOne()` y la guarda):

1. `saveMyHistory()` **tira** antes de la primera escritura
   (`err.importDelOwner = true` para el owner, `err.identidadSinConfirmar = true`
   sin identidad): no se escribe ninguna de las ocho claves. Es la que importa.
2. `handleFiles()` pregunta **antes** de leer, descomprimir o procesar nada, y
   si dice que no reabre la explicación: no se gastan los ~5 s para terminar
   rechazado.
3. `openImportHistory()` enseña la explicación («Tu historial ya está en la
   app») dentro del mismo modal, **sin** zona de arrastre, **sin**
   `<input type="file">` y **sin** «Borrarlo» —`clearMyHistory()` se llevaría
   también `local_<owner>_history_days`—. Sin identidad, el cartel de
   `identityLockedMessage('La importación')`, sin copy nuevo.

🟩 **Y desde v=309 (tanda 57) el candado tiene CUATRO puntos**: las tres capas del import
y **`clearMyHistory()`**, que llama a la misma `motivoSinImportCompleto()` antes del primer
`idbDel` y tira con `errorImportBloqueado()` (mismas marcas). Hasta v=308 no preguntaba nada:
con el owner se llevaba `local_<owner>_history_days` (lo único que guarda «solo el detalle», y
que se rehace solo volviendo a pasar el ZIP; ningún botón llegaba ahí porque la capa 3 esconde
«Borrarlo», o sea una puerta sin cerradura detrás de una pared), y sin uid volvía en silencio,
así que «Borrarlo» anunciaba «Historial local borrado» sin haber borrado nada. Ahora sin uid
también tira, y el handler de `#ih-clear` lo atrapa: toast rojo, sin cerrar el modal y sin
recargar. Las comparaciones contra `HISTORY_OWNER_ID` en `src/js/` siguen siendo **3**.
⚠️ **Consecuencia, a propósito: el owner no tiene ninguna forma de borrar su detalle por día
desde la app** (anotado en `PENDIENTES.md`; si lo quiere, es otro encargo). Para un amigo con
identidad confirmada no cambió nada. Guardas en `tests/import-guarda-owner.test.mjs` (owner,
identidad, sin uid, el amigo como conservación, la lectura estática y el handler REAL de
`#ih-clear` con la guarda en contra). ⚠️ Ese último caso **no está en el banco**: ahí el memo de
`getCurrentUserId()` (`api.js`) no se puede vaciar sin tocar producción, así que la guarda no
puede cambiar de opinión con el modal abierto; en Node el doble no memoiza.
Desde v=341, además, `clearMyHistory()` tira si alguna de las ocho claves no se pudo borrar.

**Las cuatro puertas** que llegan a `openImportHistory()`: el botón «Mi
historial» (`app.js`, `my-history-btn`), `window.__openImportHistory`, el
delegado de `[data-open-import]` de `bindOwnerLockedButtons()` (el «Ya tengo mi
ZIP» de `ownerLockedMessage()`) y el botón «Importar mi historial entero» del
panel de un día sin detalle de `#calendario` — que, además, **ya no se pinta**
cuando la guarda dice que no (`calendario.js`, `importCompletoBloqueado`); «Cargar
el detalle por día desde tu export» queda igual. La identidad sin confirmar
también bloquea: el id guardado puede ser el del owner, y con `/me` caído
`saveMyHistory()` no podría guardar de todos modos.

La importación «solo el detalle» (`guardarSoloDias()`) **no pasa por la guarda**
y sigue igual para el owner y para cualquiera.

🟩 **«Limpiar caché» conserva las claves `local_*` desde v=300 (tanda 48).** Hasta
v=299 el botón se llevaba al owner `local_<owner>_history_days` —el detalle por
día, lo único que guarda esta importación— y a un amigo las ocho claves de su
ZIP, o sea todo su historial; rehacer cualquiera de las dos pide volver a pasar
el ZIP, y el toast decía que se conservaban los likes y las dos bases sin nombrar
el historial. No es caché: es dato que el usuario subió y que no se puede volver
a bajar. `CONSERVAR_PREFIJOS` (`util/limpiar-cache.js`) suma `LOCAL_HISTORY_PREFIX`
(`history-keys.js`, lo usa `localKey()`); es `local_` a secas porque el uid va en
el medio de la clave, y `localKey()` es el único sitio de `src/js/` que arma
claves así. Para borrarlo queda el «Borrarlo» del modal (`clearMyHistory()`).
Y una puerta de lectura estática en `tests/import-guarda-owner.test.mjs`:
`idbSetCached(localKey(` con un tipo que no sea `'days'` aparece SOLO dentro de
`saveMyHistory()`. Guardas:
`tests/import-guarda-owner.test.mjs` (Node, dobles; mira las escrituras del doble
de IndexedDB) y el banco `tests/banco/import-guarda.html` (la app entera en tres
iframes: owner, id de prueba y `/me` caído; en `prepush`).

⚠️ **Cede el hilo con `MessageChannel`, no con `setTimeout`**: Chrome estrangula
`setTimeout` a **uno por minuto** en una pestaña oculta, así que 19 archivos con
`setTimeout(0)` entre cada uno tardarían 19 minutos y parecerían colgados.

🟩 **El import COMPLETO ya no congela el cartel (v=297, tanda 45).** Hasta v=296
el `onProgress` de `handleFiles()` era `async` con un `await` que nadie esperaba
y `processStreamingHistory()` corría sincrónica de punta a punta: medido en
Chrome headless con el export real de Ian, **una sola long task de ~3,7 s** y el
cartel quieto. Ahora:

- `processStreamingHistory()` es **`async` y cede ella misma**: recibe `ceder`
  (una función que devuelve una promesa) y `presupuestoMs` (**50** por
  defecto); en cada punto de control llama a `onProgress` —sincrónico, solo
  pinta— y, si pasaron 50 ms, hace `await ceder()`. Sin `ceder` no cede nunca
  (así la usan los tests y Node). **Una sola implementación**: ni copia
  sincrónica, ni Web Worker, ni algoritmo nuevo; el `plays.sort` sigue siendo
  una llamada.
- `handleFiles()` le pasa **`ceder: cederElHilo`**, la de arriba: un solo
  `MessageChannel` para los dos caminos del import (el otro `new MessageChannel`
  de `src/` es el del mosaico, `util/mosaico.js`, y no tiene que ver).
- Puntos de control: después de cada archivo en la deduplicación y en el
  acumulador de días, cada `progressStep` del bucle de agregados (arriba de la
  iteración, para que los `continue` no lo salteen) y entre los bloques del
  armado posterior, más cada 500 vueltas dentro de `skipStats` y
  `artistTracks` (eran ~640 ms seguidos, `skipStats` solo ~260).
- **La salida es idéntica byte a byte**: los ocho payloads, sin
  `generated_at`, dan el mismo `sha256` antes y después sobre el export real
  (y con `ceder` de 50 y de 0 ms). Lo vigila `tests/import-cede.test.mjs`.
- Medido en headless (dato real, máquina headless, dos corridas por lado): el
  hueco más largo entre frames pasa de 3.683–3.817 ms a 233–250 ms (y ~117 ms
  dentro del procesamiento: el mayor cruza al arranque de `saveMyHistory()`),
  de 5 a 58–59 frames, el cartel cambia en 36–39 frames en vez de 1, y la
  duración pasa de 3.575–3.699 ms a 3.863–3.870 ms (~1,06×).

⚠️ **NO verificado: la pestaña oculta.** `MessageChannel` no se estrangula, pero
en headless no se puede comprobar; queda sin dar por bueno. Y el `setTimeout`
de 60 ms que `handleFiles()` espera antes de procesar (para que se pinte el
overlay) sigue ahí: no estaba en el alcance. La lectura de archivos, la
descompresión del ZIP y `saveMyHistory()` no se tocaron.

### El contraste del selector de año: anillo, no blanco sobre el acento

🔴 **No reusa `.covers-chip`, y es deliberado.** Su `.is-on` pinta
`color: white` sobre `background: var(--color-accent)` y da **violeta 5,70 ·
ámbar 2,84 ✘ · aguamarina 1,89 ✘ · papel 7,10**: falla AA en dos de los cuatro
presets desde hace versiones (anotado en `PENDIENTES.md`). `.cal-anio.is-on` usa
un **anillo** (`box-shadow` del acento) con el texto en `--color-text`:
**15,91 · 14,82 · 13,63 · 12,92**, medido el 10/10 con las transiciones
terminadas.

Y el pie y los textos de pista van en `--color-text-secondary` y **no** en
`--color-text-muted`: el muted da **2,48 · 3,00 · 3,02 · 3,52**, o sea que falla
AA en los cuatro. La jerarquía la hace el tamaño, no el color. ⚠️ El resto de la
app usa muted para los textos de pista y arrastra el mismo problema: anotado, no
tocado.

### ⚠️ Medir contraste: componer el ALFA, o el número es inventado

Pisado en esta tanda. `.cal-anio.is-on` tiene `background: var(--color-accent-tint)`
—el acento al 10 %— y leer sus tres primeros números como si fuera opaco daba
**2,50 en ámbar y 1,68 en aguamarina**: un defecto de accesibilidad que **no
existe**. Compuesto de verdad sobre el fondo da 14,82 y 13,63. Hay que componer
capa por capa hasta una opaca, y también el alfa (y la `opacity`) del texto.
Es la misma familia que la medición a mitad de transición del 09/10.

### 🔴 La CUARTA trampa de la captura: `setDeviceMetricsOverride` la congela

Pisada en esta tanda y es la peor de las cuatro, porque la captura **sale bien**.
El conductor llamaba a `Emulation.setDeviceMetricsOverride` antes de cada
captura (para estirar el viewport al alto del recorte) y
`clearDeviceMetricsOverride` después. Con eso, dos estados **visiblemente
distintos** —el día pico con su anillo blanco y sin él— daban PNG **byte a byte
idénticos**: 11.383 B los dos. Comprobado que la diferencia existía: el
`box-shadow` computado era `rgb(240,240,245) 0 0 0 2px, …` en uno y `none` en el
otro, con la celda en x=676 y=311, dentro del recorte. Sin el override, los
mismos dos estados dan 12.959 B y 11.925 B y `cmp` los separa.

**La regla: el viewport se fija UNA sola vez, al arrancar, con alto de sobra, y
no se vuelve a tocar durante la corrida.** Y antes de disparar se comprueba que
el recorte entre en el viewport y que `scrollY === 0`; si no, se para en vez de
capturar algo dudoso. Las otras tres trampas (el `IntersectionObserver` que
`captureBeyondViewport` no dispara, el `clip` en coordenadas de página y la
guarda de animaciones que no puede ser global) siguen valiendo y están en
`fonoteca-migracion/CONTEXTO-TECNICO.md`.

### Las guardas

| qué | dónde | corre en |
|---|---|---|
| la apertura del Wrapped no cambió, byte a byte (2025; 2018 salvo su rótulo nuevo; 2019–2026 por hash) | `tests/calendario-anual.test.mjs` (77) | `npm test` |
| los minutos cuadran día por día + los saltos (año por año, una sola definición) | `tests/calendario-dias.test.mjs` (73) | `npm test` |
| los años suman el total · diez reproducciones contadas a mano · el copy de «dentro de todo» | `tests/skip-por-anio.test.mjs` (103) | `npm test` |
| abrir no gasta · la playlist cuesta 2 y 3 | `tests/banco/calendario.html` | `npm run prepush` |
| al owner el panel sin detalle no le ofrece el import completo (v=298) | `tests/banco/import-guarda.html` | `npm run prepush` |

El instrumento de las capturas es `tests/banco/calendario-fotos.html` y **no va
en `prepush`**: espera a un conductor externo, como `mosaico.html` sin `auto=1`.
El conductor vive en el repo privado
(`fonoteca-migracion/driver-capturas-calendario-2026-10-10.mjs`).

## 🌧️ `#lluvia`: cuando llueve (v=358)

Tus minutos en los días de lluvia de Mar del Plata, contra los días sin lluvia. Ruta `#lluvia`, menú General, detrás de
«Mapa de artistas», icono propio (`ICONS.lluvia`, la «cloud-rain» de Lucide), tarjeta de inicio y cabecera «Cuando llueve»
(«Tus minutos en los días de lluvia de Mar del Plata.»). Tanda 117, con el dato de la 116.

| archivo | qué | probado en |
|---|---|---|
| `src/data/lluvia-mar-del-plata.json` | la lluvia diaria, tal cual la dejó la tanda 116 (`sha256` `0a7908f6…0d57`) | `tests/lluvia.test.mjs` (el hash y la tabla por año de la 116) |
| `scripts/gen-stats.py` → `src/data/history-days-local.json` | los minutos por día en hora de Mar del Plata: `{ version, zona_horaria, utc_offset_seconds, generated_at, from, min[] }` | `tests/lluvia-dia-local.test.mjs` |
| `util/lluvia.js` | PURO: la ventana, la clase de cada día, las cuentas y los textos | `tests/lluvia.test.mjs` |
| `features/lluvia.js` | la vista: carga, candado y pinta; `leerLluvia()` vive acá | `tests/banco/lluvia.html` (en `prepush`) |
| `history-keys.js` / `features/history-data.js` | `DAYS_LOCAL_VERSION`, `LLUVIA_VERSION`, `OWNER_KEYS.daysLocal`, `loadDaysLocal()` con `OWNER_PREV_KEYS.daysLocal` VACÍA | `tests/likes-cache-policy.test.mjs` (nueve claves del owner) |

**De dónde sale la lluvia.** Open-Meteo, API histórica, `precipitation_sum`: un **reanálisis** (un modelo meteorológico) en la
celda de Mar del Plata, no el pluviómetro de la ciudad. 🔴 **No se vuelve a pedir**: el dato es el de la 116, se copió byte a
byte y no se reformatea. La licencia es **CC BY 4.0 y el crédito es obligatorio**: el pie enseña `aviso` y `atribucion` del
JSON (la vista no tiene su propia copia; `trozosAtribucion()` saca los paréntesis con las URL y arma los dos enlaces).
Costo de la app: ninguno; es un archivo del propio Pages.

**El día local, y por qué hace falta.** `years[].days` son días UTC: un día UTC D en Mar del Plata va de las 21:00 de D−1 a las
21:00 de D, y cruzarlo contra la lluvia (días locales) mezcla tres horas del día anterior.
- `build_stats(plays, img_idx, dias_local=None)` acumula en ms, **en el mismo sitio del bucle que `yb["days"]`**, con la fecha de
  `ts − 3 h`. Es un parámetro y no un noveno valor de retorno: `main()` desempaqueta ocho y los tests leen `[-1]` y `[4]`.
- Hora fija **UTC−3** (Argentina no tiene horario de verano desde 2009; el JSON de la lluvia dice −10800). Lo que se corre es la
  fecha del HISTORIAL, nunca la de la lluvia. `util/lluvia.js` no suma ni resta ninguna hora: los dos JSON ya están en local.
- `main()` compara las dos sumas en ms antes de abrir ningún archivo; si no cuadran, sale con la guarda y no escribe nada.
- 🔴 **Las demás vistas siguen en UTC**, y ninguna lee este archivo (la regla de «Zona horaria…», arriba, no cambió).
- Con el export de hoy: `Σ ms local 16601902926 = Σ ms UTC 16601902926`; 1.909 días locales con minutos contra los 1.910 de
  `totals.days_active` (las mismas reproducciones, otro corte).
- ⚠️ Con un export nuevo, se hornea igual que los otros. `verificar-rehorneado.py` todavía no mira este archivo (su lista son los
  de antes): anotado en `PENDIENTES.md`.

**La regla y la ventana.** 🔴 «Día con lluvia» = **1 mm o más**, comparado en décimas enteras (`Math.round(mm × 10) >= 10`: 0,9
no, 1,0 sí). Sin tercera categoría ni selector. La ventana son los días con los dos datos, **sin el primero ni el último del
historial** (pueden estar a medias). Un día sin reproducciones son 0 minutos, no «sin dato», y entra en la media. Las cuentas van
en enteros: la media es `round(Σ décimas / N)`; la mediana, con N par, el promedio de los dos del medio; se enseñan los minutos
sin decimales y los % con uno. Hasta v=358, la frase de la diferencia restaba las dos medias en décimas y redondeaba el resultado;
desde v=359 esa frase no existe (ver la nota de abajo).

**Con el dato de hoy** (REAL, contado el 05/11/2026 con `util/lluvia.js`): del 15/08/2018 al 21/10/2026, 2.990 días. Con lluvia
824: sonó algo en 539 (65,4 %), media 96, mediana 61. Sin lluvia 2.166: sonó algo en 1.368 (63,2 %), media 91, mediana 51. ⚠️ **Esos
5 min no dicen gran cosa**: la media por año va de 13 a 220 min, y por año la diferencia cambia de signo (5 años más, 4 menos). Por
eso la pantalla dice que compara días, no causas, y por eso la tabla por año no se esconde.

**Qué ve cada uno.**
- Sin historial, el cartel de bloqueo de `#records`.
- Un amigo con su historial importado, una línea («La lluvia se cruza con el historial que está guardado en la app, y el tuyo no
  lo está.») y nada más: sin botón de importar y sin pedir ningún JSON. El import (`history-processor.js`) no produce el día local,
  y la lluvia es de Mar del Plata.
- `loadDaysLocal()` en `null` con anotación de `daysLocal`: `avisoHistorialIlegibleHtml()` en vez de la vista.
- La lluvia que no se puede leer (500, `fetch` que rechaza, 200 con HTML): «No se ha podido leer la lluvia. Recarga la página para
  volver a intentarlo.», el error crudo a `console.warn('[lluvia] …')` y ningún número.

**El costo.** Abrir = **1 `/me`** (+1 del arranque) y **0 de todo lo demás**: ver «💰 Cuánto cuesta abrir cada vista» y «🤝 Qué anda
sin los datos de Ian».

**Lo que quedó AFUERA, a propósito.** Otras ciudades, fuentes o variables; `horas[]` en pantalla (está en el archivo y nadie la lee);
otro umbral; cruzar con temas, artistas o géneros (pide el detalle por día, que es privado); pintar la lluvia en `#calendario` o
en el Wrapped; pasar a local el historial de las otras vistas.

**Las guardas.** `tests/lluvia-dia-local.test.mjs` (`main()` de verdad sobre reproducciones INVENTADAS, con las guardas de la tanda
41 apagadas solo en ese proceso y `FONOTECA_OUT_DIR` a una carpeta temporal: `02:59:59Z` al día anterior, `03:00:00Z` al mismo, el
borde del año, 29 s, sin uri, basura, un día en 0, las dos sumas, con tres `TZ`). `tests/lluvia.test.mjs` (lo puro, con días inventados
contados a mano, y el JSON de la 116: los bytes, el `sha256`, la tabla por año, el aviso y la atribución). El banco
`tests/banco/lluvia.html` + `lluvia-caso.html` + `lluvia-datos.mjs` (en `prepush`; el caso sirve los dos JSON, inventados): **A** el
costo; **B** los números = la cuenta a mano; **C** el trío de la lluvia caída; **D** el amigo; **E** salir a mitad; **F** sin desborde
a 1366×591 y 390×844; **G** el pie; **H** el trío del historial caído; **I** el contraste en los cuatro presets. Peor contraste
medido: violeta 6,36 · ámbar 6,20 · aguamarina 6,27 · papel 6,51. Capturas:
`fonoteca-migracion/driver-capturas-t117-2026-11-05.mjs`.

**v=359 (tanda 118): la frase de la diferencia se fue.** Decía «Los días con lluvia escuchas de media 5 min más que los días sin
lluvia.». 🔴 **El criterio es del planificador**: 5 minutos entre 824 y 2.166 días no alcanzan para un titular, año por año el reparto
es 5 para un lado y 4 para el otro (no hay un sentido que se repita), y entre años pesa más cuánto se escuchaba en esa época (de 13 a
220 min por día) que la lluvia. La pantalla enseña los números y la vuelta por año, sin sacar conclusión. `fraseDiferencia()` y
`.lluvia-frase` se borraron, y ninguna frase dice cuántos minutos de diferencia hay.

- **La línea de los años** (`lineaAnios(porAnio(filas))`, `<p class="lluvia-linea" data-lluvia-anios>`, entre las tarjetas y
  `[data-lluvia-causa]`): «Año por año, la media de los días con lluvia sale más alta en N y más baja en M.»; con empates, «… más alta
  en N, más baja en M e igual en K.»; con años sin días con lluvia o sin días sin lluvia (`null`), que no cuentan, se agrega «(J sin días
  de los dos tipos.)». 🔴 **Compara en décimas enteras** (`mediaConD > mediaSinD`), no los minutos redondeados de la tabla: 123,4 y 123,1
  se enseñan los dos como «123» y no empatan. Con un solo año, la línea no sale.
- **El recorte** (`lineaRecorte(dias, lluvia)`, `<p class="lluvia-linea" data-lluvia-recorte>`, justo debajo de `[data-lluvia-linea]`):
  el cuerpo es una oración fija, para que el número de días no se lea como el período entero; las cuatro fechas van en el `title`,
  leídas de los dos JSON con `fmtDia`. El último día del historial sale de `from` + `min.length − 1`.
- **Las guardas**: `tests/lluvia.test.mjs` (`RAIZ_LLUVIA=<carpeta>` lo corre contra otra copia: lineaAnios, lineaRecorte con `TZ` de
  Buenos Aires y Tokio, N = días con lluvia + sin lluvia = historial − 2 cuando la lluvia lo cubre, un caso que no es «− 2», y una lectura
  estática de la vista) y la puerta B del banco `lluvia` (no existe `[data-lluvia-frase]`, la cuenta a mano de las dos líneas y su lugar).
  Rojo contra v=358: 40 asserts del test, y el banco en la puerta B. La puerta I mide el contraste de las dos líneas nuevas.

## 🌧️ Qué escuchaste los días de lluvia (v=368)

La tanda 131, pedido de Ian: en `#lluvia`, tocar un día con lluvia y ver qué escuchó ese día (los artistas y los temas, con sus
minutos), igual que el panel del día de `#calendario`.

**`diasLocal`, el día de Mar del Plata dentro del detalle.** `crearAcumuladorDeDias()` (`history-processor.js`) agrupa cada
reproducción **a la vez** por su día UTC (`dias`, lo de siempre) y por su día local (`diasLocal`, nuevo): la fecha de `ts − 3 h`,
UTC−3 fija, **la misma cuenta que `UTC_OFFSET_LOCAL_SECONDS` de `gen-stats.py`** (Argentina no tiene horario de verano desde 2009).
Misma forma (`{ min, crudas, validas, saltos, temas: [[i, min, veces]] }`), **el mismo diccionario `temas`**, y las mismas reglas en
el mismo bucle (la deduplicación, sin uri fuera, la basura, los 30 s, el orden por `ts` mínimo DENTRO del día local): no hay
segunda pasada ni segunda copia. 🔴 **`dias` no cambió ni un byte** (lo afirma el test con el `sha256` de `dias` y de `temas` de
v=367). **`DAYS_VERSION` pasó de 1 a 2**; la clave de IndexedDB es la de siempre (`local_<uid>_history_days`) y ningún sitio de `src/`
compara esa versión (`loadDays()` mira `!!d.dias`), así que un detalle v1 se sigue leyendo en `#calendario` igual que antes. Los dos
caminos que escriben el detalle lo traen solos: la importación «solo el detalle» y el import completo de un amigo. Ninguna firma
cambió. ⚠️ `tests/lluvia.test.mjs` sigue afirmando que `history-processor.js` no nombra `daysLocal` ni `days-local`, y sigue siendo
cierto: el import no produce `history-days-local.json` (el archivo del owner); produce `diasLocal` dentro de `days`.

**Por qué `#lluvia` no lee `dias[iso]`.** Es el día UTC, que en Mar del Plata va de las 21:00 del día anterior a las 21:00 de ése:
sus temas no serían los de ese día y sus minutos no cuadrarían con los que la misma pantalla dice (que salen de
`history-days-local.json`, en hora local). Enseñarlo sería mentir con formato de dato. `#calendario` sigue en UTC y **no lee
`diasLocal`**.

**Un detalle viejo** (cargado antes de v=368, sin `diasLocal`): el panel de `#lluvia` dice «Tu detalle por día se cargó con una versión
anterior de la app y no sabe separar los días a la hora de Mar del Plata. Vuelve a cargarlo desde tu export para verlo aquí.» y el
botón «Cargar el detalle por día desde tu export». **Nunca** las listas de `dias[iso]`. Para verlo, Ian tiene que volver a cargar el
detalle una vez.

**El módulo compartido: `ui/dia-escuchado.js`.** `armarDia(dia, temas)` (pura: los temas del día y los artistas por minutos),
`temasConVeces()`, `listasDelDiaHtml(artistas, temas)` («Artistas del día» y «Temas del día») y `conectarListasDelDia(raiz)` (las
fichas, `attachArtistCard` y `openTrackCard`, **solo dentro de la raíz**), más `fmtMinutes` y `num`, que se fueron de `calendario.js`.
Lo usan `#calendario` (el panel del día) y `#lluvia`. 🔴 **El panel de `#calendario` es byte a byte el de v=367**: el `sha256` de su
HTML en tres días (con detalle, con minutos sin detalle, sin nada) es el mismo, y `armarDia()` da lo mismo que el `datosDelDia()` de
v=367 (sacado con `git show`) en 118 días. Las clases de las listas (`.cal-lista`, `.cal-fila`…, en `main.css`) se quedaron; su dueño
es el módulo, y ningún listener de ninguna vista las barre en todo el documento. Los formateadores se importan, no van por
parámetro: las dos vistas enseñan las mismas listas.

**`#lluvia`, lo nuevo.**
- Las fechas de «Los días más lluviosos» son un `<button type="button" class="lluvia-dia-btn" data-lluvia-dia>` (foco y teclado de
  serie). El texto de la celda no cambió.
- **«Todos los días con lluvia»** (`<section data-lluvia-todos>`, debajo de los más lluviosos): los días de la ventana con 1 mm o más
  (`f.lluvia`, la MISMA clase de `util/lluvia.js`; `diasConLluvia()` solo los filtra y ordena), del más nuevo al más viejo, de a 25
  (`DE_A`). El botón dice cuántos vienen: «Mostrar 25 más» y, al final, los que queden («Mostrar 9 más»). 🔴 Los minutos de cada fila
  salen de `history-days-local.json`: **el detalle no se lee para pintar la lista**.
- **El panel** (`panelDelDia(fila, detalle)`, exportada, devuelve `{ caso, html }`; un `openModal` con `.lluvia-panel`): la fecha y
  «X mm · Y min» (Y de `history-days-local.json`) y, según el caso: `listas` (las de `ui/dia-escuchado.js`); `nada` («Ese día no sonó
  nada.», con 0 min, y nada más); `sin-detalle` («Qué sonó cada día vive solo en tu navegador y todavía no está cargado.», la nota de
  que no se publica y el botón); `version-anterior` (arriba); `sin-dia` («El detalle cargado no tiene este día: vuelve a cargarlo desde
  tu export.» y el botón). Nunca listas vacías sin explicación. **Sin «Crear playlist con este día»**.
- El detalle se lee con `loadDays()` **la primera vez que se toca un día** y queda en memoria de la vista; después de leerlo se
  pregunta por la vigencia de la ruta (si te fuiste, no se abre nada). El botón llama a `importarSoloElDetalle()` tal cual; al terminar
  bien, la vista relee el detalle con `loadDays()` y, si el panel sigue abierto, lo cierra y lo abre otra vez con el detalle nuevo.
- El amigo, la lluvia caída y el historial caído no cambian: ahí no hay lista que tocar. Aunque el import de un amigo ahora traiga
  `diasLocal`, la vista no le abre la lista (la lluvia es de Mar del Plata).
- El CSS, en `components.css` (`.lluvia-dia-btn`, `.lluvia-todos`, `.lluvia-mas`, `.lluvia-panel…`; `.modal.lluvia-panel` con dos
  clases para ganarle a `.modal` de `main.css`, que no se tocó). Textos en `--color-text-secondary`. Nada se mueve: ninguna media
  query de movimiento nueva.

**El costo.** Abrir `#lluvia`: **1 `/me`**, como antes, y **no lee el detalle**. Tocar un día, «Mostrar 25 más» y el panel: **0
peticiones** a cualquier host (el detalle es IndexedDB). Cargar el detalle: lo de siempre de `importarSoloElDetalle()` (lee archivos
locales, 0 red). Medido en el banco el 14/11/2026.

**Lo que quedó FUERA, a propósito.** `#calendario` (y cualquier otra vista) en hora local; hornear o publicar el detalle; `#lluvia`
para un amigo; «Crear playlist con este día» en `#lluvia`; otras ciudades, variables o umbrales, `horas[]`, y cruzar la lluvia con
géneros o artistas de todo el historial; el tamaño de la copia completa y de la sincronización (el `CENSO` no se tocó: la fila de
`local_` va con `fusion: TUYA`, que conserva el valor entero sin mirar adentro); volver a cargar el detalle de Ian (lo hace él).

**Las guardas.** `tests/lluvia-dia-detalle.test.mjs` (`history-processor.js`, `ui/dia-escuchado.js`, `calendario.js` y `lluvia.js`
REALES; `tests/dobles/loader-t110.mjs` para el resto; reproducciones INVENTADAS en `tests/dobles/dias-t131-datos.mjs`; el panel de
`#calendario` por `tests/dobles/panel-calendario-t131.mjs`; `RAIZ_T131=<carpeta>` lo corre contra otra copia): `diasLocal` con los
bordes contados a mano (`02:59:59Z` al día anterior, `03:00:00Z` al mismo, el 1/1 a las 02:00Z al 31/12, un tema en dos días
locales); `dias` y `temas` con el `sha256` de v=367; **la paridad con `gen-stats.py`** (`main()` de verdad: 122 días locales, la misma
lista, diferencia máxima 0,1 min); `DAYS_VERSION` 2; `armarDia()` contra `datosDelDia()` de v=367; los tres `sha256` del panel; los
cinco casos del panel de `#lluvia`; las lecturas estáticas; ninguna media query de movimiento nueva y el `sha256` de `main.css`. Rojo
contra v=367 en 11. El banco **`tests/banco/lluvia-dia.html`** (+ `-caso.html`, `-datos.mjs`, `-idb.mjs`; en `prepush`): **A** abrir = 1
`/me` y 0 lecturas del detalle; **B** la lista = la cuenta a mano (59, 25 → 50 → 59, del 29/04 al 03/01), «Mostrar 25 más» = 0;
**C** el 29/04 LOCAL (no el UTC), tocar = 0 y una sola lectura; **D** 0 min, sin entrada, detalle viejo, sin detalle; **E** salir con
el detalle leyéndose (`lluvia-dia-idb.mjs` retiene la lectura por import map): 0 escrituras y ningún panel; **F** sin desborde a
1366×591 y 390×844; **G** el contraste en los cuatro presets (peor 6,20, ámbar). Rojo contra v=367 en la puerta B. Reloj virtual 6,6 s:
corre con el defecto de 45.

## 💰 Cuánto cuesta abrir cada vista (2026-10-06)

Esta tabla **no existía** hasta hoy, y los cuatro encargos anteriores la daban por
hecha: por eso los presupuestos se venían estimando a ojo y se pasaron cuatro
veces (48 peticiones de un tope de 12, el 04/10). Construida **leyendo el
código, 0 peticiones**. Cada fila dice de qué capa sale su número.

⚠️ **«Abrirse» es lo que dispara `render()` solo**, sin tocar nada. Lo que cuesta
un botón («Analizar», «Elegir más artistas…», «Actualizar») NO está acá: esa es
otra tabla y nadie la pidió todavía.

### Las constantes que mandan

| símbolo | qué es | valor de la cuenta de Ian | capa |
|---|---|---:|---|
| `L` | me gusta | **9.548** → `ceil(L/50)` = **191** págs. | medida 2026-07-17 |
| `P` | playlists que devuelve `/me/playlists` | **97** (42 propias) → `ceil(P/50)` = **2** | medida 2026-08-23 |
| `W` | pistas de «w three» | **3.011** → `ceil(W/100)` = **31** págs. | medida 2026-08-16 |
| `T` | pistas de la playlist espejo («anothertwo») | **~9.000** → **~90** págs. | medida (CLAUDE.md) |
| `A` | discografías en `discover_disco_base_v1_*` | **351** → `ceil(A/40)` = **9** | medida 2026-10-03 |

`paginateAll` corta con `!data.next`, así que son **exactamente `ceil(n/limit)`**
peticiones, sin página vacía de más. `/me/tracks` y `/me/playlists` van de a 50;
`/playlists/{id}/items` de a 100; `/me/library*` de a **40**
(`LIBRARY_URIS_POR_REQUEST`).

**Frío vs. caliente.** «Caliente» = mismo navegador, cachés puestos. Los tres
cachés que deciden casi todo:

- **Likes** (`idb`, **sin caducidad**): con el caché puesto, `getAllLikedTracks()`
  son **0** peticiones.
- **Playlists** (`localStorage`, TTL 24 h): `getAllUserPlaylists()` → **0**.
- **Items de playlist** (`idb`, validado por `snapshot_id`): `getAllPlaylistItems()`
  en caliente es **1** petición (`/playlists/{id}?fields=snapshot_id`), no 0.

⚠️ **`getBestAvailableLikes()` es 0 peticiones SIEMPRE.** Su defecto es
`allowFetch: false` y **nadie en todo el repo pasa `true`** (verificado con grep
el 06/10). Si el caché está frío devuelve `source: 'empty'` y la vista pinta un
cartel. Ésa es la razón de que la mitad de la tabla esté en 0 y la que hace que
el costo NO escale con el tamaño de la biblioteca en esas vistas.

### ⚠️ `#dashboard` NO es 0 peticiones (medido 2026-10-07)

La fila de la tabla decía **0 en frío y 0 en caliente** y estaba marcada «leída del
código». Medido en el navegador con la red cortada y los topes en cero, `#dashboard`
dispara dos cosas que esa lectura no vio:

1. **Un `/v1/me` de más.** Arrancar la app en `#home` cuesta **1** —el gate de
   `testConnection()` en `app.js:257`, que es lo que dice la nota del arranque—, pero
   arrancar en `#dashboard` cuesta **2**: el segundo lo pide `getCurrentUserId()`
   (`api.js:1050`), al que llega `loadOne()` de `history-data.js` para resolver si el
   user es el owner antes de servir el historial. Sale 11 ms después del primero, en la
   misma ráfaga de arranque. Los dos GET se contaron uno por uno en ocho cargas: **2 por
   carga, siempre**, contra **1 por carga** en `#home`.
2. **Las peticiones de playlist NO son de abrir la vista y NO salen de donde se dijo.**
   Corregido el 07/10 **leyendo el código**, que es lo que la medición anterior no hizo:

   - 🟥 **No es `refreshLastSyncLabel()`** (`dashboard.js:238`, la que `render()` llama en
     la línea 103). Esa función cuesta **0**: `getLikesCacheTimestamp()` (`api.js:725`)
     solo mira IDB y `localStorage`, y `getBestAvailableLikes()` (`api.js:687`) tiene
     `allowFetch = false` por defecto, así que devuelve el caché o `source: 'empty'` y
     **no sale a la red por ningún camino**. La atribución del 07/10 era equivocada.
   - 🟩 **Es `hydrateListenedAlbumsCard()`** (`dashboard.js:1241`), que llama a
     `getAllPlaylistItems(P)` (`api.js:996`). Y **no corre al abrir la vista**: la llama
     `renderDashboard()` en la línea 829, o sea **después de pulsar «Usar los de la
     caché»** (`loadData()`). Abrir `#dashboard` y quedarse ahí cuesta **0 playlists**.

   La fórmula, del código: **1** en caliente —el `GET /playlists/{P}?fields=snapshot_id`
   que valida el caché de IDB y devuelve los items guardados— y **1 + ceil(n/100)** en
   frío, con **n** = pistas de la playlist de álbumes escuchados. El 07/10, n = **2.509**
   (la playlist de escuchados de Ian), o sea **27** en frío y **1** en caliente.

⚠️ **De dónde salía el «no se sabe el número»**: de contar **preflight OPTIONS** con la
red cortada (6 y 3 en una apertura), que se reintentan y traen reintentos adentro. Con el
código delante el número sí se sabe, y además la pregunta estaba mal puesta: esas
peticiones no son de abrir la vista.

### ⚠️ `#wrapped` tampoco es 0 peticiones (medido 2026-10-07)

La fila decía **0 en frío y 0 en caliente**, «leída del código». Medido con la red cortada
y `/v1/me` contestado por el driver: **2 GET `/v1/me` por carga**, más un preflight
OPTIONS. Es **el mismo par que `#dashboard`** y por la misma razón — el gate de
`testConnection()` (`app.js:257`) y el `getCurrentUserId()` (`api.js:1050`) al que llega
`loadOne()` de `history-data.js` para resolver si el user es el owner antes de servir el
historial. **Cualquier vista que sirva el historial del owner paga ese segundo `/me`**, y
eso es `#wrapped`, `#records`, `#zeroplays` y `#skips`: sus filas en **0** siguen sin
medir y hay motivo para dudar de las cuatro.

La moraleja es la de siempre y se repite: **«leída del código» no es una medición.** La
fila sobrevivió así desde que se armó la tabla.

### Las vistas del menú

> ⚠️ **CÓMO LEER ESTA TABLA — la capa de cada fila no es decorativa.**
>
> La tabla **se construyó LEYENDO CÓDIGO**, no midiendo, y **se va corrigiendo a
> medida que cada fila se mide en vivo**. Las dos cosas que eso implica:
>
> - **«leída del código» NO es una medición.** Es una predicción, y ya falló
>   **tres veces**: `#home` decía 3 `/v1/me` y es **1** (06/10), `#dashboard`
>   decía **0/0** y es **2** `/me` (07/10), y `#wrapped` decía **0** y también
>   es **2** (07/10). Las tres fallaron hacia ARRIBA o hacia ABAJO sin avisar.
>   Una fila sin medir es una hipótesis con formato de dato.
> - **La columna «capa» dice cuál es cuál**: `leída del código` o
>   `medida el <fecha>`. Al medir una fila **se cambia la capa en el mismo
>   commit**, y si el número no coincide con lo que decía, se deja dicho qué
>   decía antes — las filas `↳` de abajo son eso.
>
> ⚠️ **«En frío / en caliente» es ABRIR LA VISTA**, no usarla. Lo que cuesta un
> clic dentro de la vista va en una fila `↳` aparte y **no se suma al tope** de
> un encargo que solo abre la vista. Confundirlos fue el error de la fila de
> `#dashboard`.

> 🔴 **LA CONVENCIÓN DEL `/me`, que es de donde salieron las tres filas malas
> (auditoría del 08/10, leída del código, 0 peticiones).** Hay **dos** `/me` por
> carga de página y la tabla los mezclaba:
>
> 1. **El del arranque**, 1 y solo 1: `app.js:257` (`testConnection()`) hace un
>    `fetch` CRUDO a `https://api.spotify.com/v1/me`. Se paga una vez por carga,
>    la pida la vista que sea.
> 2. **El de la vista**, 0 o 1: la primera vista que necesite el *id* llama a
>    `getCurrentUserId()` (`api.js:1048`), que hace su propio `spotifyFetch('/me')`
>    y lo memoiza en `_cachedUserId` (`api.js:1046`). De ahí en adelante, 0.
>
> **Por qué el primero no cubre al segundo:** el del arranque va por `fetch` crudo
> y su respuesta la consume `init()` (`app.js:380-382`, `showApp(profile)`); **nadie
> siembra `_cachedUserId` con ella**. El memo solo se calienta desde dentro de
> `getCurrentUserId()`. Son dos caminos que nunca se tocan.
>
> **Y sí, hay una caché que debería taparlo y no lo hace** — dos, de hecho:
> `localStorage['fonoteca_perfil_v1']` (`app.js:122`, el perfil entero, lo escribe
> `guardarPerfil()`) y `localStorage['fonoteca_last_user_id']` (`api.js:1095`), que
> **`getCurrentUserId()` escribe pero nunca lee en el camino feliz**: solo lo lee
> `resolvedUserId()` (`history-data.js`) y solo cuando `/me` ya falló. O sea que el
> id está en disco y se vuelve a pedir igual.
>
> **A partir de acá la columna «en frío» NO incluye el `/me` del arranque.** Se suma
> aparte, una vez. Las filas medidas en vivo que lo incluían quedan con el desglose
> a la vista.
>
> 🟩 **v=345 (tandas 98 y 99): lo que cambió, sin cambiar ningún número de la tabla.**
> (a) El `/me` del arranque ahora también **se usa** para revisar el cambio de cuenta:
> `init()` (y el reintento de la pantalla de cuota) llama a `revisarCambioDeUsuario(profile.id)`
> antes de `showApp`, con el id de ESA respuesta: 0 peticiones nuevas y **sin memoizarlo**
> (`_cachedUserId` sigue vacío; siguen siendo dos `/me` por carga). (b) `getCurrentUserId()`
> guarda la **promesa en vuelo** (`_userIdEnVuelo`): dos llamadas a la vez con el memo frío
> piden UN `/me`, no dos (los dos que vio la tanda 90). 🔴 La consecuencia: **todo lo que pide
> el uid espera el MISMO `/me`; si ese `/me` se cuelga, se cuelga todo lo que lo espera.**
> Hasta v=344 cada llamada concurrente sacaba el suyo y una colgada no trababa a las demás
> (de ahí salió el banco `router-teardown` rehecho: ver «El router también pregunta por la
> vigencia»). El fracaso sigue sin memoizarse: si el `/me` falla, la promesa se suelta y la
> llamada siguiente vuelve a pedir. Ver «👤 Los me gusta del usuario anterior (v=345)».

| vista | en frío (sin el `/me` del arranque) | en caliente | endpoints que dispara | de qué depende | capa |
|---|---:|---:|---|---|---|
| **General** | | | | | |
| `#dashboard` | **1 `/me`** (+1 del arranque = **2** medidos) | ídem | `getCurrentUserId()` de `loadOne()`, vía `loadHistoryStats()` en `render()` | **fijo**, no escala con la biblioteca | **medida en vivo el 2026-10-07** · desglose **leído del código el 2026-10-08** |
| ↳ **al pulsar «Usar los de la caché»**: **1 + ceil(n/100)** = **27** | — | **1** | `1 /playlists/{P}?fields=snapshot_id` + págs. de `/playlists/{P}/items` | **n** = pistas de la playlist de álbumes escuchados (**2.509** el 07/10) | **leída del código 2026-10-07** |
| ↳ lo que decía antes (**0/0**, y después **1 `/me` + 1 `/playlists` + 1 `/items`**) era FALSO | | | | | ver la nota de abajo |
| ↳ **al apretar ⚙ → «Rehacer me gusta desde Spotify» y «Rehacer»** (v=349): **`ceil(L/50)`** a `/me/tracks` (**186** con 9.281), más lo de pintar el Dashboard al terminar (lo de «Usar los de la caché»). «Cancelar», Escape o clic afuera: **0** | — | ídem (con `force` no lee la caché) | `GET /me/tracks?limit=50&offset=…`, de 0 al final | **L** = me gusta en Spotify | **medida en el banco el 2026-10-31** (`tests/banco/rehacer-me-gusta.html`, caso C: 130 inventados → **3** peticiones a `/me/tracks`). En vivo, no: Ian no lo apretó |
| ↳ **⚙ → «Nube…»** (v=391): abrir el modal, **0**; «Conectar», **1 `POST`** al Worker, que hace **1 `GET /v1/me`** (cuenta en la cuota de la app); «Guardar copia en la nube», **1 `GET /copias` + 1 `PUT`** (desde v=393; con una copia más nueva, 1 `GET` más); «Ver copias guardadas» y «Bajar», **1 `GET`** cada uno; «Traer la última copia» (v=393), **2 `GET`**. **0 a Spotify desde el navegador** (salvo 1 `/me` si nadie había preguntado la cuenta en esa carga) | — | ídem | el Worker de Cloudflare del usuario: `/sesion`, `/copias` y `/copias/<fecha>` (más el preflight `OPTIONS` del navegador) | fijo | **medida en el banco** (`tests/banco/nube.html`), con el Worker real corriendo dentro del banco; hecha en la tanda 123, publicada el 2026-12-23 |
| **La nube, sola** (v=393; desde v=404 trae sola; en cualquier vista, a los 10 s de abrir y después cada 30 min): sin unir, **0**; unido, **1 `GET /copias`** por carga y, como mucho cada 20 h y solo si algo cambió, **1 `PUT`**. **0 a Spotify desde el navegador.** Con una copia más nueva de otro navegador, o para recuperar lo que se vació, 1 `GET` más (2 si faltan las dos cosas) y, si nadie había preguntado la cuenta en esa carga, 1 `/me`. Al renovar el token (una vez cada ~23 días), 1 `POST` al Worker, 1 `/me` del Worker y como mucho 1 del navegador | — | ídem | el Worker de Cloudflare del usuario | fijo | **medida en el banco** (`nube`, puertas I, L y N) y en `tests/nube-auto.test.mjs` (la renovación) |
| `#wrapped` | **1 `/me`** (+1 del arranque = **2** medidos) | ídem | `getCurrentUserId()` de `loadOne()`, vía `loadHistoryStats()` en `render()` | **fijo** | **medida en vivo el 2026-10-07** · desglose **leído del código el 2026-10-08** |
| ↳ lo que decía antes (**0/0**) era FALSO: es el MISMO par que `#dashboard` | | | | | ver la nota de abajo |
| ↳ sin historial (`renderLite`) | **2** | **2** | 2 × `/me/top/{artists,tracks}` | fijo | leída del código |
| ↳ **al apretar «Descargar postal (PNG)»** (v=344): **0 a Spotify**, **0 al CDN** | — | ídem | nada de red: la postal «El año en días» no lleva tapas; solo `wrapped-postal.js` y `util/postal-anio.js` del propio Pages la primera vez; abrir «Wrapped» no cambia (0 del módulo) | fijo | **medida en el banco el 2026-10-28** (`tests/banco/postal.html`, historial inventado: 0 a la simulada, 0 pedidos de tapa, 0 a `/image/` con las `img` de 2023 con la forma del CDN). En vivo, no. Hasta v=343 (la postal de las tapas): ≤ 5 al CDN |
| ↳ **al elegir «Siempre»** (v=360; con el recorrido, v=362): **0** a Spotify, iTunes y `/data/`; **1 al CDN**, la tapa del disco de siempre, salvo que esté en caché | — | ídem | ninguno de la API: repinta con lo cargado. La tapa ya se pedía en v=360 (la tarjeta «DE SIEMPRE» lleva la misma `img`) | fijo | **medida en el banco el 2026-11-05** (`tests/banco/siempre-y-play.html`, historial inventado: puerta F, sin tapa, 0 a cualquier host; puerta K, con una remota, 1 recurso, la tapa, igual en v=361 y v=362). En vivo, no |
| ↳ **la ficha de artista** (v=360): abrirla, igual que antes; **tocar un ▶ de fila = un preview** (iTunes/Deezer, cacheado), **0 a Spotify** | — | ídem | `getPreview()` sin `spotifyId` | fijo | **medida en el banco** (1 a iTunes, 0 a Spotify) |
| `#records` | **1 `/me`** (+1 del arranque = **2**) | ídem | `render()` → `loadRecords()` (`records.js:50`) → `loadOne` → `ensureFreshMem` → `resolvedUserId` → `getCurrentUserId` | **fijo** | 🔴 **corregida el 2026-10-08, leída del código.** Decía **0/0** y es la MISMA pieza que `#dashboard` y `#wrapped` |
| `#calendario` | **1 `/me`** (+1 del arranque = **2**) | ídem | `render()` → `loadHistoryStats()` + `loadDays()` → `loadOne` → `getCurrentUserId` (memoizado: los dos comparten el `/me`, es 1 y no 2) | **fijo**, no escala con nada | **medida en la Spotify simulada el 2026-10-10** (`tests/banco/calendario.html`): abrir = **1** petición y es `/me`; cambiar de año y abrir y cerrar el detalle de un día = **0 más**; **0** lecturas que no sean `/me`, 0 rutas sin simular, 0 hosts externos. En vivo, no |
| ↳ **al pulsar «Crear playlist con este día»**: **1 + ceil(N/100)** POST | — | ídem | `POST /me/playlists` + `POST /playlists/{id}/items` de a 100 | **N** = temas del día | **medida en la Spotify simulada el 2026-10-10**: **2** con 30 temas y **3** con 150, exactas y todas POST, **0 GET** |
| `#mapa` (v=304) | **1 `/me`** (+1 del arranque = **2**) · **0 MusicBrainz** | ídem | `render()` → `loadArtistTracks()` → `loadOne` → `getCurrentUserId` (el `getCurrentUserId()` de la vista va por el memo: 0 más); la caché del mapa sale de IndexedDB | **fijo**, no escala con nada | **medida en el banco el 2026-10-14** (`tests/banco/mapa.html`, Spotify y MusicBrainz simulados): abrir = 1 `/me` y 0 a MusicBrainz, también al volver y tras recargar. En vivo, no. Desde v=305 abrir baja además el módulo del mundo (`util/mundo-110m.js`, ~73 KB, del mismo origen: no es cuota de nadie); el banco lo vuelve a afirmar con el mundo puesto |
| ↳ **al pulsar «Buscar países» / «Seguir»**: **1 búsqueda por artista + la grabación si hace falta + 1 por cada área nueva**, de a una y a 1,2 s como mínimo, **0 a Spotify** | — | lo ya guardado: **0** | `musicbrainz.org/ws/2/artist/`, `/recording/`, `/area/<id>` | nº de artistas con ≥ 10 min sin buscar todavía | **medida en el banco** (12 artistas inventados: 23 peticiones sin fallos) y con tope en vivo contra MusicBrainz (ver `fonoteca-migracion/mapa/`) |
| `#puertas` (v=308) | **1 `/me`** (+1 del arranque = **2**) | ídem | `render()` → `loadArtistTracks()` → `loadOne` → `getCurrentUserId`; «Mostrar 100 más» = **0** | **fijo**, no escala con nada | **medida en el banco el 2026-10-15** (`tests/banco/puertas.html`, Spotify simulada): abrir = 1 `/me` y 0 de lo demás, también con un amigo; 0 rutas sin simular, 0 hosts externos desde que se abre. Con el conductor de capturas (la app servida en local, `/me` contestado ahí): 2 `/me` en la carga, el del arranque y el de la vista. En vivo, no |
| `#menos-salteas` (v=342) | **1 `/me`** (+1 del arranque = **2**) · **0** de lo demás | ídem | `render()` → `getCurrentUserId()` → `loadSkipStats()` + `loadHistoryStats()` en serie; «Mostrar 25 más» = **0** | **fijo** al abrir | **medida en el banco `menos-salteas`**, según la sección v=342 (fecha del banco no consignada; en vivo, no) |
| `#generos` (v=313; los géneros, v=314) | **1 `/me`** (+1 del arranque = **2**) · **0** a MusicBrainz | ídem | `render()` → `loadArtistTracks()` → `loadOne` → `getCurrentUserId`; `cargarEtiquetas(await getCurrentUserId())` va por el memo (0 más); las etiquetas y el ritmo salen de IndexedDB | **fijo**, no escala con nada | **medida en el banco el 2026-10-17** (`tests/banco/generos-escaneo.html`, Spotify y Last.fm simulados): abrir = 1 `/me` además del del arranque y 0 a Last.fm en 5 s de reloj, también al volver y tras recargar; 0 rutas sin simular, 0 hosts externos. **v=314, el mismo costo**, medido en `tests/banco/generos.html` (también tras recargar). En vivo, no · **v=400 (tanda 168)**: la búsqueda es de MusicBrainz, 1 pedido por artista sin género y hasta 3 si no está o tiene homónimos; abrir, igual (`generos-escaneo`) |
| ↳ **al desplegar un género, «Ver todos» o «Mostrar 100 más»** (v=314): **0** | — | **0** | ninguno: todo sale de lo guardado | — | **medida en el banco el 2026-10-17** (`tests/banco/generos.html`): 0 `fetch` a cualquier host |
| ↳ **al pulsar «Buscar géneros» / «Seguir»**: **1 `artist.gettoptags` por artista** con ≥ 10 min que Last.fm no contestó todavía (más los reintentos de los fallos), de a una y a 1 s como mínimo, **0 a Spotify** | — | lo ya buscado: **0** | `ws.audioscrobbler.com/2.0/?method=artist.gettoptags&autocorrect=1` | nº de artistas del universo sin buscar | **medida en el banco el 2026-10-17** (10 artistas inventados: 10 respuestas definitivas, una por artista, más los reintentos de 3 errores 29 y 1 503) y, la consulta, en vivo con 51 artistas desde Node (tanda 61) |
| `#mapa-artistas` (v=315) | **1 `/me`** (+1 del arranque = **2**) · **0 Last.fm** · **0 CDN** | ídem | `render()` → `loadArtistTracks()` + `loadArtistSimilares()` → `loadOne` → `getCurrentUserId` (memoizado: las dos comparten el `/me`); los dos JSON salen del propio Pages (`data/`) o de IndexedDB | **fijo**, no escala con nada | **medida en el banco el 2026-10-18** (`tests/banco/mapa-artistas.html`, Spotify simulada, grafo inventado): abrir = 1 `/me` además del del arranque y 0 de lo demás, también al volver (0 `/me` más); 0 rutas sin simular, 0 hosts externos. En vivo, no |
| ↳ **al tocar, arrastrar, hacer zoom, buscar o «Mostrar 50 más»** (v=315): **0** | — | **0** | ninguno: todo sale de lo cargado | — | **medida en el banco el 2026-10-18**: 0 peticiones a cualquier host. «Ver ficha» abre la ficha de artista y cuesta lo que cueste la ficha |
| `#covers` | **1 `/me` + 1 + ceil(W/100)** = **33** | **2** | `isOwner()`/`loadListenedAlbums()` → `getCurrentUserId` · + 1 `/playlists/{id}?fields=snapshot_id` + págs. de `/playlists/{id}/items` | nº de pistas de «w three» | 🔴 **corregida el 2026-10-08, leída del código.** Decía **32** y se le olvidaba el `/me` propio |
| ↳ **«Buscar tapas»** (v=405, solo quien importó su ZIP): **0 a la API**; 1 `open.spotify.com/oembed` por tapa que falta, de a una, con 400 ms de pausa | — | — | `buscarTapas()` (`features/tapas-propias.js`) | tapas que faltan de `listened` | **medida en el banco el 2026-12-26**. oEmbed no es la API: no gasta cupo. No medido: cientos seguidos contra el de verdad |
| `#lluvia` (v=358) | **1 `/me`** (+1 del arranque = **2**) · **0** de todo lo demás | ídem | `render()` → `loadDaysLocal()` → `loadOne` → `getCurrentUserId`; los dos JSON (`history-days-local.json`, de `loadOne()`, y `lluvia-mar-del-plata.json`, de `leerLluvia()`) salen del propio Pages, y ninguno es Spotify, Open-Meteo ni un CDN | **fijo**, no escala con nada | **medida en el banco el 2026-11-05** (`tests/banco/lluvia.html`, Spotify simulada, datos inventados): abrir = 1 `/me` y 0 de lo demás, 0 rutas sin simular, 0 hosts externos desde que se abre; un amigo, 1 `/me` y ninguno de los dos JSON |
| ↳ `#lluvia`: tocar un día, «Mostrar 25 más» y el panel del día (v=368) | **0** | **0** | el detalle por día sale de IndexedDB (`loadDays()`, la primera vez que se toca un día, y queda en memoria); la lista y la cabecera salen de `history-days-local.json`, ya leído al abrir. Abrir no lee el detalle | **fijo** | **medida en el banco el 2026-11-14** (`tests/banco/lluvia-dia.html`, Spotify simulada, datos inventados): «Mostrar 25 más» = 0, tocar un día = 0 a la simulada, 0 `/data/`, 0 hosts externos; el detalle, 1 lectura de IndexedDB en el primer toque y 0 en el segundo |
| `#decadas` (v=394) | **1 `/me`** (+1 del arranque = **2**) · **0** de todo lo demás | ídem | `render()` → `getCurrentUserId()`; el historial y `anios-discos.json` son del propio Pages; los me gusta y las discografías, de IndexedDB. Desplegar una década, «Mostrar 10 más» y «Sin año» = **0**; tocar un disco cuesta lo de su ficha | **fijo**, no escala con nada | **medida en el banco el 2026-12-24** (`tests/banco/decadas.html`, Spotify simulada, datos inventados) |
| `#mosaico` | **0** | **0** | **ninguno, a propósito** | — | **medida en vivo el 2026-10-06**: 10 mosaicos generados (hasta 43.200 celdas), **0 peticiones y 0 cortadas** con los topes de la API en CERO. Lo que sí sale a la red es el CDN de imágenes, que no gasta cuota |
| `#search` | **0** | **0** | — | — | leída del código · **`/me` repasado el 2026-10-08**: su `render()` no llega a `getCurrentUserId()` |
| `#listened` | **26** `/items` + 3 `/me` | **0** | snapshot + págs. de `/items` | pistas de la playlist elegida | **medida en vivo el 2026-10-04** (caché vencido) |
| ↳ al apretar «Solo los de tu biblioteca» | `ceil(n/50)` `GET /me/albums` (n = álbumes guardados) | **0** dentro de los 60 min de la caché; 🔴 **desde v=372, después de un «Guardar álbum» / «Guardar single» confirmado, `ceil(n/50)` aunque estés dentro de los 60 min** (el guardado tira la caché; lo mismo vale para «📚 Por escuchar», que lee la misma `saved_albums_v2`; la primera de las dos que se abra paga la lectura y la otra va por la caché nueva. Medido en el banco `novedades`, caso T135, el 2026-11-19: el chip 1 `GET /me/albums` y «Por escuchar» 0 después) | págs. de `/me/albums` | álbumes guardados | medida en el banco el 2026-11-06 (120 guardados: 3 y después 0). Abrir `#listened` no pide ninguna: las mismas rutas que en v=362, comparadas en la misma corrida. **Con una biblioteca vacía (v=364) el chip se aplica**: 1 `GET /me/albums`, «0 de M…», y 0 al volver a apretarlo; si una página viene rota, no queda nada en la caché y el intento siguiente vuelve a pedir todas (medida en el banco el 2026-11-10, casos H e I) |
| ↳ al apretar «📚 Por escuchar» (v=366) | `ceil(n/50)` `GET /me/albums` (n = álbumes guardados) | **0** dentro de los 60 min de la caché (la misma `saved_albums_v2` del chip) | págs. de `/me/albums` | álbumes guardados | medida en el banco el 2026-11-12 (122 guardados: 3 y después 0; caso J). Abrir `#listened` sigue en las mismas 3 rutas que en v=365 (`/me`, snapshot, `/items`), comparadas contra la corrida de v=365 |
| ↳ al apretar «🧹 Limpiar biblioteca» (v=398) | **1** snapshot de la playlist (+ sus págs. si cambió) + `ceil(n/50)` `GET /me/albums` (n = álbumes guardados) | **lo mismo**: relee siempre, porque de ahí sale un borrado | snapshot + págs. de `/me/albums` | álbumes guardados | medida en el banco el 2026-12-24 (123 guardados: 1 + 3). Marcar, cancelar y ver lo sacado, 0 |
| ↳ «Sacar M de tu biblioteca» (v=398) | `2 × ceil(M/40)` (`DELETE /me/library` + `contains`), y hasta 1 `contains` más por lote | — | — | — | medida en el banco el 2026-12-24 (96: 6) |
| ↳ «Volver a guardarlos» (v=398) | `ceil(M/40)` `contains` + `2 × ceil(los que faltan/40)`, y la lista se vuelve a leer | — | — | — | medida en el banco el 2026-12-24 (97: 9, sin la relectura) |
| ↳ «Ya lo escuché» (v=366) | **1** `POST /playlists/{id}/items`, **+1** `GET /albums/{id}/tracks` si el disco no tiene pista en me gusta ni en lo que trajo `/me/albums` | — | — | — | medida en el banco el 2026-11-12 (caso J: con la pista guardada, 1; desde la ficha, sin ella, 1 + 1). «Escuchar» cuesta lo de la ficha con `albumId`: 1 `GET /albums/{id}/tracks`, sin `/search` |
| ↳ al elegir un chip de tipo en «📚 Por escuchar» (v=386) | **0** | **0** | — (esconde las tarjetas que ya están) | — | medida en el banco el 2026-12-12 (caso M, puerta M3: los cuatro chips y la vuelta a «Todo», 0 a la Spotify simulada, 0 a `/data/`, 0 a otro host; abrir sigue costando 1 `GET /me/albums` con 40 guardados) |
| ↳ lo que predice el código | 1 + ceil(n/100) | **0** (caché propio en IDB) | ídem | ídem | leída del código |
| **Crear** | | | | | |
| `#smart` | **ceil(L/50)** = **191** | **0** | `/me/tracks` paginado | **nº de me gusta** | leída del código · **`/me` repasado el 2026-10-08**: su `render()` no llega a `getCurrentUserId()` |
| `#byartist` | **0** | **0** | — | — | leída del código · **`/me` repasado el 2026-10-08**: su `render()` no llega a `getCurrentUserId()` |
| `#wthree` | **45** `/playlists/{id}/items` | **~15** | snapshot + págs. de «w three» + **la playlist de ocultos entera** | pistas de la playlist **y nº de ocultos** | **medida en vivo el 2026-10-04** |
| ↳ y el código lo explica | 1 + ceil(W/100) **+ 2 + ceil(H/100)** | ídem | `31` de «w three» + **14 de ocultos** = los 45 medidos | ídem | leída del código |
| ↳ **al confirmar «Añadir N a me gusta»** en el modal de un álbum (v=385): **`ceil(N/40)` `PUT /me/library?uris=`**, 0 lecturas. «Cancelar», Escape o clic afuera: **0**. Abrir el modal cuesta lo mismo que en v=384 (el tracklist) | — | — | `anadirLikes()` (`api.js`): el `PUT` de a 40 y la caché de me gusta al día, sin pedir nada | **N** = pistas marcadas | **medida en el banco el 2026-12-07** (`tests/banco/wthree-me-gusta.html`, puertas A, C y D): confirmar 1 pista = exactamente 1 `PUT /me/library?uris=spotify%3Atrack%3A<id>`; «Cancelar» = 0; abrir `#wthree` y el modal, las mismas peticiones que con 6d453c2 |
| ↳ **la L sobre un preview** (v=403, en cualquier vista): **3** con la caché de me gusta cargada, **2** sin ella; **1** si ya estaba en Spotify; **0** si ya está en la caché, si no se sabe el id o si pide otra L. Las flechas: **0** | — | — | `anadirLikePorId()` (`api.js`): `GET /me/library/contains` + `PUT /me/library?uris=` + `GET /me/tracks?limit=20` | fijo (un tema por L) | **medida el 2026-12-25** en `preview-teclas-t169` y en el banco `ficha-y-teclas` (puerta C) |
| `#genre` | **1 `/me`** (+1 del arranque = **2**) | ídem | `renderStartScreen()` → `cargarEtiquetas(await getCurrentUserId())` (v=312: las etiquetas viven en IndexedDB por usuario) | **fijo** | **medida en el banco el 2026-10-16** (`tests/banco/generos-cache.html`, Spotify, Last.fm, MusicBrainz y stats.fm simulados): abrir = 2 `GET /me` (el del arranque y el de la vista) y nada más; contra el `src/` de v=311, 1. **0** a los tres terceros. En vivo, no · **v=400 (tanda 168)**: abrir, igual; «Analizar» = 1 a MusicBrainz por artista sin género, hasta 3 (banco `sin-lastfm`) |
| ↳ lo que decía antes: **0/0**, «confirmada el 2026-10-08: su `getCurrentUserId()` está en `handleExport()` (`:252`), que cuelga de un botón» | | | era cierto hasta v=311 | | |
| **Descubrir** | | | | | |
| `#similar` | **0** | **0** | — (la búsqueda es un acto explícito) | — | ✅ **confirmada el 2026-10-08**: `artistasOcultos.ready()` está en `pickSourceArtist` (`:177`, declarada en `:161`), que cuelga de un clic — no de `render()` · **medida en el banco el 2026-12-24** (`sin-lastfm`, puerta A): 0 a Spotify, 0 a Deezer y 0 a Last.fm |
| ↳ **al elegir un artista** (v=399) | 1 `/search?type=artist` por búsqueda escrita, más el `ready()` de los ocultos | — | Deezer: **2** (`/search/artist` y `/artist/{id}/related`) | fijo | **medida en el banco el 2026-12-24** (`sin-lastfm`, puerta B) |
| ↳ **al tocar un parecido** (v=399) | hasta 20 `/search` | — | Deezer: **1** (`/artist/{id}/top`, con el id que ya vino) y un `/search?type=track` por tema | temas que da Deezer (tope 20) | **medida en el banco el 2026-12-24** (puerta B): 1 a Deezer |
| ↳ y SIGUE en 0 con ocultar artistas (v=276) | **0** | **0** | el `ready()` del almacén de artistas va dentro de `pickSourceArtist`, no de `render()` | — | leída del código |
| `#rabbit` | **1 `/me`** · 0 a Deezer | ídem | `loadArtistTracks()` y las etiquetas guardadas, como `#generos` | **fijo** | **medida en el banco** (`tests/banco/rabbit.html`, tanda 168) |
| ↳ **elegir un género** | la playlist de ocultos, una vez por carga (`/me/playlists` y sus `/items`) | 0 a Spotify | y **16 a Deezer**: buscar a tus 8 y pedir sus parecidos | hasta 16 | ídem |
| ↳ **un artista** · **«Seguir desde aquí»** | hasta **20 `/search`** · 0 | ídem | y **1 a Deezer** (2 si no traía el id) cada uno | por tema | ídem |
| `#recs` | **0** | **0** | — | — | ✅ **confirmada el 2026-10-08**: `hiddenArtists.ready()` está en `run()` (`:265`, declarada en `:187`), que cuelga de `#recs-run-btn` · **re-medida en el banco el 2026-11-15** (`tests/banco/recs-estilo.html`, puerta A): 0 a Spotify y 0 a Last.fm en 5 s de reloj, igual con ce8098a (v=368) que con v=369 · **v=400 (tanda 168)**: «Agrupar por estilo» = hasta 2 a MusicBrainz por recomendado sin género, 0 a Spotify |
| ↳ **«Generar recomendaciones»** | **1 `/me/top/artists`** (v=399) + 1 `/me/tracks` + 1 `/me` + 1 `/me/playlists` con 3 me gusta inventados · **Deezer: 2 por artista, hasta 60** · Last.fm: 0 (hasta v=398, 1 `user.gettopartists` + 1 `artist.getsimilar` por artista) | — | `getMyTop()`, `getAllLikedTracks()` (págs. de `/me/tracks`, `ceil(L/50)` con la caché fría), el `ready()` de los ocultos y los parecidos de Deezer | nº de me gusta y de top artistas (30) | **medida en el banco el 2026-11-15** con 3 top artistas: la misma en ce8098a y en v=369 · con v=399, **medida en el banco el 2026-12-24**: 6 a Deezer con 3 artistas |
| ↳ **«Agrupar por estilo»** (v=369) | **0 a Spotify** (más el `/me` de `getCurrentUserId()` si nadie lo pagó en esa carga: en el banco ya estaba pagado) · **Last.fm: k `artist.gettoptags`**, de a una y a 1 s como mínimo | **0** la segunda vez (salvo los que Last.fm no contestó, si se vuelve a apretar) | `cargarEtiquetas()` + `artist.gettoptags` de los no buscados | **k** = los de los 50 a la vista que `yaBuscado` no da por buscados | **medida en el banco el 2026-11-15**: 10, después 2 (los dos que dieron 29 y 503) y después 0 · con otra pestaña buscando géneros: **0 a Last.fm** (v=380), **medida en el banco el 2026-11-28** (`recs-estilo`, puerta K: 0 `artist.gettoptags` en 10 s de reloj); y con el candado, lo que otra pestaña ya buscó no se pide (k = los que ninguna de las dos buscó) · con el error 33 (v=399), **1** y para, **medida en el banco el 2026-12-24** (`sin-lastfm`, puerta F) |
| ↳ elegir un estilo, el selector «Temas por artista», «Volver» y «Volver a los estilos» (v=369) | **0** | **0** | ninguno | — | **medida en el banco el 2026-11-15** |
| ↳ **«Armar la lista»** (v=369) | **hasta artistas × (temas + 3)** `/search` (**108** con 6 × 15), sin reintentos · **Deezer: hasta 6 `/artist/{id}/top`** (v=399; antes, `artist.gettoptracks` de Last.fm) | — | `/search?type=track&limit=5` por tema; para en el primer error | artistas del estilo (tope 6) y temas por artista (10 a 15) | **medida en el banco el 2026-11-15**: 31 `/search` + 4 `gettoptracks` con 4 artistas × 10 (tope 52); con un 429 en la 20.ª, 20 y 0 después |
| ↳ **«Crear playlist»** de un estilo (v=369) | **1 + ceil(n/100)** POST | — | `POST /me/playlists` + `POST /playlists/{id}/items` de a 100 | **n** = temas tildados | **medida en el banco el 2026-11-15**: 2 con 23 tildados, con exactamente esas 23 uris |
| ↳ **al tocar un artista** (v=378; v=399): 1 `/artist/{id}/top` de Deezer (hasta v=398, `artist.gettoptracks`) + hasta 30 `/search`, y con un error, **ninguna más después de él** | — | — | `artist.gettoptracks` (limit 30) y `/search?type=track&limit=5` por tema, con los reintentos de siempre de `spotifyFetch` | temas que da Last.fm (tope 30) | **medida en el banco el 2026-11-28** (`recs-estilo`, puerta J, datos inventados): sin errores, 20 `/search` con 20 temas; con un 429 en la 2.ª, 2 `/search` y 0 en los 10 s siguientes. El `gettoptracks`, leído del código (la puerta J no lo cuenta). Hasta v=377, después del 429 las búsquedas siguientes las cortaba la pausa sin salir a la red: también 0 a la red, pero se pintaban como «sin match» |
| `#discover-artists` | **32 + 2 + ceil(Hd/100)** = **43** | ídem que el frío menos «w three» | «w three» **+ la playlist de ocultos («descubrir»)** | pistas de «w three» **y nº de ocultos** | leída del código · **`/me` repasado el 2026-10-08**: `hiddenAlbums.ready()` (`:314`) SÍ está en el camino de `render()` (`:202`) y paga **1 `/me` propio**, ya contado en el «+2»; `artistasOcultos.ready()` (`:386`) reusa el memo y suma 0 |
| ↳ **+2 desde v=276** (ocultar artistas) → **45** | **45** | ídem | **+ la playlist de ocultos («recomendados»)**: `1 /playlists/{id}` + `ceil(Ha/100)` | nº de artistas ocultos (**12** el 06/10) | leída del código |
| ↳ 🟩 **los ocultos, medidos (v=299)**: frío **15**, caliente **3** (v=298: 15 y **13**) | **3** | **15** | frío: 1 `/me` + 1 `/playlists/{desc}` + **9** págs. + 1 `/playlists/{art}` + **1** pág. + `/me/albums` + `/me/playlists`. Caliente: 1 `/me` + los dos `GET /playlists/{id}`, **0** págs. | si la playlist cambió (snapshot nuevo) o el caché venció (24 h), esa playlist se baja entera | **medida en el banco el 2026-10-13** (`tests/banco/ocultos-cache.html`, Spotify simulada con **900 + 12** ocultos, ids guardados; el «antes» es el mismo banco contra el `src/` de v=298). **Sin «w three»** (no configurada en el banco): sus `1 + ceil(W/100)` van aparte y no cambiaron. Sin el `/me` del arranque |
| `#follow-artists` | **1 `/me` + ceil(A/40)** = **10** | **1** | **`artistasOcultos.ready()` está DENTRO de `render()`** (`follow-artists.js:175`, `render` en `:17`) → `getCurrentUserId` · + `/me/library/contains?uris=spotify:artist:…` | **nº de discografías en la base** | 🔴 **corregida el 2026-10-08, leída del código.** Decía **9** y se le olvidaba el `/me` propio |
| ↳ **+2 desde v=276** (ocultar artistas) → **11** | **2** | **+ la playlist de ocultos («recomendados»)** | ídem que arriba | nº de artistas ocultos | leída del código |
| ↳ 🫙 **con la caché de me gusta VACÍA** (v=377): cada apertura, **2** `GET /playlists/{W}?fields=snapshot_id` (+ las págs. de `/items` si cambió) | — | **2**, también la segunda vez: el índice ya no se memoiza vacío y se arma dos veces por apertura (la vista y `buildFilterContext()`) | snapshot de «w three» | 0 sin «w three» configurada | **medida en el banco el 2026-11-27** (`novedades`, caso T140, «w three» inventada vacía: 2 snapshots al abrir sin me gusta). Hasta v=376 la segunda era 0 (el vacío memoizado): leído del código |
| ↳ **al apretar «Guardar» en la barra** (v=379): **2 por lanzamiento** (tope 50 = 100), para en el primer 429. «Cancelar», Escape o clic afuera: **0** | — | ídem | `PUT /me/library?uris=spotify:album:{id}` + `GET /me/library/contains?uris=…`, de a uno y en orden; desde v=382 el primer 429 corta sin reintentar (1 PUT del que falla); un 5xx, los reintentos de siempre; tras el 429, ninguna más | **N** = lanzamientos marcados (tope 50) | la misma función que `#new-releases` (`wireLoteGuardar`): **medida en el banco el 2026-11-28** en `#new-releases` (ver su fila); en esta vista, leída del código |
| `#new-releases` | **12** `/items` + **5** `/me` | **1** | snapshot + págs. de `/items` de «w three» | pistas de «w three» | **medida en vivo el 2026-09-30** |
| ↳ lo que predice el código | 1 + ceil(W/100) = **32** **+ 2 + ceil(Hd/100)** | ídem | «w three» + ocultos («descubrir»), el MISMO store que `#discover-artists` | ídem | leída del código |
| ↳ **+2 desde v=278** (ocultar artistas) → **45** | **45** | ídem | **+ la playlist de ocultos («recomendados»)**: `1 /playlists/{id}` + `ceil(Ha/100)`; el `/me` ya lo pagó `hiddenAlbums` | nº de artistas ocultos (**12** el 06/10) | **medida el 2026-10-07 contra una Spotify simulada** con la forma de Ian (ids de playlist guardados, 12 dentro): 5 → 7 peticiones, **+2 exactos**. En vivo, no |
| ↳ 🟩 **los ocultos, medidos (v=299)**: frío **13**, caliente **3** (v=298: 13 y **13**) | **3** | **13** | ídem que `#discover-artists`, sin `/me/albums` ni `/me/playlists` (en el banco ya los había pagado otra carga) | ídem | **medida en el banco el 2026-10-13**, igual que la fila de `#discover-artists`. Abierta **después** de `#discover-artists` en la misma carga suma **0**, en v=298 y en v=299 (los almacenes comparten el `ready()`) |
| ↳ **al apretar «Guardar álbum» / «Guardar single»** (`#new-releases`, `#discover-artists` y la ficha de `#similar`; desde v=365): **2** | — | **2** | `PUT /me/library?uris=spotify:album:{id}` + `GET /me/library/contains?uris=spotify:album:{id}` (hasta v=364, **1**: solo el `PUT`) | fijo (un lanzamiento por clic) | **medida en el banco el 2026-11-12** (`tests/banco/novedades.html`, el caso de la tanda 128: PUT + GET, nada más) |
| ↳ 🫙 **con la caché de me gusta VACÍA** (v=377): la 1.ª apertura **3** (2 snapshots de «w three» + su página), la 2.ª **2** (los 2 snapshots); con me gusta, lo mismo que en 1389edd | — | **2** (hasta v=376, **0**: el vacío quedaba memoizado y la vista seguía sin artistas al volver) | snapshot (y págs. si cambió) de «w three», dos veces por apertura | 0 sin «w three» configurada | **medida en el banco el 2026-11-27** (`novedades`, caso T140, «w three» inventada vacía; 10 de 10 corridas iguales). Con me gusta: 0 en el banco, igual que contra 1389edd |
| ↳ **al apretar «Guardar» en la barra** (v=379): **2 por lanzamiento** (tope 50 = 100), para en el primer 429. «Cancelar», Escape o clic afuera: **0** | — | ídem | `PUT /me/library?uris=spotify:album:{id}` + `GET /me/library/contains?uris=…`, de a uno y en orden; desde v=382 el primer 429 corta sin reintentar (1 PUT del que falla); un 5xx, los reintentos de siempre; tras el 429, ninguna más | **N** = lanzamientos marcados (tope 50) | **medida en el banco el 2026-11-28** (`novedades`, caso T142, datos inventados; 11 de 11 corridas iguales): 3 marcados = 6 (PUT + contains ×3, en orden); «Cancelar» = 0; con un 429 persistente en el 2.º PUT, 2 + 6 PUT del segundo y **0 en los 10 s siguientes**. **Desde v=382, re-medida el 2026-12-02** (10 de 10): 2 + **1** PUT del segundo, 18-46 ms de reloj hasta el corte (antes 25.040), 0 en los 10 s siguientes |
| **Limpieza** | | | | | |
| `#sync` | **~285** | **2** | `ceil(L/50)` + `ceil(P/50)` + 1 `/items?limit=1` + 1 snapshot + `ceil(T/100)` | me gusta **y** pistas de la espejo | leída del código · **`/me` repasado el 2026-10-08**: su `render()` no llega a `getCurrentUserId()` |
| `#dedupe` | **ceil(P/50) + 1** = **3** | **0–1** | `/me/playlists` + 1 `/me` | nº de playlists | leída del código · **`/me` repasado el 2026-10-08**: el `getCurrentUserId()` de `dedupe.js:22` está en `loadAndShowGrid()`, que cuelga de `render()`. **El 1 `/me` que la fila ya contaba es el propio**, y está bien |
| `#zombies` | **0** | **0** | — (todo detrás de «Analizar») | — | leída del código · **`/me` repasado el 2026-10-08**: su `render()` no llega a `getCurrentUserId()` |
| `#versions` | **0** | **0** | — (detrás de «Analizar») | — | leída del código · **`/me` repasado el 2026-10-08**: su `render()` no llega a `getCurrentUserId()` · 🟩 **medida en el banco el 2026-10-20** (`tests/banco/versiones-deluxe.html`, Spotify simulada): abrir = **0** peticiones, con v=322 y con v=323 |
| ↳ **al pulsar «Analizar»** (v=323, con la propuesta de edición): **ceil(L/50)** págs. de `/me/tracks` en frío, **0** con la caché de me gusta | — | **0** | `/me/tracks` paginado (lo de siempre); la propuesta es una cuenta pura sobre lo ya bajado | nº de me gusta | **medida en el banco el 2026-10-20**: 54 me gusta inventados → **2** `GET /me/tracks`, las MISMAS que con v=322; 0 escrituras. «Aceptar propuesta» = **0** |
| `#zeroplays` | **2 + ceil(Hz/100)** | ídem | **1 `/me` propio** + 1 `/playlists/{id}` + la playlist de ocultos («sin plays») | **nº de ocultos de esta vista** | ✅ **confirmada el 2026-10-08, leída del código**: `render()` → `analyze()` → `Promise.all([getBestAvailableLikes(), loadTrackPlays()])` + `hiddenTracks.ready()`. Los dos caminos llegan al `/me`, pero **comparten el memo**: es 1, no 2. La fila ya estaba bien |
| `#sin-clasificar` | **1 + ceil(P/50) + Σ(1 + ceil(Tᵢ/100)) + ocultos** ≈ **170+** | **2** (dentro de las 24 h del cruce) · **4** si además venció la lista de playlists | caliente: 1 `/me` propio + 1 `/playlists/{id}` del almacén de ocultos («sin clasificar»; 0 págs. con su caché de items al día) · + `ceil(P/50)` = 2 de `/me/playlists` **solo** si su caché de `localStorage` (24 h, otro reloj que el del cruce) venció | nº de playlists propias **y** su tamaño (en frío) · en caliente, **qué caché venció** | 🔴 **corregida el 2026-10-15, leída del código (no medida).** `load()` (`sin-clasificar.js:219`): `getBestAvailableLikes()` = 0; `hidden.ready()` (`:247`) y `getCurrentUserId()` (`:249`) comparten el memo (1 `/me`); `getAllUserPlaylists()` (`:251`) va ANTES de mirar el cruce y tiene su propio TTL de 24 h (`CACHE_TTL_MIN`, `api.js:32`); el cruce es `idbGetCached(CROSS_KEY)` (`:273`) con `CROSS_TTL_MIN = 24 * 60` (`:45`): dentro de las 24 h y con las mismas playlists a cruzar, **no se baja ninguna playlist**. Sin el `/me` del arranque |
| ↳ lo que decía antes: **~45** en caliente | | | lo que cuesta **fuera** de las 24 h, no dentro: el cruce vencido re-valida cada playlist | | leída del código (hasta el 2026-10-15) |
| ↳ **caliente, con el cruce VENCIDO (más de 24 h)**: **2 + (0–2) + N** ≈ **36–38** | | | lo de arriba + `scanPlaylists()`: **1** `/playlists/{id}?fields=snapshot_id` por cada playlist a cruzar (**N ≈ 34** = 42 propias − 2 excluidas de fábrica, «anothertwo» y «w three» − 6 de ocultos), más **todas las páginas** de cada una cuyo snapshot cambió | nº de playlists a cruzar y cuáles cambiaron | **leída del código el 2026-10-15**, no medida. N sale del censo del 08/10 (42 propias, 6 de ocultos) y de `DEFAULT_EXCLUDED_NAMES`: si Ian excluyó o creó otras, N es otro |
| ↳ **al pulsar «Actualizar»** (en la misma carga): **(0–2) + N** ≈ **34–36** | | | borra el cruce (`idbDel(CROSS_KEY)`, `:630`) y repite `load({ force: true })`: el `/me` y el almacén de ocultos ya están en memoria (0); `/me/playlists` 0 o 2 según su caché; y el escaneo de arriba | ídem | **leída del código el 2026-10-15**, no medida |
| `#skips` | **2 + ceil(Hk/100)** | ídem | **1 `/me` propio** + 1 `/playlists/{id}` + la playlist de ocultos («skips») | **nº de ocultos de esta vista** | ✅ **confirmada el 2026-10-08, leída del código**: `render()` → `analyze()` → `Promise.all([getBestAvailableLikes(), loadSkipStats()])` + `hiddenTracks.ready()`, mismo memo. La fila ya estaba bien |
| `#repaso-likes` (v=389) | **1 `/me` + `ceil(P/50)` `/me/playlists`** = **2** en el banco | **0** (dentro del minuto del memo de `getOwnPlaylists()`) · pasado el minuto, `ceil(P/50)` otra vez (el memo vencido relee con `force` y se salta la caché de 24 h) | `getOwnPlaylists()`: `/me` + `/me/playlists`. **Ningún item ni `contains`: abrir no repasa** | nº de playlists (las tuyas y las que sigues) | **medida en el banco el 2026-12-17** (`tests/banco/repaso-likes.html`, puerta A, 10 de 10 iguales): frío = `GET /me` + `GET /me/playlists?limit=50&offset=0`, también a los 5 s; volver a abrir = 0. Lo de pasado el minuto, **leído del código** (`playlist-add.js:38-43`), no medido |
| ↳ **al pulsar «Repasar»**: **1 snapshot + `ceil(N/100)`** págs. de items en frío (**1**, el snapshot, con su caché de items al día) **+ `ceil(R/40)`** `contains` | — | 1 + `ceil(R/40)` | `GET /playlists/{id}?fields=snapshot_id` + `GET /playlists/{id}/items` + `GET /me/library/contains?uris=` de a 40 (300 ms entre lotes). La caché de me gusta, 0 | **N** = items de la playlist · **R** = repasables (sin locales, episodios ni repetidas) | **medida en el banco** (puerta B): 12 items, 10 repasables = snapshot + 1 pág. + **1** `contains` de 10. Con `contains` en 500, 1 + 5 reintentos de `spotifyFetch` y ninguna lista (puerta E) |
| ↳ **al confirmar «Dar like a M»**: **`ceil(M/40)` `PUT` + `ceil(M/40)` `contains`** · «Cancelar», Escape o clic afuera: **0** | — | ídem | `PUT /me/library?uris=` (vía `anadirLikes`) + `GET /me/library/contains?uris=` con las mismas, para verificar | **M** = marcadas | **medida en el banco** (puertas C y D): M = 2 → 1 `PUT` + 1 `contains`; cancelar = 0 |
| `#billboard` (v=392) | **1** `/me` | **0** (el memo de `getCurrentUserId()`) | `/me`. **Ningún `/search` ni playlist**: el JSON de la década es del propio sitio. Cambiar de década, año o puesto, **0** | — | **medida en el banco el 2026-12-23** (`tests/banco/billboard.html`, puertas A y C, 10 de 10 iguales, también a los 5 s). Lo de caliente, **leído del código**, no medido |
| ↳ **al pulsar «Buscar N»** (25, 50 o 100): **N `/search`** · con un error en la k-ésima, **k** y ninguna más | — | ídem, siempre temas nuevos | `GET /search?type=track&limit=10`, sin reintentos, 120 ms entre una y otra. 🔴 La cuota de `/search` la comparte toda la app | **N**; nunca un tema con ≥ 3 escuchas, con me gusta o ya buscado | **medida en el banco** (puertas B, C y D): 25 = 25; otros 25 = 25 distintos; 429 en la 5.ª = 5 |
| ↳ **«Crear playlist con M»**: **1 POST de crear + `ceil(M/100)`** · **«Añadir M»**: **`ceil(P/50)`** `/me/playlists` **+ `ceil(M/100)`** · cancelar: 0 escrituras | — | ídem | `POST /me/playlists`, `POST /playlists/{id}/items`; añadir relee antes tus playlists (`force`) | **M** = marcadas · **P** = tus playlists y las que sigues | **medida en el banco** (puerta E): M = 47 → 1 + 1; añadir 1 → 1; con la playlist borrada, 0 POST |

**La ficha de canción (v=311, no es una vista del menú: la abren diez)**: abrirla cuesta lo de siempre y
**0 a lrclib.net**. Tocar «Letra» = **1** `GET lrclib.net/api/get` (**2** si el primero es un 503: el único
reintento automático), **0** a Spotify; la segunda vez del mismo tema, **0** (sale de `letras_v1_<trackId>`).
Medido en el banco `letras` (lrclib simulado) y, con 5 temas, contra el de verdad. Ver «🎤 Letras (v=311)».

**Arrancar la app: 1 `/v1/me`** — *medido dos veces en producción el 07/10, y
confirmado leyendo el código el 07/10*. **Es 1 a secas**: ni 3 que se deduplican
ni 3 de los que dos salen más tarde.

🟥 **Hasta hoy esta línea decía 3, y las tres razones que daba eran falsas.**
Corregido leyendo el camino entero de `init()`:

| lo que decía | qué pasa de verdad |
|---|---|
| `init()` dispara 1 (`testConnection()`) | ✅ cierto, y es la única. `app.js:257` hace un `fetch` crudo a `https://api.spotify.com/v1/me` |
| «otra es `getCurrentUserId()`» | 🟥 **no está en el camino de arranque.** `init()` reusa el perfil de esa misma respuesta (`await res.json()` → `showApp(profile)`); no la vuelve a pedir |
| «otra es el perfil, que la primera vista pide vía `isOwner()`» | 🟥 **doblemente falso.** (a) La primera vista es `#home` (`router.js`: `hash.slice(1) \|\| 'home'`) y `renderHome()` es HTML puro, **0 peticiones**. (b) `isOwner()` no pide el perfil: llama a `getCurrentUserId()`, que quiere el **id**, no el perfil |

⚠️ **Y `getUserProfile()` (`api.js:1042`), que sería el tercer `/me`, NO LA LLAMA
NADIE.** Está exportada y no tiene un solo llamador en todo el repo —src, docs,
tests y bancos— (verificado con grep el 07/10). Es código muerto, y es
probablemente de donde salió el 3.

**Dónde aparece el segundo `/me`, que existe pero no es del arranque.** La
primera vista que necesite el id del usuario llama a `getCurrentUserId()`, que
hace su propio `GET /me` y lo **memoiza** en `_cachedUserId` (`api.js:1046`). O
sea:

- arrancar y quedarse en `#home` → **1** y nada más;
- arrancar y entrar a una vista que pregunte quién sos (`#covers`, `#wthree`,
  `#listened`, cualquier almacén de ocultos…) → **2 en total**, y de ahí en
  adelante **ningún `/me` más en esa carga de página**, por la memoización.

Por eso la medición del 07/10 dio 1: se comprobó que la app arranca y que el
inicio pinta sus 24 tarjetas, que es exactamente el caso de `#home`.

**0 escrituras en la cuenta en las 24.** Ninguna apertura hace `PUT`, `POST` ni
`DELETE`: lo verifica `tests/sin-escaneo-automatico.test.mjs` para las dos de
descubrir, y para el resto la escritura siempre cuelga de un botón con cartel.

### ⚠️ Los dos costos escondidos — acá se fue el presupuesto del 04/10

**1. `buildAlbumHeardIndex()`** (`util/album-heard.js`). Parece local y **pega a
`getAllPlaylistItems(«w three»)`**. Es lo ÚNICO que gastan `#discover-artists` y
`#new-releases` al abrirse — ni una petición de discografías, que es lo que
arregló v=261. Tiene memo de módulo (`cache`), así que **la segunda vista de
descubrir de la misma carga de página sale gratis**: abrir las dos cuesta lo que
una.

**2. `hiddenStore.ready()`** (`util/hidden-sync.js`), y éste es el que explica el
desborde de 48 de 12. Al abrir `#wthree` (y `#skips`, `#zeroplays`,
`#sin-clasificar`) se dispara una vez por sesión de página y cuesta:

```
1 /me  +  1 /playlists/{id}?fields=id,name,owner(id)  +  ceil(H/100) /items
```

🟩 **Desde v=299 eso es en FRÍO.** En caliente (snapshot igual y caché de menos
de 24 h) el almacén cuesta **`1 /playlists/{id}`** y ninguna página: pasa de
`1 + ceil(H/100)` a `1` (más el `/me`, si es el primero de la carga). Medido en
el banco solo para `#discover-artists` y `#new-releases` (ver sus filas). Para
`#wthree`, `#skips`, `#zeroplays` y `#sin-clasificar` es **leído del código**: la
pieza es la misma, pero esas cuatro vistas no se midieron.

🟥 **Corrección del 06/10: `#recs` NO estaba en esa lista y acá decía que sí.**
Su `hiddenArtists.ready()` vive dentro de `run()` —la función del botón «Buscar
recomendaciones»—, no de `render()`, así que **abrir `#recs` cuesta 0**, como ya
decía su fila de la tabla. Las dos mitades de este documento se contradecían y la
fila era la que tenía razón. Y de paso dejó el patrón que v=276 copió: **el
`ready()` de un almacén va detrás del acto del usuario**, y así una vista que
cuesta 0 sigue costando 0 aunque gane ocultos. Es lo que mantiene `#similar` en 0.

⚠️ **El `/me` es 1 solo por sesión de página, no uno por almacén**:
`getCurrentUserId()` está memoizado. Así que el PRIMER almacén de una carga paga
`1 + 1 + ceil(H/100)` y cada almacén siguiente paga `1 + ceil(H/100)`. Es por eso
que sumarle a `#discover-artists` el almacén de artistas cuesta **+2** y no +3:
el `/me` ya lo pagó `hiddenAlbums`.

🟩 **Ese último ya no re-pagina en cada carga (v=299).** Hasta v=298 `sync()`
iba con `useCache: false` y bajaba la playlist de ocultos ENTERA en cada sesión
de página, en frío y en caliente. El `useCache: false` sigue (la reconciliación
necesita el estado real: una clave local que falta en lo bajado se re-sube, y una
lista vieja se ve como **pistas duplicadas en la cuenta**), pero ahora solo se
llama cuando hace falta. Las reglas viven en `util/hidden-sync.js` («El caché de
los items de la playlist espejo»):

- **El snapshot sale gratis**: `findPlaylist()` le suma `snapshot_id` a los
  `fields` del `GET /playlists/{id guardado}` que ya hacía. **Ese es el único
  snapshot que vale.** Si la playlist se encontró por nombre no hay snapshot: se
  baja entera y no se guarda. Nunca el de `getAllUserPlaylists()` (24 h en
  localStorage: un snapshot de ayer validaría items de ayer).
- **Caché propio**, `ocultos_items_v1_<playlistId>` = `{ snapshot, items,
  guardadoEn }`. No la clave de items de `getAllPlaylistItems` ni
  `updatePlaylistItemsCache()`: esa la escriben `#sin-clasificar` y los barridos
  para las mismas playlists, y dos dueños de una clave terminan contestando
  distinto. «Limpiar caché» lo borra (no está en `CONSERVAR_PREFIJOS`; el `local_` de
  v=300 no lo cubre), y desde v=300 también el cambio de usuario.
- **Antes de cada escritura se BORRA** (las cuatro de `hidden-sync.js`). Ver la
  regla en «Los ocultos: la uri va GUARDADA con la clave». Un `sync()` que
  estaba bajando cuando arrancó una escritura no guarda lo que bajó.
- **Vence a las 24 h** aunque el snapshot coincida: el snapshot va retrasado
  tras una escritura, sin cota conocida.
- **`auditar()` (`#debug` → «Salud de los ocultos») no cambió**: sigue con
  `useCache: false` y no lee ni escribe el caché.

**El precio que se acepta:** si la otra compu oculta algo y este navegador carga
mientras Spotify todavía devuelve el snapshot viejo, ese oculto aparece en la
carga siguiente en que el snapshot avance, o a las 24 h como mucho. No se pierde:
llega tarde. Hasta v=298 llegaba al instante.

**Lo que NO arregla:** si en la otra compu **devolvés** un oculto, este
navegador lo sigue teniendo en local y en el `sync()` siguiente lo vuelve a
subir (`perdidas`). Pasaba igual con `useCache: false`: es la unión.
`tests/ocultos-cache.test.mjs` (C7) afirma que con el caché hace exactamente las
mismas peticiones que v=298 en ese caso.

⚠️ Hay un QUINTO escritor que no pasa por acá: `#zombies` puede sacar pistas de
cualquier playlist propia, incluidas estas (`features/zombies.js`). No borra el
caché, y no hace falta para no duplicar: su DELETE mueve el snapshot, la carga
siguiente baja la lista y pasa lo mismo que en v=298 (la pista sigue en local y
se re-sube, por la unión); si el snapshot todavía no avanzó, el caché tiene una
pista de más que también está en local, así que no se re-sube nada hasta que
avance.

Guardas: `tests/ocultos-cache.test.mjs` (C1-C8 y la lectura estática; el doble de
la API tiene snapshot-contador, retraso y «otro dispositivo») y el banco
`tests/banco/ocultos-cache.html` (en `prepush`).

⚠️ **Hay SEIS almacenes de ocultos y cada uno tiene su PROPIA playlist.**
No se comparten: **cada vista paga el suyo**. Censo completo, leído del código y
medido en el navegador de Ian el **06/10** (`localStorage`, solo lectura):

| `lsKey` | vista(s) | la clave es | playlist (id) | ocultos | `ready()` en frío |
|---|---|---|---|---:|---:|
| `discover_ocultos` | `#discover-artists`, `#new-releases` | **álbum** (`cardKey`) | `… (descubrir)` `6WqWZy4GVLnsirTTZdRePF` | **900** | 2 + 9 = **11** |
| `recs_ocultos` | `#recs` y, desde v=276, `#similar` · `#discover-artists` · `#follow-artists`; desde v=278 también `#new-releases` | **nombre de ARTISTA en minúsculas** | `… (recomendados)` `6mOmj0KG72NmSluJCEx1Uf` | **12** | 2 + 1 = **3** |
| `wthree_hidden_albums` | `#wthree` | **álbum** (`albumKey`) | `… (álbumes)` `22e2RS9m2FYXajjDM3v7W9` | 17 | **3** |
| `skips_hidden_tracks` | `#skips` | **id de pista** | `… (skips)` `7rJDSnMWX5ag5NWxsG7Y3B` | 88 | **3** |
| `zeroplays_hidden_tracks` | `#zeroplays` | **id de pista** | `… (sin plays)` `6hviqLfTsqOpyWtod2Eg0P` | 25 | **3** |
| `sin_clasificar_ocultas` | `#sin-clasificar` | **id de pista** | `… (sin clasificar)` `2zP8yXCfWmelwsOoYm8REz` | 0 | **2** |

Y los dos que **no** son de éstos, para que nadie los cuente como séptimo ni
octavo: `discover_escuchados` (**178**, `createLocalStore`, **0 peticiones**, solo
navegador) y `listened_unreg_dismissed` (**78**, un `Set` crudo en
`features/listened.js`, no pasa por `hidden-sync.js`). Los dos de descubrir sí
comparten `hiddenAlbums`, así que entre `#discover-artists` y `#new-releases`
solo paga la primera de la sesión de página. Los `H` de la tabla son el nº de
ocultos **de ese almacén**, no un total: los **78 de `listened_unreg_dismissed`**
viven aparte y ni siquiera usan `hidden-sync.js` (es un `Set` crudo en
`features/listened.js`).

🟥 **Y el «439 de novedades» era un número viejo: son 900.** Censado en el
navegador de Ian el **06/10**, leyendo `localStorage`: `discover_ocultos` tiene
**900 claves** (899 con uri), que es el almacén que comparten
`#discover-artists` y `#new-releases`. O sea `Hd = 900` → `ceil(899/100) = 9`
páginas, no 5. Quien presupueste esas dos vistas tiene que usar **9**.

🟥 **Y ésta fue mi propia corrección a mitad de camino**: `#skips` y `#zeroplays`
los tenía anotados en **0** por usar sólo `getBestAvailableLikes()`, y no lo son
— `hiddenTracks.ready()` va en el mismo `Promise.all` que los likes. Leer los
`import` de una vista NO alcanza para costearla: hay que leer el cuerpo de
`render()`, y éste es exactamente el error que produce un presupuesto de 12.

🟩 **Con esto, la fila medida de `#wthree` CUADRA con el código**: los **45**
`/items` del 04/10 son **31 de «w three»** (3.011 pistas) **+ 14 de la playlist
de ocultos**, exactamente como anotó `PENDIENTES.md` ese día («más las de
ocultos»). No hay misterio ni número viejo: la cuenta cierra.

⚠️ **La que NO cuadra es `#new-releases`: midió 12 `/items` y el código predice
32.** Lo más probable es que ese día el caché de «w three» estuviera parcialmente
puesto, pero **no se verificó y no se va a inventar**: para presupuestar
`#new-releases` usá **32**, el número leído, que es el techo.

### El ranking, para presupuestar

**Las tres más caras de abrir** (en frío), y las tres por la MISMA razón —su
`render()` arranca el análisis solo, sin que nadie apriete nada:

1. `#sync` ≈ **285** — `#sync` lo dice en un comentario: «`render()` la dispara sola».
2. `#sin-clasificar` ≈ **170+** — las 42 playlists propias, una por una.
3. `#smart` = **191** — `ceil(L/50)`, la biblioteca entera.

**Las tres más baratas**, y las **12 vistas que cuestan 0 en frío Y en caliente**:
`#dashboard`, `#wrapped` (con historial), `#records`, `#mosaico`, `#search`,
`#byartist`, `#genre`, `#similar`, `#rabbit`, `#recs`, `#zombies`, `#versions`.
Lo son porque dejan el trabajo detrás de un botón, o porque leen con
`getBestAvailableLikes()`. Entre ellas, las **gratis de verdad** —0 peticiones y
sin depender de ningún caché remoto— son **`#mosaico`** (documentado: no pega a
`api.spotify.com` ni una vez), **`#search`** y **`#byartist`**.

⚠️ **Lo caro no es el tamaño de la biblioteca: es quién dispara el análisis.**
`#zombies` y `#versions` recorren lo mismo que `#sync` y cuestan **0** al abrirse,
porque esperan que aprietes «Analizar».


## 🤝 Qué anda sin los datos de Ian — censo para compartir la app (2026-10-06)

Para la pregunta de Ian: *«si le paso la app a un amigo, qué le funciona».*
Censo **leído del código, 0 peticiones**. Nadie cambió de comportamiento acá.

### Los cinco insumos

| insumo | qué es | cómo lo consigue un amigo |
|---|---|---|
| **login** | el OAuth de Spotify | entra y listo |
| **caché de likes** | `idb`, sin caducidad | abrir `#dashboard` y «Cargar desde Spotify» (`ceil(L/50)` peticiones, una vez) |
| **historial extendido** | los `data/history-*.json` | **NO los hereda** (ver abajo): tiene que subir su propio ZIP por «Mi historial» |
| **playlist «listened albums»** | la elige a mano | `#listened` → «Cambiar playlist» |
| **playlist «w three»** | la elige a mano | `#wthree` → setup |

⚠️ **El historial horneado es de Ian y está cerrado con llave.** `isOwner()`
compara contra `HISTORY_OWNER_ID`, y el candado está en `loadOne()`
(`features/history-data.js`), **donde se entregan los datos, no donde se dibuja
el cartel** — arreglarlo solo en `isOwner()` no cerraba nada (v=190). Un amigo
**no ve ni un dato de escucha de Ian**, y eso es deliberado.

🔁 **Desde v=406 (tanda 172) el candado acepta la sesión ya confirmada.** Con `/me` caído, si Spotify ya contestó quién eres DURANTE esta misma
entrada, el historial se ve. Es seguro porque no se apoya en «el último que usó el navegador»: cada entrada por `callback.html` escribe un valor nuevo
(`sp_sesion`) y borra lo confirmado, así que otra persona arranca sin confirmar, y sin confirmar sigue oculto. Con 401, 403 o la sesión caducada,
también. `isOwner()` y `loadOne()` no cambiaron: preguntan lo mismo a `getCurrentUserId()`.

🟩 **Pero BYOH funciona para cualquiera.** Sube su *Extended Streaming History*
(ZIP) y `processStreamingHistory()` le produce **los siete** juegos de datos
(`stats`, `plays`, `listened`, `skip`, `detail`, `records`, `artistTracks`),
guardados en `localKey(uid, …)` — su IDB, su navegador, nada sale de su compu.
O sea que las vistas de historial **no están rotas para él: están vacías hasta
que importe.**

### 🖼️ De dónde salen las 5.715 portadas de `mosaico_colores_v1` (censo del 2026-10-07)

M.4 del encargo del 07/10, para la pregunta de Ian: *«¿un amigo puede armar su
propio mosaico?»*. **Censo: no se cambió ni una línea.** Leído de
`armarCatalogo()` (`features/mosaico-colores.js`) y cotejado en el navegador de
Ian contra la base guardada. **0 peticiones a `api.spotify.com`**; el censo de
IndexedDB dio el MISMO SHA-256 antes y después (`17ef5bb6…`, 1.055 claves).

**El catálogo tiene DOS patas, y solo dos:**

| pata | de dónde sale | filas | `coverId` únicos |
|---|---|---:|---:|
| **álbumes escuchados** | `loadListenedAlbums()` → `data/history-listened-albums.json` | **2.492** | **2.475** |
| **me gusta** | `getBestAvailableLikes()` → el caché `all_liked_tracks` | **9.176** | **4.739** (6 sin tapa) |
| | en las dos a la vez | | **1.498** |
| | **unión** | | **5.716** |

🟥 **NO entran las discografías escaneadas.** `discover_disco_base_v1_*` (353 en
el navegador de Ian) no se lee en ningún punto de `armarCatalogo()`. Tampoco
«w three»: está descartado a propósito, porque pedir esa playlist costaría
peticiones a la API y el mosaico vale **0**. Y no se pasa por el `buildList()` de
`covers.js`, que contesta otra pregunta (qué ÁLBUMES pintar, fusionando por
nombre antes que por imagen).

**«Única» es por `coverId`** (`util/album-key.js`): los 24 hex del final de la
URL de la tapa, o sea el hash de la imagen. Dos álbumes distintos con la misma
portada son UNA tesela, que para un mosaico es lo correcto.

#### El 5.715 contra el 5.716, y el 2.543 que no es de aquí

- **5.716 − 5.715 = 1.** La que falta es `lostrushi — REAL DILLA`
  (`8c4a0027…`), **un me gusta del 05/10**: la base se construyó el **27/09** y
  no se ha vuelto a pasar. Es el único `added_at` posterior a esa fecha en el
  caché de likes, y la base es reanudable — una tanda más en `#debug` la deja en
  5.716. `fallidas` está en **0**: no falló nada, sencillamente llegó después.
- 🟥 **Los «2.543 álbumes escuchados» NO son de esta vista.** Ése es el total de
  **`#covers`** (historial ∪ «w three», fusionado por nombre de álbum: 2.469 + 74
  sin fecha, medido en M.5 el 07/10). Lo que el mosaico come del historial son
  **2.492 filas → 2.475 tapas únicas**. Los dos números describen cosas
  distintas y no hay que cuadrarlos.

#### La prueba empírica: el host de cada portada parte el catálogo en dos

La base guarda de qué host bajó cada miniatura, y el reparto **coincide exacto**
con las dos patas, sin que nadie lo haya programado así:

| host | portadas | qué es |
|---|---:|---|
| `image-cdn-ak.spotifycdn.com` | 1.997 | las URL que trae el JSON del historial |
| `image-cdn-fa.spotifycdn.com` | 478 | ídem · **1.997 + 478 = 2.475 = la pata «escuchadas»** |
| `i.scdn.co` | 3.240 | las URL que devuelve la API en vivo · **= 3.241 solo-likes − la que falta** |

Las 1.498 compartidas caen del lado de `image-cdn-*` porque `armarCatalogo()`
recorre **primero** el historial y `anotar()` conserva la primera URL que vio.

#### Qué ve alguien que solo tiene login

🟥 **Nada: el catálogo le da CERO portadas**, y las dos patas se le caen por
motivos distintos.

1. **El historial no lo hereda.** `loadListenedAlbums()` pasa por `loadOne()`,
   que con `uid !== HISTORY_OWNER_ID` y sin BYOH hace `return null` **antes** de
   mirar ningún dato. Es el candado de v=190, y es deliberado.
2. **El caché de likes nace vacío.** `getBestAvailableLikes()` tiene
   `allowFetch: false` por defecto y **nadie en el repo pasa `true`**: en frío
   devuelve `{ items: [], source: 'empty' }` sin pedir nada.

Así que `#mosaico` le enseña **«Todavía no hay base de colores»** y los controles
ni se muestran (`features/mosaico.js`, la guarda de `reg.ids?.length`).

**Lo que sí puede hacer, en dos pasos y sin trampa:**

- **Cargar sus likes** (`#dashboard` → «Cargar desde Spotify», `ceil(L/50)`
  peticiones, una vez) y **construir la base en `#debug`** → «Base de colores del
  mosaico». Ese botón **no tiene candado de owner**, y lo que baja va al CDN de
  imágenes, que no gasta cuota. Su mosaico sale hecho **solo con las tapas de sus
  me gusta**.
  ⚠️ `#debug` **no está en el menú**: hay que escribir el hash en la URL.
- **Sumar la pata de escuchados** importando su propio ZIP de *Extended Streaming
  History* («Mi historial» → `openImportHistory`). `loadOne()` busca
  `localKey(uid, 'listened')` **para cualquier usuario** antes de preguntar por el
  owner, así que con BYOH el mosaico de un amigo gana sus álbumes escuchados.
  🟩 Es, de hecho, la única vista de las dos de tapas que BYOH sí abre: `#covers`
  y `#wthree` quedan bloqueadas igual (ver los dos candados, más abajo).

🟩 **Respuesta corta para Ian: sí, un amigo puede armar su propio mosaico, y le
cuesta una carga de likes.** Lo que no puede es usar las tuyas.

### Las vistas, por lo que necesitan

| vista | con solo login | necesita además | sin eso, qué pasa | capa |
|---|:---:|---|---|---|
| `#dashboard` | ✅ | — | anda entero; es la puerta para cargar los likes | leída del código |
| `#smart` | ✅ | — | anda (se baja los likes solo) | leída del código |
| `#sync` | ✅ | — | anda | leída del código |
| `#dedupe` | ✅ | — | anda | leída del código |
| `#zombies` | ✅ | — | anda | leída del código |
| `#versions` | ✅ | — | anda | leída del código |
| `#sin-clasificar` | ✅ | — | anda | leída del código |
| `#repaso-likes` (v=389) | ✅ | — (la caché de me gusta solo suma la marca de «otra edición»; sin ella, una línea lo dice y todas las faltantes van marcadas) | anda con solo el login: tus playlists y `contains` son de Spotify | **medida en el banco el 2026-12-17** con un usuario inventado que no es el owner |
| `#billboard` (v=392) | ✅ | historial (`days`, o `artistTracks` de respaldo) y caché de me gusta, los dos **opcionales**: son el filtro | anda, pero sin historial no descarta lo que ya escuchaste y sin me gusta no descarta lo que ya te gusta; dos líneas lo dicen | con historial y me gusta, **medida en el banco el 2026-12-23** (un usuario que no es el owner); sin ellos, solo la regla en Node: la vista, **leída del código** |
| `#menos-salteas` (v=342) | — | **historial** (`skip` v5 con completas y saltos, y `years` para la línea base); caché de me gusta opcional para los nombres | sin datos, candado de `#records`; con BYOH viejo o sin `skip`, pide volver a importar; si falta un nombre, enseña «Sin nombre en tus datos» | **leída de la sección v=342 el 2026-10-28** |
| `#mosaico` | — (v=405: igual; las tapas buscadas en `#covers` no arman la base) | **base de colores** (`mosaico_colores_v1`), y antes **el caché de likes**: sin él el catálogo da **0 portadas** (ver el censo de arriba) | «Todavía no hay base de colores»; se construye en `#debug` (que no está en el menú), sin cuota de Spotify | leída del código **y medida el 2026-10-07** |
| `#search` | — | caché de likes | cartel: «No hay likes cacheados» + link al Dashboard | leída del código |
| `#byartist` | — | caché de likes | cartel con botón de carga | leída del código |
| `#genre` | — | caché de likes · los géneros, de MusicBrainz (v=400, sin clave); stats.fm opcional | cartel | leída del código |
| `#similar` | — | **nada** (v=399: Spotify para buscar y Deezer, sin clave) | funciona | medida en el banco `sin-lastfm` |
| `#rabbit` | — | **historial** y etiquetas guardadas (v=400: ya no usa Last.fm; parecidos de Deezer, sin clave) | sin historial, el cartel de bloqueo de `#generos`; con historial y sin etiquetas, «Primero busca tus géneros» y un botón a `#generos` | medida en el banco `rabbit` |
| `#recs` | — | **sus me gusta** (v=399: ya no pide clave ni usuario de Last.fm) | funciona, con sus artistas más escuchados en Spotify; «Agrupar por estilo», con MusicBrainz (v=400) | medida en el banco `sin-lastfm` |
| `#discover-artists` | — | base de discografías (escaneo propio) | pinta vacío + «Elegir más artistas…» | leída del código |
| `#new-releases` | — | base de discografías | ídem | leída del código |
| `#follow-artists` | — | base + caché de likes + scope `user-follow-modify` | «No hay discografías guardadas en este navegador» | leída del código |
| `#listened` | — | **playlist «listened albums»** elegida | pantalla de «no configurada» con selector | leída del código |
| ↳ «🧹 Limpiar biblioteca» (v=398) | con su playlist y sus me gusta, igual que Ian | la playlist + **caché de likes** | sin me gusta cargados, el aviso y ninguna lista | medida en el banco (usuario inventado, que no es el owner) |
| `#wthree` | — | **historial** (`stats`, `listened`) + playlist «w three» | **desde v=405 se abre con BYOH**; sin una playlist con ese nombre, el selector dice qué es la lista. Sin historial, cartel de bloqueo | **medida en el banco el 2026-12-26** (`otra-persona`), con una cuenta inventada |
| `#covers` | — | **historial** (`listened`, y `albumes` para buscar las tapas) · caché de me gusta opcional: de ahí salen tapas sin pedir nada | **desde v=405 se abre con BYOH**: enseña los discos con tapa y un botón busca las que faltan (oEmbed, sin cupo). Sin historial, cartel de bloqueo | **medida en el banco el 2026-12-26** (`otra-persona`), con una cuenta inventada |
| `#wrapped` | — | **historial**; sin él cae a `renderLite` (2 × `/me/top`) | Wrapped lite, más pobre pero anda | leída del código |
| `#records` | — | **historial** | cartel de bloqueo | leída del código |
| `#calendario` | — | **historial** (`years[].days`) para la grilla · el **detalle por día** para el panel | cartel de bloqueo, el mismo de `#records` con su botón de importar. Con BYOH la grilla sale de SU `stats` y el detalle lo obtiene solo (`saveMyHistory()` guarda `days`). El owner carga el detalle con la importación «solo el detalle»; sin él, el panel enseña los minutos del día y ofrece cargarlo | **leída del código y probada en el banco el 2026-10-10** |
| `#mapa` (v=304) | — | **historial** (`artistTracks`) · y buscar los países en MusicBrainz (un botón, sin cuota de Spotify) | cartel de bloqueo, el mismo de `#records` (candado de «pide los datos primero»: BYOH la abre), **sin botón de buscar**. Con datos, la lista sale vacía hasta apretar «Buscar países» | **leída del código y probada en el banco el 2026-10-14** (solo el owner; el amigo, leída) |
| `#puertas` (v=308) | — | **historial** (`artistTracks` **v3**: con el tema de entrada) | cartel de bloqueo, el mismo de `#records` (BYOH la abre con SUS datos). Con un historial importado antes de v=308 (sin el tema de entrada): «Para ver esto, vuelve a importar tu historial», con el botón de importar y 0 filas | **medida en el banco el 2026-10-15** (`tests/banco/puertas.html`: el owner, un amigo con su v3, uno con un historial viejo y uno sin datos) |
| `#generos` (v=313; los géneros, v=314) | — | **historial** (`artistTracks`, cualquier versión: solo lee los minutos y los nombres) · y buscar en MusicBrainz (un botón, sin cuota de Spotify y sin clave; v=400) | cartel de bloqueo, el mismo de `#records` (BYOH la abre con SUS datos), **sin botón de buscar**. Con datos, las cinco filas, «Tus 10 géneros» (vacío, con una línea, hasta que la búsqueda traiga alguno) y «Buscar géneros». Si no se pueden leer las etiquetas guardadas, lo dice y no ofrece buscar | **medida en el banco el 2026-10-17** (solo el owner; el amigo, leída del código) |
| `#mapa-artistas` (v=315) | — | **historial** (`artistTracks`) **y el mapa horneado**, que es SOLO del owner (`history-artist-similares.json`: ni `gen-stats.py` ni el import BYOH lo producen) | sin historial, el cartel de bloqueo de `#records`; **con historial y sin mapa (un amigo con su BYOH), una línea: «El mapa todavía no existe para tu historial.»** y nada más | **medida en el banco el 2026-10-18** (el owner, un amigo con historial y sin mapa, uno sin nada) |
| `#lluvia` (v=358) | — | **el historial por día local**, que es SOLO del owner (`history-days-local.json`: lo emite `gen-stats.py`, el import BYOH no) | sin historial, el cartel de bloqueo de `#records`; **con su historial importado (un amigo), una línea: «La lluvia se cruza con el historial que está guardado en la app, y el tuyo no lo está.»** y nada más, sin botón de importar y sin pedir ningún JSON | **medida en el banco el 2026-11-05** (el owner, un amigo con historial, uno sin nada) |
| `#decadas` (v=394) | ✅ con su historial importado | **historial** (`plays`, obligatorio); la caché de me gusta y las discografías, **opcionales**: completan años | con su historial, la vista con el suyo (la lista de años está hecha con los discos de Ian: lo que no coincida sale «sin año» o de sus me gusta); sin historial, el cartel de bloqueo | **medida en el banco el 2026-12-24** (el owner, un amigo con historial, uno sin nada) |
| `#zeroplays` | — | **historial** (`plays`) · stats.fm opcional | cartel de bloqueo | leída del código |
| `#skips` | — | **historial** (`skip`, versión ≥ 4) · stats.fm opcional | cartel de bloqueo | leída del código |

### ⚠️ Dos candados distintos, y la diferencia es la respuesta a la pregunta

> 🟩 **Desde v=405 (tanda 171) ya no hay dos**: `#covers` y `#wthree` se abren con el historial importado, como las otras. Lo de abajo, y los dos
> puntos del resumen que las dan por cerradas, valen hasta v=404.

Las seis vistas de historial **no se cierran todas igual**, y mezclarlas daba una
respuesta falsa:

| forma del candado | vistas | ¿BYOH la abre? |
|---|---|:---:|
| **pide los DATOS primero**, y recién si vienen vacíos pregunta por el owner | `#wrapped`, `#records`, `#zeroplays`, `#skips` (y `#mapa`, v=304, y `#puertas`, v=308) | **sí** |
| **`isOwner()` por adelantado**, antes de tocar un solo dato, y `return` | `#covers`, `#wthree` | **NO** |

En `#covers` (`covers.js:323`) y `#wthree` (`wthree.js:223`) lo primero que hace
`render()` es `const propio = await isOwner(); if (!propio) { … return; }`. El
amigo ve la tarjeta de bloqueo **aunque haya importado su ZIP entero**, porque la
vista nunca llega a preguntar si hay datos. No es un bug declarado en ninguna
parte: es el candado de v=190 aplicado un paso más arriba que en las otras cuatro.
**Si Ian quiere que un amigo use «Mis tapas» o W-Three, hay que mover esas dos
guardas de `isOwner()` a «¿hay datos?», como las otras cuatro.** No se tocó nada:
esta tanda es un censo.

### El resumen que Ian pidió

- **7 de 24 andan con solo el login**: `#dashboard`, `#smart`, `#sync`, `#dedupe`,
  `#zombies`, `#versions`, `#sin-clasificar`. Ninguna «sin determinar».
- **3 más** con un paso de un minuto (cargar los likes): `#search`, `#byartist`, `#genre`.
- **1** con un paso que no gasta cuota de Spotify: `#mosaico` (base de colores en `#debug`).
- **4 se abren con BYOH**: `#wrapped`, `#records`, `#zeroplays`, `#skips`
  — y `#wrapped` da algo (`renderLite`, 2 × `/me/top`) incluso sin nada.
- **2 NO se abren con nada**: `#covers` y `#wthree`, por el candado de arriba.
- **1 espera una cuenta Pro de Last.fm**: `#rabbit`. `#similar` y `#recs` ya no piden nada (v=399).
- **1 espera que elija una playlist**: `#listened`.
- **3 esperan que escanee artistas** (`#discover-artists`, `#new-releases`,
  `#follow-artists`), que es lo único que le cuesta cuota de verdad.

🟩 **Ninguna vista se rompe sin los datos de Ian: las 24 degradan con un cartel
que dice qué falta.** Eso no es casualidad, es la regla que v=190 y v=178 dejaron
escrita, y conviene no aflojarla. 🟥 Pero «no se rompe» no es «se puede usar»:
para `#covers` y `#wthree` el cartel es el techo.


## 💾 La copia completa (v=333)

La tanda 78. «Exportar todo» (⚙ de `#dashboard`, al lado de «Exportar JSON», con la pista «copia de seguridad»)
descarga `fonoteca-copia-<AAAA-MM-DD>.json` (fecha local) con lo que la app guarda en ESTE navegador y vale la pena
sacar. 🔴 **Solo exporta: el import llega con la 79** (fusionar sin pisar, la guarda del owner sobre `local_*`, el uid
del archivo contra `/me`; nada de eso está hecho). El «Exportar JSON» (v2), `exportAllData`, `importAllData`,
«Exportar base» y «Limpiar caché» no se tocaron. → **El import llegó en v=334 (tanda 79): ver «Importar todo (v=334)»,
al final de esta sección.** → **Desde v=391 esta misma copia se puede guardar en la nube: ver «☁️ La copia en la nube (v=391; hecha en la
tanda 123)».**

| archivo | qué |
|---|---|
| `util/copia-completa.js` | PURO (su único import es `generos-artista.js`, también puro): el **censo** (`CENSO`, una fila por clave o prefijo, con su clase y si entra), qué entra (`elegir`), el lector con dobles (`leerNavegador`), el armado (`armarCopia`), el JSON con binarios (`serializar`), la segunda red (`contieneSecreto`) y el nombre del archivo |
| `api.js`, `exportarCopiaCompleta()` | el enchufe: le pasa `idb.js` (`idbEntriesByPrefix('')`, y si eso tira, `idbAllKeys` + `idbGet` clave por clave) y `localStorage` |
| `features/dashboard.js`, `handleExportTodo()` | el botón, la descarga y el toast |

**El formato (v3)**: los mismos campos de nivel superior que el v2 (`_format: 'spotify-tools-data'`, `_exportedAt`,
`spotifyUserId`, `_likesSource`, `likes`, `tags`, `_config`) con `_version: 3`, más cuatro que el `importAllData` de hoy
ignora: `_leeme` (cada parte explicada en castellano, para leerlo sin la app), `navegador: { idb, localStorage }` (los
valores CRUDOS: el envoltorio `{ value, storedAt, expiry }` de IndexedDB tal cual, el texto de `localStorage` tal cual),
`_censo` (`version`, la clase de cada clave exportada, cuántas quedaron fuera, cuántas eran de otro usuario y los NOMBRES
de las que el censo no conoce, `sinCensar`) y `_errores`. Un v3 pasado por el `importAllData` de hoy importa lo mismo
que un v2 del mismo perfil (lo vigila el test). Los `Uint8Array` (la base de colores guarda dos) van como
`{ "__tipo": "Uint8Array", "base64": … }`: con `JSON.stringify` a secas salían `{"0":…,"1":…}`, sin tipo y cuatro veces
más grandes. `Map`/`Set` igual, con `entradas`.

**Qué entra** (el censo entero, con el porqué de cada fila, está en el repo privado: `fonoteca-migracion/CENSO-NAVEGADOR-2026-10-22.md`):
las clases 1 (irrecuperable: solo vive acá), 2 (rehacible con el ZIP, con horas de terceros o con cuota de Spotify) y 3
(respaldada en una playlist espejo), las preferencias y los registros. **No entran** las cachés (clase 4: lo que se
vuelve a pedir solo; los me gusta, aunque son caché, van en `likes` como en el v2), nada de `sessionStorage` ni de la
Cache API, y **nunca** los secretos (clase 5: `sp_access_token`, `sp_refresh_token`, `sp_token_expiry`,
`sp_code_verifier` y la `lastfm_api_key` que el usuario escribe en el ⚙). Solo lo del usuario de ahora: las claves con
`prefKey()` de otro uid y las `local_<otro>_…`, `mapa_artista_v1_<otro>_…`, `generos_artista_v1_<otro>_…` (también la de
un uid «abc_x» dentro del rango de «abc», por el uid del valor) no salen. Los irrecuperables que encontró el censo: los
«ya escuchados» de Descubrir (`discover_escuchados` y sus uris), lo quitado de las tres listas de `#listened`
(`listened_unreg_dismissed`, `listened_dupes_dismissed`, `listened_history_dismissed`), los grupos descartados de
`#versions`, los géneros ocultos de «Por género», los artistas elegidos a mano para escanear (Descubrir y Novedades) y
los dos registros de borrados (`likes_borrados_log_v1`, `versions_supervivientes_perdidas_v1`); más, dentro de los
ocultos (clase 3), los que nunca subieron a su playlist (`ocultos_sin_uri_v1`).

🔴 **La guarda del secreto, por ESTRUCTURA**: sale lo que la lista del censo marca `entra: true` y nada más; una clave
que el censo no conoce NO sale (solo su nombre, en `_censo.sinCensar`). Nunca «todo menos lo secreto». **Si agregás una
clave nueva a la app, agregala al `CENSO`**: si no, la copia no la lleva (y lo dice). Y una segunda red: si el texto
lleva el valor del token, del `refresh_token`, del `code_verifier` o de la key de Last.fm de este navegador (≥ 8
caracteres), **no se descarga** y sale un toast rojo con el porqué.

🔴 **Leer no escribe**: ni `idbSet*`, `idbDel*`, `setItem`, `removeItem` en todo el camino, y tampoco lo que escribe por
debajo: `readLocalConfig()` y `getBestAvailableLikes()` mudan claves (`migratePrefKey`, la migración de los me gusta de
`localStorage`) e `idbGetCached` borra lo vencido al leerlo. Por eso `_config`, `likes` y `tags` se arman de lo leído con
la MISMA regla que el v2, sin llamarlo (`tags` con el mismo `crearAlmacenGeneros`, con escritores que no hacen nada).
**0 peticiones**: el uid sale del memo de `getCurrentUserId()` (`_cachedUserId`) o, si no hay, de
`fonoteca_last_user_id`; **no suma ningún `/me`**. Si leer una clave falla, va a `_errores` con su nombre y el toast
dice «INCOMPLETA».

**El peso** (SEMBRADO: el banco con `XQ="&tamano=ian"`, datos INVENTADOS del tamaño de los de Ian; una estimación):
**~19,1 MB** (19.977.236 bytes): me gusta 6,8 MB, etiquetas (v2) 0,66 MB, lo rehacible 10,9 MB (discografías 3,9;
detalle por día 4,8; géneros por fuente 1,0; mapa 0,5; colores 0,34), los ocultos 0,43 MB, los irrecuperables 37 KB. Un
`Blob` de ese tamaño se descarga sin problema; no se parte.

Guardas: `tests/copia-completa.test.mjs` (el `api.js` real en Node con `idb.js` y `toast.js` doblados,
`dobles/loader-copia.mjs` + `idb-copia-doble.mjs`: exactamente las claves del censo que entran, los canarios fuera, v3 =
v2 por el `importAllData` de hoy, `_errores`, 0 escrituras, 0 `fetch`, la lectura estática; rojo contra v=332) y el banco
`tests/banco/copia-completa.html` + `-caso.html` (en `prepush`, el vigésimo sexto: la app ENTERA, el botón de verdad, la
descarga interceptada, 0 peticiones a cualquier host, el mismo sha256 de IndexedDB y `localStorage` antes y después, y
la madre lee el archivo con un `JSON.parse` sin cargar nada de `src/`).

### Importar todo (v=334)

La tanda 79. «Importar todo» (⚙ de `#dashboard`, debajo de «Exportar todo», con la pista «cargar una copia») vuelve a
cargar en el navegador una copia de «Exportar todo». Es la primera vez que la app escribe EN BLOQUE sobre datos que no se
pueden rehacer, y por eso todo gira alrededor de una sola regla.

🔴 **EL INVARIANTE: el import NUNCA pisa.** Toda clave que existía antes del import sigue existiendo después, con un valor
que contiene todo lo que tenía. Lo único que hace es **agregar claves que faltan y unir** conjuntos, mapas, registros y
discografías. Ni un `removeItem`, ni un `idbDel`, ni `importAllData`. ⚠️ El precio, dicho: una unión no sabe borrar, así que
lo que quitaste DESPUÉS de hacer la copia (un disco de «no registraste», un oculto devuelto) vuelve al importarla.

| archivo | qué |
|---|---|
| `util/copia-importar.js` | PURO (importa `copia-completa.js`, `disco-base.js`, `generos-artista.js` y `topes-registros.js`, los cuatro puros): `planDeImport` (sincrónica: el archivo ya parseado + el estado YA LEÍDO → `{ rechazo, idb, ls, resumen, meta }`), `segundaRed`, `revivir` (los `{"__tipo": …}` de vuelta a `Uint8Array`/`Map`/`Set`, byte a byte) y `resumenEnPalabras` |
| `util/topes-registros.js` | SIN IMPORTS: los topes de `likes_borrados_log_v1` (20) y `ocultos_incidencias_v1` (100), que vivían privados en `api.js` y `hidden-sync.js`, y desde v=337 (tanda 81) los dos de `#versions`: `versions_supervivientes_perdidas_v1` (`SUPERVIVIENTES_PERDIDAS_MAX`, 20) y `versions_dry_run_log_v1` (`ENSAYOS_VERSIONS_MAX`, 20), que eran un `20` literal en `features/versions.js`. Los dueños y el import los importan de acá (importados, no copiados) |
| `api.js`, `importarCopiaCompleta(texto)` / `aplicarPlan(plan)` | el enchufe: lee con las MISMAS lecturas sin efectos de `exportarCopiaCompleta` (el test las compara letra por letra), decide, y recién `aplicarPlan` escribe |
| `features/dashboard.js`, `handleImportTodo()` | el ítem del ⚙, su `<input type="file">`, los dos modales y la recarga |
| `util/canal-copia.js`, `ui/aviso-copia.js` (v=335) | el aviso a las OTRAS pestañas: el `BroadcastChannel('fonoteca-copia')` y el aviso fijo |
| `util/ocultos-desde-copia.js` (v=335) | la marca de los ocultos que llegaron (ver «Los ocultos: la uri va GUARDADA», arriba) |

**El censo decide de nuevo, al importar.** Que una clave venga en el archivo no la habilita: pasa por `entradaDe()` del
MISMO `CENSO`. Si no está en el censo, si su fila no entra, si es de clase 5 (secreto) o si es de otro usuario
(`esDelUsuario` y `uidDelValor`, exportadas de `copia-completa.js`), no va al plan y queda nombrada en el modal («Lo que no
entra»). Un archivo editado a mano no puede meter un token ni una clave inventada. Y antes de escribir, **una segunda red**
(`segundaRed`): si el plan trae una clave que el censo no deja entrar, no se aplica NADA.

**Qué hace con una clave que YA está** (la propiedad `fusion` de cada fila del `CENSO`; si la clave falta, se escribe tal
cual viene, siempre). La forma de cada valor se leyó en su módulo dueño; la que no encajaba en su regla fue a «la tuya gana»:

| `fusion` | filas | qué hace si la clave ya está y es distinta |
|---|---|---|
| `conjunto` | los seis `<lsKey>` de ocultos, `discover_escuchados`, los tres `listened_*_dismissed`, `versions_dismissed`, `genre_hidden_tags`, `discoverart_elegidos`, `newrel_elegidos` (arrays JSON de cadenas) | une: primero lo tuyo en su orden, después lo del archivo que falte |
| `mapa` | los seis `<lsKey>_uris` y `discover_escuchados_uris` (objeto clave → cadena) | agrega las claves que faltan; si una está en los dos con otro valor, gana la tuya |
| `registro` | `likes_borrados_log_v1` (tope 20), `ocultos_incidencias_v1` (tope 100), `versions_supervivientes_perdidas_v1` y `versions_dry_run_log_v1` (tope 20 cada uno **desde v=337**; hasta v=336, sin tope: el suyo era un `20` literal dentro de `features/versions.js`) | une por entrada exacta, las más nuevas primero por `fecha`, con el tope del dueño. ⚠️ El tope puede dejar afuera entradas tuyas más viejas que lo que trae el archivo (es la regla del registro: quedan las N más nuevas). Una entrada sin fecha: no se puede ordenar, gana la tuya |
| `discografia` | `discover_disco_base_v1_*` | `fusionarBases()` de `disco-base.js`, importada, **pero al revés de su comentario**: `fusionarBases(archivo, tuya)`. En el orden del comentario («a = este navegador, b = la importada») `unirItems` deja que los campos no vacíos de `b` pisen los de `a`: el archivo te cambiaría el nombre o la tapa de un lanzamiento que ya tenías. Al revés, ningún campo no vacío tuyo cambia (uno vacío —`null`, `''`, `[]`, `0`— sí puede llenarse). La última entrada del historial se rehace con los números del archivo. Si el archivo no trae ningún id nuevo, no se escribe. Una base que no pasa `esBaseValida()` no entra |
| `la tuya gana` | todo lo demás: el id de cada playlist espejo (`fonoteca_hidden_pl_*`: un id guardado nunca se pisa, v=287), las preferencias, el historial, el mapa, las áreas, las etiquetas, la base de colores, `ocultos_sin_uri_v1` (es clave → **objeto**, no clave → cadena), `fonoteca_crash_log_v1` (su tope es POR TIPO, `CUPOS` de `crash-guard.js`: aplicarlo sería copiar la poda), `discoverart_fallos`/`newrel_fallos` (objetos, no listas), los dos informes y la marca de las etiquetas | nada |

**Dos reglas más, que salieron de leer el código:**

- 🔴 **Las claves con `prefKey()` no se escriben a ciegas.** `migratePrefKey(base)` BORRA la pelada cuando la prefijada existe.
  Por fila: si tu navegador no tiene ninguna de las dos, las del archivo van tal cual (la app las migra como en el navegador de
  origen); si tiene alguna, se une lo que la app LEERÍA de cada lado (la prefijada o, si no hay, la pelada: la regla de
  `configDe`) y va a la **prefijada**. La pelada tuya no se toca (la app la tira cuando migra, y su contenido ya está adentro).
- **`generos_artista_migrado_v1` no entra si tu navegador tiene el blob viejo (`lastfm_artist_tags_cache`) sin la marca**: la
  marca impediría migrar TU blob a IndexedDB (la migración la decide la marca).

**Los rechazos** (plan vacío, 0 escrituras, y el motivo en un modal SIN «Importar»; «roto» va en un toast rojo):

1. **otro usuario**: el `spotifyUserId` del archivo no es el uid de la sesión (o el archivo no dice de quién es). No hay
   «importar la copia de otro»;
2. **identidad sin confirmar**: `motivoSinImportCompleto()` dice `'identidad'` (`/me` caído), no hay uid, o
   `fonoteca_last_user_id` no es el uid (entonces `prefKey()` armaría otras claves que las del plan);
3. **el formato**: `_format` ≠ `spotify-tools-data`; `_version` 2 → «Este archivo es de “Exportar JSON”: cárgalo con
   “Importar JSON”.»; otra `_version`; no es JSON, o le faltan `navegador`/`_censo` (roto).

Y uno del enchufe: **si leer el estado actual falla en alguna clave, no se carga nada** (una clave que no se pudo leer
parecería «que falta» y se escribiría encima).

**La guarda del owner, la de siempre** (`motivoSinImportCompleto()`, importada con un `import()` dinámico: un import estático
haría el ciclo `api.js → history-data.js → api.js`). Con el owner, de las `local_<uid>_history_*` solo entra
`local_<uid>_history_days`, y solo si falta (las otras siete pisarían los JSON horneados). Con un amigo, las del archivo
entran **en bloque y solo si no tiene ninguna** `local_<uid>_history_*`: dos historiales no se mezclan.

**Los campos del v2 (`likes`, `tags`, `_config`) no se usan.** Los me gusta se vuelven a bajar de Spotify con un botón (una
caché vieja pisando una nueva sería justo lo que no se quiere); las etiquetas ya vienen enteras, por fuente, en
`navegador.idb` (`generos_artista_v1_…`); `_config` son siete preferencias que ya vienen en `navegador.localStorage`, y van
con la misma regla que el resto (el `importAllData` de hoy las pisa con `overwrite: true`, y por eso no se llama).
**El export v2, el import v2 y sus botones no se tocaron.**

**Escribir** (`aplicarPlan`): la segunda red sobre el plan confirmado; después **vuelve a leer y a decidir** con la misma
copia, uid y motivo (si entre el modal y el clic otra pestaña cambió algo, se une con lo de ahora); **todas** las de IndexedDB
en **una** `idbSetVarios` (una transacción: si tira, 0 escrituras en `localStorage` y toast rojo); y `localStorage`, releído y
redecidido **sin un `await` entre leer y escribir**, clave por clave: si una tira (cuota), se para ahí, se nombran las que
faltaron, y lo ya escrito fueron solo agregados y uniones. ⚠️ Entre leer IndexedDB y escribirla hay unos milisegundos (son dos
transacciones: `idb.js` no tiene un «leer y escribir» en una): si justo ahí otra parte de la app escribe una clave del plan, la
del plan gana.

**Las peticiones.** El import en sí hace **0**: el uid sale del memo de `getCurrentUserId()` (`_cachedUserId`). ⚠️ **Pero si en
esa carga nadie preguntó todavía quién sos** (un perfil sin me gusta: el Dashboard no pregunta), `motivoSinImportCompleto()`
pide **un `/me`**: es la confirmación de identidad sin la cual no se escribe nada (medido en el banco, caso D).

🔴 **Los ocultos agregados suben a Spotify DESPUÉS, la próxima vez que se abre su vista**: `sync()` ve claves locales que la
playlist no tiene y las sube (`pushMissing`). Es una escritura en la cuenta, diferida, y es lo que se quiere (restaurarlos):
el modal lo dice, con las siete vistas que sincronizan al abrirse (v=335): «Los ocultos que se agreguen se subirán a sus
listas de Spotify la próxima vez que abras Skips crónicos, Sin plays, Sin clasificar, W-Three helper, Sin escuchar de tus
artistas, Novedades de tus artistas o Seguir artistas.» (comprobadas en la tanda 80: `hiddenStore.ready()` en el camino de su
`render()`; «Sin clasificar» solo si hay me gusta en la caché y «W-Three helper» con su playlist cargada; «Artistas
similares» y «Recomendaciones» también sincronizan los artistas ocultos, pero al pulsar, no al abrir). **Desde v=336
(tanda 81) la línea nombra también esos dos clics**: «…o Seguir artistas, o cuando elijas un artista en Artistas similares
o pulses «Generar recomendaciones» en Recomendaciones.» (`similar-artists.js:177`, `pickSourceArtist`;
`recommendations.js:265`, dentro de `run()`, el `onclick` de «Generar recomendaciones»). Va en el modal de CONFIRMACIÓN
(el de «Importar» / «Cancelar»), que es donde ya estaba: es antes de decidir cuando sirve saberlo. No hay un décimo camino
(leído en la 81): el lote de la barra de Descubrir/Novedades (`fijarOcultosDeAlbumes`, el único otro que llama a `ready()`)
vive dentro de esas dos vistas, «Salud de los ocultos» solo lee y `toggle()` sube solo la clave que tocás. Suben a la playlist
cuyo id tiene TU navegador (el del archivo no pisa el tuyo). 🟩 **Desde v=335 el aviso dice la verdad**: «he subido a tu
playlist de Spotify N ocultos que venían de tu copia» y `desde-copia` (hasta v=334, «habían desaparecido de la playlist» y
`resubida`): ver la marca `ocultos_desde_copia_v1` en «Los ocultos: la uri va GUARDADA con la clave».

🔴 **La recarga es obligada (v=335)**: los almacenes de ocultos (y `discover_escuchados`) leen su conjunto una vez por carga y
lo guardan ENTERO cuando cambia. Si en esa carga ya abriste `#skips`, importás y, sin recargar, ocultás algo ahí, el almacén
guarda su conjunto VIEJO más el nuevo y lo importado de ese almacén se pierde. Hasta v=334 «Recargar ahora» era optativo.
Ahora el modal «Copia importada» tiene UN botón, «Recargar ahora» (`alertModal` con `cancelText: null`: sin botón de
cancelar; es opt-in, nadie más lo pasa, e `infoModal` sigue igual), y `location.reload()` va sin condición después: el
botón, Escape, el clic afuera o un cambio de ruta recargan igual. **Y las OTRAS pestañas de la app**: `aplicarPlan`, si
escribió algo (también si una cuota lo cortó a mitad), manda `{ tipo: 'importada', fecha, origen }` por
`BroadcastChannel('fonoteca-copia')` (`util/canal-copia.js`, un canal por pestaña, que ignora lo suyo); `app.js` escucha al
arrancar y `ui/aviso-copia.js` pinta un aviso fijo arriba, sin cerrar, con «Recargar»: desde v=339 «Se ha cargado una
copia en otra pestaña. Lo que trajo ya cuenta en esta, pero recárgala para que todas las vistas lo enseñen.» (hasta v=338:
«… Recarga esta antes de seguir, o puedes perder lo que trajo la copia.»; ver la unión, abajo). 🔴 **No la recarga sola**
(puede estar a mitad de un borrado verificado o de una escritura en Spotify). Que además impida guardar a sus almacenes es
otro diseño: no se hizo (desde v=339 lo reemplaza la unión). Sin `BroadcastChannel`, no hace nada. Guardas: `tests/importar-recarga.test.mjs` (40; rojo
contra v=334) y el banco `copia-importar` (abajo).

🔴 **A medias también recarga (v=336, tanda 81).** Hasta v=335 el `if (!r.ok) { …toast…; return; }` de `handleImportTodo`
iba ANTES del modal obligado: tres salidas de `aplicarPlan` con `ok: false` que YA escribieron (la cuota que corta el bucle
de `localStorage`; IndexedDB escrita y la relectura de `localStorage` que tira; IndexedDB escrita y la tercera decisión con un
rechazo, la que no estaba anotada) avisaban a las otras pestañas y dejaban a ESTA sin recargar, que es justo el caso que la
80 vino a cerrar. Ahora: **«escribió algo» es UNA función, `importEscribio(r)`** (`util/copia-importar.js`: `(idb || 0) +
(ls || 0) > 0`), y la usan las dos puntas: `alTerminarImport` para avisar y `handleImportTodo` para recargar. Si escribió
algo y no está entero: `alertModal` «La copia se ha importado a medias» con `cancelText: null` y `location.reload()` sin
condición (cuántas en IndexedDB y en `localStorage`, cuáles faltaron con el error crudo, «Lo que ya tenías sigue entero.»,
y que se puede volver a importar la misma copia sin duplicar nada); **el toast rojo se fue en ese caso** (se perdería con la
recarga). Sin escrituras (la segunda red, la lectura, IndexedDB que tira, un rechazo): como antes, toast rojo y sin recarga.
`r.ok` con 0 escrituras (el mismo archivo dos veces) sigue recargando y sigue sin avisar a nadie. Guardas:
`tests/importar-a-medias.test.mjs` (el `api.js` real y el `handleImportTodo` REAL sacado del fuente con dobles; rojo contra
v=335: 20 de 42) y el caso **I** del banco `copia-importar` (abajo).

**Los topes de `#versions` (v=337, tanda 81).** Los dos registros ordenan por `fecha` (la `fechaCampo` de su fila; las dos
formas, leídas en `versions.js`: `{ fecha, simulacro, total, ids, … }` y `{ fecha, totalBorradas, perdidas }`), así que el
import los une como a los otros dos: las más nuevas primero, con el tope del dueño. Un archivo con 50 y una tuya: 20 (hasta
v=336, 51). ⚠️ Una clave que FALTA va tal cual viene (50), como cualquier clave que falta, también `likes_borrados_log_v1`:
la regla de «si falta, se escribe tal cual» no se tocó; la recorta el dueño en su próxima escritura. `#versions` escribe
igual (el mismo 20, ahora importado). Guarda: `tests/topes-versions.test.mjs` (rojo contra v=336: 10 de 15).

**El aviso «venían de tu copia» mira las TRES vías de subida (v=338, tanda 82).** En `reconciliar()` (`hidden-sync.js`),
`deLaCopia` es `subir.filter(k => marcadas.has(k))`, calculado después de la recuperación y antes del `pushMissing`. Hasta
v=337 era `perdidas.filter(…)`: una clave de la copia que entraba por `porSubir` (id de pista sin su par en `_uris`, en
`#skips`/`#zeroplays`/`#sin-clasificar`; o la que trae la unión de la otra pestaña mientras un `sync()` baja la playlist) o
por `recuperadas` (álbum o artista sin uri que la búsqueda encuentra) **subía a la cuenta sin aviso, sin `desde-copia` y sin
salir de la marca** (solo un `console.info`). `subir` y `perdidasDeVerdad` no cambiaron: las escrituras son las de v=337
(constantes medidas contra `b8e48f9b`). Guarda: `tests/aviso-copia-tres-vias.test.mjs` (rojo contra v=337: 12 de 30).

**La otra pestaña une lo que trajo la copia (v=339, tanda 82; diseño de la 81).** De las 21 filas `conjunto`/`mapa` del
`CENSO`, solo DOS dueños guardan el conjunto ENTERO desde la memoria: `createHiddenStore` (los seis almacenes de ocultos:
`keys`, un `Set` perezoso, y `uriByKey`, un `Map`; guardan en `renombrarLocal`, `sync`, `fijarVarios`, `toggle`, `clear`,
`remember`, `pushMissing`) y `createLocalStore` (`discover_escuchados` y `_uris`). Los demás releen `localStorage` antes de
cada escritura y no pueden pisar lo importado: los tres `listened_*_dismissed` (`listened.js:36-65`), `versions_dismissed`
(`versions.js:125-130`; escrituras en `:437` y `:962`), `genre_hidden_tags` (`by-genre.js:89-94`; `:720` es «Restaurar todos»)
y los dos `*_elegidos` (`cola-escaneo.js:20-33`; `state.elegidos` queda en memoria solo para pintar).

- **El diseño**: cada almacén de esos dos dueños se apunta al crearse (`alLlegarUnaCopia`, en `hidden-sync.js`) y, cuando
  llega `{ tipo: 'importada' }` por `util/canal-copia.js` (la pestaña que importa no lo recibe: se recarga), los que YA
  cargaron su memoria le UNEN lo que lee ahora `localStorage` (`util/union-en-memoria.js`, sin imports: la prefijada o, si no
  hay, la pelada, sin migrar; en el mapa gana lo de memoria). Los que no cargaron, nada: la próxima lectura trae lo nuevo.
  🔴 **Solo AGREGA a la memoria**: no guarda, no sincroniza, no avisa, no sube nada. Muta el MISMO `Set`/`Map` (las únicas
  reasignaciones son las de `clear()`), así que un `sync()` en vuelo que después guarda su `keys` guarda también lo agregado.
- **Por qué es exacta**: el import nunca quita, y todo lo que esta pestaña quitó ya está quitado de `localStorage` cuando
  llega el mensaje. 🔴 **Eso último es una REGLA, no una casualidad**: «en `hidden-sync.js`, después de cada `keys.delete(`,
  `uriByKey.delete(`, `.clear(` o reasignación de `keys`/`uriByKey`, hay un `saveLocal`/`saveUris` antes del siguiente
  `await` de esa función (y, en un bucle con un `await`, antes de que cierre la vuelta)». Un mensaje de otra pestaña es una
  TAREA: solo entra cuando todo lo que corre espera red, IndexedDB o un temporizador, o sea en un `await`. Hasta v=338
  `fijarVarios` no la cumplía: borraba tanda por tanda (de a 100) y guardaba al final; un «devolver» de más de 100 con el
  mensaje entre dos tandas revivía lo ya devuelto (la 81 lo midió: 100 de 150) y el `sync()` siguiente lo volvía a subir. El
  arreglo: guardar antes del primer `await` (las «devolver sin uri» del primer bucle) y al terminar cada tanda. El estado
  final es el de siempre en todos sus caminos (los guardados no tocan la memoria y el guardado final sigue siendo el último).
- **La guarda de la regla**, `tests/copia-cada-await.test.mjs`: **R** lee el texto de `hidden-sync.js` (sin comentarios ni
  cadenas) y falla con cada borrado sin guardar antes de un `await` o de cerrar un bucle con `await` (es la que ve una función
  NUEVA; contra una copia sin el arreglo de `fijarVarios`, 3 violaciones con su línea); **B** es la fuerza bruta: cada
  operación que muta un almacén (`toggle` ocultar/devolver, `fijarVarios` ocultar/devolver con 1, 100, 101 y 250, con y sin
  claves sin uri y con y sin una tanda que falla, `clear()`, `renameKey`, `sync()` con y sin algo que subir) con el import y
  el mensaje inyectados en CADA punto de espera (antes y después de cada llamada a la Spotify o la IndexedDB dobladas:
  `dobles/puntos.mjs`, `loader-puntos.mjs`); afirma que nada quitado vuelve (salvo que lo traiga la copia), que lo agregado
  queda guardado, que la memoria es `localStorage`, y que lo guardado es exactamente lo de sin copia ∪ lo agregado. Semilla
  `0x82a7a17`. Si agregás una operación que muta un almacén, sumala a `escenarios()`.
- **E1b, aceptado**: si el mensaje llega mientras un `sync()` BAJA la playlist, ese mismo `sync()` sube lo que trajo la copia
  y la playlist no tenía (entra por `porSubir`: llegó a `uriByKey` después de la foto `sabidasAlEmpezar`), con el aviso de la
  copia (v=338). Es lo que pasaría al recargar. **No se pospone la unión**: posponerla PIERDE la clave, porque el
  `saveLocal(keys)` de ese mismo `sync()` pisa `localStorage` antes de que la unión lo lea.
- 🔴 **`c.unref?.()` en `canal-copia.js`**: en Node un `BroadcastChannel` que escucha mantiene vivo el proceso (un `node -e`
  no termina), y desde v=339 `hidden-sync.js` escucha al importarse: sin el `unref`, toda suite que lo importa se colgaría.
  En el navegador `unref` no existe y el `?.` no hace nada.
- ⚠️ **No arreglado, anotado**: dos pestañas editando el MISMO almacén y un import en una tercera. La unión de cada una une
  lo que lee `localStorage`, y ese texto puede traer el conjunto viejo que guardó la otra: lo que una devolvió puede revivir
  en la otra. Es el caso de «dos pestañas editando a la vez», que tampoco se resuelve sin import (cada pestaña guarda su
  conjunto entero) y está en `PENDIENTES.md`.
- El aviso fijo de la 80 **se queda**, como red para la carrera de milisegundos que queda (un guardado de esta pestaña entre
  la escritura de la otra y la llegada del mensaje) y para las vistas que siguen pintando lo de antes; desde v=339 dice lo
  que es cierto ahora (arriba).

Guardas: `tests/copia-otra-pestana.test.mjs` (46: los siete almacenes, lo quitado sigue quitado, las uris, el perezoso, el
`sync()` en vuelo —E1b con su aviso «venía de tu copia», su `desde-copia` y fuera de la marca—, la pestaña que importa,
`fijarVarios` entre dos tandas y la fuerza bruta de la 81; rojo contra v=338: 27 de 43), `tests/copia-cada-await.test.mjs`
(arriba), el assert del texto en `importar-recarga` y el caso **H2** del banco `copia-importar` (abajo).

**El tiempo** (SEMBRADO: el banco con `XQ="&tamano=ian&solo=ab"`, datos INVENTADOS del tamaño de los de Ian, archivo de
19.939.678 bytes, en un perfil VACÍO): reloj de pared **474 ms** para leer el archivo, leer el navegador y decidir, y **671 ms**
para aplicar 5.189 claves (una transacción de IndexedDB y los `setItem`). Reloj virtual: 270 y 3.134 ms (el virtual cuenta las
vueltas de espera del banco, no el trabajo). ⚠️ Desde la tanda 87 este instrumento ya no corre con `correr-banco.mjs` (el caso A
no termina en 45 s): el que sirve es `tests/instrumento-copia-importar.mjs` (ver «Los dos navegadores llenos (tanda 87)», abajo).

Guardas: `tests/copia-importar.test.mjs` (87 asserts: el invariante por fuerza bruta —22.500 casos, semilla `0x79a79`—, la
vuelta entera A → B con el export real de la v=333, cada `fusion` con un caso que une y uno que conserva, los rechazos, el owner
y el bloque del amigo, el archivo editado, la segunda red, IndexedDB que falla, la cuota, 0 `fetch`, la lectura estática; rojo
contra v=333, y con un `planDeImport` que pisa, el invariante en rojo) y el banco `tests/banco/copia-importar.html` +
`-caso.html` + `-datos.mjs` (en `prepush`, el vigésimo séptimo: A → B con el mismo sha256 por clave y 0 peticiones; C con estado
propio contra un oráculo; C2, lo agregado sube a la playlist simulada de C; D otro uid; E el owner; F un secreto en el
archivo; G «Cancelar»). **Desde v=335** (tanda 80) cada caso que importa mide todo con el modal abierto, deja sus datos en
`window.name` y lo cierra por un camino distinto (B, F y H1 con «Recargar ahora», C1 con Escape, E con un clic afuera): la
carga siguiente los entrega, y si no recargó, el caso falla. La madre escucha el canal: 1 aviso en B, C1, E, F y H1, 0 en
A, C2, D y G. C2 afirma el toast `'info'` de la copia, `desde-copia` y ninguna `resubida`, con el mismo POST que en la 79.
Y un caso nuevo, **H, dos pestañas** (dos iframes del mismo origen): la segunda pinta el aviso y NO recarga (su marcador
sigue en su `window`); contra v=334, nada. `?solo=h` corre A y H. **Desde v=336** (tanda 81): B afirma la línea de los ocultos
con los dos clics en el modal de confirmación, y el caso **I, la cuota a mitad, de verdad**: el perfil de B con `localStorage`
LLENO de relleno inventado (una clave reserva el hueco, se llena el resto con valores que se achican a la mitad hasta que no
entra ni uno de un carácter, y se suelta el hueco) del tamaño de las 4 primeras claves del plan y media. Escribe 4, la
quinta no entra (medido: 15 claves de relleno, hueco de 372 caracteres, 4 de 74): el modal «a medias» con UN botón, la
recarga, 1 aviso por el canal y lo que había antes, relleno incluido, igual clave por clave. Contra v=335: «sin modal del
resultado: un toast rojo (…) y la pestaña no recarga». **Desde v=339** (tanda 82): **H2** abre `#skips` con su almacén ya
cargado ANTES del import (SEMBRADO, `perfilH2` de `-datos.mjs`: su propia playlist simulada vacía, `PL_SKIPS_H2`, un me gusta
inventado salteado 9 de 10 veces y su historial de saltos BYOH, para que haya UNA tarjeta), y después del aviso, sin recargar,
la oculta con su botón de verdad: lo guardado tiene los 5 ocultos de la copia Y el nuevo, y lo único que sube es el nuevo (1
POST a su playlist). Contra v=338: «faltan 5», 1 guardado. Diez corridas: 10 de 10, 19.499-20.044 ms de reloj virtual.

**Los dos navegadores llenos (tanda 87).** Hasta la 87, el tamaño de Ian se había medido solo contra un navegador VACÍO
(B). El caso **L** del banco `copia-importar` importa la copia de A en un destino del MISMO tamaño (`perfilLleno` de
`-datos.mjs`, INVENTADO: una parte de las claves en común con contenido a medias, una parte que falta, claves propias,
discografías del mismo artista con la mitad de los lanzamientos y campos vacíos a cada lado —`copiaParaL` vacía nombres y
fechas en la copia—, los registros con `tope − 1` entradas, `genre_hidden_tags` solo pelada y `listened_dupes_dismissed`
pelada y prefijada) y `oraculoLleno` cuenta las violaciones del invariante fila por fila del `CENSO` (toda clave de antes
sigue; `conjunto` ⊇; `mapa` cada clave con su valor; `registro`, lo que el tope deja y ni una menos, a igual fecha gana la
tuya; `discografia`, los ids y ningún campo no vacío cambiado; «la tuya gana» byte a byte; las `prefKey`, lo que la app
LEE y la pelada intacta). En `prepush`, el destino chico (100 claves): 0 violaciones, 10 de 10, 21.020–21.707 ms de reloj
virtual (el banco pasó de ~19,4–20,1 s a ~21,0–21,7 s; sigue con los 45 s por defecto). Con `?tamano=ian&solo=l`
(SEMBRADO: destino de 5.202 claves y 18.598.351 caracteres, 1.767 en común con la copia de 5.189 claves y 19.832.974
bytes): **0 violaciones de 5.202** en 3 de 3, 135 unidas y 3.418 nuevas, y de **reloj de pared** leer y decidir
**718–814 ms** y aplicar **742–856 ms** (1,46–1,67 s; con el destino vacío, en el mismo modo, 494 + 716 ms). Contra una
copia de `copia-importar.js` con «la tuya gana» pisando (`&roto=<nombre>`, un import map que el caso inserta antes de los
módulos; la copia rota no se commitea), el oráculo da rojo: 44 (chico) y 1.629 (Ian).

⚠️ **El instrumento del tiempo ya no entra en `correr-banco.mjs`**: con los datos del tamaño de Ian, el trabajo sincrónico
(sembrar, exportar, los sha256) se descuenta del `--virtual-time-budget` y el caso A no termina en 45 s. Se corre con
`tests/instrumento-copia-importar.mjs` (`XQ="&tamano=ian&solo=l"`). ⚠️ **Y con reloj virtual `leerYDecidir`/`aplicar` no
son tiempo de pared**: cada vuelta de `esperarReal` suma sus 8 ms de `setTimeout` adelantados; con el destino lleno dan
26.430 + 21.034 ms. Para el tiempo, `PARED_MS=400000`: Chrome sin reloj virtual y el corredor pregunta por DevTools
(`--remote-debugging-pipe`) si el banco terminó.

## ☁️ La copia en la nube (v=391; hecha en la tanda 123)

La tanda 123 (S1 del plan `fonoteca-migracion/investigaciones/SINCRONIZACION-CLOUDFLARE-2026-11-06.md`): una copia de
seguridad en un Worker de Cloudflare del usuario, con su almacén KV. Se sube con un botón y se baja como archivo. → **Desde v=393
también se guarda sola y se trae con un botón: ver «☁️ La nube se guarda sola (tanda 157, v=393)», arriba de todo.** Lo que sigue sin
haber es sincronización con borrados (S2-S4).
El Worker está desplegado (lo hizo Ian con `worker/LEEME.md`; la guía con el porqué, en
`fonoteca-migracion/investigaciones/DESPLEGAR-WORKER-NUBE.md`). 🔴 Su dirección no se escribe en este repo. `worker/wrangler.jsonc` es de
cada máquina (lleva el id del almacén) y está en el `.gitignore`. La copia real de Ian (23/12/2026) pesa 5,6 MB comprimida y 22,1 sin
comprimir.

**El Worker** (`worker/index.js`, fuera de `src/`: `build.sh` no lo lleva a `docs/`; sin dependencias). El entorno:
`COPIAS` (el KV), `FIRMA` y `PERMITIDOS` (secretos), `ORIGENES` (variable). Sin `FIRMA` o `PERMITIDOS`, 500
`falta-configuracion` en todo menos el preflight. Las rutas:

| ruta | qué hace |
|---|---|
| `OPTIONS *` | 204 con CORS si el `Origin` está en `ORIGENES` (exacto); si no, 403 sin cabeceras CORS. `Vary: Origin` siempre |
| `POST /sesion` | token de Spotify → UNA `GET /v1/me`: 401 → 401 `spotify-rechazo`; fuera de `PERMITIDOS` → 403 `no-permitido`; 429, 5xx, otra cosa o corte → 502 `spotify-no-contesta`; si vale, `{ token, uid, vence }` |
| `PUT /copias` | token propio; el gzip tal cual (no lo abre); > 24 MiB → 413; no gzip → 400; `copia/<uid>/<fecha ISO>` con `{ bytes, fecha }`; poda a 5 |
| `GET /copias` | `[{ fecha, bytes }]`, la más nueva primero |
| `GET /copias/<fecha>` | los bytes, `application/gzip`; 404 si no está |

- **El token propio**: `base64url(JSON {uid, vence, v: 1}).base64url(HMAC-SHA256(FIRMA, …))`, 30 días, verificado con
  `crypto.subtle.verify`. El uid de cada ruta sale SOLO del token. 🔴 El token de Spotify no se guarda ni se loguea (el
  `catch` loguea la ruta y `e.name`, nunca el mensaje).
- **KV es eventualmente consistente**: cada copia es una clave NUEVA y ninguna se pisa (dos `PUT` en el mismo milisegundo
  van a `+1 ms`). La poda borra solo las más viejas de lo que LISTA y nunca la recién escrita: con la lista atrasada quedan 6
  un rato. Lo peor de ese minuto: que la lista no la traiga todavía o que bajarla dé 404, y la app lo dice.

**El cliente**: `util/nube.js` (PURO, sin imports: validar la dirección —`https:`, `….workers.dev`, sin ruta, query ni `#`—,
leer el token propio SIN verificarlo, los textos y el nombre del archivo) y `api/nube.js` (`conectarNube`,
`guardarCopiaEnNube`, `listarCopiasDeNube`, `bajarCopiaDeNube`, `leerConexion`). El modal es el `alertModal` con
`.modal-nube`, desde el ítem «Nube…» del ⚙ del Dashboard (debajo de «Importar todo»).
- **Lo que se sube es `exportarCopiaCompleta()`**, no otra copia. 🔴 Si `secretos` o `contieneSecreto` dan algo, no hay
  NINGÚN `fetch`. Si el gzip pasa de 24 MiB, tampoco. Dos «Guardar» = un `PUT`. «Bajar» descarga
  `fonoteca-copia-<AAAA-MM-DD>.json` y NO importa: para cargarla, «Importar todo».
- **Las dos claves nuevas del `CENSO`** (`CENSO_VERSION` `'2026-11-06'`), las dos con `prefKey()`:
  `fonoteca_nube_url_v1` (preferencia, entra, «la tuya gana») y `fonoteca_nube_token_v1` (clase 5, no entra:
  `contieneSecreto` busca su valor sin que se haya tocado esa función). Ninguna otra escritura local.
- **`logout()`** borra además `fonoteca_nube_token_v1` (la de `prefKey()` y la pelada): seis claves. La dirección queda, y el
  token de OTRA cuenta del navegador también. Lo vigila `tests/reset-login.test.mjs`.
- El token propio vale solo con el uid de ahora (`fonoteca_last_user_id` al abrir el modal, `getCurrentUserId()` memoizado
  antes de cada petición); si no, se borra. Un 401 del Worker, igual.
- Los errores, sin silencio: «No se ha podido hablar con tu Worker.» (red, 500, 200 que no es JSON) con el crudo a
  `console.warn('[nube] …')`; 403, «… (PERMITIDOS).»; 401, «… ha caducado: vuelve a conectar.»; 413, lo que pesa. Nunca
  «guardada» sin un 200 con JSON. La fecha del último `PUT` se recuerda EN MEMORIA: si la lista no la trae, «La que acabas de
  guardar (…) todavía no aparece: puede tardar un minuto.».
- ⚠️ En `.modal-nube`, el «Cerrar» del `alertModal` va con el aspecto del secundario y el ícono con `--color-text`: el
  `.btn-primary` (blanco sobre el acento) no llega a 4,5:1 en Ámbar ni en Aguamarina, y el acento sobre su tinte tampoco en
  Violeta. La regla general NO se tocó.

**Costos**: abrir el Dashboard, igual que antes (y abrir el modal, 0, con o sin dirección guardada: `render()` no llama a
nada de `api/nube.js`). «Conectar» = 1 `POST` al Worker + 1 `GET /v1/me` del Worker a Spotify (cuenta en la cuota de la
app). «Guardar» = 1 `PUT`. «Ver copias» y «Bajar» = 1 `GET` cada uno. **0 a Spotify desde el navegador** (con el Dashboard
abierto, `getCurrentUserId()` ya está memoizado). El navegador además hace el preflight `OPTIONS` de cada una (lo cachea
600 s según `Max-Age`; cuánto lo cachea Chrome de verdad, no medido).

**La CPU, medida en Cloudflare** (tanda 155, 2026-12-23): este mismo `worker/index.js` en un Worker y un almacén de prueba, ya
borrados, con gzip de bytes al azar; `PUT` en serie y la CPU del `cpuTime` de `wrangler tail`:

| tamaño comprimido | `PUT` | fallos | tiempo mediana / máx | CPU mediana / máx | pasaron de 10 ms |
|---|---|---|---|---|---|
| 1,3 MB (la copia SEMBRADA del tamaño de la de Ian) | 20 | 0 | 2,92 / 7,68 s | 3,5 / 6 ms | 0 |
| 5 MB | 20 | 0 | 5,73 / 9,03 s | 8 / 23 ms | 8 |
| 10 MB | 5 | 0 | 6,96 / 7,94 s | 8 / 15 ms | 1 |
| 23,5 MB | 3 | 0 | 9,73 / 10,09 s | 19 / 19 ms | 3 |

- Con 0 fallos en 20, la tasa de ese tamaño puede ser hasta 3/20 (la regla del tres). ⚠️ Desde 5 MB hay peticiones que pasan de los
  10 ms del plan gratis y Cloudflare las toleró: no hay garantía de que lo haga siempre. No se comprobó el plan de la cuenta.
- **Bajar la recién guardada**: 200 en el primer `GET` y el mismo `sha256`, una vez por tamaño y desde la misma compu que la escribió (el
  404 de KV no apareció; desde otro lugar, no medido). **La lista** la trajo a los 10,7-32,0 s (una vez por tamaño, mirando cada 5 s).
- `wrangler` 4.86.0 (el actual pide Node 22) acepta la `compatibility_date` del ejemplo.

**No medido**: el peso comprimido de la copia real de Ian; la CPU de los `GET` que bajan una copia; si los logs de la plataforma guardan
las cabeceras de la petición.

Guardas: `tests/nube-worker.test.mjs` (el Worker REAL en Node con el KV y Spotify doblados), `tests/nube-cliente.test.mjs`
(los módulos REALES con `fetch` doblado), `tests/reset-login.test.mjs` y el banco `tests/banco/nube.html` (en `prepush`: la
app ENTERA contra el Worker REAL corriendo dentro del banco, con el preflight y el CORS como el navegador; el dev-server
monta `/worker/` —solo los `.js`—; con `BASE_SRC=<src viejo>`, `correr-banco.mjs` levanta un segundo origen y la puerta A
cuenta las dos versiones en la misma corrida). La siembra del banco `copia-completa` vive desde la 123 en
`tests/banco/copia-completa-datos.mjs`, que reusan los dos.
