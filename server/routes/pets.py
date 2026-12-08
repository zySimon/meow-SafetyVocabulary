"""Pets, Electronic Pet ID Card, Stats, Weight Trend, and Clinical PDF Export routes."""
from __future__ import annotations

import json
from datetime import datetime, timedelta
from urllib.parse import quote

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import Response

from server.database import db_session, new_id, now_iso, row_to_pet, row_to_record
from server.models import PetCreate, PetUpdate
from server.services.pdf_service import generate_pet_clinical_pdf

router = APIRouter(prefix="/api/pets", tags=["pets"])


@router.get("")
def list_pets(owner_id: str | None = Query(default=None)):
    with db_session() as conn:
        if owner_id:
            rows = conn.execute(
                "SELECT * FROM pets WHERE owner_id = ? ORDER BY created_at ASC", (owner_id,)
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM pets ORDER BY created_at ASC").fetchall()
        return {"items": [row_to_pet(r) for r in rows]}


@router.post("", status_code=201)
def create_pet(payload: PetCreate):
    pet_id = new_id("pet")
    ts = now_iso()
    created_reminder = None

    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO pets (
                id, owner_id, name, species, breed, gender, birthday, weight_kg, neutered,
                avatar_url, vaccine_status, allergies_json, taboos_json, card_public_fields_json,
                experience_notes_json, privacy_settings_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                pet_id,
                payload.owner_id,
                payload.name.strip(),
                payload.species,
                payload.breed.strip(),
                payload.gender,
                payload.birthday,
                payload.weight_kg,
                int(payload.neutered),
                payload.avatar_url,
                payload.vaccine_status,
                json.dumps(payload.allergies, ensure_ascii=False),
                json.dumps(payload.taboos, ensure_ascii=False),
                json.dumps(payload.card_public_fields, ensure_ascii=False),
                json.dumps([], ensure_ascii=False),
                json.dumps(
                    {
                        "default_record_visibility": "private",
                        "default_hide_sensitive": True,
                        "allow_city_discovery": True,
                        "city_district": "上海市 · 徐汇区",
                    },
                    ensure_ascii=False,
                ),
                ts,
                ts,
            ),
        )

        # 同时写入建档初始体重记录，确保体重趋势图立即可用
        conn.execute(
            """
            INSERT INTO pet_records (
                id, pet_id, category, sub_type, title, photos_json, note, weight_kg,
                occurred_at, visibility, hide_sensitive, source, created_at
            ) VALUES (?, ?, 'growth', '建档纪念', ?, '[]', ?, ?, ?, 'private', 1, 'manual', ?)
            """,
            (
                new_id("rec"),
                pet_id,
                f"欢迎「{payload.name.strip()}」加入绘本宠档",
                f"完成首张电子宠物档案卡创建，初始体重 {payload.weight_kg}kg。",
                payload.weight_kg,
                ts,
                ts,
            ),
        )

        # 新手冷启动可选自动开启首条驱虫/疫苗提醒
        if payload.create_first_reminder:
            rem_id = new_id("rem")
            next_dt = (datetime.now() + timedelta(days=7)).replace(hour=19, minute=0, second=0, microsecond=0)
            conn.execute(
                """
                INSERT INTO reminders (
                    id, pet_id, source_type, title, type, next_trigger_at, repeat_rule,
                    repeat_days, advance_minutes, dnd_range, timezone, status, notes, created_at, updated_at
                ) VALUES (?, ?, 'cycle', ?, 'deworming', ?, 'monthly', 30, 30, '22:00-08:00', 'Asia/Shanghai', 'pending', ?, ?, ?)
                """,
                (
                    rem_id,
                    pet_id,
                    payload.first_reminder_title or "体内外驱虫提醒",
                    next_dt.strftime("%Y-%m-%dT%H:%M:%S"),
                    "建档时开启的首条周期守护提醒，完成后将自动推算 30 天后下期。",
                    ts,
                    ts,
                ),
            )
            created_reminder = rem_id

        row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        pet = row_to_pet(row)

    return {"pet": pet, "first_reminder_id": created_reminder}


@router.get("/{pet_id}")
def get_pet(pet_id: str):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        return row_to_pet(row)


@router.patch("/{pet_id}")
def update_pet(pet_id: str, payload: PetUpdate):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        existing = row_to_pet(row)

        updates = payload.model_dump(exclude_unset=True)
        name = updates.get("name", existing["name"])
        species = updates.get("species", existing["species"])
        breed = updates.get("breed", existing["breed"])
        gender = updates.get("gender", existing["gender"])
        birthday = updates.get("birthday", existing["birthday"])
        weight_kg = updates.get("weight_kg", existing["weight_kg"])
        neutered = updates.get("neutered", existing["neutered"])
        avatar_url = updates.get("avatar_url", existing["avatar_url"])
        vaccine_status = updates.get("vaccine_status", existing["vaccine_status"])
        allergies = updates.get("allergies", existing["allergies"])
        taboos = updates.get("taboos", existing["taboos"])
        card_public_fields = updates.get("card_public_fields", existing["card_public_fields"])
        privacy_settings = existing["privacy_settings"]
        if "privacy_settings" in updates and updates["privacy_settings"] is not None:
            privacy_settings = {**privacy_settings, **updates["privacy_settings"]}

        conn.execute(
            """
            UPDATE pets SET
                name = ?, species = ?, breed = ?, gender = ?, birthday = ?, weight_kg = ?,
                neutered = ?, avatar_url = ?, vaccine_status = ?, allergies_json = ?,
                taboos_json = ?, card_public_fields_json = ?, privacy_settings_json = ?,
                updated_at = ?
            WHERE id = ?
            """,
            (
                name,
                species,
                breed,
                gender,
                birthday,
                weight_kg,
                int(neutered),
                avatar_url,
                vaccine_status,
                json.dumps(allergies, ensure_ascii=False),
                json.dumps(taboos, ensure_ascii=False),
                json.dumps(card_public_fields, ensure_ascii=False),
                json.dumps(privacy_settings, ensure_ascii=False),
                now_iso(),
                pet_id,
            ),
        )
        updated_row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        return row_to_pet(updated_row)


@router.get("/{pet_id}/card")
def get_pet_card(pet_id: str, view: str = Query(default="owner", pattern="^(owner|public)$")):
    """读取电子宠物档案卡：owner 视图返回完整信息，public 视图按 card_public_fields 严格脱敏。"""
    with db_session() as conn:
        row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(row)

        recent_health = conn.execute(
            """
            SELECT * FROM pet_records
            WHERE pet_id = ? AND category = 'health'
            ORDER BY occurred_at DESC LIMIT 3
            """,
            (pet_id,),
        ).fetchall()

        public_fields = set(pet["card_public_fields"])
        public_card = {
            "id": pet["id"],
            "avatar_url": pet["avatar_url"],
            "name": pet["name"] if "name" in public_fields else "匿名毛孩子",
            "species": pet["species"] if "species" in public_fields else None,
            "breed": pet["breed"] if "breed" in public_fields else "保密品种",
            "gender": pet["gender"] if "gender" in public_fields else None,
            "age_label": pet["age_label"] if "age" in public_fields else None,
            "weight_kg": pet["weight_kg"] if "weight_kg" in public_fields else None,
            "neutered": pet["neutered"] if "neutered" in public_fields else None,
            "vaccine_status": pet["vaccine_status"] if "vaccine_status" in public_fields else "仅自己可见",
            "allergies": pet["allergies"] if "allergies" in public_fields else [],
            "taboos": pet["taboos"] if "taboos" in public_fields else [],
        }

        if view == "public":
            return {"view": "public", "card": public_card, "public_fields": pet["card_public_fields"]}

        return {
            "view": "owner",
            "pet": pet,
            "public_preview": public_card,
            "recent_health": [row_to_record(r) for r in recent_health],
        }


@router.get("/{pet_id}/stats")
def get_pet_stats(pet_id: str):
    """返回「我的小角落」3 列核心统计：陪伴天数 / 记录数 / 贴纸数 + 提醒概览。"""
    with db_session() as conn:
        row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(row)

        record_count = conn.execute(
            "SELECT COUNT(*) FROM pet_records WHERE pet_id = ?", (pet_id,)
        ).fetchone()[0]
        ai_count = conn.execute(
            "SELECT COUNT(*) FROM ai_triage_logs WHERE pet_id = ?", (pet_id,)
        ).fetchone()[0]
        checkin_count = conn.execute(
            "SELECT COUNT(*) FROM event_participants WHERE pet_id = ? AND checked_in = 1",
            (pet_id,),
        ).fetchone()[0]
        done_reminders = conn.execute(
            "SELECT COUNT(*) FROM reminders WHERE pet_id = ? AND status = 'done'",
            (pet_id,),
        ).fetchone()[0]
        pending_reminders = conn.execute(
            "SELECT COUNT(*) FROM reminders WHERE pet_id = ? AND status IN ('pending', 'overdue', 'snoozed')",
            (pet_id,),
        ).fetchone()[0]
        overdue_reminders = conn.execute(
            "SELECT COUNT(*) FROM reminders WHERE pet_id = ? AND status = 'overdue'",
            (pet_id,),
        ).fetchone()[0]

        try:
            created_dt = datetime.strptime(pet["created_at"][:10], "%Y-%m-%d").date()
            companion_days = max(1, (datetime.now().date() - created_dt).days)
        except ValueError:
            companion_days = 1

        # 贴纸/勋章数根据互动自动增长，给用户温和正向反馈
        sticker_count = 6 + min(30, record_count + ai_count + checkin_count + done_reminders + len(pet["experience_notes"]))

        return {
            "pet_id": pet_id,
            "companion_days": companion_days,
            "record_count": record_count,
            "sticker_count": sticker_count,
            "pending_reminders": pending_reminders,
            "overdue_reminders": overdue_reminders,
            "experience_notes_count": len(pet["experience_notes"]),
        }


@router.get("/{pet_id}/weight-trend")
def get_weight_trend(pet_id: str):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(row)

        rows = conn.execute(
            """
            SELECT occurred_at, weight_kg, title FROM pet_records
            WHERE pet_id = ? AND weight_kg IS NOT NULL
            ORDER BY occurred_at ASC
            """,
            (pet_id,),
        ).fetchall()

        points = [
            {
                "date": r["occurred_at"][:10],
                "label": r["occurred_at"][5:10].replace("-", "."),
                "weight_kg": float(r["weight_kg"]),
                "title": r["title"],
            }
            for r in rows
        ]
        if not points:
            points = [
                {
                    "date": datetime.now().strftime("%Y-%m-%d"),
                    "label": datetime.now().strftime("%m.%d"),
                    "weight_kg": float(pet["weight_kg"]),
                    "title": "当前档案体重",
                }
            ]
        return {"pet_id": pet_id, "current_weight_kg": pet["weight_kg"], "points": points}


@router.get("/{pet_id}/export-pdf")
def export_pet_pdf(pet_id: str):
    """导出单页排版清晰的电子宠物就诊 PDF（含基础信息、过敏禁忌、近期体重与疫苗驱虫史）。"""
    with db_session() as conn:
        row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(row)

        rec_rows = conn.execute(
            "SELECT * FROM pet_records WHERE pet_id = ? ORDER BY occurred_at DESC LIMIT 20",
            (pet_id,),
        ).fetchall()
        records = [row_to_record(r) for r in rec_rows]

        wt_rows = conn.execute(
            """
            SELECT occurred_at, weight_kg FROM pet_records
            WHERE pet_id = ? AND weight_kg IS NOT NULL
            ORDER BY occurred_at ASC
            """,
            (pet_id,),
        ).fetchall()
        weight_points = [
            {"date": r["occurred_at"][:10], "weight_kg": float(r["weight_kg"])}
            for r in wt_rows
        ]

        triage_rows = conn.execute(
            "SELECT * FROM ai_triage_logs WHERE pet_id = ? ORDER BY created_at DESC LIMIT 3",
            (pet_id,),
        ).fetchall()
        triage_logs = [
            {
                "id": r["id"],
                "symptoms": json.loads(r["symptoms_json"] or "[]"),
                "user_desc": r["user_desc"],
                "risk_level": r["risk_level"],
                "result": json.loads(r["result_json"] or "{}"),
                "created_at": r["created_at"],
            }
            for r in triage_rows
        ]

    pdf_bytes = generate_pet_clinical_pdf(pet, records, weight_points, triage_logs)
    filename = f"{pet['name']}_就诊档案卡.pdf"
    encoded_name = quote(filename)
    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={
            "Content-Disposition": f"inline; filename=\"pet_card_{pet_id}.pdf\"; filename*=UTF-8''{encoded_name}"
        },
    )
