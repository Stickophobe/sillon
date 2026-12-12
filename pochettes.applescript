-- Écrit la pochette d'un morceau par ligne « persistentID<TAB>chemin » du fichier donné.
on run argv
	set lignes to paragraphs of (read POSIX file (item 1 of argv) as «class utf8»)
	set AppleScript's text item delimiters to tab
	repeat with l in lignes
		if (length of l) > 0 then
			set pid to text item 1 of l
			set chemin to text item 2 of l
			try
				tell application "Music"
					set t to (first track of library playlist 1 whose persistent ID is pid)
					set d to raw data of artwork 1 of t
				end tell
				set fh to open for access POSIX file chemin with write permission
				set eof fh to 0
				write d to fh
				close access fh
			on error
				try
					close access POSIX file chemin
				end try
			end try
		end if
	end repeat
end run
