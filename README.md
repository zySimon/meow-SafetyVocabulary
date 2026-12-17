# 绘本宠档（毛孩子手账）🐾

> 一款 **「电子宠物档案卡 + AI 症状快查 + 智能项圈 GPS 定位与健康监测」** 一体化的绘本手账风宠物健康陪伴工具，包含**微信小程序原生前端**、**FastAPI + SQLite 后端**以及 **1:1 手机端 Web 实时预览**。

---

## ✨ 核心亮点

- **克制绘本手账视觉**：全端采用「奶油纸白 + 暖炭黑 + 暖奶油黄」三色手账风格与全套手绘金渐层猫咪插画。
- **智能项圈 GPS 实时定位 & 健康监测**：首页右下角大号小猫悬浮标直达，支持腾讯地图可视化、距主人实时米数、步行时间、电子安全围栏越界告警、**5 档更新频率（`1min / 5min / 10min / 30min / 1h`）**、页内指南针寻宠指引，以及心率/体温/呼吸/步数监测一键入档。
- **多模态 AI 症状快查**：自动带入宠物档案（品种、体重、过敏与禁忌），支持症状点选 + 拍图上传 + **高危红线双保险硬拦截**（误食百合、抽搐、便血等强制触发红色急诊预警）。
- **电子宠物档案卡 & 单页就诊 PDF**：支持一键切换「完整就诊档案 / 对外公开脱敏名片」、Canvas 手账名片海报保存，以及中文字体单页就诊 PDF 导出。
- **极简社区九宫格 & 品种讨论组**：支持驱虫打卡、经验问答、同城活动，以及「金渐层 / 边牧 / 博美 / 布偶 / 柯基」品种讨论组（支持自定义头像新建讨论组与经验一键收藏入档）。
- **开箱即用 & 离线秒开兜底**：内置完整预置演示数据（`团子` 金渐层、`豆包` 柯基）与本地离线库，即使不启动后端也能直接完整体验微信小程序。

---

## 🚀 快速运行指南（发给朋友即可上手）

### 方式一：只体验微信小程序（最快，无需配置 Python）

如果你只想快速预览小程序界面与交互（已内置完整离线预置数据与模拟项圈/AI 分诊引擎）：

1. **下载代码**：
   ```bash
   git clone https://github.com/zySimon/meow-SafetyVocabulary.git
   ```
2. 下载并打开 **[微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)**。
3. 点击 **「+」导入项目**：
   - **项目目录**：直接选择仓库根目录 `meow-SafetyVocabulary`（已配置 `miniprogramRoot`）
   - **AppID**：点击「测试号」或使用默认的 `touristappid`（游客模式）即可
4. 点击顶部 **「编译」**，即可直接秒开体验全套页面与功能！

> 💡 提示：如需导出真实就诊 PDF 或上传本地图片到服务器，请按下方「方式二」启动本地后端。

---

### 方式二：完整全栈运行（后端 FastAPI + Web 1:1 预览 + 小程序联调）

#### 1. 环境准备
- **Python 3.10+**（推荐 3.10 ~ 3.12）
- **微信开发者工具**（仅调试小程序时需要；如果只用浏览器看 Web 预览，不需要装微信开发者工具）

#### 2. 克隆仓库并安装依赖

**macOS / Linux：**
```bash
git clone https://github.com/zySimon/meow-SafetyVocabulary.git
cd meow-SafetyVocabulary

python3 -m venv .venv
source .venv/bin/activate
pip install -r server/requirements.txt
```

**Windows (PowerShell)：**
```powershell
git clone https://github.com/zySimon/meow-SafetyVocabulary.git
cd meow-SafetyVocabulary

python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r server/requirements.txt
```

#### 3. 启动后端服务
```bash
uvicorn server.main:app --host 127.0.0.1 --port 8000 --reload
```
看到 `Uvicorn running on http://127.0.0.1:8000` 即启动成功！

#### 4. 开始体验（二选一或同时联调）
- **浏览器 1:1 手机交互预览（最直观）**：直接用浏览器打开 👉 **`http://127.0.0.1:8000/`**
  - 顶部栏可一键切换所有核心页面，支持游客模式切换与真机比例交互。
- **OpenAPI 接口文档**：访问 👉 **`http://127.0.0.1:8000/docs`**
- **微信小程序联调**：用微信开发者工具导入项目根目录，确保右上角「详情 → 本地设置 → **不校验合法域名**」已勾选（工程默认已开启），点击 **「编译」** 即可直连本地 `127.0.0.1:8000`。

---

## 🎮 推荐体验路线（3 分钟逛完核心功能）

1. **「今天」首页**：
   - 顶部胶囊切换 `团子 · 金渐层` / `豆包 · 柯基`；
   - 点击右上角探头小猫，弹出「喵，今天过的怎么样？」趣味气泡；
   - 点击**右下角大号「宠物在哪」小猫定位标**，直接进入智能项圈实时地图。
2. **「智能项圈 GPS 定位与健康监测」**：
   - 查看地图上的宠物实时位置、距你多少米与当前心率/体温/呼吸/步数；
   - 切换 **`1min / 5min / 10min / 30min / 1h`** 更新频率，观察续航估算与自动刷新倒计时；
   - 点击测试按钮「🐾 走动上报 / 📍 移到我附近 / 🚨 模拟越界 / 🏠 回到身边」体验电子围栏红色报警；
   - 点击「🧭 导航去找TA」展开页内指南针方向指引。
3. **「AI 症状快查」**：
   - 从首页中间「AI 症状快查」横条进入，点选「软便」并分析；
   - 也可以尝试输入高危词（如 `误食百合` 或 `便血`），触发顶部红色急诊拦截卡，并一键存入健康档案或设复查提醒。
4. **「宠物档案卡 & PDF 导出」**：
   - 点击首页右上角「档案卡」，切换「对外公开名片预览」，点击「生成分享名片」生成手账海报，或点击「导出就诊 PDF」。
5. **「社区同城 & 宠物讨论组」**：
   - 点击底部「社区同城」，先看到极简 3×3 九宫格，点击任意板块进入专属内容；
   - 点击底部**「宠物讨论组」**横幅，可进入金渐层/边牧/博美等讨论组聊天、上传自定义头像创建新讨论组，并把有用经验「★ 收藏进档案」。

---

## 🔧 可选高级配置（真实大模型 / 腾讯地图 Key）

默认情况下**无需任何外部 Key** 即可完整运行（AI 会自动启用档案规则分诊引擎，地图距离使用高精度球面公式兜底）。如需接入真实外部服务：

- **接入多模态视觉大模型（OpenAI 兼容接口）**：启动后端前设置环境变量：
  ```bash
  export AI_API_BASE="https://你的接口地址/v1"
  export AI_API_KEY="你的API_KEY"
  export AI_MODEL="gpt-4o-mini"
  ```
- **接入腾讯位置服务精准步行路径与街道解析**：
  1. 后端设置：`export TENCENT_MAP_KEY="你的腾讯地图Key"`
  2. 小程序端填入：`miniprogram/app.js` 中的 `tencentMapKey`（真机环境需在微信后台配置 `https://apis.map.qq.com` 合法域名）。

---

## 🧪 运行自动化测试

```bash
pytest -v server/tests/
```
覆盖图片上传压缩校验、AI 高危词红线双保险拦截、离线兜底契约、就诊 PDF 导出、讨论组闭环与智能项圈 GPS/更新频率接口（全部 11 项测试）。

---

## ❓ 常见问题排查

- **点「导航去找TA」里的「调起微信内置地图」出现白屏？**
  - 在微信开发者工具中使用测试号（`touristappid`）时，内置原生 `wx.openLocation` 页面受限会出现空白，属于开发者工具游客号正常限制。请直接使用页面提供的**「页内指南针寻宠指引卡」**查看方位角与实时米数；换用**手机真机预览**或填写真实 AppID 后即可正常调起腾讯/高德/百度地图。
- **启动后端提示 `Address already in use`（8000 端口被占用）？**
  - 可以换一个端口启动，例如 `uvicorn server.main:app --host 127.0.0.1 --port 8001`，并在小程序 `miniprogram/app.js` 中把 `apiBaseUrl` 改为 `http://127.0.0.1:8001`（不改也能直接用离线预置库运行）。
- **微信开发者工具提示找不到 `app.json`？**
  - 确保导入的是仓库根目录（里面已有 `project.config.json` 指向 `miniprogram/`），或直接导入 `miniprogram/` 子目录。

---

## 📁 工程目录结构

```text
├── README.md                    # 本操作与运行指南
├── PRD_PHASE1.md                # 一期产品需求文档
├── project.config.json          # 微信开发者工具根目录配置
├── miniprogram/                 # 微信小程序原生前端（总大小 < 1MB）
│   ├── app.js / app.json        # 全局启动秒开缓存与页面/定位权限配置
│   ├── custom-tab-bar/          # 5 槽自定义底部导航栏（今天|成长档案|[+]|社区同城|我的）
│   ├── components/              # pet-id-card / quick-fab / triage-badge / onboarding-modal 等
│   ├── pages/                   # archive / collar-tracker / timeline / pet-card / ai-vet / community 等
│   ├── utils/                   # api.js (SWR缓存) / local-store.js (离线兜底) / tencent-map.js
│   └── styles/theme.wxss        # 统一 3 色绘本手账主题变量
├── server/                      # FastAPI + SQLite 后端
│   ├── main.py                  # FastAPI 入口与静态资源/Web预览托管
│   ├── database.py              # SQLite 表结构与演示种子数据
│   ├── routes/                  # pets / records / reminders / ai_triage / posts / local_events / discussions / collar
│   ├── services/                # ai_vet_service.py / pdf_service.py
│   └── tests/                   # 自动化回归测试套件
├── preview/                     # 1:1 手机端 Web 实时交互预览
└── scripts/                     # 手绘设计稿切图与去白底自动化脚本
```
