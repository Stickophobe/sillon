-- Synchronise les playlists générées par construire.py dans l'app Musique.
-- Usage : osascript playlists.applescript /chemin/playlists.txt
-- Fichier : 1re ligne = nom du dossier ; puis une ligne par playlist : nom<TAB>pid,pid,...
-- Ne touche qu'aux playlists du dossier nommé.
on run argv
	set texte to read (POSIX file (item 1 of argv)) as «class utf8»
	set AppleScript's text item delimiters to linefeed
	set lignes to text items of texte
	set nomDossier to item 1 of lignes
	set journal to {}
	tell application "Music"
		if not (exists folder playlist nomDossier) then make new folder playlist with properties {name:nomDossier}
		set dossier to folder playlist nomDossier
		repeat with i from 2 to count of lignes
			set ligne to item i of lignes
			if ligne is not "" then
				set AppleScript's text item delimiters to tab
				set nomPl to text item 1 of ligne
				set liste to text item 2 of ligne
				set AppleScript's text item delimiters to ","
				set pids to text items of liste
				set pl to missing value
				repeat with c in (every user playlist whose name is nomPl)
					try
						if name of parent of c is nomDossier then set pl to contents of c
					end try
				end repeat
				if pl is missing value then
					set pl to make new user playlist at dossier with properties {name:nomPl}
				end if
				set actuels to {}
				try
					if (count of tracks of pl) > 0 then set actuels to persistent ID of every track of pl
				end try
				if (actuels as text) is not (pids as text) then
					if (count of tracks of pl) > 0 then delete every track of pl
					set manquants to 0
					repeat with pid in pids
						try
							duplicate (first track of library playlist 1 whose persistent ID is (contents of pid)) to pl
						on error
							set manquants to manquants + 1
						end try
					end repeat
					set end of journal to nomPl & " : " & ((count of pids) - manquants) & " morceaux, " & manquants & " introuvables"
				else
					set end of journal to nomPl & " : inchangée"
				end if
			end if
		end repeat
	end tell
	set AppleScript's text item delimiters to linefeed
	return journal as text
end run
