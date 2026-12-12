"""Remplit cache/artistes.json (photos Deezer) en parallèle, sans dépasser ~8 requêtes/s."""
import json, os, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
sys.argv.append("--")  # construire.py ne doit pas lire nos arguments
import construire as c
data = json.load(open("data.json"))
noms = sorted({a[0] for a in data["artistes"] if a[0] != "Artiste inconnu"})
cache = c.charger("cache/artistes.json", {})
a_faire = [n for n in noms if n not in cache]
verrou, dernier = threading.Lock(), [0.0]
def un(n):
    with verrou:
        attente = dernier[0] + 0.125 - time.time()
        if attente > 0: time.sleep(attente)
        dernier[0] = time.time()
    local = {}
    c.photo_artiste.__globals__["time"].sleep  # noqa
    r = c.photo_artiste(local, n)
    return n, local.get(n)
with ThreadPoolExecutor(6) as ex:
    for k, (n, v) in enumerate(ex.map(un, a_faire)):
        if v is not None: cache[n] = v
        if k % 500 == 0:
            c.ecrire("cache/artistes.json", cache, compact=False); print(k, len(a_faire), flush=True)
c.ecrire("cache/artistes.json", cache, compact=False)
print("photos :", sum(1 for v in cache.values() if v), "sur", len(cache))
