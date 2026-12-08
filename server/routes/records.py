"""Pet Records & Photo Upload routes (with optional community sync and next cycle reminder)."""
from __future__ import annotations

import io
import json
import uuid
from datetime import datetime, timedelta
from pathlib import Path

from fastapi import APIRouter, File, HTTPException, Query, Request, UploadFile
from PIL import Image, ImageOps, UnidentifiedImageError

from server.database import db_session, new_id, now_iso, row_to_pet, row_to_record
from server.models import RecordCreate

router = APIRouter(tags=["records"])

UPLOAD_DIR = Path(__file__).resolve().parent.parent / "uploads"
UPLOAD_DIR.mkdir(parents=True, exist_ok=True)

ALLOWED_EXTS = {".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_PIL_FORMATS = {"JPEG", "PNG", "WEBP", "MPO"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5MB
MAX_IMAGE_SIDE = 1280


@router.get("/api/records")
def list_records(
    pet_id: str | None = Query(default=None),
    category: str | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
):
    with db_session() as conn:
        clauses = []
        params: list[object] = []
        if pet_id:
            clauses.append("pet_id = ?")
            params.append(pet_id)
        if category and category != "all":
            clauses.append("category = ?")
            params.append(category)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        params.append(limit)
        rows = conn.execute(
            f"SELECT * FROM pet_records {where_sql} ORDER BY occurred_at DESC, created_at DESC LIMIT ?",
            params,
        ).fetchall()
        items = [row_to_record(r) for r in rows]

        # 按「YYYY年MM月」分组，直接适配 成长档案(屏5) 的年月虚线时间线
        grouped: dict[str, list[dict]] = {}
        for item in items:
            ym = item["occurred_at"][:7]
            try:
                y, m = ym.split("-")
                label = f"{y}年{int(m)}月"
            except ValueError:
                label = "近期记录"
            grouped.setdefault(label, []).append(item)

        timeline_groups = [{"month": k, "records": v} for k, v in grouped.items()]
        return {"items": items, "timeline_groups": timeline_groups}


@router.post("/api/records", status_code=201)
def create_record(payload: RecordCreate):
    """统一随手记录入口：默认私密 & 隐藏敏感明细，支持一键同步去敏发帖与自动创建下期周期提醒。"""
    ts = now_iso()
    occurred_at = payload.occurred_at or ts
    rec_id = new_id("rec")

    with db_session() as conn:
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (payload.pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到对应宠物档案")
        pet = row_to_pet(pet_row)

        title = (payload.title or "").strip()
        if not title:
            parts = [payload.sub_type]
            if payload.medication_name:
                parts.append(payload.medication_name)
            if payload.weight_kg:
                parts.append(f"体重{payload.weight_kg}kg")
            title = " · ".join(parts)

        conn.execute(
            """
            INSERT INTO pet_records (
                id, pet_id, category, sub_type, title, photos_json, note, amount, weight_kg,
                medication_name, occurred_at, visibility, hide_sensitive, source, linked_product_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                rec_id,
                payload.pet_id,
                payload.category,
                payload.sub_type,
                title,
                json.dumps(payload.photos, ensure_ascii=False),
                payload.note.strip(),
                payload.amount,
                payload.weight_kg,
                payload.medication_name,
                occurred_at,
                payload.visibility,
                int(payload.hide_sensitive),
                payload.source,
                payload.linked_product_id,
                ts,
            ),
        )

        # 若填写了体重，自动同步更新宠物最新体重
        if payload.weight_kg is not None:
            conn.execute(
                "UPDATE pets SET weight_kg = ?, updated_at = ? WHERE id = ?",
                (payload.weight_kg, ts, payload.pet_id),
            )

        # 可选：自动推算并生成下一次周期提醒（如驱虫 +30 天）
        next_reminder = None
        if payload.auto_create_next_reminder:
            rem_id = new_id("rem")
            next_dt = (datetime.now() + timedelta(days=payload.next_reminder_days)).replace(
                hour=19, minute=0, second=0, microsecond=0
            )
            rem_title = payload.next_reminder_title or f"下次{payload.sub_type}"
            conn.execute(
                """
                INSERT INTO reminders (
                    id, pet_id, source_type, title, type, next_trigger_at, repeat_rule, repeat_days,
                    advance_minutes, dnd_range, timezone, status, notes, created_at, updated_at
                ) VALUES (?, ?, 'cycle', ?, ?, ?, 'custom_days', ?, 30, '22:00-08:00', 'Asia/Shanghai', 'pending', ?, ?, ?)
                """,
                (
                    rem_id,
                    payload.pet_id,
                    rem_title,
                    "deworming" if "驱虫" in payload.sub_type else "custom",
                    next_dt.strftime("%Y-%m-%dT%H:%M:%S"),
                    payload.next_reminder_days,
                    f"由「{title}」打卡自动推算 +{payload.next_reminder_days} 天生成",
                    ts,
                    ts,
                ),
            )
            next_reminder = {
                "id": rem_id,
                "title": rem_title,
                "next_trigger_at": next_dt.strftime("%Y-%m-%dT%H:%M:%S"),
            }

        # 可选：同步发社区（若 hide_sensitive=True，自动过滤消费金额与具体药物/病历明细）
        synced_post = None
        if payload.sync_to_post:
            post_id = new_id("post")
            if payload.post_content:
                content = payload.post_content.strip()
            else:
                if payload.hide_sensitive:
                    content = f"带「{pet['name']}」完成了今日【{payload.sub_type}】打卡，已自动沉淀至成长档案～（已隐藏价格与病历明细）"
                else:
                    med_txt = f"，使用 {payload.medication_name}" if payload.medication_name else ""
                    amt_txt = f"，花费 ¥{payload.amount}" if payload.amount is not None else ""
                    content = f"「{pet['name']}」完成了【{payload.sub_type}】{med_txt}{amt_txt}。{payload.note}".strip()

            conn.execute(
                """
                INSERT INTO posts (
                    id, author_id, author_name, author_avatar, pet_id, post_type, title, content,
                    images_json, city_district, show_location, linked_record_id, linked_product_id,
                    has_medical_tip, audit_status, likes_count, created_at
                ) VALUES (?, 'user_demo', ?, ?, ?, 'daily', ?, ?, ?, ?, 0, ?, ?, ?, 'approved', 0, ?)
                """,
                (
                    post_id,
                    f"{pet['name']}的铲屎官",
                    pet["avatar_url"],
                    payload.pet_id,
                    f"{pet['name']} · {payload.sub_type}打卡",
                    content,
                    json.dumps(payload.photos, ensure_ascii=False),
                    pet["privacy_settings"].get("city_district", "上海市 · 徐汇区"),
                    rec_id,
                    payload.linked_product_id,
                    int(payload.category == "health"),
                    ts,
                ),
            )
            synced_post = {
                "id": post_id,
                "content": content,
                "hide_sensitive": payload.hide_sensitive,
            }

        row = conn.execute("SELECT * FROM pet_records WHERE id = ?", (rec_id,)).fetchone()
        return {
            "record": row_to_record(row),
            "next_reminder": next_reminder,
            "synced_post": synced_post,
        }


@router.delete("/api/records/{record_id}")
def delete_record(record_id: str):
    with db_session() as conn:
        cur = conn.execute("DELETE FROM pet_records WHERE id = ?", (record_id,))
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="未找到该记录")
        return {"deleted": True, "id": record_id}


async def _process_and_compress_upload(file: UploadFile, request: Request) -> dict:
    """
    真实图片上传与压缩流水线：
    1. 校验后缀与文件大小 (<= 5MB)
    2. 使用 Pillow 校验真实图片格式 (JPG/JPEG/PNG/WEBP) 并自动修正 EXIF 旋转
    3. 等比缩放至最大边 <= 1280px，带透明通道转高质量 WebP，无透明转高质量 JPEG
    4. 返回可访问的相对 URL 与绝对 URL
    """
    raw_name = file.filename or "photo.jpg"
    ext = Path(raw_name).suffix.lower()
    if ext and ext not in ALLOWED_EXTS:
        raise HTTPException(
            status_code=400,
            detail=f"不支持的图片格式（{ext}），仅支持 jpg / jpeg / png / webp",
        )

    content = await file.read()
    orig_size = len(content)
    if orig_size == 0:
        raise HTTPException(status_code=400, detail="上传文件内容为空")
    if orig_size > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="图片大小不能超过 5MB")

    try:
        img = Image.open(io.BytesIO(content))
        detected_fmt = (img.format or "").upper()
        if detected_fmt not in ALLOWED_PIL_FORMATS:
            raise HTTPException(
                status_code=400,
                detail=f"文件非受支持的图片编码（{detected_fmt or '未知'}），仅支持 JPG/PNG/WebP",
            )
        img = ImageOps.exif_transpose(img)
    except HTTPException:
        raise
    except (UnidentifiedImageError, OSError) as exc:
        raise HTTPException(status_code=400, detail="无法解析图片文件，请上传合法的 JPG/PNG/WebP 图片") from exc

    # 等比缩放至最大边 <= 1280px
    if max(img.width, img.height) > MAX_IMAGE_SIDE:
        img.thumbnail((MAX_IMAGE_SIDE, MAX_IMAGE_SIDE), Image.Resampling.LANCZOS)

    has_alpha = img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info)
    out_buf = io.BytesIO()
    if has_alpha:
        img = img.convert("RGBA")
        out_ext = ".webp"
        out_fmt = "WEBP"
        img.save(out_buf, format="WEBP", quality=85, method=4)
    else:
        img = img.convert("RGB")
        out_ext = ".jpg"
        out_fmt = "JPEG"
        img.save(out_buf, format="JPEG", quality=85, optimize=True)

    compressed = out_buf.getvalue()
    fname = f"img_{uuid.uuid4().hex[:12]}{out_ext}"
    target = UPLOAD_DIR / fname
    target.write_bytes(compressed)

    rel_url = f"/uploads/{fname}"
    base = str(request.base_url).rstrip("/")
    return {
        "url": rel_url,
        "full_url": f"{base}{rel_url}",
        "filename": fname,
        "width": img.width,
        "height": img.height,
        "original_size": orig_size,
        "size": len(compressed),
        "format": out_fmt,
    }


@router.post("/api/upload")
async def upload_photo_v15(request: Request, file: UploadFile = File(...)):
    return await _process_and_compress_upload(file, request)


@router.post("/api/uploads")
async def upload_photo_compat(request: Request, file: UploadFile = File(...)):
    return await _process_and_compress_upload(file, request)
