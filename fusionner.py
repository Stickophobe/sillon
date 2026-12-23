#!/usr/bin/python3
"""Remplace des morceaux de l'ancienne bibliothèque iTunes par leur version Apple Music.

Usage : fusionner.py paires.json reporter|supprimer [--appliquer] [--seulement N]
paires.json = [{"ancien": pid, "nouveau": pid}, ...]

Musique n'accepte pas durablement un compteur écrit sur un morceau Apple Music : les écoutes
de l'ancien vont dans heritage.json, que construire.py compte dès que l'ancien a disparu.
reporter  : écoutes au registre, favori et playlists manuelles copiés sur le nouveau.
supprimer : relit chaque paire et refuse au moindre écart ; retire l'ancien de la bibliothèque.
Sans --appliquer : affiche seulement ce qui serait fait.
"""
import datetime, fcntl, json, os, subprocess, sys

ICI = os.path.dirname(os.path.abspath(__file__))


def osa(script):
    r = subprocess.run(["osascript", "-e", script], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(r.stderr.strip())
    return r.stdout.strip()


def piste(pid):
    s = ('tell application "Music" to tell (first track of library playlist 1 whose persistent ID is "%s") '
         'to get {name, album, cloud status as text, played count, favorited}' % pid)
    sortie = osa(s)
    morceaux = sortie.split(", ")
    # le nom peut contenir des virgules : on lit depuis la fin
    fav = morceaux[-1] == "true"
    n = int(morceaux[-2])
    statut = morceaux[-3]
    return {"brut": sortie, "statut": statut, "ecoutes": n, "favori": fav}


def playlists_manuelles(pid):
    s = '''set r to {}
tell application "Music"
  repeat with p in (every user playlist whose smart is false and special kind is none)
    if (count of (tracks of p whose persistent ID is "%s")) > 0 then set end of r to name of p
  end repeat
end tell
set AppleScript's text item delimiters to linefeed
return r as text''' % pid
    return [x for x in osa(s).split("\n") if x]


def en_as(nom):
    return nom.replace("\\", "\\\\").replace('"', '\\"')


def ecrire(chemin, obj):
    with open(chemin + ".tmp", "w", encoding="utf-8") as f:
        json.dump(obj, f, indent=1, ensure_ascii=False)
    os.replace(chemin + ".tmp", chemin)


def ecarts(a, b, va, vb, h):
    """Raisons de ne pas supprimer l'ancien (liste vide : tout est en place)."""
    r = []
    if vb["statut"] != "subscription":
        r.append("le nouveau n'est pas en version Apple Music")
    if va["statut"] == "subscription":
        r.append("l'ancien est déjà une version Apple Music")
    if h.get("ancien_pid") != a:
        r.append("report absent du registre")
    elif h["ecoutes"] != va["ecoutes"]:
        r.append("registre %d écoutes, Musique %d" % (h["ecoutes"], va["ecoutes"]))
    if va["favori"] and not vb["favori"]:
        r.append("favori non reporté")
    manque = set(playlists_manuelles(a)) - set(playlists_manuelles(b))
    if manque:
        r.append("absent des playlists %s" % sorted(manque))
    return r


def main():
    chemin_paires, phase = sys.argv[1], sys.argv[2]
    appliquer = "--appliquer" in sys.argv
    reste = int(sys.argv[sys.argv.index("--seulement") + 1]) if "--seulement" in sys.argv else 10 ** 6
    if appliquer:
        # même verrou que construire.py : pas d'écriture croisée dans Musique
        verrou = open(os.path.join(ICI, "cache", "musique.lock"), "w")
        try:
            fcntl.flock(verrou, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            sys.exit("construire.py écrit dans Musique : réessayer plus tard")
    chemin_h = os.path.join(ICI, "heritage.json")
    paires = json.load(open(chemin_paires, encoding="utf-8"))
    registre = json.load(open(chemin_h, encoding="utf-8"))
    q = 'first track of library playlist 1 whose persistent ID is "%s"'
    for p in paires:
        a, b = p["ancien"], p["nouveau"]
        if p.get("supprime") or reste <= 0:
            continue
        va, vb = piste(a), piste(b)
        print("%s\n  -> %s" % (va["brut"], vb["brut"]))
        if phase == "reporter":
            if vb["statut"] != "subscription":
                print("  IGNORÉ : le nouveau n'est pas en version Apple Music")
                continue
            if b in registre and registre[b].get("ancien_pid") != a:
                print("  IGNORÉ : le nouveau porte déjà un autre héritage")
                continue
            pls = sorted(set(playlists_manuelles(a)) - set(playlists_manuelles(b)))
            print("  registre %d écoutes, favori %s, playlists à compléter %s" % (va["ecoutes"], va["favori"], pls))
            if not appliquer:
                continue
            t = 'tell application "Music" to '
            ajout = osa(t + 'get (date added of (%s)) as «class isot» as string' % (q % a))
            registre[b] = {"ecoutes": va["ecoutes"], "morceau": osa(t + 'get name of (%s)' % (q % b)) + ", "
                           + osa(t + 'get artist of (%s)' % (q % b)),
                           "source": "fusion de mon fichier iTunes vers la version Apple Music",
                           "reporte_le": datetime.date.today().isoformat(), "ancien_pid": a, "ajout_origine": ajout}
            ecrire(chemin_h, registre)
            if va["favori"] and not vb["favori"]:
                osa(t + 'set favorited of (%s) to true' % (q % b))
            for nom in pls:
                osa(t + 'duplicate (%s) to user playlist "%s"' % (q % b, en_as(nom)))
            p["reporte"] = True
            ecrire(chemin_paires, paires)
            print("  reporté")
        elif phase == "supprimer":
            r = ecarts(a, b, va, vb, registre.get(b, {}))
            if r:
                print("  REFUSÉ :", " ; ".join(r))
                continue
            print("  prêt à supprimer (%d écoutes au registre)" % registre[b]["ecoutes"])
            reste -= 1
            if not appliquer:
                continue
            osa('tell application "Music" to delete (%s)' % (q % a))
            p["supprime"] = True
            ecrire(chemin_paires, paires)
            print("  supprimé")


if __name__ == "__main__":
    main()
