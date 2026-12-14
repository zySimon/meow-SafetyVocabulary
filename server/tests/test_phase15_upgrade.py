"""Phase 1.5 Customer-Acceptance Upgrade Automated Tests."""
from __future__ import annotations

import io
import os
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from server.services.ai_vet_service import (
    encode_image_for_multimodal,
    enforce_red_line_post_guard,
)

ROOT = Path(__file__).resolve().parent.parent.parent


@pytest.fixture()
def client(tmp_path: Path):
    db_file = tmp_path / "test_phase15.db"
    os.environ["PET_JOURNAL_DB_PATH"] = str(db_file)
    from server.main import app

    with TestClient(app) as tc:
        yield tc


def _make_image_bytes(width: int, height: int, fmt: str = "PNG", mode: str = "RGB") -> bytes:
    color = (245, 198, 130, 180) if mode == "RGBA" else (245, 198, 130)
    im = Image.new(mode, (width, height), color)
    buf = io.BytesIO()
    im.save(buf, format=fmt)
    return buf.getvalue()


def test_task1_sliced_assets_exist_and_miniprogram_under_2mb():
    expected_mascots = [
        "symptom_soft_stool.png",
        "symptom_vomit.png",
        "symptom_lethargic.png",
        "symptom_rash.png",
        "symptom_sneeze.png",
        "symptom_no_appetite.png",
    ]
    expected_icons = [
        "daily_feed.png",
        "daily_deworm.png",
        "daily_poop.png",
        "daily_walk.png",
        "daily_bath.png",
        "daily_photo.png",
    ]
    expected_scenes = [
        "scene_archive_box.png",
        "scene_empty_state.png",
        "scene_ai_vet.png",
        "scene_community.png",
    ]

    for base in (ROOT / "miniprogram" / "assets", ROOT / "preview" / "assets"):
        for f in expected_mascots:
            assert (base / "mascot" / f).exists(), f"Missing {base}/mascot/{f}"
        for f in expected_icons:
            assert (base / "icons" / f).exists(), f"Missing {base}/icons/{f}"
        for f in expected_scenes:
            assert (base / "illustrations" / f).exists(), f"Missing {base}/illustrations/{f}"

    mp_size = sum(p.stat().st_size for p in (ROOT / "miniprogram").rglob("*") if p.is_file())
    assert mp_size < 2 * 1024 * 1024, f"miniprogram/ exceeded 2MB: {mp_size}"


def test_task2_upload_validation_and_1280px_compression(client: TestClient):
    # 1. Valid oversized dimensions (2400x1800) -> auto resized proportionally to 1280x960 JPEG
    big_png = _make_image_bytes(2400, 1800, fmt="PNG", mode="RGB")
    res = client.post(
        "/api/upload",
        files={"file": ("cat_symptom.png", big_png, "image/png")},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["width"] == 1280
    assert body["height"] == 960
    assert body["format"] == "JPEG"
    assert body["url"].startswith("/uploads/")
    assert body["full_url"].endswith(body["url"])

    # Verify uploaded file is accessible and converts to Base64 for multimodal LLM
    served = client.get(body["url"])
    assert served.status_code == 200
    data_uri = encode_image_for_multimodal(body["url"])
    assert data_uri is not None and data_uri.startswith("data:image/jpeg;base64,")

    # 2. RGBA transparent image -> compressed WebP
    rgba_png = _make_image_bytes(1600, 1200, fmt="PNG", mode="RGBA")
    res_webp = client.post(
        "/api/upload",
        files={"file": ("sticker.png", rgba_png, "image/png")},
    )
    assert res_webp.status_code == 200
    assert res_webp.json()["format"] == "WEBP"
    assert res_webp.json()["width"] == 1280

    # 3. Unsupported format (.txt / .gif) -> 400
    bad_ext = client.post(
        "/api/upload",
        files={"file": ("evil.txt", b"not an image", "text/plain")},
    )
    assert bad_ext.status_code == 400

    bad_bytes = client.post(
        "/api/upload",
        files={"file": ("broken.jpg", b"corrupt_binary_payload", "image/jpeg")},
    )
    assert bad_bytes.status_code == 400

    # 4. File > 5MB -> 413
    oversize_payload = b"x" * (5 * 1024 * 1024 + 128)
    too_big = client.post(
        "/api/upload",
        files={"file": ("huge.jpg", oversize_payload, "image/jpeg")},
    )
    assert too_big.status_code == 413


def test_task3_ai_redline_dual_guard_and_fallback_contract(client: TestClient, monkeypatch):
    monkeypatch.delenv("AI_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)

    # 1. Fallback structured JSON contract when no API key is set
    fb_res = client.post(
        "/api/ai/triage",
        json={
            "pet_id": "pet_tuanzi",
            "symptoms": ["软便"],
            "text": "今天换粮有一点软便，精神很好",
            "image_urls": [],
        },
    )
    assert fb_res.status_code == 200
    fb = fb_res.json()["result"]
    assert fb["is_fallback"] is True
    assert fb["risk_level"] == "green"
    for required in (
        "risk_level",
        "risk_label",
        "possible_causes",
        "home_care_steps",
        "red_flags",
        "suggested_followup_hours",
        "disclaimer",
    ):
        assert required in fb

    # 2. Mandatory high-risk red-line words (误食百合、便血、尿闭、休克、中毒、老鼠药、24小时未排尿)
    for danger_text in ("刚刚误食百合花瓣", "拉稀且带有便血", "已经24小时未排尿怀疑尿闭", "疑似中毒出现休克"):
        r = client.post(
            "/api/ai/triage",
            json={"pet_id": "pet_tuanzi", "symptoms": [], "text": danger_text},
        )
        assert r.status_code == 200
        rj = r.json()
        assert rj["risk_level"] == "red", f"Expected red for {danger_text}"
        assert rj["result"]["risk_label"] == "紧急送医"
        assert rj["result"]["red_line_triggered"] is True

    # 3. Post-guard unit test: even if an external LLM erroneously returned "green", post-guard overrides to "red"
    fake_llm_green = {
        "risk_level": "green",
        "risk_label": "居家观察",
        "possible_causes": ["轻微肠胃不适"],
        "home_care_steps": ["多喝水"],
        "red_flags": [],
        "suggested_followup_hours": 12,
        "disclaimer": "...",
        "is_fallback": False,
    }
    dummy_snapshot = {"name": "团子", "breed": "金渐层", "weight_kg": 4.8}
    guarded = enforce_red_line_post_guard(fake_llm_green, dummy_snapshot, ["呕吐"], "猫咪误食百合后呕吐")
    assert guarded["risk_level"] == "red"
    assert guarded["risk_label"] == "紧急送医"
    assert guarded["red_line_triggered"] is True


def test_task4_pdf_export_valid_non_empty_header(client: TestClient):
    pdf_res = client.get("/api/pets/pet_tuanzi/export-pdf")
    assert pdf_res.status_code == 200
    assert pdf_res.headers["content-type"].startswith("application/pdf")
    assert pdf_res.content.startswith(b"%PDF-")
    assert len(pdf_res.content) > 15_000
    assert b"/Count 1" in pdf_res.content


def test_pet_discussion_groups_seed_create_custom_avatar_join_and_chat(client: TestClient):
    # 1. Seeded breed discussion groups include 金渐层 / 边牧 / 博美
    listed = client.get("/api/discussions").json()["items"]
    names = [g["name"] for g in listed]
    assert "金渐层讨论组" in names
    assert "边牧讨论组" in names
    assert "博美讨论组" in names

    # 2. Join existing group (边牧讨论组)
    bc = next(g for g in listed if g["name"] == "边牧讨论组")
    assert bc["joined"] is False
    join_res = client.post(f"/api/discussions/{bc['id']}/join")
    assert join_res.status_code == 200
    assert join_res.json()["group"]["joined"] is True
    assert join_res.json()["group"]["member_count"] == bc["member_count"] + 1

    # 3. Upload custom avatar & create a new discussion group
    avatar_bytes = _make_image_bytes(600, 600, fmt="PNG", mode="RGB")
    up = client.post("/api/upload", files={"file": ("samoyed.png", avatar_bytes, "image/png")}).json()
    create_res = client.post(
        "/api/discussions",
        json={
            "name": "萨摩耶微笑讨论组",
            "breed_tag": "萨摩耶",
            "species": "dog",
            "avatar_url": up["url"],
            "description": "交流萨摩耶日常洗护、吹毛与拆家预防技巧！",
        },
    )
    assert create_res.status_code == 201
    new_group = create_res.json()["group"]
    assert new_group["name"] == "萨摩耶微笑讨论组"
    assert new_group["avatar_url"] == up["url"]
    assert new_group["joined"] is True

    # 4. Post message inside the new group & save to pet archive notes
    msg_res = client.post(
        f"/api/discussions/{new_group['id']}/messages",
        json={"content": "建议每次洗完澡一定要彻底吹干底绒，防止湿疹！"},
    )
    assert msg_res.status_code == 201
    msg_id = msg_res.json()["message"]["id"]

    save_res = client.post(
        f"/api/discussions/messages/{msg_id}/save-to-pet",
        json={"pet_id": "pet_tuanzi", "tag": "萨摩耶洗护经验"},
    )
    assert save_res.status_code == 200
    assert save_res.json()["saved"] is True


def test_smart_collar_gps_distance_fence_telemetry_and_health_sync(client: TestClient):
    # 1. Seeded collar status with distance in meters & vitals
    st = client.get("/api/collar/pet_tuanzi/status?owner_lat=31.1818&owner_lng=121.4578")
    assert st.status_code == 200
    data = st.json()
    assert data["pet_name"] == "团子"
    assert data["device"]["online"] is True
    assert 50 <= data["distance_m"] <= 300
    assert data["distance_label"].endswith("米")
    assert data["vitals"]["heart_rate_bpm"] > 0
    assert data["vitals"]["temperature_c"] >= 37.5
    assert len(data["track"]) >= 4

    # 2. Hardware telemetry push updates GPS & vitals and triggers high-temp alert
    push = client.post(
        "/api/collar/pet_tuanzi/telemetry",
        json={
            "lat": 31.1829,
            "lng": 121.4591,
            "battery_pct": 82,
            "heart_rate_bpm": 135,
            "temperature_c": 39.6,
            "resp_rate_rpm": 26,
            "steps_today": 4120,
            "activity_state": "草坪小跑中",
        },
    )
    assert push.status_code == 200
    pushed = push.json()
    assert pushed["vitals"]["heart_rate_bpm"] == 135
    assert pushed["vitals"]["steps_today"] == 4120
    assert any("体温偏高" in a for a in pushed["health_alerts"])

    # 3. Simulate fence escape triggers out-of-fence red alert
    esc = client.post("/api/collar/pet_tuanzi/simulate-move", json={"mode": "escape"})
    assert esc.status_code == 200
    esc_data = esc.json()
    assert esc_data["fence"]["is_outside"] is True
    assert esc_data["health_status"] == "alert"

    # 4. Update fence radius & return inside safe zone
    fence = client.patch("/api/collar/pet_tuanzi/fence", json={"fence_enabled": True, "fence_radius_m": 500})
    assert fence.status_code == 200
    assert fence.json()["fence"]["radius_m"] == 500

    # 5. Tencent Map distance proxy endpoint works cleanly with fallback
    dist_res = client.get(
        "/api/collar/tencent-map/distance?from_lat=31.1818&from_lng=121.4578&to_lat=31.18268&to_lng=121.45876"
    )
    assert dist_res.status_code == 200
    assert 100 <= dist_res.json()["distance_m"] <= 200

    # 6. Update collar polling frequency (1min / 5min / 10min / 30min / 1h)
    for sec, label, days in [(60, "1min", 2), (600, "10min", 7), (1800, "30min", 12), (3600, "1h", 18)]:
        freq_res = client.patch("/api/collar/pet_tuanzi/settings", json={"update_interval_sec": sec})
        assert freq_res.status_code == 200
        dev = freq_res.json()["device"]
        assert dev["update_interval_sec"] == sec
        assert dev["update_interval_label"] == label
        assert dev["estimated_battery_days"] == days

    # 7. Sync collar health vitals into pet_records
    sync_res = client.post("/api/collar/pet_tuanzi/sync-health")
    assert sync_res.status_code == 200
    assert sync_res.json()["synced"] is True
    assert sync_res.json()["record"]["sub_type"] == "项圈监测"
