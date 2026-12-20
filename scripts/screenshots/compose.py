"""Put several PNGs in a grid with small labels: compose.py <out.png> <cols> <image> [<image> ...]"""
import sys
from PIL import Image
out, cols, paths = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(p).convert("RGB") for p in paths]
w, h = ims[0].size; gap = 12; rows = -(-len(ims) // cols)
sheet = Image.new("RGB", (cols * w + (cols + 1) * gap, rows * h + (rows + 1) * gap), (225, 225, 230))
for i, im in enumerate(ims): sheet.paste(im, (gap + (i % cols) * (w + gap), gap + (i // cols) * (h + gap)))
sheet.save(out, optimize=True)
