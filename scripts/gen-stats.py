#!/usr/bin/env python3
"""
Genera JSONs agregados a partir del Extended Streaming History de Spotify.

Salidas:
- src/data/history-stats.json    Wrapped + Dashboard: totales, por año, heatmap, timeline mensual, all-time tops
- src/data/history-track-plays.json  Índice track_uri -> {p:plays, ms:ms_totales} para cruces con likes
- src/data/history-skip-stats.json   Índice track_id -> [ok, skip, fwd_ms, close_ms, gid, completas, saltos] para "Skips crónicos" y «Las que menos te saltas»
  · ok = plays con reason_end == 'trackdone'
  · skip = plays con reason_end == 'fwdbtn' y ms_played >= SKIP_MIN_MS (skip consciente)
  · fwd_ms = los ms_played de cada uno de esos skips (crudo, sin veredicto)
  · close_ms = los ms_played de los cierres "completos" (COMPLETE_CLOSES)
  · gid = id de grupo: los ids de Spotify del MISMO tema comparten gid
  · completas, saltos (v5, tanda 90) = desde CORTE_SKIPPED, las `trackdone` que no son
    salto y los saltos (la definición única de v=291). Los usa `#menos-salteas`.
- src/data/history-days-local.json   Minutos por día en hora de Mar del Plata (v=358), solo para `#lluvia`:
  todo lo demás sigue en UTC. Ver `armar_dias_local()`.

  v2 — el pipeline ya NO decide qué es un skip: emite el dato crudo y el
  veredicto se calcula en features/skips.js, que es el único lado que tiene el
  `duration_ms` de la pista (viene de los likes) y por lo tanto puede saber QUÉ
  PORCENTAJE de la canción se escuchó antes del next. Sin eso, bajarse a los 6
  segundos y bajarse en el minuto 8 contaban exactamente igual.

Filtros:
- Se descartan plays con ms_played < 30000 para todos los agregados MENOS skip% (que usa total)
- Se descartan podcasts/audiobooks (no spotify_track_uri)
- Dedupe por (ts, uri, ms_played) — los archivos _N son partes descargadas en distintos períodos y se superponen
"""

import json
import glob
import os
import re
import sys
import unicodedata
from collections import defaultdict, Counter
from datetime import datetime, date, timedelta

# ⚠️ Rutas RELATIVAS al propio script, no absolutas. Hasta v=271 estas cuatro
# eran absolutas al home del autor, y este repo es PÚBLICO: no es un secreto,
# pero publica el nombre de usuario y el árbol de carpetas, que es exactamente
# el tipo de dato que la regla de julio vino a evitar. `_RAIZ` sale
# de `__file__`, así que el script funciona desde cualquier directorio y para
# cualquiera que clone el repo. Las dos variables de entorno son un escape para
# correrlo contra otra copia (medir un cambio sin tocar `src/data`, que es lo
# que pide el método del contrato) y su valor por defecto es el relativo.
_RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_DATA_DIR = os.path.join(_RAIZ, "src", "data")

HISTORY_DIR = os.environ.get("FONOTECA_HISTORY_DIR") or os.path.join(
    _RAIZ, "my_spotify_data", "Spotify Extended Streaming History")
OUT_DIR = os.environ.get("FONOTECA_OUT_DIR") or _DATA_DIR
# ⚠️ Las dos ENTRADAS van a `_DATA_DIR`, NO a `OUT_DIR`: si no, overridear
# `FONOTECA_OUT_DIR` para escribir en otro lado haría que el script buscara las
# tapas ahí y las perdiera en silencio. Se LEEN del repo siempre.
OLD_IMG_JSON = os.path.join(_DATA_DIR, "listening-history.json")
# Tapas horneadas DESPUÉS, por scripts/bake-covers.py, para los álbumes que
# entraron con un export posterior al horneado del 2026-07-25. Es un complemento:
# `listening-history.json` no se toca nunca y siempre gana. Ver PENDIENTES.md
# ítem 1 (el horneador original no existe) e ítem 11.
EXTRA_IMG_JSON = os.path.join(_DATA_DIR, "covers-extra.json")
# T158: la lista PRIVADA de artistas excluidos. Vive en el repo privado, al lado de este, y
# acá no se copia ni se imprime ningún nombre. Ver `cargar_excluidos()`.
EXCLUIDOS_JSON = os.environ.get("FONOTECA_EXCLUIDOS") or os.path.join(
    os.path.dirname(_RAIZ), "fonoteca-migracion", "excluidos", "artistas.json")
SIN_EXCLUIDOS = "ninguno"  # el valor de FONOTECA_EXCLUIDOS que hornea el export entero

MIN_MS = 30000  # trigger warning: ignoramos plays de menos de 30s
SKIP_MIN_MS = 5000  # skip "consciente": si le dio next después de 5s+ es deliberado
# v2: baja de 3 a 1. Con el agrupado de ids (gid) las plays de un tema se suman
# entre TODAS sus versiones, así que un id con 2 plays ya no es ruido: es parte
# del total de su tema. Dejándolo en 3, esas plays se perdían y el agrupado
# quedaba incompleto — "Don't Wanna Fall In Love" tiene 3 ids de 4, 9 y 2 plays.
SKIP_STATS_MIN_PLAYS = 1

# Cierres "completos": la pista se cortó porque saliste, cerraste sesión o se
# cayó la app, NO porque le dieras next. Si a esa altura ya habías escuchado
# casi todo el tema, es una escucha completa y no debería quedar sin contar.
# Desde cuándo el export anota `skipped` (antes trae `false` en todas las filas: no se
# puede contar un salto). Tiene que ser el `PRIMER_SKIPPED_TRUE` de
# `src/js/util/corte-saltos.js` a las 00:00 UTC; lo vigila tests/menos-salteas.test.mjs.
CORTE_SKIPPED = "2022-10-15T00:00:00Z"

COMPLETE_CLOSES = {
    "endplay",
    "logout",
    "unexpected-exit",
    "unexpected-exit-while-paused",
    "backbtn",
}
# ⚠️ Estos números son el campo `version` que se escribe DENTRO de cada JSON
# (describen el formato del archivo). NO son los de `src/js/history-keys.js`,
# que tienen los mismos nombres pero arman la clave de IndexedDB y el `?v=` de
# la URL del JSON: son contadores distintos e independientes. Al 2026-09-23 van
# desfasados en uno en STATS (acá 3, JS 4) y en LISTENED (acá 2, JS 3): v=204
# (a94e43a) subió solo los del JS, para forzar el refetch de las tapas nuevas.
# Ningún código de `src/js` lee el `version` de stats ni el de listened (el
# único lector de `.version` es el de skips, en `history-data.js`).
STATS_VERSION = 5            # v5: la basura funcional sale también del DIVISOR de skip_pct (por año y en el total), y years[] y totals ganan plays_junk (v=295). v4: years[].skip_pct pasa a la definición de totals.skip_pct, y years[] gana plays_raw y skips (v=291). v3: years[].days
TRACK_PLAYS_VERSION = 5      # v5: cada entrada de `albums` lleva además el DÍA de la primera play válida (ficha de álbum: «primera vez»). v4: cada entrada de `albums` lleva plays y ms además de name/artist (la ficha de álbum decía "0 plays"). v3: agregó `albums`. v2: incluía entries "partial" para tracks solo con plays <30s
SKIP_STATS_VERSION = 5      # v5 (tanda 90, `#menos-salteas`): `tracks[id]` suma dos enteros al final (append: los cinco de antes no se mueven), [5] = completas y [6] = saltos, los dos desde CORTE_SKIPPED. v4: igual que v3, pero el `gid` se recalculó con la cola de versión tras el guion (v=271)
LISTENED_VERSION = 2         # bump: excluye "Sonido Para Sacar Agua Del Movil"
TRACK_DETAIL_VERSION = 1     # ficha de canción: plays por mes + primera/última + récords del track
RECORDS_VERSION = 3          # v3: seis récords nuevos (día con más artistas, tema en más años, artista con más días, abandonado, crecimiento, racha de artista). v2: excluye todas las variantes del sonido saca-agua
ARTIST_TRACKS_VERSION = 4    # v4 (tanda 159): `totals` suma [8] = 24 enteros, las plays válidas por hora UTC (None con menos de HORAS_MIN_PLAYS), y arriba va `horas`, lo mismo de todo el historial. La hora argentina la pone el navegador (`util/hora-local.js`). v3 (v=308, `#puertas`): `totals` suma dos campos al final (append): [6] = [nombre, trackId] del TEMA DE ENTRADA (la primera play válida, la misma que fija [5]; a igualdad de `ts`, el menor trackId) y [7] = el día de la primera play válida de un tema DISTINTO (otro `song_key`), o None. v2: `totals` lleva un 6º campo con el DÍA de la primera play válida del artista (ficha de artista: «primera vez»). v=126: top de tracks por artista desde el historial COMPLETO (ficha de artista)
ARTIST_TRACKS_TOP_N = 6      # la ficha muestra 5; guardamos 6 de colchón
HORAS_MIN_PLAYS = 20         # con menos plays válidas, el horario de un artista es ruido: va None (espejo en history-processor.js)
DETAIL_MIN_PLAYS = 5         # solo tracks con >=N plays válidas entran al detalle (controla peso)
MILESTONE_TARGETS = {1, 10000, 25000, 50000, 75000, 100000, 125000, 150000, 175000, 200000, 250000, 300000}
TOP_N_YEAR = 40       # top X por año
TOP_N_ALLTIME = 60    # top X global
KEEP_TRACK_IF_MS = 60000  # solo indexamos tracks con >=60s totales (reduce peso del JSON)

# Tracks a excluir de todos los agregados (funcionales de despertador/notificación
# que aparecen inflados por reproducciones automáticas y no representan música escuchada).
# Match case-insensitive por subcadena en el nombre del track.
# v=126: ampliado de 3 substrings a artistas + substrings. Debe quedar
# sincronizado con src/js/util/junk.js (mismo ruleset, mismas normalizaciones).
# Verificado contra el historial real de Ian: 63 entradas / 205 plays filtradas,
# sin falsos positivos sobre música de verdad.

# Artistas que solo publican sonidos funcionales — se van enteros.
EXCLUDED_ARTISTS = {
    "nbeats",                          # sonidos saca-agua, alarmas, repelente de mosquitos
    "miracle tones",                   # catálogo entero de "432 Hz ..."
    "para dormir",                     # "Sonido de Lluvia en la Ventana - Parte NN"
    "lluvia del bosque",
    "24h rain sounds",
    "naturaleza sonidos",
    "sonidos de truenos y lluvia",
    "estudio de sonidos de lluvia",
    "calmwaves",
    "musica instrumental para dormir",
}

# Substrings sobre el nombre del track normalizado (minúsculas, sin tildes).
# Deliberadamente estrechos: "white noise" y "pink noise" a secas se probaron y
# pisaban canciones reales (Brent Faiyaz, Ella Vos, young friend), así que no están.
EXCLUDED_TRACK_SUBSTRINGS = [
    "sonido para",                 # sacar agua / eliminar agua / enfriar el teléfono
    "sonidos para",
    "sonido de lluvia",
    "sonidos de lluvia",
    "sonidos de naturaleza",
    "lluvia de fondo para dormir",
    "fix my speakers",
    "water eject",
    "eject water",
    "remove water from",
    "som para remover agua",
    "ruido fuerte para molestar",
    "ruido blanco",
    "frecuencia de repelente",
    "frecuencias de repelente",
    "rain sounds",
    "rain soundscape",
    "432 hz",
    "432hz",
    "528 hz",
    "528hz",
    "theta waves",
    "binaural beat",
    "tono de prueba",
    "test tone",
]


def _norm_junk(s):
    """Minúsculas sin tildes, para que 'Teléfono' y 'Telefono' caigan igual."""
    s = unicodedata.normalize("NFD", (s or "").lower())
    return "".join(c for c in s if unicodedata.category(c) != "Mn")


def is_junk_track(track, artist):
    """¿Esta entrada es un sonido funcional en vez de música?"""
    if artist and _norm_junk(artist) in EXCLUDED_ARTISTS:
        return True
    t = _norm_junk(track)
    return bool(t) and any(sub in t for sub in EXCLUDED_TRACK_SUBSTRINGS)

# ---------------------------------------------------------------------------
# Identidad de tema (gid) — PORT EXACTO de src/js/util/song-identity.js.
# Los dos tienen que dar la misma clave para el mismo (nombre, artista) o el
# import BYOH agruparía distinto que el historial horneado. Si tocás uno,
# tocá el otro.
#
# El mismo tema vive en varios ids de Spotify (el single, el del álbum, el
# remaster, el remix, el que tiene un invitado). El cruce de "Skips crónicos"
# es por id, así que los trackdone se acumulaban en un id y los skips en otro.
# ---------------------------------------------------------------------------

# ⚠️ La rama `from…` faltaba acá y SÍ está en el JS desde v=185 («Honest - From
# The Amazing Spider-Man 2 Soundtrack»): eran 37 discrepancias JS/Python que el
# corte de feat sin `\b` tapaba —«Lift Me Up - From Black Panther…» se cortaba
# en «li» de los dos lados, igual de mal pero igual—. Al arreglar el corte
# quedaron a la vista. Espejo exacto de EDITION_TAIL en track-match.js.
EDITION_TAIL_RE = re.compile(
    r"\s*[-–—]\s*((remaster(ed)?|\d{4} remaster(ed)?|remaster(ed)? \d{4}|"
    r"single version|album version|radio edit|mono|stereo|live|bonus track|"
    r"deluxe|extended|original mix)\b.*|from\b.*)$", re.I)
# Corte de la atribución de invitados, con límite de palabra (v=270).
# ESPEJO EXACTO de normText() en src/js/util/track-match.js: los tres regex,
# en este orden. Si tocás uno, tocá el otro, o el gid horneado agrupa distinto
# que BYOH en el navegador.
# Ojo: el \b va ANTES del punto opcional. `\b(feat\.?)\b` no matchea «feat.».
# Y `with` solo se corta como atribución: entre paréntesis (que va PRIMERO,
# porque si no FEAT_RE se come el «)» de «(with Halsey feat. Travis Barker)»)
# o detrás de « - ». Nunca como palabra suelta: «With You» es un título.
CON_ENTRE_PARENTESIS_RE = re.compile(r"\s*[([]\s*with\b\s+[^)\]]*[)\]]?", re.I)
FEAT_RE = re.compile(r"\s*\b(?:feat|ft|featuring)\b\.?\s+.*$", re.I)
CON_TRAS_GUION_RE = re.compile(r"\s*[-\u2013\u2014]\s+with\b\s+.*$", re.I)
PARENS_RE = re.compile(r"\(.*?\)|\[.*?\]")
# Decisión de Ian (2026-08-16): un remix ES el mismo tema. Sin esto, "A Different
# Way - DEVAULT Remix" (ok=20, skip=4) y "A Different Way (with Lauv)" (ok=1,
# skip=6) quedan en grupos distintos y el segundo sigue apareciendo al 86 %.
# ⚠️ El guion es lo ÚNICO que separa una cola de versión de un título que usa la
# misma palabra: «The One with the Piano» y «The One With The Wurlitzer»
# (American Football) son temas DISTINTOS, no llevan guion y esta regex no los
# ve. v=271 suma siete colas que el paso 4 destapó al dejar de cortar en «with»
# («- Sped Up», «- Piano», «- reimagined», «- Raw Rhymes», «- Refix»,
# «- Music From …»): 47.926 → 47.862 grupos, 59 fusiones y 0 particiones.
# `raw rhymes` y `music from` van como FRASE a propósito — las palabras sueltas
# «rhymes» y «from» son más anchas de lo que se pidió.
REMIX_TAIL_RE = re.compile(
    r"\s*[-–—]\s*.*\b(remix|version|edit|mix|rework|flip|bootleg|"
    r"instrumental|acoustic|sped|slowed|piano|reimagined|refix|"
    r"raw rhymes|music from)\b.*$", re.I)


def _strip_diacritics(s):
    return "".join(c for c in unicodedata.normalize("NFD", s)
                   if unicodedata.category(c) != "Mn")


def norm_text(s):
    """Espejo de normText() de src/js/util/track-match.js."""
    out = _strip_diacritics(str(s or "").lower())
    out = CON_ENTRE_PARENTESIS_RE.sub(" ", out)
    out = FEAT_RE.sub(" ", out)
    out = CON_TRAS_GUION_RE.sub(" ", out)
    out = EDITION_TAIL_RE.sub("", out)
    out = PARENS_RE.sub(" ", out)
    out = re.sub(r"[^a-z0-9 ]", " ", out)
    return re.sub(r"\s+", " ", out).strip()


def song_key(name, artist):
    """Espejo de songKey() de src/js/util/song-identity.js."""
    flat = _strip_diacritics(str(name or "").lower())
    return norm_text(REMIX_TAIL_RE.sub("", flat)) + "||" + norm_text(artist)


# Regla mix A+C para detectar "álbum escuchado" desde el historial:
# el álbum cuenta cuando en un mismo día tuvo >=MIN_TRACKS_SAMEDAY tracks distintos
# O >=MIN_MIN_SAMEDAY minutos acumulados (lo que se cumpla primero).
MIN_TRACKS_SAMEDAY = 4
MIN_MIN_SAMEDAY = 25

# Récords v3 -----------------------------------------------------------------
# Corte de sesión de la racha de un artista (#18). Sin él, la racha "sin
# intercalar otro artista" sobrevive a que te vayas a dormir: la ganadora sin
# corte eran 69 plays de Taylor Swift repartidas en 59,6 horas y tres días
# distintos, que no es una racha de escucha sino una coincidencia de que no
# hubo nada más en medio. Con 3 h el récord pasa a ser una sesión real.
RUN_GAP_S = 3 * 3600
# Base mínima para el crecimiento año a año (#16). Sin ella el récord se lo
# lleva siempre alguien que pasó de 0, y eso es un DESCUBRIMIENTO — que el
# Wrapped ya muestra como tal, año por año. Con base >= 60 min el récord mide
# lo que dice medir: que alguien que ya escuchabas pasó a escucharse mucho más.
GROWTH_MIN_BASE = 60

# ---------------------------------------------------------------------------
# 1. Cargar y dedupear
# ---------------------------------------------------------------------------

# ⚠️ LA GUARDA DE LOS CEROS (tanda 41). Hasta acá, correr este script sin el
# export —la carpeta no está, está vacía, o apunta a otro lado— no fallaba: el
# `glob` de `load_all()` devuelve una lista vacía SIN error, `build_stats()` arma
# todo en cero, y `main()` abría los siete JSON en modo "w" y los pisaba con
# ceros, imprimía siete «OK →» y salía con código 0. Visto en vivo el 2026-08-06.
# `scripts/verificar-rehorneado.py` lo detecta DESPUÉS, si alguien se acuerda de
# correrlo; estas tres comprobaciones viven acá adentro y corren ANTES de
# cualquier `open(…, "w")`. Las tres salen con código 2 y sin escribir nada.
#
# Es un PISO y no un número exacto, a propósito: el export extendido trae la
# vida entera de la cuenta y solo crece, así que el próximo puede venir con 19
# archivos de audio o con más, nunca con menos. Un `== 19` rompería el próximo
# export; un `>= 19` solo rompe cuando faltan archivos. El mismo motivo vale
# para la tercera comprobación (menos reproducciones que las ya horneadas).
MIN_ARCHIVOS_AUDIO = 19


def abortar_sin_escribir(mensaje):
    print(f"✗ gen-stats.py: {mensaje}", file=sys.stderr)
    print("  NO se escribió ningún archivo: los JSON de salida quedan como estaban.", file=sys.stderr)
    sys.exit(2)


def plays_ya_horneadas():
    """`totals.plays_raw` del history-stats.json del REPO (no de OUT_DIR), o None.

    Como las tapas, la referencia se lee siempre de `_DATA_DIR`. Si no está o no
    se puede leer (un repo recién clonado, sin datos) no hay contra qué comparar:
    se avisa y se sigue.
    """
    ruta = os.path.join(_DATA_DIR, "history-stats.json")
    try:
        with open(ruta) as fh:
            n = json.load(fh)["totals"]["plays_raw"]
        if isinstance(n, bool) or not isinstance(n, int):
            raise ValueError(f"totals.plays_raw no es un entero: {n!r}")
        return n
    except Exception as e:
        print(f"⚠ gen-stats.py: no pude leer las reproducciones ya horneadas de {ruta} "
              f"({type(e).__name__}: {e}); se saltea esa comprobación.", file=sys.stderr)
        return None


def load_all():
    files = sorted(glob.glob(os.path.join(HISTORY_DIR, "Streaming_History_Audio_*.json")))
    # Guarda 1: que estén los archivos. Una carpeta que no existe cae acá también
    # (el `glob` da cero).
    if len(files) < MIN_ARCHIVOS_AUDIO:
        abortar_sin_escribir(
            f"hay {len(files)} archivo(s) Streaming_History_Audio_*.json en «{HISTORY_DIR}» "
            f"y hacen falta al menos {MIN_ARCHIVOS_AUDIO}"
            + ("" if os.path.isdir(HISTORY_DIR) else " (la carpeta no existe)") + ".")
    seen = set()
    out = []
    for f in files:
        with open(f) as fh:
            data = json.load(fh)
        for r in data:
            uri = r.get("spotify_track_uri")
            if not uri:
                continue  # podcasts/audiobooks/plays sin uri
            key = (r["ts"], uri, r.get("ms_played", 0))
            if key in seen:
                continue
            seen.add(key)
            out.append(r)
    return out

# ---------------------------------------------------------------------------
# 1b. Los artistas excluidos (tanda 158)
# ---------------------------------------------------------------------------
#
# Las reproducciones de una lista privada de artistas, ANTERIORES a una fecha, no entran a
# ningún agregado. Lo de esa fecha en adelante queda, aunque el artista esté en la lista.
# 🔴 Sin la lista no se hornea: el próximo export las trae otra vez, y sin este corte
# volverían sin avisar. 🔴 Ningún mensaje dice un nombre: cantidades y posiciones (desde 1).
# La regla vive acá y en ningún otro lado; `scripts/excluidos.py` la importa.


def cargar_excluidos(ruta=None):
    """{"artistas": [...], "antes_de": "…Z"}, o None si se pidió no filtrar. Aborta si no se puede leer."""
    ruta = ruta or EXCLUIDOS_JSON
    if ruta == SIN_EXCLUIDOS:
        print(f"⚠ gen-stats.py: FONOTECA_EXCLUIDOS={SIN_EXCLUIDOS}: no se filtra a ningún artista.", file=sys.stderr)
        return None
    try:
        with open(ruta, encoding="utf-8") as fh:
            crudo = json.load(fh)
    except (OSError, ValueError) as e:
        abortar_sin_escribir(f"no pude leer la lista de artistas excluidos «{ruta}» ({type(e).__name__}).")
    problema = None
    if not isinstance(crudo, dict) or crudo.get("version") != 1:
        problema = "no es un objeto con version 1"
    else:
        artistas, antes_de = crudo.get("artistas"), crudo.get("antes_de")
        try:
            parse_ts(antes_de)
        except (TypeError, ValueError):
            problema = "`antes_de` no es una fecha AAAA-MM-DDTHH:MM:SSZ"
        if not isinstance(artistas, list) or not artistas:
            problema = "`artistas` no es una lista con algo adentro"
        elif not all(isinstance(a, str) and a.strip() for a in artistas):
            problema = "`artistas` tiene una entrada que no es un nombre"
        elif len(set(artistas)) != len(artistas):
            problema = "`artistas` tiene nombres repetidos"
    if problema:
        abortar_sin_escribir(f"la lista de artistas excluidos «{ruta}» está mal formada: {problema}.")
    return {"artistas": artistas, "antes_de": antes_de}


def separar_excluidas(filas, excluidos):
    """(las que quedan, las excluidas), en su orden. Igualdad exacta del artista Y `ts` anterior al corte.

    Los `ts` del export y `antes_de` tienen el mismo formato fijo: comparar el texto es comparar la fecha.
    """
    artistas, antes_de = set(excluidos["artistas"]), excluidos["antes_de"]
    quedan, fuera = [], []
    for r in filas:
        es = r.get("master_metadata_album_artist_name") in artistas and r["ts"] < antes_de
        (fuera if es else quedan).append(r)
    return quedan, fuera


def exigir_que_aparezcan(fuera, excluidos):
    """Aborta si un nombre de la lista no sacó nada: Spotify pudo renombrarlo y se estaría colando."""
    vistos = {r["master_metadata_album_artist_name"] for r in fuera}
    ausentes = [i for i, a in enumerate(excluidos["artistas"], 1) if a not in vistos]
    if ausentes:
        abortar_sin_escribir(
            f"{len(ausentes)} nombre(s) de la lista de excluidos no aparecen ni una vez antes de "
            f"{excluidos['antes_de']}. Posiciones en la lista (desde 1): {', '.join(map(str, ausentes))}.")


# ---------------------------------------------------------------------------
# 2. Índice de tapas horneadas (reciclamos el JSON viejo)
# ---------------------------------------------------------------------------

def load_album_images():
    idx = {}
    try:
        with open(OLD_IMG_JSON) as fh:
            payload = json.load(fh)
        for a in payload.get("albums", []):
            img = a.get("img")
            if not img:
                continue
            # múltiples claves para maximizar el match
            keys = [
                (a.get("a", "").lower(), a.get("ar", "").lower()),
            ]
            uri = a.get("u")
            if uri:
                keys.append(("uri", uri))
            for k in keys:
                idx[k] = img
    except Exception as e:
        print("no pude cargar tapas viejas:", e)

    # Complemento de bake-covers.py: entra SOLO donde la clave no existía.
    # El `if k in idx: continue` no es una optimización, es el guarda: lo
    # horneado el 25/07 incluye correcciones hechas a mano sobre el dato
    # («Birds In The Trap Sing McKnight», v=151) que no están en ningún script
    # y que un merge que pise las pisaría en silencio.
    sumadas = 0
    try:
        with open(EXTRA_IMG_JSON) as fh:
            extra = json.load(fh).get("covers", {})
        for clave, img in extra.items():
            if not img or "||" not in clave:
                continue
            nombre, _, artista = clave.partition("||")
            k = (nombre, artista)
            if k in idx:
                continue  # ⛔ nunca pisar una tapa horneada
            idx[k] = img
            sumadas += 1
        print(f"  tapas extra (covers-extra.json): {sumadas:,} de {len(extra):,}")
    except FileNotFoundError:
        pass  # todavía no se corrió bake-covers.py
    except Exception as e:
        print("no pude cargar covers-extra.json:", e)

    return idx

# ---------------------------------------------------------------------------
# 3. Agregados
# ---------------------------------------------------------------------------

def parse_ts(ts):
    # "2018-08-15T01:23:39Z"
    return datetime.strptime(ts, "%Y-%m-%dT%H:%M:%SZ")

def album_key(name, artist):
    return f"{(name or '').lower()}||{(artist or '').lower()}"

def track_key(name, artist):
    return f"{(name or '').lower()}||{(artist or '').lower()}"

# El día en hora de Mar del Plata (v=358, tanda 117), SOLO para `history-days-local.json`.
# Hora fija: Argentina no tiene horario de verano desde 2009, y el JSON de la lluvia dice lo
# mismo (`utc_offset_seconds`). 🔴 Todo lo demás de este archivo sigue en UTC.
DAYS_LOCAL_VERSION = 1
ZONA_LOCAL = "America/Argentina/Buenos_Aires"
UTC_OFFSET_LOCAL_SECONDS = -10800


def armar_dias_local(ms_por_dia, generated_at):
    """El payload de `history-days-local.json`, de {día local: ms} (lo acumula `build_stats`).

    `min` es contiguo, un valor por día, desde el de la primera reproducción válida hasta el
    de la última, con un decimal, como `years[].days`. Un 0 es un día sin ninguna reproducción
    válida, no un día sin dato.
    """
    serie = []
    desde = None
    if ms_por_dia:
        dias = sorted(ms_por_dia)
        desde = dias[0]
        d = date.fromisoformat(dias[0])
        hasta = date.fromisoformat(dias[-1])
        while d <= hasta:
            serie.append(round(ms_por_dia.get(d.isoformat(), 0) / 60000, 1))
            d += timedelta(days=1)
    return {
        "version": DAYS_LOCAL_VERSION,
        "zona_horaria": ZONA_LOCAL,
        "utc_offset_seconds": UTC_OFFSET_LOCAL_SECONDS,
        "generated_at": generated_at,
        "from": desde,
        "min": serie,
    }


def entrada_y_segundo(entrada, temas_dia, artist):
    """[6] y [7] de `totals` (v3): `[nombre, trackId]` del tema de entrada y el día
    de la primera play válida de un tema con OTRO `song_key`, o None. Espejo de
    `entradaYSegundo()` de src/js/history-processor.js."""
    if not entrada:
        return [None, None]
    sk_entrada = song_key(entrada[1], artist)
    otros = [d for sk, d in (temas_dia or {}).items() if sk != sk_entrada]
    return [[entrada[1], entrada[2]], min(otros) if otros else None]


def build_stats(plays, img_idx, dias_local=None):
    # `dias_local` (v=358): un dict opcional donde se deja, en "local", {día de Mar del Plata: ms}
    # y, en "utc", los `yb["days"]` de todos los años. Es un parámetro y no un noveno valor de
    # retorno porque `main()` desempaqueta ocho y los tests leen `[-1]` y `[4]`: lo que devuelve
    # esta función no cambia.
    #
    # Orden cronológico ascendente para que "primer año", "descubrimiento" y
    # "primer día que cumple umbral" salgan correctos.
    ms_dia_local = {}
    plays = sorted(plays, key=lambda r: r.get("ts", ""))
    # totales
    total_plays = len(plays)
    total_valid_ms = 0
    total_skipped = 0
    # Lo mismo que los dos de arriba, partido por año (v=291). UNA sola definición de
    # salto para todo el pipeline: la de `totals.skip_pct`. Hasta v=290 `years[].skip_pct`
    # era otra cuenta con el mismo nombre —contaba `fwdbtn || skipped` DESPUÉS del corte de
    # 30 s y dividía por `plays + skipped`, sumando los saltos dos veces— y daba 34,7 en
    # 2023, donde con esta definición hay 74,9. Van en contadores aparte y NO en el cubo
    # del año (`years[y]`): el cubo nace con la primera play válida, y contar crudas ahí
    # crearía un año con solo reproducciones cortas.
    year_raw = Counter()      # año -> reproducciones crudas (el mismo criterio que total_plays)
    year_skips = Counter()    # año -> saltos (el mismo sitio y la misma condición que total_skipped)
    # v=295: la basura funcional, contada en el MISMO sitio en que se saltea. Hasta v=294 esas
    # reproducciones sumaban en el divisor de `skip_pct` (van dentro de `total_plays` y de
    # `year_raw`) y nunca en el numerador (los saltos se cuentan después del `continue`).
    # `plays_raw` NO cambia —sigue siendo «las crudas», que se muestran en pantalla y que suman
    # los días de `#calendario`—: lo que cambia es que el divisor les resta estas.
    total_junk = 0
    year_junk = Counter()     # año -> reproducciones de basura funcional
    active_days_all = set()

    # global sums
    artist_ms = Counter()
    artist_plays = Counter()
    album_ms = Counter()
    album_plays = Counter()
    album_meta = {}   # album_key -> {name, artist, img}
    track_ms = Counter()
    track_plays_count = Counter()
    track_meta = {}   # track_key -> {name, artist, uri, img}

    # first play by artist (para descubrimientos)
    artist_first_year = {}
    # Primera play VÁLIDA (>=30s) por artista y por álbum, como día de calendario
    # ("YYYY-MM-DD"). El año suelto no alcanzaba para la ficha, que muestra la
    # fecha entera. `plays` viene ordenado asc, así que la primera vez que se ve
    # la clave es la de verdad.
    artist_first_day = {}
    album_first_day = {}
    # v3 (tanda 56, `#puertas`): el TEMA DE ENTRADA de cada artista, (ts, nombre,
    # trackId) de la MISMA play que fija `artist_first_day` (se llenan juntos: no
    # puede haber dos definiciones de «primera»). Si dos plays válidas del mismo
    # artista tienen el mismo `ts`, gana el menor trackId (orden de cadena): el
    # orden de llegada depende del orden de los archivos y del sort, y un dato
    # nuevo no se deja al azar. ⚠️ ESPEJO de `artistEntrada` en
    # src/js/history-processor.js: si tocás una, tocá la otra.
    artist_entrada = {}
    # artista -> {song_key: primer día}, en orden de aparición. Sale el [7]: el
    # día del primer tema DISTINTO del de entrada. «Distinto» es otro `song_key`,
    # no otro id: un remaster o la versión del álbum del mismo single NO es un
    # segundo tema.
    artist_temas_dia = defaultdict(dict)

    # por año
    years = defaultdict(lambda: {
        "artist_ms": Counter(),
        "artist_plays": Counter(),
        "album_ms": Counter(),
        "album_plays": Counter(),
        "track_ms": Counter(),
        "track_plays": Counter(),
        "months_ms": Counter(),   # 1..12
        "days": {},              # 'YYYY-MM-DD' -> ms
        "active_days": set(),
        "plays": 0,
        "first_play": None,
        "last_play": None,
    })

    # timeline mensual (YYYY-MM)
    monthly_ms = Counter()

    # heatmap 7x24 (0=lunes)
    heatmap = [[0]*24 for _ in range(7)]
    # plays válidas por hora UTC: de cada artista y de todo el historial (T159)
    artist_horas = defaultdict(lambda: [0]*24)
    horas_todas = [0]*24

    # índice de plays por track para cruce con likes (solo plays >=30s)
    track_uri_stats = defaultdict(lambda: {"p": 0, "ms": 0})
    # tracks que solo tuvieron plays <30s (nunca completadas): útil para "quizás lo escuchaste"
    track_uri_partial = defaultdict(lambda: {"p": 0, "ms": 0})
    # Skips por track: ok = trackdone, skip = fwdbtn con >=SKIP_MIN_MS.
    # Cuenta el track_id (sin prefijo spotify:track:) para pegar directo con likes.
    # v2: además de los contadores guardamos los ms_played crudos de cada skip
    # (`fwd`) y de cada cierre completo (`close`). Son ~57k + ~43k números; el
    # veredicto lo arma skips.js, que sí tiene el duration_ms.
    # v5 (tanda 90): `completas` y `saltos` desde CORTE_SKIPPED, para `#menos-salteas`.
    track_skip_stats = defaultdict(lambda: {"ok": 0, "skip": 0, "fwd": [], "close": [], "completas": 0, "saltos": 0})
    # Solo para calcular el gid: el meta ya NO se emite (nadie lo consumía y
    # eran 9.585 entradas de peso muerto en el JSON).
    track_skip_meta = {}

    # Ficha de canción: detalle por uri (plays por mes, primera/última, días, pico diario)
    track_uri_monthly = defaultdict(Counter)   # uri -> {"YYYY-MM": plays}
    track_uri_first = {}
    track_uri_last = {}
    track_uri_daycount = defaultdict(Counter)  # uri -> {day: plays}
    # Récords: acumuladores por día/semana
    day_ms_global = Counter()
    day_plays = Counter()
    day_artist_ms = defaultdict(Counter)       # day -> Counter(artista -> ms)
    day_track_plays = defaultdict(Counter)     # day -> Counter(tk -> plays)
    week_track_plays = Counter()               # (tk, lunes de la semana) -> plays
    tk_days = defaultdict(set)                 # tk -> set de días en que sonó
    # Récords v3.
    artist_days = defaultdict(set)             # artista -> días distintos en que sonó (#14)
    song_years = defaultdict(set)              # song_key -> años distintos en que sonó (#10)
    song_meta = {}                             # song_key -> (nombre, artista) de la primera vez
    song_plays = Counter()                     # song_key -> plays
    song_days = defaultdict(set)               # song_key -> días distintos
    artist_runs = []                           # rachas cerradas del mismo artista (#18)
    run = None                                 # la racha en curso
    milestones = []
    valid_seq = 0

    # Estado por álbum × día para detectar "escuchado" (mix A+C).
    # ak -> day (YYYY-MM-DD) -> {tracks_set, ms}
    album_day = defaultdict(lambda: defaultdict(lambda: {"tracks": set(), "ms": 0}))
    # Álbum -> primer día que cumplió el umbral (se llena una sola vez).
    listened_first = {}  # ak -> {"date": "YYYY-MM-DD", "tracks_that_day": N, "min_that_day": M}

    for r in plays:
        ts_str = r["ts"]
        try:
            dt = parse_ts(ts_str)
        except Exception:
            continue
        ms = int(r.get("ms_played") or 0)
        artist = r.get("master_metadata_album_artist_name") or ""
        album = r.get("master_metadata_album_album_name") or ""
        track = r.get("master_metadata_track_name") or ""
        uri = r.get("spotify_track_uri") or ""
        skipped = bool(r.get("skipped"))
        end_reason = r.get("reason_end") or ""

        # Las crudas del año se cuentan ANTES del filtro de basura, igual que
        # `total_plays = len(plays)`: son «las crudas» que se muestran, no el divisor.
        year_raw[dt.year] += 1

        # Filtrar basura (sonidos funcionales que inflan tops sin ser música).
        # v=295: se CUENTA acá mismo, para sacarla también del divisor de `skip_pct`.
        if is_junk_track(track, artist):
            total_junk += 1
            year_junk[dt.year] += 1
            continue

        # skip% cuenta contra el total de plays
        is_skip = skipped or (end_reason == "fwdbtn" and ms < MIN_MS)
        if is_skip:
            total_skipped += 1
            year_skips[dt.year] += 1

        # Skips por track: solo si tenemos URI. Contamos ok si terminó bien,
        # skip si el usuario le dio next después de escuchar al menos 5s
        # (menos que eso puede ser autoplay skipeado o cambio accidental).
        if uri:
            tid_only = uri.split(":")[-1]
            _s = track_skip_stats[tid_only]
            if end_reason == "trackdone":
                _s["ok"] += 1
            elif end_reason == "fwdbtn" and ms >= SKIP_MIN_MS:
                _s["skip"] += 1
                _s["fwd"].append(ms)
            if end_reason in COMPLETE_CLOSES:
                _s["close"].append(ms)
            # v5: desde el corte, un salto (la definición de arriba, `is_skip`) o una
            # completa (`trackdone` que no es salto). Lo demás no suma a nada.
            if ts_str >= CORTE_SKIPPED:
                if is_skip:
                    _s["saltos"] += 1
                elif end_reason == "trackdone":
                    _s["completas"] += 1
            if tid_only not in track_skip_meta and (track or artist):
                track_skip_meta[tid_only] = (track, artist)

        if ms < MIN_MS:
            # Trigger warning: no cuenta para stats. Igual anotamos en partial para el badge de zeroplays.
            if uri:
                track_uri_partial[uri]["p"] += 1
                track_uri_partial[uri]["ms"] += ms
            continue

        y = dt.year
        month = dt.month
        day = dt.date().isoformat()

        total_valid_ms += ms
        active_days_all.add(day)

        artist_ms[artist] += ms
        artist_plays[artist] += 1
        if artist and artist not in artist_first_year:
            artist_first_year[artist] = y
        if artist and artist not in artist_first_day:
            artist_first_day[artist] = day
        if artist:
            tid_entrada = uri.split(":")[-1]
            e = artist_entrada.get(artist)
            # `plays` viene ordenado por ts: después de la primera solo puede
            # empatar el mismo `ts`, nunca uno anterior.
            if e is None or (e[0] == ts_str and tid_entrada < e[2]):
                artist_entrada[artist] = (ts_str, track, tid_entrada)

        ak = album_key(album, artist)
        album_ms[ak] += ms
        album_plays[ak] += 1
        if ak not in album_first_day:
            album_first_day[ak] = day
        if ak not in album_meta:
            album_meta[ak] = {
                "name": album,
                "artist": artist,
                "img": img_idx.get((album.lower(), artist.lower())),
            }

        # Mix A+C: contar tracks distintos y minutos del álbum ese día.
        if ak not in listened_first:
            state = album_day[ak][day]
            state["tracks"].add(track)  # nombre del track como identidad (evita covers/masterings distintos)
            state["ms"] += ms
            distinct = len(state["tracks"])
            minutes = state["ms"] / 60000
            if distinct >= MIN_TRACKS_SAMEDAY or minutes >= MIN_MIN_SAMEDAY:
                listened_first[ak] = {
                    "date": day,
                    "tracks_that_day": distinct,
                    "min_that_day": round(minutes, 1),
                }
                # ya no necesitamos guardar más estado por día para este álbum
                del album_day[ak]

        tk = track_key(track, artist)
        track_ms[tk] += ms
        track_plays_count[tk] += 1
        if tk not in track_meta:
            track_meta[tk] = {
                "name": track,
                "artist": artist,
                "uri": uri,
                "album": album,
            }

        yb = years[y]
        yb["artist_ms"][artist] += ms
        yb["artist_plays"][artist] += 1
        yb["album_ms"][ak] += ms
        yb["album_plays"][ak] += 1
        yb["track_ms"][tk] += ms
        yb["track_plays"][tk] += 1
        yb["months_ms"][month] += ms
        yb["days"][day] = yb["days"].get(day, 0) + ms
        # v=358: las MISMAS reproducciones que la línea de arriba, con la fecha de `ts − 3 h`.
        dia_local = (dt + timedelta(seconds=UTC_OFFSET_LOCAL_SECONDS)).date().isoformat()
        ms_dia_local[dia_local] = ms_dia_local.get(dia_local, 0) + ms
        yb["active_days"].add(day)
        yb["plays"] += 1
        if yb["first_play"] is None or ts_str < yb["first_play"]:
            yb["first_play"] = ts_str
        if yb["last_play"] is None or ts_str > yb["last_play"]:
            yb["last_play"] = ts_str

        ym = f"{y:04d}-{month:02d}"
        monthly_ms[ym] += ms

        # heatmap: lunes=0 en Python (weekday())
        heatmap[dt.weekday()][dt.hour] += ms
        artist_horas[artist][dt.hour] += 1
        horas_todas[dt.hour] += 1

        # índice por uri
        u = track_uri_stats[uri]
        u["p"] += 1
        u["ms"] += ms

        # detalle por track (ficha de canción)
        track_uri_monthly[uri][ym] += 1
        if uri not in track_uri_first:
            track_uri_first[uri] = day
        track_uri_last[uri] = day
        track_uri_daycount[uri][day] += 1

        # récords
        day_ms_global[day] += ms
        day_plays[day] += 1
        day_artist_ms[day][artist] += ms
        day_track_plays[day][tk] += 1
        week_track_plays[(tk, (dt.date() - timedelta(days=dt.weekday())).isoformat())] += 1
        tk_days[tk].add(day)
        artist_days[artist].add(day)
        # #10 va por `song_key` y no por (nombre, artista): el remaster, el
        # single y la versión del álbum son EL MISMO TEMA, que es justo lo que
        # el récord quiere contar. Por (nombre, artista) el mismo tema se parte
        # en varias filas y ninguna llega a los años que le corresponden.
        sk = song_key(track, artist)
        # v3: el primer día de cada tema del artista (el mismo `sk`, la misma
        # play válida: entre el `artist_first_day` de arriba y acá no hay ningún
        # `continue`).
        if artist and sk not in artist_temas_dia[artist]:
            artist_temas_dia[artist][sk] = day
        song_years[sk].add(y)
        song_days[sk].add(day)
        song_plays[sk] += 1
        if sk not in song_meta:
            song_meta[sk] = (track, artist)
        # #18: la racha corta si cambia el artista O si pasan más de RUN_GAP_S
        # entre dos plays. `plays` viene ordenado ascendente por ts al entrar a
        # build_stats, así que esto es la secuencia real de escucha.
        if run is not None and run["artist"] == artist and (dt - run["last_dt"]).total_seconds() <= RUN_GAP_S:
            run["plays"] += 1
            run["ms"] += ms
            run["end"] = ts_str
            run["last_dt"] = dt
        else:
            if run is not None:
                artist_runs.append(run)
            run = {"artist": artist, "plays": 1, "ms": ms,
                   "start": ts_str, "end": ts_str, "last_dt": dt}
        valid_seq += 1
        if valid_seq in MILESTONE_TARGETS:
            milestones.append({"n": valid_seq, "date": day, "name": track, "artist": artist})

    # La última racha se queda abierta al salir del bucle: hay que cerrarla o
    # se pierde, y podría ser la ganadora.
    if run is not None:
        artist_runs.append(run)

    # racha global histórica
    all_days_sorted = sorted(active_days_all)
    longest_streak = 0
    if all_days_sorted:
        cur = 1
        longest_streak = 1
        prev = date.fromisoformat(all_days_sorted[0])
        for s in all_days_sorted[1:]:
            d = date.fromisoformat(s)
            if (d - prev).days == 1:
                cur += 1
                longest_streak = max(longest_streak, cur)
            elif d != prev:
                cur = 1
            prev = d

    # ---- ensamblar salida ----
    def album_entry(ak, ms, plays_):
        m = album_meta.get(ak, {})
        return {
            "name": m.get("name", ""),
            "artist": m.get("artist", ""),
            "min": round(ms/60000, 1),
            "plays": plays_,
            "img": m.get("img"),
        }

    def track_entry(tk, ms, plays_):
        m = track_meta.get(tk, {})
        return {
            "name": m.get("name", ""),
            "artist": m.get("artist", ""),
            "min": round(ms/60000, 1),
            "plays": plays_,
            "uri": m.get("uri"),
        }

    # ── ventana de días con datos de un año (v=216) ────────────────────────
    #
    # Mismo criterio que `daysCovered()` de features/wrapped.js, y a propósito:
    # el denominador que ya muestra la baldosa «Días activos» tiene que ser
    # exactamente la longitud del array que emitimos acá, o el calendario de la
    # apertura contaría una historia distinta de la baldosa que tiene debajo.
    #
    # Del 1 de enero (o de la primera play global, si el historial empieza a
    # mitad de año — el caso de 2018) al 31 de diciembre (o al último día con
    # datos). El tope es el último día REGISTRADO y no «hoy»: el export se pide
    # a mano y llega con semanas de atraso, así que contra «hoy» los días que el
    # archivo no cubre contarían como días sin escuchar, y no lo son.
    dias_todos = sorted(active_days_all)
    primera_global = dias_todos[0] if dias_todos else None
    ultima_global = dias_todos[-1] if dias_todos else None

    def ventana_del_anio(y):
        """(desde, hasta) como date, o None si el año queda fuera del rango."""
        if not primera_global or not ultima_global:
            return None
        pri = date.fromisoformat(primera_global)
        ult = date.fromisoformat(ultima_global)
        if pri.year > y or ult.year < y:
            return None
        desde = pri if pri.year == y else date(y, 1, 1)
        hasta = ult if ult.year == y else date(y, 12, 31)
        return (desde, hasta)

    year_out = []
    for y in sorted(years.keys()):
        yb = years[y]
        # día pico
        peak_day = None
        if yb["days"]:
            d, ms = max(yb["days"].items(), key=lambda kv: kv[1])
            peak_day = {"date": d, "min": round(ms/60000, 1)}
        # mes pico
        peak_month = None
        if yb["months_ms"]:
            m, ms = max(yb["months_ms"].items(), key=lambda kv: kv[1])
            peak_month = {"month": m, "min": round(ms/60000, 1)}
        # descubrimiento del año: artista con más minutos ese año, cuyo primer play fue ese año
        discovery = None
        best_disc_ms = 0
        for a, ms in yb["artist_ms"].items():
            if artist_first_year.get(a) == y and ms > best_disc_ms:
                best_disc_ms = ms
                discovery = {"artist": a, "min": round(ms/60000, 1)}

        # racha del año
        year_days_sorted = sorted(yb["active_days"])
        year_streak = 0
        if year_days_sorted:
            cur = 1; year_streak = 1
            prev = date.fromisoformat(year_days_sorted[0])
            for s in year_days_sorted[1:]:
                d = date.fromisoformat(s)
                if (d - prev).days == 1:
                    cur += 1
                    year_streak = max(year_streak, cur)
                elif d != prev:
                    cur = 1
                prev = d

        # ── el detalle por día (v=216) ─────────────────────────────────────
        #
        # El dato YA se acumulaba acá dentro (`yb["days"]`) desde siempre y solo
        # se usaba para sacar el día pico. Emitirlo es lo que le permite a la
        # apertura del Wrapped dibujar un calendario de verdad en vez de una
        # proporción con el orden inventado.
        #
        # Contrato: `min` es contiguo, un valor por día, desde `from` hasta
        # `from + len(min) - 1`. Un 0 es un día SIN una sola play válida — no es
        # un día sin datos, porque la ventana ya recorta lo que el export no
        # cubre. Por eso `len(min)` tiene que dar el mismo número que el
        # denominador de «Días activos», y los no-cero tienen que ser
        # exactamente `days_active`.
        days_out = None
        ventana = ventana_del_anio(y)
        if ventana:
            desde, hasta = ventana
            serie = []
            d = desde
            while d <= hasta:
                serie.append(round(yb["days"].get(d.isoformat(), 0) / 60000, 1))
                d += timedelta(days=1)
            days_out = {"from": desde.isoformat(), "min": serie}

        year_out.append({
            "year": y,
            "min": round(sum(yb["artist_ms"].values())/60000, 1),
            "plays": yb["plays"],
            "days_active": len(yb["active_days"]),
            "longest_streak": year_streak,
            "skip_pct": round(year_skips[y]/max(1, year_raw[y] - year_junk[y]) * 100, 1),
            "first_play": yb["first_play"],
            "last_play": yb["last_play"],
            "peak_day": peak_day,
            "peak_month": peak_month,
            "discovery": discovery,
            "days": days_out,
            "top_artists": [
                {"name": a, "min": round(ms/60000, 1), "plays": yb["artist_plays"][a]}
                for a, ms in yb["artist_ms"].most_common(TOP_N_YEAR)
            ],
            "top_albums": [
                album_entry(ak, ms, yb["album_plays"][ak])
                for ak, ms in yb["album_ms"].most_common(TOP_N_YEAR)
            ],
            "top_tracks": [
                track_entry(tk, ms, yb["track_plays"][tk])
                for tk, ms in yb["track_ms"].most_common(TOP_N_YEAR)
            ],
            # v4, al FINAL (append): con estos dos un test puede afirmar que la suma de los
            # años da el total sin rehacer la cuenta desde el export.
            "plays_raw": year_raw[y],
            "skips": year_skips[y],
            # v5, al FINAL (append): lo que el divisor de `skip_pct` le resta a `plays_raw`.
            "plays_junk": year_junk[y],
        })

    stats = {
        "version": STATS_VERSION,
        "generated_at": datetime.utcnow().isoformat() + "Z",
        "totals": {
            "plays_valid": sum(y["plays"] for y in year_out),
            "plays_raw": total_plays,
            "min": round(total_valid_ms/60000, 1),
            "days_active": len(active_days_all),
            "longest_streak": longest_streak,
            "unique_artists": len([a for a in artist_ms if artist_ms[a] > 0]),
            "unique_albums": len(album_ms),
            "unique_tracks": len(track_ms),
            "skip_pct": round(total_skipped/max(1, total_plays - total_junk)*100, 1),
            # v5, al FINAL (append): Σ de `years[].plays_junk`.
            "plays_junk": total_junk,
        },
        "years": year_out,
        "monthly": [
            {"m": m, "min": round(ms/60000, 1)}
            for m, ms in sorted(monthly_ms.items())
        ],
        "heatmap": [[round(m/60000, 1) for m in row] for row in heatmap],
        "top_artists_all_time": [
            {"name": a, "min": round(ms/60000, 1), "plays": artist_plays[a], "first_year": artist_first_year.get(a)}
            for a, ms in artist_ms.most_common(TOP_N_ALLTIME)
        ],
        "top_albums_all_time": [
            album_entry(ak, ms, album_plays[ak])
            for ak, ms in album_ms.most_common(TOP_N_ALLTIME)
        ],
        "top_tracks_all_time": [
            track_entry(tk, ms, track_plays_count[tk])
            for tk, ms in track_ms.most_common(TOP_N_ALLTIME)
        ],
    }

    # v=126 — top de tracks POR ARTISTA sacado del historial completo.
    # La ficha de artista mostraba un solo track para artistas chicos porque solo
    # miraba top_tracks_all_time (top 60 global) y los top_tracks anuales (top 40
    # por año): "prettifun" con 89 plays no entra en ninguno de los dos.
    # Acá indexamos TODO artista con al menos una play válida (>=30s).
    artist_tracks_out = {}
    artist_totals_out = {}
    per_artist = defaultdict(list)
    for tk, meta in track_meta.items():
        per_artist[meta["artist"]].append(tk)
    for artist_name, tks in per_artist.items():
        tks.sort(key=lambda t: (-track_plays_count[t], -track_ms[t]))
        # Totales reales del artista. top_artists_all_time solo llega a 60 y los
        # tops anuales a 40, así que sin esto un artista chico salía con 0 plays.
        # La curva por año va acá por el mismo motivo: sin ella la ficha de un
        # artista fuera de los tops se quedaba sin chart y con "último año —".
        curve = [
            [y, round(yb["artist_ms"][artist_name] / 60000, 1), yb["artist_plays"][artist_name]]
            for y, yb in sorted(years.items())
            if yb["artist_ms"].get(artist_name)
        ]
        artist_totals_out[artist_name] = [
            artist_plays[artist_name],
            round(artist_ms[artist_name] / 60000, 1),
            artist_first_year.get(artist_name),
            curve[-1][0] if curve else None,
            curve,
            artist_first_day.get(artist_name),
            # v3: [6] el tema de entrada y [7] el día del segundo tema (dato
            # crudo: las cuentas las hace `#puertas` en el navegador).
            *entrada_y_segundo(artist_entrada.get(artist_name), artist_temas_dia.get(artist_name), artist_name),
            # v4: [8] las plays por hora UTC; suman [0].
            artist_horas[artist_name] if artist_plays[artist_name] >= HORAS_MIN_PLAYS else None,
        ]
        artist_tracks_out[artist_name] = [
            [
                track_meta[t]["name"],
                track_plays_count[t],
                round(track_ms[t] / 60000, 1),
                (track_meta[t]["uri"] or "").split(":")[-1],
            ]
            for t in tks[:ARTIST_TRACKS_TOP_N]
        ]

    artist_tracks_payload = {
        "version": ARTIST_TRACKS_VERSION,
        "generated_at": stats["generated_at"],
        "horas": horas_todas,  # v4: suman totals.plays_valid
        "artists": artist_tracks_out,
        "totals": artist_totals_out,
    }

    # índice por uri — formato compacto: id (sin prefix) -> [plays, segundos] o [plays, seg, "p"] para partial-only
    track_plays_out = {}
    for uri, v in track_uri_stats.items():
        if v["ms"] >= KEEP_TRACK_IF_MS:
            tid = uri.split(":")[-1]
            track_plays_out[tid] = [v["p"], round(v["ms"]/1000)]
    # tracks que SOLO tuvieron plays <30s: útiles para el badge "N plays cortas" en zeroplays
    for uri, v in track_uri_partial.items():
        tid = uri.split(":")[-1]
        if tid in track_plays_out:
            continue  # el track ya tiene plays válidas (>=30s), no es partial-only
        if v["p"] == 0:
            continue
        track_plays_out[tid] = [v["p"], round(v["ms"]/1000), "p"]

    # Lista de TODO álbum con al menos 1 play válida (>=30s). Se usa en
    # #discover-artists / #new-releases para decidir si un álbum de la discografía
    # ya fue escuchado, y desde v4 también en la ficha de álbum para poner plays
    # y minutos REALES (antes #covers pasaba `plays: 0` fijo y los minutos salían
    # de sumar los `min_that_day` de listened-albums, que son los del primer día
    # que cumplió el umbral, no el total).
    #
    # Formato: [name, artist, plays, ms, first_day]. Los dos primeros campos no se
    # mueven nunca — album-heard.js desestructura `[name, artist]` y tiene que
    # seguir andando con los JSON viejos; el quinto (v5) es el día de la primera
    # play válida y los lectores viejos lo ignoran. El JS canonicaliza (name, artist) con
    # util/album-key.js (strip diacríticos, sufijos de edición), así que
    # emitimos los nombres crudos.
    albums_played_out = [
        [m.get("name", ""), m.get("artist", ""), album_plays.get(ak, 0), album_ms.get(ak, 0), album_first_day.get(ak)]
        for ak, m in album_meta.items()
        if album_ms.get(ak, 0) > 0
    ]

    # Álbumes "escuchados" (mix A+C) agrupados por año del primer día
    listened_by_year = defaultdict(list)
    for ak, info in listened_first.items():
        meta = album_meta.get(ak, {})
        y = int(info["date"][:4])
        listened_by_year[y].append({
            "name": meta.get("name", ""),
            "artist": meta.get("artist", ""),
            "date": info["date"],
            "tracks_that_day": info["tracks_that_day"],
            "min_that_day": info["min_that_day"],
            "img": meta.get("img"),
        })
    listened_years = []
    for y in sorted(listened_by_year.keys()):
        arr = sorted(listened_by_year[y], key=lambda a: a["date"], reverse=True)
        listened_years.append({"year": y, "count": len(arr), "albums": arr})

    listened_payload = {
        "version": LISTENED_VERSION,
        "criteria": {"min_tracks_sameday": MIN_TRACKS_SAMEDAY, "min_min_sameday": MIN_MIN_SAMEDAY},
        "generated_at": stats["generated_at"],
        "totals": {
            "albums": sum(y["count"] for y in listened_years),
            "years": len(listened_years),
        },
        "years": listened_years,
    }

    # Skip stats v2: {id: [ok, skip, fwd_ms[], close_ms[], gid]}. v5: + [completas, saltos].
    #
    # El `gid` es un entero por track: los ids del MISMO tema comparten gid. Se
    # calcula acá y no en el navegador para no tener que mandar 46.158 pares
    # nombre+artista — con `meta` el JSON se iba a 6,3 MB; así queda en 2,4 MB.
    # Ojo que esto NO es pre-calcular el veredicto: el gid es una identidad, y
    # skips.js sigue decidiendo solo (y puede ignorarlo si apagás el toggle).
    skip_out = {}
    gid_seq = {}
    for tid in sorted(track_skip_stats):
        v = track_skip_stats[tid]
        total = v["ok"] + v["skip"]
        # El `or v["close"]` no es un detalle: un id que SIEMPRE terminó en
        # endplay/logout tiene total 0 y se caía entero, y con él sus cierres.
        # Son 5.177 ids y 6.212 cierres — el 14 % de la señal del mecanismo 3,
        # que al agrupar le suma `ok` a temas que sí son candidatos.
        if total < SKIP_STATS_MIN_PLAYS and not v["close"]:
            continue
        name, artist_ = track_skip_meta.get(tid, ("", ""))
        key = song_key(name, artist_)
        # Sin nombre no hay identidad posible: que sea su propio grupo, nunca
        # todos juntos en el grupo de la cadena vacía.
        if not key.split("||")[0]:
            key = "\x00" + tid
        if key not in gid_seq:
            gid_seq[key] = len(gid_seq)
        skip_out[tid] = [v["ok"], v["skip"], v["fwd"], v["close"], gid_seq[key], v["completas"], v["saltos"]]

    skip_payload = {
        "version": SKIP_STATS_VERSION,
        "generated_at": stats["generated_at"],
        "min_plays": SKIP_STATS_MIN_PLAYS,
        "skip_min_ms": SKIP_MIN_MS,
        "complete_closes": sorted(COMPLETE_CLOSES),
        "groups": len(gid_seq),
        "tracks": skip_out,
    }

    # ---- Ficha de canción: detalle por track (solo >=DETAIL_MIN_PLAYS plays) ----
    track_detail_out = {}
    for uri, months in track_uri_monthly.items():
        if track_uri_stats[uri]["p"] < DETAIL_MIN_PLAYS:
            continue
        tid = uri.split(":")[-1]
        daycounts = track_uri_daycount[uri]
        track_detail_out[tid] = {
            "m": dict(sorted(months.items())),
            "f": track_uri_first[uri],
            "l": track_uri_last[uri],
            "d": len(daycounts),
            "x": max(daycounts.values()),
        }
    detail_payload = {
        "version": TRACK_DETAIL_VERSION,
        "generated_at": stats["generated_at"],
        "min_plays": DETAIL_MIN_PLAYS,
        "tracks": track_detail_out,
    }

    # ---- Récords ----
    def tk_name(tk):
        m = track_meta.get(tk, {})
        return {"name": m.get("name", ""), "artist": m.get("artist", "")}

    top_days_out = []
    for day, ms in sorted(day_ms_global.items(), key=lambda kv: kv[1], reverse=True)[:20]:
        arts = day_artist_ms[day]
        ta, tams = arts.most_common(1)[0] if arts else ("", 0)
        trs = day_track_plays[day]
        entry = {
            "date": day,
            "min": round(ms / 60000, 1),
            "plays": day_plays[day],
            "top_artist": {"name": ta, "min": round(tams / 60000, 1)},
        }
        if trs:
            ttk, ttp = trs.most_common(1)[0]
            entry["top_track"] = {**tk_name(ttk), "plays": ttp}
        top_days_out.append(entry)

    # mismo tema más veces en un solo día
    track_day_records = []
    for day, ctr in day_track_plays.items():
        for tk, n in ctr.items():
            if n >= 5:
                track_day_records.append((n, day, tk))
    track_day_records.sort(reverse=True)
    top_track_days_out = [{**tk_name(tk), "date": day, "plays": n} for n, day, tk in track_day_records[:15]]

    # maratón de un solo artista en un día
    artist_day_records = []
    for day, ctr in day_artist_ms.items():
        for a, a_ms in ctr.items():
            artist_day_records.append((a_ms, day, a))
    artist_day_records.sort(reverse=True)
    top_artist_days_out = [
        {"artist": a, "date": day, "min": round(a_ms / 60000, 1)}
        for a_ms, day, a in artist_day_records[:15]
    ]

    # semana (lunes a domingo) con más plays del mismo tema
    top_track_weeks_out = [
        {**tk_name(tk), "week_start": ws, "plays": n}
        for (tk, ws), n in week_track_plays.most_common(10)
    ]

    # todas las rachas, ordenadas
    streaks = []
    if all_days_sorted:
        s_start = s_prev = date.fromisoformat(all_days_sorted[0])
        s_cur = 1
        for s in all_days_sorted[1:]:
            d = date.fromisoformat(s)
            if (d - s_prev).days == 1:
                s_cur += 1
            elif d != s_prev:
                streaks.append((s_cur, s_start.isoformat(), s_prev.isoformat()))
                s_start = d
                s_cur = 1
            s_prev = d
        streaks.append((s_cur, s_start.isoformat(), s_prev.isoformat()))
    streaks.sort(reverse=True)
    top_streaks_out = [{"days": n, "start": s, "end": e} for n, s, e in streaks[:10]]

    # tracks que sonaron en más días distintos
    track_most_days_out = [
        {**tk_name(tk), "days": len(ds)}
        for tk, ds in sorted(tk_days.items(), key=lambda kv: len(kv[1]), reverse=True)[:15]
    ]

    # ── Récords v3 ──────────────────────────────────────────────────────────
    # #4 — el día que sonaron más artistas distintos. `day_artist_ms` ya está
    # indexado por artista, así que la cuenta sale de su tamaño; no hace falta
    # un acumulador aparte.
    day_most_artists_out = [
        {
            "date": day,
            "artists": len(arts),
            "plays": day_plays[day],
            "min": round(day_ms_global[day] / 60000, 1),
            "top_artist": arts.most_common(1)[0][0] if arts else "",
        }
        for day, arts in sorted(day_artist_ms.items(),
                                key=lambda kv: (-len(kv[1]), -day_ms_global[kv[0]]))[:10]
    ]

    # #10 — el tema que aparece en más años distintos.
    track_most_years_out = []
    for sk, ys in sorted(song_years.items(),
                         key=lambda kv: (-len(kv[1]), -song_plays[kv[0]]))[:10]:
        nombre, artista = song_meta[sk]
        track_most_years_out.append({
            "name": nombre,
            "artist": artista,
            "years": len(ys),
            "first_year": min(ys),
            "last_year": max(ys),
            "plays": song_plays[sk],
            "days": len(song_days[sk]),
        })

    # #14 — el artista que sonó en más días distintos. NO es el de más plays, y
    # esa es la gracia: Kanye tiene más plays que Drake y menos días.
    artist_most_days_out = [
        {
            "artist": a,
            "days": len(ds),
            "plays": artist_plays[a],
            "min": round(artist_ms[a] / 60000, 1),
        }
        for a, ds in sorted(artist_days.items(),
                            key=lambda kv: (-len(kv[1]), -artist_plays[kv[0]]))[:10]
    ]

    # #15 y #16 salen de la misma curva: artista -> {año: minutos}. `years` ya
    # la tiene indexada al revés, acá se le da la vuelta.
    anios_datos = sorted(years.keys())
    curva = defaultdict(dict)
    for y_ in anios_datos:
        for a, a_ms in years[y_]["artist_ms"].items():
            if a_ms:
                curva[a][y_] = a_ms / 60000

    # ⚠️ EL ÚLTIMO AÑO CON DATOS NO PUEDE SER AÑO DESTINO. El export corta a
    # mitad de año (27/08/2026), así que contra 2026 cualquiera se ve caído a
    # cero o encogido solo porque el año no terminó: sin esto, "abandonados"
    # se llenaba de gente escuchada en 2025 que simplemente todavía no volvió.
    anio_incompleto = anios_datos[-1] if anios_datos else None

    # #15 — el artista abandonado: mucho un año, cero al siguiente y NUNCA MÁS.
    # Sin el "nunca más" se lo puede llevar alguien que tuvo un año en cero y
    # volvió después, o sea que no lo abandonó.
    abandonados = []
    for a, c in curva.items():
        for i in range(len(anios_datos) - 1):
            y_, nxt = anios_datos[i], anios_datos[i + 1]
            if nxt == anio_incompleto:
                continue
            if c.get(y_, 0) > 0 and c.get(nxt, 0) == 0:
                if any(c.get(post, 0) > 0 for post in anios_datos if post > nxt):
                    continue  # volvió más adelante: no es un abandono
                abandonados.append((c[y_], a, y_, nxt))
    abandonados.sort(key=lambda t: (-t[0], t[1]))
    artist_dropped_out = [
        {
            "artist": a,
            "year": y_,
            "min": round(m, 1),
            "plays": years[y_]["artist_plays"][a],
            "since": nxt,
        }
        for m, a, y_, nxt in abandonados[:10]
    ]

    # #16 — el que más creció de un año al otro, por MULTIPLICADOR y con base de
    # al menos GROWTH_MIN_BASE minutos.
    crecidos = []
    for a, c in curva.items():
        for i in range(len(anios_datos) - 1):
            y_, nxt = anios_datos[i], anios_datos[i + 1]
            if nxt == anio_incompleto:
                continue
            base, despues = c.get(y_, 0), c.get(nxt, 0)
            if base >= GROWTH_MIN_BASE and despues > base:
                crecidos.append((despues / base, a, y_, nxt, base, despues))
    crecidos.sort(key=lambda t: (-t[0], t[1]))
    artist_growth_out = [
        {
            "artist": a,
            "from_year": y_,
            "to_year": nxt,
            "from_min": round(b, 1),
            "to_min": round(d, 1),
            "factor": round(f, 1),
        }
        for f, a, y_, nxt, b, d in crecidos[:10]
    ]

    # #18 — la racha más larga del mismo artista sin intercalar otro, en plays
    # válidas. Se ordena por plays y no por minutos a propósito: por minutos
    # sería otra manera de escribir "Maratones de un artista", que ya existe.
    artist_runs.sort(key=lambda c: (-c["plays"], -c["ms"]))
    artist_runs_out = [
        {
            "artist": c["artist"],
            "plays": c["plays"],
            "min": round(c["ms"] / 60000, 1),
            "date": c["start"][:10],
            "hours": round((parse_ts(c["end"]) - parse_ts(c["start"])).total_seconds() / 3600, 1),
        }
        for c in artist_runs[:10]
    ]

    records_payload = {
        "version": RECORDS_VERSION,
        "generated_at": stats["generated_at"],
        "top_days": top_days_out,
        "top_track_days": top_track_days_out,
        "top_artist_days": top_artist_days_out,
        "top_track_weeks": top_track_weeks_out,
        "top_streaks": top_streaks_out,
        "track_most_days": track_most_days_out,
        "day_most_artists": day_most_artists_out,
        "track_most_years": track_most_years_out,
        "artist_most_days": artist_most_days_out,
        "artist_dropped": artist_dropped_out,
        "artist_growth": artist_growth_out,
        "artist_runs": artist_runs_out,
        "milestones": milestones,
    }

    if dias_local is not None:
        dias_local["local"] = ms_dia_local
        dias_local["utc"] = {d: ms for yb in years.values() for d, ms in yb["days"].items()}

    return stats, track_plays_out, albums_played_out, listened_payload, skip_payload, detail_payload, records_payload, artist_tracks_payload


def main():
    print("Cargando streaming history…")
    plays = load_all()
    # Guarda 2: que haya reproducciones.
    if not plays:
        abortar_sin_escribir(
            f"los archivos de «{HISTORY_DIR}» no traen ninguna reproducción con URI (0 reproducciones).")
    # Guarda 3: que no haya menos que las ya horneadas (el export solo crece).
    horneadas = plays_ya_horneadas()
    if horneadas is not None and len(plays) < horneadas:
        abortar_sin_escribir(
            f"el export trae {len(plays)} reproducciones y el history-stats.json del repo ya tiene "
            f"{horneadas} horneadas (totals.plays_raw): faltan {horneadas - len(plays)}.")
    print(f"  plays únicas (con URI): {len(plays):,}")

    # T158: DESPUÉS de la guarda 3, que compara el export entero (filtrado siempre tendría menos).
    excluidos = cargar_excluidos()
    if excluidos:
        plays, fuera = separar_excluidas(plays, excluidos)
        exigir_que_aparezcan(fuera, excluidos)
        print(f"  artistas excluidos: {len(fuera):,} reproducciones afuera, de {len(excluidos['artistas'])} nombres")

    print("Cargando tapas viejas para reciclar…")
    img_idx = load_album_images()
    print(f"  tapas indexadas: {len(img_idx):,}")

    print("Agregando…")
    acumulado_dias = {}
    stats, track_plays, albums_played, listened, skip_stats, detail, records, artist_tracks = build_stats(plays, img_idx, acumulado_dias)

    # v=358: las mismas reproducciones en otra hora suman exactamente lo mismo, en ms y sin
    # redondear. Si no, algo se contó dos veces o se perdió: no se escribe nada.
    suma_local = sum(acumulado_dias["local"].values())
    suma_utc = sum(acumulado_dias["utc"].values())
    if suma_local != suma_utc:
        abortar_sin_escribir(f"el día local no cuadra con el día UTC: Σ ms local {suma_local} y Σ ms UTC {suma_utc}.")
    dias_local = armar_dias_local(acumulado_dias["local"], stats["generated_at"])

    stats_path = os.path.join(OUT_DIR, "history-stats.json")
    tp_path = os.path.join(OUT_DIR, "history-track-plays.json")
    listened_path = os.path.join(OUT_DIR, "history-listened-albums.json")
    skip_path = os.path.join(OUT_DIR, "history-skip-stats.json")
    detail_path = os.path.join(OUT_DIR, "history-track-detail.json")
    records_path = os.path.join(OUT_DIR, "history-records.json")
    at_path = os.path.join(OUT_DIR, "history-artist-tracks.json")
    dias_local_path = os.path.join(OUT_DIR, "history-days-local.json")

    with open(dias_local_path, "w") as f:
        json.dump(dias_local, f, separators=(",", ":"), ensure_ascii=False)
    with open(at_path, "w") as f:
        json.dump(artist_tracks, f, separators=(",", ":"), ensure_ascii=False)
    with open(stats_path, "w") as f:
        json.dump(stats, f, separators=(",", ":"), ensure_ascii=False)
    with open(tp_path, "w") as f:
        json.dump({
            "version": TRACK_PLAYS_VERSION,
            "generated_at": stats["generated_at"],
            "tracks": track_plays,
            "albums": albums_played,
        }, f, separators=(",", ":"), ensure_ascii=False)
    with open(listened_path, "w") as f:
        json.dump(listened, f, separators=(",", ":"), ensure_ascii=False)
    with open(skip_path, "w") as f:
        json.dump(skip_stats, f, separators=(",", ":"), ensure_ascii=False)
    with open(detail_path, "w") as f:
        json.dump(detail, f, separators=(",", ":"), ensure_ascii=False)
    with open(records_path, "w") as f:
        json.dump(records, f, separators=(",", ":"), ensure_ascii=False)

    print(f"OK → {detail_path} ({os.path.getsize(detail_path)/1024:.1f} KB, {len(detail['tracks'])} tracks)")
    print(f"OK → {records_path} ({os.path.getsize(records_path)/1024:.1f} KB)")
    print(f"OK → {stats_path} ({os.path.getsize(stats_path)/1024:.1f} KB)")
    print(f"OK → {tp_path} ({os.path.getsize(tp_path)/1024:.1f} KB, {len(track_plays)} tracks, {len(albums_played)} álbumes tocados)")
    print(f"OK → {listened_path} ({os.path.getsize(listened_path)/1024:.1f} KB)")
    print(f"OK → {skip_path} ({os.path.getsize(skip_path)/1024:.1f} KB)")
    print(f"OK → {at_path} ({os.path.getsize(at_path)/1024:.1f} KB, {len(artist_tracks['artists'])} artistas)")
    print(f"OK → {dias_local_path} ({os.path.getsize(dias_local_path)/1024:.1f} KB, {len(dias_local['min'])} días locales desde {dias_local['from']})")
    print(f"días locales: Σ ms local {suma_local} = Σ ms UTC {suma_utc}; con minutos: {sum(1 for m in dias_local['min'] if m > 0)} locales, {stats['totals']['days_active']} UTC (days_active)")
    print(f"totales stats: {stats['totals']}")
    print(f"totales listened: {listened['totals']} · years: {[y['year'] for y in listened['years']]}")
    print(f"skip stats: {len(skip_stats['tracks'])} tracks con >={SKIP_STATS_MIN_PLAYS} plays, {skip_stats['groups']} grupos (gid)")


if __name__ == "__main__":
    main()
