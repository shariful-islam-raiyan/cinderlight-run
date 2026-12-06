# contact sheet builder: python3 tools/sheet.py <outfile> <cols> <img>...
import sys
from PIL import Image, ImageDraw
out, cols, files = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
ims = [Image.open(f).convert('RGB') for f in files]
tw = 480; th = int(ims[0].height * tw / ims[0].width)
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (cols * tw, rows * th), (8, 8, 12))
for i, im in enumerate(ims):
    t = im.resize((tw, th)); d = ImageDraw.Draw(t); d.text((6, 4), str(i), fill=(255, 255, 255)); sheet.paste(t, ((i % cols) * tw, (i // cols) * th))
sheet.save(out)
