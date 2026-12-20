"""Assemble numbered PNG frames into an optimised GIF: make_gif.py <frames-dir> <out.gif>. Delays come from delays.json."""
import json, sys, pathlib
from PIL import Image
src, out = pathlib.Path(sys.argv[1]), sys.argv[2]
delays = json.loads((src / "delays.json").read_text())
frames = [Image.open(p).convert("RGB").quantize(colors=96, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE) for p in sorted(src.glob("*.png"))]
frames[0].save(out, save_all=True, append_images=frames[1:], duration=delays, loop=0, optimize=True, disposal=1)
