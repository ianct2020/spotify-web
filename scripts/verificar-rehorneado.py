#!/usr/bin/env python3
r"""Las comprobaciones de DESPUÉS de correr `gen-stats.py` (tanda 40, el blindaje).

POR QUÉ EXISTE: que `gen-stats.py` termine bien no prueba que lo horneado esté bien.
(Hasta la tanda 41, sin el export sobrescribía todo con ceros y decía «OK»; desde
entonces se frena con código 2 sin escribir nada.) Este script compara lo recién
horneado contra una COPIA hecha antes de hornear y sale con código ≠ 0 si algo no
cuadra. Son ocho JSON. No escribe nada, en ningún lado.

Tiene dos modos. El de siempre, para el MISMO export (cambió el código o la lista):
nada puede cambiar salvo lo que se permita. Y `--export-nuevo` (tanda 164), más abajo.

    # 1) ANTES de hornear: la copia, fuera del repo
    R=~/respaldo-json-$(date +%F-%H%M%S); mkdir "$R"; cp -p src/data/history-*.json "$R"/
    # 2) hornear
    python3 scripts/gen-stats.py
    # 3) comprobar
    python3 scripts/verificar-rehorneado.py --respaldo "$R"

Qué mira, en este orden:
  a. el export está: hay archivos `Streaming_History_Audio_*.json` (y son `--archivos N`
     si se le dice cuántos tienen que ser);
  b. `totals.plays_raw`, `totals.plays_valid` y `totals.skip_pct` son los de la copia
     (o los de `--raw/--valid/--skip`, si el export es nuevo y TIENEN que cambiar);
  c. están todos los años de la copia y ninguno tiene `plays`, `min` ni `plays_raw` en cero;
  d. los otros siete JSON difieren de la copia SOLO en `generated_at` (y, en el archivo que
     se nombre con `--permitir-en ARCHIVO REGEX`, en las rutas que se le digan y en ninguna más);
  e. en `history-stats.json` solo cambiaron las rutas permitidas (`generated_at` y
     `version` siempre; las demás, con `--permitir REGEX`, una por cada una).

`--permitir-en` (tanda 56): para cuando un JSON del paso d TIENE que cambiar (un campo nuevo).
Se repite por cada ruta permitida y la regex se compara contra la ruta ESTRICTA, con las claves
entre corchetes y comillas JSON —`totals["Un Artista"][6]`—, porque un nombre de artista puede
traer puntos o corchetes y la ruta con puntos sería ambigua. Ejemplo (v=308):

    --permitir-en history-artist-tracks.json 'version' \
    --permitir-en history-artist-tracks.json 'totals\["(?:[^"\\]|\\.)*"\]\[[67]\]'

Una lista que cambia de largo da una ruta por cada posición que sobra o falta (hasta la tanda
55 daba una sola, `…(largo a → b)`): así un campo agregado al final se puede permitir por su
posición y todo lo demás de esa lista sigue exigiendo igualdad.

`--export-nuevo` (tanda 164): con un export más largo cambia casi todo, así que se mira lo que NO puede
pasar: que algo de antes falte, baje o cambie. «El último día» es el de `last_play` del último año de la copia.

    python3 scripts/verificar-rehorneado.py --respaldo "$R" --export-nuevo

  · history-stats: crudas, válidas y minutos no bajan; los años anteriores al último de la copia, idénticos
    (salvo una tapa que faltaba);
    en ese último, los `days.min` iguales salvo el último valor, que no baja (ese día estaba a medias).
  · history-days-local: el mismo `from`, no más corto, y los `min` iguales salvo el último, que no baja.
  · history-track-plays: no falta ningún tema ni álbum; plays y tiempo no bajan. Un tema marcado `'p'` en la
    copia (solo escuchas cortas) puede bajar al dejar de serlo: pasa a contarse solo lo válido.
  · history-artist-tracks: no falta nadie, plays y minutos no bajan, el primer día no cambia. 🔴 Un artista que
    no estaba tiene su primer día en el último día o después: si no, puede ser un excluido con otro nombre.
  · history-skip-stats y history-track-detail: no falta ningún tema; en el primero, los conteos no bajan.
  · history-listened-albums: en los años cerrados, los mismos discos, fecha y orden (`min_that_day` puede cambiar).
  · history-records: no está vacío; dice qué récords cambiaron, sin exigir nada.
No se combina con `--raw`, `--valid`, `--skip`, `--permitir` ni `--permitir-en` (código 2). Imprime hasta cuatro
nombres por falla: es para la compu de Ian, su salida no va a ningún archivo de este repo.

Si algo da rojo: restaurar la copia sobre `src/data/` y NO commitear ningún JSON.
"""
import argparse
import glob
import json
import os
import re
import sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OTROS = [
    "history-track-plays.json", "history-listened-albums.json", "history-skip-stats.json",
    "history-track-detail.json", "history-records.json", "history-artist-tracks.json",
    "history-days-local.json",
]

ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
ap.add_argument("--respaldo", required=True, help="carpeta con la copia de los ocho JSON hecha ANTES de hornear")
ap.add_argument("--datos", default=os.path.join(RAIZ, "src", "data"), help="carpeta con lo recién horneado (defecto: src/data)")
ap.add_argument("--export", default=os.environ.get("FONOTECA_HISTORY_DIR") or os.path.join(RAIZ, "my_spotify_data", "Spotify Extended Streaming History"))
ap.add_argument("--archivos", type=int, default=None, help="cuántos Streaming_History_Audio_*.json tiene que haber")
ap.add_argument("--raw", type=int, default=None)
ap.add_argument("--valid", type=int, default=None)
ap.add_argument("--skip", type=float, default=None)
ap.add_argument("--permitir", action="append", default=[], help=r"regex de una ruta de history-stats.json que SÍ puede cambiar, p. ej. 'years\[\d+\]\.skip_pct'")
ap.add_argument("--permitir-en", nargs=2, action="append", default=[], metavar=("ARCHIVO", "REGEX"),
                help=r"""en ese JSON del paso d, una ruta ESTRICTA que SÍ puede cambiar, p. ej. 'totals\["(?:[^"\\]|\\.)*"\]\[[67]\]'""")
ap.add_argument("--export-nuevo", action="store_true",
                help="el horneado es de un export más largo: mira que no falte, baje ni cambie nada de lo que ya estaba")
args = ap.parse_args()
if args.export_nuevo:
    juntos = [n for n, v in (("--raw", args.raw), ("--valid", args.valid), ("--skip", args.skip)) if v is not None]
    juntos += [n for n, v in (("--permitir", args.permitir), ("--permitir-en", args.permitir_en)) if v]
    if juntos:
        print(f"✗ --export-nuevo no se combina con {', '.join(juntos)}: son del otro modo.")
        sys.exit(2)
permitidas_en = {}
for archivo, regex in args.permitir_en:
    if archivo not in OTROS:
        print(f"✗ --permitir-en: «{archivo}» no es uno de los siete JSON del paso d ({', '.join(OTROS)})")
        sys.exit(2)
    permitidas_en.setdefault(archivo, []).append(re.compile("^" + regex + "$"))

fallos = 0


def paso(ok, texto):
    global fallos
    print(("  ✓ " if ok else "  ✗ ") + texto)
    if not ok:
        fallos += 1
    return ok


def cargar(carpeta, nombre):
    with open(os.path.join(carpeta, nombre), encoding="utf-8") as f:
        return json.load(f)


def diferencias(a, b, ruta=()):
    """Las rutas (tuplas de claves e índices) donde `a` y `b` difieren: hojas, el nodo si
    cambia de forma, y en una lista que cambia de largo, cada posición que sobra o falta."""
    if type(a) is not type(b):
        return [ruta]
    if isinstance(a, dict):
        out = []
        for k in sorted(set(a) | set(b)):
            if k not in a or k not in b:
                out.append(ruta + (k,))
            else:
                out.extend(diferencias(a[k], b[k], ruta + (k,)))
        return out
    if isinstance(a, list):
        out = []
        for i, (x, y) in enumerate(zip(a, b)):
            out.extend(diferencias(x, y, ruta + (i,)))
        out.extend(ruta + (i,) for i in range(min(len(a), len(b)), max(len(a), len(b))))
        return out
    return [] if a == b else [ruta]


def con_puntos(ruta):
    """`years[3].skip_pct`: la forma de siempre, para `--permitir` y para leer."""
    out = ""
    for p in ruta:
        out += f"[{p}]" if isinstance(p, int) else (f".{p}" if out else str(p))
    return out or "(raíz)"


def estricta(ruta):
    """`totals["Un Artista"][6]`: sin ambigüedad aunque la clave traiga puntos o corchetes. La
    primera clave va suelta (son las del archivo: `version`, `totals`…, que no traen nada raro)."""
    return "".join(f"[{p}]" if isinstance(p, int) else (f"[{json.dumps(p, ensure_ascii=False)}]" if i else str(p))
                   for i, p in enumerate(ruta))


print("a. el export")
n = len(glob.glob(os.path.join(args.export, "Streaming_History_Audio_*.json")))
paso(n > 0, f"hay {n} archivos Streaming_History_Audio_*.json en «{args.export}»")
if args.archivos is not None:
    paso(n == args.archivos, f"son {args.archivos} (hay {n})")



# ── `--export-nuevo` ──────────────────────────────────────────────────────────────────────────

def ejemplos(malos):
    return "" if not malos else ": " + " · ".join(str(m) for m in malos[:4]) + (" …" if len(malos) > 4 else "")


def ninguno(malos, bien, mal):
    """Verde con `bien` si la lista viene vacía; si no, rojo con cuántos son y hasta cuatro."""
    return paso(not malos, bien if not malos else f"{len(malos)} {mal}{ejemplos(malos)}")


def dias_iguales(a, b, que):
    """Dos series de minutos por día, la segunda más larga: iguales salvo el último valor de la primera, que no baja."""
    if not paso(len(b) >= len(a) > 0, f"{que}: {len(a)} días en la copia, {len(b)} ahora (no es más corto)"):
        return
    ninguno([f"posición {i}: {x} → {y}" for i, (x, y) in enumerate(zip(a[:-1], b)) if x != y],
            f"{que}: los {len(a) - 1} días cerrados, iguales", f"días cerrados cambiaron en {que}")
    paso(b[len(a) - 1] >= a[-1], f"{que}: el último día de la copia no baja ({a[-1]} → {b[len(a) - 1]})")


def en(o, ruta):
    for p in ruta:
        o = o[p]
    return o


def nuevo_stats(a, b):
    for campo in ("plays_raw", "plays_valid", "min"):
        x, y = a["totals"][campo], b["totals"][campo]
        paso(0 < x <= y, f"totals.{campo} no baja ({x} → {y})")
    if all(a["totals"][c] == b["totals"][c] for c in ("plays_raw", "plays_valid", "min")):
        print("  ⚠ los totales son los MISMOS que los de la copia: ¿seguro que horneaste el export nuevo?")
    ultimo, anios = a["years"][-1], {y["year"]: y for y in b["years"]}
    for y in a["years"][:-1]:
        ahora = anios.get(y["year"])
        d = diferencias(y, ahora)
        # Un disco viejo sin tapa la gana si `bake-covers.py` se la busca: no es un cambio del historial.
        tapas = [r for r in d if r and r[-1] == "img" and not en(y, r) and en(ahora, r)]
        ninguno([con_puntos(r) for r in d if r not in tapas], f"{y['year']}: idéntico" + (f", salvo {len(tapas)} tapas que faltaban" if tapas else ""), f"rutas cambiaron en {y['year']}, un año cerrado")
    u = anios.get(ultimo["year"])
    if paso(bool(u), f"{ultimo['year']}: está (el último año de la copia)"):
        paso(u["days"]["from"] == ultimo["days"]["from"], f"{ultimo['year']}: los días empiezan el mismo día")
        dias_iguales(ultimo["days"]["min"], u["days"]["min"], str(ultimo["year"]))


def nuevo_dias_local(a, b):
    paso(bool(a["from"]) and a["from"] == b["from"], f"el mismo `from` ({a['from']} → {b['from']})")
    dias_iguales(a["min"], b["min"], "hora local")


def nuevo_temas(a, b):
    ta, tb = a["tracks"], b["tracks"]
    ninguno([t for t in ta if t not in tb], f"están los {len(ta)} temas (ahora {len(tb)})", "temas de la copia faltan")
    corto = lambda v: len(v) > 2 and v[2] == "p"  # noqa: E731
    dejaron = [t for t in ta if t in tb and corto(ta[t]) and not corto(tb[t])]
    ninguno([f"{t} {ta[t]} → {tb[t]}" for t in ta if t in tb and t not in set(dejaron)
             and (tb[t][0] < ta[t][0] or tb[t][1] < ta[t][1] or (corto(tb[t]) and not corto(ta[t])))],
            f"ningún tema baja ({len(dejaron)} dejaron de tener solo escuchas cortas y cambian de cuenta)",
            "temas bajan en plays o en tiempo")
    clave = lambda x: ((x[0] or "").lower(), (x[1] or "").lower())  # noqa: E731 — la de `album_key()`
    aa, ab = {clave(x): x for x in a["albums"]}, {clave(x): x for x in b["albums"]}
    ninguno([f"«{x[0]}» de {x[1]}" for k, x in aa.items() if k not in ab], f"están los {len(aa)} álbumes (ahora {len(ab)})", "álbumes de la copia faltan")
    ninguno([f"«{x[0]}» de {x[1]} {x[2:4]} → {ab[k][2:4]}" for k, x in aa.items() if k in ab and (ab[k][2] < x[2] or ab[k][3] < x[3])],
            "ningún álbum baja", "álbumes bajan en plays o en tiempo")


def nuevo_artistas(a, b):
    ta, tb = a["totals"], b["totals"]
    ninguno([x for x in ta if x not in tb], f"están los {len(ta)} artistas (ahora {len(tb)})", "artistas de la copia faltan")
    ninguno([f"{x} {ta[x][:2]} → {tb[x][:2]}" for x in ta if x in tb and (tb[x][0] < ta[x][0] or tb[x][1] < ta[x][1])],
            "ninguno baja en plays ni en minutos", "artistas bajan en plays o en minutos")
    ninguno([f"{x} {ta[x][5]} → {tb[x][5]}" for x in ta if x in tb and tb[x][5] != ta[x][5]],
            "ninguno cambia su primer día", "artistas cambian su primer día")
    nuevos = [x for x in tb if x not in ta]
    # `""` es el artista de las filas sin nombre: no lleva primer día.
    ninguno([f"{x} (desde {tb[x][5]})" for x in nuevos if not (tb[x][5] or "") >= ultimo_dia],
            f"los {len(nuevos)} artistas nuevos empiezan el {ultimo_dia} o después",
            f"artistas nuevos empiezan ANTES del {ultimo_dia} (¿un excluido con otro nombre?)")


def nuevo_saltos(a, b):
    ta, tb = a["tracks"], b["tracks"]
    ninguno([t for t in ta if t not in tb], f"están los {len(ta)} temas (ahora {len(tb)})", "temas de la copia faltan")
    # [0] `trackdone`, [1] nexts, [5] completas y [6] saltos; [4] es el número de grupo y sí se mueve.
    ninguno([f"{t} [{i}] {ta[t][i]} → {tb[t][i]}" for t in ta if t in tb for i in (0, 1, 5, 6)
             if i < len(ta[t]) and tb[t][i] < ta[t][i]],
            "completas y saltos no bajan", "conteos de completas o saltos bajan")


def nuevo_detalle(a, b):
    ninguno([t for t in a["tracks"] if t not in b["tracks"]], f"están los {len(a['tracks'])} temas (ahora {len(b['tracks'])})", "temas de la copia faltan")


def nuevo_escuchados(a, b):
    lista = lambda y: [(x["name"], x["artist"], x["date"]) for x in y["albums"]]  # noqa: E731
    anios = {y["year"]: lista(y) for y in b["years"]}
    cerrados = [y for y in a["years"] if y["year"] < int(ultimo_dia[:4])]
    for y in cerrados:
        antes, ahora = lista(y), anios.get(y["year"], [])
        cambian = [f"«{x[0]}» de {x[1]} ({x[2]})" for x in antes if x not in ahora] + [f"«{x[0]}» de {x[1]} ({x[2]}), de más" for x in ahora if x not in antes]
        ninguno(cambian or ([] if antes == ahora else ["otro orden"]), f"{y['year']}: los mismos {len(antes)} discos, con su fecha y en su orden", f"diferencias en {y['year']}, un año cerrado")


def nuevo_records(a, b):
    vacio = [k for k in a if k not in ("version", "generated_at") and a[k] and not b.get(k)]
    ninguno(vacio, "no está vacío", "récords quedaron vacíos")
    cambian = [k for k in b if k not in ("version", "generated_at") and b[k] != a.get(k)]
    print(f"    cambiaron {len(cambian)}: {', '.join(cambian) or '—'}")


if args.export_nuevo:
    try:
        ultimo_dia = cargar(args.respaldo, "history-stats.json")["years"][-1]["last_play"][:10]
    except Exception as e:  # noqa: BLE001
        paso(False, f"no pude leer el último día de la copia: {type(e).__name__}: {e}")
        sys.exit(1)
    print(f"el último día de la copia: {ultimo_dia}")
    for nombre, mirar in (("history-stats", nuevo_stats), ("history-days-local", nuevo_dias_local), ("history-track-plays", nuevo_temas),
                          ("history-artist-tracks", nuevo_artistas), ("history-skip-stats", nuevo_saltos), ("history-track-detail", nuevo_detalle),
                          ("history-listened-albums", nuevo_escuchados), ("history-records", nuevo_records)):
        print(nombre)
        try:
            mirar(cargar(args.respaldo, nombre + ".json"), cargar(args.datos, nombre + ".json"))
        except Exception as e:  # noqa: BLE001 — un archivo que falta, roto o con otra forma es un rojo, con su mensaje
            paso(False, f"no pude compararlo: {type(e).__name__}: {e}")
    if fallos:
        print(f"\n✗ {fallos} comprobaciones en rojo. Restaurá la copia sobre src/data/ y NO commitees ningún JSON.")
        sys.exit(1)
    print("\n✓ el export nuevo contiene todo lo de la copia.")
    sys.exit(0)

print("b. los totales")
try:
    viejo = cargar(args.respaldo, "history-stats.json")
    nuevo = cargar(args.datos, "history-stats.json")
except Exception as e:  # noqa: BLE001 — cualquier fallo de lectura es un rojo, con su mensaje
    paso(False, f"no pude leer history-stats.json: {e}")
    print(f"\n✗ {fallos} comprobaciones en rojo. Restaurá la copia y NO commitees ningún JSON.")
    sys.exit(1)
tv, tn = viejo["totals"], nuevo["totals"]
for campo, forzado in (("plays_raw", args.raw), ("plays_valid", args.valid), ("skip_pct", args.skip)):
    esperado = tv.get(campo) if forzado is None else forzado
    paso(tn.get(campo) == esperado, f"totals.{campo} = {tn.get(campo)} (esperado {esperado})")
paso(bool(tn.get("plays_raw")) and bool(tn.get("plays_valid")), "ninguno de los dos conteos del total es cero")

print("c. los años")
anios_v = [y["year"] for y in viejo["years"]]
anios_n = {y["year"]: y for y in nuevo["years"]}
paso(all(a in anios_n for a in anios_v), f"están los {len(anios_v)} años de la copia ({anios_v[0]}–{anios_v[-1]}); hay {sorted(anios_n)}")
for a in anios_v:
    y = anios_n.get(a)
    if not y:
        continue
    ceros = [c for c in ("plays", "min", "plays_raw") if c in y and not y[c]]
    paso(not ceros, f"{a}: plays={y.get('plays')} · min={y.get('min')} · plays_raw={y.get('plays_raw', '—')}" + (f" → EN CERO: {ceros}" if ceros else ""))

print("d. los otros siete JSON, sin `generated_at`")
for nombre in OTROS:
    try:
        a, b = cargar(args.respaldo, nombre), cargar(args.datos, nombre)
    except Exception as e:  # noqa: BLE001
        paso(False, f"{nombre}: no pude leerlo: {e}")
        continue
    a.pop("generated_at", None)
    b.pop("generated_at", None)
    d = diferencias(a, b)
    reglas = permitidas_en.get(nombre)
    if not reglas:
        paso(not d, f"{nombre}: " + ("idéntico" if not d else f"{len(d)} diferencias, p. ej. {[con_puntos(r) for r in d[:4]]}"))
        continue
    # La forma de la regla: el patrón va contra la ruta estricta (`totals["X"][6]`), que es
    # la que no se puede confundir con otra; y la raíz tiene que seguir siendo un objeto.
    fuera = [r for r in d if not r or not any(p.match(estricta(r)) for p in reglas)]
    paso(not fuera, f"{nombre}: {len(d)} rutas distintas, {len(d) - len(fuera)} permitidas por --permitir-en"
         + ("" if not fuera else f", {len(fuera)} NO permitidas, p. ej. {[estricta(r) for r in fuera[:6]]}"))

print("e. history-stats.json: qué cambió")
permitidas = [re.compile(r"^generated_at$"), re.compile(r"^version$")] + [re.compile("^" + r + "$") for r in args.permitir]
d = [con_puntos(r) for r in diferencias(viejo, nuevo)]
fuera = [r for r in d if not any(p.match(r) for p in permitidas)]
dentro = len(d) - len(fuera)
paso(not fuera, f"{len(d)} rutas distintas, {dentro} permitidas" + ("" if not fuera else f", {len(fuera)} NO permitidas, p. ej. {fuera[:6]}"))

if fallos:
    print(f"\n✗ {fallos} comprobaciones en rojo. Restaurá la copia sobre src/data/ y NO commitees ningún JSON.")
    sys.exit(1)
print("\n✓ el rehorneado cuadra con la copia.")
