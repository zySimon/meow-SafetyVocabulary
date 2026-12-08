"""Community Posts & Comments routes (with QA public pet summary & Save-Comment-to-Pet-Archive)."""
from __future__ import annotations

import json

from fastapi import APIRouter, HTTPException, Query

from server.database import db_session, new_id, now_iso, row_to_pet, row_to_record
from server.models import CommentCreate, PostCreate, SaveCommentToPetRequest

router = APIRouter(tags=["community"])

MEDICAL_KEYWORDS = ("软便", "呕吐", "发烧", "驱虫", "疫苗", "皮肤", "红疹", "拉稀", "益生菌", "用药", "医院", "体检")


def _build_public_pet_summary(pet: dict) -> dict:
    """按 card_public_fields 输出可安全挂载于社区问答帖的宠物公开摘要。"""
    pub = set(pet.get("card_public_fields", []))
    return {
        "pet_id": pet["id"],
        "name": pet["name"] if "name" in pub else "匿名毛孩子",
        "breed": pet["breed"] if "breed" in pub else "保密品种",
        "age_label": pet["age_label"] if "age" in pub else None,
        "weight_kg": pet["weight_kg"] if "weight_kg" in pub else None,
        "vaccine_status": pet["vaccine_status"] if "vaccine_status" in pub else None,
    }


def _enrich_post(conn, row) -> dict:
    d = dict(row)
    comments = conn.execute(
        "SELECT * FROM post_comments WHERE post_id = ? ORDER BY created_at ASC", (d["id"],)
    ).fetchall()

    pet_summary = None
    if d.get("pet_id"):
        prow = conn.execute("SELECT * FROM pets WHERE id = ?", (d["pet_id"],)).fetchone()
        if prow:
            pet_summary = _build_public_pet_summary(row_to_pet(prow))

    return {
        "id": d["id"],
        "author_id": d["author_id"],
        "author_name": d["author_name"],
        "author_avatar": d["author_avatar"],
        "pet_id": d["pet_id"],
        "pet_public_summary": pet_summary,
        "post_type": d["post_type"],
        "title": d["title"],
        "content": d["content"],
        "images": json.loads(d["images_json"] or "[]"),
        "city_district": d["city_district"] if d["show_location"] else None,
        "show_location": bool(d["show_location"]),
        "linked_record_id": d["linked_record_id"],
        "linked_product_id": d["linked_product_id"],
        "has_medical_tip": bool(d["has_medical_tip"]),
        "medical_disclaimer": (
            "经验交流仅供参考，涉及宠物用药与异常病症请咨询执业兽医。"
            if d["has_medical_tip"]
            else None
        ),
        "audit_status": d["audit_status"],
        "likes_count": d["likes_count"],
        "created_at": d["created_at"],
        "comments": [
            {
                "id": c["id"],
                "post_id": c["post_id"],
                "author_id": c["author_id"],
                "author_name": c["author_name"],
                "author_avatar": c["author_avatar"],
                "content": c["content"],
                "saved_count": c["saved_count"],
                "created_at": c["created_at"],
            }
            for c in comments
        ],
    }


@router.get("/api/posts")
def list_posts(
    post_type: str | None = Query(default=None),
    city_district: str | None = Query(default=None),
    limit: int = Query(default=30, ge=1, le=100),
):
    with db_session() as conn:
        clauses = ["audit_status = 'approved'"]
        params: list[object] = []
        if post_type and post_type != "all":
            clauses.append("post_type = ?")
            params.append(post_type)
        if city_district:
            clauses.append("city_district LIKE ?")
            params.append(f"%{city_district}%")
        where_sql = f"WHERE {' AND '.join(clauses)}"
        params.append(limit)

        rows = conn.execute(
            f"SELECT * FROM posts {where_sql} ORDER BY created_at DESC LIMIT ?",
            params,
        ).fetchall()
        return {"items": [_enrich_post(conn, r) for r in rows]}


@router.post("/api/posts", status_code=201)
def create_post(payload: PostCreate):
    post_id = new_id("post")
    ts = now_iso()

    # 若涉及医疗/健康讨论，自动开启医疗免责条
    auto_medical = payload.has_medical_tip or payload.post_type == "qa" or any(
        k in (payload.title + payload.content) for k in MEDICAL_KEYWORDS
    )

    with db_session() as conn:
        conn.execute(
            """
            INSERT INTO posts (
                id, author_id, author_name, author_avatar, pet_id, post_type, title, content,
                images_json, city_district, show_location, linked_record_id, linked_product_id,
                has_medical_tip, audit_status, likes_count, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', 0, ?)
            """,
            (
                post_id,
                payload.author_id,
                payload.author_name,
                payload.author_avatar,
                payload.pet_id,
                payload.post_type,
                payload.title.strip() or payload.content.strip()[:22],
                payload.content.strip(),
                json.dumps(payload.images, ensure_ascii=False),
                payload.city_district,
                int(payload.show_location),
                payload.linked_record_id,
                payload.linked_product_id,
                int(auto_medical),
                ts,
            ),
        )
        row = conn.execute("SELECT * FROM posts WHERE id = ?", (post_id,)).fetchone()
        return {"post": _enrich_post(conn, row)}


@router.get("/api/posts/{post_id}")
def get_post(post_id: str):
    with db_session() as conn:
        row = conn.execute("SELECT * FROM posts WHERE id = ?", (post_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=404, detail="未找到该帖子")
        return {"post": _enrich_post(conn, row)}


@router.post("/api/posts/{post_id}/like")
def like_post(post_id: str):
    with db_session() as conn:
        cur = conn.execute(
            "UPDATE posts SET likes_count = likes_count + 1 WHERE id = ?", (post_id,)
        )
        if cur.rowcount == 0:
            raise HTTPException(status_code=404, detail="未找到该帖子")
        likes = conn.execute("SELECT likes_count FROM posts WHERE id = ?", (post_id,)).fetchone()[0]
        return {"id": post_id, "likes_count": likes}


@router.post("/api/posts/{post_id}/comments", status_code=201)
def create_comment(post_id: str, payload: CommentCreate):
    cmt_id = new_id("cmt")
    ts = now_iso()
    with db_session() as conn:
        exists = conn.execute("SELECT id FROM posts WHERE id = ?", (post_id,)).fetchone()
        if not exists:
            raise HTTPException(status_code=404, detail="未找到该帖子")
        conn.execute(
            """
            INSERT INTO post_comments (
                id, post_id, author_id, author_name, author_avatar, content, saved_count, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, 0, ?)
            """,
            (
                cmt_id,
                post_id,
                payload.author_id,
                payload.author_name,
                payload.author_avatar,
                payload.content.strip(),
                ts,
            ),
        )
        row = conn.execute("SELECT * FROM post_comments WHERE id = ?", (cmt_id,)).fetchone()
        return {"comment": dict(row)}


@router.post("/api/comments/{comment_id}/save-to-pet")
def save_comment_to_pet(comment_id: str, payload: SaveCommentToPetRequest):
    """
    核心社区反哺档案闭环：
    将社区评论中的优质养宠经验一键收藏到指定宠物的档案备注（写入 pets.experience_notes + pet_records）。
    """
    ts = now_iso()
    with db_session() as conn:
        cmt = conn.execute("SELECT * FROM post_comments WHERE id = ?", (comment_id,)).fetchone()
        if not cmt:
            raise HTTPException(status_code=404, detail="未找到该条评论")
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (payload.pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到目标宠物档案")
        pet = row_to_pet(pet_row)

        exp_entry = {
            "id": new_id("exp"),
            "comment_id": comment_id,
            "tag": payload.tag or "社区经验收藏",
            "content": cmt["content"],
            "source_author": cmt["author_name"],
            "saved_at": ts[:10],
        }
        notes = pet["experience_notes"]
        notes.insert(0, exp_entry)

        conn.execute(
            "UPDATE pets SET experience_notes_json = ?, updated_at = ? WHERE id = ?",
            (json.dumps(notes, ensure_ascii=False), ts, payload.pet_id),
        )
        conn.execute(
            "UPDATE post_comments SET saved_count = saved_count + 1 WHERE id = ?",
            (comment_id,),
        )

        # 同时沉淀一条 pet_records，保证成长档案时间线可追溯
        rec_id = new_id("rec")
        conn.execute(
            """
            INSERT INTO pet_records (
                id, pet_id, category, sub_type, title, photos_json, note, occurred_at,
                visibility, hide_sensitive, source, created_at
            ) VALUES (?, ?, 'care', '经验收藏', ?, '[]', ?, ?, 'private', 1, 'post', ?)
            """,
            (
                rec_id,
                payload.pet_id,
                f"收藏经验（来自 {cmt['author_name']}）",
                cmt["content"],
                ts,
                ts,
            ),
        )
        rec_row = conn.execute("SELECT * FROM pet_records WHERE id = ?", (rec_id,)).fetchone()
        return {
            "saved": True,
            "pet_id": payload.pet_id,
            "experience_note": exp_entry,
            "record": row_to_record(rec_row),
        }
