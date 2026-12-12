#!/bin/bash
# Lancé toutes les 3 heures par launchd. Ne fait rien si l'app Musique n'est pas ouverte.
cd "$(dirname "$0")" || exit 1
date "+%F %T début" >> maj.log
pgrep -xq Music || { echo "Musique fermée, rien à faire" >> maj.log; exit 0; }
/usr/bin/python3 construire.py >> maj.log 2>&1 || exit 1
git add data.json etat.json jours.json rapport.json pochettes cache/catalogue.json cache/artistes.json
git diff --cached --quiet && exit 0
git commit -qm "Données du $(date '+%d/%m/%Y %H:%M')" && git push -q origin main >> maj.log 2>&1 && echo "publié" >> maj.log
