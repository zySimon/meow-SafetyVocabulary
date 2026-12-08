#!/usr/bin/env python3
"""
一键切图 + 自动扣透明底脚本
1. 若存在 symptoms_sheet.png，按 3×2 切分为 6 张带透明底的症状小猫 PNG
2. 从两张 1024x571 设计稿原图中精确提取毛绒黑线金渐层猫主形象插画与 6 张症状小猫透明 PNG，
   仅泛洪清除外侧暖纸/纯白底色，保留猫咪肚皮白色与奶油色毛发，输出至 miniprogram/assets/mascot/
"""
from __future__ import annotations

import math
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "miniprogram" / "assets" / "mascot"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def clear_outer_bg(
    tile: Image.Image,
    tolerance: int = 26,
    warm_paper_rgb: tuple[int, int, int] = (250, 247, 236),
    extra_seed_points: list[tuple[int, int]] | None = None,
) -> Image.Image:
    """从图像四条边界（及可选种子点）向内泛洪清除暖奶油纸/纯白底色，保留黑线轮廓内部的白色毛发。"""
    tile = tile.convert("RGBA")
    px = tile.load()
    tw, th = tile.size

    # 采样四角颜色，兼容纯白 (#FFFFFF) 与绘本暖纸色 (#FDFBF5 / #FAF6EB)
    corners = [
        px[0, 0][:3],
        px[tw - 1, 0][:3],
        px[0, th - 1][:3],
        px[tw - 1, th - 1][:3],
    ]
    # 排除过暗的像素（防止某个角刚好压到线条）
    bright_corners = [c for c in corners if sum(c) > 630]
    if bright_corners:
        bg_r = sum(c[0] for c in bright_corners) // len(bright_corners)
        bg_g = sum(c[1] for c in bright_corners) // len(bright_corners)
        bg_b = sum(c[2] for c in bright_corners) // len(bright_corners)
    else:
        bg_r, bg_g, bg_b = warm_paper_rgb

    def is_bg_pixel(r: int, g: int, b: int) -> bool:
        # 接近纯白或接近绘本暖纸色，且饱和度低（避免误删浅黄花瓣或浅粉小兔）
        max_c, min_c = max(r, g, b), min(r, g, b)
        if max_c - min_c > 36:
            return False
        if r >= 238 and g >= 235 and b >= 224:
            return True
        return (
            abs(r - bg_r) <= tolerance
            and abs(g - bg_g) <= tolerance
            and abs(b - bg_b) <= tolerance
        )

    visited = set()
    q: deque[tuple[int, int]] = deque()
    for x in range(tw):
        q.append((x, 0))
        q.append((x, th - 1))
    for y in range(th):
        q.append((0, y))
        q.append((tw - 1, y))
    if extra_seed_points:
        for sx, sy in extra_seed_points:
            if 0 <= sx < tw and 0 <= sy < th:
                q.append((sx, sy))

    while q:
        x, y = q.popleft()
        if (x, y) in visited or not (0 <= x < tw and 0 <= y < th):
            continue
        r, g, b, a = px[x, y]
        if a == 0:
            visited.add((x, y))
            continue
        if is_bg_pixel(r, g, b):
            visited.add((x, y))
            px[x, y] = (255, 255, 255, 0)
            q.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])

    # 柔和羽化透明边缘 1px，避免 JPEG 压缩产生的浅色锯齿白边
    for y in range(1, th - 1):
        for x in range(1, tw - 1):
            r, g, b, a = px[x, y]
            if a > 0 and r > 215 and g > 210 and b > 195 and (max(r, g, b) - min(r, g, b)) < 34:
                neighbors_transparent = sum(
                    1
                    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1))
                    if px[nx, ny][3] == 0
                )
                if neighbors_transparent >= 2:
                    px[x, y] = (r, g, b, int(a * 0.25))

    bbox = tile.getbbox()
    if not bbox:
        return tile
    pad = 4
    crop_box = (
        max(0, bbox[0] - pad),
        max(0, bbox[1] - pad),
        min(tw, bbox[2] + pad),
        min(th, bbox[3] + pad),
    )
    return tile.crop(crop_box)


def save_scaled(img: Image.Image, target: Path, scale: int = 2) -> None:
    if scale > 1:
        img = img.resize((img.width * scale, img.height * scale), Image.Resampling.LANCZOS)
    img.save(target, optimize=True)
    print(f"[OK] Saved {target.name} ({img.width}x{img.height})")


def make_yellow_flower(target: Path, size: int = 128) -> None:
    """绘制手绘风黄色四瓣小花透明 PNG (#F8D43A)。"""
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    cx, cy = size // 2, size // 2
    petal_r = int(size * 0.22)
    offset = int(size * 0.21)
    yellow = (248, 212, 58, 255)
    soft_yellow = (255, 232, 128, 255)
    ink = (224, 179, 28, 255)

    for angle in (0, 90, 180, 270):
        rad = math.radians(angle)
        px = cx + int(math.cos(rad) * offset)
        py = cy + int(math.sin(rad) * offset)
        draw.ellipse(
            (px - petal_r, py - petal_r, px + petal_r, py + petal_r),
            fill=yellow,
            outline=ink,
            width=4,
        )
    center_r = int(size * 0.14)
    draw.ellipse(
        (cx - center_r, cy - center_r, cx + center_r, cy + center_r),
        fill=(255, 249, 214, 255),
        outline=soft_yellow,
        width=3,
    )
    img.save(target, optimize=True)
    print(f"[OK] Saved {target.name} ({img.width}x{img.height})")


def extract_from_mockups(mockup1: Path, mockup2: Path) -> None:
    im1 = Image.open(mockup1).convert("RGBA")
    im2 = Image.open(mockup2).convert("RGBA")

    # Mockup 1 (1024x571): 4 screens — Pet Card | Today | Record Create | AI Quick Check
    crops_m1: dict[str, tuple[int, int, int, int]] = {
        # 屏1 宠物档案盒 + 金渐层猫 + 小兔小老鼠 (避开上方文字)
        "cat_archive_box.png": (46, 228, 246, 392),
        # 屏2 右上角探头金渐层小猫 (仅保留小猫头部与双爪，保留完整左耳尖)
        "cat_peeking.png": (427, 138, 487, 180),
        # 屏3 底部奔跑金渐层小猫与黄色四瓣花 (避开上方卡片底边黑线)
        "cat_running.png": (558, 405, 725, 488),
        # 屏4 AI 症状快查 6 格手绘小猫（精确避开下方汉字标签）
        "symptom_soft_stool.png": (797, 166, 868, 207),
        "symptom_vomit.png": (893, 166, 964, 207),
        "symptom_lethargic.png": (797, 239, 868, 279),
        "symptom_rash.png": (893, 239, 964, 279),
        "symptom_sneeze.png": (797, 312, 868, 351),
        "symptom_no_appetite.png": (893, 312, 964, 351),
    }

    for fname, box in crops_m1.items():
        tile = im1.crop(box).convert("RGBA")
        # 精细清理两处邻近元素残边
        if fname == "cat_archive_box.png":
            # 清除顶部居中 "疫苗已齐" 底部残笔（保留两侧小星星与小猫）
            d = ImageDraw.Draw(tile)
            d.rectangle((70, 0, 138, 16), fill=(250, 247, 236, 255))
        elif fname == "cat_peeking.png":
            # 清除左上角气泡边角，以及底部黄色卡片区域（保留小猫圆弧轮廓、完整耳朵与双爪）
            d = ImageDraw.Draw(tile)
            d.polygon([(0, 0), (15, 0), (8, 9), (0, 9)], fill=(250, 247, 236, 255))
            d.rectangle((50, 0, tile.width, 7), fill=(250, 247, 236, 255))
            # 清除底部浅黄柔雾卡 (#FCEEC3) 区域但保留猫咪毛绒黑线内色
            px = tile.load()
            for y in range(tile.height - 10, tile.height):
                for x in range(tile.width):
                    r, g, b, _ = px[x, y]
                    # 浅黄块特征：高红高绿、中低蓝
                    if r > 235 and g > 220 and b > 175 and (r - b) < 75:
                        px[x, y] = (250, 247, 236, 255)
        clean = clear_outer_bg(tile, tolerance=26)
        save_scaled(clean, OUT_DIR / fname, scale=2)

    # Mockup 2 (1024x571): 4 screens — Timeline | AI Result | Community | Profile
    crops_m2: dict[str, tuple[int, int, int, int]] = {
        # 屏5 时间线 4 个猫咪状态头像
        "cat_face_happy.png": (59, 208, 117, 255),
        "cat_face_calm.png": (59, 276, 117, 322),
        "cat_face_checkup.png": (59, 344, 117, 390),
        "cat_face_vaccine.png": (59, 410, 117, 456),
        # 屏6 AI分析结果 枕头休息小猫（避开外方框描边）
        "cat_pillow_rest.png": (306, 148, 476, 294),
        # 屏8 我的小角落 档案盒小猫 + 兔子 + 小老鼠 + 黄色小花
        "cat_profile_box.png": (776, 165, 976, 326),
    }

    for fname, box in crops_m2.items():
        tile = im2.crop(box)
        clean = clear_outer_bg(tile, tolerance=26)
        save_scaled(clean, OUT_DIR / fname, scale=2)

    make_yellow_flower(OUT_DIR / "yellow_flower.png")


def build_contact_sheet(preview_path: Path) -> None:
    """生成带浅灰棋盘格底的切图质检拼图，便于验证透明底与裁切完整性。"""
    files = sorted(OUT_DIR.glob("*.png"))
    cols = 4
    rows = math.ceil(len(files) / cols)
    cell_w, cell_h = 220, 220
    sheet = Image.new("RGBA", (cols * cell_w, rows * cell_h), (240, 236, 228, 255))
    draw = ImageDraw.Draw(sheet)

    # 棋盘格底纹，方便检查透明区
    sq = 16
    for y in range(0, sheet.height, sq):
        for x in range(0, sheet.width, sq):
            if ((x // sq) + (y // sq)) % 2 == 0:
                draw.rectangle((x, y, x + sq, y + sq), fill=(228, 224, 216, 255))

    for idx, f in enumerate(files):
        r, c = divmod(idx, cols)
        im = Image.open(f).convert("RGBA")
        im.thumbnail((cell_w - 28, cell_h - 44), Image.Resampling.LANCZOS)
        ox = c * cell_w + (cell_w - im.width) // 2
        oy = r * cell_h + (cell_h - 24 - im.height) // 2
        sheet.alpha_composite(im, (ox, oy))
        draw.rectangle((c * cell_w, r * cell_h, (c + 1) * cell_w - 1, (r + 1) * cell_h - 1), outline=(180, 175, 165, 255))
        draw.text((c * cell_w + 8, (r + 1) * cell_h - 20), f.stem[:24], fill=(47, 43, 40, 255))

    sheet.convert("RGB").save(preview_path, quality=92)
    print(f"[OK] Contact sheet written to {preview_path}")


if __name__ == "__main__":
    m1 = Path("/Users/yangzhou/.gemini/antigravity/brain/3fbfcb26-b60b-4ada-9508-74c71b649c8b/.user_uploaded/media_1796655442493_acb28873.jpg")
    m2 = Path("/Users/yangzhou/.gemini/antigravity/brain/3fbfcb26-b60b-4ada-9508-74c71b649c8b/.user_uploaded/media_1796655448437_af6811a5.jpg")
    if m1.exists() and m2.exists():
        extract_from_mockups(m1, m2)
        build_contact_sheet(ROOT / "scripts" / "mascot_contact_sheet.jpg")
    else:
        print("[WARN] Mockup source images not found")
