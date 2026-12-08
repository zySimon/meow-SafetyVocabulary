"""Reminders routes: multi-pet scheduling, complete/snooze/skip/overdue makeup + auto cycle."""
from __future__ import annotations

import json
from datetime import datetime, timedelta

from fastapi import APIRouter, HTTPException, Query

from server.database import db_session, new_id, now_iso, row_to_pet, row_to_record, row_to_reminder
from server.models import ReminderActionRequest, ReminderCreate, ReminderUpdate

router = APIRouter(prefix="/api/reminders", tags=["reminders"])


def _compute_next_cycle_dt(base_dt: datetime, repeat_rule: str, repeat_days: int) -> datetime | None:
    if repeat_rule == "none":
        return None
    if repeat_rule == "daily":
        return base_dt + timedelta(days=1)
    if repeat_rule == "weekly":
        return base_dt + timedelta(days=repeat_days or 7)
    if repeat_rule == "monthly":
        return base_dt + timedelta(days=repeat_days or 30)
    if repeat_rule == "yearly":
        return base_dt + timedelta(days=365)
    if repeat_rule == "custom_days" and repeat_days > 0:
        return base_dt + timedelta(days=repeat_days)
    return None


@router.get("")
def list_reminders(
    pet_id: str | None = Query(default=None),
    status: str | None = Query(default=None),
):
    with db_session() as conn:
        clauses = []
        params: list[object] = []
        if pet_id:
            clauses.append("pet_id = ?")
            params.append(pet_id)
        if status and status != "all":
            clauses.append("status = ?")
            params.append(status)

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"""
            SELECT * FROM reminders
            {where_sql}
            ORDER BY
                CASE status
                    WHEN 'overdue' THEN 0
                    WHEN 'triggered' THEN 1
                    WHEN 'pending' THEN 2
                    WHEN 'snoozed' THEN 3
                    ELSE 4
                END,
                next_trigger_at ASC
            """,
            params,
        ).fetchall()
        items = [row_to_reminder(r) for r in rows]

        # 附带今日优先展示的待办提醒
        active = [r for r in items if r["status"] in ("pending", "triggered", "snoozed", "overdue")]
        overdue = [r for r in items if r["status"] == "overdue"]
        return {
            "items": items,
            "active_count": len(active),
            "overdue_count": len(overdue),
            "next_up": active[0] if active else None,
        }


@router.post("", status_code=201)
def create_reminder(payload: ReminderCreate):
    rem_id = new_id("rem")
    ts = now_iso()
    with db_session() as conn:
        pet_row = conn.execute("SELECT id FROM pets WHERE id = ?", (payload.pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到对应宠物档案")

        conn.execute(
            """
            INSERT INTO reminders (
                id, pet_id, source_type, title, type, next_trigger_at, repeat_rule, repeat_days,
                advance_minutes, dnd_range, timezone, status, notes, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
            """,
            (
                rem_id,
                payload.pet_id,
                payload.source_type,
                payload.title.strip(),
                payload.type,
                payload.next_trigger_at,
                payload.repeat_rule,
                payload.repeat_days,
                payload.advance_minutes,
                payload.dnd_range,
                payload.timezone,
                payload.notes.strip(),
                ts,
                ts,
            ),
        )
        row = conn.execute("SELECT * FROM reminders WHERE id = ?", (rem_id,)).fetchone()
        return {"reminder": row_to_reminder(row)}


@router.patch("/{reminder_id}")
def update_reminder(reminder_id: str, payload: ReminderUpdate):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM reminders WHERE id = ?", (reminder_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该提醒")
        existing = row_to_reminder(row)
        updates = payload.model_dump(exclude_unset=True)

        conn.execute(
            """
            UPDATE reminders SET
                title = ?, next_trigger_at = ?, repeat_rule = ?, repeat_days = ?,
                advance_minutes = ?, dnd_range = ?, status = ?, notes = ?, updated_at = ?
            WHERE id = ?
            """,
            (
                updates.get("title", existing["title"]),
                updates.get("next_trigger_at", existing["next_trigger_at"]),
                updates.get("repeat_rule", existing["repeat_rule"]),
                updates.get("repeat_days", existing["repeat_days"]),
                updates.get("advance_minutes", existing["advance_minutes"]),
                updates.get("dnd_range", existing["dnd_range"]),
                updates.get("status", existing["status"]),
                updates.get("notes", existing["notes"]),
                now_iso(),
                reminder_id,
            ),
        )
        updated = conn.execute("SELECT * FROM reminders WHERE id = ?", (reminder_id,)).fetchone()
        return {"reminder": row_to_reminder(updated)}


@router.post("/{reminder_id}/action")
def handle_reminder_action(reminder_id: str, payload: ReminderActionRequest):
    """
    核心提醒闭环接口（DoD 验收核心）：
    - complete（含逾期补录）：标记当前提醒 done -> 自动写入 pet_records -> 按 repeat_rule 自动生成下一次周期提醒（如 +30 天）-> 可选去敏发社区帖
    - snooze：延后提醒并更新 next_trigger_at
    - skip：记录 skip_reason 并标记 skipped（若为周期提醒同时推算下一次）
    - cancel：取消提醒
    """
    ts = now_iso()
    now_dt = datetime.now()

    with db_session() as conn:
        row = conn.execute("SELECT * FROM reminders WHERE id = ?", (reminder_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该提醒")
        rem = row_to_reminder(row)
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (rem["pet_id"],)).fetchone()
        pet = row_to_pet(pet_row)

        created_record = None
        next_reminder = None
        synced_post = None

        if payload.action == "complete":
            conn.execute(
                "UPDATE reminders SET status = 'done', updated_at = ? WHERE id = ?",
                (ts, reminder_id),
            )

            # 1) 自动写入 pet_records
            rec_id = new_id("rec")
            category = "health" if rem["type"] in ("deworming", "vaccine", "followup") else "care"
            sub_type = "驱虫疫苗" if rem["type"] in ("deworming", "vaccine") else (
                "复查观察" if rem["type"] == "followup" else rem["title"]
            )
            title_parts = [f"完成{rem['title']}"]
            if payload.medication_name:
                title_parts.append(payload.medication_name)
            if payload.weight_kg:
                title_parts.append(f"体重{payload.weight_kg}kg")
            rec_title = "，".join(title_parts)

            note_text = payload.note.strip() or (
                f"已完成提醒「{rem['title']}」" + (f"，用药：{payload.medication_name}" if payload.medication_name else "")
            )
            conn.execute(
                """
                INSERT INTO pet_records (
                    id, pet_id, category, sub_type, title, photos_json, note, amount, weight_kg,
                    medication_name, occurred_at, visibility, hide_sensitive, source, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'private', ?, 'reminder', ?)
                """,
                (
                    rec_id,
                    rem["pet_id"],
                    category,
                    sub_type,
                    rec_title,
                    json.dumps(payload.photos, ensure_ascii=False),
                    note_text,
                    payload.amount,
                    payload.weight_kg,
                    payload.medication_name,
                    ts,
                    int(payload.hide_sensitive),
                    ts,
                ),
            )
            if payload.weight_kg is not None:
                conn.execute(
                    "UPDATE pets SET weight_kg = ?, updated_at = ? WHERE id = ?",
                    (payload.weight_kg, ts, rem["pet_id"]),
                )
            rec_row = conn.execute("SELECT * FROM pet_records WHERE id = ?", (rec_id,)).fetchone()
            created_record = row_to_record(rec_row)

            # 2) 自动推算并生成下一次周期提醒（默认保持原触发时分）
            try:
                orig_dt = datetime.fromisoformat(rem["next_trigger_at"])
                base_dt = now_dt.replace(hour=orig_dt.hour, minute=orig_dt.minute, second=0, microsecond=0)
            except ValueError:
                base_dt = now_dt.replace(hour=19, minute=0, second=0, microsecond=0)

            next_dt = _compute_next_cycle_dt(base_dt, rem["repeat_rule"], rem["repeat_days"])
            if next_dt is not None:
                next_id = new_id("rem")
                conn.execute(
                    """
                    INSERT INTO reminders (
                        id, pet_id, source_type, title, type, next_trigger_at, repeat_rule, repeat_days,
                        advance_minutes, dnd_range, timezone, status, notes, created_at, updated_at
                    ) VALUES (?, ?, 'cycle', ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
                    """,
                    (
                        next_id,
                        rem["pet_id"],
                        rem["title"],
                        rem["type"],
                        next_dt.strftime("%Y-%m-%dT%H:%M:%S"),
                        rem["repeat_rule"],
                        rem["repeat_days"],
                        rem["advance_minutes"],
                        rem["dnd_range"],
                        rem["timezone"],
                        rem["notes"],
                        ts,
                        ts,
                    ),
                )
                next_row = conn.execute("SELECT * FROM reminders WHERE id = ?", (next_id,)).fetchone()
                next_reminder = row_to_reminder(next_row)

            # 3) 可选：去敏同步发社区（默认隐藏价格与病历明细）
            if payload.sync_to_post:
                post_id = new_id("post")
                if payload.hide_sensitive:
                    post_content = f"按时帮「{pet['name']}」完成了【{rem['title']}】打卡，系统已自动入档并安排好下次提醒～（已隐藏价格与病历明细）"
                else:
                    med_part = f"（用药：{payload.medication_name}）" if payload.medication_name else ""
                    amt_part = f" 花费¥{payload.amount}" if payload.amount is not None else ""
                    post_content = f"帮「{pet['name']}」完成了【{rem['title']}】{med_part}{amt_part}，{note_text}"

                conn.execute(
                    """
                    INSERT INTO posts (
                        id, author_id, author_name, author_avatar, pet_id, post_type, title, content,
                        images_json, city_district, show_location, linked_record_id, has_medical_tip,
                        audit_status, likes_count, created_at
                    ) VALUES (?, 'user_demo', ?, ?, ?, 'daily', ?, ?, ?, ?, 0, ?, ?, 'approved', 0, ?)
                    """,
                    (
                        post_id,
                        f"{pet['name']}的铲屎官",
                        pet["avatar_url"],
                        rem["pet_id"],
                        f"{pet['name']} · {rem['title']}打卡",
                        post_content,
                        json.dumps(payload.photos, ensure_ascii=False),
                        pet["privacy_settings"].get("city_district", "上海市 · 徐汇区"),
                        rec_id,
                        int(category == "health"),
                        ts,
                    ),
                )
                synced_post = {
                    "id": post_id,
                    "content": post_content,
                    "hide_sensitive": payload.hide_sensitive,
                }

        elif payload.action == "snooze":
            snooze_dt = now_dt + timedelta(minutes=payload.snooze_minutes)
            conn.execute(
                """
                UPDATE reminders SET status = 'snoozed', next_trigger_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (snooze_dt.strftime("%Y-%m-%dT%H:%M:%S"), ts, reminder_id),
            )

        elif payload.action == "skip":
            conn.execute(
                """
                UPDATE reminders SET status = 'skipped', skip_reason = ?, updated_at = ?
                WHERE id = ?
                """,
                (payload.skip_reason or "本次暂缓跳过", ts, reminder_id),
            )
            # 若为周期提醒，跳过本次后仍为下个周期排期
            next_dt = _compute_next_cycle_dt(now_dt, rem["repeat_rule"], rem["repeat_days"])
            if next_dt is not None:
                next_id = new_id("rem")
                conn.execute(
                    """
                    INSERT INTO reminders (
                        id, pet_id, source_type, title, type, next_trigger_at, repeat_rule, repeat_days,
                        advance_minutes, dnd_range, timezone, status, notes, created_at, updated_at
                    ) VALUES (?, ?, 'cycle', ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
                    """,
                    (
                        next_id,
                        rem["pet_id"],
                        rem["title"],
                        rem["type"],
                        next_dt.strftime("%Y-%m-%dT%H:%M:%S"),
                        rem["repeat_rule"],
                        rem["repeat_days"],
                        rem["advance_minutes"],
                        rem["dnd_range"],
                        rem["timezone"],
                        rem["notes"],
                        ts,
                        ts,
                    ),
                )
                next_row = conn.execute("SELECT * FROM reminders WHERE id = ?", (next_id,)).fetchone()
                next_reminder = row_to_reminder(next_row)

        elif payload.action == "cancel":
            conn.execute(
                "UPDATE reminders SET status = 'canceled', updated_at = ? WHERE id = ?",
                (ts, reminder_id),
            )

        updated_row = conn.execute("SELECT * FROM reminders WHERE id = ?", (reminder_id,)).fetchone()
        return {
            "reminder": row_to_reminder(updated_row),
            "created_record": created_record,
            "next_reminder": next_reminder,
            "synced_post": synced_post,
        }
