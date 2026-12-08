"""Pet Breed Discussion Groups routes: list, create (with custom avatar), join/leave, and group chat messages."""
from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException, Query

from server.database import db_session, new_id, now_iso, row_to_pet, row_to_record
from server.models import DiscussionGroupCreate, DiscussionMessageCreate, SaveCommentToPetRequest

router = APIRouter(prefix="/api/discussions", tags=["discussions"])


def _enrich_group(conn, row) -> dict:
    d = dict(row)
    msg_count = conn.execute(
        "SELECT COUNT(*) FROM discussion_messages WHERE group_id = ?", (d["id"],)
    ).fetchone()[0]
    latest = conn.execute(
        "SELECT author_name, content, created_at FROM discussion_messages WHERE group_id = ? ORDER BY created_at DESC LIMIT 1",
        (d["id"],),
    ).fetchone()
    return {
        "id": d["id"],
        "name": d["name"],
        "breed_tag": d["breed_tag"],
        "species": d["species"],
        "avatar_url": d["avatar_url"],
        "description": d["description"],
        "creator_name": d["creator_name"],
        "member_count": d["member_count"],
        "joined": bool(d["joined"]),
        "message_count": msg_count,
        "latest_message": dict(latest) if latest else None,
        "created_at": d["created_at"],
    }


@router.get("")
def list_discussion_groups(
    species: str | None = Query(default=None),
    joined_only: bool = Query(default=False),
    search: str | None = Query(default=None),
):
    with db_session() as conn:
        clauses = []
        params: list[object] = []
        if species and species != "all":
            clauses.append("species = ?")
            params.append(species)
        if joined_only:
            clauses.append("joined = 1")
        if search and search.strip():
            kw = f"%{search.strip()}%"
            clauses.append("(name LIKE ? OR breed_tag LIKE ? OR description LIKE ?)")
            params.extend([kw, kw, kw])

        where_sql = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        rows = conn.execute(
            f"SELECT * FROM discussion_groups {where_sql} ORDER BY joined DESC, created_at DESC",
            params,
        ).fetchall()
        return {"items": [_enrich_group(conn, r) for r in rows]}


@router.post("", status_code=201)
def create_discussion_group(payload: DiscussionGroupCreate):
    """创建新的宠物讨论组，支持用户自定义头像（本地上传 URL 或内置手绘头像）并自动加入。"""
    gid = new_id("dg")
    ts = now_iso()
    name = payload.name.strip()
    breed_tag = payload.breed_tag.strip() or name.replace("讨论组", "") or "综合品种"
    avatar = (payload.avatar_url or "").strip() or "/assets/illustrations/scene_discussion_group.jpg"

    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO discussion_groups (
                id, name, breed_tag, species, avatar_url, description, creator_name, member_count, joined, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
            """,
            (
                gid,
                name,
                breed_tag,
                payload.species,
                avatar,
                payload.description.strip(),
                payload.creator_name.strip() or "团子麻麻",
                ts,
            ),
        )
        # 自动生成一条欢迎讨论消息，进入即可互动
        conn.execute(
            """
            INSERT INTO discussion_messages (
                id, group_id, author_id, author_name, author_avatar, content, image_url, created_at
            ) VALUES (?, ?, 'user_demo', ?, ?, ?, NULL, ?)
            """,
            (
                new_id("dmsg"),
                gid,
                payload.creator_name.strip() or "团子麻麻",
                avatar,
                f"欢迎大家加入「{name}」！一起晒晒毛孩子、交流{breed_tag}的喂养与护理经验吧～",
                ts,
            ),
        )
        row = conn.execute("SELECT * FROM discussion_groups WHERE id = ?", (gid,)).fetchone()
        return {"group": _enrich_group(conn, row)}


@router.get("/{group_id}")
def get_discussion_group_detail(group_id: str):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM discussion_groups WHERE id = ?", (group_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该讨论组")
        msgs = conn.execute(
            "SELECT * FROM discussion_messages WHERE group_id = ? ORDER BY created_at ASC",
            (group_id,),
        ).fetchall()
        return {
            "group": _enrich_group(conn, row),
            "messages": [dict(m) for m in msgs],
        }


@router.post("/{group_id}/join")
def toggle_join_discussion_group(group_id: str):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM discussion_groups WHERE id = ?", (group_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该讨论组")
        new_joined = 0 if row["joined"] else 1
        delta = 1 if new_joined else -1
        conn.execute(
            "UPDATE discussion_groups SET joined = ?, member_count = MAX(1, member_count + ?) WHERE id = ?",
            (new_joined, delta, group_id),
        )
        updated = conn.execute("SELECT * FROM discussion_groups WHERE id = ?", (group_id,)).fetchone()
        return {"group": _enrich_group(conn, updated)}


@router.post("/{group_id}/messages", status_code=201)
def post_discussion_message(group_id: str, payload: DiscussionMessageCreate):
    ts = now_iso()
    mid = new_id("dmsg")
    with db_session() as conn:
        row = conn.execute("SELECT * FROM discussion_groups WHERE id = ?", (group_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该讨论组")
        # 发言时若尚未加入，顺滑自动加入该讨论组
        if not row["joined"]:
            conn.execute(
                "UPDATE discussion_groups SET joined = 1, member_count = member_count + 1 WHERE id = ?",
                (group_id,),
            )
        conn.execute(
            """
            INSERT INTO discussion_messages (
                id, group_id, author_id, author_name, author_avatar, content, image_url, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                mid,
                group_id,
                payload.author_id,
                payload.author_name,
                payload.author_avatar,
                payload.content.strip(),
                payload.image_url,
                ts,
            ),
        )
        msg_row = conn.execute("SELECT * FROM discussion_messages WHERE id = ?", (mid,)).fetchone()
        return {"message": dict(msg_row)}


@router.post("/messages/{msg_id}/save-to-pet")
def save_discussion_message_to_pet(msg_id: str, payload: SaveCommentToPetRequest):
    """将讨论组内的优质品种经验一键收藏到自家宠物档案备注。"""
    ts = now_iso()
    with db_session() as conn:
        msg = conn.execute("SELECT * FROM discussion_messages WHERE id = ?", (msg_id,)).fetchone()
        if not msg:
            raise HTTPException(status_code=404, detail="未找到该条讨论发言")
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (payload.pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到目标宠物档案")
        pet = row_to_pet(pet_row)

        entry = {
            "id": new_id("exp"),
            "tag": payload.tag or "讨论组经验收藏",
            "content": msg["content"],
            "source_author": msg["author_name"],
            "saved_at": ts[:10],
        }
        notes = pet["experience_notes"]
        notes.insert(0, entry)
        conn.execute(
            "UPDATE pets SET experience_notes_json = ?, updated_at = ? WHERE id = ?",
            (json.dumps(notes, ensure_ascii=False), ts, payload.pet_id),
        )
        rec_id = new_id("rec")
        conn.execute(
            """
            INSERT INTO pet_records (
                id, pet_id, category, sub_type, title, photos_json, note, occurred_at,
                visibility, hide_sensitive, source, created_at
            ) VALUES (?, ?, 'care', '讨论组收藏', ?, '[]', ?, ?, 'private', 1, 'post', ?)
            """,
            (
                rec_id,
                payload.pet_id,
                f"收藏讨论组经验（来自 {msg['author_name']}）",
                msg["content"],
                ts,
                ts,
            ),
        )
        rec_row = conn.execute("SELECT * FROM pet_records WHERE id = ?", (rec_id,)).fetchone()
        return {"saved": True, "experience_note": entry, "record": row_to_record(rec_row)}
