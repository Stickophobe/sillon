function run() {
  const M = Application('Music');
  const t = M.libraryPlaylists[0].tracks;
  const f = ['name','artist','albumArtist','album','playedCount','duration','playedDate','dateAdded','trackCount','trackNumber','discNumber','compilation','genre','year','persistentID','cloudStatus','mediaKind','favorited'];
  const out = {};
  for (const k of f) { try { out[k] = t[k](); } catch(e) { out[k] = 'ERR '+e; } }
  return JSON.stringify(out);
}
