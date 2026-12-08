#!/usr/bin/env python3
"""
从用户新生成的 4x4 清晰版 mascot_contact_sheet.jpg 自动切分 16 张透明底 PNG 贴纸：
- 精确避开网格线与底部英文文件名标注
- 从四边泛洪清除灰白透明棋盘格底纹（兼容白块 255 与灰块 240），严格保留黑线轮廓内的猫咪白色/奶油毛发
- 对外轮廓 1px 浅灰抗锯齿边缘柔化，贴在暖纸色或马卡龙色块上零白边、零灰边
- 同步至 miniprogram/assets/mascot/、preview/assets/mascot/，并同步刷新 scene_archive_box.png
"""
from __future__ import annotations

import math
import shutil
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SHEET_PATH = ROOT / "mascot_contact_sheet.jpg"
MP_MASCOT = ROOT / "miniprogram" / "assets" / "mascot"
MP_ILLUST = ROOT / "miniprogram" / "assets" / "illustrations"
PREVIEW_MASCOT = ROOT / "preview" / "assets" / "mascot"
PREVIEW_ILLUST = ROOT / "preview" / "assets" / "illustrations"

GRID_NAMES = [
    ["cat_archive_box.png", "cat_face_calm.png", "cat_face_checkup.png", "cat_face_happy.png"],
    ["cat_face_vaccine.png", "cat_peeking.png", "cat_pillow_rest.png", "cat_profile_box.png"],
    ["cat_running.png", "symptom_lethargic.png", "symptom_no_appetite.png", "symptom_rash.png"],
    ["symptom_sneeze.png", "symptom_soft_stool.png", "symptom_vomit.png", "yellow_flower.png"],
]

# 每张贴纸在原清晰切图下的最大边保留尺寸（保留原图超清像素同时严格控制主包体积）
MAX_SIDE = {
    "cat_archive_box.png": 320,
    "cat_profile_box.png": 320,
    "cat_pillow_rest.png": 320,
    "cat_running.png": 280,
    "cat_peeking.png": 240,
    "cat_face_calm.png": 220,
    "cat_face_checkup.png": 220,
    "cat_face_happy.png": 220,
    "cat_face_vaccine.png": 220,
    "symptom_lethargic.png": 256,
    "symptom_no_appetite.png": 256,
    "symptom_rash.png": 256,
    "symptom_sneeze.png": 256,
    "symptom_soft_stool.png": 256,
    "symptom_vomit.png": 256,
    "yellow_flower.png": 220,
}


def is_checkerboard_bg(r: int, g: int, b: int) -> bool:
    """判断是否为外侧透明棋盘格底纹（纯白 ~ 浅灰 228..255，且严格无偏暖色度差以保护猫咪奶油白毛发）。"""
    max_c = max(r, g, b)
    min_c = min(r, g, b)
    return min_c >= 228 and (max_c - min_c) <= 8


def clear_checkerboard_outer(tile: Image.Image) -> Image.Image:
    """从四条边界向内泛洪清除棋盘格底纹，保留封闭黑线轮廓内部的白色/奶油色毛发。"""
    tile = tile.convert("RGBA")
    px = tile.load()
    tw, th = tile.size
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
        if is_checkerboard_bg(r, g, b):
            visited.add((x, y))
            px[x, y] = (255, 255, 255, 0)
            q.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])

    # 对紧贴外侧透明区的 1px 浅灰抗锯齿过渡像素做柔和半透明羽化，杜绝灰白毛边
    edge_adjust: list[tuple[int, int, int]] = []
    for y in range(1, th - 1):
        for x in range(1, tw - 1):
            r, g, b, a = px[x, y]
            if a > 0 and min(r, g, b) >= 205 and (max(r, g, b) - min(r, g, b)) <= 22:
                trans_n = sum(
                    1
                    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1))
                    if px[nx, ny][3] == 0
                )
                if trans_n >= 2:
                    edge_adjust.append((x, y, 30))
                elif trans_n == 1 and min(r, g, b) >= 220:
                    edge_adjust.append((x, y, 95))
    for x, y, new_a in edge_adjust:
        r, g, b, _ = px[x, y]
        px[x, y] = (r, g, b, new_a)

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


def save_png(img: Image.Image, out_path: Path, max_side: int) -> None:
    work = img.copy()
    if max(work.size) > max_side:
        work.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    quantized = work.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    quantized.save(out_path, format="PNG", optimize=True)


def run() -> None:
    img = Image.open(SHEET_PATH).convert("RGBA")
    w, h = img.size

    # 精准 4x4 网格坐标（适配 1024x1024 原图，彻底避开灰线框与底部英文标注）
    sx, sy = w / 1024.0, h / 1024.0
    x_edges = [int(round(v * sx)) for v in (0, 256, 512, 768, 1024)]
    y_edges = [int(round(v * sy)) for v in (0, 256, 512, 768, 1024)]
    bottom_cuts = [int(round(v * sy)) for v in (28, 28, 28, 28)]

    MP_MASCOT.mkdir(parents=True, exist_ok=True)
    PREVIEW_MASCOT.mkdir(parents=True, exist_ok=True)
    MP_ILLUST.mkdir(parents=True, exist_ok=True)
    PREVIEW_ILLUST.mkdir(parents=True, exist_ok=True)

    outputs: list[Path] = []
    for r in range(4):
        for c in range(4):
            fname = GRID_NAMES[r][c]
            x1 = x_edges[c] + 5
            y1 = y_edges[r] + 5
            x2 = x_edges[c + 1] - 5
            y2 = y_edges[r + 1] - bottom_cuts[r]
            tile = img.crop((x1, y1, x2, y2))
            if fname == "cat_peeking.png":
                # cat_peeking 底部下巴与右爪呈开放裁剪，先在爪底加 1px 临时暖色封口防泛洪透底，再自动裁切
                clean = clear_checkerboard_outer(tile)
                # 将右爪下方被误透的纯白毛发区域（紧邻底部内侧）用暖白补齐
                px = clean.load()
                cw, ch = clean.size
                for y in range(int(ch * 0.72), ch - 2):
                    in_body = False
                    left_dark = next((x for x in range(cw) if px[x, y][3] > 200 and sum(px[x, y][:3]) < 320), None)
                    right_dark = next((x for x in range(cw - 1, -1, -1) if px[x, y][3] > 200 and sum(px[x, y][:3]) < 320), None)
                    if left_dark is not None and right_dark is not None and right_dark - left_dark > 20:
                        for x in range(left_dark + 2, right_dark - 2):
                            if px[x, y][3] < 120:
                                # 仅在爪子上方和下巴内部区域补白（跳过两爪之间外侧小凹口）
                                has_above = any(px[x, yy][3] > 200 for yy in range(max(0, y - 16), y))
                                if has_above:
                                    px[x, y] = (255, 250, 238, 255)
            else:
                clean = clear_checkerboard_outer(tile)
            target = MP_MASCOT / fname
            save_png(clean, target, MAX_SIDE.get(fname, 256))
            shutil.copy2(target, PREVIEW_MASCOT / fname)
            outputs.append(target)
            print(f"  [OK] {fname:26s} -> {clean.size[0]}x{clean.size[1]} ({target.stat().st_size / 1024:.1f} KB)")

    # 同步刷新 scene_archive_box.png 为清晰版 cat_profile_box.png，确保档案盒/海报/PDF 风格100%一致
    shutil.copy2(MP_MASCOT / "cat_profile_box.png", MP_ILLUST / "scene_archive_box.png")
    shutil.copy2(MP_MASCOT / "cat_profile_box.png", PREVIEW_ILLUST / "scene_archive_box.png")
    print("  [SYNC] Updated scene_archive_box.png from new cat_profile_box.png")

    # 检查小程序主包体积 (< 2MB)
    mp_size = sum(f.stat().st_size for f in (ROOT / "miniprogram").rglob("*") if f.is_file())
    print(f"[BUNDLE] miniprogram/ total size: {mp_size / 1024:.1f} KB / 2048.0 KB ({mp_size * 100 / (2 * 1024 * 1024):.1f}%)")
    assert mp_size < 2 * 1024 * 1024, "miniprogram exceeded 2MB!"

    # 生成马卡龙彩色底质检图（一眼检验是否有残留棋盘格灰点或白边）
    cols, rows = 4, 4
    cw, ch = 220, 220
    pastels = [
        (250, 220, 217, 255),
        (252, 238, 195, 255),
        (215, 239, 234, 255),
        (221, 240, 223, 255),
        (232, 223, 245, 255),
        (216, 232, 250, 255),
    ]
    qa = Image.new("RGBA", (cols * cw, rows * ch), (253, 251, 245, 255))
    draw = ImageDraw.Draw(qa)
    for idx, f in enumerate(outputs):
        r, c = divmod(idx, cols)
        bg = pastels[idx % len(pastels)]
        draw.rounded_rectangle(
            (c * cw + 8, r * ch + 8, (c + 1) * cw - 8, (r + 1) * ch - 8),
            radius=20,
            fill=bg,
            outline=(47, 43, 40, 255),
            width=2,
        )
        im = Image.open(f).convert("RGBA")
        im.thumbnail((cw - 36, ch - 52), Image.Resampling.LANCZOS)
        ox = c * cw + (cw - im.width) // 2
        oy = r * ch + (ch - 26 - im.height) // 2
        qa.alpha_composite(im, (ox, oy))
        draw.text((c * cw + 16, (r + 1) * ch - 28), f.name, fill=(47, 43, 40, 255))

    qa_path = ROOT / "scripts" / "new_mascot_sheet_qa.jpg"
    qa.convert("RGB").save(qa_path, quality=94)
    print(f"[QA] Saved pastel QA sheet -> {qa_path.relative_to(ROOT)}")


if __name__ == "__main__":
    run()
