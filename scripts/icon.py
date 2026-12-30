"""앱 아이콘(build/icon.png, build/icon.ico)을 만든다. Pillow가 필요하다."""
from pathlib import Path
from PIL import Image, ImageDraw

S = 1024
G, W = "#0b4a33", "#ffffff"  # 화면의 --solid와 같은 딥그린
im = Image.new("RGBA", (S, S))
d = ImageDraw.Draw(im)
d.rounded_rectangle((40, 40, S - 40, S - 40), 190, fill=G)
# 하나의 결과로 모이는 수식 구조
for y in (270, 512, 754):
    d.line((400, 512, 560, 512, 560, y, 660, y), fill=W, width=44, joint="curve")
d.rounded_rectangle((170, 392, 420, 632), 50, fill=W)
for y, c in ((270, "#8fd3b2"), (512, W), (754, "#8fd3b2")):
    d.rounded_rectangle((650, y - 85, 860, y + 85), 40, fill=c)
d.rectangle((225, 465, 365, 497), fill=G)
d.rectangle((225, 527, 365, 559), fill=G)
out = Path(__file__).parent.parent / "build"
out.mkdir(exist_ok=True)
im = im.resize((512, 512), Image.LANCZOS)
im.save(out / "icon.png")
im.save(out / "icon.ico", sizes=[(n, n) for n in (16, 24, 32, 48, 64, 128, 256)])
