"""Genere les assets derives du rendu : masques de ciel et LOD des monstres.

    python3 tools/build_scene_assets.py

- *-sky.png / sky.png : zones de ciel peintes, remplacees par le ciel temps reel.
- assets/monsters/lod/ : copies WebP de 192 px choisies par srcset (affichage 60-130 px).
"""
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
BG = ROOT / "assets" / "backgrounds"
LOD_SIZE = 192


def xs_of(channel):
    return np.broadcast_to(np.linspace(0, 1, channel.shape[1]), channel.shape)


def forest(r, g, b, y):
    return (((b > r + 18) & (b > g - 4) & (b > 130)) | (np.minimum(np.minimum(r, g), b) > 165)) & (y < 0.40)


def ruins(r, g, b, y):
    mountain = y > 0.215 + np.abs(xs_of(r) - 0.693) * 0.95  # versant peint, meme teinte que le ciel
    return ~(mountain & (xs_of(r) > 0.56) & (xs_of(r) < 0.83)) & (((r > 128) & (r + g + b > 300)) | ((b > 75) & (r > g + 12) & (b > g + 8) & (y < 0.18))) & (y < 0.42)


def cemetery(r, g, b, y):
    return ((b > r + 14) & (b > g + 8) | (np.minimum(r, g) > 120)) & (y < 0.52)


def zombie(r, g, b, y):
    return (r + g + b > np.interp(y, [0.05, 0.35], [225, 420])) & (y < 0.52)


def inferno(r, g, b, y):
    return (r > 62) & (g < 60) & (y < 0.42)


# source, destination, critere, boite horizontale autorisee, fondu vertical (debut, fin)
MASKS = [
    ("premium/forest.webp", "premium/forest-sky.png", forest, (0, 1), (0.36, 0.40)),
    ("premium/ruins.webp", "premium/ruins-sky.png", ruins, (0, 1), (0.25, 0.335)),
    ("premium/cemetery.webp", "premium/cemetery-sky.png", cemetery, (0, 1), (0.28, 0.50)),
    ("layers/zombie/back.webp", "layers/zombie/sky.png", zombie, (0.24, 0.82), (0.36, 0.52)),
    ("layers/inferno/back.webp", "layers/inferno/sky.png", inferno, (0.37, 0.63), (0.36, 0.42)),
]


def flood(mask, seed):
    """Pixels de mask relies a seed."""
    keep = seed & mask
    while True:
        grown = keep.copy()
        grown[1:] |= keep[:-1]
        grown[:-1] |= keep[1:]
        grown[:, 1:] |= keep[:, :-1]
        grown[:, :-1] |= keep[:, 1:]
        grown &= mask
        if (grown == keep).all():
            return keep
        keep = grown


def sky_region(mask):
    """Ciel relie au bord haut (ecarte fenetres et eau), sans ilots de decor flottants."""
    seed = np.zeros_like(mask)
    seed[: max(2, mask.shape[0] // 12)] = True
    sky = flood(mask, seed)
    seed[:] = False
    seed[-1] = seed[:, 0] = seed[:, -1] = True
    return ~flood(~sky, seed)


def build_masks():
    for source, target, rule, (left, right), (start, end) in MASKS:
        image = Image.open(BG / source).convert("RGB")
        image = image.resize((1024, round(1024 * image.height / image.width)), Image.LANCZOS)
        r, g, b = np.asarray(image, dtype=np.int32).transpose(2, 0, 1)
        h, w = r.shape
        ys, xs = np.mgrid[0:h, 0:w]
        mask = rule(r, g, b, ys / h) & (xs / w >= left) & (xs / w <= right)
        # Fermeture : absorbe les nuages et etoiles peints, plus sombres ou plus clairs.
        closed = Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.MinFilter(3))
        keep = sky_region(np.asarray(closed) > 127)
        fade = np.clip((end - ys / h) / (end - start), 0, 1)
        out = Image.fromarray((keep * fade * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
        out.quantize(32).save(BG / target, optimize=True)
        print(f"{target}: {keep.mean():.1%} de ciel, {(BG / target).stat().st_size // 1024} Ko")


def build_lod(path):
    image = Image.open(path).convert("RGBA")
    image.thumbnail((LOD_SIZE, LOD_SIZE), Image.LANCZOS)
    target = ROOT / "assets" / "monsters" / "lod" / path.parent.name / f"{path.stem}.webp"
    image.save(target, "WEBP", quality=86, method=4)
    return path.stat().st_size, target.stat().st_size


def build_lods():
    sources = []
    for folder in ("unique", "premium"):
        (ROOT / "assets" / "monsters" / "lod" / folder).mkdir(parents=True, exist_ok=True)
        sources += sorted((ROOT / "assets" / "monsters" / folder).glob("*.png"))
    with ProcessPoolExecutor() as pool:
        sizes = list(pool.map(build_lod, sources, chunksize=8))
    before, after = (sum(column) for column in zip(*sizes))
    print(f"LOD monstres : {before / 1e6:.1f} Mo -> {after / 1e6:.1f} Mo")


if __name__ == "__main__":
    build_masks()
    if "--masks" not in sys.argv:
        build_lods()
