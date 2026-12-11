# Icône : fond prune, trois barres blanches de classement.
import struct, zlib, sys
def png(n, chemin):
    fond, blanc = (122, 46, 85), (255, 255, 255)
    barres = [(0.22, 0.34, 0.62), (0.40, 0.52, 0.30), (0.58, 0.70, 0.46)]  # (y0, y1, longueur)
    lignes = []
    for y in range(n):
        l = bytearray([0])
        for x in range(n):
            c = fond
            for y0, y1, lg in barres:
                if y0 * n <= y < y1 * n and 0.2 * n <= x < (0.2 + lg) * n:
                    c = blanc
            l += bytes(c)
        lignes.append(bytes(l))
    brut = zlib.compress(b"".join(lignes), 9)
    def bloc(t, d): return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    open(chemin, "wb").write(b"\x89PNG\r\n\x1a\n" + bloc(b"IHDR", struct.pack(">IIBBBBB", n, n, 8, 2, 0, 0, 0)) + bloc(b"IDAT", brut) + bloc(b"IEND", b""))
for n in (180, 192, 512): png(n, f"icone-{n}.png")
