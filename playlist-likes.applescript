-- Playlist de tous les morceaux étoilés (à la racine de la bibliothèque, hors dossier).
-- Usage : osascript playlist-likes.applescript /chemin/likes.txt complet|leger
-- Fichier : 1re ligne = nom de la playlist ; 2e ligne = pid,pid,... dans l'ordre voulu.
-- leger   : retire les morceaux en trop, ajoute les nouveaux à la fin (quelques secondes).
-- complet : reconstruit tout dans l'ordre à côté, puis remplace l'ancienne d'un coup (vider et
--           remplir la même playlist laissait iCloud capter des états partiels, 12/2026).
-- Sortie « reporté » : rien n'est fait, à retenter au passage suivant.
on run argv
	set texte to read (POSIX file (item 1 of argv)) as «class utf8»
	set mode to item 2 of argv
	set AppleScript's text item delimiters to linefeed
	set lignes to text items of texte
	set nomPl to item 1 of lignes
	set AppleScript's text item delimiters to ","
	set pids to text items of (item 2 of lignes)
	if (count of pids) < 100 then return "reporté : liste des étoilés trop courte (" & (count of pids) & ")"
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
		set lib to library playlist 1
		set manquants to 0
		if pl is not missing value then
			set actuels to {}
			if (count of tracks of pl) > 0 then set actuels to persistent ID of every track of pl
			if (actuels as text) is (pids as text) then return nomPl & " : inchangée"
			if mode is "leger" then
				set voulusTexte to "," & (pids as text) & ","
				set actuelsTexte to "," & (actuels as text) & ","
				set enTrop to {}
				repeat with p in actuels
					if voulusTexte does not contain ("," & (contents of p) & ",") then set end of enTrop to contents of p
				end repeat
				if (count of enTrop) > 500 then return "reporté : trop de retraits d'un coup (" & (count of enTrop) & ")"
				set ajouts to 0
				repeat with p in pids
					if actuelsTexte does not contain ("," & (contents of p) & ",") then
						try
							duplicate (first track of lib whose persistent ID is (contents of p)) to pl
							set ajouts to ajouts + 1
						on error
							set manquants to manquants + 1
						end try
					end if
				end repeat
				repeat with p in enTrop
					delete (every track of pl whose persistent ID is (contents of p))
				end repeat
				return nomPl & " : " & ajouts & " ajoutés, " & (count of enTrop) & " retirés, " & manquants & " introuvables"
			end if
			-- Remplacer la playlist en cours de lecture couperait la musique.
			try
				if player state is playing and (persistent ID of current playlist) is (persistent ID of pl) then return "reporté : " & nomPl & " est en cours de lecture"
			end try
		end if
		set nomTemp to nomPl & " (en cours)"
		repeat while (exists user playlist nomTemp)
			delete user playlist nomTemp
		end repeat
		set nv to make new user playlist with properties {name:nomTemp}
		repeat with pid in pids
			try
				duplicate (first track of lib whose persistent ID is (contents of pid)) to nv
			on error
				set manquants to manquants + 1
			end try
		end repeat
		if manquants > ((count of pids) div 10) then
			delete nv
			return "reporté : " & manquants & " introuvables, ancienne playlist gardée"
		end if
		if pl is not missing value then delete pl
		set name of nv to nomPl
	end tell
	return nomPl & " : reconstruite, " & ((count of pids) - manquants) & " morceaux, " & manquants & " introuvables"
end run
