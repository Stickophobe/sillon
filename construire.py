#!/usr/bin/env python3
"""Lit la bibliothèque Musique, rattache les singles à leur album et produit data.json.

Usage : construire.py [dump.json]
Sans argument, interroge l'app Musique via extraire.js (environ 40 s).

Fichiers tenus à jour :
- etat.json  : derniers compteurs bruts connus, par identifiant de morceau ;
- jours.json : écoutes nouvelles constatées chaque jour (écart entre deux passages) ;
- data.json  : ce que l'appli affiche.
"""
import datetime
import json
import os
import re
import subprocess
import sys
from collections import defaultdict

ICI = os.path.dirname(os.path.abspath(__file__))
SINGLE = re.compile(r"\s+-\s+(Single|EP)$", re.I)


def lire_bibliotheque():
    if len(sys.argv) > 1:
        return json.load(open(sys.argv[1]))
    sortie = subprocess.run(["osascript", "-l", "JavaScript", os.path.join(ICI, "extraire.js")],
                            capture_output=True, text=True, check=True, timeout=600)
    return json.loads(sortie.stdout)


def normaliser_titre(s):
    s = s.lower()
    s = re.sub(r"[\(\[](feat\.?|ft\.?|with|avec)[^\)\]]*[\)\]]", "", s)
    s = re.sub(r"[\(\[](single|radio) (version|edit)[\)\]]", "", s)
    s = re.sub(r"\s+-\s+(single|radio) (version|edit)$", "", s)
    return re.sub(r"[^\w]+", " ", s).strip()


def artiste_principal(r):
    a = r["albumArtist"] if r["albumArtist"] and r["albumArtist"].lower() not in ("various", "various artists") else r["artist"]
    a = re.split(r"\s+(feat\.?|ft\.?)\s+", a or "", flags=re.I)[0]
    return a.split(", ")[0].strip() or "Artiste inconnu"


def main():
    d = lire_bibliotheque()
    champs = [k for k in d if isinstance(d[k], list)]
    n = len(d["name"])
    rows = [{k: d[k][i] for k in champs} for i in range(n)]
    rows = [r for r in rows if r["mediaKind"] == "song"]
    par_id = {r["persistentID"]: r for r in rows}

    # 1. Rattacher chaque single ou EP à son morceau d'album, quand l'album est dans la bibliothèque.
    index = defaultdict(list)
    for r in rows:
        if not SINGLE.search(r["album"] or ""):
            index[(normaliser_titre(r["name"]), artiste_principal(r).lower())].append(r)
    cible = {}
    for r in rows:
        if SINGLE.search(r["album"] or ""):
            c = index.get((normaliser_titre(r["name"]), artiste_principal(r).lower()))
            if c:
                cible[r["persistentID"]] = max(c, key=lambda x: x["playedCount"])["persistentID"]

    # 2. Écoutes nouvelles depuis le dernier passage, imputées à aujourd'hui.
    chemin_etat, chemin_jours = os.path.join(ICI, "etat.json"), os.path.join(ICI, "jours.json")
    etat = json.load(open(chemin_etat)) if os.path.exists(chemin_etat) else None
    jours = json.load(open(chemin_jours)) if os.path.exists(chemin_jours) else {}
    actuel = {r["persistentID"]: r["playedCount"] for r in rows if r["playedCount"]}
    aujourdhui = datetime.date.today().isoformat()
    if etat is not None:
        jour = jours.setdefault(aujourdhui, {})
        for pid, c in actuel.items():
            ecart = c - etat.get(pid, 0)
            if ecart > 0:
                jour[pid] = jour.get(pid, 0) + ecart
        if not jour:
            del jours[aujourdhui]
    debut = (min(jours) if jours else aujourdhui) if etat is not None else aujourdhui
    if etat is not None and "_debut" in etat:
        debut = etat["_debut"]
    actuel_ecrit = dict(sorted(actuel.items()))
    actuel_ecrit["_debut"] = debut
    with open(chemin_etat, "w") as f:
        json.dump(actuel_ecrit, f, indent=0, ensure_ascii=False)
    with open(chemin_jours, "w") as f:
        json.dump(jours, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)

    # 3. Tables compactes pour l'appli (morceaux écoutés seulement, singles fondus dans l'album).
    artistes, albums, morceaux = [], [], []
    i_art, i_alb, i_mor = {}, {}, {}

    def idx_artiste(nom):
        if nom not in i_art:
            i_art[nom] = len(artistes)
            artistes.append(nom)
        return i_art[nom]

    def idx_album(r):
        nom = r["album"] or "Album inconnu"
        art = "Compilation" if r["compilation"] else artiste_principal(r)
        cle = (nom, art)
        if cle not in i_alb:
            i_alb[cle] = len(albums)
            albums.append([nom, idx_artiste(art), r["year"] or 0])
        return i_alb[cle]

    def idx_morceau(pid):
        if pid not in i_mor:
            r = par_id[pid]
            i_mor[pid] = len(morceaux)
            morceaux.append([r["name"], idx_artiste(artiste_principal(r)), idx_album(r),
                             round(r["duration"] or 0), 0, 0])
        return i_mor[pid]

    for r in sorted(rows, key=lambda x: -x["playedCount"]):
        if not r["playedCount"]:
            continue
        pid = r["persistentID"]
        m = morceaux[idx_morceau(cible.get(pid, pid))]
        m[4] += r["playedCount"]
        if pid in cible:
            m[5] += r["playedCount"]  # dont écoutes venues du single

    jours_sortie = {}
    for date, ecoutes in jours.items():
        agg = defaultdict(int)
        for pid, c in ecoutes.items():
            if pid in par_id:
                agg[idx_morceau(cible.get(pid, pid))] += c
        jours_sortie[date] = sorted(agg.items())

    data = {
        "genere": datetime.datetime.now().isoformat(timespec="minutes"),
        "debut": debut,
        "singlesRattaches": len(cible),
        "artistes": artistes,
        "albums": albums,
        "morceaux": morceaux,
        "jours": jours_sortie,
    }
    with open(os.path.join(ICI, "data.json"), "w") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(morceaux)} morceaux, {len(albums)} albums, {len(artistes)} artistes, "
          f"{len(cible)} singles rattachés, {len(jours)} jours suivis depuis le {debut}")


if __name__ == "__main__":
    main()
