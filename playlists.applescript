-- Synchronise les playlists générées par construire.py dans l'app Musique.
-- Usage : osascript playlists.applescript /chemin/playlists.txt
-- Fichier : 1re ligne = nom du dossier ; puis une ligne par playlist : nom<TAB>clé (artiste)<TAB>pid,pid,...
-- Le nom porte le rang (« 001 Justice ») : une playlist est retrouvée par son artiste (texte après
-- le premier espace) et renommée si son rang change ; celles du dossier qui ne sont plus dans le
-- fichier sont supprimées. Ne touche qu'aux playlists de ce dossier.
on cleDe(n)
	set o to offset of " " in n
	if o is 0 then return n
	return text (o + 1) thru -1 of n
end cleDe

on run argv
	set texte to read (POSIX file (item 1 of argv)) as «class utf8»
	set AppleScript's text item delimiters to linefeed
	set lignes to text items of texte
	set nomDossier to item 1 of lignes
	-- Garde-fou : un fichier sans aucune playlist viderait le dossier ; on refuse.
	set nbListes to 0
	repeat with i from 2 to count of lignes
		if item i of lignes is not "" then set nbListes to nbListes + 1
	end repeat
	if nbListes < 1 then return "fichier sans playlist : rien n'est modifié"
	set journal to {}
	set modifiees to 0
	tell application "Music"
		if not (exists folder playlist nomDossier) then make new folder playlist with properties {name:nomDossier}
		set dossier to folder playlist nomDossier
		-- Playlists existantes du dossier, par artiste.
		set existantes to {}
		set cles to {}
		repeat with c in (every user playlist)
			try
				if name of parent of c is nomDossier then
					set end of existantes to contents of c
					set end of cles to my cleDe(name of c)
				end if
			end try
		end repeat
		set gardees to {}
		repeat with i from 2 to count of lignes
			set ligne to item i of lignes
			if ligne is not "" then
				set AppleScript's text item delimiters to tab
				set nomPl to text item 1 of ligne
				set cle to text item 2 of ligne
				set liste to text item 3 of ligne
				set AppleScript's text item delimiters to ","
				set pids to text items of liste
				set pl to missing value
				repeat with k from 1 to count of cles
					if item k of cles is cle then
						set pl to item k of existantes
						set end of gardees to k
						exit repeat
					end if
				end repeat
				if pl is missing value then
					set pl to make new user playlist at dossier with properties {name:nomPl}
				else if name of pl is not nomPl then
					set name of pl to nomPl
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
					set modifiees to modifiees + 1
					if manquants > 0 then set end of journal to nomPl & " : " & manquants & " morceaux introuvables"
				end if
			end if
		end repeat
		set supprimees to 0
		repeat with k from 1 to count of existantes
			if gardees does not contain k then
				delete item k of existantes
				set supprimees to supprimees + 1
			end if
		end repeat
	end tell
	set end of journal to "playlists : " & nbListes & " au total, " & modifiees & " mises à jour, " & supprimees & " supprimées"
	set AppleScript's text item delimiters to linefeed
	return journal as text
end run
