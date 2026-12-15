#!/bin/bash
# Lancé toutes les 15 minutes par launchd. Ne fait rien si l'app Musique n'est pas ouverte.
cd "$(dirname "$0")" || exit 1
date "+%F %T début" >> maj.log
pgrep -xq Music || { echo "Musique fermée, rien à faire" >> maj.log; exit 0; }
/usr/bin/python3 construire.py >> maj.log 2>&1 || exit 1
git add data.json etat.json jours.json rapport.json pochettes cache/catalogue.json cache/artistes.json cache/pochettes.json
git diff --cached --quiet && exit 0
# Un seul commit de données à la fois : s'il est déjà en tête, on le remplace (sinon jusqu'à 96
# commits de 2,6 Mo par jour gonfleraient le dépôt sans rien apporter). Un commit de code n'est
# jamais remplacé.
message="Données du $(date '+%d/%m/%Y %H:%M')"
if git log -1 --format=%s | grep -q "^Données du "; then
  git commit -q --amend -m "$message" && git push -q --force-with-lease origin main >> maj.log 2>&1 && echo "publié" >> maj.log
else
  git commit -qm "$message" && git push -q origin main >> maj.log 2>&1 && echo "publié" >> maj.log
fi
# Ménage quotidien des versions remplacées.
jour=$(date +%F)
if [ "$(cat cache/menage 2>/dev/null)" != "$jour" ]; then
  git reflog expire --expire-unreachable=now --all && git gc -q --prune=now && echo "$jour" > cache/menage
fi
