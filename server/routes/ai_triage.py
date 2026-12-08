"""AI 症状快查路由（自动注入宠物档案上下文、高危红线拦截、一键存入档案 & 设复查提醒）。"""
from __future__ import annotations

import json
from datetime import datetime, timedelta

from fastapi import APIRouter, HTTPException, Query

from server.database import db_session, new_id, now_iso, row_to_pet, row_to_record, row_to_reminder
from server.models import AITriageRequest, SaveTriageReminderRequest
from server.services.ai_vet_service import run_ai_triage

router = APIRouter(prefix="/api/ai", tags=["ai-triage"])


def _row_to_triage(row) -> dict:
    d = dict(row)
    return {
        "id": d["id"],
        "pet_id": d["pet_id"],
        "pet_snapshot": json.loads(d["pet_snapshot_json"] or "{}"),
        "symptoms": json.loads(d["symptoms_json"] or "[]"),
        "photo_urls": json.loads(d["photo_urls_json"] or "[]"),
        "user_desc": d["user_desc"],
        "risk_level": d["risk_level"],
        "result": json.loads(d["result_json"] or "{}"),
        "saved_record_id": d["saved_record_id"],
        "linked_reminder_id": d["linked_reminder_id"],
        "created_at": d["created_at"],
    }


@router.post("/triage")
def create_ai_triage(payload: AITriageRequest):
    if not payload.symptoms and not payload.text.strip() and not payload.image_urls:
        raise HTTPException(status_code=400, detail="请至少选择一个症状标签、输入文字描述或上传一张照片")

    ts = now_iso()
    log_id = new_id("triage")

    with db_session() as conn:
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (payload.pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到绑定的宠物档案，请先快速建档")
        pet = row_to_pet(pet_row)

        recent_rows = conn.execute(
            """
            SELECT * FROM pet_records
            WHERE pet_id = ? AND category = 'health'
            ORDER BY occurred_at DESC LIMIT 6
            """,
            (payload.pet_id,),
        ).fetchall()
        recent_records = [row_to_record(r) for r in recent_rows]

        snapshot, result = run_ai_triage(
            pet=pet,
            recent_health_records=recent_records,
            symptoms=payload.symptoms,
            text=payload.text.strip(),
            image_urls=payload.image_urls,
        )

        conn.execute(
            """
            INSERT INTO ai_triage_logs (
                id, pet_id, pet_snapshot_json, symptoms_json, photo_urls_json, user_desc,
                risk_level, result_json, saved_record_id, linked_reminder_id, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
            """,
            (
                log_id,
                payload.pet_id,
                json.dumps(snapshot, ensure_ascii=False),
                json.dumps(payload.symptoms, ensure_ascii=False),
                json.dumps(payload.image_urls, ensure_ascii=False),
                payload.text.strip(),
                result["risk_level"],
                json.dumps(result, ensure_ascii=False),
                ts,
            ),
        )
        row = conn.execute("SELECT * FROM ai_triage_logs WHERE id = ?", (log_id,)).fetchone()
        return _row_to_triage(row)


@router.get("/triage/history")
def list_triage_history(pet_id: str | None = Query(default=None), limit: int = Query(default=20, ge=1, le=100)):
    with db_session() as conn:
        if pet_id:
            rows = conn.execute(
                "SELECT * FROM ai_triage_logs WHERE pet_id = ? ORDER BY created_at DESC LIMIT ?",
                (pet_id, limit),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM ai_triage_logs ORDER BY created_at DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return {"items": [_row_to_triage(r) for r in rows]}


@router.get("/triage/{log_id}")
def get_triage_detail(log_id: str):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM ai_triage_logs WHERE id = ?", (log_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该次 AI 问诊记录")
        return _row_to_triage(row)


@router.post("/triage/{log_id}/save-record")
def save_triage_to_health_record(log_id: str):
    """闭环动作 1：将 AI 分诊结果一键存入健康档案（默认私密 + 病历敏感标记）。"""
    ts = now_iso()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM ai_triage_logs WHERE id = ?", (log_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该次 AI 问诊记录")
        log = _row_to_triage(row)

        if log["saved_record_id"]:
            existing_rec = conn.execute(
                "SELECT * FROM pet_records WHERE id = ?", (log["saved_record_id"],)
            ).fetchone()
            if existing_rec:
                return {"already_saved": True, "record": row_to_record(existing_rec)}

        res = log["result"]
        rec_id = new_id("rec")
        title = f"AI快查：{res.get('headline', res.get('risk_label', '健康记录'))}"
        note = (
            f"【{res.get('risk_label', '初筛')}】症状：{'、'.join(log['symptoms']) or '文字描述'}。"
            f"{('描述：' + log['user_desc'] + '。') if log['user_desc'] else ''}"
            f"建议：{'；'.join(res.get('home_care_steps', [])[:2])}"
        )
        linked_product_id = (res.get("suggested_product_ids") or [None])[0]

        conn.execute(
            """
            INSERT INTO pet_records (
                id, pet_id, category, sub_type, title, photos_json, note, occurred_at,
                visibility, hide_sensitive, source, linked_product_id, created_at
            ) VALUES (?, ?, 'health', 'AI症状快查', ?, ?, ?, ?, 'private', 1, 'ai', ?, ?)
            """,
            (
                rec_id,
                log["pet_id"],
                title,
                json.dumps(log["photo_urls"], ensure_ascii=False),
                note,
                ts,
                linked_product_id,
                ts,
            ),
        )
        conn.execute(
            "UPDATE ai_triage_logs SET saved_record_id = ? WHERE id = ?",
            (rec_id, log_id),
        )
        rec_row = conn.execute("SELECT * FROM pet_records WHERE id = ?", (rec_id,)).fetchone()
        return {"already_saved": False, "record": row_to_record(rec_row)}


@router.post("/triage/{log_id}/create-reminder")
def create_reminder_from_triage(log_id: str, payload: SaveTriageReminderRequest | None = None):
    """闭环动作 2：按 AI 建议的 suggested_followup_hours 一键设为复查/观察提醒。"""
    ts = now_iso()
    with db_session() as conn:
        row = conn.execute("SELECT * FROM ai_triage_logs WHERE id = ?", (log_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该次 AI 问诊记录")
        log = _row_to_triage(row)
        res = log["result"]

        hours = (payload.hours if payload and payload.hours else None) or int(
            res.get("suggested_followup_hours", 12)
        )
        trigger_dt = (datetime.now() + timedelta(hours=hours)).replace(second=0, microsecond=0)
        rem_id = new_id("rem")
        sym_txt = "、".join(log["symptoms"][:2]) if log["symptoms"] else "症状"
        title = (payload.title if payload and payload.title else None) or f"复查观察：{sym_txt}（{hours}h后）"
        notes = f"来源 AI 快查（{res.get('risk_label', '观察')}）：{'；'.join(res.get('home_care_steps', [])[:2])}"

        conn.execute(
            """
            INSERT INTO reminders (
                id, pet_id, source_type, title, type, next_trigger_at, repeat_rule, repeat_days,
                advance_minutes, dnd_range, timezone, status, notes, created_at, updated_at
            ) VALUES (?, ?, 'ai', ?, 'followup', ?, 'none', 0, 15, '22:00-08:00', 'Asia/Shanghai', 'pending', ?, ?, ?)
            """,
            (
                rem_id,
                log["pet_id"],
                title,
                trigger_dt.strftime("%Y-%m-%dT%H:%M:%S"),
                notes,
                ts,
                ts,
            ),
        )
        conn.execute(
            "UPDATE ai_triage_logs SET linked_reminder_id = ? WHERE id = ?",
            (rem_id, log_id),
        )
        rem_row = conn.execute("SELECT * FROM reminders WHERE id = ?", (rem_id,)).fetchone()
        return {"reminder": row_to_reminder(rem_row)}
