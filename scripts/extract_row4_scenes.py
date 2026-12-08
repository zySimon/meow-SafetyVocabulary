#!/usr/bin/env python3
"""
从用户新生成的 phase15_assets_qa 图中精准提取第 4 行 4 张场景猫咪插画：
  - scene_archive_box.png
  - scene_empty_state.png
  - scene_ai_vet.png
  - scene_community.png
采用马卡龙单色底外侧泛洪抠图 + 轮廓外 1px 柔化去边 + PNG 量化压缩，
同步写入 miniprogram/assets/illustrations/ 与 preview/assets/illustrations/。
"""
from __future__ import annotations

import math
import shutil
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SRC_IMG = ROOT / "phase15_assets_qa_new.jpg"
MP_ILLUST = ROOT / "miniprogram" / "assets" / "illustrations"
PREVIEW_ILLUST = ROOT / "preview" / "assets" / "illustrations"

ROW4_SPECS = [
    ("scene_archive_box.png", (10, 743, 246, 945)),
    ("scene_empty_state.png", (266, 743, 502, 945)),
    ("scene_ai_vet.png", (522, 743, 758, 945)),
    ("scene_community.png", (778, 743, 1014, 945)),
]


def color_dist(c1: tuple[int, int, int], c2: tuple[int, int, int]) -> float:
    return math.sqrt((c1[0] - c2[0]) ** 2 + (c1[1] - c2[1]) ** 2 + (c1[2] - c2[2]) ** 2)


def clear_pastel_outer_bg(tile: Image.Image, tolerance: float = 28.0) -> Image.Image:
    """从四条边界向内泛洪清除当前卡片的马卡龙实色背景，完整保留封闭黑线轮廓内的所有填色。"""
    tile = tile.convert("RGBA")
    px = tile.load()
    tw, th = tile.size

    # 采样四个内缩安全点计算精准底色均值（避开顶部圆角黑边）
    samples = [
        px[16, 12][:3],
        px[tw - 17, 12][:3],
        px[14, th - 8][:3],
        px[tw - 15, th - 8][:3],
    ]
    bg = (
        sum(s[0] for s in samples) // len(samples),
        sum(s[1] for s in samples) // len(samples),
        sum(s[2] for s in samples) // len(samples),
    )

    # 先清理左上/右上极端圆角可能擦到的黑框像素（仅外角 12x12 三角）
    draw = ImageDraw.Draw(tile)
    draw.polygon([(0, 0), (14, 0), (0, 14)], fill=(*bg, 255))
    draw.polygon([(tw - 1, 0), (tw - 15, 0), (tw - 1, 14)], fill=(*bg, 255))

    visited = set()
    q: deque[tuple[int, int]] = deque()
    for x in range(tw):
        q.append((x, 0))
        q.append((x, th - 1))
    for y in range(th):
        q.append((0, y))
        q.append((tw - 1, y))

    while q:
        x, y = q.popleft()
        if (x, y) in visited or not (0 <= x < tw and 0 <= y < th):
            continue
        r, g, b, a = px[x, y]
        if color_dist((r, g, b), bg) <= tolerance:
            visited.add((x, y))
            px[x, y] = (255, 255, 255, 0)
            q.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])

    # 1px 外轮廓色边羽化：平滑过渡紧邻透明区的抗锯齿马卡龙浅边
    soften: list[tuple[int, int, int]] = []
    for y in range(1, th - 1):
        for x in range(1, tw - 1):
            r, g, b, a = px[x, y]
            if a > 0:
                d = color_dist((r, g, b), bg)
                if d <= tolerance + 28:
                    tn = sum(
                        1
                        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1))
                        if px[nx, ny][3] == 0
                    )
                    if tn >= 2:
                        soften.append((x, y, 36))
                    elif tn == 1 and d <= tolerance + 16:
                        soften.append((x, y, 115))
    for x, y, na in soften:
        r, g, b, _ = px[x, y]
        px[x, y] = (r, g, b, na)

    bbox = tile.getbbox()
    if not bbox:
        return tile
    pad = 4
    box = (
        max(0, bbox[0] - pad),
        max(0, bbox[1] - pad),
        min(tw, bbox[2] + pad),
        min(th, bbox[3] + pad),
    )
    return tile.crop(box)


def run() -> None:
    im = Image.open(SRC_IMG).convert("RGBA")
    MP_ILLUST.mkdir(parents=True, exist_ok=True)
    PREVIEW_ILLUST.mkdir(parents=True, exist_ok=True)

    extracted: list[Path] = []
    for fname, (x1, y1, x2, y2) in ROW4_SPECS:
        # 避开 2px 卡片黑描边
        crop = im.crop((x1 + 5, y1 + 5, x2 - 5, y2))
        clean = clear_pastel_outer_bg(crop, tolerance=28.0)
        # 轻微 LANCZOS 2x 内插保持在 360px 级清晰度并量化为轻量 PNG
        w, h = clean.size
        target_w = min(360, w * 2)
        target_h = int(round(h * (target_w / w)))
        hd = clean.resize((target_w, target_h), Image.Resampling.LANCZOS)
        out_mp = MP_ILLUST / fname
        quant = hd.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
        quant.save(out_mp, format="PNG", optimize=True)
        shutil.copy2(out_mp, PREVIEW_ILLUST / fname)
        extracted.append(out_mp)
        print(f"  [OK] {fname:24s} -> {hd.size[0]}x{hd.size[1]} ({out_mp.stat().st_size / 1024:.1f} KB)")

    # 双背景（暖纸色 + 晴空蓝）对比质检图，方便直观检查抠图边缘
    cw, ch = 260, 220
    qa = Image.new("RGBA", (4 * cw, 2 * ch), (253, 251, 245, 255))
    draw = ImageDraw.Draw(qa)
    bgs = [(253, 251, 245, 255), (216, 232, 250, 255)]
    for row_i, bg in enumerate(bgs):
        for col_i, f in enumerate(extracted):
            draw.rounded_rectangle(
                (col_i * cw + 10, row_i * ch + 10, (col_i + 1) * cw - 10, (row_i + 1) * ch - 10),
                radius=20,
                fill=bg,
                outline=(47, 43, 40, 255),
                width=2,
            )
            pic = Image.open(f).convert("RGBA")
            pic.thumbnail((cw - 44, ch - 52), Image.Resampling.LANCZOS)
            ox = col_i * cw + (cw - pic.width) // 2
            oy = row_i * ch + (ch - 26 - pic.height) // 2
            qa.alpha_composite(pic, (ox, oy))
            draw.text((col_i * cw + 20, (row_i + 1) * ch - 28), f.name, fill=(47, 43, 40, 255))

    qa_path = ROOT / "scripts" / "row4_scenes_qa.jpg"
    qa.convert("RGB").save(qa_path, quality=94)

    mp_size = sum(f.stat().st_size for f in (ROOT / "miniprogram").rglob("*") if f.is_file())
    print(f"[BUNDLE] miniprogram/ total size: {mp_size / 1024:.1f} KB / 2048.0 KB")
    print(f"[QA] Saved {qa_path.relative_to(ROOT)}")


if __name__ == "__main__":
    run()
