"""
Phase 1.5 多模态 AI 症状快查服务：
1. 自动注入宠物档案上下文快照（品种/月龄/体重/绝育/近期疫苗驱虫/过敏禁忌）
2. 读取 AI_API_BASE / AI_API_KEY / AI_MODEL 接入 OpenAI 兼容多模态大模型（支持本地上传图片自动转 Base64 image_url）
3. 高危词「前置 + 后置双保险红线硬拦截」（无论模型返回何种级别，命中高危词强制覆盖为 red / 紧急送医）
4. 优雅降级：未配 AI_API_KEY 或请求超时（>20s）/异常时，自动回退高拟真规则分诊并标记 is_fallback: true
"""
from __future__ import annotations

import base64
import json
import mimetypes
import os
import re
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import httpx

DISCLAIMER = "本建议由 AI 基于公开养宠知识生成，仅供交流参考，不能替代专业执业兽医诊断。"
UPLOAD_DIR = Path(__file__).resolve().parent.parent / "uploads"

# 高危词前置+后置双保险红线规则（命中任意一项强制覆盖 risk_level = "red"）
RED_LINE_RULES: list[tuple[str, str]] = [
    (r"抽搐|癫痫|痉挛|口吐白沫", "抽搐/神经急症"),
    (r"吐血|呕血|咳血", "吐血"),
    (r"便血|拉血|血便|黑便|带血", "便血"),
    (r"呼吸困难|张口呼吸|喘不上气|窒息|舌头发紫|发绀", "呼吸困难"),
    (r"昏迷|休克|叫不醒|失去意识|站不起来|突然瘫痪", "昏迷/休克"),
    (
        r"中毒|(误食|吃了|偷吃|舔了).{0,8}(巧克力|百合|老鼠药|灭鼠药|杀鼠剂|防冻液|葡萄|木糖醇|布洛芬|感冒药)",
        "疑似中毒/误食高危毒物",
    ),
    (r"巧克力|百合花?|老鼠药|灭鼠药|杀鼠剂|防冻液", "高危毒物接触（巧克力/百合/老鼠药）"),
    (
        r"(超过|超|已经|快)?24\s*小时.{0,8}(排尿困难|没尿|未排尿|尿不出|无尿)|24小时未排尿|闭尿|尿闭|完全尿不出",
        "24小时未排尿/疑似尿闭",
    ),
]

AMBER_TRIGGERS = [
    "发烧",
    "高烧",
    "连续呕吐",
    "多次呕吐",
    "吐黄水",
    "一天没吃",
    "两天没吃",
    "不喝水",
    "水样腹泻",
    "频繁",
    "肿胀",
    "发炎",
    "流脓",
    "跛行",
    "抓破",
    "持续",
    "3天",
    "三天",
    "两天",
]


def detect_red_lines(symptoms: list[str], text: str) -> list[str]:
    """检测症状标签与用户输入中是否命中高危红线词。"""
    combined = " ".join(symptoms or []) + " " + (text or "")
    matched: list[str] = []
    for pattern, label in RED_LINE_RULES:
        if re.search(pattern, combined, flags=re.IGNORECASE):
            if label not in matched:
                matched.append(label)
    return matched


def build_pet_context_snapshot(
    pet: dict[str, Any], recent_health_records: list[dict[str, Any]]
) -> dict[str, Any]:
    """拼接当前选中宠物的完整健康上下文快照。"""
    deworm_or_vaccine = [
        {
            "date": r["occurred_at"][:10],
            "sub_type": r["sub_type"],
            "title": r["title"],
            "medication_name": r.get("medication_name"),
        }
        for r in recent_health_records
        if any(k in (r.get("sub_type", "") + r.get("title", "")) for k in ("驱虫", "疫苗", "体检"))
    ][:5]

    return {
        "pet_id": pet["id"],
        "name": pet["name"],
        "species": pet["species"],
        "species_label": "猫咪" if pet["species"] == "cat" else ("狗狗" if pet["species"] == "dog" else "宠物"),
        "breed": pet["breed"],
        "gender": pet["gender"],
        "age_months": pet["age_months"],
        "age_label": pet["age_label"],
        "weight_kg": pet["weight_kg"],
        "neutered": pet["neutered"],
        "vaccine_status": pet["vaccine_status"],
        "allergies": pet.get("allergies", []),
        "taboos": pet.get("taboos", []),
        "recent_preventive_care": deworm_or_vaccine,
    }


def _build_red_emergency_response(
    snapshot: dict[str, Any],
    matched_keywords: list[str],
    symptoms: list[str],
    is_fallback: bool = True,
    llm_causes: list[str] | None = None,
) -> dict[str, Any]:
    name = snapshot["name"]
    breed = snapshot["breed"]
    weight = snapshot["weight_kg"]
    reasons_text = "、".join(matched_keywords)
    causes = llm_causes or [
        f"检测到高危急症信号【{reasons_text}】，对于 {breed}（{weight}kg）高度怀疑急性中毒、内出血、急性泌尿道梗阻或心肺神经危象",
        "此类急症进展极快、黄金救治窗口极短，必须立即由执业兽医进行现场急救与血检/影像评估",
    ]
    return {
        "risk_level": "red",
        "risk_label": "紧急送医",
        "headline": f"紧急送医 · 高危红线预警（{matched_keywords[0]}）",
        "possible_causes": causes[:3],
        "home_care_steps": [
            f"【禁止盲目居家观察或偏方催吐】请立即出发前往最近的 24 小时宠物急诊医院，途中提前致电告知症状（{reasons_text}）与体重（{weight}kg）",
            "【平稳保暖转运】使用航空箱或柔软毛毯平托，保持侧卧呼吸道通畅，切勿强行灌水或喂食人类药物",
            f"【携带就诊凭证】一键导出「{name}」电子就诊 PDF，并带上可疑误食物包装或现场呕吐物/排泄物照片供兽医快速判读",
        ],
        "red_flags": [
            f"已触发高危红线【{reasons_text}】：请分秒必争立即送医急诊！"
        ],
        "suggested_followup_hours": 1,
        "disclaimer": DISCLAIMER,
        "red_line_triggered": True,
        "matched_red_keywords": matched_keywords,
        "is_fallback": is_fallback,
        "suggested_product_ids": [],
    }


def enforce_red_line_post_guard(
    result: dict[str, Any],
    snapshot: dict[str, Any],
    symptoms: list[str],
    text: str,
) -> dict[str, Any]:
    """
    后置红线双保险：无论大模型返回 green 还是 amber，只要输入/症状命中红线词，
    强制覆盖 risk_level = 'red'、risk_label = '紧急送医' 并注入急诊指引。
    """
    matched = detect_red_lines(symptoms, text)
    if not matched:
        return result

    llm_causes = result.get("possible_causes") if isinstance(result.get("possible_causes"), list) else None
    overridden = _build_red_emergency_response(
        snapshot=snapshot,
        matched_keywords=matched,
        symptoms=symptoms,
        is_fallback=bool(result.get("is_fallback", False)),
        llm_causes=llm_causes,
    )
    return overridden


def encode_image_for_multimodal(url: str) -> str | None:
    """将本地 /uploads/... 图片转为 data:image/...;base64,... 以便直接送入多模态视觉大模型。"""
    if not url:
        return None
    if url.startswith("data:image/"):
        return url

    parsed = urlparse(url)
    path_part = parsed.path or url
    if "/uploads/" in path_part:
        fname = Path(path_part).name
        local_file = UPLOAD_DIR / fname
        if local_file.exists():
            mime, _ = mimetypes.guess_type(local_file.name)
            mime = mime or "image/jpeg"
            b64 = base64.b64encode(local_file.read_bytes()).decode("ascii")
            return f"data:{mime};base64,{b64}"

    if url.startswith(("http://", "https://")):
        return url
    return None


def _call_multimodal_llm(
    snapshot: dict[str, Any], symptoms: list[str], text: str, image_urls: list[str]
) -> dict[str, Any] | None:
    """读取 AI_API_BASE / AI_API_KEY / AI_MODEL（兼容 OPENAI_*），调用多模态大模型（超时 <= 20s）。"""
    api_key = (os.environ.get("AI_API_KEY") or os.environ.get("OPENAI_API_KEY") or "").strip()
    if not api_key:
        return None

    base_url = (
        os.environ.get("AI_API_BASE")
        or os.environ.get("OPENAI_BASE_URL")
        or "https://api.openai.com/v1"
    ).rstrip("/")
    model = (
        os.environ.get("AI_MODEL")
        or os.environ.get("OPENAI_MODEL")
        or "gpt-4o-mini"
    ).strip()
    timeout_sec = float(os.environ.get("AI_TIMEOUT_SECONDS", "20.0"))

    system_prompt = (
        "你是温和专业的宠物健康初筛助手。请结合宠物档案快照、症状标签、文字描述与上传的症状照片进行三级风险分流，"
        "必须严格仅输出合法 JSON 对象，字段如下：\n"
        "{\n"
        '  "risk_level": "green | amber | red",\n'
        '  "risk_label": "居家观察 | 建议近期就医 | 紧急送医",\n'
        '  "headline": "简短结论标题（如：居家观察 · 轻度软便）",\n'
        '  "possible_causes": ["通俗原因1", "通俗原因2"],\n'
        '  "home_care_steps": ["可执行观察/护理步骤1", "步骤2"],\n'
        '  "red_flags": ["出现以下情况立即送医：..."],\n'
        '  "suggested_followup_hours": 12,\n'
        f'  "disclaimer": "{DISCLAIMER}"\n'
        "}\n"
        "严禁替代执业兽医下确诊或开具处方药剂量。"
    )

    text_block = json.dumps(
        {
            "pet_archive_snapshot": snapshot,
            "selected_symptoms": symptoms,
            "owner_description": text,
            "uploaded_photo_count": len(image_urls),
        },
        ensure_ascii=False,
    )

    user_content: list[dict[str, Any]] = [{"type": "text", "text": text_block}]
    for img_url in image_urls[:4]:
        encoded = encode_image_for_multimodal(img_url)
        if encoded:
            user_content.append({"type": "image_url", "image_url": {"url": encoded}})

    try:
        resp = httpx.post(
            f"{base_url}/chat/completions",
            headers={"Authorization": f"Bearer {api_key}"},
            json={
                "model": model,
                "temperature": 0.2,
                "response_format": {"type": "json_object"},
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_content},
                ],
            },
            timeout=min(20.0, max(1.0, timeout_sec)),
        )
        resp.raise_for_status()
        raw_content = resp.json()["choices"][0]["message"]["content"]
        # 兼容部分模型包裹 ```json 代码块的情况
        cleaned = re.sub(r"^```(?:json)?\s*|\s*```$", "", raw_content.strip(), flags=re.IGNORECASE)
        parsed = json.loads(cleaned)

        level = parsed.get("risk_level")
        if level not in ("green", "amber", "red"):
            return None
        label_map = {"green": "居家观察", "amber": "建议近期就医", "red": "紧急送医"}
        parsed["risk_label"] = label_map[level]
        parsed.setdefault(
            "headline",
            f"{parsed['risk_label']} · {' / '.join(symptoms[:2]) or '症状初筛'}",
        )
        parsed["possible_causes"] = list(parsed.get("possible_causes") or ["需结合现场体格检查进一步判断"])
        parsed["home_care_steps"] = list(parsed.get("home_care_steps") or ["保持安静保暖与清洁饮水，密切观察变化"])
        parsed["red_flags"] = list(parsed.get("red_flags") or ["出现症状持续加重或精神萎靡请立即送医"])
        parsed["suggested_followup_hours"] = int(parsed.get("suggested_followup_hours") or 12)
        parsed["disclaimer"] = DISCLAIMER
        parsed["red_line_triggered"] = False
        parsed["matched_red_keywords"] = []
        parsed["is_fallback"] = False
        parsed.setdefault("suggested_product_ids", [])
        return parsed
    except Exception:
        return None


def _rule_based_triage(
    snapshot: dict[str, Any], symptoms: list[str], text: str, image_urls: list[str]
) -> dict[str, Any]:
    """高拟真本地规则分诊引擎（毫秒级降级兜底，标注 is_fallback: true）。"""
    breed = snapshot["breed"]
    age_label = snapshot["age_label"]
    weight = snapshot["weight_kg"]
    allergies = snapshot.get("allergies", [])
    species_label = snapshot["species_label"]
    neutered_label = "已绝育" if snapshot["neutered"] else "未绝育"

    sym_set = set(symptoms)
    desc = text or ""

    amber_hits = [w for w in AMBER_TRIGGERS if w in desc]
    is_amber = (
        len(sym_set) >= 2
        or bool(amber_hits)
        or ("呕吐" in sym_set and "精神差" in sym_set)
        or ("不爱吃" in sym_set and "精神差" in sym_set)
        or ("皮肤红疹" in sym_set and ("抓破" in desc or "大面积" in desc))
        or (snapshot["age_months"] <= 4 and len(sym_set) >= 1)
    )

    possible_causes: list[str] = []
    home_care_steps: list[str] = []
    red_flags: list[str] = []
    product_ids: list[str] = []

    if "软便" in sym_set or "拉稀" in desc or "软便" in desc:
        allergy_hint = f"（注意档案标注对「{'、'.join(allergies)}」敏感）" if allergies else ""
        possible_causes.append(f"近期换粮过渡偏快、误食零食或饮食敏感引起的一过性肠胃波动{allergy_hint}")
        possible_causes.append("环境温差或腹部受凉导致的肠道蠕动加快，或驱虫周期临近")
        home_care_steps.append("建议少食多餐、暂停零食与冻干，仅喂食熟悉的主粮并提供干净温水")
        home_care_steps.append(f"按 {weight}kg 体重适量补充宠物专用益生菌，并拍照记录接下来 12 小时的排便成形度")
        red_flags.append("出现以下情况立即送医：24小时内水样腹泻超过 3 次、便中带血、频繁呕吐或明显萎靡")
        product_ids.append("prod_pet_probiotic_01")

    if "呕吐" in sym_set or "吐" in desc:
        if snapshot["species"] == "cat":
            possible_causes.append("进食过快、吐毛球刺激或空腹时间过长引起的胃部反流")
        else:
            possible_causes.append("进食过快、误舔异物碎屑或轻度急性胃肠刺激")
        home_care_steps.append("若仅偶发 1 次且精神良好，可短暂停食 4-6 小时（少量多次供水），之后以易消化少量主粮试喂")
        home_care_steps.append("拍照记录呕吐物颜色与形态（未消化粮/毛团/黄水），以便必要时向兽医展示")
        red_flags.append("出现以下情况立即送医：6小时内连续呕吐≥3次、呕吐物带血或咖啡渣样、伴随腹痛弓背或拒水")
        product_ids.append("prod_hairball_paste_01")

    if "精神差" in sym_set or "没精神" in desc or "嗜睡" in desc:
        possible_causes.append(f"{breed}（{age_label}，{neutered_label}）可能存在轻度应激、睡眠不足或早期感染性不适")
        home_care_steps.append("提供安静温暖的独立休息区，减少环境噪音打扰，观察呼吸频率（安静时正常一般＜30次/分）与饮水排尿量")
        red_flags.append("出现以下情况立即送医：持续嗜睡叫不应、体温异常升高或降低、完全不进食饮水超过 12-24 小时")

    if "皮肤红疹" in sym_set or "红疹" in desc or "掉毛" in desc or "挠" in desc:
        allergy_hint = f"（结合既往敏感史：{'、'.join(allergies)}）" if allergies else ""
        possible_causes.append(f"环境尘螨/食物蛋白接触性过敏、局部潮湿闷热或体外寄生虫叮咬{allergy_hint}")
        home_care_steps.append("立即佩戴伊丽莎白圈防止过度舔舐抓破继发感染，保持患处干燥透气，勿随意涂抹人类药膏")
        home_care_steps.append("核对最近一次体外驱虫时间，并拍照记录红疹范围变化便于对比")
        red_flags.append("出现以下情况立即送医：红疹迅速扩散、局部化脓渗液、剧烈瘙痒导致破溃或面部肿胀")
        product_ids.append("prod_cone_collar_01")

    if "打喷嚏" in sym_set or "流鼻涕" in desc or "喷嚏" in desc:
        possible_causes.append("灰尘、香薰/猫砂粉尘刺激，或气温骤降引发的轻度上呼吸道反应")
        home_care_steps.append("暂时停用香薰/刺激性清洁剂，注意室内保暖与湿度（45%-55%），用温湿纱布轻拭眼鼻分泌物")
        red_flags.append("出现以下情况立即送医：鼻涕转为黄绿色浓涕、频繁咳嗽、眼结膜明显红肿或出现张口呼吸")

    if "不爱吃" in sym_set or "挑食" in desc or "食欲" in desc:
        possible_causes.append("换粮不适应、口腔牙龈轻微不适，或短期消化偏慢、情绪应激")
        home_care_steps.append("尝试将主粮微温加热提升香气，检查口腔是否有异味或流涎，并记录 12 小时内实际进食克数与喝水量")
        red_flags.append("出现以下情况立即送医：猫咪超过 24 小时完全拒食（需警惕脂肪肝风险）或伴随呕吐、躲藏不愿走动")

    if not possible_causes:
        possible_causes = [
            f"结合「{snapshot['name']}」（{breed} · {age_label} · {weight}kg）档案，目前描述倾向于轻微一过性生活节律或饮食波动",
            "若症状持续或已上传局部症状照片，建议在复查提醒节点再次评估对比",
        ]
        home_care_steps = [
            "保持清淡规律喂养与充足洁净饮水，记录近 12 小时的进食、排便、排尿与精神活跃度",
            "如已附带症状照片，建议一键存入健康档案方便后续对比或出示给执业兽医",
        ]
        red_flags = [
            "出现以下情况立即送医：症状持续加重超过 24 小时、精神急剧恶化、频繁吐泻或呼吸/排尿异常"
        ]

    if image_urls:
        home_care_steps.append(f"已接收 {len(image_urls)} 张症状实拍图，存入健康档案后可在复查或就诊时直观对比病灶变化")

    risk_level = "amber" if is_amber else "green"
    risk_label = "建议近期就医" if is_amber else "居家观察"
    primary_sym = "、".join(symptoms[:2]) if symptoms else ("轻度不适" if not is_amber else "复合症状")
    headline = f"{risk_label} · {'轻度' if risk_level == 'green' else ''}{primary_sym}"
    followup_hours = 6 if risk_level == "amber" else 12

    if risk_level == "amber":
        home_care_steps.insert(
            0,
            f"存在多症状并发或持续趋势，建议 24 小时内预约附近宠物医院检查（可先导出「{snapshot['name']}」就诊 PDF 节省问诊时间）",
        )

    return {
        "risk_level": risk_level,
        "risk_label": risk_label,
        "headline": headline,
        "possible_causes": list(dict.fromkeys(possible_causes))[:3],
        "home_care_steps": list(dict.fromkeys(home_care_steps))[:4],
        "red_flags": list(dict.fromkeys(red_flags))[:2],
        "suggested_followup_hours": followup_hours,
        "disclaimer": DISCLAIMER,
        "red_line_triggered": False,
        "matched_red_keywords": [],
        "is_fallback": True,
        "suggested_product_ids": list(dict.fromkeys(product_ids)),
        "pet_context_summary": f"{breed} · {age_label} · {weight}kg · {neutered_label} · {species_label}",
    }


def run_ai_triage(
    pet: dict[str, Any],
    recent_health_records: list[dict[str, Any]],
    symptoms: list[str],
    text: str,
    image_urls: list[str],
) -> tuple[dict[str, Any], dict[str, Any]]:
    """
    执行 Phase 1.5 AI 症状快查：
    1. 构建宠物档案快照
    2. 前置高危词硬拦截（命中直接秒回 red 紧急送医，零延迟）
    3. 调用配置的多模态大模型（支持 Base64 症状图）；若未配 Key 或 >20s 超时/失败，优雅降级至本地规则引擎 (is_fallback=True)
    4. 后置红线双保险二次校验，确保绝不漏放任何高危输入
    """
    snapshot = build_pet_context_snapshot(pet, recent_health_records)

    # 前置红线硬拦截
    matched_pre = detect_red_lines(symptoms, text)
    if matched_pre:
        api_key_configured = bool((os.environ.get("AI_API_KEY") or os.environ.get("OPENAI_API_KEY") or "").strip())
        return snapshot, _build_red_emergency_response(
            snapshot,
            matched_pre,
            symptoms,
            is_fallback=not api_key_configured,
        )

    # 尝试调用多模态视觉大模型
    llm_result = _call_multimodal_llm(snapshot, symptoms, text, image_urls)
    if llm_result is not None:
        return snapshot, enforce_red_line_post_guard(llm_result, snapshot, symptoms, text)

    # 优雅降级至高拟真规则分诊
    fallback_result = _rule_based_triage(snapshot, symptoms, text, image_urls)
    return snapshot, enforce_red_line_post_guard(fallback_result, snapshot, symptoms, text)
