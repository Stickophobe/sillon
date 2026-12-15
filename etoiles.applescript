-- Déplace les étoiles : ligne 1 = persistent ID à étoiler, ligne 2 = à désétoiler.
-- On étoile d'abord, on retire ensuite : une œuvre ne se retrouve jamais sans étoile.
on run argv
	set contenu to read (POSIX file (item 1 of argv)) as «class utf8»
	set lignes to paragraphs of contenu
	set AppleScript's text item delimiters to ","
	set aMettre to text items of (item 1 of lignes)
	set aRetirer to text items of (item 2 of lignes)
	if (count of aRetirer) > 2000 then return "étoiles : trop de retraits (" & (count of aRetirer) & "), rien n'est modifié"
	set mises to 0
	set retirees to 0
	set ratees to 0
	tell application "Music"
		set lib to library playlist 1
		repeat with pid in aMettre
			if (contents of pid) is not "" then
				try
					set favorited of (first track of lib whose persistent ID is (contents of pid)) to true
					set mises to mises + 1
				on error
					set ratees to ratees + 1
				end try
			end if
		end repeat
		repeat with pid in aRetirer
			if (contents of pid) is not "" then
				try
					set favorited of (first track of lib whose persistent ID is (contents of pid)) to false
					set retirees to retirees + 1
				on error
					set ratees to ratees + 1
				end try
			end if
		end repeat
	end tell
	return "étoiles : " & mises & " mises, " & retirees & " retirées, " & ratees & " échecs"
end run
