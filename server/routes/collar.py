"""Smart Pet Collar GPS Tracking & Health Monitoring routes (with Tencent Map WebService API)."""
from __future__ import annotations

import math
import os
import random
from datetime import datetime, timedelta
from typing import Any

import httpx
from fastapi import APIRouter, HTTPException, Query

from server.database import db_session, new_id, now_iso, row_to_pet, row_to_record
from server.models import CollarFenceUpdate, CollarSettingsUpdate, CollarSimulateRequest, CollarTelemetryPush

router = APIRouter(prefix="/api/collar", tags=["collar"])

INTERVAL_META = {
    60: {"label": "1min", "mode": "高频实时追踪", "battery_days": 2},
    300: {"label": "5min", "mode": "平衡推荐", "battery_days": 5},
    600: {"label": "10min", "mode": "日常省电", "battery_days": 7},
    1800: {"label": "30min", "mode": "长效守护", "battery_days": 12},
    3600: {"label": "1h", "mode": "超长待机", "battery_days": 18},
}

DEFAULT_OWNER_LAT = 31.181800
DEFAULT_OWNER_LNG = 121.457800

TENCENT_MAP_REGEO_URL = "https://apis.map.qq.com/ws/geocoder/v1/"
TENCENT_MAP_DISTANCE_URL = "https://apis.map.qq.com/ws/distance/v1/matrix"


def get_tencent_map_key() -> str:
    return (os.environ.get("TENCENT_MAP_KEY") or "").strip()


def haversine_distance_m(lat1: float, lng1: float, lat2: float, lng2: float) -> int:
    """精确计算两点间地球球面直线距离（单位：米）。"""
    r = 6371000.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return int(round(2 * r * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))))


def format_distance_label(distance_m: int) -> str:
    if distance_m < 1000:
        return f"{distance_m} 米"
    return f"{distance_m / 1000:.2f} 公里"


def _tencent_reverse_geocode(lat: float, lng: float) -> str | None:
    """调用腾讯位置服务逆地址解析 API（需配置环境变量 TENCENT_MAP_KEY）。"""
    key = get_tencent_map_key()
    if not key:
        return None
    try:
        resp = httpx.get(
            TENCENT_MAP_REGEO_URL,
            params={"location": f"{lat:.6f},{lng:.6f}", "key": key, "get_poi": 1},
            timeout=3.5,
        )
        resp.raise_for_status()
        data = resp.json()
        if data.get("status") == 0 and data.get("result"):
            res = data["result"]
            formatted = res.get("formatted_addresses") or {}
            return formatted.get("recommend") or res.get("address")
    except Exception:
        return None
    return None


def _tencent_walking_distance(
    from_lat: float, from_lng: float, to_lat: float, to_lng: float
) -> tuple[int, int] | None:
    """调用腾讯地图距离矩阵 API 获取实时步行距离（米）与预计步行时长（分钟）。"""
    key = get_tencent_map_key()
    if not key:
        return None
    try:
        resp = httpx.get(
            TENCENT_MAP_DISTANCE_URL,
            params={
                "mode": "walking",
                "from": f"{from_lat:.6f},{from_lng:.6f}",
                "to": f"{to_lat:.6f},{to_lng:.6f}",
                "key": key,
            },
            timeout=3.5,
        )
        resp.raise_for_status()
        data = resp.json()
        if data.get("status") == 0:
            rows = (data.get("result") or {}).get("rows") or []
            if rows and rows[0].get("elements"):
                el = rows[0]["elements"][0]
                dist = int(el.get("distance", 0))
                dur_min = max(1, int(round(el.get("duration", 60) / 60)))
                return (dist, dur_min)
    except Exception:
        return None
    return None


def _ensure_collar_for_pet(conn, pet: dict[str, Any]) -> dict[str, Any]:
    """若为新建宠物，自动初始化一台绑定中的演示智能项圈，开箱即用。"""
    row = conn.execute("SELECT * FROM collar_devices WHERE pet_id = ?", (pet["id"],)).fetchone()
    if row:
        return dict(row)

    ts = now_iso()
    is_dog = pet["species"] == "dog"
    lat = DEFAULT_OWNER_LAT + (0.00095 if is_dog else 0.00082)
    lng = DEFAULT_OWNER_LNG + (-0.00088 if is_dog else 0.00092)
    hr = 95 if is_dog else 120
    conn.execute(
        """
        INSERT INTO collar_devices (
            pet_id, collar_sn, device_name, battery_pct, signal_level, online,
            lat, lng, address, fence_enabled, fence_lat, fence_lng, fence_radius_m,
            heart_rate_bpm, temperature_c, resp_rate_rpm, steps_today, sleep_hours,
            activity_state, updated_at
        ) VALUES (?, ?, ?, 92, 4, 1, ?, ?, ?, 1, ?, ?, 300, ?, 38.4, 23, 2150, 12.8, '安全区休息中', ?)
        """,
        (
            pet["id"],
            f"MC-GPS-{pet['id'][-4:].upper()}",
            "毛孩子智能项圈 Pro",
            lat,
            lng,
            "上海市徐汇区滨江宠物友好草坪附近",
            DEFAULT_OWNER_LAT,
            DEFAULT_OWNER_LNG,
            hr,
            ts,
        ),
    )
    conn.execute(
        """
        INSERT INTO collar_tracks (id, pet_id, lat, lng, heart_rate_bpm, temperature_c, recorded_at)
        VALUES (?, ?, ?, ?, ?, 38.4, ?)
        """,
        (new_id("trk"), pet["id"], lat, lng, hr, ts),
    )
    return dict(conn.execute("SELECT * FROM collar_devices WHERE pet_id = ?", (pet["id"],)).fetchone())


def _evaluate_health_vitals(pet: dict[str, Any], dev: dict[str, Any]) -> tuple[str, list[str]]:
    alerts: list[str] = []
    species = pet.get("species", "cat")
    hr = int(dev["heart_rate_bpm"])
    temp = float(dev["temperature_c"])
    resp = int(dev["resp_rate_rpm"])

    if temp > 39.3:
        alerts.append(f"体温偏高（{temp:.1f}°C），建议安静观察并复测")
    elif temp < 37.6:
        alerts.append(f"体温偏低（{temp:.1f}°C），注意保暖")

    hr_high = 180 if species == "cat" else 150
    hr_low = 90 if species == "cat" else 55
    if hr > hr_high:
        alerts.append(f"心率偏快（{hr} bpm），可能刚剧烈奔跑或紧张")
    elif hr < hr_low:
        alerts.append(f"心率偏慢（{hr} bpm），请结合精神状态观察")

    if resp > 35:
        alerts.append(f"静息呼吸偏快（{resp} 次/分），持续异常请咨询兽医")

    if dev["battery_pct"] <= 15:
        alerts.append(f"项圈电量偏低（{dev['battery_pct']}%），请及时充电")

    status = "attention" if alerts else "normal"
    return status, alerts


def _build_collar_payload(
    conn, pet: dict[str, Any], dev: dict[str, Any], owner_lat: float | None, owner_lng: float | None
) -> dict[str, Any]:
    o_lat = owner_lat if owner_lat is not None else float(dev["fence_lat"])
    o_lng = owner_lng if owner_lng is not None else float(dev["fence_lng"])

    straight_m = haversine_distance_m(o_lat, o_lng, float(dev["lat"]), float(dev["lng"]))
    distance_source = "haversine"
    walk_minutes = max(1, int(round(straight_m / 72.0)))

    # 若配置了腾讯地图 Key 且距离在 20km 以内，优先用腾讯地图步行距离矩阵获取精准米数
    if get_tencent_map_key() and straight_m <= 20000:
        tm_walk = _tencent_walking_distance(o_lat, o_lng, float(dev["lat"]), float(dev["lng"]))
        if tm_walk is not None:
            straight_m, walk_minutes = tm_walk
            distance_source = "tencent_map_walking"

    fence_dist_m = haversine_distance_m(
        float(dev["fence_lat"]), float(dev["fence_lng"]), float(dev["lat"]), float(dev["lng"])
    )
    is_outside_fence = bool(dev["fence_enabled"]) and fence_dist_m > int(dev["fence_radius_m"])

    health_status, health_alerts = _evaluate_health_vitals(pet, dev)
    if is_outside_fence:
        health_status = "alert"
        health_alerts.insert(0, f"电子围栏提醒：「{pet['name']}」已超出安全区（距围栏中心 {fence_dist_m} 米）")

    track_rows = conn.execute(
        """
        SELECT lat, lng, heart_rate_bpm, temperature_c, recorded_at
        FROM collar_tracks
        WHERE pet_id = ?
        ORDER BY recorded_at DESC
        LIMIT 12
        """,
        (pet["id"],),
    ).fetchall()
    track = [dict(r) for r in reversed(track_rows)]

    interval_sec = int(dev.get("update_interval_sec") or 300)
    iv_meta = INTERVAL_META.get(interval_sec, INTERVAL_META[300])
    next_upd_dt = datetime.now() + timedelta(seconds=interval_sec)

    return {
        "pet_id": pet["id"],
        "pet_name": pet["name"],
        "pet_breed": pet["breed"],
        "pet_species": pet["species"],
        "pet_avatar": pet["avatar_url"],
        "device": {
            "collar_sn": dev["collar_sn"],
            "device_name": dev["device_name"],
            "battery_pct": dev["battery_pct"],
            "signal_level": dev["signal_level"],
            "online": bool(dev["online"]),
            "activity_state": dev["activity_state"],
            "update_interval_sec": interval_sec,
            "update_interval_label": iv_meta["label"],
            "update_interval_mode": iv_meta["mode"],
            "estimated_battery_days": iv_meta["battery_days"],
            "next_update_at": next_upd_dt.strftime("%Y-%m-%dT%H:%M:%S"),
            "updated_at": dev["updated_at"],
        },
        "location": {
            "lat": float(dev["lat"]),
            "lng": float(dev["lng"]),
            "address": dev["address"],
            "coord_type": "gcj02",
        },
        "owner_location": {
            "lat": float(o_lat),
            "lng": float(o_lng),
        },
        "distance_m": straight_m,
        "distance_label": format_distance_label(straight_m),
        "walk_minutes": walk_minutes,
        "distance_source": distance_source,
        "fence": {
            "enabled": bool(dev["fence_enabled"]),
            "lat": float(dev["fence_lat"]),
            "lng": float(dev["fence_lng"]),
            "radius_m": int(dev["fence_radius_m"]),
            "distance_to_center_m": fence_dist_m,
            "is_outside": is_outside_fence,
        },
        "vitals": {
            "heart_rate_bpm": int(dev["heart_rate_bpm"]),
            "heart_rate_range": "110-160" if pet["species"] == "cat" else "70-120",
            "temperature_c": round(float(dev["temperature_c"]), 1),
            "temperature_range": "38.0-39.2",
            "resp_rate_rpm": int(dev["resp_rate_rpm"]),
            "resp_rate_range": "15-30",
            "steps_today": int(dev["steps_today"]),
            "sleep_hours": round(float(dev["sleep_hours"]), 1),
        },
        "health_status": health_status,
        "health_alerts": health_alerts,
        "track": track,
        "map_provider": "tencent_map",
        "tencent_map_configured": bool(get_tencent_map_key()),
    }


@router.get("/tencent-map/regeo")
def tencent_map_regeo(
    lat: float = Query(..., ge=-90.0, le=90.0),
    lng: float = Query(..., ge=-180.0, le=180.0),
):
    """腾讯地图逆地址解析代理接口（避免在前端暴露 Key，未配 Key 时优雅降级）。"""
    addr = _tencent_reverse_geocode(lat, lng)
    return {
        "lat": lat,
        "lng": lng,
        "address": addr or f"北纬 {lat:.4f}°, 东经 {lng:.4f}°（配置 TENCENT_MAP_KEY 后显示精准街道）",
        "provider": "tencent_map" if addr else "fallback",
        "tencent_map_configured": bool(get_tencent_map_key()),
    }


@router.get("/tencent-map/distance")
def tencent_map_distance(
    from_lat: float = Query(..., ge=-90.0, le=90.0),
    from_lng: float = Query(..., ge=-180.0, le=180.0),
    to_lat: float = Query(..., ge=-90.0, le=90.0),
    to_lng: float = Query(..., ge=-180.0, le=180.0),
):
    """腾讯地图实时步行距离测算接口（未配 Key 时自动使用 Haversine 球面距离公式兜底）。"""
    tm = _tencent_walking_distance(from_lat, from_lng, to_lat, to_lng)
    if tm is not None:
        dist_m, walk_min = tm
        source = "tencent_map_walking"
    else:
        dist_m = haversine_distance_m(from_lat, from_lng, to_lat, to_lng)
        walk_min = max(1, int(round(dist_m / 72.0)))
        source = "haversine"
    return {
        "distance_m": dist_m,
        "distance_label": format_distance_label(dist_m),
        "walk_minutes": walk_min,
        "source": source,
        "tencent_map_configured": bool(get_tencent_map_key()),
    }


@router.get("/{pet_id}/status")
def get_collar_status(
    pet_id: str,
    owner_lat: float | None = Query(default=None, ge=-90.0, le=90.0),
    owner_lng: float | None = Query(default=None, ge=-180.0, le=180.0),
):
    with db_session() as conn:
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(pet_row)
        dev = _ensure_collar_for_pet(conn, pet)
        return _build_collar_payload(conn, pet, dev, owner_lat, owner_lng)


@router.post("/{pet_id}/telemetry")
def push_collar_telemetry(pet_id: str, payload: CollarTelemetryPush):
    """硬件项圈实时上报接口：接收项圈 GPS 经纬度与心率/体温/呼吸/步数传感器数据。"""
    ts = now_iso()
    with db_session() as conn:
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(pet_row)
        dev = _ensure_collar_for_pet(conn, pet)

        address = payload.address
        if not address:
            address = _tencent_reverse_geocode(payload.lat, payload.lng) or dev["address"]

        battery = payload.battery_pct if payload.battery_pct is not None else dev["battery_pct"]
        signal = payload.signal_level if payload.signal_level is not None else dev["signal_level"]
        hr = payload.heart_rate_bpm if payload.heart_rate_bpm is not None else dev["heart_rate_bpm"]
        temp = payload.temperature_c if payload.temperature_c is not None else dev["temperature_c"]
        resp = payload.resp_rate_rpm if payload.resp_rate_rpm is not None else dev["resp_rate_rpm"]
        steps = payload.steps_today if payload.steps_today is not None else dev["steps_today"]
        sleep_h = payload.sleep_hours if payload.sleep_hours is not None else dev["sleep_hours"]
        act = payload.activity_state or dev["activity_state"]

        conn.execute(
            """
            UPDATE collar_devices SET
                lat = ?, lng = ?, address = ?, battery_pct = ?, signal_level = ?, online = 1,
                heart_rate_bpm = ?, temperature_c = ?, resp_rate_rpm = ?, steps_today = ?,
                sleep_hours = ?, activity_state = ?, updated_at = ?
            WHERE pet_id = ?
            """,
            (
                payload.lat,
                payload.lng,
                address,
                battery,
                signal,
                hr,
                temp,
                resp,
                steps,
                sleep_h,
                act,
                ts,
                pet_id,
            ),
        )
        conn.execute(
            """
            INSERT INTO collar_tracks (id, pet_id, lat, lng, heart_rate_bpm, temperature_c, recorded_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (new_id("trk"), pet_id, payload.lat, payload.lng, hr, temp, ts),
        )
        updated = dict(conn.execute("SELECT * FROM collar_devices WHERE pet_id = ?", (pet_id,)).fetchone())
        return _build_collar_payload(conn, pet, updated, None, None)


@router.post("/{pet_id}/simulate-move")
def simulate_collar_move(pet_id: str, payload: CollarSimulateRequest):
    """
    模拟智能项圈实时上报移动与体征变化（便于未接入实体硬件时现场验收）：
    - walk: 在当前位置小幅移动 25-65 米
    - nearby: 将项圈锚定到主人当前位置附近约 85-160 米（真机测试时立刻在自己身边看到宠物！）
    - escape: 模拟跑出电子围栏（距中心约 420 米），触发越界告警
    - return: 回到主人身边（约 35 米安全区内）
    """
    ts = now_iso()
    with db_session() as conn:
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(pet_row)
        dev = _ensure_collar_for_pet(conn, pet)

        o_lat = payload.owner_lat if payload.owner_lat is not None else float(dev["fence_lat"])
        o_lng = payload.owner_lng if payload.owner_lng is not None else float(dev["fence_lng"])
        fence_lat = float(dev["fence_lat"])
        fence_lng = float(dev["fence_lng"])

        if payload.mode == "nearby":
            angle = random.uniform(0, 2 * math.pi)
            dist_deg = random.uniform(0.0008, 0.0014)  # ~90-155m
            new_lat = o_lat + math.sin(angle) * dist_deg
            new_lng = o_lng + math.cos(angle) * dist_deg * 1.15
            fence_lat, fence_lng = o_lat, o_lng
            act = "在你附近散步探索"
            addr = _tencent_reverse_geocode(new_lat, new_lng) or "距你附近百米草坪活动区"
        elif payload.mode == "escape":
            new_lat = fence_lat + 0.0038
            new_lng = fence_lng + 0.0022
            act = "快速奔跑中（偏离安全区）"
            addr = _tencent_reverse_geocode(new_lat, new_lng) or "已偏离安全围栏 · 滨江步道外段"
        elif payload.mode == "return":
            new_lat = o_lat + 0.00025
            new_lng = o_lng + 0.00022
            act = "已回到主人身边"
            addr = _tencent_reverse_geocode(new_lat, new_lng) or "主人身边安全活动区"
        else:
            # walk
            new_lat = float(dev["lat"]) + random.uniform(-0.00038, 0.00042)
            new_lng = float(dev["lng"]) + random.uniform(-0.00042, 0.00045)
            act = random.choice(["草坪散步探索中", "闻嗅花草中", "小跑撒欢中", "树荫歇脚中"])
            addr = _tencent_reverse_geocode(new_lat, new_lng) or dev["address"]

        is_cat = pet["species"] == "cat"
        new_hr = max(85 if is_cat else 65, min(168 if is_cat else 138, int(dev["heart_rate_bpm"]) + random.randint(-5, 7)))
        new_temp = round(max(38.0, min(39.0, float(dev["temperature_c"]) + random.uniform(-0.1, 0.1))), 1)
        new_resp = max(18, min(30, int(dev["resp_rate_rpm"]) + random.randint(-2, 2)))
        new_steps = int(dev["steps_today"]) + random.randint(45, 160)

        conn.execute(
            """
            UPDATE collar_devices SET
                lat = ?, lng = ?, address = ?, fence_lat = ?, fence_lng = ?,
                heart_rate_bpm = ?, temperature_c = ?, resp_rate_rpm = ?,
                steps_today = ?, activity_state = ?, updated_at = ?
            WHERE pet_id = ?
            """,
            (
                round(new_lat, 6),
                round(new_lng, 6),
                addr,
                round(fence_lat, 6),
                round(fence_lng, 6),
                new_hr,
                new_temp,
                new_resp,
                new_steps,
                act,
                ts,
                pet_id,
            ),
        )
        conn.execute(
            """
            INSERT INTO collar_tracks (id, pet_id, lat, lng, heart_rate_bpm, temperature_c, recorded_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (new_id("trk"), pet_id, round(new_lat, 6), round(new_lng, 6), new_hr, new_temp, ts),
        )
        updated = dict(conn.execute("SELECT * FROM collar_devices WHERE pet_id = ?", (pet_id,)).fetchone())
        return _build_collar_payload(conn, pet, updated, o_lat, o_lng)


@router.patch("/{pet_id}/fence")
def update_collar_fence(pet_id: str, payload: CollarFenceUpdate):
    ts = now_iso()
    with db_session() as conn:
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(pet_row)
        dev = _ensure_collar_for_pet(conn, pet)

        enabled = int(payload.fence_enabled) if payload.fence_enabled is not None else dev["fence_enabled"]
        f_lat = payload.fence_lat if payload.fence_lat is not None else dev["fence_lat"]
        f_lng = payload.fence_lng if payload.fence_lng is not None else dev["fence_lng"]
        f_rad = payload.fence_radius_m if payload.fence_radius_m is not None else dev["fence_radius_m"]

        conn.execute(
            """
            UPDATE collar_devices
            SET fence_enabled = ?, fence_lat = ?, fence_lng = ?, fence_radius_m = ?, updated_at = ?
            WHERE pet_id = ?
            """,
            (enabled, f_lat, f_lng, f_rad, ts, pet_id),
        )
        updated = dict(conn.execute("SELECT * FROM collar_devices WHERE pet_id = ?", (pet_id,)).fetchone())
        return _build_collar_payload(conn, pet, updated, None, None)


@router.patch("/{pet_id}/settings")
def update_collar_settings(pet_id: str, payload: CollarSettingsUpdate):
    """设置智能项圈 GPS 与健康体征上报更新频率（1min / 5min / 10min / 30min / 1h）。"""
    ts = now_iso()
    with db_session() as conn:
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(pet_row)
        _ensure_collar_for_pet(conn, pet)

        conn.execute(
            "UPDATE collar_devices SET update_interval_sec = ?, updated_at = ? WHERE pet_id = ?",
            (int(payload.update_interval_sec), ts, pet_id),
        )
        updated = dict(conn.execute("SELECT * FROM collar_devices WHERE pet_id = ?", (pet_id,)).fetchone())
        return _build_collar_payload(conn, pet, updated, None, None)


@router.post("/{pet_id}/sync-health")
def sync_collar_health_to_archive(pet_id: str):
    """将智能项圈实时健康体征快照一键沉淀至宠物健康成长档案。"""
    ts = now_iso()
    with db_session() as conn:
        pet_row = conn.execute("SELECT * FROM pets WHERE id = ?", (pet_id,)).fetchone()
        if not pet_row:
            raise HTTPException(status_code=404, detail="未找到该宠物档案")
        pet = row_to_pet(pet_row)
        dev = _ensure_collar_for_pet(conn, pet)

        rec_id = new_id("rec")
        title = f"项圈监测：心率{dev['heart_rate_bpm']}bpm · 体温{dev['temperature_c']:.1f}°C"
        note = (
            f"智能项圈（{dev['collar_sn']}）实时健康同步："
            f"心率 {dev['heart_rate_bpm']} bpm，体温 {dev['temperature_c']:.1f}°C，"
            f"呼吸 {dev['resp_rate_rpm']} 次/分，今日步数 {dev['steps_today']} 步，"
            f"睡眠 {dev['sleep_hours']:.1f} 小时，位置：{dev['address']}。"
        )
        conn.execute(
            """
            INSERT INTO pet_records (
                id, pet_id, category, sub_type, title, photos_json, note,
                occurred_at, visibility, hide_sensitive, source, created_at
            ) VALUES (?, ?, 'health', '项圈监测', ?, '[]', ?, ?, 'private', 1, 'manual', ?)
            """,
            (rec_id, pet_id, title, note, ts, ts),
        )
        rec_row = conn.execute("SELECT * FROM pet_records WHERE id = ?", (rec_id,)).fetchone()
        return {"synced": True, "record": row_to_record(rec_row)}
