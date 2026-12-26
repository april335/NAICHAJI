# 用用户提供的猫图生成全套图标：黑底 + 居中白色猫头（圆角徽章，含黑耳/黑眼）
from PIL import Image, ImageDraw
import os

SRC = r"F:/xwechat_files/wxid_refhoxtaqxgi22_fb0b/temp/RWTemp/2026-11/216c2a9fc9f17fe4d6ffcf11472c9598.jpg"
BLACK = (13, 16, 20, 255)     # 近黑底（App 暗色主题 #0d1014）
STROKE = (45, 50, 58, 255)    # 图标外描边

src = Image.open(SRC).convert("RGBA")
W, H = src.size
s = min(W, H)
src = src.crop(((W - s) // 2, (H - s) // 2, (W - s) // 2 + s, (H - s) // 2 + s))
W = H = s
px = src.load()

# 用深色像素（黑耳朵/黑眼）定位猫的包围盒
xs, ys = [], []
for y in range(H):
    for x in range(W):
        r, g, b = px[x, y][:3]
        if min(r, g, b) < 220:
            xs.append(x); ys.append(y)
if xs:
    x0, y0, x1, y1 = min(xs), min(ys), max(xs), max(ys)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    half = max(x1 - x0, y1 - y0) / 2 * 1.25   # 留呼吸空间，正方形居中
    x0 = max(0, int(cx - half)); x1 = min(W - 1, int(cx + half))
    y0 = max(0, int(cy - half)); y1 = min(H - 1, int(cy + half))
    cat = src.crop((x0, y0, x1 + 1, y1 + 1))
else:
    cat = src

def rounded(img, radius):
    """给图片加圆角（透明四角）"""
    m = Image.new("L", img.size, 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, img.size[0] - 1, img.size[1] - 1],
                                        radius=radius, fill=255)
    out = img.copy()
    out.putalpha(m)
    return out

def make_icon(size, outer_round=True, pad=0.22, r_out=0.22, r_in=0.20):
    if outer_round:
        base = Image.new("RGBA", (size, size), (0, 0, 0, 0))
        d = ImageDraw.Draw(base)
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * r_out), fill=BLACK)
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * r_out),
                            outline=STROKE, width=max(1, int(size * 0.012)))
    else:
        base = Image.new("RGBA", (size, size), BLACK)
    area = int(size * (1 - 2 * pad))
    c = cat.resize((area, area), Image.LANCZOS)
    c = rounded(c, int(area * r_in))          # 白色猫头圆角
    base.paste(c, ((size - area) // 2, (size - area) // 2), c)
    return base

# 安卓 5 档密度
dens = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
for d, sz in dens.items():
    make_icon(sz).save(f"D:/av/project/app/src/main/res/mipmap-{d}/ic_launcher.png")
    make_icon(sz).save(f"D:/av/project/app/src/main/res/mipmap-{d}/ic_launcher_round.png")
    print("android", d, sz)

# PWA 图标
out = "E:/xiaoshouji/app/icons"
os.makedirs(out, exist_ok=True)
make_icon(192).save(f"{out}/icon-192.png")
make_icon(512).save(f"{out}/icon-512.png")
make_icon(180).save(f"{out}/apple-touch-icon.png")
# maskable：满铺黑底（圆形遮罩后不留透明角）
def make_maskable(size):
    c = Image.new("RGBA", (size, size), BLACK)
    area = int(size * 0.70)
    cc = cat.resize((area, area), Image.LANCZOS)
    cc = rounded(cc, int(area * 0.20))
    c.paste(cc, ((size - area) // 2, (size - area) // 2), cc)
    return c
make_maskable(512).save(f"{out}/icon-maskable-512.png")
print("pwa done", cat.size)
