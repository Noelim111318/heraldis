#!/usr/bin/env python3
"""Assemble les images d'un screencast (tools/make-captures.js) en GIF anime.

    python3 tools/make-gif.py <dossier d'images> <sortie.gif>

Images nommees f0000_<horodatage>.png : reechantillonnees a 8 images/s selon
leur horodatage, recadrees (haut de l'ecran), 280 px de large, palette commune
de 128 couleurs (stable d'une image a l'autre, fichier leger). La derniere
image (fin de partie) reste affichee 2,5 s de plus. Necessite Pillow.
"""
import glob
import os
import sys

from PIL import Image

FPS, W, BOX = 8, 280, (0, 8, 390, 790)


def main(src, out):
    files = sorted(glob.glob(os.path.join(src, 'f*.png')))
    ts = [float(os.path.basename(f).split('_')[1][:-4]) for f in files]
    seq, j = [], 0
    for k in range(int((ts[-1] - ts[0]) * FPS) + 1):
        t = ts[0] + k / FPS
        while j + 1 < len(ts) and ts[j + 1] <= t:
            j += 1
        seq.append(j)
    if seq[-1] != len(files) - 1:
        seq.append(len(files) - 1)
    frames, durs, last = [], [], None
    for j in seq:
        if j == last:
            durs[-1] += 1000 // FPS
            continue
        im = Image.open(files[j]).convert('RGB').crop(BOX)
        frames.append(im.resize((W, round(im.height * W / im.width)), Image.LANCZOS))
        durs.append(1000 // FPS)
        last = j
    durs[-1] += 2500
    h = frames[0].height
    sample = Image.new('RGB', (W, h * 4))
    for i, k in enumerate([0, len(frames) // 3, 2 * len(frames) // 3, len(frames) - 1]):
        sample.paste(frames[k], (0, i * h))
    pal = sample.quantize(colors=128, method=Image.Quantize.MEDIANCUT)
    q = [f.quantize(palette=pal, dither=Image.Dither.FLOYDSTEINBERG) for f in frames]
    q[0].save(out, save_all=True, append_images=q[1:], duration=durs, loop=0, optimize=True)
    print(out, ':', len(frames), 'images,', round(sum(durs) / 1000, 1), 's,', os.path.getsize(out) // 1024, 'Ko')


if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
