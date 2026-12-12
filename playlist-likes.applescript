-- Synchronise la playlist de tous les likés (à la racine de la bibliothèque, hors dossier).
-- Usage : osascript playlist-likes.applescript /chemin/likes.txt
-- Fichier : 1re ligne = nom de la playlist ; 2e ligne = pid,pid,... dans l'ordre voulu.
-- Ne touche qu'à la playlist de ce nom située à la racine ; la crée si besoin.
on run argv
	set texte to read (POSIX file (item 1 of argv)) as «class utf8»
	set AppleScript's text item delimiters to linefeed
	set lignes to text items of texte
	set nomPl to item 1 of lignes
	set AppleScript's text item delimiters to ","
	set pids to text items of (item 2 of lignes)
	if (count of pids) < 100 then return "liste des likés trop courte (" & (count of pids) & ") : rien n'est modifié"
	tell application "Music"
		set pl to missing value
		repeat with c in (every user playlist whose name is nomPl)
			set aLaRacine to true
			try
				set x to name of parent of c
				set aLaRacine to false
			end try
			if aLaRacine then set pl to contents of c
		end repeat
		if pl is missing value then set pl to make new user playlist with properties {name:nomPl}
		set actuels to {}
		if (count of tracks of pl) > 0 then set actuels to persistent ID of every track of pl
		if (actuels as text) is (pids as text) then return nomPl & " : inchangée"
		if (count of tracks of pl) > 0 then delete every track of pl
		set lib to library playlist 1
		set manquants to 0
		repeat with pid in pids
			try
				duplicate (first track of lib whose persistent ID is (contents of pid)) to pl
			on error
				set manquants to manquants + 1
			end try
		end repeat
	end tell
	return nomPl & " : " & ((count of pids) - manquants) & " morceaux, " & manquants & " introuvables"
end run
