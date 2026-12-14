"""SQLite database initialization, helpers, and rich Phase 1 seed data."""
from __future__ import annotations

import json
import os
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Iterator

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "pet_journal.db"


def get_db_path() -> Path:
    env_path = os.environ.get("PET_JOURNAL_DB_PATH")
    path = Path(env_path) if env_path else DEFAULT_DB_PATH
    path.parent.mkdir(parents=True, exist_ok=True)
    return path


def get_connection() -> sqlite3.Connection:
    conn = sqlite3.connect(str(get_db_path()), check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON;")
    return conn


@contextmanager
def db_session() -> Iterator[sqlite3.Connection]:
    conn = get_connection()
    try:
        yield conn
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    finally:
        conn.close()


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def now_iso() -> str:
    return datetime.now().strftime("%Y-%m-%dT%H:%M:%S")


def compute_age_label(birthday: str | None) -> tuple[int, str]:
    """Return (age_months, friendly Chinese age label)."""
    if not birthday:
        return (12, "约 1 岁")
    try:
        bday = datetime.strptime(birthday[:10], "%Y-%m-%d").date()
        today = datetime.now().date()
        months = max(1, (today.year - bday.year) * 12 + (today.month - bday.month))
        years, rem = divmod(months, 12)
        if years == 0:
            return (months, f"{rem} 个月")
        if rem == 0:
            return (months, f"{years} 岁")
        return (months, f"{years} 岁 {rem} 个月")
    except ValueError:
        return (12, "约 1 岁")


def init_db() -> None:
    """Create all Phase 1 tables (plus Phase 2 hooks) and populate demo seed data if empty."""
    with db_session() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS pets (
                id TEXT PRIMARY KEY,
                owner_id TEXT NOT NULL DEFAULT 'user_demo',
                name TEXT NOT NULL,
                species TEXT NOT NULL DEFAULT 'cat',
                breed TEXT NOT NULL DEFAULT '金渐层',
                gender TEXT NOT NULL DEFAULT 'female',
                birthday TEXT,
                weight_kg REAL NOT NULL DEFAULT 4.5,
                neutered INTEGER NOT NULL DEFAULT 0,
                avatar_url TEXT NOT NULL DEFAULT '/assets/mascot/cat_peeking.png',
                vaccine_status TEXT NOT NULL DEFAULT '疫苗已齐',
                allergies_json TEXT NOT NULL DEFAULT '[]',
                taboos_json TEXT NOT NULL DEFAULT '[]',
                card_public_fields_json TEXT NOT NULL DEFAULT '[]',
                experience_notes_json TEXT NOT NULL DEFAULT '[]',
                privacy_settings_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS pet_records (
                id TEXT PRIMARY KEY,
                pet_id TEXT NOT NULL,
                category TEXT NOT NULL,
                sub_type TEXT NOT NULL,
                title TEXT NOT NULL DEFAULT '',
                photos_json TEXT NOT NULL DEFAULT '[]',
                note TEXT NOT NULL DEFAULT '',
                amount REAL,
                weight_kg REAL,
                medication_name TEXT,
                occurred_at TEXT NOT NULL,
                visibility TEXT NOT NULL DEFAULT 'private',
                hide_sensitive INTEGER NOT NULL DEFAULT 1,
                source TEXT NOT NULL DEFAULT 'manual',
                linked_product_id TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (pet_id) REFERENCES pets(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS reminders (
                id TEXT PRIMARY KEY,
                pet_id TEXT NOT NULL,
                source_type TEXT NOT NULL DEFAULT 'manual',
                title TEXT NOT NULL,
                type TEXT NOT NULL DEFAULT 'deworming',
                next_trigger_at TEXT NOT NULL,
                repeat_rule TEXT NOT NULL DEFAULT 'monthly',
                repeat_days INTEGER NOT NULL DEFAULT 30,
                advance_minutes INTEGER NOT NULL DEFAULT 30,
                dnd_range TEXT NOT NULL DEFAULT '22:00-08:00',
                timezone TEXT NOT NULL DEFAULT 'Asia/Shanghai',
                status TEXT NOT NULL DEFAULT 'pending',
                skip_reason TEXT,
                notes TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (pet_id) REFERENCES pets(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS ai_triage_logs (
                id TEXT PRIMARY KEY,
                pet_id TEXT NOT NULL,
                pet_snapshot_json TEXT NOT NULL,
                symptoms_json TEXT NOT NULL DEFAULT '[]',
                photo_urls_json TEXT NOT NULL DEFAULT '[]',
                user_desc TEXT NOT NULL DEFAULT '',
                risk_level TEXT NOT NULL,
                result_json TEXT NOT NULL,
                saved_record_id TEXT,
                linked_reminder_id TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (pet_id) REFERENCES pets(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS posts (
                id TEXT PRIMARY KEY,
                author_id TEXT NOT NULL DEFAULT 'user_demo',
                author_name TEXT NOT NULL DEFAULT '团子麻麻',
                author_avatar TEXT NOT NULL DEFAULT '/assets/mascot/cat_peeking.png',
                pet_id TEXT,
                post_type TEXT NOT NULL DEFAULT 'daily',
                title TEXT NOT NULL DEFAULT '',
                content TEXT NOT NULL,
                images_json TEXT NOT NULL DEFAULT '[]',
                city_district TEXT NOT NULL DEFAULT '上海市 · 徐汇区',
                show_location INTEGER NOT NULL DEFAULT 0,
                linked_record_id TEXT,
                linked_product_id TEXT,
                has_medical_tip INTEGER NOT NULL DEFAULT 0,
                audit_status TEXT NOT NULL DEFAULT 'approved',
                likes_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS post_comments (
                id TEXT PRIMARY KEY,
                post_id TEXT NOT NULL,
                author_id TEXT NOT NULL,
                author_name TEXT NOT NULL,
                author_avatar TEXT NOT NULL DEFAULT '/assets/mascot/cat_running.png',
                content TEXT NOT NULL,
                saved_count INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL,
                FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS local_groups (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'city',
                city_district TEXT NOT NULL,
                description TEXT NOT NULL,
                member_count INTEGER NOT NULL DEFAULT 1,
                join_mode TEXT NOT NULL DEFAULT 'open',
                joined INTEGER NOT NULL DEFAULT 0,
                safety_tips TEXT NOT NULL DEFAULT '',
                badge_color TEXT NOT NULL DEFAULT 'mint'
            );

            CREATE TABLE IF NOT EXISTS local_events (
                id TEXT PRIMARY KEY,
                type TEXT NOT NULL DEFAULT 'walk',
                title TEXT NOT NULL,
                description TEXT NOT NULL,
                city_district TEXT NOT NULL,
                venue_hint TEXT NOT NULL DEFAULT '',
                event_time TEXT NOT NULL,
                pet_requirements TEXT NOT NULL DEFAULT '',
                safety_tips TEXT NOT NULL DEFAULT '',
                audit_status TEXT NOT NULL DEFAULT 'approved',
                max_participants INTEGER NOT NULL DEFAULT 30,
                cover_color TEXT NOT NULL DEFAULT 'mint',
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS event_participants (
                id TEXT PRIMARY KEY,
                event_id TEXT NOT NULL,
                user_id TEXT NOT NULL DEFAULT 'user_demo',
                pet_id TEXT NOT NULL,
                checked_in INTEGER NOT NULL DEFAULT 0,
                checkin_photo TEXT,
                checkin_note TEXT,
                checkin_at TEXT,
                reminder_id TEXT,
                record_id TEXT,
                post_id TEXT,
                created_at TEXT NOT NULL,
                UNIQUE(event_id, pet_id),
                FOREIGN KEY (event_id) REFERENCES local_events(id) ON DELETE CASCADE,
                FOREIGN KEY (pet_id) REFERENCES pets(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS discussion_groups (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                breed_tag TEXT NOT NULL DEFAULT '综合品种',
                species TEXT NOT NULL DEFAULT 'cat',
                avatar_url TEXT NOT NULL DEFAULT '/assets/illustrations/scene_discussion_group.jpg',
                description TEXT NOT NULL DEFAULT '',
                creator_name TEXT NOT NULL DEFAULT '毛孩子手账',
                member_count INTEGER NOT NULL DEFAULT 1,
                joined INTEGER NOT NULL DEFAULT 0,
                created_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS discussion_messages (
                id TEXT PRIMARY KEY,
                group_id TEXT NOT NULL,
                author_id TEXT NOT NULL DEFAULT 'user_demo',
                author_name TEXT NOT NULL DEFAULT '团子麻麻',
                author_avatar TEXT NOT NULL DEFAULT '/assets/mascot/cat_peeking.png',
                content TEXT NOT NULL,
                image_url TEXT,
                created_at TEXT NOT NULL,
                FOREIGN KEY (group_id) REFERENCES discussion_groups(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS collar_devices (
                pet_id TEXT PRIMARY KEY,
                collar_sn TEXT NOT NULL,
                device_name TEXT NOT NULL DEFAULT '毛孩子智能项圈 Pro',
                battery_pct INTEGER NOT NULL DEFAULT 88,
                signal_level INTEGER NOT NULL DEFAULT 4,
                online INTEGER NOT NULL DEFAULT 1,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                address TEXT NOT NULL DEFAULT '上海市徐汇区滨江宠物友好草坪',
                fence_enabled INTEGER NOT NULL DEFAULT 1,
                fence_lat REAL NOT NULL,
                fence_lng REAL NOT NULL,
                fence_radius_m INTEGER NOT NULL DEFAULT 300,
                heart_rate_bpm INTEGER NOT NULL DEFAULT 118,
                temperature_c REAL NOT NULL DEFAULT 38.4,
                resp_rate_rpm INTEGER NOT NULL DEFAULT 24,
                steps_today INTEGER NOT NULL DEFAULT 3420,
                sleep_hours REAL NOT NULL DEFAULT 13.6,
                activity_state TEXT NOT NULL DEFAULT '草坪探索中',
                update_interval_sec INTEGER NOT NULL DEFAULT 300,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (pet_id) REFERENCES pets(id) ON DELETE CASCADE
            );

            CREATE TABLE IF NOT EXISTS collar_tracks (
                id TEXT PRIMARY KEY,
                pet_id TEXT NOT NULL,
                lat REAL NOT NULL,
                lng REAL NOT NULL,
                heart_rate_bpm INTEGER,
                temperature_c REAL,
                recorded_at TEXT NOT NULL,
                FOREIGN KEY (pet_id) REFERENCES pets(id) ON DELETE CASCADE
            );
            """
        )

        # Seed demo data only once
        pet_count = conn.execute("SELECT COUNT(*) FROM pets").fetchone()[0]
        if pet_count == 0:
            _seed_demo_data(conn)

        # 确保升级后的老数据库也能自动补齐宠物讨论组初始种子数据
        dg_count = conn.execute("SELECT COUNT(*) FROM discussion_groups").fetchone()[0]
        if dg_count == 0:
            _seed_discussion_groups(conn)

        # 确保智能项圈 GPS 与健康监测默认设备种子存在 + 平滑补齐 update_interval_sec 字段
        collar_cols = {r[1] for r in conn.execute("PRAGMA table_info(collar_devices)").fetchall()}
        if "update_interval_sec" not in collar_cols:
            conn.execute("ALTER TABLE collar_devices ADD COLUMN update_interval_sec INTEGER NOT NULL DEFAULT 300")
        collar_count = conn.execute("SELECT COUNT(*) FROM collar_devices").fetchone()[0]
        if collar_count == 0:
            _seed_collar_devices(conn)


def _seed_demo_data(conn: sqlite3.Connection) -> None:
    now = datetime.now()
    today_str = now.strftime("%Y-%m-%d")
    ts = now.strftime("%Y-%m-%dT%H:%M:%S")

    # 1. Seed 2 Pets (金渐层 团子 & 柯基 豆包)
    pets = [
        (
            "pet_tuanzi",
            "user_demo",
            "团子",
            "cat",
            "金渐层",
            "female",
            "2025-07-01",
            4.8,
            1,
            "/assets/mascot/cat_archive_box.png",
            "疫苗已齐（猫三联+狂犬）",
            json.dumps(["鸡肉冻干轻度敏感"], ensure_ascii=False),
            json.dumps(["百合花", "巧克力", "人类感冒药", "洋葱"], ensure_ascii=False),
            json.dumps(
                ["name", "species", "breed", "gender", "age", "weight_kg", "neutered", "vaccine_status"],
                ensure_ascii=False,
            ),
            json.dumps(
                [
                    {
                        "id": "exp_seed_1",
                        "tag": "换粮经验",
                        "content": "7天渐进换粮法：前2天新粮25%，第3-4天50%，第5-6天75%，可配少量布拉迪酵母稳定肠胃。",
                        "source_author": "猫奴阿橘",
                        "saved_at": (now - timedelta(days=5)).strftime("%Y-%m-%d"),
                    }
                ],
                ensure_ascii=False,
            ),
            json.dumps(
                {
                    "default_record_visibility": "private",
                    "default_hide_sensitive": True,
                    "allow_city_discovery": True,
                    "city_district": "上海市 · 徐汇区",
                },
                ensure_ascii=False,
            ),
            (now - timedelta(days=128)).strftime("%Y-%m-%dT09:00:00"),
            ts,
        ),
        (
            "pet_doubao",
            "user_demo",
            "豆包",
            "dog",
            "威尔士柯基",
            "male",
            "2024-10-15",
            10.2,
            1,
            "/assets/mascot/cat_running.png",
            "疫苗已齐（八联+狂犬）",
            json.dumps(["芒果"], ensure_ascii=False),
            json.dumps(["葡萄", "木糖醇", "巧克力", "熟鸡骨"], ensure_ascii=False),
            json.dumps(
                ["name", "species", "breed", "gender", "age", "weight_kg", "neutered", "vaccine_status"],
                ensure_ascii=False,
            ),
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
            (now - timedelta(days=96)).strftime("%Y-%m-%dT10:00:00"),
            ts,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO pets (
            id, owner_id, name, species, breed, gender, birthday, weight_kg, neutered,
            avatar_url, vaccine_status, allergies_json, taboos_json, card_public_fields_json,
            experience_notes_json, privacy_settings_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        pets,
    )

    # 2. Seed Pet Records (timeline + weight history + health/care/growth/expense)
    records = [
        (
            "rec_01",
            "pet_tuanzi",
            "health",
            "驱虫疫苗",
            "完成体内驱虫，体重4.8kg",
            json.dumps([], ensure_ascii=False),
            "使用海乐妙 1 片，服药后精神食欲均正常，称重 4.8kg。",
            68.0,
            4.8,
            "海乐妙",
            f"{today_str}T10:30:00",
            "private",
            1,
            "reminder",
            "prod_deworm_hailmiao",
            ts,
        ),
        (
            "rec_02",
            "pet_tuanzi",
            "growth",
            "遛弯玩耍",
            "同城公园遛弯打卡",
            json.dumps([], ensure_ascii=False),
            "带团子坐航空包去徐汇滨江晒太阳，认识了两只温柔的金渐层小伙伴。",
            None,
            None,
            None,
            (now - timedelta(days=2)).strftime("%Y-%m-%dT15:20:00"),
            "public",
            1,
            "event",
            None,
            ts,
        ),
        (
            "rec_03",
            "pet_tuanzi",
            "health",
            "体检记录",
            "体检指标全部正常",
            json.dumps([], ensure_ascii=False),
            "年度基础血常规+生化检查全部在参考范围内，医生夸毛发亮泽、牙龈健康。",
            320.0,
            4.75,
            None,
            (now - timedelta(days=5)).strftime("%Y-%m-%dT11:00:00"),
            "private",
            1,
            "manual",
            None,
            ts,
        ),
        (
            "rec_04",
            "pet_tuanzi",
            "health",
            "驱虫疫苗",
            "疫苗接种与饮食备注",
            json.dumps([], ensure_ascii=False),
            "完成猫三联年度加强针，观察30分钟无过敏反应；本周避免洗澡。",
            140.0,
            4.65,
            "妙三多猫三联",
            (now - timedelta(days=9)).strftime("%Y-%m-%dT14:15:00"),
            "private",
            1,
            "manual",
            None,
            ts,
        ),
        (
            "rec_05",
            "pet_tuanzi",
            "care",
            "喂食喝水",
            "记录体重与换粮过渡",
            json.dumps([], ensure_ascii=False),
            "尝试低温烘焙粮，饮水量增加，便便成形度很好。",
            None,
            4.55,
            None,
            (now - timedelta(days=24)).strftime("%Y-%m-%dT19:00:00"),
            "private",
            1,
            "manual",
            "prod_baked_catfood_01",
            ts,
        ),
        (
            "rec_06",
            "pet_tuanzi",
            "expense",
            "养宠消费",
            "囤购低敏猫粮与豆腐砂",
            json.dumps([], ensure_ascii=False),
            "大促囤了 2 袋主粮和 4 包原味豆腐猫砂，预计够吃两个月。",
            268.0,
            4.45,
            None,
            (now - timedelta(days=42)).strftime("%Y-%m-%dT20:10:00"),
            "private",
            1,
            "manual",
            "prod_tofu_litter_02",
            ts,
        ),
        (
            "rec_07",
            "pet_doubao",
            "growth",
            "遛弯玩耍",
            "草坪飞盘撒欢 40 分钟",
            json.dumps([], ensure_ascii=False),
            "豆包今天社交满分，回家喝了一大碗水直接秒睡。",
            None,
            10.2,
            None,
            (now - timedelta(days=1)).strftime("%Y-%m-%dT17:30:00"),
            "public",
            1,
            "manual",
            None,
            ts,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO pet_records (
            id, pet_id, category, sub_type, title, photos_json, note, amount, weight_kg,
            medication_name, occurred_at, visibility, hide_sensitive, source, linked_product_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        records,
    )

    # 3. Seed Reminders (Today 19:00 deworming + Overdue + Upcoming + Dog reminder)
    reminders = [
        (
            "rem_deworm_today",
            "pet_tuanzi",
            "cycle",
            "体内驱虫",
            "deworming",
            f"{today_str}T19:00:00",
            "monthly",
            30,
            30,
            "22:00-08:00",
            "Asia/Shanghai",
            "pending",
            None,
            "建议海乐妙 1 片，喂药后观察 2 小时是否吐毛或软便",
            ts,
            ts,
        ),
        (
            "rem_overdue_ext",
            "pet_tuanzi",
            "cycle",
            "体外驱虫（大宠爱）",
            "deworming",
            (now - timedelta(days=2)).strftime("%Y-%m-%dT20:00:00"),
            "monthly",
            30,
            60,
            "22:00-08:00",
            "Asia/Shanghai",
            "overdue",
            None,
            "滴在后颈舔不到的皮肤处，滴药前后48小时不洗澡",
            ts,
            ts,
        ),
        (
            "rem_groom_next",
            "pet_tuanzi",
            "manual",
            "剪指甲 & 洁耳护理",
            "grooming",
            (now + timedelta(days=3)).strftime("%Y-%m-%dT19:30:00"),
            "weekly",
            14,
            30,
            "22:00-08:00",
            "Asia/Shanghai",
            "pending",
            None,
            "备好小鱼干奖励，先剪前爪",
            ts,
            ts,
        ),
        (
            "rem_doubao_deworm",
            "pet_doubao",
            "cycle",
            "犬心保体内驱虫",
            "deworming",
            f"{today_str}T20:00:00",
            "monthly",
            30,
            30,
            "22:00-08:00",
            "Asia/Shanghai",
            "pending",
            None,
            "牛肉咀嚼块 1 粒，按 10kg 体重剂量",
            ts,
            ts,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO reminders (
            id, pet_id, source_type, title, type, next_trigger_at, repeat_rule, repeat_days,
            advance_minutes, dnd_range, timezone, status, skip_reason, notes, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        reminders,
    )

    # 4. Seed 1 historical AI Triage Log (matches Screen 6 mockup!)
    triage_snapshot = {
        "pet_id": "pet_tuanzi",
        "name": "团子",
        "species": "cat",
        "breed": "金渐层",
        "age_label": "1 岁 5 个月",
        "weight_kg": 4.8,
        "neutered": True,
        "vaccine_status": "疫苗已齐（猫三联+狂犬）",
        "allergies": ["鸡肉冻干轻度敏感"],
        "taboos": ["百合花", "巧克力", "人类感冒药", "洋葱"],
    }
    triage_result = {
        "risk_level": "green",
        "risk_label": "居家观察",
        "headline": "居家观察 · 轻度软便",
        "possible_causes": [
            "近期换粮比例偏快或误食了轻微敏感食材（如鸡肉冻干）",
            "气温变化导致腹部轻度受凉，引发一过性肠胃蠕动加快",
        ],
        "home_care_steps": [
            "采取少食多餐策略，暂停零食与冻干，仅喂熟悉的主粮并保证清洁温水供应",
            "可按体重补充宠物专用益生菌，重点观察接下来 12 小时内的排便成形度与精神食欲",
            "保持猫砂盆清洁并拍照记录便便形态，便于后续复查对比",
        ],
        "red_flags": [
            "出现以下情况立即送医：24小时内水样腹泻超过 3 次、便中带血、频繁呕吐或明显精神萎靡拒食"
        ],
        "suggested_followup_hours": 12,
        "disclaimer": "本建议由 AI 基于公开养宠知识生成，仅供交流参考，不能替代专业执业兽医诊断。",
        "red_line_triggered": False,
        "matched_red_keywords": [],
        "suggested_product_ids": ["prod_pet_probiotic_01"],
    }
    conn.execute(
        """
        INSERT INTO ai_triage_logs (
            id, pet_id, pet_snapshot_json, symptoms_json, photo_urls_json, user_desc,
            risk_level, result_json, saved_record_id, linked_reminder_id, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            "triage_seed_1",
            "pet_tuanzi",
            json.dumps(triage_snapshot, ensure_ascii=False),
            json.dumps(["软便"], ensure_ascii=False),
            json.dumps([], ensure_ascii=False),
            "昨天试了一点新猫粮，今天早上便便有点软，精神和吃饭还不错。",
            "green",
            json.dumps(triage_result, ensure_ascii=False),
            None,
            None,
            f"{today_str}T09:15:00",
        ),
    )

    # 5. Seed Community Posts & Comments
    posts = [
        (
            "post_01",
            "user_demo",
            "团子麻麻",
            "/assets/mascot/cat_peeking.png",
            "pet_tuanzi",
            "daily",
            "本月驱虫打卡完成！乖乖吃药奖励小鱼干",
            "按时完成了体内驱虫打卡，已自动沉淀到团子的成长档案并设好 30 天后下期提醒～（已隐藏价格与病历明细）",
            json.dumps([], ensure_ascii=False),
            "上海市 · 徐汇区",
            1,
            "rec_01",
            None,
            0,
            "approved",
            28,
            f"{today_str}T11:00:00",
        ),
        (
            "post_02",
            "user_momo",
            "布偶家长小茉",
            "/assets/mascot/cat_running.png",
            "pet_tuanzi",
            "qa",
            "换粮期间出现轻度软便，一般多久会好？",
            "已经严格按七天换粮法过渡到第 4 天了，精神特别好能跑酷，就是拉的便便偏软。大家一般会配什么益生菌或调整比例？",
            json.dumps([], ensure_ascii=False),
            "上海市 · 静安区",
            0,
            None,
            None,
            1,
            "approved",
            19,
            (now - timedelta(hours=6)).strftime("%Y-%m-%dT%H:%M:%S"),
        ),
        (
            "post_03",
            "user_review",
            "科学养宠实验室",
            "/assets/mascot/cat_archive_box.png",
            None,
            "review",
            "3款低敏低温烘焙猫粮实测：玻璃胃金渐层回购清单",
            "连续喂养 45 天记录便便成形度、黑下巴情况与适口性，实测单一兔肉蛋白配方对鸡肉敏感猫咪非常友好。",
            json.dumps([], ensure_ascii=False),
            "杭州市 · 西湖区",
            0,
            None,
            "prod_baked_catfood_01",
            0,
            "approved",
            64,
            (now - timedelta(days=1)).strftime("%Y-%m-%dT18:30:00"),
        ),
        (
            "post_04",
            "user_local",
            "徐汇遛宠小分队",
            "/assets/mascot/cat_pillow_rest.png",
            "pet_doubao",
            "help",
            "整理了徐汇滨江 5 家宠物友好咖啡馆 & 饮水补给点",
            "周末带毛孩子晒太阳亲测都提供免费宠物饮水碗和防滑牵引扣，记得全程系好牵引绳、随手清理拾便哦！",
            json.dumps([], ensure_ascii=False),
            "上海市 · 徐汇区",
            1,
            None,
            None,
            0,
            "approved",
            52,
            (now - timedelta(days=2)).strftime("%Y-%m-%dT14:00:00"),
        ),
        (
            "post_05",
            "user_official",
            "绘本宠档小助手",
            "/assets/mascot/cat_peeking.png",
            None,
            "topic",
            "#冬季多喝水挑战# 晒出毛孩子的喝水瞬间赢贴纸",
            "冬天干燥容易泌尿道不适，给猫碗换温水或在主食罐里加一勺温水都很有效！打卡即可解锁成长勋章贴纸。",
            json.dumps([], ensure_ascii=False),
            "全国同城",
            0,
            None,
            None,
            0,
            "approved",
            93,
            (now - timedelta(days=3)).strftime("%Y-%m-%dT10:00:00"),
        ),
    ]
    conn.executemany(
        """
        INSERT INTO posts (
            id, author_id, author_name, author_avatar, pet_id, post_type, title, content,
            images_json, city_district, show_location, linked_record_id, linked_product_id,
            has_medical_tip, audit_status, likes_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        posts,
    )

    comments = [
        (
            "cmt_01",
            "post_02",
            "user_vet_fan",
            "猫奴阿橘",
            "/assets/mascot/cat_peeking.png",
            "换粮软便如果精神食欲正常，先把新粮比例退回到 25% 维持 3 天，停掉所有零食冻干，早晚各半袋布拉迪酵母，一般 24-48 小时就会成形！",
            14,
            (now - timedelta(hours=5)).strftime("%Y-%m-%dT%H:%M:%S"),
        ),
        (
            "cmt_02",
            "post_02",
            "user_dudu",
            "嘟嘟爸",
            "/assets/mascot/cat_running.png",
            "另外注意观察有没有着凉，冬天晚上猫窝可以垫一条抓绒小毯子，水换成常温白开水～",
            8,
            (now - timedelta(hours=3)).strftime("%Y-%m-%dT%H:%M:%S"),
        ),
        (
            "cmt_03",
            "post_03",
            "user_kiki",
            "Kiki铲屎官",
            "/assets/mascot/cat_pillow_rest.png",
            "避雷经验：鸡肉过敏的猫咪买冻干一定要看配料表第二位，很多写着三文鱼冻干但其实鸡胸肉占比超过 50%！",
            21,
            (now - timedelta(hours=18)).strftime("%Y-%m-%dT%H:%M:%S"),
        ),
    ]
    conn.executemany(
        """
        INSERT INTO post_comments (
            id, post_id, author_id, author_name, author_avatar, content, saved_count, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        comments,
    )

    # 6. Seed Local Groups & Events
    groups = [
        (
            "grp_xuhui_cat",
            "徐汇金渐层家长互助群",
            "breed",
            "上海市 · 徐汇区",
            "同区金渐层/英短铲屎官交流换粮、体检医院口碑与团购寄养互助。",
            186,
            "open",
            1,
            "群内禁止未经核实的私下转账与活体交易，就医建议请以执业兽医为准。",
            "yellow",
        ),
        (
            "grp_binjiang_walk",
            "徐汇滨江周末遛宠圈",
            "city",
            "上海市 · 徐汇区",
            "每周六日组织宠物友好草坪遛弯、摄影打卡与文明养宠公益活动。",
            342,
            "open",
            0,
            "线下聚会仅展示城市/区县，请全程使用牵引绳并随身携带拾便袋与饮水。",
            "mint",
        ),
        (
            "grp_friendly_cafe",
            "魔都宠物友好咖啡地图",
            "friendly_place",
            "上海市 · 静安区",
            "实时更新允许宠物入内的咖啡馆、公园与免预约友好餐厅清单。",
            519,
            "open",
            0,
            "入店前请确认疫苗齐备并照顾好毛孩子情绪，避免影响其他顾客。",
            "pink",
        ),
    ]
    conn.executemany(
        """
        INSERT INTO local_groups (
            id, name, category, city_district, description, member_count, join_mode, joined, safety_tips, badge_color
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        groups,
    )

    events = [
        (
            "evt_binjiang_picnic",
            "walk",
            "周末滨江草坪毛孩子阳光聚会",
            "面向同城猫猫狗狗的轻松草坪社交与摄影打卡活动，现场提供免费饮水站与手绘宠物贴纸纪念品。",
            "上海市 · 徐汇区",
            "滨江宠物友好草坪区（报名成功后群内发具体集合点）",
            (now + timedelta(days=2)).replace(hour=14, minute=30, second=0, microsecond=0).strftime("%Y-%m-%dT%H:%M:%S"),
            "已完成核心免疫（猫三联/犬多联+狂犬），无传染性皮肤病，非发情期。",
            "请全程佩戴合身胸背带/牵引绳或使用透气太空包；备好拾便袋、饮水碗；若宠物紧张请及时移至安静休息区。",
            "approved",
            25,
            "mint",
            ts,
        ),
        (
            "evt_first_aid",
            "workshop",
            "居家急救与冬季保暖养宠小课堂",
            "邀请执业兽医分享常见误食应急识别、基础外伤处理与猫狗冬季饮水技巧，可带毛孩子参与互动。",
            "上海市 · 静安区",
            "静安宠物友好社区活动室（仅展示区县，报名后推送门牌）",
            (now + timedelta(days=5)).replace(hour=15, minute=0, second=0, microsecond=0).strftime("%Y-%m-%dT%H:%M:%S"),
            "性格温和、能适应室内环境的宠物均可随行，建议携带疫苗本电子档案卡。",
            "本活动为科普交流性质，如宠物已有急性病症请直接前往专业宠物医院就诊。",
            "approved",
            30,
            "lavender",
            ts,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO local_events (
            id, type, title, description, city_district, venue_hint, event_time,
            pet_requirements, safety_tips, audit_status, max_participants, cover_color, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        events,
    )


def _seed_discussion_groups(conn: sqlite3.Connection) -> None:
    now = datetime.now()
    ts = now.strftime("%Y-%m-%dT%H:%M:%S")
    groups = [
        (
            "dg_golden_shaded",
            "金渐层讨论组",
            "金渐层",
            "cat",
            "/assets/mascot/cat_face_happy.png",
            "金渐层 / 英短铲屎官专属讨论组：交流玻璃胃换粮、爆毛护理、黑下巴清洁与体检经验。",
            "团子麻麻",
            328,
            1,
            (now - timedelta(days=30)).strftime("%Y-%m-%dT10:00:00"),
        ),
        (
            "dg_border_collie",
            "边牧讨论组",
            "边牧",
            "dog",
            "/assets/icons/daily_walk.png",
            "高智商边牧家长聚集地：分享飞盘放电攻略、日常训犬技巧、关节养护与同城遛狗搭子。",
            "麦芽边牧爸",
            256,
            0,
            (now - timedelta(days=25)).strftime("%Y-%m-%dT11:00:00"),
        ),
        (
            "dg_pomeranian",
            "博美讨论组",
            "博美",
            "dog",
            "/assets/mascot/cat_running.png",
            "小狐狸博美家长交流组：重点分享泪痕改善、蓬松毛发打理、髌骨保护与小型犬主粮测评。",
            "雪球妈咪",
            194,
            0,
            (now - timedelta(days=20)).strftime("%Y-%m-%dT12:00:00"),
        ),
        (
            "dg_ragdoll",
            "布偶猫讨论组",
            "布偶猫",
            "cat",
            "/assets/mascot/cat_pillow_rest.png",
            "仙女布偶家长经验群：长毛梳毛防打结、软便调理、肠胃益生菌与洗澡烘干攻略。",
            "小茉家长",
            215,
            0,
            (now - timedelta(days=15)).strftime("%Y-%m-%dT14:00:00"),
        ),
        (
            "dg_corgi",
            "柯基讨论组",
            "柯基",
            "dog",
            "/assets/icons/daily_feed.png",
            "短腿小柯基家长讨论组：体重控制防腰椎压力、换毛季除毛神器与每日遛弯打卡。",
            "豆包爸爸",
            289,
            0,
            (now - timedelta(days=10)).strftime("%Y-%m-%dT15:00:00"),
        ),
    ]
    conn.executemany(
        """
        INSERT INTO discussion_groups (
            id, name, breed_tag, species, avatar_url, description, creator_name, member_count, joined, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        groups,
    )

    messages = [
        (
            "dmsg_01",
            "dg_golden_shaded",
            "user_momo",
            "金渐层大橘妈",
            "/assets/mascot/cat_face_calm.png",
            "分享一个小技巧：金渐层换季容易有轻微黑下巴，换陶瓷高脚碗 + 温盐水湿敷一周改善超明显！",
            None,
            (now - timedelta(hours=5)).strftime("%Y-%m-%dT%H:%M:%S"),
        ),
        (
            "dmsg_02",
            "dg_golden_shaded",
            "user_demo",
            "团子麻麻",
            "/assets/mascot/cat_peeking.png",
            "太实用啦！我们家团子刚做完月度体内驱虫，顺便把黑下巴护理心得收藏进档案备注～",
            None,
            (now - timedelta(hours=2)).strftime("%Y-%m-%dT%H:%M:%S"),
        ),
        (
            "dmsg_03",
            "dg_border_collie",
            "user_bc1",
            "麦芽边牧爸",
            "/assets/icons/daily_walk.png",
            "边牧每天光散步不够消耗精力，配合 15 分钟嗅闻垫 + 接飞盘，回家立马安静睡觉！",
            None,
            (now - timedelta(hours=8)).strftime("%Y-%m-%dT%H:%M:%S"),
        ),
        (
            "dmsg_04",
            "dg_pomeranian",
            "user_pom1",
            "雪球妈咪",
            "/assets/mascot/cat_running.png",
            "博美一定要注意少让它从高沙发直接往下跳，客厅铺防滑垫能很好保护髌骨哦。",
            None,
            (now - timedelta(hours=6)).strftime("%Y-%m-%dT%H:%M:%S"),
        ),
        (
            "dmsg_05",
            "dg_ragdoll",
            "user_rag1",
            "小茉家长",
            "/assets/mascot/cat_pillow_rest.png",
            "布偶换毛季每天用排梳顺毛 5 分钟，配合化毛膏基本不会吐毛球～",
            None,
            (now - timedelta(hours=4)).strftime("%Y-%m-%dT%H:%M:%S"),
        ),
        (
            "dmsg_06",
            "dg_corgi",
            "user_cg1",
            "豆包爸爸",
            "/assets/icons/daily_feed.png",
            "柯基控制体重太关键了，我们现在每两周在成长档案里记录一次体重曲线，稳定在 10.2kg！",
            None,
            ts,
        ),
    ]
    conn.executemany(
        """
        INSERT INTO discussion_messages (
            id, group_id, author_id, author_name, author_avatar, content, image_url, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        messages,
    )


def _seed_collar_devices(conn: sqlite3.Connection) -> None:
    """为默认示例宠物预置智能项圈 GPS 轨迹与健康监测体征数据（GCJ-02 坐标系，适配腾讯地图）。"""
    now = datetime.now()
    ts = now.strftime("%Y-%m-%dT%H:%M:%S")
    existing_pets = {r["id"] for r in conn.execute("SELECT id FROM pets").fetchall()}

    # 主人默认演示基准点：上海徐汇滨江 (31.181800, 121.457800)
    # 团子在东北方向约 132 米，豆包在西北方向约 215 米
    devices = []
    tracks = []

    if "pet_tuanzi" in existing_pets:
        devices.append(
            (
                "pet_tuanzi",
                "MC-GPS-2026-8801",
                "毛孩子智能项圈 Pro · 奶酪黄",
                88,
                4,
                1,
                31.182680,
                121.458760,
                "上海市徐汇区龙腾大道滨江宠物草坪东侧",
                1,
                31.181800,
                121.457800,
                300,
                122,
                38.4,
                24,
                3480,
                13.5,
                "草坪散步探索中",
                ts,
            )
        )
        tuanzi_pts = [
            (31.181920, 121.457920, 114, 38.3, 25),
            (31.182110, 121.458140, 118, 38.3, 18),
            (31.182340, 121.458360, 125, 38.4, 12),
            (31.182510, 121.458590, 124, 38.4, 6),
            (31.182680, 121.458760, 122, 38.4, 1),
        ]
        for idx, (lat, lng, hr, temp, mins_ago) in enumerate(tuanzi_pts, start=1):
            tracks.append(
                (
                    f"trk_tuanzi_{idx}",
                    "pet_tuanzi",
                    lat,
                    lng,
                    hr,
                    temp,
                    (now - timedelta(minutes=mins_ago)).strftime("%Y-%m-%dT%H:%M:%S"),
                )
            )

    if "pet_doubao" in existing_pets:
        devices.append(
            (
                "pet_doubao",
                "MC-GPS-2026-8802",
                "毛孩子智能项圈 Pro · 薄荷绿",
                76,
                4,
                1,
                31.183320,
                121.456420,
                "上海市徐汇区滨江绿地飞盘草坪西侧",
                1,
                31.181800,
                121.457800,
                350,
                96,
                38.6,
                22,
                6820,
                11.2,
                "奔跑玩耍中",
                ts,
            )
        )
        doubao_pts = [
            (31.182050, 121.457500, 88, 38.5, 22),
            (31.182480, 121.457120, 94, 38.5, 14),
            (31.182960, 121.456750, 102, 38.6, 7),
            (31.183320, 121.456420, 96, 38.6, 1),
        ]
        for idx, (lat, lng, hr, temp, mins_ago) in enumerate(doubao_pts, start=1):
            tracks.append(
                (
                    f"trk_doubao_{idx}",
                    "pet_doubao",
                    lat,
                    lng,
                    hr,
                    temp,
                    (now - timedelta(minutes=mins_ago)).strftime("%Y-%m-%dT%H:%M:%S"),
                )
            )

    if devices:
        conn.executemany(
            """
            INSERT OR IGNORE INTO collar_devices (
                pet_id, collar_sn, device_name, battery_pct, signal_level, online,
                lat, lng, address, fence_enabled, fence_lat, fence_lng, fence_radius_m,
                heart_rate_bpm, temperature_c, resp_rate_rpm, steps_today, sleep_hours,
                activity_state, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            devices,
        )
    if tracks:
        conn.executemany(
            """
            INSERT OR IGNORE INTO collar_tracks (
                id, pet_id, lat, lng, heart_rate_bpm, temperature_c, recorded_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            tracks,
        )


def row_to_pet(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    age_months, age_label = compute_age_label(d.get("birthday"))
    return {
        "id": d["id"],
        "owner_id": d["owner_id"],
        "name": d["name"],
        "species": d["species"],
        "breed": d["breed"],
        "gender": d["gender"],
        "birthday": d["birthday"],
        "age_months": age_months,
        "age_label": age_label,
        "weight_kg": d["weight_kg"],
        "neutered": bool(d["neutered"]),
        "avatar_url": d["avatar_url"],
        "vaccine_status": d["vaccine_status"],
        "allergies": json.loads(d["allergies_json"] or "[]"),
        "taboos": json.loads(d["taboos_json"] or "[]"),
        "card_public_fields": json.loads(d["card_public_fields_json"] or "[]"),
        "experience_notes": json.loads(d["experience_notes_json"] or "[]"),
        "privacy_settings": json.loads(d["privacy_settings_json"] or "{}"),
        "created_at": d["created_at"],
        "updated_at": d["updated_at"],
    }


def row_to_record(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    return {
        "id": d["id"],
        "pet_id": d["pet_id"],
        "category": d["category"],
        "sub_type": d["sub_type"],
        "title": d["title"] or d["sub_type"],
        "photos": json.loads(d["photos_json"] or "[]"),
        "note": d["note"],
        "amount": d["amount"],
        "weight_kg": d["weight_kg"],
        "medication_name": d["medication_name"],
        "occurred_at": d["occurred_at"],
        "visibility": d["visibility"],
        "hide_sensitive": bool(d["hide_sensitive"]),
        "source": d["source"],
        "linked_product_id": d["linked_product_id"],
        "created_at": d["created_at"],
    }


def row_to_reminder(row: sqlite3.Row) -> dict[str, Any]:
    d = dict(row)
    return {
        "id": d["id"],
        "pet_id": d["pet_id"],
        "source_type": d["source_type"],
        "title": d["title"],
        "type": d["type"],
        "next_trigger_at": d["next_trigger_at"],
        "repeat_rule": d["repeat_rule"],
        "repeat_days": d["repeat_days"],
        "advance_minutes": d["advance_minutes"],
        "dnd_range": d["dnd_range"],
        "timezone": d["timezone"],
        "status": d["status"],
        "skip_reason": d["skip_reason"],
        "notes": d["notes"],
        "created_at": d["created_at"],
        "updated_at": d["updated_at"],
    }
