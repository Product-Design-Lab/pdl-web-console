"""Makes the Bluetooth setting guide from two pictures of Chrome's window (scripts/bluetooth-clip.mjs): the pointer goes to
the address, sets Enabled, then presses Relaunch. The kind of file decides how: .mp4 (H.264) and .webm (VP9) are videos,
.gif is four key frames, one a step.
Usage: make_clip.py '<json>' FILE...
       make_clip.py '<json>' --check     exit 3 when the second picture does not show the change yet (the window was not redrawn)"""
import json, os, subprocess, sys, tempfile
from PIL import Image, ImageChops, ImageDraw, ImageStat

s = json.loads(sys.argv[1])
SCALE, WIDTH = 2, 640
before = Image.open(s["before"]).convert("RGB")
# the window inside its shadow: the rows and columns that are not black
left, top, right, bottom = before.convert("L").point(lambda v: 255 if v > 24 else 0).getbbox()
frame = (right - left - round(s["inner"][0] * SCALE)) // 2  # Edge draws its page inside a thin frame; Chrome has none
if not 0 <= frame <= 20: sys.exit(f"the window is {right - left} wide and its page {s['inner'][0] * SCALE}: is something in front of it?")
page_top = bottom - frame - round(s["inner"][1] * SCALE)  # the page is the bottom of the window
crop = (left, top, right, bottom)
A, B = before.crop(crop), Image.open(s["after"]).convert("RGB").crop(crop)
W, H = A.size
P = page_top - top                                         # where the page starts in the cropped picture
def on_page(b, pad): return (frame + b[0]*SCALE - pad, P + b[1]*SCALE - pad, frame + b[2]*SCALE + pad, P + b[3]*SCALE + pad)
ADDRESS = tuple(v + P*(i % 2) for i, v in enumerate(s["bar"]))   # in the browser's own toolbar
SELECT, RELAUNCH = on_page(s["select"], 12), on_page(s["relaunch"], 12)

for box in (on_page(s["select"], 0), on_page(s["relaunch"], 0)):   # Enabled is blue, and so is Relaunch: both were dark before
    a, b = (im.crop(tuple(map(round, box))) for im in (A, B))
    if max(ImageStat.Stat(ImageChops.difference(a, b)).mean) < 40: print("the second picture does not show Enabled and Relaunch"); sys.exit(3)
if sys.argv[2] == "--check": sys.exit(0)
mid = A.convert("L").crop(tuple(map(int, (ADDRESS[0] + (ADDRESS[2]-ADDRESS[0])*.45, ADDRESS[1] + 24, ADDRESS[0] + (ADDRESS[2]-ADDRESS[0])*.75, ADDRESS[3] - 24))))
if ImageStat.Stat(mid).stddev[0] < 12: sys.exit("the address field is empty in the first picture: run this again")
gifs, videos = [f for f in sys.argv[2:] if f.endswith(".gif")], [f for f in sys.argv[2:] if not f.endswith(".gif")]

def dim(im, keep, amount):                                 # everything but one band is dark
    d = Image.blend(im, Image.new("RGB", im.size, (32, 33, 36)), amount); d.paste(im.crop(keep), keep[:2]); return d
def at(b, dx=.5): return (b[0] + (b[2]-b[0])*dx, b[1] + (b[3]-b[1])*.62)
def step(im, ring, dx=.5, pointer=None, press=None):       # a ring round what to use, and the pointer on it; press: how far a click has got, 0 to 1
    im = im.copy(); d = ImageDraw.Draw(im)
    if ring: d.rounded_rectangle(ring, radius=14 if ring is SELECT else (ring[3]-ring[1])//2, outline=(255, 159, 10), width=8)
    x, y = pointer or at(ring, dx)
    if press is not None: r = 14 + 60*press; d.ellipse((x-r, y-r, x+r, y+r), outline=(255, 255, 255), width=max(2, int(9*(1-press))))
    d.polygon([(x + a*3.1, y + b*3.1) for a, b in [(0,0),(0,17),(4,13.4),(6.6,19.4),(9.4,18.2),(6.8,12.4),(12,12)]], fill=(255, 255, 255), outline=(0, 0, 0), width=3)
    return im.resize((WIDTH, round(WIDTH*H/W)), Image.LANCZOS)

bar = (0, int(max(P, RELAUNCH[1] - 40)), W, H)             # the bar at the bottom that holds Relaunch
address_step, last_step = dim(A, (0, 0, W, P), .88), dim(B, bar, .6)
KEY = [(step(address_step, ADDRESS), 2000),   # open the address
       (step(A, SELECT, .75), 1500),                       # the setting, on Default
       (step(B, SELECT, .75), 1500),                       # set to Enabled
       (step(last_step, RELAUNCH), 2500)]            # Relaunch, at the bottom
for out in gifs:
    # one palette for all of them, and no dithering: the text stays clean and the file small
    sheet = Image.new("RGB", (WIDTH, KEY[0][0].height * len(KEY)))
    for i, (im, _) in enumerate(KEY): sheet.paste(im, (0, i * im.height))
    palette = sheet.quantize(128, method=Image.Quantize.MEDIANCUT, dither=Image.Dither.NONE)
    frames = [im.quantize(palette=palette, dither=Image.Dither.NONE) for im, _ in KEY]
    frames[0].save(out, save_all=True, append_images=frames[1:], duration=[ms for _, ms in KEY], loop=0, optimize=True)
    with Image.open(out) as g:
        if g.n_frames != len(KEY): sys.exit(f"the GIF has {g.n_frames} frames, not {len(KEY)}: two steps look the same")
    print(f"{out}: {os.path.getsize(out)//1024} KB")

if videos:
    FPS, SECONDS = 25, sum(ms for _, ms in KEY) / 1000     # a GIF is as long
    T_ADDR, T_PAGE, T_SELECT, T_SET, T_LEAVE, T_RELAUNCH, T_PRESS = .7, 2.0, 2.7, 3.5, 4.4, 5.1, 6.3
    PATH = [(0, (560, 560)), (T_ADDR, at(ADDRESS)), (T_PAGE, at(ADDRESS)), (T_SELECT, at(SELECT, .75)), (T_LEAVE, at(SELECT, .75)), (T_RELAUNCH, at(RELAUNCH)), (99, at(RELAUNCH))]
    def pointer(t):
        for (t0, p), (t1, q) in zip(PATH, PATH[1:]):
            if t <= t1: k = (t - t0) / (t1 - t0); k = k*k*(3 - 2*k); return tuple(a + (b - a)*k for a, b in zip(p, q))
    with tempfile.TemporaryDirectory() as tmp:
        for i in range(round(SECONDS * FPS)):
            t = i / FPS
            im = address_step if t < T_PAGE else A if t < T_SET else B if t < T_RELAUNCH else last_step
            ring = ADDRESS if T_ADDR <= t < T_PAGE else SELECT if T_SELECT <= t < T_LEAVE else RELAUNCH if t >= T_RELAUNCH else None
            press = next(((t - p) / .45 for p in (T_SET, T_PRESS) if 0 <= t - p < .45), None)
            f = step(im, ring, pointer=pointer(t), press=press)
            f.crop((0, 0, WIDTH, f.height // 2 * 2)).save(os.path.join(tmp, f"{i:03}.png"))   # video needs an even height
        for v in videos:
            codec = ["-c:v", "libx264", "-crf", "23", "-preset", "veryslow", "-movflags", "+faststart"] if v.endswith(".mp4") else ["-c:v", "libvpx-vp9", "-crf", "34", "-b:v", "0", "-row-mt", "1", "-cpu-used", "1"]
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", os.path.join(tmp, "%03d.png"), *codec, "-pix_fmt", "yuv420p", "-g", "250", "-an", v], check=True)
            print(f"{v}: {os.path.getsize(v)//1024} KB, {SECONDS} s")
