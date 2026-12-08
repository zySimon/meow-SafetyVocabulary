"""单页就诊 PDF 导出服务（支持中文字符渲染、基础信息、过敏禁忌、体重趋势图与疫苗驱虫史）。"""
from __future__ import annotations

import io
from datetime import datetime
from pathlib import Path
from typing import Any

from reportlab.graphics.charts.lineplots import LinePlot
from reportlab.graphics.shapes import Drawing, Line, Rect, String
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.cidfonts import UnicodeCIDFont
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

FONT_REGULAR = "PetJournalCJK"
FONT_BOLD = "PetJournalCJKBold"
_FONTS_INITIALIZED = False

ASSETS_DIR = Path(__file__).resolve().parent.parent.parent / "miniprogram" / "assets"
MASCOT_DIR = ASSETS_DIR / "mascot"


def _ensure_cjk_fonts() -> tuple[str, str]:
    global _FONTS_INITIALIZED, FONT_REGULAR, FONT_BOLD
    if _FONTS_INITIALIZED:
        return FONT_REGULAR, FONT_BOLD

    # 优先使用系统自带中文字体，保证中文清晰无乱码；跨平台兜底内置 STSong-Light
    ttc_candidates = [
        ("/System/Library/Fonts/STHeiti Light.ttc", "/System/Library/Fonts/STHeiti Medium.ttc"),
        ("/System/Library/Fonts/Hiragino Sans GB.ttc", "/System/Library/Fonts/Hiragino Sans GB.ttc"),
    ]
    for reg_path, bold_path in ttc_candidates:
        if Path(reg_path).exists():
            try:
                pdfmetrics.registerFont(TTFont("PetJournalCJK", reg_path, subfontIndex=0))
                if Path(bold_path).exists():
                    pdfmetrics.registerFont(TTFont("PetJournalCJKBold", bold_path, subfontIndex=0))
                else:
                    FONT_BOLD = "PetJournalCJK"
                _FONTS_INITIALIZED = True
                return FONT_REGULAR, FONT_BOLD
            except Exception:
                pass

    ttf_candidates = [
        "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
        "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc",
    ]
    for path in ttf_candidates:
        if Path(path).exists():
            try:
                pdfmetrics.registerFont(TTFont("PetJournalCJK", path))
                FONT_BOLD = "PetJournalCJK"
                _FONTS_INITIALIZED = True
                return FONT_REGULAR, FONT_BOLD
            except Exception:
                pass

    # ReportLab 内置中文 CID 字体（零外部依赖兜底）
    pdfmetrics.registerFont(UnicodeCIDFont("STSong-Light"))
    FONT_REGULAR = "STSong-Light"
    FONT_BOLD = "STSong-Light"
    _FONTS_INITIALIZED = True
    return FONT_REGULAR, FONT_BOLD


def _wrap_text(text: str, max_chars: int) -> list[str]:
    text = (text or "").replace("\n", " ").strip()
    if not text:
        return ["无"]
    lines: list[str] = []
    cur = ""
    for ch in text:
        cur += ch
        if len(cur) >= max_chars:
            lines.append(cur)
            cur = ""
    if cur:
        lines.append(cur)
    return lines


def generate_pet_clinical_pdf(
    pet: dict[str, Any],
    records: list[dict[str, Any]],
    weight_points: list[dict[str, Any]],
    triage_logs: list[dict[str, Any]],
) -> bytes:
    """生成排版清晰的单页 A4 就诊 PDF 字节流。"""
    reg_font, bold_font = _ensure_cjk_fonts()
    buf = io.BytesIO()
    page_w, page_h = A4  # 595.27 x 841.89 pt
    c = canvas.Canvas(buf, pagesize=A4)
    c.setTitle(f"{pet['name']} - 宠物就诊档案卡")

    # 主题色板（呼应绘本手账视觉规范）
    paper_bg = colors.HexColor("#FDFBF5")
    ink = colors.HexColor("#2F2B28")
    ink_sub = colors.HexColor("#7A746E")
    wave_blue = colors.HexColor("#CFE3F7")
    tile_yellow = colors.HexColor("#FCEEC3")
    tile_mint = colors.HexColor("#DDF0DF")
    alert_bg = colors.HexColor("#FFE8E5")
    alert_border = colors.HexColor("#C62828")
    card_white = colors.HexColor("#FFFFFF")

    # 1. 暖奶油纸背景
    c.setFillColor(paper_bg)
    c.rect(0, 0, page_w, page_h, stroke=0, fill=1)

    margin = 36
    content_w = page_w - 2 * margin
    y = page_h - 42

    # 2. 顶部手账标题栏
    c.setFillColor(ink)
    c.setFont(bold_font, 20)
    c.drawString(margin, y, f"{pet['name']} · 电子宠物就诊档案卡")

    # 浅蓝下划装饰线
    c.setStrokeColor(wave_blue)
    c.setLineWidth(5)
    c.line(margin, y - 6, margin + 215, y - 6)

    c.setFont(reg_font, 9)
    c.setFillColor(ink_sub)
    c.drawString(
        margin,
        y - 22,
        f"绘本宠档（毛孩子手账）导出  |  生成日期：{datetime.now().strftime('%Y-%m-%d %H:%M')}  |  仅供宠物医院快速问诊参考",
    )

    # 右上角档案盒贴纸小猫（优先使用新版 scene_archive_box.png）
    mascot_path = ASSETS_DIR / "illustrations" / "scene_archive_box.png"
    if not mascot_path.exists():
        mascot_path = MASCOT_DIR / "cat_archive_box.png"
    if mascot_path.exists():
        try:
            c.drawImage(
                str(mascot_path),
                page_w - margin - 74,
                y - 34,
                width=74,
                height=56,
                preserveAspectRatio=True,
                mask="auto",
            )
        except Exception:
            pass

    y -= 44

    # 3. 基础信息卡片（白底细炭黑描边）
    info_h = 98
    c.setFillColor(card_white)
    c.setStrokeColor(ink)
    c.setLineWidth(1.2)
    c.roundRect(margin, y - info_h, content_w, info_h, 12, stroke=1, fill=1)

    species_cn = "猫" if pet["species"] == "cat" else ("犬" if pet["species"] == "dog" else "其他")
    gender_cn = "妹妹（母）" if pet["gender"] == "female" else ("弟弟（公）" if pet["gender"] == "male" else "未知")
    neutered_cn = "已绝育" if pet["neutered"] else "未绝育"

    c.setFont(bold_font, 11)
    c.setFillColor(ink)
    c.drawString(margin + 14, y - 20, "一、基础身份与健康概览")

    grid_items = [
        ("宠物昵称", pet["name"]),
        ("物种 / 品种", f"{species_cn} · {pet['breed']}"),
        ("性别 / 绝育", f"{gender_cn} · {neutered_cn}"),
        ("出生日期 / 年龄", f"{pet.get('birthday') or '未填写'}（{pet['age_label']}）"),
        ("当前体重", f"{pet['weight_kg']} kg"),
        ("免疫状态", pet.get("vaccine_status") or "待更新"),
    ]
    for idx, (label, val) in enumerate(grid_items):
        col = idx % 3
        row = idx // 3
        gx = margin + 14 + col * (content_w / 3 - 4)
        gy = y - 42 - row * 28
        c.setFont(reg_font, 8.5)
        c.setFillColor(ink_sub)
        c.drawString(gx, gy, label)
        c.setFont(bold_font, 9.5)
        c.setFillColor(ink)
        c.drawString(gx, gy - 13, str(val)[:24])

    y -= info_h + 14

    # 4. 过敏与用药/饮食禁忌警示框（医生最关注！）
    alert_h = 68
    c.setFillColor(alert_bg)
    c.setStrokeColor(alert_border)
    c.setLineWidth(1.4)
    c.roundRect(margin, y - alert_h, content_w, alert_h, 12, stroke=1, fill=1)

    c.setFont(bold_font, 11)
    c.setFillColor(alert_border)
    c.drawString(margin + 14, y - 20, "二、过敏史与饮食 / 用药禁忌（就诊必看）")

    allergies_str = "、".join(pet.get("allergies") or []) or "暂无已知过敏记录"
    taboos_str = "、".join(pet.get("taboos") or []) or "暂无特殊禁忌标注"
    c.setFont(reg_font, 9.5)
    c.setFillColor(ink)
    c.drawString(margin + 14, y - 39, f"• 过敏史：{allergies_str[:56]}")
    c.drawString(margin + 14, y - 55, f"• 禁忌项：{taboos_str[:56]}")

    y -= alert_h + 14

    # 5. 近期体重趋势卡片（含手绘风迷你折线图）
    wt_h = 128
    c.setFillColor(card_white)
    c.setStrokeColor(ink)
    c.setLineWidth(1.2)
    c.roundRect(margin, y - wt_h, content_w, wt_h, 12, stroke=1, fill=1)

    c.setFont(bold_font, 11)
    c.setFillColor(ink)
    c.drawString(margin + 14, y - 20, "三、近期体重变化趋势")

    pts = weight_points[-6:] if weight_points else [{"date": datetime.now().strftime("%m-%d"), "weight_kg": pet["weight_kg"]}]
    chart_x = margin + 22
    chart_y = y - wt_h + 22
    chart_w = content_w * 0.56
    chart_h = 72

    # 画坐标底框
    c.setFillColor(paper_bg)
    c.setStrokeColor(colors.HexColor("#DCD6CC"))
    c.setLineWidth(0.8)
    c.roundRect(chart_x, chart_y, chart_w, chart_h, 8, stroke=1, fill=1)

    weights = [float(p["weight_kg"]) for p in pts]
    w_min = min(weights) - 0.3
    w_max = max(weights) + 0.3
    if w_max - w_min < 0.2:
        w_min -= 0.2
        w_max += 0.2

    coords: list[tuple[float, float]] = []
    n = len(pts)
    for i, p in enumerate(pts):
        px = chart_x + 22 + (i * (chart_w - 44) / max(1, n - 1)) if n > 1 else chart_x + chart_w / 2
        py = chart_y + 16 + ((float(p["weight_kg"]) - w_min) / (w_max - w_min)) * (chart_h - 32)
        coords.append((px, py))

    # 连线
    if len(coords) >= 2:
        c.setStrokeColor(ink)
        c.setLineWidth(1.8)
        for i in range(len(coords) - 1):
            c.line(coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1])

    # 数据点 + 标签
    for (px, py), p in zip(coords, pts):
        c.setFillColor(colors.HexColor("#F8D43A"))
        c.setStrokeColor(ink)
        c.setLineWidth(1.2)
        c.circle(px, py, 3.6, stroke=1, fill=1)
        c.setFont(reg_font, 7.5)
        c.setFillColor(ink)
        c.drawCentredString(px, py + 7, f"{p['weight_kg']}kg")
        c.setFillColor(ink_sub)
        c.drawCentredString(px, chart_y + 4, str(p["date"])[-5:])

    # 右侧体重文字摘要
    sx = chart_x + chart_w + 18
    c.setFont(reg_font, 9)
    c.setFillColor(ink)
    delta = round(weights[-1] - weights[0], 2) if len(weights) >= 2 else 0.0
    delta_txt = f"+{delta}kg" if delta > 0 else f"{delta}kg"
    c.drawString(sx, y - 42, f"最新称重：{weights[-1]} kg")
    c.drawString(sx, y - 60, f"区间最低 / 最高：{min(weights)} / {max(weights)} kg")
    c.drawString(sx, y - 78, f"近期变化：{delta_txt}（共 {len(pts)} 次）")
    c.setFillColor(ink_sub)
    c.setFont(reg_font, 8)
    c.drawString(sx, y - 98, "提示：建议每月固定时间空腹称重")

    y -= wt_h + 14

    # 6. 近期疫苗与驱虫史表格
    preventive = [
        r
        for r in records
        if r["category"] == "health"
        or any(k in (r.get("sub_type", "") + r.get("title", "")) for k in ("驱虫", "疫苗", "体检", "健康"))
    ][:5]

    vac_h = 152
    c.setFillColor(card_white)
    c.setStrokeColor(ink)
    c.setLineWidth(1.2)
    c.roundRect(margin, y - vac_h, content_w, vac_h, 12, stroke=1, fill=1)

    c.setFont(bold_font, 11)
    c.setFillColor(ink)
    c.drawString(margin + 14, y - 20, "四、近期疫苗、驱虫与健康记录")

    # 表头
    th_y = y - 38
    c.setFillColor(tile_yellow)
    c.roundRect(margin + 12, th_y - 4, content_w - 24, 18, 5, stroke=0, fill=1)
    c.setFont(bold_font, 8.5)
    c.setFillColor(ink)
    c.drawString(margin + 18, th_y + 1, "日期")
    c.drawString(margin + 86, th_y + 1, "项目 / 类型")
    c.drawString(margin + 186, th_y + 1, "药物 / 详情备注")

    row_y = th_y - 19
    if not preventive:
        c.setFont(reg_font, 9)
        c.setFillColor(ink_sub)
        c.drawString(margin + 18, row_y, "暂无疫苗与驱虫记录，可在小程序「今天」或「记一件小事」快速补充。")
    else:
        for r in preventive:
            c.setFont(reg_font, 8.5)
            c.setFillColor(ink)
            c.drawString(margin + 18, row_y, r["occurred_at"][:10])
            c.drawString(margin + 86, row_y, (r["sub_type"] or r["category"])[:11])
            med = f"[{r['medication_name']}] " if r.get("medication_name") else ""
            summary = f"{med}{r.get('title') or ''} {r.get('note') or ''}".strip()
            c.drawString(margin + 186, row_y, summary[:38])
            c.setStrokeColor(colors.HexColor("#ECE7DE"))
            c.setLineWidth(0.6)
            c.line(margin + 14, row_y - 5, margin + content_w - 14, row_y - 5)
            row_y -= 21

    y -= vac_h + 14

    # 7. 近期 AI 症状快查与收藏护理备注
    ai_h = 128
    c.setFillColor(card_white)
    c.setStrokeColor(ink)
    c.setLineWidth(1.2)
    c.roundRect(margin, y - ai_h, content_w, ai_h, 12, stroke=1, fill=1)

    c.setFont(bold_font, 11)
    c.setFillColor(ink)
    c.drawString(margin + 14, y - 20, "五、近期 AI 症状快查记录 & 家长备注")

    cur_y = y - 40
    if triage_logs:
        latest = triage_logs[0]
        res = latest.get("result", {})
        c.setFillColor(tile_mint)
        c.roundRect(margin + 14, cur_y - 26, content_w - 28, 36, 7, stroke=0, fill=1)
        c.setFont(bold_font, 9)
        c.setFillColor(ink)
        c.drawString(
            margin + 22,
            cur_y - 4,
            f"最近快查（{latest['created_at'][:10]}）：{res.get('headline', res.get('risk_label', '初筛'))}",
        )
        c.setFont(reg_font, 8.5)
        c.setFillColor(ink_sub)
        desc_line = f"症状：{'、'.join(latest.get('symptoms', [])) or '文字描述'} | 描述：{(latest.get('user_desc') or '无')[:36]}"
        c.drawString(margin + 22, cur_y - 19, desc_line)
        cur_y -= 44
    else:
        c.setFont(reg_font, 9)
        c.setFillColor(ink_sub)
        c.drawString(margin + 14, cur_y - 4, "暂无 AI 症状快查记录。")
        cur_y -= 24

    notes = pet.get("experience_notes") or []
    if notes:
        latest_note = notes[0]
        c.setFont(bold_font, 8.5)
        c.setFillColor(ink)
        c.drawString(margin + 14, cur_y, f"收藏护理备注（{latest_note.get('tag', '经验')}）：")
        c.setFont(reg_font, 8.5)
        c.setFillColor(ink_sub)
        for line in _wrap_text(latest_note.get("content", ""), 48)[:2]:
            cur_y -= 14
            c.drawString(margin + 14, cur_y, line)

    # 8. 页脚免责声明
    c.setStrokeColor(wave_blue)
    c.setLineWidth(1.5)
    c.line(margin, 44, page_w - margin, 44)
    c.setFont(reg_font, 8)
    c.setFillColor(ink_sub)
    c.drawString(
        margin,
        29,
        "免责声明：本档案卡由宠主日常记录及 AI 公开知识辅助汇总生成，仅供辅助沟通，不可替代专业执业兽医临床诊断。",
    )
    c.drawRightString(page_w - margin, 29, "第 1 页 / 共 1 页")

    c.showPage()
    c.save()
    return buf.getvalue()
