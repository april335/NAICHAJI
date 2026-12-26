# 用用户新给的猫图生成全套图标（黑底徽章 + 去背的白色猫头贴纸）
# 与旧脚本区别：这张图背景是浅灰(218,218,218)，不再是白底黑线，
# 所以先按「与背景色的差异」做去背，得到带黑耳/黑眼的白色猫头，
# 再贴到近黑圆角底上，图标在深色桌面/浅色桌面上都不糊。
from PIL import Image, ImageDraw, ImageFilter
import os

SRC = r"F:/xwechat_files/wxid_refhoxtaqxgi22_fb0b/temp/RWTemp/2026-11/9e20f478899dc29eb19741386f9343c8/69309043733f0dea5adac5eb8ab92cc0.jpg"
BLACK = (13, 16, 20, 255)     # 近黑底（App 暗色主题 #0d1014）
STROKE = (45, 50, 58, 255)    # 图标外描边

src = Image.open(SRC).convert("RGB")
W, H = src.size
bg = src.getpixel((4, 4))     # 背景色取自左上角

# ---- 去背：与背景色差异 → alpha ----
cat = Image.new("RGBA", (W, H))
sp, cp = src.load(), cat.load()
for y in range(H):
    for x in range(W):
        r, g, b = sp[x, y]
        d = max(abs(r - bg[0]), abs(g - bg[1]), abs(b - bg[2]))
        if d <= 10:
            a = 0
        elif d >= 26:
            a = 255
        else:
            a = int((d - 10) / 16 * 255)
        # 前景颜色原样保留（白身 + 黑耳/黑眼），只把灰底变透明
        cp[x, y] = (r, g, b, a)

# 裁到猫的包围盒，留一点边
bbox = cat.getbbox()
if bbox:
    cat = cat.crop(bbox)
cw, ch = cat.size
print("背景色", bg, "猫包围盒", bbox, "裁剪后", cat.size)

# 统一成正方形画布，四周留 4% 透明边，避免贴图边缘贴住徽章
side = int(max(cw, ch) * 1.04)
sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
sq.paste(cat, ((side - cw) // 2, (side - ch) // 2), cat)
cat = sq


def badge(size, kind="square", pad=0.20, rim=0.045):
    """kind: square=圆角方形，circle=圆形；猫按 pad 内缩居中。
    rim：白色描边厚度（相对猫的边长）。猫耳朵本身是黑的，贴在近黑底上会糊成缺口，
    所以先按 alpha 膨胀垫一层白边，耳朵轮廓在任何背景上都立得住。"""
    base = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(base)
    if kind == "circle":
        d.ellipse([0, 0, size - 1, size - 1], fill=BLACK)
        d.ellipse([0, 0, size - 1, size - 1], outline=STROKE,
                  width=max(1, int(size * 0.012)))
    else:
        r = int(size * 0.22)
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, fill=BLACK)
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=r, outline=STROKE,
                            width=max(1, int(size * 0.012)))
    area = int(size * (1 - 2 * pad))
    c = cat.resize((area, area), Image.LANCZOS)
    a = c.split()[3]
    k = max(3, int(area * rim) | 1)
    halo = Image.new("RGBA", (area, area), (255, 255, 255, 255))
    halo.putalpha(a.filter(ImageFilter.MaxFilter(k)))
    ox = (size - area) // 2
    base.paste(halo, (ox, ox), halo)
    base.paste(c, (ox, ox), c)
    return base


# 安卓 5 档密度
dens = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}
for d, sz in dens.items():
    badge(sz, "square").save(f"D:/av/project/app/src/main/res/mipmap-{d}/ic_launcher.png")
    badge(sz, "circle").save(f"D:/av/project/app/src/main/res/mipmap-{d}/ic_launcher_round.png")
    print("android", d, sz)

# PWA 图标
out = "E:/xiaoshouji/app/icons"
os.makedirs(out, exist_ok=True)
badge(192, "square").save(f"{out}/icon-192.png")
badge(512, "square").save(f"{out}/icon-512.png")
badge(180, "square").save(f"{out}/apple-touch-icon.png")


# maskable：满铺黑底，猫缩小到安全区（圆/方遮罩后都不切边）
def maskable(size):
    c = Image.new("RGBA", (size, size), BLACK)
    area = int(size * 0.66)
    cc = cat.resize((area, area), Image.LANCZOS)
    c.paste(cc, ((size - area) // 2, (size - area) // 2), cc)
    return c


maskable(512).save(f"{out}/icon-maskable-512.png")
print("pwa done")
