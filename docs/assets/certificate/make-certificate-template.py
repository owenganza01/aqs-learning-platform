"""AQS certificate template background, A4 landscape at 300 dpi (3508 x 2480 px).
Static design only: the platform draws the learner's name, course, organisation, date and
certificate ID on top (placements in README.md).

Reproducible from this repository alone (owner-approved design, 22 December 2026):
  pip install pillow fonttools brotli
  python3 docs/assets/certificate/make-certificate-template.py --check
builds the template into a temporary folder and checks that every pixel matches
AQS-certificate-template-A4-landscape.png. Without --check it writes the template (and, with
--preview, a review image with sample text) into the folder given by --out (default: current folder).
Inputs: the Inter, Source Serif 4 and IBM Plex Mono fonts in public/fonts (fixed weights are cut
from the variable fonts) and the logo mark mark.png in this folder."""
import argparse
import os
import sys
import tempfile

from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from PIL import Image, ImageChops, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
APPROVED = os.path.join(HERE, 'AQS-certificate-template-A4-landscape.png')

ap = argparse.ArgumentParser()
ap.add_argument('--out', default='.')
ap.add_argument('--preview', action='store_true')
ap.add_argument('--check', action='store_true')
args = ap.parse_args()
OUT = tempfile.mkdtemp() if args.check else args.out
F = os.path.join(tempfile.mkdtemp(), '')

W, H = 3508, 2480
NAVY = (30, 58, 95)
CLAY = (232, 116, 59)
INK = (17, 24, 39)
MUTED = (100, 110, 125)
RULE = (214, 219, 226)
PAPER = (255, 255, 255)


def cut(src, out, wght=None):
    f = TTFont(os.path.join(REPO, 'public', 'fonts', src))
    f.flavor = None
    if wght is not None:
        f = instancer.instantiateVariableFont(f, {'wght': wght})
    f.save(F + out)


cut('inter/inter-latin-wght-normal.woff2', 'inter-400.ttf', 400)
cut('inter/inter-latin-wght-normal.woff2', 'inter-600.ttf', 600)
if args.preview:
    cut('source-serif-4/source-serif-4-latin-wght-normal.woff2', 'serif-600.ttf', 600)
    cut('ibm-plex-mono/ibm-plex-mono-latin-400-normal.woff2', 'ibm-plex-mono-latin-400-normal.ttf')


def font(name, px):
    return ImageFont.truetype(F + name, px)


def centred(d, y, text, fnt, fill, spacing=0):
    if spacing:
        widths = [d.textlength(c, font=fnt) for c in text]
        total = sum(widths) + spacing * (len(text) - 1)
        x = (W - total) / 2
        for c, w in zip(text, widths):
            d.text((x, y), c, font=fnt, fill=fill)
            x += w + spacing
    else:
        w = d.textlength(text, font=fnt)
        d.text(((W - w) / 2, y), text, font=fnt, fill=fill)


img = Image.new('RGB', (W, H), PAPER)
d = ImageDraw.Draw(img)

# Frame: navy outer rule, light inner rule.
m = 120
d.rectangle([m, m, W - m, H - m], outline=NAVY, width=10)
d.rectangle([m + 40, m + 40, W - m - 40, H - m - 40], outline=RULE, width=4)

# Logo mark and wordmark, centred at the top.
mark = Image.open(os.path.join(HERE, 'mark.png')).convert('RGBA')
mark = mark.resize((170, 170), Image.LANCZOS)
wm1, wm2 = font('inter-600.ttf', 92), font('inter-600.ttf', 30)
gap = 34
text_w = max(d.textlength('AQS', font=wm1), d.textlength('E-LEARNING', font=wm2) + 9 * 9)
group_w = 170 + gap + text_w
x0 = int((W - group_w) / 2)
y0 = 300
img.paste(mark, (x0, y0), mark)
d.text((x0 + 170 + gap, y0 + 8), 'AQS', font=wm1, fill=NAVY)
# letter-spaced E-LEARNING under AQS
x = x0 + 170 + gap
for c in 'E-LEARNING':
    d.text((x, y0 + 116), c, font=wm2, fill=MUTED)
    x += d.textlength(c, font=wm2) + 9

# Title.
centred(d, 600, 'CERTIFICATE OF COMPLETION', font('inter-600.ttf', 64), CLAY, spacing=14)

# Field zone 1: participant name (drawn by the platform), centre y = 0.40 of the height.
# Static connecting line between name and course.
centred(d, 1185, 'has successfully completed', font('inter-400.ttf', 58), MUTED)
# Field zone 2: course title, y = 0.55.  Field zone 3: organisation and date, y = 0.63.

# Decorative tick ruler (the on-screen certificate's motif), y about 0.70.
ry = 1735
rw = 900
rx = (W - rw) // 2
d.line([rx, ry, rx + rw, ry], fill=RULE, width=4)
for i in range(31):
    tx = rx + int(i * rw / 30)
    h = 46 if i % 5 == 0 else 22
    d.line([tx, ry - h, tx, ry], fill=NAVY if i % 5 == 0 else RULE, width=5 if i % 5 == 0 else 4)
d.ellipse([rx + rw * 0.62 - 14, ry - 80, rx + rw * 0.62 + 14, ry - 52], fill=CLAY)

# Field zone 4: certificate ID (drawn by the platform) at y = 0.78, under a static label.
centred(d, 1840, 'CERTIFICATE ID', font('inter-600.ttf', 34), MUTED, spacing=8)

# Signatory line, bottom left; field zone 5 (signatory) sits just above it at y = 0.86.
sx, sy, sw = 420, 2185, 820
d.line([sx, sy, sx + sw, sy], fill=INK, width=4)
lab = font('inter-400.ttf', 36)
d.text((sx + (sw - d.textlength('Signatory', font=lab)) / 2, sy + 22), 'Signatory', font=lab, fill=MUTED)

# Verification note, bottom right.
note = font('inter-400.ttf', 34)
lines = ['Anyone can check this certificate on the', 'AQS E-Learning website using its certificate ID.']
for i, t in enumerate(lines):
    tw = d.textlength(t, font=note)
    d.text((W - 420 - tw, sy - 30 + i * 50), t, font=note, fill=MUTED)

img.save(os.path.join(OUT, 'AQS-certificate-template-A4-landscape.png'), dpi=(300, 300))

if args.check:
    approved = Image.open(APPROVED).convert('RGB')
    diff = ImageChops.difference(img.convert('RGB'), approved).getbbox()
    print('MATCH: every pixel equals the approved template' if diff is None else f'DIFFERENT in area {diff}')
    sys.exit(0 if diff is None else 1)
if not args.preview:
    print('written to', OUT)
    sys.exit(0)

# Preview with sample field text, for review only (never uploaded as a template).
prev = img.copy()
p = ImageDraw.Draw(prev)
centred(p, 0.40 * H - 80, 'Sample Learner Name', font('serif-600.ttf', 150), INK)
centred(p, 0.55 * H - 55, 'Workplace Health and Safety Fundamentals', font('serif-600.ttf', 96), INK)
centred(p, 0.63 * H - 30, 'Sample Organization Name  \u00b7  15 December 2026', font('inter-400.ttf', 56), MUTED)
centred(p, 0.78 * H - 25, 'XXXX-XXXX-XXXX-XXXX', font('ibm-plex-mono-latin-400-normal.ttf', 54), INK)
sig = font('inter-400.ttf', 46)
p.text((sx + (sw - p.textlength('Name, Head of Training', font=sig)) / 2, sy - 75), 'Name, Head of Training', font=sig, fill=INK)
p.rectangle([0, 0, W, 90], fill=(255, 237, 213))
centred(p, 18, 'REVIEW PREVIEW \u2014 SAMPLE TEXT, NOT A CERTIFICATE', font('inter-600.ttf', 44), (154, 52, 18))
prev.save(os.path.join(OUT, 'AQS-certificate-template-preview-with-sample-fields.png'))
print('done')
