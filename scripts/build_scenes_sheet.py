#!/usr/bin/env python3
"""
生成与 symptoms_sheet.png / daily_icons_sheet.png 同款「手绘蜡笔线 + 水彩晕染」画风的 2x2 scenes_sheet.png（纯白底、宽留白），
并同步刷新探头猫/奔跑猫/枕头猫/时间线头像的手绘蜡笔质感，使全端视觉浑然一体。
（若用户后续自行放入 scenes_sheet.png，直接运行 scripts/slice_assets.py 即可切分覆盖）
"""
from __future__ import annotations

import math
from pathlib import Path
import resvg_py

ROOT = Path(__file__).resolve().parent.parent
MASCOT_DIR = ROOT / "miniprogram" / "assets" / "mascot"
MASCOT_DIR.mkdir(parents=True, exist_ok=True)

INK = "#26211D"
FUR_GOLD = "#F3BD73"
FUR_APRICOT = "#F7CE8E"
FUR_CREAM = "#FFF7E5"
STRIPE = "#D38E40"
EAR_PINK = "#F8C3B9"
CHEEK = "#F6ADA5"
FLOWER_Y = "#F8D43A"
FLOWER_OUT = "#D4A71A"

FONT_FILES = [
    p
    for p in (
        "/System/Library/Fonts/STHeiti Medium.ttc",
        "/System/Library/Fonts/Hiragino Sans GB.ttc",
        "/System/Library/Fonts/Supplemental/Arial Unicode.ttf",
    )
    if Path(p).exists()
]

# 手绘蜡笔微肌理滤镜 + 水彩渐变定义（还原用户上传新图的蜡笔毛边与柔和晕染）
WATERCOLOR_DEFS = """
<defs>
  <filter id="crayon" x="-8%" y="-8%" width="116%" height="116%">
    <feTurbulence type="fractalNoise" baseFrequency="0.065" numOctaves="2" seed="7" result="noise"/>
    <feDisplacementMap in="SourceGraphic" in2="noise" scale="1.9" xChannelSelector="R" yChannelSelector="G"/>
  </filter>
  <radialGradient id="wcHead" cx="50%" cy="68%" r="65%">
    <stop offset="0%" stop-color="#FFFDF5"/>
    <stop offset="52%" stop-color="#FCEAC7"/>
    <stop offset="100%" stop-color="#F3BE75"/>
  </radialGradient>
  <radialGradient id="wcBody" cx="46%" cy="62%" r="65%">
    <stop offset="0%" stop-color="#FFFDF6"/>
    <stop offset="55%" stop-color="#FDECC9"/>
    <stop offset="100%" stop-color="#F4C37E"/>
  </radialGradient>
  <linearGradient id="wcBox" x1="0%" y1="0%" x2="100%" y2="100%">
    <stop offset="0%" stop-color="#DCEBFA"/>
    <stop offset="100%" stop-color="#B9D5F0"/>
  </linearGradient>
  <linearGradient id="wcMint" x1="0%" y1="0%" x2="100%" y2="100%">
    <stop offset="0%" stop-color="#E4F4E6"/>
    <stop offset="100%" stop-color="#BFE3C6"/>
  </linearGradient>
</defs>
"""


def flower(cx: float, cy: float, r: float = 13.0, rot: float = 12.0) -> str:
    pr = r * 0.62
    off = r * 0.55
    return f"""
    <g transform="translate({cx},{cy}) rotate({rot})">
      <ellipse cx="0" cy="{-off:.1f}" rx="{pr*0.86:.1f}" ry="{pr:.1f}" fill="{FLOWER_Y}" stroke="{FLOWER_OUT}" stroke-width="2.4"/>
      <ellipse cx="0" cy="{off:.1f}" rx="{pr*0.86:.1f}" ry="{pr:.1f}" fill="{FLOWER_Y}" stroke="{FLOWER_OUT}" stroke-width="2.4"/>
      <ellipse cx="{-off:.1f}" cy="0" rx="{pr:.1f}" ry="{pr*0.86:.1f}" fill="{FLOWER_Y}" stroke="{FLOWER_OUT}" stroke-width="2.4"/>
      <ellipse cx="{off:.1f}" cy="0" rx="{pr:.1f}" ry="{pr*0.86:.1f}" fill="{FLOWER_Y}" stroke="{FLOWER_OUT}" stroke-width="2.4"/>
      <circle cx="0" cy="0" r="{r*0.35:.1f}" fill="#FFFDF2" stroke="{FLOWER_OUT}" stroke-width="1.8"/>
    </g>"""


def sparkle(cx: float, cy: float, s: float = 7.0) -> str:
    return f'<path d="M {cx} {cy-s} Q {cx} {cy} {cx+s} {cy} Q {cx} {cy} {cx} {cy+s} Q {cx} {cy} {cx-s} {cy} Q {cx} {cy} {cx} {cy-s} Z" fill="{FLOWER_Y}" stroke="{INK}" stroke-width="2.2"/>'


def wc_cat_head(cx: float, cy: float, scale: float = 1.0, expr: str = "happy", rot: float = 0.0) -> str:
    """与 symptoms_sheet.png 一脉相承的圆脸黑线金渐层水彩小猫头"""
    sw = 5.4
    base = f"""
      <path d="M -37 -16 C -42 -43 -29 -51 -13 -34" fill="{FUR_GOLD}" stroke="{INK}" stroke-width="{sw}"/>
      <path d="M -31 -22 C -32 -34 -26 -38 -18 -30" fill="{EAR_PINK}"/>
      <path d="M 37 -16 C 42 -43 29 -51 13 -34" fill="{FUR_GOLD}" stroke="{INK}" stroke-width="{sw}"/>
      <path d="M 31 -22 C 32 -34 26 -38 18 -30" fill="{EAR_PINK}"/>

      <path d="M -46 5 C -47 -22 -27 -37 0 -37 C 27 -37 47 -22 46 5 C 45 27 25 36 0 36 C -25 36 -45 27 -46 5 Z"
            fill="url(#wcHead)" stroke="{INK}" stroke-width="{sw}"/>

      <!-- 水彩柔和虎斑与白肚脸颊过渡 -->
      <ellipse cx="0" cy="15" rx="28" ry="18" fill="#FFFDF7" opacity="0.72"/>
      <path d="M -9 -34 L -7 -21 M 0 -35 L 0 -19 M 9 -34 L 7 -21" stroke="{STRIPE}" stroke-width="4.0" opacity="0.85"/>
      <ellipse cx="-25" cy="11" rx="8" ry="5" fill="{CHEEK}" opacity="0.68"/>
      <ellipse cx="25" cy="11" rx="8" ry="5" fill="{CHEEK}" opacity="0.68"/>
      <path d="M -43 5 L -54 3 M -42 13 L -53 16 M 43 5 L 54 3 M 42 13 L 53 16" stroke="{INK}" stroke-width="4.0"/>
    """
    if expr == "wink":
        face = f"""
          <path d="M -21 2 Q -15 -5 -9 2 M 9 2 Q 15 -5 21 2" fill="none" stroke="{INK}" stroke-width="4.0"/>
          <ellipse cx="0" cy="7" rx="2.6" ry="1.8" fill="{INK}"/>
          <path d="M -7 11 Q -3.5 16 0 11 Q 3.5 16 7 11" fill="none" stroke="{INK}" stroke-width="3.4"/>
        """
    elif expr == "curious":
        face = f"""
          <circle cx="-15" cy="2" r="4.6" fill="{INK}"/>
          <circle cx="15" cy="2" r="4.6" fill="{INK}"/>
          <circle cx="-16.5" cy="0.5" r="1.4" fill="#FFFFFF"/>
          <circle cx="13.5" cy="0.5" r="1.4" fill="#FFFFFF"/>
          <circle cx="0" cy="13" r="3.6" fill="#F28F89" stroke="{INK}" stroke-width="2.8"/>
        """
    else:
        face = f"""
          <circle cx="-15" cy="2" r="4.4" fill="{INK}"/>
          <circle cx="15" cy="2" r="4.4" fill="{INK}"/>
          <circle cx="-16.4" cy="0.6" r="1.3" fill="#FFFFFF"/>
          <circle cx="13.6" cy="0.6" r="1.3" fill="#FFFFFF"/>
          <ellipse cx="0" cy="7" rx="2.6" ry="1.8" fill="{INK}"/>
          <path d="M -8 11 Q -4 16 0 11 Q 4 16 8 11" fill="none" stroke="{INK}" stroke-width="3.4"/>
        """
    return f'<g transform="translate({cx},{cy}) rotate({rot}) scale({scale})">{base}{face}</g>'


def scene_1_archive_box() -> str:
    """上排左：scene_archive_box.png — 档案盒主图（金渐层猫 + 淡蓝档案盒 + 小粉兔 + 黄色四瓣花）"""
    return f"""
      {flower(96, 98, 17, -12)}
      {flower(598, 92, 18, 16)}
      {flower(590, 224, 14, -18)}
      {sparkle(216, 76, 8)}
      {sparkle(492, 70, 9)}

      <!-- 打开的档案盒后盖与内页 -->
      <g transform="translate(198, 184)">
        <polygon points="18,86 52,-6 298,22 264,114" fill="#EAF3FC" stroke="{INK}" stroke-width="6.2"/>
        <rect x="44" y="28" width="76" height="92" rx="10" transform="rotate(-11 44 28)" fill="#FCEEC3" stroke="{INK}" stroke-width="5.2"/>
        <rect x="172" y="16" width="82" height="96" rx="10" transform="rotate(13 172 16)" fill="#DDF0DF" stroke="{INK}" stroke-width="5.2"/>
      </g>

      <!-- 从盒中探出的金渐层猫 -->
      {wc_cat_head(342, 212, scale=1.78, expr="happy", rot=3)}
      <ellipse cx="282" cy="276" rx="23" ry="17" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="5.8"/>
      <ellipse cx="402" cy="284" rx="23" ry="17" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="5.8"/>

      <!-- 档案盒正面 -->
      <g transform="translate(198, 184)">
        <polygon points="18,86 246,112 246,262 18,228" fill="url(#wcBox)" stroke="{INK}" stroke-width="6.4"/>
        <polygon points="246,112 312,66 312,212 246,262" fill="#B5D1EC" stroke="{INK}" stroke-width="6.4"/>
        <polygon points="50,130 214,150 214,224 50,202" fill="#FFFDF8" stroke="{INK}" stroke-width="4.8"/>
        <text x="132" y="191" text-anchor="middle" font-size="38" font-weight="800" fill="{INK}" font-family="STHeiti, Hiragino Sans GB, sans-serif" transform="rotate(6.5 132 191)">档案盒</text>
      </g>

      <!-- 左侧粉色小兔 -->
      <g transform="translate(128, 368)">
        <ellipse cx="-18" cy="-68" rx="15" ry="42" transform="rotate(-14 -18 -68)" fill="#FAD4DA" stroke="{INK}" stroke-width="5.8"/>
        <ellipse cx="14" cy="-68" rx="15" ry="42" transform="rotate(8 14 -68)" fill="#FAD4DA" stroke="{INK}" stroke-width="5.8"/>
        <path d="M -40 54 C -46 -16 -18 -44 12 -40 C 42 -36 52 0 42 56 C 32 74 -28 74 -40 54 Z" fill="#FAD4DA" stroke="{INK}" stroke-width="5.8"/>
        <circle cx="0" cy="-8" r="5" fill="{INK}"/>
        <circle cx="22" cy="-6" r="5" fill="{INK}"/>
        <ellipse cx="12" cy="6" rx="4.5" ry="3" fill="#E6808A"/>
      </g>

      <!-- 右侧蓝灰小鼠与花朵 -->
      <g transform="translate(566, 412)">
        <circle cx="-22" cy="-24" r="16" fill="#B9CFE8" stroke="{INK}" stroke-width="5.4"/>
        <circle cx="14" cy="-26" r="16" fill="#B9CFE8" stroke="{INK}" stroke-width="5.4"/>
        <ellipse cx="0" cy="10" rx="34" ry="26" fill="#B9CFE8" stroke="{INK}" stroke-width="5.6"/>
        <circle cx="-12" cy="5" r="4.5" fill="{INK}"/>
        <circle cx="8" cy="5" r="4.5" fill="{INK}"/>
        <path d="M 34 18 C 52 22 58 2 44 -8" fill="none" stroke="{INK}" stroke-width="5.0"/>
      </g>
      {flower(514, 434, 18, 22)}
    """


def scene_2_empty_state() -> str:
    """上排右：scene_empty_state.png — 空状态占位（歪头好奇看空手账本的金渐层猫 + 蒲公英小花）"""
    return f"""
      {flower(132, 132, 17, 15)}
      {flower(566, 148, 19, -15)}
      {sparkle(486, 98, 9)}

      <!-- 摊开的空白奶油手账本 -->
      <g transform="translate(360, 416)">
        <path d="M -186 24 L -24 6 L -8 -74 L -162 -58 Z" fill="#FFFDF7" stroke="{INK}" stroke-width="6.2"/>
        <path d="M 186 24 L 24 6 L 8 -74 L 162 -58 Z" fill="#FFFDF7" stroke="{INK}" stroke-width="6.2"/>
        <path d="M -24 6 Q 0 18 24 6" fill="none" stroke="{INK}" stroke-width="6.0"/>
        <line x1="-136" y1="-32" x2="-46" y2="-42" stroke="#CFE3F7" stroke-width="5.0"/>
        <line x1="-144" y1="-8" x2="-54" y2="-18" stroke="#E6DFD3" stroke-width="4.5" stroke-dasharray="10 8"/>
        <line x1="46" y1="-42" x2="136" y2="-32" stroke="#FCEEC3" stroke-width="6.0"/>
        <line x1="54" y1="-18" x2="144" y2="-8" stroke="#E6DFD3" stroke-width="4.5" stroke-dasharray="10 8"/>
      </g>

      <!-- 趴在手账本后方歪头好奇的金渐层小猫 -->
      <g transform="translate(358, 294)">
        <path d="M 88 28 C 126 18 136 -24 114 -42 C 96 -56 80 -32 92 -12" fill="{FUR_GOLD}" stroke="{INK}" stroke-width="6.2"/>
        <path d="M -78 52 C -82 -8 -46 -38 0 -38 C 46 -38 82 -8 78 52 Z" fill="url(#wcBody)" stroke="{INK}" stroke-width="6.2"/>
        <ellipse cx="0" cy="26" rx="42" ry="24" fill="#FFFDF8" opacity="0.8"/>
      </g>
      {wc_cat_head(354, 214, scale=1.82, expr="curious", rot=-7)}
      <ellipse cx="294" cy="346" rx="26" ry="18" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="6.0"/>
      <ellipse cx="414" cy="346" rx="26" ry="18" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="6.0"/>

      <!-- 小问号气泡装饰 -->
      <path d="M 484 166 C 484 148 508 148 508 164 C 508 176 495 178 495 188" fill="none" stroke="#9EC5EC" stroke-width="6.5"/>
      <circle cx="495" cy="202" r="4.2" fill="#9EC5EC"/>
    """


def scene_3_ai_vet() -> str:
    """下排左：scene_ai_vet.png — AI 听诊猫咪健康助手（佩戴薄荷绿听诊器 + 爱心病历板 + 四瓣花）"""
    return f"""
      {flower(108, 128, 18, -10)}
      {flower(594, 122, 16, 20)}
      {flower(116, 434, 15, 14)}
      {sparkle(574, 396, 9)}

      <!-- 猫咪医生圆润坐姿身体 + 白色小领巾 -->
      <g transform="translate(336, 368)">
        <path d="M 82 54 C 126 42 138 -6 116 -28 C 98 -44 82 -18 92 6" fill="{FUR_GOLD}" stroke="{INK}" stroke-width="6.2"/>
        <path d="M -82 72 C -88 -12 -52 -56 0 -56 C 52 -56 88 -12 82 72 C 76 96 -76 96 -82 72 Z"
              fill="url(#wcBody)" stroke="{INK}" stroke-width="6.4"/>
        <!-- 白色温暖肚皮 -->
        <ellipse cx="0" cy="34" rx="48" ry="44" fill="#FFFDF8" opacity="0.88"/>

        <!-- 薄荷蓝听诊器挂在脖子上 -->
        <path d="M -46 -32 C -52 24 -22 48 0 48 C 22 48 52 24 46 -32" fill="none" stroke="#6FB3B8" stroke-width="8.5"/>
        <path d="M -46 -32 C -52 24 -22 48 0 48 C 22 48 52 24 46 -32" fill="none" stroke="{INK}" stroke-width="3.2"/>
        <path d="M 0 48 C 0 74 -34 86 -56 72" fill="none" stroke="{INK}" stroke-width="5.6"/>
        <circle cx="-64" cy="68" r="18" fill="#D8E8FA" stroke="{INK}" stroke-width="5.6"/>
        <circle cx="-64" cy="68" r="7" fill="#9EC5EC" stroke="{INK}" stroke-width="3.4"/>

        <!-- 右侧捧着爱心健康手账夹板 -->
        <g transform="translate(88, 14) rotate(8)">
          <rect x="-46" y="-58" width="92" height="116" rx="14" fill="#FCEEC3" stroke="{INK}" stroke-width="5.8"/>
          <rect x="-22" y="-68" width="44" height="18" rx="7" fill="#9EC5EC" stroke="{INK}" stroke-width="4.8"/>
          <!-- 爱心爪印标志 -->
          <path d="M 0 14 C -24 -4 -28 -26 -12 -28 C -4 -29 0 -22 0 -18 C 0 -22 4 -29 12 -28 C 28 -26 24 -4 0 14 Z"
                fill="#FADCD9" stroke="{INK}" stroke-width="4.2"/>
          <line x1="-26" y1="32" x2="26" y2="32" stroke="{INK}" stroke-width="4.5"/>
        </g>

        <ellipse cx="-38" cy="84" rx="22" ry="15" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="5.6"/>
        <ellipse cx="22" cy="84" rx="22" ry="15" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="5.6"/>
      </g>

      {wc_cat_head(336, 266, scale=1.9, expr="happy", rot=-3)}
      <!-- 头顶俏皮护士/健康小贴纸帽 -->
      <g transform="translate(334, 174) rotate(-3)">
        <path d="M -34 12 L -26 -18 L 26 -18 L 34 12 Z" fill="#FFFDF8" stroke="{INK}" stroke-width="5.2"/>
        <line x1="0" y1="-10" x2="0" y2="4" stroke="#E96E63" stroke-width="5.2"/>
        <line x1="-7" y1="-3" x2="7" y2="-3" stroke="#E96E63" stroke-width="5.2"/>
      </g>
    """


def scene_4_community() -> str:
    """下排右：scene_community.png — 社区同城聚会（彩色三角旗 + 两只毛孩子草坪欢聚 + 黄色四瓣花）"""
    return f"""
      <!-- 顶部同城聚会马卡龙三角彩旗 -->
      <path d="M 88 104 Q 360 158 632 104" fill="none" stroke="{INK}" stroke-width="5.2"/>
      <polygon points="134,114 176,122 152,166" fill="#FADCD9" stroke="{INK}" stroke-width="4.6"/>
      <polygon points="218,126 264,132 238,178" fill="#FCEEC3" stroke="{INK}" stroke-width="4.6"/>
      <polygon points="312,134 360,135 336,182" fill="#D8E8FA" stroke="{INK}" stroke-width="4.6"/>
      <polygon points="406,133 454,128 432,178" fill="#DDF0DF" stroke="{INK}" stroke-width="4.6"/>
      <polygon points="498,123 542,115 524,166" fill="#E8DFF5" stroke="{INK}" stroke-width="4.6"/>

      {flower(104, 214, 16, -15)}
      {flower(612, 206, 17, 18)}
      {sparkle(360, 214, 8)}

      <!-- 柔和薄荷草坪垫 -->
      <ellipse cx="360" cy="452" rx="248" ry="44" fill="url(#wcMint)" stroke="{INK}" stroke-width="5.4"/>

      <!-- 左侧金渐层小猫 -->
      <g transform="translate(238, 378)">
        <path d="M -56 38 C -92 28 -96 -12 -76 -26 C -60 -36 -50 -14 -58 6" fill="{FUR_GOLD}" stroke="{INK}" stroke-width="5.8"/>
        <path d="M -56 58 C -60 -6 -34 -38 0 -38 C 34 -38 60 -6 56 58 C 52 76 -52 76 -56 58 Z"
              fill="url(#wcBody)" stroke="{INK}" stroke-width="5.8"/>
        <ellipse cx="0" cy="26" rx="32" ry="30" fill="#FFFDF8" opacity="0.85"/>
        <ellipse cx="-20" cy="68" rx="17" ry="12" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="5.2"/>
        <ellipse cx="20" cy="68" rx="17" ry="12" fill="{FUR_CREAM}" stroke="{INK}" stroke-width="5.2"/>
      </g>
      {wc_cat_head(242, 286, scale=1.45, expr="wink", rot=5)}

      <!-- 右侧奶油白/浅橘好朋友小猫狗 -->
      <g transform="translate(482, 378)">
        <path d="M 56 38 C 92 28 96 -12 76 -26 C 60 -36 50 -14 58 6" fill="#F6D5A8" stroke="{INK}" stroke-width="5.8"/>
        <path d="M -56 58 C -60 -6 -34 -38 0 -38 C 34 -38 60 -6 56 58 C 52 76 -52 76 -56 58 Z"
              fill="#FFF8EB" stroke="{INK}" stroke-width="5.8"/>
        <ellipse cx="-20" cy="68" rx="17" ry="12" fill="#FFFDF8" stroke="{INK}" stroke-width="5.2"/>
        <ellipse cx="20" cy="68" rx="17" ry="12" fill="#FFFDF8" stroke="{INK}" stroke-width="5.2"/>
      </g>
      {wc_cat_head(478, 286, scale=1.45, expr="happy", rot=-5)}

      <!-- 中间友谊小爱心 -->
      <path d="M 360 320 C 338 302 334 282 348 280 C 355 279 360 286 360 290 C 360 286 365 279 372 280 C 386 282 382 302 360 320 Z"
            fill="#FADCD9" stroke="{INK}" stroke-width="4.6"/>
    """


def build_scenes_sheet(target: Path) -> None:
    """生成 1440x1440 纯白底宽留白 2x2 scenes_sheet.png"""
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 1440" width="1440" height="1440">
      {WATERCOLOR_DEFS}
      <rect x="0" y="0" width="1440" height="1440" fill="#FFFFFF"/>
      <g filter="url(#crayon)" stroke-linecap="round" stroke-linejoin="round">
        <g transform="translate(0, 40)">{scene_1_archive_box()}</g>
        <g transform="translate(720, 40)">{scene_2_empty_state()}</g>
        <g transform="translate(0, 760)">{scene_3_ai_vet()}</g>
        <g transform="translate(720, 760)">{scene_4_community()}</g>
      </g>
    </svg>'''
    png_bytes = resvg_py.svg_to_bytes(
        svg_string=svg,
        width=1440,
        background="#FFFFFF",
        skip_system_fonts=False,
        font_files=FONT_FILES if FONT_FILES else None,
    )
    target.write_bytes(png_bytes)
    print(f"[OK] Generated 2x2 scenes_sheet.png ({len(png_bytes)//1024} KB)")


if __name__ == "__main__":
    sheet_path = ROOT / "scenes_sheet.png"
    build_scenes_sheet(sheet_path)
