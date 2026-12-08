# 绘本宠档（毛孩子手账）— 一期开发 PRD (`PRD_PHASE1.md`)

## 一、产品目标与一期边界

### 1.1 产品定位与核心原则
- **产品定位**：面向养宠人群的轻量微信小程序，以 **「电子宠物档案卡 + AI 症状快查」** 为核心刚需，串联随手记录、周期提醒、社区经验互助与同城活动打卡。
- **核心闭环原则**：任何一端（提醒打卡、AI 问诊、社区发帖、同城打卡）产生的数据都可一键沉淀至宠物档案，**拒绝强制填表**。

### 1.2 一期（MVP）vs 二期（预留钩子）

| 范围 | 一期 MVP（本次必做） | 二期规划（本次仅在数据结构/入口预留） |
| :--- | :--- | :--- |
| **档案与记录** | 宠物电子档案卡（公开/私密切换）、4 类随手记录、时间线/分类/体重趋势图、导出就诊 PDF | 疫苗本/病历 OCR 识别、家庭成员共享权限 |
| **AI 症状快查** | 绑定宠物档案上下文、症状标签+拍照/文字输入、3 级风险分流、一键入档与设提醒 | 多轮追问深度问诊、AI 护理品精准推荐 |
| **提醒中心** | 多宠独立提醒、重复周期/提前量/免打扰、完成/延后/跳过/逾期补录、完成自动推算下期 | 短信提醒渠道 |
| **社区与同城** | 晒宠/问答（关联档案）/测评/同城互助、评论收藏进自家档案备注、同城社群与活动打卡 | 创作者激励体系、高级风控后台 |
| **商业化变现** | 在 **消费记录、测评帖、AI 建议** 中预留 `product_id` 字段，“我的”页预留商城入口位 | 宠物商城（按驱虫周期/AI 建议场景化带货） |

---

## 二、工程结构与核心数据模型

### 2.1 工程目录结构
```text
├── PRD_PHASE1.md
├── symptoms_sheet.png
├── scripts/
│   └── slice_symptoms.py       # 一键切图 + 轮廓外纯白扣透明底脚本
├── miniprogram/
│   ├── pages/
│   │   ├── archive/            # Tab 1/2: 今天主页 + 宠物档案卡 + 成长时间线/分类/体重趋势/导出PDF
│   │   ├── timeline/           # 成长档案专页（年月虚线时间线 + 分类筛选 + 体重趋势图）
│   │   ├── pet-card/           # 电子宠物档案卡专页（公开/私密字段开关 + 就诊PDF导出）
│   │   ├── ai-vet/             # AI 症状快查（2x3手绘猫咪症状格）+ AI分析结果页 + 历史问诊
│   │   ├── community/          # 社区同城（筛选胶囊 + 3x3贴纸宫格 + 经验流/评论入档 + 同城圈）
│   │   ├── profile/            # 我的小角落（多宠切换、精细提醒/逾期管理、隐私同城、二期好物小铺占位）
│   │   ├── record-create/      # 记一件小事（中置 + 唤起，照片优先，自动推算下期提醒与可选去敏发帖）
│   │   └── event-detail/       # 同城活动报名与现场打卡页
│   ├── custom-tab-bar/         # 5 槽自定义底部导航栏（今天 | 成长档案 | [+] | 社区同城 | 我的）
│   ├── components/             # pet-id-card / doodle-card / quick-fab / triage-badge
│   ├── assets/mascot/          # 6张症状猫咪透明PNG + 主形象手绘贴纸与黄色四瓣花
│   └── styles/theme.wxss       # 绘本手账 × 毛绒线条猫 全局视觉变量
├── server/
│   ├── main.py                 # FastAPI 应用入口 + 静态资源与真机交互预览托管
│   ├── database.py             # SQLite / PostgreSQL 存储引擎与种子数据
│   ├── models.py               # 核心表结构与 Pydantic 数据契约
│   ├── routes/                 # pets, records, reminders, ai_triage, posts, local_events, export_pdf
│   └── services/               # ai_vet_service.py (含高危红线硬拦截), pdf_service.py (单页就诊PDF)
└── preview/                    # 1:1 绘本手账风 Web 真机交互预览（直连 FastAPI + SQLite）
```

### 2.2 核心数据模型（Schema 规范）

| 表名 | 核心字段 | 业务与扩展说明 |
| :--- | :--- | :--- |
| `pets` | `id, owner_id, name, species, breed, gender, birthday, weight_kg, neutered, avatar_url, allergies, taboos, card_public_fields` | 宠物档案卡主表；`card_public_fields` 控制名片公开字段 |
| `pet_records` | `id, pet_id, category(health/care/growth/expense), sub_type, photos[], note, amount, occurred_at, visibility(private/friends/public), hide_sensitive(bool), source(manual/reminder/ai/post/event), linked_product_id` | 统一记录表；默认 `visibility='private'`、`hide_sensitive=true`；`linked_product_id` 预留二期商城 |
| `reminders` | `id, pet_id, source_type, title, type, next_trigger_at, repeat_rule, advance_minutes, dnd_range, timezone, status(pending/triggered/done/snoozed/skipped/overdue/canceled), skip_reason` | 精细提醒表；状态变更为 `done` 时自动写 `pet_records` 并生成下一次周期提醒 |
| `ai_triage_logs` | `id, pet_id, pet_snapshot_json, symptoms[], photo_urls[], user_desc, risk_level(green/amber/red), result_json, saved_record_id, created_at` | AI 病症快查记录；固定保存当时的宠物档案快照，支持一键转存健康记录 |
| `posts` | `id, author_id, pet_id, post_type(daily/qa/review/help/topic), content, images[], city_district, show_location, linked_record_id, linked_product_id, has_medical_tip, audit_status` | 社区帖子；问答帖自动挂载 `pet_id` 公开摘要，医疗帖强显免责条 |
| `post_comments` | `id, post_id, author_id, content, created_at` | 评论支持“收藏经验到某只宠物的档案备注”（写入 `pet_records` 与 `pets.experience_notes`） |
| `local_groups` / `local_events` | `id, type, title, city_district, join_mode, event_time, pet_requirements, safety_tips, audit_status, participants[](含 pet_id, checked_in)` | 同城社群与活动；仅展示城市/区县，打卡自动写 `pet_records` + 可选发帖 |

---

## 三、AI 症状快查安全与输出硬性规则（验收必查）

1. **自动注入上下文**：调用大模型前，后端自动拼接当前选中宠物的 `品种 + 月龄 + 体重 + 是否绝育 + 近期驱虫/疫苗 + 过敏禁忌`，避免用户重复打字。
2. **高危词前置硬拦截（红线机制）**：若用户输入或症状勾选包含 `抽搐 / 吐血 / 便血 / 呼吸困难 / 误食巧克力或百合或老鼠药 / 昏迷 / 超过24小时排尿困难`，直接强制判定 `risk_level = "red"`，顶部弹出红色紧急送医横幅，禁止只给居家偏方。
3. **结构化 JSON 输出契约**：
```json
{
  "risk_level": "green | amber | red",
  "risk_label": "居家观察 | 建议近期就医 | 紧急送医",
  "possible_causes": ["通俗原因1", "通俗原因2"],
  "home_care_steps": ["可执行观察/护理步骤1", "步骤2"],
  "red_flags": ["出现以下情况立即送医：..."],
  "suggested_followup_hours": 12,
  "disclaimer": "本建议由 AI 基于公开养宠知识生成，仅供交流参考，不能替代专业执业兽医诊断。"
}
```
4. **闭环动作**：结果卡片底部提供两个主按钮——**存入健康档案**（带病历敏感标记）与 **设为复查/用药提醒**（默认带入 `suggested_followup_hours`）。

---

## 四、核心接口清单与一期 DoD（验收标准）

### 4.1 关键 API
- `POST /api/pets` & `GET /api/pets/{id}/card`（创建/读取电子档案卡）& `GET /api/pets/{id}/export-pdf`（导出就诊 PDF）
- `POST /api/records`（支持同时勾选 `sync_to_post` 和 `auto_create_next_reminder`）
- `POST /api/reminders/{id}/action`（`action`: `complete` / `snooze` / `skip`）
- `POST /api/ai/triage`（接收 `pet_id + symptoms + text + image_urls`，返回结构化分诊 JSON）
- `POST /api/posts` & `POST /api/comments/{id}/save-to-pet`（评论经验一键存入宠物档案备注）
- `POST /api/events/{id}/register` & `POST /api/events/{id}/checkin`（绑宠报名与现场打卡）

### 4.2 验收标准（DoD）
1. 未建档游客可直接逛社区；点击记录/打卡/AI 查病时平滑唤起 3 步快速建档（头像、名字、品种/生日）。
2. 驱虫提醒点“完成”→ 填药名拍照 → 自动入档 + 推算 30 天后下期提醒 + 可选去敏发帖，全程 ≤ 3 步。
3. 档案卡支持导出单页排版清晰的 PDF（含基础信息、过敏禁忌、近期体重与疫苗驱虫史）。
4. AI 症状快查 5 秒内返回分级卡片，含强免责提示，点击按钮可真实入库为健康记录与提醒。

---

## 五、UX 信息架构与 UI 视觉系统（绘本手账 × 毛绒线条猫）

- **视觉基调**：轻盈奶油纸 `#FDFBF5` + 马卡龙无边框柔雾色块 + `2rpx` 炭黑细手绘描边 `#2F2B28` + 炭黑蜡笔胶囊主按钮 `#332E2B` + 浅蓝波浪标题装饰线 `#CFE3F7`。
- **5 槽自定义底部导航栏**：`今天` | `成长档案` | `[居中天蓝色圆形 + 按钮 → 记一件小事]` | `社区同城` | `我的`。
- **8 大核心界面**：
  1. **屏 1 · 宠物档案卡**：手绘档案盒与毛绒金渐层小猫插画、品种/体重/疫苗/过敏禁忌、公开/私密字段切换、底部炭黑主按钮 `导出就诊PDF →`。
  2. **屏 2 · 今天（主页）**：多宠切换胶囊、右上角小猫探头问候气泡「今天过得怎么样？」、2×3 马卡龙柔雾功能块（喂食喝水、驱虫疫苗、排便观察、遛弯玩耍、洗澡美容、拍下瞬间）+ AI 症状快查快捷贴纸 + 今日提醒便签卡（如 `体内驱虫 19:00`）。
  3. **屏 3 · 记一件小事**：照片优先极简 5 行描边胶囊（拍张照片、健康记录、日常照护、成长里程碑、养宠消费）+ 底部奔跑小猫与黄色四瓣花装饰。
  4. **屏 4 · AI 症状快查**：2×3 手绘猫咪症状格（软便、呕吐、精神差、皮肤红疹、打喷嚏、不爱吃）+ 拍图/文字输入区 + 强免责提示 + `AI立即分析 ★`。
  5. **屏 5 · 成长档案（时间线）**：时间线 / 分类 / 体重趋势切换，年月虚线分组横向手账条，左侧猫咪头像/缩略图，右侧倒序沉淀记录。
  6. **屏 6 · AI 分析结果页**：大图绘本插画框、分级状态标题、关联宠物摘要、柔黄护理建议与免责卡片（红线高危时置顶红色紧急送医横幅）、底部双炭黑按钮 `存入档案` / `设提醒`。
  7. **屏 7 · 社区同城**：筛选胶囊（全部 / 问答 / 同城 / ★测评）+ 3×3 贴纸宫格入口 + 真实经验帖子流（评论一键 `收藏经验到档案备注`）与同城社群/活动报名打卡。
  8. **屏 8 · 我的小角落**：顶部档案盒插画 + 3 列数据统计（陪伴天数 / 记录数 / 贴纸数）+ 全宽炭黑按钮 `打开宠物档案卡 →` + 精细提醒管理、隐私与同城开关、收藏备注与 `好物小铺 · 敬请期待`。
