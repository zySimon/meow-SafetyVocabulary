# 绘本宠档（毛孩子手账）— 一期开发工程

基于 **「电子宠物档案卡 + AI 症状快查」** 为核心闭环的轻量微信小程序与 FastAPI 后端，采用 **绘本手账 × 毛绒黑线金渐层猫** 视觉规范。

## 工程目录

```text
├── PRD_PHASE1.md                # 一期完整产品需求文档
├── scripts/slice_symptoms.py    # 设计稿猫咪贴纸自动切图与外侧透明抠图脚本
├── miniprogram/                 # 微信小程序原生前端（可直接导入微信开发者工具）
│   ├── custom-tab-bar/          # 5 槽自定义底部导航栏（今天|成长档案|[+]|社区同城|我的）
│   ├── components/              # pet-id-card / doodle-card / quick-fab / triage-badge / onboarding-modal
│   ├── pages/                   # archive / timeline / pet-card / record-create / ai-vet / community / event-detail / profile
│   ├── assets/mascot/           # 16 张毛绒金渐层猫与黄色四瓣花透明 PNG
│   └── styles/theme.wxss        # 全局绘本手账 Design Tokens
├── server/                      # FastAPI + SQLite/PostgreSQL 后端
│   ├── main.py                  # FastAPI 应用入口 + 预览托管
│   ├── database.py              # 核心 9 张表 Schema 与演示种子数据
│   ├── models.py                # Pydantic 数据契约（含二期 product_id 钩子）
│   ├── routes/                  # pets / records / reminders / ai_triage / posts / local_events
│   ├── services/                # ai_vet_service.py（含高危红线硬拦截）/ pdf_service.py（单页中文就诊PDF）
│   └── tests/test_phase1_dod.py # 一期 DoD 自动化验收测试
└── preview/                     # 1:1 绘本手账风 Web 真机交互预览（直连真实后端）
```

## 快速启动

### 1. 启动后端与 1:1 真机交互预览
```bash
cd /Users/yangzhou/.gemini/antigravity/scratch/pet-journal-miniapp
.venv/bin/uvicorn server.main:app --host 127.0.0.1 --port 8000 --reload
```
- 真机交互预览（8 大核心屏实时联调）：`http://127.0.0.1:8000/`
- OpenAPI 接口文档：`http://127.0.0.1:8000/docs`

### 2. 运行全量 DoD 与 Phase 1.5 自动化测试
```bash
.venv/bin/pytest -v server/tests/
```

### 3. 全套手绘切图与双端资产同步
将 `symptoms_sheet.png`（3×2）、`daily_icons_sheet.png`（2×3）、`scenes_sheet.png`（2×2）放在项目根目录，一键切图、去外侧白底并同步至小程序与 Web 预览端：
```bash
.venv/bin/python3 scripts/slice_assets.py
```

### 4. 微信小程序开发者工具导入与多模态 AI 环境变量
- **直接导入项目根目录** `/Users/yangzhou/.gemini/antigravity/scratch/pet-journal-miniapp` 或导入 `miniprogram/` 目录均可直接识别 `app.json`（小程序主包总大小约 `370KB`，远小于 `2MB` 限制）。
- 如需接入真实视觉多模态大模型，配置环境变量 `AI_API_BASE`、`AI_API_KEY`、`AI_MODEL`（未配置或 >20s 超时自动优雅降级至档案感知规则分诊引擎并标记 `is_fallback: true`，前置+后置双保险红线拦截始终生效）。
