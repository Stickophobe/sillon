#!/usr/bin/python3
"""Fusionne des morceaux de l'ancienne bibliothèque iTunes dans leur version Apple Music.

Usage : fusionner.py paires.json reporter|supprimer [--appliquer]
paires.json = [{"ancien": pid, "nouveau": pid}, ...]

Pour chaque paire : écoutes additionnées sur le nouveau, favori conservé, nouveau ajouté
dans les playlists manuelles de l'ancien, compteur reporté dans etat.json (sinon Sillon
verrait un faux pic d'écoutes), puis suppression de l'ancien de la bibliothèque.
Sans --appliquer : affiche seulement ce qui serait fait.
"""
import json, os, subprocess, sys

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


def ecrire_etat(chemin, etat):
    debut = etat.pop("_debut")
    etat = dict(sorted(etat.items()))
    etat["_debut"] = debut
    with open(chemin, "w", encoding="utf-8") as f:
        json.dump(etat, f, indent=0, ensure_ascii=False)


def main():
    """Deux phases, chacune affichée seulement sans --appliquer :
    reporter  : écoutes, favori, playlists et compteur Sillon copiés sur le nouveau ;
                l'ancien est gardé (son compteur Sillon aussi, pour éviter tout faux pic).
    supprimer : seulement pour les paires déjà reportées ; retire l'ancien et son compteur.
    """
    chemin_paires = sys.argv[1]
    phase = sys.argv[2]
    appliquer = "--appliquer" in sys.argv
    paires = json.load(open(chemin_paires, encoding="utf-8"))
    if appliquer and subprocess.run(["pgrep", "-f", "construire.py"], capture_output=True).returncode == 0:
        sys.exit("construire.py tourne : réessayer plus tard")
    chemin_etat = os.path.join(ICI, "etat.json")
    etat = json.load(open(chemin_etat, encoding="utf-8"))
    q = 'first track of library playlist 1 whose persistent ID is "%s"'
    for p in paires:
        a, b = p["ancien"], p["nouveau"]
        if phase == "reporter":
            if p.get("reporte"):
                continue
            va, vb = piste(a), piste(b)
            if vb["statut"] != "subscription":
                print("IGNORÉ (nouveau pas en version Apple Music) :", vb["brut"])
                continue
            pls = playlists_manuelles(a)
            deja = set(playlists_manuelles(b))
            total, fav = va["ecoutes"] + vb["ecoutes"], va["favori"] or vb["favori"]
            print("%s\n  -> %s\n  écoutes %d + %d = %d, favori %s, playlists %s"
                  % (va["brut"], vb["brut"], va["ecoutes"], vb["ecoutes"], total, fav, pls))
            if not appliquer:
                continue
            osa('tell application "Music" to set played count of (%s) to %d' % (q % b, total))
            if fav:
                osa('tell application "Music" to set favorited of (%s) to true' % (q % b))
            for nom in pls:
                if nom in deja:
                    continue
                nom_as = nom.replace('"', '\\"')
                osa('tell application "Music" to duplicate (%s) to user playlist "%s"' % (q % b, nom_as))
            etat[b] = total  # aligné sur Musique (une MAJ Sillon a pu passer entre-temps)
            ecrire_etat(chemin_etat, etat)
            etat = json.load(open(chemin_etat, encoding="utf-8"))
            p["reporte"] = True
            json.dump(paires, open(chemin_paires, "w", encoding="utf-8"), indent=1)
            print("  reporté :", piste(b)["brut"])
        elif phase == "supprimer":
            if not p.get("reporte") or p.get("supprime"):
                continue
            va, vb = piste(a), piste(b)
            if vb["statut"] != "subscription" or vb["ecoutes"] < va["ecoutes"] or (va["favori"] and not vb["favori"]):
                print("REFUSÉ (report perdu, sans doute écrasé par iCloud) :", va["brut"], "->", vb["brut"])
                continue
            print("supprimer :", va["brut"], "  (nouveau :", vb["brut"] + ")")
            if not appliquer:
                continue
            etat.pop(a, None)
            etat[b] = vb["ecoutes"]
            ecrire_etat(chemin_etat, etat)
            etat = json.load(open(chemin_etat, encoding="utf-8"))
            osa('tell application "Music" to delete (%s)' % (q % a))
            p["supprime"] = True
            json.dump(paires, open(chemin_paires, "w", encoding="utf-8"), indent=1)
            print("  supprimé")


if __name__ == "__main__":
    main()
