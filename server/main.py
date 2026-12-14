"""FastAPI Application Entrypoint for 绘本宠档（毛孩子手账）Phase 1."""
from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from server.database import init_db
from server.routes import ai_triage, collar, discussions, local_events, pets, posts, records, reminders

ROOT_DIR = Path(__file__).resolve().parent.parent
MP_ASSETS_DIR = ROOT_DIR / "miniprogram" / "assets"
MASCOT_DIR = MP_ASSETS_DIR / "mascot"
ICONS_DIR = MP_ASSETS_DIR / "icons"
ILLUSTRATIONS_DIR = MP_ASSETS_DIR / "illustrations"
UPLOAD_DIR = ROOT_DIR / "server" / "uploads"
PREVIEW_DIR = ROOT_DIR / "preview"

for _d in (MASCOT_DIR, ICONS_DIR, ILLUSTRATIONS_DIR, UPLOAD_DIR, PREVIEW_DIR):
    _d.mkdir(parents=True, exist_ok=True)


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(
    title="绘本宠档（毛孩子手账）API",
    description="一期 MVP 后端服务：电子宠物档案卡 + AI 症状快查 + 周期提醒 + 成长记录 + 社区同城 + 单页就诊 PDF 导出",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# 注册核心 API 路由
app.include_router(pets.router)
app.include_router(records.router)
app.include_router(reminders.router)
app.include_router(ai_triage.router)
app.include_router(posts.router)
app.include_router(local_events.router)
app.include_router(discussions.router)
app.include_router(collar.router)

# 托管手绘猫咪透明贴纸素材、日常图标、场景插画、用户上传图片与 Web 1:1 交互预览
@app.middleware("http")
async def add_asset_no_cache_header(request, call_next):
    response = await call_next(request)
    if request.url.path.startswith(("/assets/", "/static/assets/", "/preview-static")):
        response.headers["Cache-Control"] = "no-cache"
    return response


app.mount("/assets", StaticFiles(directory=str(MP_ASSETS_DIR)), name="assets")
app.mount("/static/assets", StaticFiles(directory=str(MP_ASSETS_DIR)), name="static-assets")
app.mount("/uploads", StaticFiles(directory=str(UPLOAD_DIR)), name="uploads")
app.mount("/preview-static", StaticFiles(directory=str(PREVIEW_DIR)), name="preview-static")


@app.get("/api/health")
def health_check():
    return {"status": "ok", "service": "pet-journal-phase1", "version": "1.0.0"}


@app.get("/")
def serve_preview_index():
    index_file = PREVIEW_DIR / "index.html"
    if index_file.exists():
        return FileResponse(str(index_file))
    return {"message": "绘本宠档 API 已启动，请访问 /docs 查看接口文档。"}
