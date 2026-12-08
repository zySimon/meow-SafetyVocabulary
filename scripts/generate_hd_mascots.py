#!/usr/bin/env python3
"""
超清绘本手账风「毛绒黑线金渐层猫」全套 16 张透明 PNG 贴纸生成脚本（基于 resvg-py 高精矢量渲染）
输出 600px–1024px 3× Retina 级清晰度透明底 PNG 至 miniprogram/assets/mascot/，彻底告别裁剪模糊与伪影。
"""
from __future__ import annotations

import math
from pathlib import Path
from PIL import Image, ImageDraw
import resvg_py

ROOT = Path(__file__).resolve().parent.parent
OUT_DIR = ROOT / "miniprogram" / "assets" / "mascot"
OUT_DIR.mkdir(parents=True, exist_ok=True)

# 绘本手账统一色彩规范
INK = "#2F2B28"
FUR_CREAM = "#FFF7E6"
FUR_WARM = "#FBE9C8"
FUR_GOLD = "#F2BC74"
FUR_GOLD_DARK = "#DE9B49"
STRIPE = "#C98336"
EAR_PINK = "#F8C2B8"
CHEEK = "#F7AEA8"
BOX_FRONT = "#D4E6F7"
BOX_SIDE = "#B6D2ED"
BOX_INNER = "#E8F2FC"
BUNNY_PINK = "#FAD4DA"
BUNNY_SHADE = "#F1B8C2"
MOUSE_BLUE = "#B9CFE8"
FLOWER_Y = "#F8D43A"
FLOWER_OUT = "#D9AE1C"
PILLOW_LIGHT = "#FFF8E7"
PILLOW_SHADE = "#F4E4C1"

FONT_FILES = [
    p
    for p in (
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
        "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
    )
    if Path(p).exists()
]


def svg_wrap(vb_w: int, vb_h: int, body: str, defs: str = "") -> str:
    common_defs = f"""
    <defs>
      <linearGradient id="furGrad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#F6C886"/>
        <stop offset="38%" stop-color="#FCE8C4"/>
        <stop offset="100%" stop-color="#FFF9EB"/>
      </linearGradient>
      <linearGradient id="bodyGrad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#F8D299"/>
        <stop offset="55%" stop-color="#FDF0D6"/>
        <stop offset="100%" stop-color="#FFF9EC"/>
      </linearGradient>
      <linearGradient id="pillowGrad" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#FFFDF5"/>
        <stop offset="70%" stop-color="#F8E9C8"/>
        <stop offset="100%" stop-color="#EED8AE"/>
      </linearGradient>
      <linearGradient id="boxGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#DCEBF9"/>
        <stop offset="100%" stop-color="#BDD7F0"/>
      </linearGradient>
      {defs}
    </defs>
    """
    return f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {vb_w} {vb_h}" width="{vb_w}" height="{vb_h}">
      {common_defs}
      <g stroke-linecap="round" stroke-linejoin="round">
        {body}
      </g>
    </svg>'''


def flower(cx: float, cy: float, r: float = 11.0, rot: float = 12.0) -> str:
    """手绘风黄色四瓣小花"""
    pr = r * 0.62
    off = r * 0.56
    return f"""
    <g transform="translate({cx},{cy}) rotate({rot})">
      <ellipse cx="0" cy="{-off:.1f}" rx="{pr*0.85:.1f}" ry="{pr:.1f}" fill="{FLOWER_Y}" stroke="{FLOWER_OUT}" stroke-width="2.2"/>
      <ellipse cx="0" cy="{off:.1f}" rx="{pr*0.85:.1f}" ry="{pr:.1f}" fill="{FLOWER_Y}" stroke="{FLOWER_OUT}" stroke-width="2.2"/>
      <ellipse cx="{-off:.1f}" cy="0" rx="{pr:.1f}" ry="{pr*0.85:.1f}" fill="{FLOWER_Y}" stroke="{FLOWER_OUT}" stroke-width="2.2"/>
      <ellipse cx="{off:.1f}" cy="0" rx="{pr:.1f}" ry="{pr*0.85:.1f}" fill="{FLOWER_Y}" stroke="{FLOWER_OUT}" stroke-width="2.2"/>
      <circle cx="0" cy="0" r="{r*0.36:.1f}" fill="#FFFDF0" stroke="{FLOWER_OUT}" stroke-width="1.6"/>
    </g>"""


def star(cx: float, cy: float, r: float = 8.0) -> str:
    """手绘四角/五角小星星"""
    pts = []
    for i in range(10):
        ang = math.radians(-90 + i * 36)
        rad = r if i % 2 == 0 else r * 0.48
        pts.append(f"{cx + math.cos(ang)*rad:.1f},{cy + math.sin(ang)*rad:.1f}")
    return f'<polygon points="{" ".join(pts)}" fill="{FLOWER_Y}" stroke="{INK}" stroke-width="2.2" stroke-linejoin="round"/>'


def sparkle(cx: float, cy: float, s: float = 6.0) -> str:
    return f"""
    <path d="M {cx} {cy-s} Q {cx} {cy} {cx+s} {cy} Q {cx} {cy} {cx} {cy+s} Q {cx} {cy} {cx-s} {cy} Q {cx} {cy} {cx} {cy-s} Z"
          fill="{FLOWER_Y}" stroke="{INK}" stroke-width="1.8"/>"""


def cat_head(
    cx: float,
    cy: float,
    scale: float = 1.0,
    expr: str = "happy",
    rot: float = 0.0,
    sw: float = 4.6,
) -> str:
    """
    核心毛绒黑线金渐层猫头组件（统一全套角色造型）
    expr: happy | calm | wink | smile_open | worried | gag | sleepy | itchy | sneeze | sad
    """
    # 头部主体（圆润软糯包子脸 + 微微蓬松的毛绒双颊）
    head_base = f"""
      <!-- 左右圆润猫耳 -->
      <path d="M -38 -16 C -42 -42 -31 -50 -15 -34" fill="{FUR_GOLD}" stroke="{INK}" stroke-width="{sw}"/>
      <path d="M -32 -22 C -33 -34 -27 -38 -19 -30" fill="{EAR_PINK}" stroke="none"/>
      <path d="M 38 -16 C 42 -42 31 -50 15 -34" fill="{FUR_GOLD}" stroke="{INK}" stroke-width="{sw}"/>
      <path d="M 32 -22 C 33 -34 27 -38 19 -30" fill="{EAR_PINK}" stroke="none"/>

      <!-- 软糯包子脸轮廓 -->
      <path d="M -46 5
               C -47 -22 -27 -37 0 -37
               C 27 -37 47 -22 46 5
               C 45 27 25 36 0 36
               C -25 36 -45 27 -46 5 Z"
            fill="url(#furGrad)" stroke="{INK}" stroke-width="{sw}"/>

      <!-- 额头金渐层小虎斑纹 -->
      <path d="M -9 -34 C -8 -26 -8 -23 -7 -21" stroke="{STRIPE}" stroke-width="3.6" fill="none"/>
      <path d="M 0 -35 C 0 -26 0 -22 0 -19" stroke="{STRIPE}" stroke-width="3.8" fill="none"/>
      <path d="M 9 -34 C 8 -26 8 -23 7 -21" stroke="{STRIPE}" stroke-width="3.6" fill="none"/>
      <!-- 两侧颊毛微纹 -->
      <path d="M -43 -4 C -36 -3 -33 -2 -30 -1" stroke="{FUR_GOLD_DARK}" stroke-width="3.2" opacity="0.65" fill="none"/>
      <path d="M 43 -4 C 36 -3 33 -2 30 -1" stroke="{FUR_GOLD_DARK}" stroke-width="3.2" opacity="0.65" fill="none"/>

      <!-- 软粉腮红 -->
      <ellipse cx="-26" cy="11" rx="8.5" ry="5.2" fill="{CHEEK}" opacity="0.72"/>
      <ellipse cx="26" cy="11" rx="8.5" ry="5.2" fill="{CHEEK}" opacity="0.72"/>

      <!-- 左右短胡须 -->
      <path d="M -44 6 L -55 4 M -43 13 L -54 16" stroke="{INK}" stroke-width="3.2"/>
      <path d="M 44 6 L 55 4 M 43 13 L 54 16" stroke="{INK}" stroke-width="3.2"/>
    """

    # 丰富表情
    if expr == "calm":
        face = f"""
          <circle cx="-16" cy="2" r="4.0" fill="{INK}"/>
          <circle cx="16" cy="2" r="4.0" fill="{INK}"/>
          <circle cx="-17.4" cy="0.6" r="1.2" fill="#FFFFFF"/>
          <circle cx="14.6" cy="0.6" r="1.2" fill="#FFFFFF"/>
          <ellipse cx="0" cy="7" rx="2.6" ry="1.8" fill="{INK}"/>
          <path d="M -7 12 Q -3.5 16 0 11 Q 3.5 16 7 12" fill="none" stroke="{INK}" stroke-width="3.0"/>
        """
    elif expr == "happy":
        face = f"""
          <circle cx="-16" cy="1" r="4.2" fill="{INK}"/>
          <circle cx="16" cy="1" r="4.2" fill="{INK}"/>
          <circle cx="-17.5" cy="-0.5" r="1.3" fill="#FFFFFF"/>
          <circle cx="14.5" cy="-0.5" r="1.3" fill="#FFFFFF"/>
          <ellipse cx="0" cy="6.5" rx="2.5" ry="1.8" fill="{INK}"/>
          <path d="M -8 10 Q -4 15 0 10.5 Q 4 15 8 10" fill="none" stroke="{INK}" stroke-width="3.1"/>
        """
    elif expr == "wink":
        face = f"""
          <path d="M -22 2 Q -16 -5 -10 2" fill="none" stroke="{INK}" stroke-width="3.5"/>
          <path d="M 10 2 Q 16 -5 22 2" fill="none" stroke="{INK}" stroke-width="3.5"/>
          <ellipse cx="0" cy="7" rx="2.4" ry="1.7" fill="{INK}"/>
          <path d="M -7 11 Q -3.5 16 0 11 Q 3.5 16 7 11" fill="none" stroke="{INK}" stroke-width="3.1"/>
        """
    elif expr == "smile_open":
        face = f"""
          <circle cx="-16" cy="1" r="4.2" fill="{INK}"/>
          <circle cx="16" cy="1" r="4.2" fill="{INK}"/>
          <circle cx="-17.5" cy="-0.6" r="1.4" fill="#FFFFFF"/>
          <circle cx="14.5" cy="-0.6" r="1.4" fill="#FFFFFF"/>
          <path d="M -6 10 Q 0 21 6 10 Z" fill="#F28A84" stroke="{INK}" stroke-width="2.8"/>
          <path d="M -8 10 Q -4 13 0 9.5 Q 4 13 8 10" fill="none" stroke="{INK}" stroke-width="2.8"/>
        """
    elif expr == "worried":
        face = f"""
          <path d="M -23 -4 L -12 -8" stroke="{INK}" stroke-width="2.9"/>
          <path d="M 23 -4 L 12 -8" stroke="{INK}" stroke-width="2.9"/>
          <circle cx="-16" cy="3" r="4.0" fill="{INK}"/>
          <circle cx="16" cy="3" r="4.0" fill="{INK}"/>
          <circle cx="-17.2" cy="1.8" r="1.2" fill="#FFFFFF"/>
          <circle cx="14.8" cy="1.8" r="1.2" fill="#FFFFFF"/>
          <path d="M -6 15 Q 0 10 6 15" fill="none" stroke="{INK}" stroke-width="3.0"/>
        """
    elif expr == "gag":
        face = f"""
          <path d="M -22 -2 L -12 3 L -22 7" fill="none" stroke="{INK}" stroke-width="3.4"/>
          <path d="M 22 -2 L 12 3 L 22 7" fill="none" stroke="{INK}" stroke-width="3.4"/>
          <ellipse cx="0" cy="16" rx="6.5" ry="7.5" fill="#F28A84" stroke="{INK}" stroke-width="3.0"/>
        """
    elif expr == "sleepy":
        face = f"""
          <path d="M -22 3 Q -16 7 -10 3" fill="none" stroke="{INK}" stroke-width="3.4"/>
          <path d="M 10 3 Q 16 7 22 3" fill="none" stroke="{INK}" stroke-width="3.4"/>
          <ellipse cx="0" cy="9" rx="2.3" ry="1.6" fill="{INK}"/>
          <path d="M -5 14 Q 0 12 5 14" fill="none" stroke="{INK}" stroke-width="2.8"/>
        """
    elif expr == "itchy":
        face = f"""
          <path d="M -22 -3 L -12 -7" stroke="{INK}" stroke-width="2.8"/>
          <path d="M 22 -3 L 12 -7" stroke="{INK}" stroke-width="2.8"/>
          <circle cx="-16" cy="3" r="3.9" fill="{INK}"/>
          <circle cx="16" cy="3" r="3.9" fill="{INK}"/>
          <path d="M -6 14 Q 0 11 6 14" fill="none" stroke="{INK}" stroke-width="2.9"/>
          <!-- 脸颊红疹小点 -->
          <circle cx="-26" cy="15" r="2.6" fill="#E96E63"/>
          <circle cx="-19" cy="21" r="2.2" fill="#E96E63"/>
          <circle cx="24" cy="17" r="2.6" fill="#E96E63"/>
          <circle cx="17" cy="22" r="2.1" fill="#E96E63"/>
        """
    elif expr == "sneeze":
        face = f"""
          <path d="M -23 -2 L -12 4 L -23 9" fill="none" stroke="{INK}" stroke-width="3.6"/>
          <path d="M 23 -2 L 12 4 L 23 9" fill="none" stroke="{INK}" stroke-width="3.6"/>
          <path d="M -5 15 Q 0 11 5 15" fill="none" stroke="{INK}" stroke-width="3.0"/>
        """
    elif expr == "sad":
        face = f"""
          <path d="M -23 -6 Q -16 -9 -11 -4" fill="none" stroke="{INK}" stroke-width="2.8"/>
          <path d="M 23 -6 Q 16 -9 11 -4" fill="none" stroke="{INK}" stroke-width="2.8"/>
          <circle cx="-16" cy="3" r="4.0" fill="{INK}"/>
          <circle cx="16" cy="3" r="4.0" fill="{INK}"/>
          <circle cx="-17.2" cy="1.8" r="1.2" fill="#FFFFFF"/>
          <circle cx="14.8" cy="1.8" r="1.2" fill="#FFFFFF"/>
          <path d="M -5 15 Q 0 11 5 15" fill="none" stroke="{INK}" stroke-width="3.0"/>
        """
    else:
        face = ""

    return f'<g transform="translate({cx},{cy}) rotate({rot}) scale({scale})">{head_base}{face}</g>'


# ============================================================
# 16 张核心超清手绘插画定义
# ============================================================

def build_cat_archive_box() -> str:
    """屏 1：宠物档案卡 — 金渐层小猫坐在打开的档案盒旁 + 小粉兔 + 小蓝鼠与苹果"""
    body = f"""
      <!-- 装饰星星 -->
      {star(48, 52, 10)}
      {star(328, 42, 11)}
      {sparkle(208, 36, 6)}
      {sparkle(28, 224, 5)}

      <!-- 左侧探头小粉兔 -->
      <g transform="translate(56, 178)">
        <ellipse cx="-12" cy="-34" rx="8" ry="22" transform="rotate(-18 -12 -34)" fill="{BUNNY_PINK}" stroke="{INK}" stroke-width="4.2"/>
        <ellipse cx="4" cy="-36" rx="8" ry="22" transform="rotate(6 4 -36)" fill="{BUNNY_PINK}" stroke="{INK}" stroke-width="4.2"/>
        <ellipse cx="-12" cy="-33" rx="3.5" ry="13" transform="rotate(-18 -12 -33)" fill="{BUNNY_SHADE}"/>
        <path d="M -22 18 C -25 -14 -8 -24 10 -20 C 26 -16 28 16 20 34 L -16 34 Z" fill="{BUNNY_PINK}" stroke="{INK}" stroke-width="4.2"/>
        <circle cx="0" cy="-4" r="3" fill="{INK}"/>
        <circle cx="13" cy="-2" r="3" fill="{INK}"/>
        <ellipse cx="7" cy="4" rx="2.5" ry="1.8" fill="#E98892"/>
      </g>

      <!-- 淡蓝色打开的档案盒（清晰手绘，无乱码） -->
      <g transform="translate(76, 102)">
        <!-- 盒盖打开向后 -->
        <polygon points="8,36 4,-2 88,-16 96,20" fill="{BOX_INNER}" stroke="{INK}" stroke-width="4.2"/>
        <!-- 盒内文件夹与爪印卡 -->
        <rect x="28" y="4" width="46" height="54" rx="7" transform="rotate(-8 28 4)" fill="#FCEEC3" stroke="{INK}" stroke-width="3.8"/>
        <!-- 文件夹上可爱爪印 -->
        <g transform="translate(54, 28) rotate(-8)" fill="{FUR_GOLD_DARK}" stroke="{INK}" stroke-width="2">
          <ellipse cx="0" cy="6" rx="7.5" ry="5.5"/>
          <circle cx="-8" cy="-3" r="3"/>
          <circle cx="0" cy="-6" r="3.2"/>
          <circle cx="8" cy="-3" r="3"/>
        </g>
        <rect x="64" y="14" width="38" height="44" rx="6" transform="rotate(9 64 14)" fill="#DDF0DF" stroke="{INK}" stroke-width="3.6"/>
        <!-- 盒子左侧面 -->
        <polygon points="8,36 44,54 44,126 8,104" fill="{BOX_SIDE}" stroke="{INK}" stroke-width="4.2"/>
        <!-- 盒子正面 -->
        <polygon points="44,54 138,40 138,112 44,126" fill="url(#boxGrad)" stroke="{INK}" stroke-width="4.2"/>
        <!-- 盒子正面白色手账贴纸标签 -->
        <polygon points="56,66 126,56 126,102 56,112" fill="#FFFDF8" stroke="{INK}" stroke-width="3.2"/>
        <text x="91" y="88" text-anchor="middle" font-size="18" font-weight="800" fill="{INK}" font-family="STHeiti, Hiragino Sans GB, sans-serif" transform="rotate(-8 91 88)">宠物档案</text>
        <line x1="65" y1="98" x2="117" y2="91" stroke="#CFE3F7" stroke-width="4" stroke-linecap="round"/>
      </g>

      <!-- 主角：坐在档案盒右侧的毛绒金渐层猫 -->
      <g transform="translate(242, 138)">
        <!-- 蓬松翘起的大尾巴 -->
        <path d="M 48 42 C 74 36 82 4 68 -14 C 58 -24 46 -12 54 2 C 60 12 52 24 40 28"
              fill="{FUR_GOLD}" stroke="{INK}" stroke-width="4.5"/>
        <path d="M 60 22 L 70 18 M 62 6 L 73 4" stroke="{STRIPE}" stroke-width="3.4"/>
        <!-- 软乎乎的圆润身体 -->
        <path d="M -38 48 C -42 10 -24 -12 8 -12 C 38 -12 56 14 52 46 C 48 64 26 68 4 68 C -20 68 -36 62 -38 48 Z"
              fill="url(#bodyGrad)" stroke="{INK}" stroke-width="4.5"/>
        <!-- 背部金色斑块 -->
        <ellipse cx="26" cy="24" rx="14" ry="11" fill="{FUR_GOLD}" opacity="0.88"/>
        <ellipse cx="38" cy="44" rx="10" ry="8" fill="{FUR_GOLD}" opacity="0.82"/>
        <!-- 伸向档案盒的俏皮小前爪（拿着一颗星星） -->
        <path d="M -26 8 C -44 0 -54 -10 -48 -18 C -42 -26 -28 -16 -16 -6"
              fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.4"/>
        {star(-54, -18, 9)}
        <!-- 坐姿圆爪 -->
        <ellipse cx="-14" cy="60" rx="12" ry="9" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.2"/>
        <ellipse cx="14" cy="62" rx="12" ry="9" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.2"/>
      </g>
      {cat_head(234, 102, scale=0.88, expr="happy", rot=-5, sw=4.6)}

      <!-- 右下角小苹果 + 可爱蓝灰小老鼠 -->
      <g transform="translate(264, 224)">
        <circle cx="0" cy="6" r="14" fill="#EB7B6A" stroke="{INK}" stroke-width="3.6"/>
        <path d="M 0 -8 C 2 -14 7 -16 10 -14" stroke="{INK}" stroke-width="3.0" fill="none"/>
        <ellipse cx="7" cy="-10" rx="5" ry="3" transform="rotate(-25 7 -10)" fill="#7AB679" stroke="{INK}" stroke-width="2.2"/>
      </g>
      <g transform="translate(306, 228)">
        <circle cx="-12" cy="-12" r="8" fill="{MOUSE_BLUE}" stroke="{INK}" stroke-width="3.4"/>
        <circle cx="6" cy="-14" r="8" fill="{MOUSE_BLUE}" stroke="{INK}" stroke-width="3.4"/>
        <circle cx="-12" cy="-12" r="3.8" fill="{BUNNY_PINK}"/>
        <circle cx="6" cy="-14" r="3.8" fill="{BUNNY_PINK}"/>
        <ellipse cx="0" cy="4" rx="18" ry="13" fill="{MOUSE_BLUE}" stroke="{INK}" stroke-width="3.6"/>
        <circle cx="-7" cy="2" r="2.4" fill="{INK}"/>
        <circle cx="3" cy="2" r="2.4" fill="{INK}"/>
        <circle cx="-2" cy="7" r="2" fill="#E98892"/>
        <path d="M 18 6 C 28 8 30 -2 24 -6" fill="none" stroke="{INK}" stroke-width="3.0"/>
      </g>
    """
    return svg_wrap(360, 270, body)


def build_cat_peeking() -> str:
    """屏 2：今天主页 — 右上角探头金渐层小猫（带两只圆润小爪搭在卡片边缘）"""
    body = f"""
      <!-- 探头俏皮小动感线 -->
      <path d="M 38 36 L 26 24 M 224 38 L 236 26" stroke="{INK}" stroke-width="3.6"/>
      <!-- 小猫圆润肩膀 -->
      <path d="M 48 158 C 52 108 86 92 130 92 C 174 92 208 108 212 158 Z"
            fill="url(#bodyGrad)" stroke="{INK}" stroke-width="5.0"/>
      {cat_head(130, 86, scale=1.22, expr="happy", rot=5, sw=4.6)}
      <!-- 搭在底边的两只毛绒圆爪 -->
      <ellipse cx="76" cy="146" rx="22" ry="16" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.8"/>
      <path d="M 70 144 L 70 155 M 81 144 L 81 155" stroke="{INK}" stroke-width="3.0"/>
      <ellipse cx="182" cy="146" rx="22" ry="16" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.8"/>
      <path d="M 176 144 L 176 155 M 187 144 L 187 155" stroke="{INK}" stroke-width="3.0"/>
    """
    return svg_wrap(260, 174, body)


def build_cat_running() -> str:
    """屏 3：记一件小事 — 开心奔跑的金渐层小猫与黄色四瓣花"""
    body = f"""
      {flower(48, 108, 16, 15)}
      {flower(92, 40, 13, -10)}
      {flower(252, 52, 15, 22)}
      {flower(294, 114, 14, -18)}

      <!-- 奔跑动感弧线 -->
      <path d="M 72 138 C 78 152 94 160 112 162" fill="none" stroke="{INK}" stroke-width="3.4"/>
      <path d="M 86 130 C 90 142 102 148 114 150" fill="none" stroke="{INK}" stroke-width="3.0"/>

      <g transform="translate(172, 112)">
        <!-- 摇晃的小尾巴 -->
        <path d="M 48 6 C 68 -2 76 -20 64 -30 C 54 -38 42 -24 48 -10"
              fill="{FUR_GOLD}" stroke="{INK}" stroke-width="4.8"/>
        <!-- 迈开脚步的小身体 -->
        <path d="M -42 22 C -46 -10 -18 -26 22 -22 C 52 -18 62 4 52 28 C 44 42 16 44 -14 40 C -34 38 -40 32 -42 22 Z"
              fill="url(#bodyGrad)" stroke="{INK}" stroke-width="4.8"/>
        <ellipse cx="22" cy="-2" rx="18" ry="11" fill="{FUR_GOLD}" opacity="0.85"/>
        <!-- 前后小短腿 -->
        <ellipse cx="-26" cy="40" rx="13" ry="10" transform="rotate(-18 -26 40)" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.4"/>
        <ellipse cx="4" cy="44" rx="13" ry="10" transform="rotate(14 4 44)" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.4"/>
        <ellipse cx="38" cy="36" rx="13" ry="10" transform="rotate(24 38 36)" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.4"/>
      </g>
      {cat_head(144, 78, scale=0.98, expr="smile_open", rot=-8, sw=4.6)}
    """
    return svg_wrap(340, 184, body)


def build_cat_pillow_rest() -> str:
    """屏 6：AI 分析结果 — 安心蜷在奶油大枕头上的毛绒金渐层猫 + 黄色四瓣花"""
    body = f"""
      {flower(54, 64, 15, 10)}
      {flower(112, 34, 12, -14)}
      {flower(246, 46, 16, 18)}
      {flower(52, 214, 15, -16)}
      {flower(266, 206, 14, 12)}
      {sparkle(182, 30, 6)}
      {sparkle(288, 124, 5)}
      {sparkle(28, 140, 5)}

      <!-- 软蓬蓬手绘奶油靠枕 -->
      <g transform="translate(160, 178)">
        <path d="M -122 0
                 C -112 -38 -62 -52 0 -52
                 C 62 -52 112 -38 122 0
                 C 112 38 62 56 0 56
                 C -62 56 -112 38 -122 0 Z"
              fill="url(#pillowGrad)" stroke="{INK}" stroke-width="4.8"/>
        <!-- 四角枕头小揪揪 -->
        <circle cx="-122" cy="0" r="8" fill="{PILLOW_SHADE}" stroke="{INK}" stroke-width="4.2"/>
        <circle cx="122" cy="0" r="8" fill="{PILLOW_SHADE}" stroke="{INK}" stroke-width="4.2"/>
        <circle cx="0" cy="56" r="7" fill="{PILLOW_SHADE}" stroke="{INK}" stroke-width="4.0"/>
        <!-- 枕面受压柔皱折 -->
        <path d="M -78 20 Q -40 34 0 32 Q 44 34 82 18" fill="none" stroke="#DFC89A" stroke-width="3.2"/>
      </g>

      <!-- 蜷卧在枕头上的毛绒金渐层猫 -->
      <g transform="translate(166, 152)">
        <!-- 身体与蜷曲虎斑尾巴 -->
        <path d="M -62 12 C -68 -26 -28 -48 24 -44 C 70 -40 90 -10 80 18 C 70 40 24 44 -20 40 C -50 38 -58 26 -62 12 Z"
              fill="url(#bodyGrad)" stroke="{INK}" stroke-width="4.8"/>
        <!-- 背部温暖金色虎斑条纹 -->
        <path d="M 10 -41 C 14 -24 14 -16 12 -8" stroke="{FUR_GOLD_DARK}" stroke-width="6.5" opacity="0.72" fill="none"/>
        <path d="M 30 -38 C 35 -22 34 -12 30 -4" stroke="{FUR_GOLD_DARK}" stroke-width="6.5" opacity="0.72" fill="none"/>
        <path d="M 52 -30 C 56 -16 54 -6 48 2" stroke="{FUR_GOLD_DARK}" stroke-width="6.0" opacity="0.68" fill="none"/>
        <!-- 舒适盘绕的尾巴 -->
        <path d="M 74 16 C 92 22 92 40 68 42 C 48 44 38 34 46 26"
              fill="{FUR_GOLD}" stroke="{INK}" stroke-width="4.6"/>
        <!-- 乖巧并拢的两只小前爪 -->
        <ellipse cx="-48" cy="30" rx="16" ry="11" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.4"/>
        <ellipse cx="-16" cy="34" rx="16" ry="11" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.4"/>
      </g>
      {cat_head(122, 118, scale=1.08, expr="happy", rot=-6, sw=4.6)}
    """
    return svg_wrap(320, 260, body)


def build_cat_profile_box() -> str:
    """屏 8：我的小角落 — 金渐层猫从「档案盒」探出 + 小粉兔 + 小蓝鼠 + 照片与黄色四瓣花"""
    body = f"""
      {flower(54, 48, 14, -12)}
      {flower(308, 42, 15, 16)}
      {flower(40, 108, 11, 20)}
      {sparkle(114, 34, 6)}
      {sparkle(258, 30, 6)}

      <!-- 打开的淡蓝档案盒后半部 -->
      <g transform="translate(106, 84)">
        <!-- 后盖板 -->
        <polygon points="8,44 26,-4 156,12 138,60" fill="{BOX_INNER}" stroke="{INK}" stroke-width="4.4"/>
        <!-- 盒内插着的绿叶与纪念卡片 -->
        <rect x="92" y="10" width="38" height="46" rx="5" transform="rotate(14 92 10)" fill="#DDF0DF" stroke="{INK}" stroke-width="3.4"/>
        <rect x="20" y="18" width="34" height="42" rx="5" transform="rotate(-14 20 18)" fill="#FCEEC3" stroke="{INK}" stroke-width="3.4"/>
      </g>

      <!-- 盒子里探出身子的小猫 -->
      {cat_head(176, 102, scale=0.92, expr="smile_open", rot=3, sw=4.6)}
      <!-- 扒在盒沿的小爪子 -->
      <ellipse cx="144" cy="134" rx="12" ry="9" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.2"/>
      <ellipse cx="206" cy="138" rx="12" ry="9" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.2"/>

      <!-- 档案盒前半部（带超清「档案盒」手账标牌） -->
      <g transform="translate(106, 84)">
        <polygon points="8,44 128,58 128,136 8,118" fill="url(#boxGrad)" stroke="{INK}" stroke-width="4.4"/>
        <polygon points="128,58 164,34 164,110 128,136" fill="{BOX_SIDE}" stroke="{INK}" stroke-width="4.4"/>
        <!-- 清晰白色标牌 + 无乱码中文「档案盒」 -->
        <polygon points="24,68 112,78 112,118 24,106" fill="#FFFDF8" stroke="{INK}" stroke-width="3.2"/>
        <text x="68" y="99" text-anchor="middle" font-size="21" font-weight="800" fill="{INK}" font-family="STHeiti, Hiragino Sans GB, sans-serif" transform="rotate(6.5 68 99)">档案盒</text>
      </g>

      <!-- 左侧小粉兔捧着相片 -->
      <g transform="translate(66, 180)">
        <ellipse cx="-10" cy="-38" rx="8.5" ry="23" transform="rotate(-14 -10 -38)" fill="{BUNNY_PINK}" stroke="{INK}" stroke-width="4.2"/>
        <ellipse cx="8" cy="-38" rx="8.5" ry="23" transform="rotate(8 8 -38)" fill="{BUNNY_PINK}" stroke="{INK}" stroke-width="4.2"/>
        <ellipse cx="-10" cy="-36" rx="3.8" ry="13" transform="rotate(-14 -10 -36)" fill="{BUNNY_SHADE}"/>
        <ellipse cx="8" cy="-36" rx="3.8" ry="13" transform="rotate(8 8 -36)" fill="{BUNNY_SHADE}"/>
        <path d="M -22 30 C -26 -8 -10 -24 6 -22 C 24 -20 30 0 24 32 C 18 42 -16 42 -22 30 Z"
              fill="{BUNNY_PINK}" stroke="{INK}" stroke-width="4.2"/>
        <circle cx="0" cy="-4" r="3.1" fill="{INK}"/>
        <circle cx="13" cy="-3" r="3.1" fill="{INK}"/>
        <ellipse cx="7" cy="4" rx="2.4" ry="1.6" fill="#E6808A"/>
        <!-- 小照片卡 -->
        <rect x="14" y="4" width="26" height="32" rx="4" transform="rotate(-10 14 4)" fill="#FFFDF8" stroke="{INK}" stroke-width="3.2"/>
        <rect x="18" y="9" width="18" height="16" rx="2" transform="rotate(-10 14 4)" fill="#FCEEC3"/>
      </g>

      <!-- 散落在盒前的两张手账拍立得照片 -->
      <g transform="translate(116, 224) rotate(-14)">
        <rect x="0" y="0" width="38" height="28" rx="4" fill="#FFFDF8" stroke="{INK}" stroke-width="3.0"/>
        <rect x="4" y="4" width="30" height="15" rx="2" fill="#DDF0DF"/>
      </g>
      <g transform="translate(168, 228) rotate(12)">
        <rect x="0" y="0" width="38" height="28" rx="4" fill="#FFFDF8" stroke="{INK}" stroke-width="3.0"/>
        <rect x="4" y="4" width="30" height="15" rx="2" fill="#D8E8FA"/>
      </g>

      <!-- 右侧蓝灰小老鼠与星星 -->
      <g transform="translate(302, 206)">
        <circle cx="-13" cy="-14" r="9" fill="{MOUSE_BLUE}" stroke="{INK}" stroke-width="3.8"/>
        <circle cx="8" cy="-16" r="9" fill="{MOUSE_BLUE}" stroke="{INK}" stroke-width="3.8"/>
        <circle cx="-13" cy="-14" r="4" fill="{BUNNY_PINK}"/>
        <circle cx="8" cy="-16" r="4" fill="{BUNNY_PINK}"/>
        <ellipse cx="0" cy="6" rx="20" ry="16" fill="{MOUSE_BLUE}" stroke="{INK}" stroke-width="4.0"/>
        <circle cx="-7" cy="3" r="2.7" fill="{INK}"/>
        <circle cx="5" cy="3" r="2.7" fill="{INK}"/>
        <circle cx="-1" cy="8" r="2.2" fill="#E6808A"/>
        <path d="M 19 12 C 30 14 34 2 26 -4" fill="none" stroke="{INK}" stroke-width="3.2"/>
      </g>
      {star(272, 222, 11)}
    """
    return svg_wrap(360, 270, body)


def build_cat_face(expr: str, with_paws: bool = False, with_syringe: bool = False) -> str:
    """屏 5 时间线 4 款超清手绘猫咪状态头像"""
    extra = ""
    if with_paws:
        extra = f"""
          <ellipse cx="64" cy="116" rx="16" ry="13" transform="rotate(-18 64 116)" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.4"/>
          <ellipse cx="136" cy="116" rx="16" ry="13" transform="rotate(18 136 116)" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.4"/>
        """
    if with_syringe:
        extra = f"""
          <g transform="translate(150, 96) rotate(32)">
            <rect x="-8" y="-22" width="16" height="36" rx="4" fill="#D8E8FA" stroke="{INK}" stroke-width="3.6"/>
            <rect x="-8" y="-4" width="16" height="16" fill="#9EC5EC"/>
            <line x1="-10" y1="-28" x2="10" y2="-28" stroke="{INK}" stroke-width="3.6"/>
            <line x1="0" y1="-28" x2="0" y2="-22" stroke="{INK}" stroke-width="3.6"/>
            <line x1="0" y1="14" x2="0" y2="28" stroke="{INK}" stroke-width="3.0"/>
            <line x1="-4" y1="-10" x2="2" y2="-10" stroke="{INK}" stroke-width="2.4"/>
            <line x1="-4" y1="-2" x2="2" y2="-2" stroke="{INK}" stroke-width="2.4"/>
          </g>
        """
    body = f"""
      {cat_head(100, 82, scale=1.22, expr=expr, rot=0, sw=4.6)}
      {extra}
    """
    return svg_wrap(200, 152, body)


def build_symptom_soft_stool() -> str:
    """症状 1：软便 — 委屈小猫蹲坐在便便旁"""
    body = f"""
      <!-- 蹲坐身体 -->
      <g transform="translate(88, 118)">
        <path d="M -32 14 C -48 10 -52 -8 -42 -14" fill="none" stroke="{INK}" stroke-width="4.6"/>
        <path d="M -28 24 C -30 -8 -18 -24 0 -24 C 18 -24 30 -8 28 24 C 26 36 14 38 0 38 C -14 38 -26 36 -28 24 Z"
              fill="url(#bodyGrad)" stroke="{INK}" stroke-width="4.6"/>
        <ellipse cx="-10" cy="34" rx="10" ry="7" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.0"/>
        <ellipse cx="10" cy="34" rx="10" ry="7" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.0"/>
      </g>
      {cat_head(88, 66, scale=0.88, expr="worried", rot=-4, sw=4.6)}

      <!-- 可爱手绘小便便 + 淡淡臭气波浪 -->
      <g transform="translate(178, 128)">
        <path d="M -12 -32 Q -16 -42 -10 -50 M 6 -34 Q 2 -44 8 -52" fill="none" stroke="#8F7D6A" stroke-width="2.8"/>
        <path d="M -28 20 C -30 8 -20 4 -12 4 C -18 -6 -10 -14 0 -14 C -4 -22 6 -28 10 -18 C 18 -14 22 -4 14 4 C 24 4 30 10 28 20 C 26 28 -26 28 -28 20 Z"
              fill="#9B724E" stroke="{INK}" stroke-width="4.2"/>
      </g>
    """
    return svg_wrap(240, 170, body)


def build_symptom_vomit() -> str:
    """症状 2：呕吐 — 弓背皱眼小猫 + 浅黄呕吐小水洼"""
    body = f"""
      <!-- 浅黄绿色小水洼 -->
      <path d="M 56 148 C 40 140 46 124 68 126 C 80 118 104 124 110 136 C 116 148 80 158 56 148 Z"
            fill="#E3E69A" stroke="{INK}" stroke-width="4.0"/>
      <ellipse cx="74" cy="138" rx="9" ry="4.5" fill="#F2F4BC"/>

      <!-- 弓背身体 -->
      <g transform="translate(150, 112)">
        <path d="M 38 14 C 54 12 60 -4 50 -14" fill="none" stroke="{INK}" stroke-width="4.6"/>
        <path d="M -42 26 C -44 -14 -16 -36 16 -32 C 42 -28 50 -2 44 26 C 40 38 22 40 16 32 L 10 22 L -16 26 C -26 38 -40 38 -42 26 Z"
              fill="url(#bodyGrad)" stroke="{INK}" stroke-width="4.6"/>
        <ellipse cx="16" cy="-12" rx="14" ry="9" fill="{FUR_GOLD}" opacity="0.82"/>
      </g>
      {cat_head(100, 74, scale=0.88, expr="gag", rot=-18, sw=4.6)}
      <!-- 嘴部连向水洼的轻柔呕吐小水流 -->
      <path d="M 96 93 Q 84 112 78 130" fill="none" stroke="#DCE28A" stroke-width="10" stroke-linecap="round"/>
      <path d="M 92 94 Q 80 112 74 129 M 100 94 Q 89 112 83 129" fill="none" stroke="{INK}" stroke-width="2.8" stroke-linecap="round"/>
    """
    return svg_wrap(240, 170, body)


def build_symptom_lethargic() -> str:
    """症状 3：精神差 — 蔫蔫趴平在地上眯眼的小猫"""
    body = f"""
      <!-- 软趴趴的扁平身体 -->
      <g transform="translate(132, 114)">
        <path d="M 60 6 C 78 2 84 -14 74 -22" fill="none" stroke="{INK}" stroke-width="4.8"/>
        <path d="M -78 18 C -76 -16 -30 -32 22 -28 C 60 -24 76 0 66 22 C 58 34 -68 34 -78 18 Z"
              fill="url(#bodyGrad)" stroke="{INK}" stroke-width="4.8"/>
        <path d="M 6 -27 C 10 -12 8 -4 6 4" stroke="{FUR_GOLD_DARK}" stroke-width="6.0" opacity="0.72" fill="none"/>
        <path d="M 26 -24 C 30 -10 28 -2 24 6" stroke="{FUR_GOLD_DARK}" stroke-width="6.0" opacity="0.72" fill="none"/>
        <!-- 垂在地面上的小爪 -->
        <ellipse cx="-68" cy="24" rx="14" ry="8" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.2"/>
        <ellipse cx="44" cy="26" rx="14" ry="8" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.2"/>
      </g>
      {cat_head(86, 94, scale=0.92, expr="sleepy", rot=-8, sw=4.6)}
      <!-- 疲惫小云朵/叹气 -->
      <path d="M 164 46 Q 170 38 178 44 Q 186 40 188 48" fill="none" stroke="#9B9287" stroke-width="3.0"/>
    """
    return svg_wrap(240, 170, body)


def build_symptom_rash() -> str:
    """症状 4：皮肤红疹 — 抓痒痒且带红疹点点的小猫"""
    body = f"""
      <!-- 周围痒痒颤动短线 -->
      <path d="M 48 64 Q 42 74 48 84 M 192 64 Q 198 74 192 84" fill="none" stroke="#E06D62" stroke-width="3.4"/>
      <path d="M 38 72 Q 34 78 38 84 M 202 72 Q 206 78 202 84" fill="none" stroke="#E06D62" stroke-width="2.8"/>

      <g transform="translate(120, 122)">
        <path d="M -32 22 C -34 -12 -20 -26 0 -26 C 20 -26 34 -12 32 22 C 30 34 -30 34 -32 22 Z"
              fill="url(#bodyGrad)" stroke="{INK}" stroke-width="4.6"/>
        <!-- 胸口红疹点 -->
        <circle cx="-10" cy="4" r="3.2" fill="#E96E63"/>
        <circle cx="8" cy="10" r="3.0" fill="#E96E63"/>
        <circle cx="-2" cy="18" r="2.8" fill="#E96E63"/>
        <circle cx="16" cy="0" r="2.6" fill="#E96E63"/>
        <!-- 挠脸的小爪子 -->
        <ellipse cx="-26" cy="-8" rx="11" ry="9" transform="rotate(-24 -26 -8)" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.2"/>
        <ellipse cx="14" cy="28" rx="11" ry="8" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.2"/>
      </g>
      {cat_head(120, 68, scale=0.92, expr="itchy", rot=2, sw=4.6)}
    """
    return svg_wrap(240, 170, body)


def build_symptom_sneeze() -> str:
    """症状 5：打喷嚏 — 紧闭眼捂鼻子喷出小气团的金渐层猫"""
    body = f"""
      <g transform="translate(106, 122)">
        <path d="M -32 22 C -34 -10 -18 -24 0 -24 C 18 -24 34 -10 32 22 C 30 34 -30 34 -32 22 Z"
              fill="url(#bodyGrad)" stroke="{INK}" stroke-width="4.6"/>
      </g>
      {cat_head(106, 70, scale=0.94, expr="sneeze", rot=-4, sw=4.6)}
      <!-- 捂住鼻子的小双爪 -->
      <ellipse cx="94" cy="106" rx="13" ry="11" transform="rotate(-18 94 106)" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.4"/>
      <ellipse cx="120" cy="106" rx="13" ry="11" transform="rotate(18 120 106)" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.4"/>
      <!-- 喷嚏气流线与小水滴 -->
      <g stroke="{INK}" stroke-width="3.2" fill="none">
        <path d="M 164 68 L 194 56"/>
        <path d="M 168 82 L 204 82"/>
        <path d="M 164 96 L 194 108"/>
      </g>
      <circle cx="204" cy="52" r="4" fill="#9EC5EC" stroke="{INK}" stroke-width="2.2"/>
      <circle cx="212" cy="82" r="3.6" fill="#9EC5EC" stroke="{INK}" stroke-width="2.2"/>
    """
    return svg_wrap(240, 170, body)


def build_symptom_no_appetite() -> str:
    """症状 6：不爱吃 — 闷闷不乐看着满满蓝猫碗的小猫"""
    body = f"""
      <g transform="translate(82, 122)">
        <path d="M -28 22 C -30 -8 -16 -22 0 -22 C 16 -22 30 -8 28 22 C 26 32 -26 32 -28 22 Z"
              fill="url(#bodyGrad)" stroke="{INK}" stroke-width="4.6"/>
        <ellipse cx="-10" cy="30" rx="10" ry="7" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.0"/>
        <ellipse cx="10" cy="30" rx="10" ry="7" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="4.0"/>
      </g>
      {cat_head(82, 70, scale=0.88, expr="sad", rot=-5, sw=4.6)}

      <!-- 满满的淡蓝色猫粮碗 -->
      <g transform="translate(174, 126)">
        <!-- 堆得满满的棕色猫粮 -->
        <path d="M -30 -4 C -24 -24 24 -24 30 -4 Z" fill="#A6764E" stroke="{INK}" stroke-width="4.0"/>
        <circle cx="-10" cy="-11" r="2.6" fill="#7D5432"/>
        <circle cx="4" cy="-14" r="2.6" fill="#7D5432"/>
        <circle cx="14" cy="-9" r="2.4" fill="#7D5432"/>
        <circle cx="-2" cy="-6" r="2.5" fill="#7D5432"/>
        <!-- 淡蓝宠物碗身 -->
        <path d="M -36 -4 L 36 -4 L 42 22 C 42 28 -42 28 -42 22 Z" fill="#9EC5EC" stroke="{INK}" stroke-width="4.4"/>
        <ellipse cx="0" cy="-4" rx="36" ry="7" fill="#D8E8FA" stroke="{INK}" stroke-width="3.6"/>
      </g>
    """
    return svg_wrap(240, 170, body)


def build_yellow_flower() -> str:
    return svg_wrap(120, 120, flower(60, 60, r=40.0, rot=12.0))


ASSETS: list[tuple[str, str, int]] = [
    ("cat_archive_box.png", build_cat_archive_box(), 960),
    ("cat_peeking.png", build_cat_peeking(), 620),
    ("cat_running.png", build_cat_running(), 780),
    ("cat_pillow_rest.png", build_cat_pillow_rest(), 860),
    ("cat_profile_box.png", build_cat_profile_box(), 960),
    ("cat_face_happy.png", build_cat_face("wink", with_paws=True), 480),
    ("cat_face_calm.png", build_cat_face("calm"), 480),
    ("cat_face_checkup.png", build_cat_face("smile_open"), 480),
    ("cat_face_vaccine.png", build_cat_face("smile_open", with_syringe=True), 480),
    ("symptom_soft_stool.png", build_symptom_soft_stool(), 600),
    ("symptom_vomit.png", build_symptom_vomit(), 600),
    ("symptom_lethargic.png", build_symptom_lethargic(), 600),
    ("symptom_rash.png", build_symptom_rash(), 600),
    ("symptom_sneeze.png", build_symptom_sneeze(), 600),
    ("symptom_no_appetite.png", build_symptom_no_appetite(), 600),
    ("yellow_flower.png", build_yellow_flower(), 320),
]


def render_all() -> None:
    for fname, svg_str, target_w in ASSETS:
        png_bytes = resvg_py.svg_to_bytes(
            svg_string=svg_str,
            width=target_w,
            background=None,
            skip_system_fonts=False,
            font_files=FONT_FILES if FONT_FILES else None,
        )
        out_path = OUT_DIR / fname
        out_path.write_bytes(png_bytes)
        im = Image.open(out_path)
        print(f"[HD OK] {fname:26s} -> {im.size[0]}x{im.size[1]} ({len(png_bytes)//1024} KB)")

    # 生成高清质检拼图
    cols = 4
    rows = math.ceil(len(ASSETS) / cols)
    cw, ch = 260, 240
    sheet = Image.new("RGBA", (cols * cw, rows * ch), (244, 240, 232, 255))
    draw = ImageDraw.Draw(sheet)
    sq = 16
    for y in range(0, sheet.height, sq):
        for x in range(0, sheet.width, sq):
            if ((x // sq) + (y // sq)) % 2 == 0:
                draw.rectangle((x, y, x + sq, y + sq), fill=(232, 228, 220, 255))

    for idx, (fname, _, _) in enumerate(ASSETS):
        r, c = divmod(idx, cols)
        im = Image.open(OUT_DIR / fname).convert("RGBA")
        im.thumbnail((cw - 24, ch - 42), Image.Resampling.LANCZOS)
        ox = c * cw + (cw - im.width) // 2
        oy = r * ch + (ch - 24 - im.height) // 2
        sheet.alpha_composite(im, (ox, oy))
        draw.rectangle((c * cw, r * ch, (c + 1) * cw - 1, (r + 1) * ch - 1), outline=(185, 180, 170, 255))
        draw.text((c * cw + 10, (r + 1) * ch - 20), fname.replace(".png", ""), fill=(47, 43, 40, 255))

    preview = ROOT / "scripts" / "mascot_contact_sheet_hd.jpg"
    sheet.convert("RGB").save(preview, quality=94)
    print(f"[HD OK] Contact sheet saved to {preview}")


if __name__ == "__main__":
    render_all()
