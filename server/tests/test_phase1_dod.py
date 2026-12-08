"""Phase 1 PRD & DoD Automated Verification Tests."""
from __future__ import annotations

import os
import time
from datetime import datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client(tmp_path: Path):
    db_file = tmp_path / "test_pet_journal.db"
    os.environ["PET_JOURNAL_DB_PATH"] = str(db_file)
    from server.main import app

    with TestClient(app) as tc:
        yield tc


def test_dod1_guest_browse_and_quick_pet_creation_and_public_card(client: TestClient):
    # 1. Guest can browse community directly
    posts_res = client.get("/api/posts")
    assert posts_res.status_code == 200
    assert len(posts_res.json()["items"]) >= 4

    # 2. 3-step quick pet creation with first deworming reminder
    create_res = client.post(
        "/api/pets",
        json={
            "name": "麻薯",
            "species": "cat",
            "breed": "布偶猫",
            "gender": "female",
            "birthday": "2025-05-10",
            "weight_kg": 4.2,
            "allergies": ["牛肉敏感"],
            "taboos": ["百合花"],
            "card_public_fields": ["name", "breed", "weight_kg"],
            "create_first_reminder": True,
            "first_reminder_title": "体内驱虫提醒",
        },
    )
    assert create_res.status_code == 201
    data = create_res.json()
    pet_id = data["pet"]["id"]
    assert data["first_reminder_id"] is not None

    # 3. Public card strips private fields (allergies/taboos hidden)
    pub_card = client.get(f"/api/pets/{pet_id}/card?view=public").json()["card"]
    assert pub_card["name"] == "麻薯"
    assert pub_card["breed"] == "布偶猫"
    assert pub_card["allergies"] == []
    assert pub_card["taboos"] == []


def test_dod2_deworming_reminder_complete_creates_record_next30d_and_desensitized_post(client: TestClient):
    rems = client.get("/api/reminders?pet_id=pet_tuanzi").json()["items"]
    target = next(r for r in rems if r["id"] == "rem_deworm_today")

    res = client.post(
        f"/api/reminders/{target['id']}/action",
        json={
            "action": "complete",
            "medication_name": "海乐妙",
            "amount": 68.0,
            "weight_kg": 4.85,
            "note": "顺利喂药",
            "sync_to_post": True,
            "hide_sensitive": True,
        },
    )
    assert res.status_code == 200
    body = res.json()
    assert body["reminder"]["status"] == "done"

    # Auto-written pet_records entry
    rec = body["created_record"]
    assert rec is not None
    assert rec["source"] == "reminder"
    assert rec["medication_name"] == "海乐妙"
    assert rec["hide_sensitive"] is True

    # Auto-created next reminder +30 days
    nxt = body["next_reminder"]
    assert nxt is not None
    assert nxt["status"] == "pending"
    delta_days = (datetime.fromisoformat(nxt["next_trigger_at"]).date() - datetime.now().date()).days
    assert 29 <= delta_days <= 31

    # Synced community post hides sensitive price & medication name
    synced = body["synced_post"]
    assert synced is not None
    assert "68" not in synced["content"]
    assert "海乐妙" not in synced["content"]
    assert "隐藏价格" in synced["content"]

    # Also verify snooze & skip on overdue reminder
    skip_res = client.post(
        "/api/reminders/rem_overdue_ext/action",
        json={"action": "skip", "skip_reason": "刚洗完澡延后"},
    )
    assert skip_res.status_code == 200
    assert skip_res.json()["reminder"]["status"] == "skipped"
    assert skip_res.json()["reminder"]["skip_reason"] == "刚洗完澡延后"


def test_dod3_single_page_clinical_pdf_export(client: TestClient):
    pdf_res = client.get("/api/pets/pet_tuanzi/export-pdf")
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"].startswith("application/pdf")
    content = pdf_res.content
    assert content.startswith(b"%PDF-")
    assert len(content) > 10_000
    # Verify single-page output
    assert b"/Count 1" in content


def test_dod4_ai_triage_speed_context_redlines_and_closed_loop(client: TestClient):
    # 1. Green mild case (< 5s + pet snapshot + JSON contract)
    t0 = time.monotonic()
    green_res = client.post(
        "/api/ai/triage",
        json={"pet_id": "pet_tuanzi", "symptoms": ["软便"], "text": "换粮后有一点点软便，精神不错"},
    )
    elapsed = time.monotonic() - t0
    assert green_res.status_code == 200
    assert elapsed < 5.0
    g = green_res.json()
    assert g["risk_level"] == "green"
    assert g["pet_snapshot"]["breed"] == "金渐层"
    assert "鸡肉冻干轻度敏感" in g["pet_snapshot"]["allergies"]
    for key in (
        "risk_level",
        "risk_label",
        "possible_causes",
        "home_care_steps",
        "red_flags",
        "suggested_followup_hours",
        "disclaimer",
    ):
        assert key in g["result"]
    assert "不能替代专业执业兽医" in g["result"]["disclaimer"]

    # Closed-loop: save to health record & create followup reminder
    save_rec = client.post(f"/api/ai/triage/{g['id']}/save-record")
    assert save_rec.status_code == 200
    assert save_rec.json()["record"]["source"] == "ai"
    assert save_rec.json()["record"]["hide_sensitive"] is True

    save_rem = client.post(f"/api/ai/triage/{g['id']}/create-reminder", json={})
    assert save_rem.status_code == 200
    assert save_rem.json()["reminder"]["source_type"] == "ai"

    # 2. Hard Red-Line Interception across ALL mandatory dangerous keywords
    red_phrases = [
        "突然抽搐不止",
        "吐血了怎么办",
        "刚才拉了便血",
        "呼吸困难张口喘气",
        "误食巧克力一小块",
        "啃了家里的百合花",
        "怀疑舔到老鼠药",
        "叫不醒已经昏迷",
        "超过24小时排尿困难",
    ]
    for phrase in red_phrases:
        r = client.post("/api/ai/triage", json={"pet_id": "pet_tuanzi", "symptoms": ["呕吐"], "text": phrase})
        assert r.status_code == 200, f"Failed on {phrase}"
        rj = r.json()
        assert rj["risk_level"] == "red", f"Expected RED for {phrase}, got {rj['risk_level']}"
        assert rj["result"]["risk_label"] == "紧急送医"
        assert rj["result"]["red_line_triggered"] is True


def test_community_save_comment_and_local_event_closed_loop(client: TestClient):
    # 1. Save helpful community comment into pet's experience_notes + pet_records
    save_cmt = client.post(
        "/api/comments/cmt_01/save-to-pet",
        json={"pet_id": "pet_tuanzi", "tag": "换粮软便心得"},
    )
    assert save_cmt.status_code == 200
    assert save_cmt.json()["saved"] is True
    assert save_cmt.json()["record"]["source"] == "post"

    pet_after = client.get("/api/pets/pet_tuanzi").json()
    assert any(n["tag"] == "换粮软便心得" for n in pet_after["experience_notes"])

    # 2. Local event registration binds pet & creates 2h-prior reminder
    reg = client.post(
        "/api/events/evt_binjiang_picnic/register",
        json={"pet_id": "pet_tuanzi"},
    )
    assert reg.status_code == 200
    assert reg.json()["reminder"]["source_type"] == "event"
    assert reg.json()["reminder"]["advance_minutes"] == 120

    # 3. Local event check-in writes growth record + optional community post
    chk = client.post(
        "/api/events/evt_binjiang_picnic/checkin",
        json={"pet_id": "pet_tuanzi", "note": "滨江草坪撒欢打卡！", "sync_to_post": True},
    )
    assert chk.status_code == 200
    assert chk.json()["checked_in"] is True
    assert chk.json()["record"]["category"] == "growth"
    assert chk.json()["record"]["source"] == "event"
    assert chk.json()["post_id"] is not None
