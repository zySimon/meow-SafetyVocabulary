"""Local Groups & Local Events routes (city/district privacy, pet-bound registration + 2h reminder,现场打卡)."""
from __future__ import annotations

import json
from datetime import datetime, timedelta

from fastapi import APIRouter, HTTPException, Query

from server.database import db_session, new_id, now_iso, row_to_pet, row_to_record, row_to_reminder
from server.models import EventCheckinRequest, EventRegisterRequest

router = APIRouter(tags=["local-events"])


def _enrich_event(conn, row) -> dict:
    d = dict(row)
    parts = conn.execute(
        """
        SELECT ep.*, p.name AS pet_name, p.breed AS pet_breed, p.avatar_url AS pet_avatar
        FROM event_participants ep
        JOIN pets p ON p.id = ep.pet_id
        WHERE ep.event_id = ?
        ORDER BY ep.created_at ASC
        """,
        (d["id"],),
    ).fetchall()
    return {
        "id": d["id"],
        "type": d["type"],
        "title": d["title"],
        "description": d["description"],
        "city_district": d["city_district"],  # 仅展示城市/区县，保护隐私
        "venue_hint": d["venue_hint"],
        "event_time": d["event_time"],
        "pet_requirements": d["pet_requirements"],
        "safety_tips": d["safety_tips"],
        "audit_status": d["audit_status"],
        "max_participants": d["max_participants"],
        "cover_color": d["cover_color"],
        "participant_count": len(parts),
        "participants": [
            {
                "id": p["id"],
                "pet_id": p["pet_id"],
                "pet_name": p["pet_name"],
                "pet_breed": p["pet_breed"],
                "pet_avatar": p["pet_avatar"],
                "checked_in": bool(p["checked_in"]),
                "checkin_photo": p["checkin_photo"],
                "checkin_note": p["checkin_note"],
                "checkin_at": p["checkin_at"],
            }
            for p in parts
        ],
    }


@router.get("/api/local/groups")
def list_local_groups(city_district: str | None = Query(default=None)):
    with db_session() as conn:
        if city_district:
            rows = conn.execute(
                "SELECT * FROM local_groups WHERE city_district LIKE ? ORDER BY member_count DESC",
                (f"%{city_district}%",),
            ).fetchall()
        else:
            rows = conn.execute("SELECT * FROM local_groups ORDER BY member_count DESC").fetchall()
        return {
            "items": [
                {**dict(r), "joined": bool(r["joined"])}
                for r in rows
            ]
        }


@router.post("/api/local/groups/{group_id}/join")
def toggle_join_group(group_id: str):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM local_groups WHERE id = ?", (group_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该同城社群")
        new_joined = 0 if row["joined"] else 1
        delta = 1 if new_joined else -1
        conn.execute(
            "UPDATE local_groups SET joined = ?, member_count = MAX(1, member_count + ?) WHERE id = ?",
            (new_joined, delta, group_id),
        )
        updated = conn.execute("SELECT * FROM local_groups WHERE id = ?", (group_id,)).fetchone()
        return {"group": {**dict(updated), "joined": bool(updated["joined"])}}


@router.get("/api/events")
def list_events(city_district: str | None = Query(default=None)):
    with db_session() as conn:
        if city_district:
            rows = conn.execute(
                "SELECT * FROM local_events WHERE audit_status = 'approved' AND city_district LIKE ? ORDER BY event_time ASC",
                (f"%{city_district}%",),
            ).fetchall()
        else:
            rows = conn.execute(
                "SELECT * FROM local_events WHERE audit_status = 'approved' ORDER BY event_time ASC"
            ).fetchall()
        return {"items": [_enrich_event(conn, r) for r in rows]}


@router.get("/api/events/{event_id}")
def get_event_detail(event_id: str):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM local_events WHERE id = ?", (event_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该同城活动")
        return {"event": _enrich_event(conn, row)}


@router.post("/api/events/{event_id}/register")
def register_event(event_id: str, payload: EventRegisterRequest):
    """
    同城活动绑宠报名闭环：
    1. 绑定 pet_id 写入参与名单
    2. 自动在提醒中心生成「活动前 2 小时」行前提醒
    """
    ts = now_iso()
    with db_session() as conn:
        ev_row = conn.execute("SELECT * FROM local_events WHERE id = ?", (event_id,)).fetchone()
        if not ev_row:
            raise HTTPException(status_code=404, detail="未找到该同城活动")
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (payload.pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(pet_row)

        existing = conn.execute(
            "SELECT * FROM event_participants WHERE event_id = ? AND pet_id = ?",
            (event_id, payload.pet_id),
        ).fetchone()
        if existing:
            return {
                "already_registered": True,
                "event": _enrich_event(conn, ev_row),
                "reminder": None,
            }

        # 自动写入活动前 2 小时提醒
        try:
            ev_dt = datetime.fromisoformat(ev_row["event_time"])
            rem_dt = ev_dt - timedelta(hours=2)
        except ValueError:
            rem_dt = datetime.now() + timedelta(hours=2)

        rem_id = new_id("rem")
        conn.execute(
            """
            INSERT INTO reminders (
                id, pet_id, source_type, title, type, next_trigger_at, repeat_rule, repeat_days,
                advance_minutes, dnd_range, timezone, status, notes, created_at, updated_at
            ) VALUES (?, ?, 'event', ?, 'event', ?, 'none', 0, 120, '22:00-08:00', 'Asia/Shanghai', 'pending', ?, ?, ?)
            """,
            (
                rem_id,
                payload.pet_id,
                f"同城活动出发：{ev_row['title']}",
                rem_dt.strftime("%Y-%m-%dT%H:%M:%S"),
                f"地点：{ev_row['city_district']}。安全提示：{ev_row['safety_tips']}",
                ts,
                ts,
            ),
        )

        part_id = new_id("part")
        conn.execute(
            """
            INSERT INTO event_participants (
                id, event_id, user_id, pet_id, checked_in, reminder_id, created_at
            ) VALUES (?, ?, ?, ?, 0, ?, ?)
            """,
            (part_id, event_id, payload.user_id, payload.pet_id, rem_id, ts),
        )
        rem_row = conn.execute("SELECT * FROM reminders WHERE id = ?", (rem_id,)).fetchone()
        return {
            "already_registered": False,
            "event": _enrich_event(conn, ev_row),
            "reminder": row_to_reminder(rem_row),
            "message": f"已帮「{pet['name']}」报名成功，并自动添加活动前 2 小时提醒！",
        }


@router.post("/api/events/{event_id}/checkin")
def checkin_event(event_id: str, payload: EventCheckinRequest):
    """
    同城活动现场打卡闭环：
    1. 标记 checked_in = 1
    2. 自动生成一条「遛弯/聚会」成长记录写入 pet_records
    3. 可选同步生成一条社区打卡帖（仅展示城市/区县）
    """
    ts = now_iso()
    with db_session() as conn:
        ev_row = conn.execute("SELECT * FROM local_events WHERE id = ?", (event_id,)).fetchone()
        if not ev_row:
            raise HTTPException(status_code=404, detail="未找到该同城活动")
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (payload.pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(pet_row)

        part = conn.execute(
            "SELECT * FROM event_participants WHERE event_id = ? AND pet_id = ?",
            (event_id, payload.pet_id),
        ).fetchone()
        if not part:
            # 支持现场未提前报名直接顺滑补录报名并打卡
            part_id = new_id("part")
            conn.execute(
                """
                INSERT INTO event_participants (id, event_id, user_id, pet_id, checked_in, created_at)
                VALUES (?, ?, ?, ?, 0, ?)
                """,
                (part_id, event_id, payload.user_id, payload.pet_id, ts),
            )
            part = conn.execute("SELECT * FROM event_participants WHERE id = ?", (part_id,)).fetchone()

        photos = [payload.photo_url] if payload.photo_url else []
        rec_id = new_id("rec")
        conn.execute(
            """
            INSERT INTO pet_records (
                id, pet_id, category, sub_type, title, photos_json, note, occurred_at,
                visibility, hide_sensitive, source, created_at
            ) VALUES (?, ?, 'growth', '同城聚会', ?, ?, ?, ?, 'public', 1, 'event', ?)
            """,
            (
                rec_id,
                payload.pet_id,
                f"同城打卡：{ev_row['title']}",
                json.dumps(photos, ensure_ascii=False),
                f"{ev_row['city_district']} · {payload.note}",
                ts,
                ts,
            ),
        )

        post_id = None
        if payload.sync_to_post:
            post_id = new_id("post")
            conn.execute(
                """
                INSERT INTO posts (
                    id, author_id, author_name, author_avatar, pet_id, post_type, title, content,
                    images_json, city_district, show_location, linked_record_id, has_medical_tip,
                    audit_status, likes_count, created_at
                ) VALUES (?, ?, ?, ?, ?, 'daily', ?, ?, ?, ?, 1, ?, 0, 'approved', 0, ?)
                """,
                (
                    post_id,
                    payload.user_id,
                    f"{pet['name']}的铲屎官",
                    pet["avatar_url"],
                    payload.pet_id,
                    f"同城活动打卡 · {ev_row['title']}",
                    f"带「{pet['name']}」参加了【{ev_row['title']}】！{payload.note}",
                    json.dumps(photos, ensure_ascii=False),
                    ev_row["city_district"],
                    rec_id,
                    ts,
                ),
            )

        conn.execute(
            """
            UPDATE event_participants
            SET checked_in = 1, checkin_photo = ?, checkin_note = ?, checkin_at = ?, record_id = ?, post_id = ?
            WHERE id = ?
            """,
            (payload.photo_url, payload.note, ts, rec_id, post_id, part["id"]),
        )
        rec_row = conn.execute("SELECT * FROM pet_records WHERE id = ?", (rec_id,)).fetchone()
        return {
            "checked_in": True,
            "event": _enrich_event(conn, ev_row),
            "record": row_to_record(rec_row),
            "post_id": post_id,
        }
