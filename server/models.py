"""Pydantic schemas and domain contracts for Phase 1 Pet Journal Mini Program."""
from __future__ import annotations

from typing import Any, Literal, Optional
from pydantic import BaseModel, Field


# ---------- Pets ----------
class PetCreate(BaseModel):
    owner_id: str = "user_demo"
    name: str = Field(..., min_length=1, max_length=40)
    species: Literal["cat", "dog", "other"] = "cat"
    breed: str = Field(default="金渐层", max_length=60)
    gender: Literal["male", "female", "unknown"] = "female"
    birthday: Optional[str] = None  # YYYY-MM-DD
    weight_kg: float = Field(default=4.5, ge=0.1, le=120.0)
    neutered: bool = False
    avatar_url: str = "/assets/mascot/cat_peeking.png"
    vaccine_status: str = "疫苗已齐"
    allergies: list[str] = Field(default_factory=list)
    taboos: list[str] = Field(default_factory=list)
    card_public_fields: list[str] = Field(
        default_factory=lambda: [
            "name",
            "species",
            "breed",
            "gender",
            "age",
            "weight_kg",
            "neutered",
            "vaccine_status",
        ]
    )
    create_first_reminder: bool = False
    first_reminder_title: str = "首次驱虫提醒"


class PetUpdate(BaseModel):
    name: Optional[str] = None
    species: Optional[Literal["cat", "dog", "other"]] = None
    breed: Optional[str] = None
    gender: Optional[Literal["male", "female", "unknown"]] = None
    birthday: Optional[str] = None
    weight_kg: Optional[float] = Field(default=None, ge=0.1, le=120.0)
    neutered: Optional[bool] = None
    avatar_url: Optional[str] = None
    vaccine_status: Optional[str] = None
    allergies: Optional[list[str]] = None
    taboos: Optional[list[str]] = None
    card_public_fields: Optional[list[str]] = None
    privacy_settings: Optional[dict[str, Any]] = None


# ---------- Records ----------
class RecordCreate(BaseModel):
    pet_id: str
    category: Literal["health", "care", "growth", "expense"] = "care"
    sub_type: str = "日常记录"
    title: Optional[str] = None
    photos: list[str] = Field(default_factory=list)
    note: str = ""
    amount: Optional[float] = Field(default=None, ge=0)
    weight_kg: Optional[float] = Field(default=None, ge=0.1, le=120.0)
    medication_name: Optional[str] = None
    occurred_at: Optional[str] = None
    visibility: Literal["private", "friends", "public"] = "private"
    hide_sensitive: bool = True
    source: Literal["manual", "reminder", "ai", "post", "event"] = "manual"
    linked_product_id: Optional[str] = None
    # One-click closed-loop flags
    sync_to_post: bool = False
    post_content: Optional[str] = None
    auto_create_next_reminder: bool = False
    next_reminder_days: int = Field(default=30, ge=1, le=365)
    next_reminder_title: Optional[str] = None


# ---------- Reminders ----------
class ReminderCreate(BaseModel):
    pet_id: str
    source_type: Literal["manual", "ai", "event", "cycle"] = "manual"
    title: str = Field(..., min_length=1, max_length=80)
    type: str = "deworming"  # deworming / vaccine / feeding / grooming / followup / event / custom
    next_trigger_at: str  # ISO datetime string e.g. 2026-12-08T19:00:00
    repeat_rule: Literal["none", "daily", "weekly", "monthly", "yearly", "custom_days"] = "monthly"
    repeat_days: int = Field(default=30, ge=0, le=365)
    advance_minutes: int = Field(default=30, ge=0, le=1440)
    dnd_range: str = "22:00-08:00"
    timezone: str = "Asia/Shanghai"
    notes: str = ""


class ReminderUpdate(BaseModel):
    title: Optional[str] = None
    next_trigger_at: Optional[str] = None
    repeat_rule: Optional[Literal["none", "daily", "weekly", "monthly", "yearly", "custom_days"]] = None
    repeat_days: Optional[int] = Field(default=None, ge=0, le=365)
    advance_minutes: Optional[int] = Field(default=None, ge=0, le=1440)
    dnd_range: Optional[str] = None
    status: Optional[
        Literal["pending", "triggered", "done", "snoozed", "skipped", "overdue", "canceled"]
    ] = None
    notes: Optional[str] = None


class ReminderActionRequest(BaseModel):
    action: Literal["complete", "snooze", "skip", "cancel"]
    # For complete / overdue makeup
    medication_name: Optional[str] = None
    photos: list[str] = Field(default_factory=list)
    note: str = ""
    amount: Optional[float] = Field(default=None, ge=0)
    weight_kg: Optional[float] = Field(default=None, ge=0.1, le=120.0)
    sync_to_post: bool = False
    hide_sensitive: bool = True
    # For snooze
    snooze_minutes: int = Field(default=60, ge=5, le=10080)
    # For skip
    skip_reason: Optional[str] = None


# ---------- AI Triage ----------
class AITriageRequest(BaseModel):
    pet_id: str
    symptoms: list[str] = Field(default_factory=list)
    text: str = ""
    image_urls: list[str] = Field(default_factory=list)


class AITriageResultContract(BaseModel):
    risk_level: Literal["green", "amber", "red"]
    risk_label: Literal["居家观察", "建议近期就医", "紧急送医"]
    headline: str
    possible_causes: list[str]
    home_care_steps: list[str]
    red_flags: list[str]
    suggested_followup_hours: int
    disclaimer: str
    red_line_triggered: bool = False
    matched_red_keywords: list[str] = Field(default_factory=list)
    # Phase 2 commerce hook
    suggested_product_ids: list[str] = Field(default_factory=list)


class SaveTriageReminderRequest(BaseModel):
    hours: Optional[int] = Field(default=None, ge=1, le=168)
    title: Optional[str] = None


# ---------- Community & Comments ----------
class PostCreate(BaseModel):
    author_id: str = "user_demo"
    author_name: str = "团子麻麻"
    author_avatar: str = "/assets/mascot/cat_peeking.png"
    pet_id: Optional[str] = None
    post_type: Literal["daily", "qa", "review", "help", "topic"] = "daily"
    title: str = ""
    content: str = Field(..., min_length=1, max_length=2000)
    images: list[str] = Field(default_factory=list)
    city_district: str = "上海市 · 徐汇区"
    show_location: bool = False
    linked_record_id: Optional[str] = None
    linked_product_id: Optional[str] = None
    has_medical_tip: bool = False
    hide_sensitive: bool = True


class CommentCreate(BaseModel):
    author_id: str = "user_demo"
    author_name: str = "暖暖养宠家"
    author_avatar: str = "/assets/mascot/cat_running.png"
    content: str = Field(..., min_length=1, max_length=500)


class SaveCommentToPetRequest(BaseModel):
    pet_id: str
    tag: str = "社区经验收藏"


# ---------- Local Events ----------
class EventRegisterRequest(BaseModel):
    user_id: str = "user_demo"
    pet_id: str


class EventCheckinRequest(BaseModel):
    user_id: str = "user_demo"
    pet_id: str
    photo_url: Optional[str] = None
    note: str = "现场打卡成功，毛孩子玩得很开心！"
    sync_to_post: bool = True


# ---------- Pet Discussion Groups ----------
class DiscussionGroupCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=40)
    breed_tag: str = Field(default="综合品种", max_length=24)
    species: Literal["cat", "dog", "other"] = "cat"
    avatar_url: str = "/assets/illustrations/scene_discussion_group.jpg"
    description: str = Field(default="欢迎同品种家长一起交流喂养、护理与日常经验～", max_length=240)
    creator_name: str = "团子麻麻"


class DiscussionMessageCreate(BaseModel):
    author_id: str = "user_demo"
    author_name: str = "团子麻麻"
    author_avatar: str = "/assets/mascot/cat_peeking.png"
    content: str = Field(..., min_length=1, max_length=1000)
    image_url: Optional[str] = None


# ---------- Smart Collar GPS & Health Telemetry ----------
class CollarTelemetryPush(BaseModel):
    lat: float = Field(..., ge=-90.0, le=90.0)
    lng: float = Field(..., ge=-180.0, le=180.0)
    address: Optional[str] = None
    battery_pct: Optional[int] = Field(default=None, ge=0, le=100)
    signal_level: Optional[int] = Field(default=None, ge=0, le=4)
    heart_rate_bpm: Optional[int] = Field(default=None, ge=30, le=280)
    temperature_c: Optional[float] = Field(default=None, ge=34.0, le=43.0)
    resp_rate_rpm: Optional[int] = Field(default=None, ge=5, le=120)
    steps_today: Optional[int] = Field(default=None, ge=0, le=200000)
    sleep_hours: Optional[float] = Field(default=None, ge=0.0, le=24.0)
    activity_state: Optional[str] = None


class CollarFenceUpdate(BaseModel):
    fence_enabled: Optional[bool] = None
    fence_lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    fence_lng: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    fence_radius_m: Optional[int] = Field(default=None, ge=50, le=5000)


class CollarSettingsUpdate(BaseModel):
    update_interval_sec: Literal[60, 300, 600, 1800, 3600] = 300


class CollarSimulateRequest(BaseModel):
    owner_lat: Optional[float] = Field(default=None, ge=-90.0, le=90.0)
    owner_lng: Optional[float] = Field(default=None, ge=-180.0, le=180.0)
    mode: Literal["walk", "nearby", "escape", "return"] = "walk"
