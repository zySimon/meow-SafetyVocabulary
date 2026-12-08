#!/usr/bin/env python3
"""
Phase 1.5 全套手绘资产自动化切图与双端同步脚本 (scripts/slice_assets.py)
1. symptoms_sheet.png (3x2) -> 256px 透明 PNG 到 miniprogram/assets/mascot/
2. daily_icons_sheet.png (2x3) -> 160px 透明 PNG 到 miniprogram/assets/icons/
3. scenes_sheet.png (2x2) -> 360px 透明 PNG 到 miniprogram/assets/illustrations/
4. 自动执行 PNG RGBA 量化压缩，同步全套资产至 preview/assets/，并严格校验 miniprogram/ 总体积 < 2MB。
"""
from __future__ import annotations

import math
import shutil
from collections import deque
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
MP_ASSETS = ROOT / "miniprogram" / "assets"
PREVIEW_ASSETS = ROOT / "preview" / "assets"


def clear_outer_white(tile: Image.Image, threshold: int = 242) -> Image.Image:
    """
    从图像四条外边界向内泛洪清除轮廓外侧纯白背景 (RGB >= threshold)，
    完整保留封闭黑线轮廓内部的小猫白色肚皮、药瓶白标签与高光，并对边缘做 1px 柔化去白边。
    """
    tile = tile.convert("RGBA")
    px = tile.load()
    tw, th = tile.size
    visited = set()
    q: deque[tuple[int, int]] = deque()

    # 从四条外边界注入种子，确保不漏掉任何外侧白底区域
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
        if r >= threshold and g >= threshold and b >= threshold:
            visited.add((x, y))
            px[x, y] = (255, 255, 255, 0)
            q.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])

    # 消除原图抗锯齿在黑线外侧残留的 1px 浅灰白边，使贴在马卡龙色块上零白边
    for y in range(1, th - 1):
        for x in range(1, tw - 1):
            r, g, b, a = px[x, y]
            if a > 0 and r >= 224 and g >= 224 and b >= 224 and (max(r, g, b) - min(r, g, b)) <= 18:
                trans_neighbors = sum(
                    1
                    for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1))
                    if px[nx, ny][3] == 0
                )
                if trans_neighbors >= 2:
                    px[x, y] = (r, g, b, 45)
                elif trans_neighbors == 1 and r >= 234 and g >= 234 and b >= 234:
                    px[x, y] = (r, g, b, 110)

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


def save_lightweight_png(img: Image.Image, out_path: Path, max_side: int) -> None:
    """等比缩放至 max_side 并使用 RGBA FASTOCTREE 256 色量化压缩，兼顾清晰度与 <15KB~35KB 轻量体积。"""
    work = img.copy()
    work.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    quantized = work.quantize(colors=256, method=Image.Quantize.FASTOCTREE, dither=Image.Dither.NONE)
    quantized.save(out_path, format="PNG", optimize=True)
    kb = out_path.stat().st_size / 1024
    print(f"  [OK] {out_path.relative_to(ROOT)} -> {work.size[0]}x{work.size[1]} ({kb:.1f} KB)")


def slice_grid(
    sheet_path: Path,
    rows: int,
    cols: int,
    names: list[list[str]],
    out_dir: Path,
    max_side: int,
    threshold: int = 242,
) -> list[Path]:
    if not sheet_path.exists():
        print(f"[SKIP] {sheet_path.name} not found")
        return []
    print(f"[SLICE] Processing {sheet_path.name} ({cols}x{rows} -> max {max_side}px)...")
    img = Image.open(sheet_path).convert("RGBA")
    w, h = img.size
    cw, ch = w // cols, h // rows
    generated: list[Path] = []
    for r in range(rows):
        for c in range(cols):
            # 预留 4px 内缩防止相邻格边缘干扰
            inset = 4
            tile = img.crop((c * cw + inset, r * ch + inset, (c + 1) * cw - inset, (r + 1) * ch - inset))
            clean = clear_outer_white(tile, threshold=threshold)
            target = out_dir / names[r][c]
            save_lightweight_png(clean, target, max_side=max_side)
            generated.append(target)
    return generated


def compress_existing_mascots() -> None:
    """对 miniprogram/assets/mascot/ 下其余辅助贴纸一并做轻量尺寸与量化收敛，确保主包极度轻盈。"""
    mascot_dir = MP_ASSETS / "mascot"
    if not mascot_dir.exists():
        return
    keep_caps = {
        "cat_peeking.png": 260,
        "cat_running.png": 320,
        "cat_pillow_rest.png": 360,
        "cat_archive_box.png": 360,
        "cat_profile_box.png": 360,
        "cat_face_happy.png": 180,
        "cat_face_calm.png": 180,
        "cat_face_checkup.png": 180,
        "cat_face_vaccine.png": 180,
        "yellow_flower.png": 128,
    }
    for fname, cap in keep_caps.items():
        p = mascot_dir / fname
        if p.exists():
            im = Image.open(p).convert("RGBA")
            save_lightweight_png(im, p, max_side=cap)


def sync_to_preview() -> None:
    """同步 miniprogram/assets/{mascot,icons,illustrations} 到 preview/assets/"""
    for sub in ("mascot", "icons", "illustrations"):
        src = MP_ASSETS / sub
        dst = PREVIEW_ASSETS / sub
        if src.exists():
            dst.mkdir(parents=True, exist_ok=True)
            for f in src.glob("*.png"):
                shutil.copy2(f, dst / f.name)
    print(f"[SYNC] Synced assets to {PREVIEW_ASSETS.relative_to(ROOT)}/")


def check_miniprogram_bundle_size() -> int:
    mp_dir = ROOT / "miniprogram"
    total_bytes = sum(f.stat().st_size for f in mp_dir.rglob("*") if f.is_file())
    limit_bytes = 2 * 1024 * 1024  # 2MB
    print(f"[BUNDLE] miniprogram/ total size: {total_bytes / 1024:.1f} KB / 2048.0 KB ({total_bytes * 100 / limit_bytes:.1f}%)")
    if total_bytes >= limit_bytes:
        raise RuntimeError(f"miniprogram/ exceeds 2MB limit: {total_bytes} bytes")
    return total_bytes


def build_qa_sheet(files: list[Path], out_file: Path) -> None:
    if not files:
        return
    cols = 4
    rows = math.ceil(len(files) / cols)
    cw, ch = 220, 210
    pastels = [
        (250, 220, 217, 255),
        (252, 238, 195, 255),
        (215, 239, 234, 255),
        (221, 240, 223, 255),
        (232, 223, 245, 255),
        (216, 232, 250, 255),
    ]
    sheet = Image.new("RGBA", (cols * cw, rows * ch), (253, 251, 245, 255))
    draw = ImageDraw.Draw(sheet)
    for idx, f in enumerate(files):
        r, c = divmod(idx, cols)
        bg = pastels[idx % len(pastels)]
        draw.rounded_rectangle((c * cw + 8, r * ch + 8, (c + 1) * cw - 8, (r + 1) * ch - 8), radius=20, fill=bg, outline=(47, 43, 40, 255), width=2)
        im = Image.open(f).convert("RGBA")
        im.thumbnail((cw - 40, ch - 52), Image.Resampling.LANCZOS)
        ox = c * cw + (cw - im.width) // 2
        oy = r * ch + (ch - 26 - im.height) // 2
        sheet.alpha_composite(im, (ox, oy))
        draw.text((c * cw + 18, (r + 1) * ch - 28), f.name, fill=(47, 43, 40, 255))
    sheet.convert("RGB").save(out_file, quality=93)
    print(f"[QA] Visual QA contact sheet saved to {out_file.relative_to(ROOT)}")


def main() -> None:
    sliced: list[Path] = []

    # 1. symptoms_sheet.png (3x2) -> 256px
    sliced += slice_grid(
        ROOT / "symptoms_sheet.png",
        rows=2,
        cols=3,
        names=[
            ["symptom_soft_stool.png", "symptom_vomit.png", "symptom_lethargic.png"],
            ["symptom_rash.png", "symptom_sneeze.png", "symptom_no_appetite.png"],
        ],
        out_dir=MP_ASSETS / "mascot",
        max_side=256,
        threshold=242,
    )

    # 2. daily_icons_sheet.png (2x3) -> 160px
    sliced += slice_grid(
        ROOT / "daily_icons_sheet.png",
        rows=3,
        cols=2,
        names=[
            ["daily_feed.png", "daily_deworm.png"],
            ["daily_poop.png", "daily_walk.png"],
            ["daily_bath.png", "daily_photo.png"],
        ],
        out_dir=MP_ASSETS / "icons",
        max_side=160,
        threshold=242,
    )

    # 3. scenes_sheet.png (2x2) -> 360px
    sliced += slice_grid(
        ROOT / "scenes_sheet.png",
        rows=2,
        cols=2,
        names=[
            ["scene_archive_box.png", "scene_empty_state.png"],
            ["scene_ai_vet.png", "scene_community.png"],
        ],
        out_dir=MP_ASSETS / "illustrations",
        max_side=360,
        threshold=242,
    )

    compress_existing_mascots()
    sync_to_preview()
    check_miniprogram_bundle_size()
    build_qa_sheet(sliced, ROOT / "scripts" / "phase15_assets_qa.jpg")


if __name__ == "__main__":
    main()
