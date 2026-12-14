"""Give the measured bed its water colour, cutting out known AV land."""
import argparse
from pathlib import Path
import numpy as np
from PIL import Image, ImageChops, ImageColor, ImageFilter, ImageOps

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('assets', type=Path, help='Directory containing raw depth WebP')
parser.add_argument('depth_mask', type=Path, help='AV land mask aligned to the 1536×1600 grid')
parser.add_argument('output', type=Path)
parser.add_argument('--surface', default='#8ca4a9', help='Match the Prisma vector water colour')
args = parser.parse_args()
args.output.mkdir(exist_ok=True, parents=True)

name = 'romanshorn-water-depth.webp'
rgba = Image.open(args.assets / name).convert('RGBA')
land = Image.open(args.depth_mask).convert('L')
if land.size != rgba.size or land.getextrema() != (0, 255):
    raise ValueError(f'Unexpected AV land mask for {name}: {land.size}')
# Mask only known land and fade one additional pixel into valid water.
allowed = ImageOps.invert(land)
feathered = Image.blend(allowed, allowed.filter(ImageFilter.MinFilter(3)), .52)
alpha = ImageChops.multiply(rgba.getchannel('A'), feathered)
if not alpha.getbbox() or ImageChops.multiply(alpha, land).getbbox():
    raise ValueError(f'Invalid AV clip for {name}')
# Match the tint to the vector water matte and retain measured offshore
# support where there is no AV water polygon.
base = np.array(ImageColor.getrgb(args.surface))
rgb = np.array(rgba.convert('RGB'),dtype=np.float32)
muted = rgb*.42 + rgb.mean(axis=2,keepdims=True)*.58
rgba = Image.fromarray(np.round(base*.52 + muted*.48).astype('uint8'))
rgba.putalpha(alpha)
rgba.save(args.output / 'romanshorn-water-depth-av.webp', lossless=True, method=6, exact=True)
