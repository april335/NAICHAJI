import json
from PIL import Image
d = json.load(open('E:/xiaoshouji/design/_v4_rects.json'))
im = Image.open('E:/xiaoshouji/design/offline-ui-v4.png')
print('img', im.size, 'H', d['H'])
for i, p in enumerate(d['phones']):
    x0 = max(0, p['x'] - 10); y0 = max(0, p['y'] - 8)
    x1 = min(im.size[0], p['x'] + p['w'] + 10); y1 = min(im.size[1], p['y'] + p['h'] + 8)
    im.crop((x0, y0, x1, y1)).save(f'E:/xiaoshouji/design/_v4_ph{i+1}.png')
e = d['end']
im.crop((max(0,e['x']-8), max(0,e['y']-8), min(im.size[0], e['x']+e['w']+8), min(im.size[1], e['y']+e['h']+8))).save('E:/xiaoshouji/design/_v4_end.png')
im.crop((0,0,1440,660)).save('E:/xiaoshouji/design/_v4_top.png')
print('cropped')
