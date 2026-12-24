#!/usr/bin/env python3
"""Los artistas excluidos, en los dos lados a los que `gen-stats.py` no llega (tanda 158).

    python3 scripts/excluidos.py export <carpeta nueva>
    python3 scripts/excluidos.py sugerencias

La lista es privada y la regla es la de `gen-stats.py` (se importa, no se copia). No imprime nombres.

export       Escribe los `Streaming_History_Audio_*.json` del export en <carpeta>, con el mismo nombre, las
             mismas filas y el mismo orden, sin las excluidas. Los podcasts y todo lo demás quedan.
             Por qué: «importar solo el detalle» de `#calendario` lee el export crudo en el navegador y no
             filtra a nadie (no puede tener la lista: el código es público). Se carga ESTA copia, nunca la de
             Spotify. El original solo se lee. Se niega si <carpeta> tiene algo adentro, o si está dentro de
             este repo, del privado o del propio export.

sugerencias  Saca de `src/data/listening-history.json` los discos de artistas de la lista que ya no están en
             `albums` de `history-track-plays.json` (o sea: correr DESPUÉS de hornear). Alimenta «Quizás
             escuchaste y no registraste» de `#listened` y `gen-stats.py` no lo genera.
             🔴 Ese archivo no se puede volver a generar: es lo único que se le saca, y las filas que quedan
             son idénticas y en el mismo orden.
"""
import glob
import importlib.util
import json
import os
import sys

_AQUI = os.path.dirname(os.path.abspath(__file__))
_spec = importlib.util.spec_from_file_location("gen_stats", os.path.join(_AQUI, "gen-stats.py"))
g = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(g)


def negarse(mensaje):
    print(f"✗ excluidos.py: {mensaje}", file=sys.stderr)
    print("  NO se escribió nada.", file=sys.stderr)
    sys.exit(2)


def lista():
    excluidos = g.cargar_excluidos()
    if excluidos is None:
        negarse(f"con FONOTECA_EXCLUIDOS={g.SIN_EXCLUIDOS} no hay nada que sacar.")
    return excluidos


def adentro(ruta, carpeta):
    ruta, carpeta = os.path.realpath(ruta), os.path.realpath(carpeta)
    return ruta == carpeta or ruta.startswith(carpeta + os.sep)


def modo_export(destino):
    privado = os.path.join(os.path.dirname(g._RAIZ), "fonoteca-migracion")
    for prohibida in (g._RAIZ, privado, g.HISTORY_DIR):
        if adentro(destino, prohibida):
            negarse(f"«{destino}» está dentro de «{prohibida}»: la copia del export no va ahí.")
    if os.path.lexists(destino) and not os.path.isdir(destino):
        negarse(f"«{destino}» existe y no es una carpeta.")
    if os.path.isdir(destino) and os.listdir(destino):
        negarse(f"«{destino}» ya tiene algo adentro.")
    excluidos = lista()
    archivos = sorted(glob.glob(os.path.join(g.HISTORY_DIR, "Streaming_History_Audio_*.json")))
    if len(archivos) < g.MIN_ARCHIVOS_AUDIO:
        negarse(f"hay {len(archivos)} archivo(s) de audio en «{g.HISTORY_DIR}» y hacen falta al menos {g.MIN_ARCHIVOS_AUDIO}.")
    # Todo leído y comprobado antes de escribir el primero.
    copias, todas_fuera, total = [], [], 0
    for f in archivos:
        with open(f, encoding="utf-8") as fh:
            filas = json.load(fh)
        quedan, fuera = g.separar_excluidas(filas, excluidos)
        copias.append((os.path.basename(f), quedan))
        todas_fuera += fuera
        total += len(filas)
    g.exigir_que_aparezcan(todas_fuera, excluidos)
    os.makedirs(destino, exist_ok=True)
    for nombre, quedan in copias:
        with open(os.path.join(destino, nombre), "w", encoding="utf-8") as fh:
            json.dump(quedan, fh, separators=(",", ":"), ensure_ascii=False)
    print(f"OK → {destino}: {len(copias)} archivos, {total - len(todas_fuera):,} filas de {total:,} "
          f"({len(todas_fuera):,} excluidas)")


def modo_sugerencias():
    excluidos = lista()
    ruta = os.path.join(g._DATA_DIR, "listening-history.json")
    with open(ruta, encoding="utf-8") as fh:
        crudo = fh.read()
    datos = json.loads(crudo)
    with open(os.path.join(g._DATA_DIR, "history-track-plays.json"), encoding="utf-8") as fh:
        siguen = {g.album_key(a[0], a[1]) for a in json.load(fh)["albums"]}  # la clave con la que se armó `albums`

    def texto(d):
        return json.dumps(d, separators=(",", ":"), ensure_ascii=False)

    # Si no se reescribe igual, reescribirlo cambiaría más que las filas que se sacan.
    if texto(datos) != crudo:
        negarse("listening-history.json no se reescribe byte a byte igual.")
    artistas = set(excluidos["artistas"])
    antes = datos["albums"]
    datos["albums"] = [a for a in antes if a["ar"] not in artistas or g.album_key(a["a"], a["ar"]) in siguen]
    sacadas = len(antes) - len(datos["albums"])
    if sacadas:
        with open(ruta, "w", encoding="utf-8") as fh:
            fh.write(texto(datos))
    print(f"OK → {ruta}: {sacadas} filas afuera, quedan {len(datos['albums']):,}")


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "export":
        modo_export(sys.argv[2])
    elif sys.argv[1:] == ["sugerencias"]:
        modo_sugerencias()
    else:
        print("uso: excluidos.py export <carpeta nueva> | sugerencias", file=sys.stderr)
        sys.exit(2)
