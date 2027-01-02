#!/usr/bin/env python3
"""Lit la bibliothèque Musique, applique les règles de comptage et produit data.json.

Usage : construire.py [dump.json] [--sans-reseau]
Sans dump, interroge l'app Musique via extraire.js (environ 40 s).

Règles (décidées le 12/12/2026) :
- un morceau est une « œuvre » : même titre (sans « feat. », « remaster », « album version »)
  et même artiste principal, quel que soit le disque ; ses écoutes ne comptent qu'une fois
  dans les totaux, le top morceaux et le top artistes ;
- chaque disque (album, EP, single) qui contient l'œuvre en reçoit toutes les écoutes ;
- radio edits, remixes et lives sont des œuvres à part ; les disques en concert, mixés ou réenregistrés
  dont les titres ne le disent pas sont déclarés dans lives.json ;
- même titre et même artiste ne suffisent pas : si les durées s'écartent trop (voir « tolerance »),
  ce sont deux enregistrements, donc deux œuvres (décision du 02/01/2027, « Bonfire » de Knife Party) ;
- les étoiles ne sont que lues : jamais posées ni retirées ici (décision du 23/12/2026) ;
- une édition deluxe ne reçoit que les œuvres absentes de l'album d'origine ; si l'album
  d'origine n'est pas dans la bibliothèque, on le retrouve dans le catalogue Apple et on le
  crée « virtuel » (à ajouter à la bibliothèque) ;
- un morceau à plusieurs artistes (« A & B », « A, B », « feat. C ») compte entièrement pour
  chacun, sauf si aucun des noms n'existe seul dans la bibliothèque (groupe : « Simon & Garfunkel »).

Fichier tenu à la main ou par fusionner.py : heritage.json (écoutes d'anciens fichiers remplacés).
Fichiers tenus à jour : etat.json, jours.json (écoutes nouvelles par jour), data.json,
rapport.json (cas particuliers), cache/ (catalogue Apple, photos d'artistes), pochettes/.
"""
import datetime
import hashlib
import json
import os
import re
import subprocess
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from collections import defaultdict

ICI = os.path.dirname(os.path.abspath(__file__))
RESEAU = "--sans-reseau" not in sys.argv
ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]

SUFFIXE = re.compile(r"\s+-\s+(Single|EP)$", re.I)
MOTS_DELUXE = r"deluxe|expanded|bonus|special edition|édition|edition|anniversary|collector|réédition|reloaded|extended|complete|remaster"
DELUXE_PAR = re.compile(r"\s*[\(\[][^\)\]]*(?:" + MOTS_DELUXE + r")[^\)\]]*[\)\]]", re.I)
DELUXE_FIN = re.compile(r"\s+(?:deluxe|reloaded|(?:é|e)dition \w+)$", re.I)
SEPARATEURS = re.compile(r"\s*(?:,(?!\s*(?:Jr|Sr)\b\.?)|&|\bx\b|\bvs\.?|\bversus\b|\bfeat\.?|\bft\.?|\bfeaturing\b|\bwith\b)\s+|\s+/\s+", re.I)
BEST_OF = re.compile(r"\b(?:best of|greatest|hits|essential|anthology|the very best|collection|singles)\b", re.I)
PAS_ORIGINAL = re.compile(r"essential|best of|greatest|hits|soundtrack|anthology|collection|motion picture|\blive\b", re.I)
FAIBLES = re.compile(r"\s+(?:and|et|\+)\s+", re.I)
RECUEILS = {"miscellaneous", "remixes", "remix", "album inconnu", "unknown album"}
FEAT_TITRE = re.compile(r"[\(\[](?:feat\.?|ft\.?|featuring|with|avec)\s+([^\)\]]+)[\)\]]", re.I)


LIGATURES = str.maketrans({"œ": "oe", "æ": "ae", "ł": "l", "đ": "d", "ß": "ss"})


def plat(s):
    """Texte réduit à ses lettres et chiffres, sans accents. Les autres alphabets sont gardés, et un
    nom fait seulement de symboles (« ♠ », « ∞ ») reste tel quel : sinon tous auraient la même clé vide."""
    brut = unicodedata.normalize("NFKD", s or "").lower().translate(LIGATURES)
    net = "".join(c for c in brut if not unicodedata.combining(c))
    return re.sub(r"[^\w]+", " ", net).strip() or re.sub(r"\s+", " ", s or "").strip()


# Titres passe-partout : d'un disque à l'autre, ce sont des morceaux différents.
PASSE_PARTOUT = re.compile(r"^(?:intro|introduction|outro|interlude|untitled|prelude|prologue|epilogue|skit|id)(?: \d+)?$|\bskit$")


def tolerance(cle, duree):
    """Écart de durée (s) admis entre deux éditions d'un même enregistrement : silence de fin, fondu,
    pressage. 8 % de la durée, entre 3 et 12 s ; 2 s pour les titres passe-partout, 4 s pour les lives
    (deux concerts donnent souvent des durées proches)."""
    if PASSE_PARTOUT.search(cle):
        return 2
    return 4 if re.search(r"\blive\b", cle) else min(12, max(3, 0.08 * duree))


# Mentions qui ne changent pas l'enregistrement : provenance (« [From GTAVI: Original Score] »,
# « (From the Motion Picture …) »), piste bonus, mix original. « Original Version » et « Single
# Version » restent à part (chez Michael Jackson, l'original diffère vraiment de la version d'Xscape).
NEUTRE = re.compile(r"\s*[\(\[](?:from\b[^\)\]]*|bonus track|original mix|original)[\)\]]|\s+-\s+from\b.*$", re.I)


def titre_net(s):
    return re.sub(r"\s{2,}", " ", NEUTRE.sub("", FEAT_TITRE.sub("", s or ""))).strip()


def cle_titre(s):
    s = titre_net(s)
    s = re.sub(r"[\(\[][^\)\]]*remaster[^\)\]]*[\)\]]", "", s, flags=re.I)
    s = re.sub(r"\s+-\s+.*remaster.*$", "", s, flags=re.I)
    s = re.sub(r"[\(\[]album version[\)\]]|\s+-\s+album version$", "", s, flags=re.I)
    return plat(s)


def base_deluxe(nom):
    b = DELUXE_PAR.sub("", nom)
    b = DELUXE_FIN.sub("", b).strip()
    return b if b and b != nom.strip() else None


def lire_bibliotheque():
    if ARGS:
        return json.load(open(ARGS[0]))
    sortie = subprocess.run(["osascript", "-l", "JavaScript", os.path.join(ICI, "extraire.js")],
                            capture_output=True, text=True, check=True, timeout=600)
    return json.loads(sortie.stdout)


def charger(nom, defaut):
    p = os.path.join(ICI, nom)
    return json.load(open(p)) if os.path.exists(p) else defaut


def ecrire(nom, obj, compact=True):
    p = os.path.join(ICI, nom)
    os.makedirs(os.path.dirname(p), exist_ok=True)
    with open(p, "w") as f:
        if compact:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"), sort_keys=True)
        else:
            json.dump(obj, f, ensure_ascii=False, indent=1, sort_keys=True)


def http_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "sillon-stats/1.0"})
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.load(r)


# ---------------------------------------------------------------- catalogue Apple (deluxe)
def chercher_origine(cache, artiste, base):
    cle = f"{artiste}|{base}"
    if cle in cache or not RESEAU:
        return cache.get(cle)
    res = None
    try:
        q = urllib.parse.urlencode({"term": f"{artiste} {base}", "entity": "album", "country": "fr", "limit": 25})
        albums = http_json("https://itunes.apple.com/search?" + q)["results"]
        def filtre(liste):
            return [a for a in liste if plat(a.get("collectionName")) == plat(base)
                    and plat(artiste).split(" ")[0] in plat(a.get("artistName"))]
        bons = filtre(albums)
        if not bons:
            time.sleep(3)
            q = urllib.parse.urlencode({"term": base, "entity": "album", "attribute": "albumTerm", "country": "fr", "limit": 50})
            bons = filtre(http_json("https://itunes.apple.com/search?" + q)["results"])
        if bons:
            a = max(bons, key=lambda x: x.get("trackCount", 0))
            time.sleep(3)
            pistes = http_json(f"https://itunes.apple.com/lookup?id={a['collectionId']}&entity=song&country=fr")["results"]
            res = {"nom": a["collectionName"], "annee": int((a.get("releaseDate") or "0")[:4] or 0),
                   "pochette": (a.get("artworkUrl100") or "").replace("100x100bb", "300x300bb"),
                   "titres": [p["trackName"] for p in pistes if p.get("wrapperType") == "track"]}
        time.sleep(3)
    except Exception as e:
        print("catalogue :", artiste, base, e, file=sys.stderr)
        return None  # on réessaiera au prochain passage
    cache[cle] = res
    return res


def photo_artiste(cache, nom):
    if nom in cache or not RESEAU:
        return cache.get(nom)
    try:
        q = urllib.parse.urlencode({"q": nom, "limit": 5})
        data = http_json("https://api.deezer.com/search/artist?" + q).get("data", [])
        exact = [a for a in data if plat(a["name"]) == plat(nom)]
        a = exact[0] if exact else None
        cache[nom] = a["picture_medium"] if a and "/artist//" not in a["picture_medium"] else ""
        time.sleep(0.12)
    except Exception as e:
        print("photo :", nom, e, file=sys.stderr)
        return None
    return cache[nom]


# ---------------------------------------------------------------- pochettes locales
def extraire_pochettes(demandes):
    """demandes : {fichier: persistentID d'un morceau de l'album}. Écrit pochettes/<fichier>."""
    dossier = os.path.join(ICI, "pochettes")
    os.makedirs(dossier, exist_ok=True)
    manquantes = {f: pid for f, pid in demandes.items() if not os.path.exists(os.path.join(dossier, f))}
    if not manquantes:
        return
    brut = os.path.join(ICI, "cache", "brut")
    os.makedirs(brut, exist_ok=True)
    liste = os.path.join(ICI, "cache", "a-extraire.txt")
    with open(liste, "w") as f:
        for fic, pid in manquantes.items():
            f.write(f"{pid}\t{os.path.join(brut, fic)}\n")
    subprocess.run(["osascript", os.path.join(ICI, "pochettes.applescript"), liste], timeout=3600)
    for fic in manquantes:
        src = os.path.join(brut, fic)
        if os.path.exists(src) and os.path.getsize(src) > 0:
            subprocess.run(["sips", "-s", "format", "jpeg", "-s", "formatOptions", "70", "-Z", "160",
                            src, "--out", os.path.join(dossier, fic)], capture_output=True)
            os.remove(src)
        else:
            open(os.path.join(dossier, fic), "wb").close()  # vide = pas de pochette, ne pas réessayer


def main():
    d = lire_bibliotheque()
    champs = [k for k in d if isinstance(d[k], list)]
    rows = [{k: d[k][i] for k in champs} for i in range(len(d["name"]))]
    rows = [r for r in rows if r["mediaKind"] == "song"]
    par_pid = {r["persistentID"]: r for r in rows}
    rapport = {"genere": datetime.datetime.now().isoformat(timespec="minutes")}

    # 0. Écoutes héritées (heritage.json) : Musique n'accepte pas durablement un compteur écrit à la
    # main sur un morceau Apple Music, les écoutes d'un ancien fichier remplacé vivent donc ici.
    # Elles comptent dans les totaux « depuis toujours », jamais dans un jour. Si l'entrée nomme son
    # ancien fichier (« ancien_pid »), elle ne compte qu'une fois celui-ci sorti de la bibliothèque.
    for r in rows:
        r["compteur"] = r["playedCount"]  # valeur lue dans Musique, seule base du suivi quotidien
    successeur, heritage, orphelins, connus = {}, {"comptees": 0, "en_attente": 0}, [], {}
    for pid, h in charger("heritage.json", {}).items():
        ancien = h.get("ancien_pid")
        if ancien:
            connus[ancien] = h["ecoutes"]  # s'il revenait d'iCloud, pas de faux pic d'écoutes
        if ancien in par_pid:
            heritage["en_attente"] += h["ecoutes"]
            continue
        if ancien:
            successeur[ancien] = pid
        if pid not in par_pid:
            orphelins.append(f"{h['morceau']} ({h['ecoutes']} écoutes)")
            continue
        r = par_pid[pid]
        r["playedCount"] += h["ecoutes"]
        heritage["comptees"] += h["ecoutes"]
        if h.get("ajout_origine") and h["ajout_origine"] < (r.get("dateAdded") or "9"):
            r["dateAdded"] = h["ajout_origine"]
    rapport["ecoutes_heritees"] = heritage
    rapport["heritage_sans_morceau"] = orphelins

    # 1. Artistes : noms existant seuls dans la bibliothèque.
    seuls = {plat(r["artist"]) for r in rows} | {plat(r["albumArtist"]) for r in rows if r["albumArtist"]}

    groupes_gardes = defaultdict(int)
    # Groupes : noms à séparateur dont aucune partie n'existe seule (« Polo & Pan »), à protéger.
    groupes = set()
    for n in {r["artist"] for r in rows} | {r["albumArtist"] for r in rows if r["albumArtist"]}:
        parts = [p for p in SEPARATEURS.split(n) if p.strip()]
        if len(parts) > 1 and not any(plat(p) in seuls for p in parts):
            groupes.add(n)
    # Groupes déclarés à la main (groupes.json) : protégés même quand une partie existe seule ou que
    # le nom apparaît tel quel (« Justice & King Gizzard & The Lizard Wizard »).
    manuels = {plat(n): n for n in charger("groupes.json", {}).get("groupes", [])}
    for r in rows:
        for n in (r["artist"], r["albumArtist"]):
            for g in manuels.values():
                if n and plat(g) in plat(n):
                    # graphie réelle dans la bibliothèque (casse, espaces)
                    m = re.search(re.escape(g), n, re.I)
                    if m:
                        groupes.add(m.group(0))
    groupes = sorted(groupes, key=len, reverse=True)

    def decouper(nom):
        nom = FEAT_TITRE.sub(lambda m: " feat. " + m.group(1), (nom or "")).strip()
        proteges = {}
        for g in groupes:
            if g in nom and g != nom:
                jeton = f"§{len(proteges)}§"
                proteges[jeton] = g
                nom = nom.replace(g, jeton)
        parts = [proteges.get(p.strip(), p.strip()) for p in SEPARATEURS.split(nom) if p.strip()]
        nom = proteges.get(nom, nom)
        if plat(nom) in manuels:
            return [nom]
        if not (len(parts) > 1 and any(plat(p) in seuls or p in groupes for p in parts)):
            if len(parts) > 1:
                groupes_gardes[nom] += 1
            parts = [nom] if nom else []
        # Séparateurs faibles (« and », « et », « + ») : on ne coupe que si chaque morceau du nom
        # existe seul (« Oscar and the Wolf », « Cactus et Mammuth » restent entiers).
        res = []
        for p in parts:
            p = proteges.get(p, p)
            if plat(p) in manuels:
                res.append(p)
                continue
            sous = [x.strip() for x in FAIBLES.split(p) if x.strip()]
            res.extend(sous if len(sous) > 1 and all(plat(x) in seuls for x in sous) else [p])
        return res

    # Duo déclaré séparé par un invité dans le crédit (« Dimitri Vegas, MOGUAI & Like Mike ») :
    # quand toutes ses parties sont présentes, elles sont recollées.
    duos = []
    for g in manuels.values():
        parts = [plat(x) for x in re.split(r"\s*(?:&|,|\band\b|\bet\b|\+)\s*", g) if x.strip()]
        if len(parts) > 1:
            duos.append((g, parts))

    def recoller(noms):
        for g, parts in duos:
            pl = [plat(n) for n in noms]
            if all(p in pl for p in parts):
                k = min(pl.index(p) for p in parts)
                noms = [n for n in noms if plat(n) not in parts]
                noms.insert(k, g)
        return noms

    def artistes_du_morceau(r):
        noms = recoller(decouper(r["artist"]))
        for m in FEAT_TITRE.finditer(r["name"] or ""):
            invites = [m.group(1)] if plat(m.group(1)) in manuels else re.split(r"\s*(?:,|&|\bet\b|\band\b)\s*", m.group(1))
            for p in invites:
                if p.strip():
                    noms.append(p.strip())
        vus, res = set(), []
        for n in noms or ["Artiste inconnu"]:
            if plat(n) not in vus:
                vus.add(plat(n))
                res.append(n)
        return res

    def artiste_album(r):
        a = r["albumArtist"] or ""
        if plat(a) in ("various", "various artists", "multi interpretes", "artistes divers"):
            return "Compilation"
        if not a and r["compilation"]:
            return "Compilation"
        return a or r["artist"] or ""

    # 2. Œuvres.
    # Deux provenances différentes pour un même titre (Yiruma « Variation on a Theme (From "Dance") »
    # et « (From "Far Away") », ou les « ID » non identifiés) sont deux morceaux : on garde alors la mention.
    FROM = re.compile(r"[\(\[]\s*(from\b[^\)\]]*)[\)\]]|\s-\s(from\b.*)$", re.I)
    provenances = defaultdict(set)
    for r in rows:
        m = FROM.search(r["name"] or "")
        provenances[(cle_titre(r["name"]), plat(artistes_du_morceau(r)[0]))].add(plat(m.group(1) or m.group(2)) if m else "")
    ambigus = {k for k, v in provenances.items() if len(v - {""}) > 1 or k[0] == "id"}
    # Disques dont les morceaux sont d'autres enregistrements que ceux du studio sans que leurs titres
    # le disent : concerts (« A Cross the Universe »), mix enchaînés, réenregistrements. Œuvres à part
    # (lives.json : artiste, album, et mention à afficher si ce n'est pas « live »).
    lives = {(plat(x[0]), plat(x[1])): (x[2] if len(x) > 2 else "live") for x in charger("lives.json", {}).get("disques", [])}

    def cle_disque(r):
        return (plat(artiste_album(r)), plat(r["album"]))

    # Un seul morceau d'un disque par ailleurs normal (« Somebody to Love » en concert sur
    # « Greatest Hits III ») : lives.json, « morceaux » (artiste, album, titre, mention).
    lives_morceaux = {(plat(x[0]), plat(x[1]), cle_titre(x[2])): (x[3] if len(x) > 3 else "live")
                      for x in charger("lives.json", {}).get("morceaux", [])}

    def mention_de(r):
        return lives.get(cle_disque(r)) or lives_morceaux.get(cle_disque(r) + (cle_titre(r["name"]),))

    artistes_de = {r["persistentID"]: artistes_du_morceau(r) for r in rows}

    def cle_base(r):
        cle = (cle_titre(r["name"]), plat(artistes_de[r["persistentID"]][0]))
        return (plat(FEAT_TITRE.sub("", r["name"] or "")), cle[1]) if cle in ambigus else cle

    # Même titre et même artiste : séparés en enregistrements distincts d'après la durée. Sur un même
    # disque, deux pistes de numéros différents et de durées différentes sont toujours deux morceaux
    # (premier et troisième mouvements « Allegro » d'un concerto).
    meme_titre = defaultdict(list)
    for r in rows:
        cle = cle_base(r)
        meme_titre[cle + ((cle_disque(r)[1],) if mention_de(r) else ())].append(r)
    cle_de = {}
    for cle, rs in meme_titre.items():
        paquets = []
        for r in sorted(rs, key=lambda x: (x["duration"] or 0, x["persistentID"])):
            t = r["duration"] or 0
            place = (r["discNumber"] or 1, r["trackNumber"])

            def accepte(paquet):
                if t - (paquet[-1]["duration"] or 0) > tolerance(cle[0], t):
                    return False
                return not any(r["trackNumber"] and x["trackNumber"] and cle_disque(x) == cle_disque(r)
                               and (x["discNumber"] or 1, x["trackNumber"]) != place
                               and abs(t - (x["duration"] or 0)) > 0.5 for x in paquet)
            paquet = next((p for p in reversed(paquets) if accepte(p)), None)
            if paquet is None:
                paquet = []
                paquets.append(paquet)
            paquet.append(r)
        for n, paquet in enumerate(paquets):
            for r in paquet:
                cle_de[r["persistentID"]] = cle + (n,)

    oeuvres, i_oeuvre, oeuvre_de = [], {}, {}
    versions = defaultdict(set)  # même titre et même artiste, enregistrements différents
    for r in sorted(rows, key=lambda x: -x["playedCount"]):
        arts = artistes_de[r["persistentID"]]
        cle, base = cle_de[r["persistentID"]], cle_base(r)
        titre = (titre_net(r["name"]) if base[0] == cle_titre(r["name"]) else FEAT_TITRE.sub("", r["name"]).strip()) or r["name"]
        mention = mention_de(r)
        if mention and not re.search(r"\b" + re.escape(mention) + r"\b", titre, re.I):
            titre += f" ({mention})"
        if cle not in i_oeuvre:
            i_oeuvre[cle] = len(oeuvres)
            versions[base].add(len(oeuvres))
            oeuvres.append({"titre": titre, "artistes": arts, "base": base,
                            "duree": round(r["duration"] or 0), "total": 0, "date": "", "ajout": "", "disques": set()})
        w = i_oeuvre[cle]
        oeuvre_de[r["persistentID"]] = w
        o = oeuvres[w]
        o["total"] += r["playedCount"]
        if r["playedDate"] and r["playedDate"] > o["date"]:
            o["date"] = r["playedDate"]
        if r.get("dateAdded") and (not o["ajout"] or r["dateAdded"] < o["ajout"]):
            o["ajout"] = r["dateAdded"]  # première entrée du morceau dans la bibliothèque

    # 3. Disques de la bibliothèque.
    disques, i_disque = [], {}
    egares = defaultdict(int)
    for r in rows:
        cle = (r["album"] or "Album inconnu", artiste_album(r))
        # Morceau égaré : un recueil fait main a pris le nom du seul de ses morceaux reconnu par
        # Apple Music (« Bolt - Single » d'Overthrill, « D.O.E.S - EP » d'Arrow et ses remixes de
        # Breakbot). Les autres, sans équivalent au catalogue (« unknown ») ni numéro de piste,
        # retournent dans le recueil « Miscellaneous » de l'artiste.
        if (r["cloudStatus"] == "unknown" and not r["trackNumber"] and not r["trackCount"]
                and plat(cle[0]) not in RECUEILS):
            egares[cle] += 1
            cle = ("Miscellaneous", cle[1])
        if cle not in i_disque:
            nom = cle[0]
            m = SUFFIXE.search(nom)
            if m:
                genre = "S" if m.group(1).lower() == "single" else "E"
            elif 1 <= (r["trackCount"] or 0) <= 3:
                genre = "S"
            elif 4 <= (r["trackCount"] or 0) <= 6:
                genre = "E"
            else:
                genre = "A"
            i_disque[cle] = len(disques)
            disques.append({"nom": nom, "artiste": cle[1], "annee": r["year"] or 0, "genre": genre,
                            "oeuvres": set(), "brut": defaultdict(int), "pid": None, "virtuel": False, "pochette": "", "deluxe": None,
                            "pids": {}, "lignes": 0, "sans_total": 0, "pistes_max": 0, "annee_max": 0, "pid_poch": None, "ordre_poch": None})
        disque = disques[i_disque[cle]]
        w = oeuvre_de[r["persistentID"]]
        ancien = disque["pids"].get(w)
        # Version mise en playlist : jamais une version « removed » (supprimée d'iCloud) s'il en existe
        # une autre, car une playlist qui en contient une ne se synchronise plus (38 Skrillex, 12/2026).
        def _poids(x):
            return (x.get("cloudStatus") != "removed", x["playedCount"])
        if ancien is None or _poids(r) > _poids(par_pid[ancien]):
            disque["pids"][w] = r["persistentID"]
        disque["oeuvres"].add(oeuvre_de[r["persistentID"]])
        disque["brut"][oeuvre_de[r["persistentID"]]] += r["playedCount"]
        if disque["pid"] is None or r["playedCount"] > par_pid[disque["pid"]]["playedCount"]:
            disque["pid"] = r["persistentID"]
        disque["lignes"] += 1
        disque["annee_max"] = max(disque["annee_max"], r["year"] or 0)  # compilation : année du plus récent
        disque["sans_total"] += not r["trackCount"] and not r["trackNumber"]
        disque["pistes_max"] = max(disque["pistes_max"], r["trackCount"] or 0)
        # Pochette : celle de la première piste (le morceau le plus écouté peut porter la pochette
        # de son single, cas de « Waters of Nazareth » sur « † » de Justice).
        ordre = (r["discNumber"] or 1, r["trackNumber"] or 999, -r["playedCount"])
        if disque["ordre_poch"] is None or ordre < disque["ordre_poch"]:
            disque["ordre_poch"], disque["pid_poch"] = ordre, r["persistentID"]

    # 3 bis. Recueils faits main qui ne correspondent à aucun disque réel (genre X, hors classement
    #    des disques ; leurs morceaux comptent toujours pour les morceaux et les artistes) :
    #    « Miscellaneous », « Remixes », « Album inconnu ». Ses autres albums importés (CD, fichiers),
    #    même renommés par Apple Music, restent des disques (décision du 15/12/2026).
    recueils = []
    for x in disques:
        if plat(x["nom"]) in RECUEILS:
            x["genre"] = "X"
            recueils.append(f"{x['artiste']} : {x['nom']} ({x['lignes']} morceaux)")

    # 3 ter. Doublons (« Haunted House » et « Haunted House - EP » de Knife Party, deux éditions
    #    d'une même compilation de remixes) : même artiste et même nom une fois retirés le suffixe,
    #    la ponctuation et « the », ou exactement les mêmes œuvres (3 au moins). Fusionnés dans le
    #    disque le plus complet ; l'autre est vidé (ignoré par l'appli).
    def nom_court(n):
        return re.sub(r"\bthe\b", " ", plat(SUFFIXE.sub("", n))).split()
    doublons = []
    groupes_d = defaultdict(list)
    for k, x in enumerate(disques):
        if x["genre"] != "X":
            groupes_d[("n", plat(x["artiste"]), " ".join(nom_court(x["nom"])))].append(k)
    for k, x in enumerate(disques):
        if x["genre"] != "X" and len(x["oeuvres"]) >= 3:
            groupes_d[("c", plat(x["artiste"]), tuple(sorted(x["oeuvres"])))].append(k)
    absorbe = {}
    def racine(k):
        while k in absorbe:
            k = absorbe[k]
        return k
    # Album importé renommé en single ou EP par Apple Music (« Time Is Running Out - Single » de
    # Muse = son CD d'« Absolution ») : plus de morceaux que le format n'en permet, contenus à 80 %
    # dans un album du même artiste.
    for k, x in enumerate(disques):
        m = SUFFIXE.search(x["nom"])
        if x["genre"] == "X" or not m or len(x["oeuvres"]) < (5 if m.group(1).lower() == "single" else 7):
            continue
        cand = [j for j, y in enumerate(disques) if j != k and y["genre"] == "A" and plat(y["artiste"]) == plat(x["artiste"])
                and len(y["oeuvres"]) >= len(x["oeuvres"]) and len(y["oeuvres"] & x["oeuvres"]) >= 0.8 * len(x["oeuvres"])]
        if cand:
            groupes_d[("r", k)] = [max(cand, key=lambda j: len(disques[j]["oeuvres"] & x["oeuvres"])), k]
    for ks in groupes_d.values():
        ks = sorted({racine(k) for k in ks}, key=lambda k: (-len(disques[k]["oeuvres"]), bool(SUFFIXE.search(disques[k]["nom"])), -disques[k]["lignes"]))
        for k in ks[1:]:
            garde, x = disques[ks[0]], disques[k]
            garde["oeuvres"] |= x["oeuvres"]
            for w, n in x["brut"].items():
                garde["brut"][w] += n
            for w, pid in x["pids"].items():
                if w not in garde["pids"] or par_pid[pid]["playedCount"] > par_pid[garde["pids"][w]]["playedCount"]:
                    garde["pids"][w] = pid
            x["oeuvres"], x["genre"] = set(), "X"
            absorbe[k] = ks[0]
            doublons.append(f"{x['artiste']} : « {x['nom']} » fusionné dans « {garde['nom']} »")

    # 4. Éditions deluxe et remasters : ne garder que les œuvres propres, quand l'album d'origine
    #    est dans la bibliothèque. Si je n'ai que la deluxe, c'est mon album : elle compte en entier
    #    (décision du 12/12/2026 : plus d'album d'origine « virtuel » tiré du catalogue).
    origines_virtuelles, deluxe_sans_origine, deluxe_par_contenu = [], [], []
    originales = [set(x["oeuvres"]) for x in disques]  # avant toute soustraction
    par_nom = defaultdict(list)
    par_artiste = defaultdict(list)
    for k, disque in enumerate(disques):
        par_nom[(plat(disque["nom"]), plat(disque["artiste"]))].append(k)
        if disque["genre"] == "A":
            par_artiste[plat(disque["artiste"])].append(k)
    for k in range(len(disques)):
        dx = disques[k]
        if dx["genre"] != "A":
            continue
        base = base_deluxe(dx["nom"])
        orig = [j for j in par_nom.get((plat(base), plat(dx["artiste"])), []) if j != k] if base else []
        if not orig:
            # Deluxe sans mention dans le titre (« PLANET GOLD » contient « PLANET ») : un autre
            # album du même artiste, d'au moins 3 morceaux, inclus à 80 % ou plus dans celui-ci.
            moi = originales[k]
            cand = [j for j in par_artiste[plat(dx["artiste"])] if j != k and len(originales[j]) >= 3
                    and len(originales[j]) < len(moi) and len(originales[j] & moi) >= 0.8 * len(originales[j])
                    and not base_deluxe(disques[j]["nom"])  # l'album marqué « deluxe » n'est pas l'original
                    and not PAS_ORIGINAL.search(disques[j]["nom"])  # ni un best of, une BO ou un live
                    and not (dx["annee"] and disques[j]["annee"] and dx["annee"] < disques[j]["annee"])]  # pas plus ancien
            if cand:
                orig = [max(cand, key=lambda j: len(originales[j]))]
                deluxe_par_contenu.append(f"{dx['artiste']} : « {dx['nom']} » prolonge « {disques[orig[0]]['nom']} »")
        if orig:
            dx["deluxe"] = disques[orig[0]]["nom"]
            dx["oeuvres"] -= originales[orig[0]]
        elif base:
            deluxe_sans_origine.append(f"{dx['artiste']} : {dx['nom']}")

    # Best of (« Curtain Call: The Hits ») : même logique que les deluxe, ils ne gardent que les
    # morceaux qui ne figurent sur aucun album ni EP « normal » de la bibliothèque. Les singles ne
    # comptent pas : les inédits d'un best of sortent souvent aussi en single.
    best_of = []
    # Best of sans mot-clé dans le titre (« Curtain Call 2 » d'Eminem) : un album dont la moitié au
    # moins des œuvres se trouve déjà sur deux autres albums ou EP « normaux » du même artiste, ou
    # plus (un album normal ne partage ses morceaux qu'avec ses singles ou sa deluxe).
    present_sur = defaultdict(set)
    for k, x in enumerate(disques):
        if x["genre"] in "AE" and not BEST_OF.search(x["nom"]) and not PAS_ORIGINAL.search(x["nom"]) and not x["deluxe"]:
            for w in originales[k]:
                present_sur[w].add(k)
    best_contenu = set()
    for k, x in enumerate(disques):
        if x["genre"] != "A" or BEST_OF.search(x["nom"]) or x["deluxe"] or len(originales[k]) < 6:
            continue
        sources = defaultdict(int)
        for w in originales[k]:
            for j in present_sur[w]:
                # La source doit être plus ancienne : un best of reprend des albums déjà parus
                # (sinon « Thriller » passerait pour une compilation de « HIStory »).
                if j != k and plat(disques[j]["artiste"]) == plat(x["artiste"]) and 0 < disques[j]["annee"] < x["annee_max"]:
                    sources[j] += 1
        vraies = [j for j, n in sources.items() if n >= 2]
        couvert = sum(1 for w in originales[k] if any(j in vraies for j in present_sur[w]))
        if len(vraies) >= 2 and couvert * 2 >= len(originales[k]):
            best_contenu.add(k)
    normaux = set()
    for k, x in enumerate(disques):
        if x["genre"] in "AE" and not BEST_OF.search(x["nom"]) and k not in best_contenu:
            normaux |= originales[k]
    for k, x in enumerate(disques):
        if x["genre"] == "A" and (BEST_OF.search(x["nom"]) or k in best_contenu):
            avant = len(x["oeuvres"])
            x["oeuvres"] -= normaux
            if len(x["oeuvres"]) < avant:
                x["deluxe"] = x["deluxe"] or "ses albums d'origine"
                best_of.append(f"{x['artiste']} : « {x['nom']} » garde {len(x['oeuvres'])} morceau(x) sur {avant}")

    # Filet : une deluxe et un best of peuvent se retirer l'un à l'autre le même morceau, qui ne serait
    # alors plus sur aucun disque (« Earth Song »). Il revient au plus ancien disque qui le contenait.
    places = set()
    for x in disques:
        if x["genre"] != "X":
            places |= x["oeuvres"]
    perdus = defaultdict(list)
    for k, x in enumerate(disques):
        if x["genre"] != "X":
            for w in originales[k] - places:
                perdus[w].append(k)
    for w, ks in perdus.items():
        k = min(ks, key=lambda j: (disques[j]["annee"] or 9999, -len(originales[j]), j))
        disques[k]["oeuvres"].add(w)
    rapport["morceaux_rendus"] = [f"{oeuvres[w]['titre']} : {disques[min(ks, key=lambda j: (disques[j]['annee'] or 9999, -len(originales[j]), j))]['nom']}"
                                  for w, ks in sorted(perdus.items())]

    for k, disque in enumerate(disques):
        for w in disque["oeuvres"]:
            oeuvres[w]["disques"].add(k)

    # 5. Pochettes (une par disque de la bibliothèque, extraite de l'app Musique).
    demandes = {}
    suivi_poch = charger("cache/pochettes.json", {})  # fichier -> morceau dont vient la pochette
    for disque in disques:
        if not disque["virtuel"] and disque["pid"]:
            fic = hashlib.sha1(f"{disque['nom']}|{disque['artiste']}".encode()).hexdigest()[:14] + ".jpg"
            disque["pochette"] = "pochettes/" + fic
            demandes[fic] = disque["pid_poch"] or disque["pid"]
            # Pochette déjà extraite d'un autre morceau (ancienne règle : le plus écouté) : à refaire.
            if suivi_poch.get(fic, disque["pid"]) != demandes[fic] and os.path.exists(os.path.join(ICI, "pochettes", fic)):
                os.remove(os.path.join(ICI, "pochettes", fic))
    ecrire("cache/pochettes.json", demandes, compact=False)
    if "--sans-pochettes" not in sys.argv:
        extraire_pochettes(demandes)
    for disque in disques:
        p = disque["pochette"]
        if p.startswith("pochettes/") and (not os.path.exists(os.path.join(ICI, p)) or os.path.getsize(os.path.join(ICI, p)) == 0):
            disque["pochette"] = ""

    # 6. Disque principal de chaque œuvre (pour l'affichage) : album d'origine d'abord.
    rang = {"A": 0, "E": 1, "S": 2, "X": 3}

    def priorite_pour(w):
        def p(k):
            x = disques[k]
            return (rang[x["genre"]] + (0.5 if x["deluxe"] else 0), -x["brut"][w], -len(x["oeuvres"]))
        return p

    # 7. Écoutes nouvelles depuis le dernier passage, imputées à aujourd'hui (par morceau brut).
    etat = charger("etat.json", None)
    jours = charger("jours.json", {})
    actuel = {r["persistentID"]: r["compteur"] for r in rows if r["compteur"]}
    aujourdhui = datetime.date.today().isoformat()
    debut = (etat or {}).get("_debut", aujourdhui)
    if etat is not None:
        jour = jours.setdefault(aujourdhui, {})
        for pid, c in actuel.items():
            e = c - etat.get(pid, connus.get(pid, 0))
            if e > 0:
                jour[pid] = jour.get(pid, 0) + e
        if not jour:
            del jours[aujourdhui]
    ecrit = dict(sorted(actuel.items()))
    ecrit["_debut"] = debut
    with open(os.path.join(ICI, "etat.json"), "w") as f:
        json.dump(ecrit, f, indent=0, ensure_ascii=False)
    ecrire("jours.json", jours)

    # 8. Tables pour l'appli.
    cache_photos = charger("cache/artistes.json", {})
    noms_art, i_art = [], {}

    def idx_art(n):  # même artiste malgré la casse ou les accents (« System of a Down »)
        k = plat(n) or n
        if k not in i_art:
            i_art[k] = len(noms_art)
            noms_art.append(n)
        return i_art[k]

    for o in oeuvres:
        o["ia"] = [idx_art(n) for n in o["artistes"]]
    ecoutes_art = defaultdict(int)
    for o in oeuvres:
        for a in o["ia"]:
            ecoutes_art[a] += o["total"]
    artistes = []
    for k, n in enumerate(noms_art):
        photo = photo_artiste(cache_photos, n) if ecoutes_art[k] and n != "Artiste inconnu" else None
        artistes.append([n, photo or ""])
    ecrire("cache/artistes.json", cache_photos, compact=False)

    # 8e champ : artistes du disque, découpés comme ceux des morceaux (« Justice & Tame Impala »
    # apparaît dans les albums de chacun sur sa fiche).
    def artistes_disque(x):
        res = []
        for n in recoller(decouper(x["artiste"])):
            a = i_art.get(plat(n) or n)
            if a is not None and a not in res:
                res.append(a)
        return res
    sortie_disques = [[x["nom"], x["artiste"], x["annee"], x["genre"], x["pochette"], 1 if x["virtuel"] else 0,
                       x["deluxe"] or "", sorted(x["oeuvres"]), artistes_disque(x)] for x in disques]
    # Œuvre étoilée si l'une de ses versions l'est (filtre ★ de l'appli et playlists best of).
    favori = defaultdict(bool)
    for r in rows:
        if r.get("favorited"):
            favori[oeuvre_de[r["persistentID"]]] = True
    # Étoiles posées avec son accord les 23 et 24/12/2026 sur toutes les versions, puis effacées par
    # Musique (constat du 02/01/2027) : une version séparée depuis garde l'étoile tant qu'une autre
    # version du même titre la porte. Rien n'est écrit dans Musique.
    etoilees = {w for w, oui in favori.items() if oui}
    for pid in charger("etoiles-validees.json", []):
        w = oeuvre_de.get(pid)
        if w is not None and versions[oeuvres[w]["base"]] & etoilees:
            favori[w] = True
    sortie_oeuvres = []
    for w, o in enumerate(oeuvres):
        ds = sorted(o["disques"], key=priorite_pour(w))
        sortie_oeuvres.append([o["titre"], o["ia"], o["duree"], o["total"], ds, o["date"][:10], o["ajout"][:7],
                               1 if favori[w] else 0, sorted(versions[o["base"]] - {w}, key=lambda v: -oeuvres[v]["total"])])

    jours_sortie = {}
    for date, ecoutes in jours.items():
        agg = defaultdict(int)
        for pid, c in ecoutes.items():
            pid = successeur.get(pid, pid)  # ancien fichier remplacé : ses écoutes datées suivent
            if pid in oeuvre_de:
                agg[oeuvre_de[pid]] += c
        jours_sortie[date] = sorted(agg.items())

    data = {"genere": datetime.datetime.now().isoformat(timespec="minutes"), "debut": debut,
            "artistes": artistes, "disques": sortie_disques, "oeuvres": sortie_oeuvres, "jours": jours_sortie}
    ecrire("data.json", data)
    rapport["versions_separees"] = sorted(
        f"{noms_art[oeuvres[min(ws)]['ia'][0]]} : " + " | ".join(
            f"{oeuvres[w]['titre']} {oeuvres[w]['duree'] // 60}:{oeuvres[w]['duree'] % 60:02d} ({disques[sortie_oeuvres[w][4][0]]['nom'] if sortie_oeuvres[w][4] else '?'})"
            for w in sorted(ws, key=lambda w: oeuvres[w]["duree"])) for ws in versions.values() if len(ws) > 1)

    rapport["origines_virtuelles"] = origines_virtuelles
    rapport["deluxe_par_contenu"] = deluxe_par_contenu
    rapport["best_of"] = best_of
    rapport["recueils_faits_main"] = recueils
    rapport["morceaux_egares"] = [f"{a} : {n} morceau(x) de « {d} » renvoyés dans Miscellaneous" for (d, a), n in sorted(egares.items())]
    rapport["doublons_fusionnes"] = doublons
    rapport["deluxe_sans_origine"] = deluxe_sans_origine
    rapport["groupes_non_decoupes"] = [f"{n} ({c} morceaux)" for n, c in sorted(groupes_gardes.items(), key=lambda x: -x[1])]
    ecrire("rapport.json", rapport, compact=False)
    # 9. Playlists best of (best-of.json) : une par artiste, un morceau par œuvre likée
    # (version du disque principal), triées par temps d'écoute total, toutes versions confondues.
    config = charger("best-of.json", None)
    if config and "--sans-playlists" not in sys.argv:
        import fcntl
        global _verrou
        _verrou = open(os.path.join(ICI, "cache", "musique.lock"), "w")
        try:
            fcntl.flock(_verrou, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            print("playlists : un autre passage écrit déjà dans Musique, rien n'est touché")
            config = None
    if config and not any(favori.values()):
        # Garde-fou : bibliothèque lue sans le champ « favorited » (vieux dump, extraction partielle) :
        # on ne touche pas aux playlists plutôt que de les vider.
        print("best of : aucun favori lu, playlists laissées telles quelles")
        config = None
    if config:
        temps_art = defaultdict(int)
        for o in oeuvres:
            for a in o["ia"]:
                temps_art[a] += o["total"] * o["duree"]
        rapport["top_artistes_temps"] = [f"{noms_art[a]} ({t // 3600} h)" for a, t in
                                         sorted(temps_art.items(), key=lambda x: -x[1])[:20]]
        exclus = {plat(n) for n in ("Artiste inconnu", "Compilation", "Various", "Various Artists")}
        classement = [a for a, t in sorted(temps_art.items(), key=lambda x: -x[1]) if t and plat(noms_art[a]) not in exclus]
        cibles = classement[:config.get("top", 0)]
        for nom in config.get("artistes", []):  # artistes ajoutés à la main, hors top
            a = i_art.get(plat(nom))
            if a is None:
                print(f"best of : artiste introuvable « {nom} »")
            elif a not in cibles:
                cibles.append(a)
        rangs = {a: classement.index(a) + 1 for a in cibles}
        listes = []
        for a in cibles:
            choix = []
            for w, o in enumerate(oeuvres):
                if a not in o["ia"] or not favori[w]:
                    continue
                ds = [k for k in sorted(o["disques"], key=priorite_pour(w)) if not disques[k]["virtuel"]]
                if ds and w in disques[ds[0]]["pids"]:
                    pid = disques[ds[0]]["pids"][w]
                    if par_pid[pid].get("cloudStatus") != "removed":
                        choix.append((o["total"] * o["duree"], o["total"], pid))
            if not choix:
                continue
            choix.sort(key=lambda x: (-x[0], -x[1]))
            listes.append({"nom": f"{rangs[a]} {noms_art[a]}", "cle": noms_art[a], "pids": [c[2] for c in choix]})
        # Playlist de tous les étoilés (une version par œuvre), triée par temps d'écoute : sert à lancer
        # le best of de n'importe quel artiste en la filtrant. Étoile ajoutée ou retirée : mise à jour
        # légère. Ordre complet refait une fois par semaine, ou avec --forcer-likes.
        if config.get("tous_les_likes"):
            tous = []
            for w, o in enumerate(oeuvres):
                if not favori[w]:
                    continue
                ds = [k for k in sorted(o["disques"], key=priorite_pour(w)) if not disques[k]["virtuel"]]
                if ds and w in disques[ds[0]]["pids"]:
                    pid = disques[ds[0]]["pids"][w]
                    if par_pid[pid].get("cloudStatus") != "removed":
                        tous.append((o["total"] * o["duree"], o["total"], pid))
            tous.sort(key=lambda x: (-x[0], -x[1]))
            pids_tous = [c[2] for c in tous]
            suivi = charger("cache/likes-etat.json", {})
            membres = hashlib.sha1(",".join(sorted(pids_tous)).encode()).hexdigest()
            semaine = "%d-S%02d" % datetime.date.today().isocalendar()[:2]
            complet = suivi.get("semaine") != semaine or "--forcer-likes" in sys.argv
            # Playlist disparue de Musique (constaté le 23/12/2026) : reconstruite au passage suivant.
            # Pour ne plus l'avoir, retirer « tous_les_likes » de best-of.json.
            s = subprocess.run(["osascript", "-e", 'on run argv', "-e", 'tell application "Music" to return '
                                '(exists user playlist (item 1 of argv)) as text', "-e", 'end run',
                                config["tous_les_likes"]], capture_output=True, text=True)
            if s.stdout.strip() == "false":
                print(config["tous_les_likes"] + " : absente de Musique, à reconstruire")
                complet = True
            if (complet or suivi.get("membres") != membres) and "--sans-playlists" not in sys.argv:
                with open(os.path.join(ICI, "likes.txt"), "w", encoding="utf-8") as f:
                    f.write(config["tous_les_likes"] + "\n" + ",".join(pids_tous) + "\n")
                s = subprocess.run(["osascript", os.path.join(ICI, "playlist-likes.applescript"),
                                    os.path.join(ICI, "likes.txt"), "complet" if complet else "leger"],
                                   capture_output=True, text=True, timeout=3600)
                print(s.stdout.strip() or s.stderr.strip())
                if s.returncode == 0 and not s.stdout.startswith("reporté"):
                    ecrire("cache/likes-etat.json", {"membres": membres, "semaine": semaine}, compact=False)
        with open(os.path.join(ICI, "playlists.txt"), "w", encoding="utf-8") as f:
            f.write(config["dossier"] + "\n")
            for p in listes:
                f.write(p["nom"].replace("\t", " ") + "\t" + p["cle"].replace("\t", " ") + "\t" + ",".join(p["pids"]) + "\n")
        if "--sans-playlists" not in sys.argv:
            s = subprocess.run(["osascript", os.path.join(ICI, "playlists.applescript"),
                                os.path.join(ICI, "playlists.txt")], capture_output=True, text=True, timeout=1800)
            print(s.stdout.strip() or s.stderr.strip())
        ecrire("rapport.json", rapport, compact=False)

    print(f"{len(oeuvres)} œuvres, {len(disques)} disques ({len(origines_virtuelles)} origines virtuelles), "
          f"{len(artistes)} artistes, {sum(1 for a in artistes if a[1])} photos, suivi depuis le {debut}")


if __name__ == "__main__":
    main()
