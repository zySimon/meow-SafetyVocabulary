// miniprogram/utils/local-store.js
// 本地预置与离线兜底数据库：当本地 FastAPI(8000) 未启动或网络不可达时，
// 自动无缝提供完整预存数据与全链路增删改查，确保演示与真实体验永不丢失数据。

const STORAGE_KEY = 'pet_journal_local_db_v1';
const DISCLAIMER = '本建议由 AI 基于公开养宠知识生成，仅供交流参考，不能替代专业执业兽医诊断。';

const RED_LINE_RULES = [
  [/抽搐|癫痫|痉挛|口吐白沫/i, '抽搐/神经急症'],
  [/吐血|呕血|咳血/i, '吐血'],
  [/便血|拉血|血便|黑便|带血/i, '便血'],
  [/呼吸困难|张口呼吸|喘不上气|窒息|舌头发紫|发绀/i, '呼吸困难'],
  [/昏迷|休克|叫不醒|失去意识|站不起来|突然瘫痪/i, '昏迷/休克'],
  [
    /中毒|(误食|吃了|偷吃|舔了).{0,8}(巧克力|百合|老鼠药|灭鼠药|杀鼠剂|防冻液|葡萄|木糖醇|布洛芬|感冒药)/i,
    '疑似中毒/误食高危毒物'
  ],
  [/巧克力|百合花?|老鼠药|灭鼠药|杀鼠剂|防冻液/i, '高危毒物接触（巧克力/百合/老鼠药）'],
  [
    /(超过|超|已经|快)?24\s*小时.{0,8}(排尿困难|没尿|未排尿|尿不出|无尿)|24小时未排尿|闭尿|尿闭|完全尿不出/i,
    '24小时未排尿/疑似尿闭'
  ]
];

const AMBER_TRIGGERS = [
  '发烧', '高烧', '连续呕吐', '多次呕吐', '吐黄水', '一天没吃', '两天没吃',
  '不喝水', '水样腹泻', '频繁', '肿胀', '发炎', '流脓', '跛行', '抓破', '持续', '3天', '三天', '两天'
];

const MEDICAL_KEYWORDS = ['软便', '呕吐', '发烧', '驱虫', '疫苗', '皮肤', '红疹', '拉稀', '益生菌', '用药', '医院', '体检'];

let _memCache = null;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatDate(dt) {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function formatIso(dt) {
  return `${formatDate(dt)}T${pad2(dt.getHours())}:${pad2(dt.getMinutes())}:${pad2(dt.getSeconds())}`;
}

function daysAgo(days, hh = 10, mm = 0) {
  const dt = new Date(Date.now() - days * 86400000);
  dt.setHours(hh, mm, 0, 0);
  return formatIso(dt);
}

function hoursAgo(hours) {
  return formatIso(new Date(Date.now() - hours * 3600000));
}

function daysAhead(days, hh = 19, mm = 0) {
  const dt = new Date(Date.now() + days * 86400000);
  dt.setHours(hh, mm, 0, 0);
  return formatIso(dt);
}

function newId(prefix) {
  const rand = Math.random().toString(36).slice(2, 8);
  const ts = Date.now().toString(36).slice(-4);
  return `${prefix}_${ts}${rand}`;
}

function computeAgeLabel(birthday) {
  if (!birthday || typeof birthday !== 'string') return { age_months: 12, age_label: '约 1 岁' };
  const parts = birthday.slice(0, 10).split('-').map(Number);
  if (parts.length < 2 || isNaN(parts[0]) || isNaN(parts[1])) {
    return { age_months: 12, age_label: '约 1 岁' };
  }
  const now = new Date();
  const months = Math.max(1, (now.getFullYear() - parts[0]) * 12 + (now.getMonth() + 1 - parts[1]));
  const years = Math.floor(months / 12);
  const rem = months % 12;
  if (years === 0) return { age_months: months, age_label: `${rem} 个月` };
  if (rem === 0) return { age_months: months, age_label: `${years} 岁` };
  return { age_months: months, age_label: `${years} 岁 ${rem} 个月` };
}

function buildSeedDb() {
  const today = formatDate(new Date());
  const nowIso = formatIso(new Date());

  return {
    pets: [
      {
        id: 'pet_tuanzi',
        owner_id: 'user_demo',
        name: '团子',
        species: 'cat',
        breed: '金渐层',
        gender: 'female',
        birthday: '2025-07-01',
        weight_kg: 4.8,
        neutered: true,
        avatar_url: '/assets/mascot/cat_archive_box.png',
        vaccine_status: '疫苗已齐（猫三联+狂犬）',
        allergies: ['鸡肉冻干轻度敏感'],
        taboos: ['百合花', '巧克力', '人类感冒药', '洋葱'],
        card_public_fields: ['name', 'species', 'breed', 'gender', 'age', 'weight_kg', 'neutered', 'vaccine_status'],
        experience_notes: [
          {
            id: 'exp_seed_1',
            tag: '换粮经验',
            content: '7天渐进换粮法：前2天新粮25%，第3-4天50%，第5-6天75%，可配少量布拉迪酵母稳定肠胃。',
            source_author: '猫奴阿橘',
            saved_at: daysAgo(5).slice(0, 10)
          }
        ],
        privacy_settings: {
          default_record_visibility: 'private',
          default_hide_sensitive: true,
          allow_city_discovery: true,
          city_district: '上海市 · 徐汇区'
        },
        created_at: daysAgo(128, 9, 0),
        updated_at: nowIso
      },
      {
        id: 'pet_doubao',
        owner_id: 'user_demo',
        name: '豆包',
        species: 'dog',
        breed: '威尔士柯基',
        gender: 'male',
        birthday: '2024-10-15',
        weight_kg: 10.2,
        neutered: true,
        avatar_url: '/assets/mascot/cat_running.png',
        vaccine_status: '疫苗已齐（八联+狂犬）',
        allergies: ['芒果'],
        taboos: ['葡萄', '木糖醇', '巧克力', '熟鸡骨'],
        card_public_fields: ['name', 'species', 'breed', 'gender', 'age', 'weight_kg', 'neutered', 'vaccine_status'],
        experience_notes: [],
        privacy_settings: {
          default_record_visibility: 'private',
          default_hide_sensitive: true,
          allow_city_discovery: true,
          city_district: '上海市 · 徐汇区'
        },
        created_at: daysAgo(96, 10, 0),
        updated_at: nowIso
      }
    ],
    records: [
      {
        id: 'rec_01',
        pet_id: 'pet_tuanzi',
        category: 'health',
        sub_type: '驱虫疫苗',
        title: '完成体内驱虫，体重4.8kg',
        photos: [],
        note: '使用海乐妙 1 片，服药后精神食欲均正常，称重 4.8kg。',
        amount: 68.0,
        weight_kg: 4.8,
        medication_name: '海乐妙',
        occurred_at: `${today}T10:30:00`,
        visibility: 'private',
        hide_sensitive: true,
        source: 'reminder',
        linked_product_id: 'prod_deworm_hailmiao',
        created_at: nowIso
      },
      {
        id: 'rec_02',
        pet_id: 'pet_tuanzi',
        category: 'growth',
        sub_type: '遛弯玩耍',
        title: '同城公园遛弯打卡',
        photos: [],
        note: '带团子坐航空包去徐汇滨江晒太阳，认识了两只温柔的金渐层小伙伴。',
        amount: null,
        weight_kg: null,
        medication_name: null,
        occurred_at: daysAgo(2, 15, 20),
        visibility: 'public',
        hide_sensitive: true,
        source: 'event',
        linked_product_id: null,
        created_at: nowIso
      },
      {
        id: 'rec_03',
        pet_id: 'pet_tuanzi',
        category: 'health',
        sub_type: '体检记录',
        title: '体检指标全部正常',
        photos: [],
        note: '年度基础血常规+生化检查全部在参考范围内，医生夸毛发亮泽、牙龈健康。',
        amount: 320.0,
        weight_kg: 4.75,
        medication_name: null,
        occurred_at: daysAgo(5, 11, 0),
        visibility: 'private',
        hide_sensitive: true,
        source: 'manual',
        linked_product_id: null,
        created_at: nowIso
      },
      {
        id: 'rec_04',
        pet_id: 'pet_tuanzi',
        category: 'health',
        sub_type: '驱虫疫苗',
        title: '疫苗接种与饮食备注',
        photos: [],
        note: '完成猫三联年度加强针，观察30分钟无过敏反应；本周避免洗澡。',
        amount: 140.0,
        weight_kg: 4.65,
        medication_name: '妙三多猫三联',
        occurred_at: daysAgo(9, 14, 15),
        visibility: 'private',
        hide_sensitive: true,
        source: 'manual',
        linked_product_id: null,
        created_at: nowIso
      },
      {
        id: 'rec_05',
        pet_id: 'pet_tuanzi',
        category: 'care',
        sub_type: '喂食喝水',
        title: '记录体重与换粮过渡',
        photos: [],
        note: '尝试低温烘焙粮，饮水量增加，便便成形度很好。',
        amount: null,
        weight_kg: 4.55,
        medication_name: null,
        occurred_at: daysAgo(24, 19, 0),
        visibility: 'private',
        hide_sensitive: true,
        source: 'manual',
        linked_product_id: 'prod_baked_catfood_01',
        created_at: nowIso
      },
      {
        id: 'rec_06',
        pet_id: 'pet_tuanzi',
        category: 'expense',
        sub_type: '养宠消费',
        title: '囤购低敏猫粮与豆腐砂',
        photos: [],
        note: '大促囤了 2 袋主粮和 4 包原味豆腐猫砂，预计够吃两个月。',
        amount: 268.0,
        weight_kg: 4.45,
        medication_name: null,
        occurred_at: daysAgo(42, 20, 10),
        visibility: 'private',
        hide_sensitive: true,
        source: 'manual',
        linked_product_id: 'prod_tofu_litter_02',
        created_at: nowIso
      },
      {
        id: 'rec_07',
        pet_id: 'pet_doubao',
        category: 'growth',
        sub_type: '遛弯玩耍',
        title: '草坪飞盘撒欢 40 分钟',
        photos: [],
        note: '豆包今天社交满分，回家喝了一大碗水直接秒睡。',
        amount: null,
        weight_kg: 10.2,
        medication_name: null,
        occurred_at: daysAgo(1, 17, 30),
        visibility: 'public',
        hide_sensitive: true,
        source: 'manual',
        linked_product_id: null,
        created_at: nowIso
      }
    ],
    reminders: [
      {
        id: 'rem_deworm_today',
        pet_id: 'pet_tuanzi',
        source_type: 'cycle',
        title: '体内驱虫',
        type: 'deworming',
        next_trigger_at: `${today}T19:00:00`,
        repeat_rule: 'monthly',
        repeat_days: 30,
        advance_minutes: 30,
        dnd_range: '22:00-08:00',
        timezone: 'Asia/Shanghai',
        status: 'pending',
        skip_reason: null,
        notes: '建议海乐妙 1 片，喂药后观察 2 小时是否吐毛或软便',
        created_at: nowIso,
        updated_at: nowIso
      },
      {
        id: 'rem_overdue_ext',
        pet_id: 'pet_tuanzi',
        source_type: 'cycle',
        title: '体外驱虫（大宠爱）',
        type: 'deworming',
        next_trigger_at: daysAgo(2, 20, 0),
        repeat_rule: 'monthly',
        repeat_days: 30,
        advance_minutes: 60,
        dnd_range: '22:00-08:00',
        timezone: 'Asia/Shanghai',
        status: 'overdue',
        skip_reason: null,
        notes: '滴在后颈舔不到的皮肤处，滴药前后48小时不洗澡',
        created_at: nowIso,
        updated_at: nowIso
      },
      {
        id: 'rem_groom_next',
        pet_id: 'pet_tuanzi',
        source_type: 'manual',
        title: '剪指甲 & 洁耳护理',
        type: 'grooming',
        next_trigger_at: daysAhead(3, 19, 30),
        repeat_rule: 'weekly',
        repeat_days: 14,
        advance_minutes: 30,
        dnd_range: '22:00-08:00',
        timezone: 'Asia/Shanghai',
        status: 'pending',
        skip_reason: null,
        notes: '备好小鱼干奖励，先剪前爪',
        created_at: nowIso,
        updated_at: nowIso
      },
      {
        id: 'rem_doubao_deworm',
        pet_id: 'pet_doubao',
        source_type: 'cycle',
        title: '犬心保体内驱虫',
        type: 'deworming',
        next_trigger_at: `${today}T20:00:00`,
        repeat_rule: 'monthly',
        repeat_days: 30,
        advance_minutes: 30,
        dnd_range: '22:00-08:00',
        timezone: 'Asia/Shanghai',
        status: 'pending',
        skip_reason: null,
        notes: '牛肉咀嚼块 1 粒，按 10kg 体重剂量',
        created_at: nowIso,
        updated_at: nowIso
      }
    ],
    triage_logs: [
      {
        id: 'triage_seed_1',
        pet_id: 'pet_tuanzi',
        pet_snapshot: {
          pet_id: 'pet_tuanzi',
          name: '团子',
          species: 'cat',
          species_label: '猫咪',
          breed: '金渐层',
          age_label: '1 岁 5 个月',
          weight_kg: 4.8,
          neutered: true,
          vaccine_status: '疫苗已齐（猫三联+狂犬）',
          allergies: ['鸡肉冻干轻度敏感'],
          taboos: ['百合花', '巧克力', '人类感冒药', '洋葱']
        },
        symptoms: ['软便'],
        photo_urls: [],
        user_desc: '昨天试了一点新猫粮，今天早上便便有点软，精神和吃饭还不错。',
        risk_level: 'green',
        result: {
          risk_level: 'green',
          risk_label: '居家观察',
          headline: '居家观察 · 轻度软便',
          possible_causes: [
            '近期换粮比例偏快或误食了轻微敏感食材（如鸡肉冻干）',
            '气温变化导致腹部轻度受凉，引发一过性肠胃蠕动加快'
          ],
          home_care_steps: [
            '采取少食多餐策略，暂停零食与冻干，仅喂熟悉的主粮并保证清洁温水供应',
            '可按体重补充宠物专用益生菌，重点观察接下来 12 小时内的排便成形度与精神食欲',
            '保持猫砂盆清洁并拍照记录便便形态，便于后续复查对比'
          ],
          red_flags: [
            '出现以下情况立即送医：24小时内水样腹泻超过 3 次、便中带血、频繁呕吐或明显精神萎靡拒食'
          ],
          suggested_followup_hours: 12,
          disclaimer: DISCLAIMER,
          red_line_triggered: false,
          matched_red_keywords: [],
          is_fallback: true,
          suggested_product_ids: ['prod_pet_probiotic_01']
        },
        saved_record_id: null,
        linked_reminder_id: null,
        created_at: `${today}T09:15:00`
      }
    ],
    posts: [
      {
        id: 'post_01',
        author_id: 'user_demo',
        author_name: '团子麻麻',
        author_avatar: '/assets/mascot/cat_peeking.png',
        pet_id: 'pet_tuanzi',
        post_type: 'daily',
        title: '本月驱虫打卡完成！乖乖吃药奖励小鱼干',
        content: '按时完成了体内驱虫打卡，已自动沉淀到团子的成长档案并设好 30 天后下期提醒～（已隐藏价格与病历明细）',
        images: [],
        city_district: '上海市 · 徐汇区',
        show_location: true,
        linked_record_id: 'rec_01',
        linked_product_id: null,
        has_medical_tip: false,
        audit_status: 'approved',
        likes_count: 28,
        created_at: `${today}T11:00:00`
      },
      {
        id: 'post_02',
        author_id: 'user_momo',
        author_name: '布偶家长小茉',
        author_avatar: '/assets/mascot/cat_running.png',
        pet_id: 'pet_tuanzi',
        post_type: 'qa',
        title: '换粮期间出现轻度软便，一般多久会好？',
        content: '已经严格按七天换粮法过渡到第 4 天了，精神特别好能跑酷，就是拉的便便偏软。大家一般会配什么益生菌或调整比例？',
        images: [],
        city_district: '上海市 · 静安区',
        show_location: false,
        linked_record_id: null,
        linked_product_id: null,
        has_medical_tip: true,
        audit_status: 'approved',
        likes_count: 19,
        created_at: hoursAgo(6)
      },
      {
        id: 'post_03',
        author_id: 'user_review',
        author_name: '科学养宠实验室',
        author_avatar: '/assets/mascot/cat_archive_box.png',
        pet_id: null,
        post_type: 'review',
        title: '3款低敏低温烘焙猫粮实测：玻璃胃金渐层回购清单',
        content: '连续喂养 45 天记录便便成形度、黑下巴情况与适口性，实测单一兔肉蛋白配方对鸡肉敏感猫咪非常友好。',
        images: [],
        city_district: '杭州市 · 西湖区',
        show_location: false,
        linked_record_id: null,
        linked_product_id: 'prod_baked_catfood_01',
        has_medical_tip: false,
        audit_status: 'approved',
        likes_count: 64,
        created_at: daysAgo(1, 18, 30)
      },
      {
        id: 'post_04',
        author_id: 'user_local',
        author_name: '徐汇遛宠小分队',
        author_avatar: '/assets/mascot/cat_pillow_rest.png',
        pet_id: 'pet_doubao',
        post_type: 'help',
        title: '整理了徐汇滨江 5 家宠物友好咖啡馆 & 饮水补给点',
        content: '周末带毛孩子晒太阳亲测都提供免费宠物饮水碗和防滑牵引扣，记得全程系好牵引绳、随手清理拾便哦！',
        images: [],
        city_district: '上海市 · 徐汇区',
        show_location: true,
        linked_record_id: null,
        linked_product_id: null,
        has_medical_tip: false,
        audit_status: 'approved',
        likes_count: 52,
        created_at: daysAgo(2, 14, 0)
      },
      {
        id: 'post_05',
        author_id: 'user_official',
        author_name: '绘本宠档小助手',
        author_avatar: '/assets/mascot/cat_peeking.png',
        pet_id: null,
        post_type: 'topic',
        title: '#冬季多喝水挑战# 晒出毛孩子的喝水瞬间赢贴纸',
        content: '冬天干燥容易泌尿道不适，给猫碗换温水或在主食罐里加一勺温水都很有效！打卡即可解锁成长勋章贴纸。',
        images: [],
        city_district: '全国同城',
        show_location: false,
        linked_record_id: null,
        linked_product_id: null,
        has_medical_tip: false,
        audit_status: 'approved',
        likes_count: 93,
        created_at: daysAgo(3, 10, 0)
      }
    ],
    comments: [
      {
        id: 'cmt_01',
        post_id: 'post_02',
        author_id: 'user_vet_fan',
        author_name: '猫奴阿橘',
        author_avatar: '/assets/mascot/cat_peeking.png',
        content: '换粮软便如果精神食欲正常，先把新粮比例退回到 25% 维持 3 天，停掉所有零食冻干，早晚各半袋布拉迪酵母，一般 24-48 小时就会成形！',
        saved_count: 14,
        created_at: hoursAgo(5)
      },
      {
        id: 'cmt_02',
        post_id: 'post_02',
        author_id: 'user_dudu',
        author_name: '嘟嘟爸',
        author_avatar: '/assets/mascot/cat_running.png',
        content: '另外注意观察有没有着凉，冬天晚上猫窝可以垫一条抓绒小毯子，水换成常温白开水～',
        saved_count: 8,
        created_at: hoursAgo(3)
      },
      {
        id: 'cmt_03',
        post_id: 'post_03',
        author_id: 'user_kiki',
        author_name: 'Kiki铲屎官',
        author_avatar: '/assets/mascot/cat_pillow_rest.png',
        content: '避雷经验：鸡肉过敏的猫咪买冻干一定要看配料表第二位，很多写着三文鱼冻干但其实鸡胸肉占比超过 50%！',
        saved_count: 21,
        created_at: hoursAgo(18)
      }
    ],
    local_groups: [
      {
        id: 'grp_xuhui_cat',
        name: '徐汇金渐层家长互助群',
        category: 'breed',
        city_district: '上海市 · 徐汇区',
        description: '同区金渐层/英短铲屎官交流换粮、体检医院口碑与团购寄养互助。',
        member_count: 186,
        join_mode: 'open',
        joined: true,
        safety_tips: '群内禁止未经核实的私下转账与活体交易，就医建议请以执业兽医为准。',
        badge_color: 'yellow'
      },
      {
        id: 'grp_binjiang_walk',
        name: '徐汇滨江周末遛宠圈',
        category: 'city',
        city_district: '上海市 · 徐汇区',
        description: '每周六日组织宠物友好草坪遛弯、摄影打卡与文明养宠公益活动。',
        member_count: 342,
        join_mode: 'open',
        joined: false,
        safety_tips: '线下聚会仅展示城市/区县，请全程使用牵引绳并随身携带拾便袋与饮水。',
        badge_color: 'mint'
      },
      {
        id: 'grp_friendly_cafe',
        name: '魔都宠物友好咖啡地图',
        category: 'friendly_place',
        city_district: '上海市 · 静安区',
        description: '实时更新允许宠物入内的咖啡馆、公园与免预约友好餐厅清单。',
        member_count: 519,
        join_mode: 'open',
        joined: false,
        safety_tips: '入店前请确认疫苗齐备并照顾好毛孩子情绪，避免影响其他顾客。',
        badge_color: 'pink'
      }
    ],
    local_events: [
      {
        id: 'evt_binjiang_picnic',
        type: 'walk',
        title: '周末滨江草坪毛孩子阳光聚会',
        description: '面向同城猫猫狗狗的轻松草坪社交与摄影打卡活动，现场提供免费饮水站与手绘宠物贴纸纪念品。',
        city_district: '上海市 · 徐汇区',
        venue_hint: '滨江宠物友好草坪区（报名成功后群内发具体集合点）',
        event_time: daysAhead(2, 14, 30),
        pet_requirements: '已完成核心免疫（猫三联/犬多联+狂犬），无传染性皮肤病，非发情期。',
        safety_tips: '请全程佩戴合身胸背带/牵引绳或使用透气太空包；备好拾便袋、饮水碗；若宠物紧张请及时移至安静休息区。',
        audit_status: 'approved',
        max_participants: 25,
        cover_color: 'mint',
        created_at: nowIso
      },
      {
        id: 'evt_first_aid',
        type: 'workshop',
        title: '居家急救与冬季保暖养宠小课堂',
        description: '邀请执业兽医分享常见误食应急识别、基础外伤处理与猫狗冬季饮水技巧，可带毛孩子参与互动。',
        city_district: '上海市 · 静安区',
        venue_hint: '静安宠物友好社区活动室（仅展示区县，报名后推送门牌）',
        event_time: daysAhead(5, 15, 0),
        pet_requirements: '性格温和、能适应室内环境的宠物均可随行，建议携带疫苗本电子档案卡。',
        safety_tips: '本活动为科普交流性质，如宠物已有急性病症请直接前往专业宠物医院就诊。',
        audit_status: 'approved',
        max_participants: 30,
        cover_color: 'lavender',
        created_at: nowIso
      }
    ],
    event_participants: [],
    discussion_groups: [
      {
        id: 'dg_golden_shaded',
        name: '金渐层讨论组',
        breed_tag: '金渐层',
        species: 'cat',
        avatar_url: '/assets/mascot/cat_face_happy.png',
        description: '金渐层 / 英短铲屎官专属讨论组：交流玻璃胃换粮、爆毛护理、黑下巴清洁与体检经验。',
        creator_name: '团子麻麻',
        member_count: 328,
        joined: true,
        created_at: daysAgo(30, 10, 0)
      },
      {
        id: 'dg_border_collie',
        name: '边牧讨论组',
        breed_tag: '边牧',
        species: 'dog',
        avatar_url: '/assets/icons/daily_walk.png',
        description: '高智商边牧家长聚集地：分享飞盘放电攻略、日常训犬技巧、关节养护与同城遛狗搭子。',
        creator_name: '麦芽边牧爸',
        member_count: 256,
        joined: false,
        created_at: daysAgo(25, 11, 0)
      },
      {
        id: 'dg_pomeranian',
        name: '博美讨论组',
        breed_tag: '博美',
        species: 'dog',
        avatar_url: '/assets/mascot/cat_running.png',
        description: '小狐狸博美家长交流组：重点分享泪痕改善、蓬松毛发打理、髌骨保护与小型犬主粮测评。',
        creator_name: '雪球妈咪',
        member_count: 194,
        joined: false,
        created_at: daysAgo(20, 12, 0)
      },
      {
        id: 'dg_ragdoll',
        name: '布偶猫讨论组',
        breed_tag: '布偶猫',
        species: 'cat',
        avatar_url: '/assets/mascot/cat_pillow_rest.png',
        description: '仙女布偶家长经验群：长毛梳毛防打结、软便调理、肠胃益生菌与洗澡烘干攻略。',
        creator_name: '小茉家长',
        member_count: 215,
        joined: false,
        created_at: daysAgo(15, 14, 0)
      },
      {
        id: 'dg_corgi',
        name: '柯基讨论组',
        breed_tag: '柯基',
        species: 'dog',
        avatar_url: '/assets/icons/daily_feed.png',
        description: '短腿小柯基家长讨论组：体重控制防腰椎压力、换毛季除毛神器与每日遛弯打卡。',
        creator_name: '豆包爸爸',
        member_count: 289,
        joined: false,
        created_at: daysAgo(10, 15, 0)
      }
    ],
    discussion_messages: [
      {
        id: 'dmsg_01',
        group_id: 'dg_golden_shaded',
        author_id: 'user_momo',
        author_name: '金渐层大橘妈',
        author_avatar: '/assets/mascot/cat_face_calm.png',
        content: '分享一个小技巧：金渐层换季容易有轻微黑下巴，换陶瓷高脚碗 + 温盐水湿敷一周改善超明显！',
        image_url: null,
        created_at: hoursAgo(5)
      },
      {
        id: 'dmsg_02',
        group_id: 'dg_golden_shaded',
        author_id: 'user_demo',
        author_name: '团子麻麻',
        author_avatar: '/assets/mascot/cat_peeking.png',
        content: '太实用啦！我们家团子刚做完月度体内驱虫，顺便把黑下巴护理心得收藏进档案备注～',
        image_url: null,
        created_at: hoursAgo(2)
      },
      {
        id: 'dmsg_03',
        group_id: 'dg_border_collie',
        author_id: 'user_bc1',
        author_name: '麦芽边牧爸',
        author_avatar: '/assets/icons/daily_walk.png',
        content: '边牧每天光散步不够消耗精力，配合 15 分钟嗅闻垫 + 接飞盘，回家立马安静睡觉！',
        image_url: null,
        created_at: hoursAgo(8)
      },
      {
        id: 'dmsg_04',
        group_id: 'dg_pomeranian',
        author_id: 'user_pom1',
        author_name: '雪球妈咪',
        author_avatar: '/assets/mascot/cat_running.png',
        content: '博美一定要注意少让它从高沙发直接往下跳，客厅铺防滑垫能很好保护髌骨哦。',
        image_url: null,
        created_at: hoursAgo(6)
      },
      {
        id: 'dmsg_05',
        group_id: 'dg_ragdoll',
        author_id: 'user_rag1',
        author_name: '小茉家长',
        author_avatar: '/assets/mascot/cat_pillow_rest.png',
        content: '布偶换毛季每天用排梳顺毛 5 分钟，配合化毛膏基本不会吐毛球～',
        image_url: null,
        created_at: hoursAgo(4)
      },
      {
        id: 'dmsg_06',
        group_id: 'dg_corgi',
        author_id: 'user_cg1',
        author_name: '豆包爸爸',
        author_avatar: '/assets/icons/daily_feed.png',
        content: '柯基控制体重太关键了，我们现在每两周在成长档案里记录一次体重曲线，稳定在 10.2kg！',
        image_url: null,
        created_at: nowIso
      }
    ],
    collar_devices: buildSeedCollarDevices(nowIso),
    collar_tracks: buildSeedCollarTracks()
  };
}

function buildSeedCollarDevices(nowIso) {
  return [
    {
      pet_id: 'pet_tuanzi',
      collar_sn: 'MC-GPS-2026-8801',
      device_name: '毛孩子智能项圈 Pro · 奶酪黄',
      battery_pct: 88,
      signal_level: 4,
      online: true,
      lat: 31.18268,
      lng: 121.45876,
      address: '上海市徐汇区龙腾大道滨江宠物草坪东侧',
      fence_enabled: true,
      fence_lat: 31.1818,
      fence_lng: 121.4578,
      fence_radius_m: 300,
      heart_rate_bpm: 122,
      temperature_c: 38.4,
      resp_rate_rpm: 24,
      steps_today: 3480,
      sleep_hours: 13.5,
      activity_state: '草坪散步探索中',
      update_interval_sec: 300,
      updated_at: nowIso
    },
    {
      pet_id: 'pet_doubao',
      collar_sn: 'MC-GPS-2026-8802',
      device_name: '毛孩子智能项圈 Pro · 薄荷绿',
      battery_pct: 76,
      signal_level: 4,
      online: true,
      lat: 31.18332,
      lng: 121.45642,
      address: '上海市徐汇区滨江绿地飞盘草坪西侧',
      fence_enabled: true,
      fence_lat: 31.1818,
      fence_lng: 121.4578,
      fence_radius_m: 350,
      heart_rate_bpm: 96,
      temperature_c: 38.6,
      resp_rate_rpm: 22,
      steps_today: 6820,
      sleep_hours: 11.2,
      activity_state: '奔跑玩耍中',
      update_interval_sec: 300,
      updated_at: nowIso
    }
  ];
}

function buildSeedCollarTracks() {
  const minsAgo = (m) => formatIso(new Date(Date.now() - m * 60000));
  return [
    { id: 'trk_tz_1', pet_id: 'pet_tuanzi', lat: 31.18192, lng: 121.45792, heart_rate_bpm: 114, temperature_c: 38.3, recorded_at: minsAgo(25) },
    { id: 'trk_tz_2', pet_id: 'pet_tuanzi', lat: 31.18211, lng: 121.45814, heart_rate_bpm: 118, temperature_c: 38.3, recorded_at: minsAgo(18) },
    { id: 'trk_tz_3', pet_id: 'pet_tuanzi', lat: 31.18234, lng: 121.45836, heart_rate_bpm: 125, temperature_c: 38.4, recorded_at: minsAgo(12) },
    { id: 'trk_tz_4', pet_id: 'pet_tuanzi', lat: 31.18251, lng: 121.45859, heart_rate_bpm: 124, temperature_c: 38.4, recorded_at: minsAgo(6) },
    { id: 'trk_tz_5', pet_id: 'pet_tuanzi', lat: 31.18268, lng: 121.45876, heart_rate_bpm: 122, temperature_c: 38.4, recorded_at: minsAgo(1) },
    { id: 'trk_db_1', pet_id: 'pet_doubao', lat: 31.18205, lng: 121.4575, heart_rate_bpm: 88, temperature_c: 38.5, recorded_at: minsAgo(22) },
    { id: 'trk_db_2', pet_id: 'pet_doubao', lat: 31.18248, lng: 121.45712, heart_rate_bpm: 94, temperature_c: 38.5, recorded_at: minsAgo(14) },
    { id: 'trk_db_3', pet_id: 'pet_doubao', lat: 31.18296, lng: 121.45675, heart_rate_bpm: 102, temperature_c: 38.6, recorded_at: minsAgo(7) },
    { id: 'trk_db_4', pet_id: 'pet_doubao', lat: 31.18332, lng: 121.45642, heart_rate_bpm: 96, temperature_c: 38.6, recorded_at: minsAgo(1) }
  ];
}

function loadDb() {
  if (_memCache) return _memCache;
  if (typeof wx !== 'undefined' && typeof wx.getStorageSync === 'function') {
    try {
      const saved = wx.getStorageSync(STORAGE_KEY);
      if (saved && Array.isArray(saved.pets) && saved.pets.length > 0) {
        if (!Array.isArray(saved.collar_devices) || saved.collar_devices.length === 0) {
          saved.collar_devices = buildSeedCollarDevices(formatIso(new Date()));
        }
        if (!Array.isArray(saved.collar_tracks)) {
          saved.collar_tracks = buildSeedCollarTracks();
        }
        _memCache = saved;
        return _memCache;
      }
    } catch (e) {
      // ignore storage read error
    }
  }
  _memCache = buildSeedDb();
  // 首帧仅驻留内存，发生数据写入时再落盘，避免冷启动阻塞 wx.setStorageSync
  return _memCache;
}

function saveDb(db) {
  _memCache = db;
  if (typeof wx !== 'undefined' && typeof wx.setStorageSync === 'function') {
    try {
      wx.setStorageSync(STORAGE_KEY, db);
    } catch (e) {
      // ignore storage write error
    }
  }
}

function enrichPet(p) {
  const { age_months, age_label } = computeAgeLabel(p.birthday);
  return {
    ...p,
    age_months,
    age_label,
    allergies: Array.isArray(p.allergies) ? p.allergies : [],
    taboos: Array.isArray(p.taboos) ? p.taboos : [],
    card_public_fields: Array.isArray(p.card_public_fields) ? p.card_public_fields : [],
    experience_notes: Array.isArray(p.experience_notes) ? p.experience_notes : [],
    privacy_settings: p.privacy_settings || {
      default_record_visibility: 'private',
      default_hide_sensitive: true,
      allow_city_discovery: true,
      city_district: '上海市 · 徐汇区'
    }
  };
}

function buildPublicCard(pet) {
  const pub = new Set(pet.card_public_fields || []);
  return {
    id: pet.id,
    avatar_url: pet.avatar_url,
    name: pub.has('name') ? pet.name : '匿名毛孩子',
    species: pub.has('species') ? pet.species : null,
    breed: pub.has('breed') ? pet.breed : '保密品种',
    gender: pub.has('gender') ? pet.gender : null,
    age_label: pub.has('age') ? pet.age_label : null,
    weight_kg: pub.has('weight_kg') ? pet.weight_kg : null,
    neutered: pub.has('neutered') ? pet.neutered : null,
    vaccine_status: pub.has('vaccine_status') ? pet.vaccine_status : '仅自己可见',
    allergies: pub.has('allergies') ? pet.allergies : [],
    taboos: pub.has('taboos') ? pet.taboos : []
  };
}

function buildPublicSummary(pet) {
  const pub = new Set(pet.card_public_fields || []);
  return {
    pet_id: pet.id,
    name: pub.has('name') ? pet.name : '匿名毛孩子',
    breed: pub.has('breed') ? pet.breed : '保密品种',
    age_label: pub.has('age') ? pet.age_label : null,
    weight_kg: pub.has('weight_kg') ? pet.weight_kg : null,
    vaccine_status: pub.has('vaccine_status') ? pet.vaccine_status : null
  };
}

function parseQuery(pathWithQuery) {
  const idx = pathWithQuery.indexOf('?');
  const path = idx === -1 ? pathWithQuery : pathWithQuery.slice(0, idx);
  const query = {};
  if (idx !== -1) {
    const raw = pathWithQuery.slice(idx + 1);
    raw.split('&').forEach((pair) => {
      if (!pair) return;
      const eq = pair.indexOf('=');
      const k = eq === -1 ? pair : pair.slice(0, eq);
      const v = eq === -1 ? '' : pair.slice(eq + 1);
      query[decodeURIComponent(k)] = decodeURIComponent(v);
    });
  }
  return { path, query };
}

function computeNextCycleIso(baseIso, repeatRule, repeatDays) {
  const base = new Date();
  if (baseIso && baseIso.length >= 16) {
    const hh = parseInt(baseIso.slice(11, 13), 10);
    const mm = parseInt(baseIso.slice(14, 16), 10);
    if (!isNaN(hh) && !isNaN(mm)) base.setHours(hh, mm, 0, 0);
  } else {
    base.setHours(19, 0, 0, 0);
  }
  let addDays = 0;
  if (repeatRule === 'daily') addDays = 1;
  else if (repeatRule === 'weekly') addDays = repeatDays || 7;
  else if (repeatRule === 'monthly') addDays = repeatDays || 30;
  else if (repeatRule === 'yearly') addDays = 365;
  else if (repeatRule === 'custom_days' && repeatDays > 0) addDays = repeatDays;
  else return null;
  return formatIso(new Date(base.getTime() + addDays * 86400000));
}

function runOfflineAiTriage(pet, symptoms, text, imageUrls) {
  const ep = enrichPet(pet);
  const syms = Array.isArray(symptoms) ? symptoms : [];
  const desc = (text || '').trim();
  const imgs = Array.isArray(imageUrls) ? imageUrls : [];
  const speciesLabel = ep.species === 'cat' ? '猫咪' : (ep.species === 'dog' ? '狗狗' : '宠物');

  const snapshot = {
    pet_id: ep.id,
    name: ep.name,
    species: ep.species,
    species_label: speciesLabel,
    breed: ep.breed,
    gender: ep.gender,
    age_months: ep.age_months,
    age_label: ep.age_label,
    weight_kg: ep.weight_kg,
    neutered: ep.neutered,
    vaccine_status: ep.vaccine_status,
    allergies: ep.allergies,
    taboos: ep.taboos
  };

  // 前置 + 后置高危红线硬拦截
  const combined = `${syms.join(' ')} ${desc}`;
  const matchedRed = [];
  for (const [regex, label] of RED_LINE_RULES) {
    if (regex.test(combined) && !matchedRed.includes(label)) {
      matchedRed.push(label);
    }
  }

  if (matchedRed.length > 0) {
    const reasonsText = matchedRed.join('、');
    return {
      snapshot,
      result: {
        risk_level: 'red',
        risk_label: '紧急送医',
        headline: `紧急送医 · 高危红线预警（${matchedRed[0]}）`,
        possible_causes: [
          `检测到高危急症信号【${reasonsText}】，对于 ${ep.breed}（${ep.weight_kg}kg）高度怀疑急性中毒、内出血、急性泌尿道梗阻或心肺神经危象`,
          '此类急症进展极快、黄金救治窗口极短，必须立即由执业兽医进行现场急救与血检/影像评估'
        ],
        home_care_steps: [
          `【禁止盲目居家观察或偏方催吐】请立即出发前往最近的 24 小时宠物急诊医院，途中提前致电告知症状（${reasonsText}）与体重（${ep.weight_kg}kg）`,
          '【平稳保暖转运】使用航空箱或柔软毛毯平托，保持侧卧呼吸道通畅，切勿强行灌水或喂食人类药物',
          `【携带就诊凭证】出示「${ep.name}」宠物档案卡，并带上可疑误食物包装或现场照片供兽医快速判读`
        ],
        red_flags: [`已触发高危红线【${reasonsText}】：请分秒必争立即送医急诊！`],
        suggested_followup_hours: 1,
        disclaimer: DISCLAIMER,
        red_line_triggered: true,
        matched_red_keywords: matchedRed,
        is_fallback: true,
        suggested_product_ids: []
      }
    };
  }

  const symSet = new Set(syms);
  const amberHit = AMBER_TRIGGERS.some((w) => desc.includes(w));
  const isAmber =
    symSet.size >= 2 ||
    amberHit ||
    (symSet.has('呕吐') && symSet.has('精神差')) ||
    (symSet.has('不爱吃') && symSet.has('精神差')) ||
    (ep.age_months <= 4 && symSet.size >= 1);

  const possibleCauses = [];
  const homeSteps = [];
  const redFlags = [];
  const productIds = [];

  if (symSet.has('软便') || desc.includes('软便') || desc.includes('拉稀')) {
    const allergyHint = ep.allergies.length ? `（注意档案标注对「${ep.allergies.join('、')}」敏感）` : '';
    possibleCauses.push(`近期换粮过渡偏快、误食零食或饮食敏感引起的一过性肠胃波动${allergyHint}`);
    possibleCauses.push('环境温差或腹部受凉导致的肠道蠕动加快，或驱虫周期临近');
    homeSteps.push('建议少食多餐、暂停零食与冻干，仅喂食熟悉的主粮并提供干净温水');
    homeSteps.push(`按 ${ep.weight_kg}kg 体重适量补充宠物专用益生菌，并拍照记录接下来 12 小时的排便成形度`);
    redFlags.push('出现以下情况立即送医：24小时内水样腹泻超过 3 次、便中带血、频繁呕吐或明显萎靡');
    productIds.push('prod_pet_probiotic_01');
  }
  if (symSet.has('呕吐') || desc.includes('吐')) {
    possibleCauses.push(
      ep.species === 'cat'
        ? '进食过快、吐毛球刺激或空腹时间过长引起的胃部反流'
        : '进食过快、误舔异物碎屑或轻度急性胃肠刺激'
    );
    homeSteps.push('若仅偶发 1 次且精神良好，可短暂停食 4-6 小时（少量多次供水），之后以易消化少量主粮试喂');
    homeSteps.push('拍照记录呕吐物颜色与形态（未消化粮/毛团/黄水），以便必要时向兽医展示');
    redFlags.push('出现以下情况立即送医：6小时内连续呕吐≥3次、呕吐物带血或咖啡渣样、伴随腹痛弓背或拒水');
  }
  if (symSet.has('精神差') || desc.includes('没精神') || desc.includes('嗜睡')) {
    possibleCauses.push(`${ep.breed}（${ep.age_label}）可能存在轻度应激、睡眠不足或早期不适`);
    homeSteps.push('提供安静温暖的独立休息区，减少打扰，观察安静时呼吸频率（正常一般＜30次/分）与饮水排尿量');
    redFlags.push('出现以下情况立即送医：持续嗜睡叫不应、体温异常或完全不进食饮水超过 12-24 小时');
  }
  if (symSet.has('皮肤红疹') || desc.includes('红疹') || desc.includes('掉毛') || desc.includes('挠')) {
    possibleCauses.push('环境尘螨/食物蛋白接触性过敏、局部潮湿闷热或体外寄生虫叮咬');
    homeSteps.push('佩戴伊丽莎白圈防止过度舔舐抓破继发感染，保持患处干燥透气，勿随意涂抹人类药膏');
    homeSteps.push('核对最近一次体外驱虫时间，并拍照记录红疹范围变化便于对比');
    redFlags.push('出现以下情况立即送医：红疹迅速扩散、局部化脓渗液、剧烈瘙痒导致破溃或面部肿胀');
  }
  if (symSet.has('打喷嚏') || desc.includes('喷嚏') || desc.includes('流鼻涕')) {
    possibleCauses.push('灰尘、香薰/猫砂粉尘刺激，或气温骤降引发的轻度上呼吸道反应');
    homeSteps.push('暂时停用香薰/刺激性清洁剂，注意室内保暖与湿度（45%-55%），用温湿纱布轻拭眼鼻分泌物');
    redFlags.push('出现以下情况立即送医：鼻涕转为黄绿色浓涕、频繁咳嗽、眼结膜明显红肿或出现张口呼吸');
  }
  if (symSet.has('不爱吃') || desc.includes('挑食') || desc.includes('食欲')) {
    possibleCauses.push('换粮不适应、口腔牙龈轻微不适，或短期消化偏慢、情绪应激');
    homeSteps.push('尝试将主粮微温加热提升香气，检查口腔是否有异味或流涎，并记录 12 小时实际进食量');
    redFlags.push('出现以下情况立即送医：猫咪超过 24 小时完全拒食（警惕脂肪肝风险）或伴随呕吐、躲藏');
  }

  if (!possibleCauses.length) {
    possibleCauses.push(`结合「${ep.name}」（${ep.breed} · ${ep.age_label} · ${ep.weight_kg}kg）档案，目前倾向轻微一过性饮食或生活节律波动`);
    homeSteps.push('保持清淡规律喂养与充足洁净饮水，观察近 12 小时的进食、排便、排尿与精神活跃度');
    redFlags.push('出现以下情况立即送医：症状持续加重超过 24 小时、精神急剧恶化或频繁吐泻');
  }
  if (imgs.length) {
    homeSteps.push(`已接收 ${imgs.length} 张症状实拍图，存入健康档案后可在复查或就诊时直观对比变化`);
  }

  const riskLevel = isAmber ? 'amber' : 'green';
  const riskLabel = isAmber ? '建议近期就医' : '居家观察';
  const primarySym = syms.length ? syms.slice(0, 2).join('、') : (isAmber ? '复合症状' : '轻度不适');
  const headline = `${riskLabel} · ${riskLevel === 'green' ? '轻度' : ''}${primarySym}`;
  if (riskLevel === 'amber') {
    homeSteps.unshift(`存在多症状并发或持续趋势，建议 24 小时内预约附近宠物医院检查（可携带「${ep.name}」电子档案卡）`);
  }

  return {
    snapshot,
    result: {
      risk_level: riskLevel,
      risk_label: riskLabel,
      headline,
      possible_causes: possibleCauses.slice(0, 3),
      home_care_steps: homeSteps.slice(0, 4),
      red_flags: redFlags.slice(0, 2),
      suggested_followup_hours: riskLevel === 'amber' ? 6 : 12,
      disclaimer: DISCLAIMER,
      red_line_triggered: false,
      matched_red_keywords: [],
      is_fallback: true,
      suggested_product_ids: productIds
    }
  };
}

function enrichPost(db, p) {
  const comments = db.comments
    .filter((c) => c.post_id === p.id)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  let petSummary = null;
  if (p.pet_id) {
    const pet = db.pets.find((x) => x.id === p.pet_id);
    if (pet) petSummary = buildPublicSummary(enrichPet(pet));
  }
  return {
    ...p,
    pet_public_summary: petSummary,
    city_district: p.show_location ? p.city_district : null,
    medical_disclaimer: p.has_medical_tip
      ? '经验交流仅供参考，涉及宠物用药与异常病症请咨询执业兽医。'
      : null,
    comments
  };
}

function enrichEvent(db, ev) {
  const parts = db.event_participants
    .filter((ep) => ep.event_id === ev.id)
    .map((ep) => {
      const pet = db.pets.find((p) => p.id === ep.pet_id) || {};
      return {
        id: ep.id,
        pet_id: ep.pet_id,
        pet_name: pet.name || '毛孩子',
        pet_breed: pet.breed || '',
        pet_avatar: pet.avatar_url || '/assets/mascot/cat_peeking.png',
        checked_in: Boolean(ep.checked_in),
        checkin_photo: ep.checkin_photo || null,
        checkin_note: ep.checkin_note || null,
        checkin_at: ep.checkin_at || null
      };
    });
  return { ...ev, participant_count: parts.length, participants: parts };
}

function enrichDiscussionGroup(db, g) {
  const msgs = db.discussion_messages
    .filter((m) => m.group_id === g.id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const latest = msgs[0]
    ? { author_name: msgs[0].author_name, content: msgs[0].content, created_at: msgs[0].created_at }
    : null;
  return {
    ...g,
    joined: Boolean(g.joined),
    message_count: msgs.length,
    latest_message: latest
  };
}

function calcDistanceMeters(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return Math.round(2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a))));
}

function fmtDist(m) {
  return m < 1000 ? `${m} 米` : `${(m / 1000).toFixed(2)} 公里`;
}

function ensureCollarDevice(db, pet) {
  if (!Array.isArray(db.collar_devices)) db.collar_devices = buildSeedCollarDevices(formatIso(new Date()));
  if (!Array.isArray(db.collar_tracks)) db.collar_tracks = buildSeedCollarTracks();
  let dev = db.collar_devices.find((d) => d.pet_id === pet.id);
  if (!dev) {
    const nowIso = formatIso(new Date());
    const isDog = pet.species === 'dog';
    dev = {
      pet_id: pet.id,
      collar_sn: `MC-GPS-${String(pet.id).slice(-4).toUpperCase()}`,
      device_name: '毛孩子智能项圈 Pro',
      battery_pct: 92,
      signal_level: 4,
      online: true,
      lat: 31.1818 + (isDog ? 0.00095 : 0.00082),
      lng: 121.4578 + (isDog ? -0.00088 : 0.00092),
      address: '上海市徐汇区滨江宠物友好草坪附近',
      fence_enabled: true,
      fence_lat: 31.1818,
      fence_lng: 121.4578,
      fence_radius_m: 300,
      heart_rate_bpm: isDog ? 95 : 120,
      temperature_c: 38.4,
      resp_rate_rpm: 23,
      steps_today: 2150,
      sleep_hours: 12.8,
      activity_state: '安全区休息中',
      updated_at: nowIso
    };
    db.collar_devices.push(dev);
    db.collar_tracks.push({
      id: newId('trk'),
      pet_id: pet.id,
      lat: dev.lat,
      lng: dev.lng,
      heart_rate_bpm: dev.heart_rate_bpm,
      temperature_c: dev.temperature_c,
      recorded_at: nowIso
    });
    saveDb(db);
  }
  return dev;
}

function buildCollarResponse(db, pet, dev, ownerLat, ownerLng) {
  const INTERVAL_META = {
    60: { label: '1min', mode: '高频实时追踪', battery_days: 2 },
    300: { label: '5min', mode: '平衡推荐', battery_days: 5 },
    600: { label: '10min', mode: '日常省电', battery_days: 7 },
    1800: { label: '30min', mode: '长效守护', battery_days: 12 },
    3600: { label: '1h', mode: '超长待机', battery_days: 18 }
  };
  const intervalSec = Number(dev.update_interval_sec) || 300;
  const ivMeta = INTERVAL_META[intervalSec] || INTERVAL_META[300];
  const oLat = ownerLat !== null && ownerLat !== undefined && !isNaN(Number(ownerLat)) ? Number(ownerLat) : Number(dev.fence_lat);
  const oLng = ownerLng !== null && ownerLng !== undefined && !isNaN(Number(ownerLng)) ? Number(ownerLng) : Number(dev.fence_lng);
  const distM = calcDistanceMeters(oLat, oLng, Number(dev.lat), Number(dev.lng));
  const walkMin = Math.max(1, Math.round(distM / 72));
  const fenceDistM = calcDistanceMeters(Number(dev.fence_lat), Number(dev.fence_lng), Number(dev.lat), Number(dev.lng));
  const isOutside = Boolean(dev.fence_enabled) && fenceDistM > Number(dev.fence_radius_m);

  const alerts = [];
  if (isOutside) {
    alerts.push(`电子围栏提醒：「${pet.name}」已超出安全区（距围栏中心 ${fenceDistM} 米）`);
  }
  if (Number(dev.temperature_c) > 39.3) alerts.push(`体温偏高（${Number(dev.temperature_c).toFixed(1)}°C）`);
  if (Number(dev.battery_pct) <= 15) alerts.push(`项圈电量偏低（${dev.battery_pct}%）`);

  const track = (db.collar_tracks || [])
    .filter((t) => t.pet_id === pet.id)
    .sort((a, b) => a.recorded_at.localeCompare(b.recorded_at))
    .slice(-12);

  return {
    pet_id: pet.id,
    pet_name: pet.name,
    pet_breed: pet.breed,
    pet_species: pet.species,
    pet_avatar: pet.avatar_url,
    device: {
      collar_sn: dev.collar_sn,
      device_name: dev.device_name,
      battery_pct: dev.battery_pct,
      signal_level: dev.signal_level,
      online: Boolean(dev.online),
      activity_state: dev.activity_state,
      update_interval_sec: intervalSec,
      update_interval_label: ivMeta.label,
      update_interval_mode: ivMeta.mode,
      estimated_battery_days: ivMeta.battery_days,
      next_update_at: formatIso(new Date(Date.now() + intervalSec * 1000)),
      updated_at: dev.updated_at
    },
    location: {
      lat: Number(dev.lat),
      lng: Number(dev.lng),
      address: dev.address,
      coord_type: 'gcj02'
    },
    owner_location: { lat: oLat, lng: oLng },
    distance_m: distM,
    distance_label: fmtDist(distM),
    walk_minutes: walkMin,
    distance_source: 'haversine',
    fence: {
      enabled: Boolean(dev.fence_enabled),
      lat: Number(dev.fence_lat),
      lng: Number(dev.fence_lng),
      radius_m: Number(dev.fence_radius_m),
      distance_to_center_m: fenceDistM,
      is_outside: isOutside
    },
    vitals: {
      heart_rate_bpm: Number(dev.heart_rate_bpm),
      heart_rate_range: pet.species === 'cat' ? '110-160' : '70-120',
      temperature_c: Number(Number(dev.temperature_c).toFixed(1)),
      temperature_range: '38.0-39.2',
      resp_rate_rpm: Number(dev.resp_rate_rpm),
      resp_rate_range: '15-30',
      steps_today: Number(dev.steps_today),
      sleep_hours: Number(Number(dev.sleep_hours).toFixed(1))
    },
    health_status: isOutside ? 'alert' : (alerts.length ? 'attention' : 'normal'),
    health_alerts: alerts,
    track,
    map_provider: 'tencent_map',
    tencent_map_configured: false
  };
}

function handle(method, pathWithQuery, data) {
  const db = loadDb();
  const m = (method || 'GET').toUpperCase();
  const body = data || {};
  const { path, query } = parseQuery(pathWithQuery);
  const nowIso = formatIso(new Date());

  // ---------- PETS ----------
  if (m === 'GET' && path === '/api/pets') {
    return { items: db.pets.map(enrichPet) };
  }

  if (m === 'POST' && path === '/api/pets') {
    const petId = newId('pet');
    const name = (body.name || '团子').trim();
    const weightKg = Number(body.weight_kg) || 4.5;
    const pet = {
      id: petId,
      owner_id: body.owner_id || 'user_demo',
      name,
      species: body.species || 'cat',
      breed: (body.breed || '金渐层').trim(),
      gender: body.gender || 'female',
      birthday: body.birthday || '2025-07-01',
      weight_kg: weightKg,
      neutered: Boolean(body.neutered),
      avatar_url: body.avatar_url || '/assets/mascot/cat_archive_box.png',
      vaccine_status: body.vaccine_status || '疫苗已齐',
      allergies: Array.isArray(body.allergies) ? body.allergies : [],
      taboos: Array.isArray(body.taboos) ? body.taboos : [],
      card_public_fields: Array.isArray(body.card_public_fields)
        ? body.card_public_fields
        : ['name', 'species', 'breed', 'gender', 'age', 'weight_kg', 'neutered', 'vaccine_status'],
      experience_notes: [],
      privacy_settings: {
        default_record_visibility: 'private',
        default_hide_sensitive: true,
        allow_city_discovery: true,
        city_district: '上海市 · 徐汇区'
      },
      created_at: nowIso,
      updated_at: nowIso
    };
    db.pets.push(pet);
    db.records.unshift({
      id: newId('rec'),
      pet_id: petId,
      category: 'growth',
      sub_type: '建档纪念',
      title: `欢迎「${name}」加入绘本宠档`,
      photos: [],
      note: `完成首张电子宠物档案卡创建，初始体重 ${weightKg}kg。`,
      amount: null,
      weight_kg: weightKg,
      medication_name: null,
      occurred_at: nowIso,
      visibility: 'private',
      hide_sensitive: true,
      source: 'manual',
      linked_product_id: null,
      created_at: nowIso
    });
    let firstReminderId = null;
    if (body.create_first_reminder) {
      firstReminderId = newId('rem');
      db.reminders.push({
        id: firstReminderId,
        pet_id: petId,
        source_type: 'cycle',
        title: body.first_reminder_title || '体内外驱虫提醒',
        type: 'deworming',
        next_trigger_at: daysAhead(7, 19, 0),
        repeat_rule: 'monthly',
        repeat_days: 30,
        advance_minutes: 30,
        dnd_range: '22:00-08:00',
        timezone: 'Asia/Shanghai',
        status: 'pending',
        skip_reason: null,
        notes: '建档时开启的首条周期守护提醒，完成后将自动推算 30 天后下期。',
        created_at: nowIso,
        updated_at: nowIso
      });
    }
    saveDb(db);
    return { pet: enrichPet(pet), first_reminder_id: firstReminderId };
  }

  let match;
  if ((match = path.match(/^\/api\/pets\/([^/]+)\/card$/)) && m === 'GET') {
    const pet = db.pets.find((p) => p.id === match[1]) || db.pets[0];
    if (!pet) throw new Error('未找到该宠物档案');
    const ep = enrichPet(pet);
    const publicCard = buildPublicCard(ep);
    if (query.view === 'public') {
      return { view: 'public', card: publicCard, public_fields: ep.card_public_fields };
    }
    const recentHealth = db.records
      .filter((r) => r.pet_id === ep.id && r.category === 'health')
      .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at))
      .slice(0, 3);
    return { view: 'owner', pet: ep, public_preview: publicCard, recent_health: recentHealth };
  }

  if ((match = path.match(/^\/api\/pets\/([^/]+)\/stats$/)) && m === 'GET') {
    const pet = db.pets.find((p) => p.id === match[1]) || db.pets[0];
    if (!pet) return { companion_days: 1, record_count: 0, sticker_count: 6, pending_reminders: 0, overdue_reminders: 0, experience_notes_count: 0 };
    const petId = pet.id;
    const recordCount = db.records.filter((r) => r.pet_id === petId).length;
    const aiCount = db.triage_logs.filter((t) => t.pet_id === petId).length;
    const checkinCount = db.event_participants.filter((e) => e.pet_id === petId && e.checked_in).length;
    const doneRem = db.reminders.filter((r) => r.pet_id === petId && r.status === 'done').length;
    const pendingRem = db.reminders.filter((r) => r.pet_id === petId && ['pending', 'overdue', 'snoozed', 'triggered'].includes(r.status)).length;
    const overdueRem = db.reminders.filter((r) => r.pet_id === petId && r.status === 'overdue').length;
    const createdMs = Date.parse((pet.created_at || '').slice(0, 10)) || Date.now();
    const companionDays = Math.max(1, Math.floor((Date.now() - createdMs) / 86400000));
    const notesCount = (pet.experience_notes || []).length;
    return {
      pet_id: petId,
      companion_days: companionDays,
      record_count: recordCount,
      sticker_count: 6 + Math.min(30, recordCount + aiCount + checkinCount + doneRem + notesCount),
      pending_reminders: pendingRem,
      overdue_reminders: overdueRem,
      experience_notes_count: notesCount
    };
  }

  if ((match = path.match(/^\/api\/pets\/([^/]+)\/weight-trend$/)) && m === 'GET') {
    const pet = db.pets.find((p) => p.id === match[1]) || db.pets[0];
    if (!pet) return { pet_id: match[1], current_weight_kg: 4.5, points: [] };
    const pts = db.records
      .filter((r) => r.pet_id === pet.id && r.weight_kg !== null && r.weight_kg !== undefined)
      .sort((a, b) => a.occurred_at.localeCompare(b.occurred_at))
      .map((r) => ({
        date: r.occurred_at.slice(0, 10),
        label: r.occurred_at.slice(5, 10).replace('-', '.'),
        weight_kg: Number(r.weight_kg),
        title: r.title
      }));
    if (!pts.length) {
      const td = formatDate(new Date());
      pts.push({ date: td, label: td.slice(5).replace('-', '.'), weight_kg: Number(pet.weight_kg), title: '当前档案体重' });
    }
    return { pet_id: pet.id, current_weight_kg: pet.weight_kg, points: pts };
  }

  if ((match = path.match(/^\/api\/pets\/([^/]+)$/)) && m === 'PATCH') {
    const pet = db.pets.find((p) => p.id === match[1]);
    if (!pet) throw new Error('未找到该宠物档案');
    const keys = ['name', 'species', 'breed', 'gender', 'birthday', 'weight_kg', 'neutered', 'avatar_url', 'vaccine_status', 'allergies', 'taboos', 'card_public_fields'];
    keys.forEach((k) => {
      if (body[k] !== undefined) pet[k] = body[k];
    });
    if (body.privacy_settings && typeof body.privacy_settings === 'object') {
      pet.privacy_settings = { ...(pet.privacy_settings || {}), ...body.privacy_settings };
    }
    pet.updated_at = nowIso;
    saveDb(db);
    return enrichPet(pet);
  }

  // ---------- RECORDS ----------
  if (m === 'GET' && path === '/api/records') {
    let items = db.records.slice();
    if (query.pet_id) items = items.filter((r) => r.pet_id === query.pet_id);
    if (query.category && query.category !== 'all') items = items.filter((r) => r.category === query.category);
    items.sort((a, b) => b.occurred_at.localeCompare(a.occurred_at));
    const groupedMap = {};
    items.forEach((item) => {
      const ym = (item.occurred_at || '').slice(0, 7);
      const parts = ym.split('-');
      const label = parts.length === 2 ? `${parts[0]}年${parseInt(parts[1], 10)}月` : '近期记录';
      if (!groupedMap[label]) groupedMap[label] = [];
      groupedMap[label].push(item);
    });
    const timeline_groups = Object.keys(groupedMap).map((k) => ({ month: k, records: groupedMap[k] }));
    return { items, timeline_groups };
  }

  if (m === 'POST' && path === '/api/records') {
    const pet = db.pets.find((p) => p.id === body.pet_id) || db.pets[0];
    if (!pet) throw new Error('未找到对应宠物档案');
    const recId = newId('rec');
    const subType = body.sub_type || '日常记录';
    const parts = [subType];
    if (body.medication_name) parts.push(body.medication_name);
    if (body.weight_kg) parts.push(`体重${body.weight_kg}kg`);
    const title = (body.title || '').trim() || parts.join(' · ');
    const record = {
      id: recId,
      pet_id: pet.id,
      category: body.category || 'care',
      sub_type: subType,
      title,
      photos: Array.isArray(body.photos) ? body.photos : [],
      note: (body.note || '').trim(),
      amount: body.amount !== undefined ? body.amount : null,
      weight_kg: body.weight_kg !== undefined ? body.weight_kg : null,
      medication_name: body.medication_name || null,
      occurred_at: body.occurred_at || nowIso,
      visibility: body.visibility || 'private',
      hide_sensitive: body.hide_sensitive !== false,
      source: body.source || 'manual',
      linked_product_id: body.linked_product_id || null,
      created_at: nowIso
    };
    db.records.unshift(record);
    if (record.weight_kg !== null && !isNaN(Number(record.weight_kg))) {
      pet.weight_kg = Number(record.weight_kg);
      pet.updated_at = nowIso;
    }

    let nextReminder = null;
    if (body.auto_create_next_reminder) {
      const days = Number(body.next_reminder_days) || 30;
      const rem = {
        id: newId('rem'),
        pet_id: pet.id,
        source_type: 'cycle',
        title: body.next_reminder_title || `下次${subType}`,
        type: subType.includes('驱虫') ? 'deworming' : 'custom',
        next_trigger_at: daysAhead(days, 19, 0),
        repeat_rule: 'custom_days',
        repeat_days: days,
        advance_minutes: 30,
        dnd_range: '22:00-08:00',
        timezone: 'Asia/Shanghai',
        status: 'pending',
        skip_reason: null,
        notes: `由「${title}」打卡自动推算 +${days} 天生成`,
        created_at: nowIso,
        updated_at: nowIso
      };
      db.reminders.push(rem);
      nextReminder = { id: rem.id, title: rem.title, next_trigger_at: rem.next_trigger_at };
    }

    let syncedPost = null;
    if (body.sync_to_post) {
      const postId = newId('post');
      const hideSens = body.hide_sensitive !== false;
      const content = hideSens
        ? `带「${pet.name}」完成了今日【${subType}】打卡，已自动沉淀至成长档案～（已隐藏价格与病历明细）`
        : `「${pet.name}」完成了【${subType}】。${record.note}`;
      db.posts.unshift({
        id: postId,
        author_id: 'user_demo',
        author_name: `${pet.name}的铲屎官`,
        author_avatar: pet.avatar_url,
        pet_id: pet.id,
        post_type: 'daily',
        title: `${pet.name} · ${subType}打卡`,
        content,
        images: record.photos,
        city_district: (pet.privacy_settings && pet.privacy_settings.city_district) || '上海市 · 徐汇区',
        show_location: false,
        linked_record_id: recId,
        linked_product_id: null,
        has_medical_tip: record.category === 'health',
        audit_status: 'approved',
        likes_count: 0,
        created_at: nowIso
      });
      syncedPost = { id: postId, content, hide_sensitive: hideSens };
    }
    saveDb(db);
    return { record, next_reminder: nextReminder, synced_post: syncedPost };
  }

  // ---------- REMINDERS ----------
  if (m === 'GET' && path === '/api/reminders') {
    let items = db.reminders.slice();
    if (query.pet_id) items = items.filter((r) => r.pet_id === query.pet_id);
    if (query.status && query.status !== 'all') items = items.filter((r) => r.status === query.status);
    const rank = { overdue: 0, triggered: 1, pending: 2, snoozed: 3 };
    items.sort((a, b) => {
      const ra = rank[a.status] !== undefined ? rank[a.status] : 4;
      const rb = rank[b.status] !== undefined ? rank[b.status] : 4;
      if (ra !== rb) return ra - rb;
      return (a.next_trigger_at || '').localeCompare(b.next_trigger_at || '');
    });
    const active = items.filter((r) => ['pending', 'triggered', 'snoozed', 'overdue'].includes(r.status));
    const overdue = items.filter((r) => r.status === 'overdue');
    return {
      items,
      active_count: active.length,
      overdue_count: overdue.length,
      next_up: active[0] || null
    };
  }

  if (m === 'POST' && path === '/api/reminders') {
    const rem = {
      id: newId('rem'),
      pet_id: body.pet_id,
      source_type: body.source_type || 'manual',
      title: (body.title || '照护提醒').trim(),
      type: body.type || 'custom',
      next_trigger_at: body.next_trigger_at || daysAhead(1, 19, 0),
      repeat_rule: body.repeat_rule || 'monthly',
      repeat_days: Number(body.repeat_days) || 30,
      advance_minutes: Number(body.advance_minutes) || 30,
      dnd_range: body.dnd_range || '22:00-08:00',
      timezone: body.timezone || 'Asia/Shanghai',
      status: 'pending',
      skip_reason: null,
      notes: (body.notes || '').trim(),
      created_at: nowIso,
      updated_at: nowIso
    };
    db.reminders.push(rem);
    saveDb(db);
    return { reminder: rem };
  }

  if ((match = path.match(/^\/api\/reminders\/([^/]+)\/action$/)) && m === 'POST') {
    const rem = db.reminders.find((r) => r.id === match[1]);
    if (!rem) throw new Error('未找到该提醒');
    const pet = db.pets.find((p) => p.id === rem.pet_id) || db.pets[0];
    let createdRecord = null;
    let nextReminder = null;
    let syncedPost = null;

    if (body.action === 'complete') {
      rem.status = 'done';
      rem.updated_at = nowIso;
      const category = ['deworming', 'vaccine', 'followup'].includes(rem.type) ? 'health' : 'care';
      const subType = ['deworming', 'vaccine'].includes(rem.type)
        ? '驱虫疫苗'
        : (rem.type === 'followup' ? '复查观察' : rem.title);
      const tParts = [`完成${rem.title}`];
      if (body.medication_name) tParts.push(body.medication_name);
      if (body.weight_kg) tParts.push(`体重${body.weight_kg}kg`);
      createdRecord = {
        id: newId('rec'),
        pet_id: rem.pet_id,
        category,
        sub_type: subType,
        title: tParts.join('，'),
        photos: Array.isArray(body.photos) ? body.photos : [],
        note: (body.note || '').trim() || `已完成提醒「${rem.title}」`,
        amount: body.amount || null,
        weight_kg: body.weight_kg || null,
        medication_name: body.medication_name || null,
        occurred_at: nowIso,
        visibility: 'private',
        hide_sensitive: body.hide_sensitive !== false,
        source: 'reminder',
        linked_product_id: null,
        created_at: nowIso
      };
      db.records.unshift(createdRecord);
      if (body.weight_kg && pet) {
        pet.weight_kg = Number(body.weight_kg);
        pet.updated_at = nowIso;
      }

      const nextIso = computeNextCycleIso(rem.next_trigger_at, rem.repeat_rule, rem.repeat_days);
      if (nextIso) {
        nextReminder = {
          ...rem,
          id: newId('rem'),
          source_type: 'cycle',
          next_trigger_at: nextIso,
          status: 'pending',
          skip_reason: null,
          created_at: nowIso,
          updated_at: nowIso
        };
        db.reminders.push(nextReminder);
      }

      if (body.sync_to_post && pet) {
        const postId = newId('post');
        const content = `按时帮「${pet.name}」完成了【${rem.title}】打卡，系统已自动入档并安排好下次提醒～（已隐藏价格与病历明细）`;
        db.posts.unshift({
          id: postId,
          author_id: 'user_demo',
          author_name: `${pet.name}的铲屎官`,
          author_avatar: pet.avatar_url,
          pet_id: pet.id,
          post_type: 'daily',
          title: `${pet.name} · ${rem.title}打卡`,
          content,
          images: [],
          city_district: '上海市 · 徐汇区',
          show_location: false,
          linked_record_id: createdRecord.id,
          linked_product_id: null,
          has_medical_tip: category === 'health',
          audit_status: 'approved',
          likes_count: 0,
          created_at: nowIso
        });
        syncedPost = { id: postId, content, hide_sensitive: body.hide_sensitive !== false };
      }
    } else if (body.action === 'snooze') {
      const mins = Number(body.snooze_minutes) || 60;
      rem.status = 'snoozed';
      rem.next_trigger_at = formatIso(new Date(Date.now() + mins * 60000));
      rem.updated_at = nowIso;
    } else if (body.action === 'skip') {
      rem.status = 'skipped';
      rem.skip_reason = body.skip_reason || '本次暂缓跳过';
      rem.updated_at = nowIso;
      const nextIso = computeNextCycleIso(rem.next_trigger_at, rem.repeat_rule, rem.repeat_days);
      if (nextIso) {
        nextReminder = {
          ...rem,
          id: newId('rem'),
          source_type: 'cycle',
          next_trigger_at: nextIso,
          status: 'pending',
          skip_reason: null,
          created_at: nowIso,
          updated_at: nowIso
        };
        db.reminders.push(nextReminder);
      }
    } else if (body.action === 'cancel') {
      rem.status = 'canceled';
      rem.updated_at = nowIso;
    }

    saveDb(db);
    return { reminder: rem, created_record: createdRecord, next_reminder: nextReminder, synced_post: syncedPost };
  }

  // ---------- AI TRIAGE ----------
  if (m === 'POST' && path === '/api/ai/triage') {
    const pet = db.pets.find((p) => p.id === body.pet_id) || db.pets[0];
    if (!pet) throw new Error('未找到绑定的宠物档案');
    const { snapshot, result } = runOfflineAiTriage(pet, body.symptoms, body.text, body.image_urls);
    const log = {
      id: newId('triage'),
      pet_id: pet.id,
      pet_snapshot: snapshot,
      symptoms: Array.isArray(body.symptoms) ? body.symptoms : [],
      photo_urls: Array.isArray(body.image_urls) ? body.image_urls : [],
      user_desc: (body.text || '').trim(),
      risk_level: result.risk_level,
      result,
      saved_record_id: null,
      linked_reminder_id: null,
      created_at: nowIso
    };
    db.triage_logs.unshift(log);
    saveDb(db);
    return log;
  }

  if (m === 'GET' && path === '/api/ai/triage/history') {
    let items = db.triage_logs.slice();
    if (query.pet_id) items = items.filter((t) => t.pet_id === query.pet_id);
    items.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return { items };
  }

  if ((match = path.match(/^\/api\/ai\/triage\/([^/]+)\/save-record$/)) && m === 'POST') {
    const log = db.triage_logs.find((t) => t.id === match[1]);
    if (!log) throw new Error('未找到该次 AI 问诊记录');
    if (log.saved_record_id) {
      const existing = db.records.find((r) => r.id === log.saved_record_id);
      if (existing) return { already_saved: true, record: existing };
    }
    const res = log.result || {};
    const rec = {
      id: newId('rec'),
      pet_id: log.pet_id,
      category: 'health',
      sub_type: 'AI症状快查',
      title: `AI快查：${res.headline || res.risk_label || '健康记录'}`,
      photos: log.photo_urls || [],
      note: `【${res.risk_label || '初筛'}】症状：${(log.symptoms || []).join('、') || '文字描述'}。${(res.home_care_steps || []).slice(0, 2).join('；')}`,
      amount: null,
      weight_kg: null,
      medication_name: null,
      occurred_at: nowIso,
      visibility: 'private',
      hide_sensitive: true,
      source: 'ai',
      linked_product_id: (res.suggested_product_ids && res.suggested_product_ids[0]) || null,
      created_at: nowIso
    };
    db.records.unshift(rec);
    log.saved_record_id = rec.id;
    saveDb(db);
    return { already_saved: false, record: rec };
  }

  if ((match = path.match(/^\/api\/ai\/triage\/([^/]+)\/create-reminder$/)) && m === 'POST') {
    const log = db.triage_logs.find((t) => t.id === match[1]);
    if (!log) throw new Error('未找到该次 AI 问诊记录');
    const res = log.result || {};
    const hours = Number(body.hours) || Number(res.suggested_followup_hours) || 12;
    const symTxt = (log.symptoms || []).slice(0, 2).join('、') || '症状';
    const rem = {
      id: newId('rem'),
      pet_id: log.pet_id,
      source_type: 'ai',
      title: body.title || `复查观察：${symTxt}（${hours}h后）`,
      type: 'followup',
      next_trigger_at: formatIso(new Date(Date.now() + hours * 3600000)),
      repeat_rule: 'none',
      repeat_days: 0,
      advance_minutes: 15,
      dnd_range: '22:00-08:00',
      timezone: 'Asia/Shanghai',
      status: 'pending',
      skip_reason: null,
      notes: `来源 AI 快查（${res.risk_label || '观察'}）`,
      created_at: nowIso,
      updated_at: nowIso
    };
    db.reminders.push(rem);
    log.linked_reminder_id = rem.id;
    saveDb(db);
    return { reminder: rem };
  }

  // ---------- POSTS & COMMENTS ----------
  if (m === 'GET' && path === '/api/posts') {
    let items = db.posts.slice();
    if (query.post_type && query.post_type !== 'all') {
      items = items.filter((p) => p.post_type === query.post_type);
    }
    items.sort((a, b) => b.created_at.localeCompare(a.created_at));
    return { items: items.map((p) => enrichPost(db, p)) };
  }

  if (m === 'POST' && path === '/api/posts') {
    const content = (body.content || '').trim();
    const title = (body.title || '').trim() || content.slice(0, 22);
    const autoMed =
      Boolean(body.has_medical_tip) ||
      body.post_type === 'qa' ||
      MEDICAL_KEYWORDS.some((k) => (title + content).includes(k));
    const post = {
      id: newId('post'),
      author_id: body.author_id || 'user_demo',
      author_name: body.author_name || '团子麻麻',
      author_avatar: body.author_avatar || '/assets/mascot/cat_peeking.png',
      pet_id: body.pet_id || null,
      post_type: body.post_type || 'daily',
      title,
      content,
      images: Array.isArray(body.images) ? body.images : [],
      city_district: body.city_district || '上海市 · 徐汇区',
      show_location: Boolean(body.show_location),
      linked_record_id: body.linked_record_id || null,
      linked_product_id: body.linked_product_id || null,
      has_medical_tip: autoMed,
      audit_status: 'approved',
      likes_count: 0,
      created_at: nowIso
    };
    db.posts.unshift(post);
    saveDb(db);
    return { post: enrichPost(db, post) };
  }

  if ((match = path.match(/^\/api\/posts\/([^/]+)\/like$/)) && m === 'POST') {
    const post = db.posts.find((p) => p.id === match[1]);
    if (!post) throw new Error('未找到该帖子');
    post.likes_count = (post.likes_count || 0) + 1;
    saveDb(db);
    return { id: post.id, likes_count: post.likes_count };
  }

  if ((match = path.match(/^\/api\/posts\/([^/]+)\/comments$/)) && m === 'POST') {
    const post = db.posts.find((p) => p.id === match[1]);
    if (!post) throw new Error('未找到该帖子');
    const cmt = {
      id: newId('cmt'),
      post_id: post.id,
      author_id: body.author_id || 'user_demo',
      author_name: body.author_name || '团子麻麻',
      author_avatar: body.author_avatar || '/assets/mascot/cat_peeking.png',
      content: (body.content || '').trim(),
      saved_count: 0,
      created_at: nowIso
    };
    db.comments.push(cmt);
    saveDb(db);
    return { comment: cmt };
  }

  if ((match = path.match(/^\/api\/comments\/([^/]+)\/save-to-pet$/)) && m === 'POST') {
    const cmt = db.comments.find((c) => c.id === match[1]);
    const pet = db.pets.find((p) => p.id === body.pet_id) || db.pets[0];
    if (!cmt || !pet) throw new Error('未找到评论或宠物档案');
    const entry = {
      id: newId('exp'),
      comment_id: cmt.id,
      tag: body.tag || '社区经验收藏',
      content: cmt.content,
      source_author: cmt.author_name,
      saved_at: nowIso.slice(0, 10)
    };
    pet.experience_notes = [entry, ...(pet.experience_notes || [])];
    cmt.saved_count = (cmt.saved_count || 0) + 1;
    const rec = {
      id: newId('rec'),
      pet_id: pet.id,
      category: 'care',
      sub_type: '经验收藏',
      title: `收藏经验（来自 ${cmt.author_name}）`,
      photos: [],
      note: cmt.content,
      amount: null,
      weight_kg: null,
      medication_name: null,
      occurred_at: nowIso,
      visibility: 'private',
      hide_sensitive: true,
      source: 'post',
      linked_product_id: null,
      created_at: nowIso
    };
    db.records.unshift(rec);
    saveDb(db);
    return { saved: true, pet_id: pet.id, experience_note: entry, record: rec };
  }

  // ---------- LOCAL GROUPS & EVENTS ----------
  if (m === 'GET' && path === '/api/local/groups') {
    return { items: db.local_groups.slice() };
  }

  if ((match = path.match(/^\/api\/local\/groups\/([^/]+)\/join$/)) && m === 'POST') {
    const g = db.local_groups.find((x) => x.id === match[1]);
    if (!g) throw new Error('未找到该同城社群');
    g.joined = !g.joined;
    g.member_count = Math.max(1, (g.member_count || 1) + (g.joined ? 1 : -1));
    saveDb(db);
    return { group: g };
  }

  if (m === 'GET' && path === '/api/events') {
    return { items: db.local_events.map((e) => enrichEvent(db, e)) };
  }

  if ((match = path.match(/^\/api\/events\/([^/]+)$/)) && m === 'GET') {
    const ev = db.local_events.find((x) => x.id === match[1]);
    if (!ev) throw new Error('未找到该同城活动');
    return { event: enrichEvent(db, ev) };
  }

  if ((match = path.match(/^\/api\/events\/([^/]+)\/register$/)) && m === 'POST') {
    const ev = db.local_events.find((x) => x.id === match[1]);
    const pet = db.pets.find((p) => p.id === body.pet_id) || db.pets[0];
    if (!ev || !pet) throw new Error('未找到活动或宠物档案');
    const exists = db.event_participants.find((x) => x.event_id === ev.id && x.pet_id === pet.id);
    if (exists) {
      return { already_registered: true, event: enrichEvent(db, ev), reminder: null };
    }
    const rem = {
      id: newId('rem'),
      pet_id: pet.id,
      source_type: 'event',
      title: `同城活动出发：${ev.title}`,
      type: 'event',
      next_trigger_at: ev.event_time,
      repeat_rule: 'none',
      repeat_days: 0,
      advance_minutes: 120,
      dnd_range: '22:00-08:00',
      timezone: 'Asia/Shanghai',
      status: 'pending',
      skip_reason: null,
      notes: `地点：${ev.city_district}`,
      created_at: nowIso,
      updated_at: nowIso
    };
    db.reminders.push(rem);
    db.event_participants.push({
      id: newId('part'),
      event_id: ev.id,
      user_id: body.user_id || 'user_demo',
      pet_id: pet.id,
      checked_in: false,
      reminder_id: rem.id,
      created_at: nowIso
    });
    saveDb(db);
    return {
      already_registered: false,
      event: enrichEvent(db, ev),
      reminder: rem,
      message: `已帮「${pet.name}」报名成功，并自动添加活动前 2 小时提醒！`
    };
  }

  if ((match = path.match(/^\/api\/events\/([^/]+)\/checkin$/)) && m === 'POST') {
    const ev = db.local_events.find((x) => x.id === match[1]);
    const pet = db.pets.find((p) => p.id === body.pet_id) || db.pets[0];
    if (!ev || !pet) throw new Error('未找到活动或宠物档案');
    let part = db.event_participants.find((x) => x.event_id === ev.id && x.pet_id === pet.id);
    if (!part) {
      part = { id: newId('part'), event_id: ev.id, user_id: 'user_demo', pet_id: pet.id, checked_in: false, created_at: nowIso };
      db.event_participants.push(part);
    }
    const photos = body.photo_url ? [body.photo_url] : [];
    const rec = {
      id: newId('rec'),
      pet_id: pet.id,
      category: 'growth',
      sub_type: '同城聚会',
      title: `同城打卡：${ev.title}`,
      photos,
      note: `${ev.city_district} · ${body.note || '开心打卡'}`,
      amount: null,
      weight_kg: null,
      medication_name: null,
      occurred_at: nowIso,
      visibility: 'public',
      hide_sensitive: true,
      source: 'event',
      linked_product_id: null,
      created_at: nowIso
    };
    db.records.unshift(rec);
    let postId = null;
    if (body.sync_to_post) {
      postId = newId('post');
      db.posts.unshift({
        id: postId,
        author_id: 'user_demo',
        author_name: `${pet.name}的铲屎官`,
        author_avatar: pet.avatar_url,
        pet_id: pet.id,
        post_type: 'daily',
        title: `同城活动打卡 · ${ev.title}`,
        content: `带「${pet.name}」参加了【${ev.title}】！${body.note || ''}`,
        images: photos,
        city_district: ev.city_district,
        show_location: true,
        linked_record_id: rec.id,
        linked_product_id: null,
        has_medical_tip: false,
        audit_status: 'approved',
        likes_count: 0,
        created_at: nowIso
      });
    }
    part.checked_in = true;
    part.checkin_photo = body.photo_url || null;
    part.checkin_note = body.note || '';
    part.checkin_at = nowIso;
    saveDb(db);
    return { checked_in: true, event: enrichEvent(db, ev), record: rec, post_id: postId };
  }

  // ---------- PET DISCUSSION GROUPS ----------
  if (m === 'GET' && path === '/api/discussions') {
    let items = db.discussion_groups.slice();
    if (query.species && query.species !== 'all') {
      items = items.filter((g) => g.species === query.species);
    }
    if (query.joined_only === 'true') {
      items = items.filter((g) => Boolean(g.joined));
    }
    if (query.search && query.search.trim()) {
      const kw = query.search.trim().toLowerCase();
      items = items.filter(
        (g) =>
          (g.name || '').toLowerCase().includes(kw) ||
          (g.breed_tag || '').toLowerCase().includes(kw) ||
          (g.description || '').toLowerCase().includes(kw)
      );
    }
    items.sort((a, b) => Number(Boolean(b.joined)) - Number(Boolean(a.joined)) || (b.created_at || '').localeCompare(a.created_at || ''));
    return { items: items.map((g) => enrichDiscussionGroup(db, g)) };
  }

  if (m === 'POST' && path === '/api/discussions') {
    const gid = newId('dg');
    const name = (body.name || '宠友讨论组').trim();
    const breedTag = (body.breed_tag || '').trim() || name.replace('讨论组', '') || '综合品种';
    const avatar = (body.avatar_url || '').trim() || '/assets/illustrations/scene_discussion_group.jpg';
    const creator = (body.creator_name || '').trim() || '团子麻麻';
    const group = {
      id: gid,
      name,
      breed_tag: breedTag,
      species: body.species || 'cat',
      avatar_url: avatar,
      description: (body.description || '').trim() || `欢迎同品种家长加入「${name}」交流经验～`,
      creator_name: creator,
      member_count: 1,
      joined: true,
      created_at: nowIso
    };
    db.discussion_groups.unshift(group);
    db.discussion_messages.push({
      id: newId('dmsg'),
      group_id: gid,
      author_id: 'user_demo',
      author_name: creator,
      author_avatar: avatar,
      content: `欢迎大家加入「${name}」！一起晒晒毛孩子、交流${breedTag}的喂养与护理经验吧～`,
      image_url: null,
      created_at: nowIso
    });
    saveDb(db);
    return { group: enrichDiscussionGroup(db, group) };
  }

  if ((match = path.match(/^\/api\/discussions\/messages\/([^/]+)\/save-to-pet$/)) && m === 'POST') {
    const msg = db.discussion_messages.find((x) => x.id === match[1]);
    const pet = db.pets.find((p) => p.id === body.pet_id) || db.pets[0];
    if (!msg || !pet) throw new Error('未找到发言或宠物档案');
    const entry = {
      id: newId('exp'),
      tag: body.tag || '讨论组经验收藏',
      content: msg.content,
      source_author: msg.author_name,
      saved_at: nowIso.slice(0, 10)
    };
    pet.experience_notes = [entry, ...(pet.experience_notes || [])];
    const rec = {
      id: newId('rec'),
      pet_id: pet.id,
      category: 'care',
      sub_type: '讨论组收藏',
      title: `收藏讨论组经验（来自 ${msg.author_name}）`,
      photos: [],
      note: msg.content,
      amount: null,
      weight_kg: null,
      medication_name: null,
      occurred_at: nowIso,
      visibility: 'private',
      hide_sensitive: true,
      source: 'post',
      linked_product_id: null,
      created_at: nowIso
    };
    db.records.unshift(rec);
    saveDb(db);
    return { saved: true, experience_note: entry, record: rec };
  }

  if ((match = path.match(/^\/api\/discussions\/([^/]+)\/join$/)) && m === 'POST') {
    const g = db.discussion_groups.find((x) => x.id === match[1]);
    if (!g) throw new Error('未找到该讨论组');
    g.joined = !g.joined;
    g.member_count = Math.max(1, (g.member_count || 1) + (g.joined ? 1 : -1));
    saveDb(db);
    return { group: enrichDiscussionGroup(db, g) };
  }

  if ((match = path.match(/^\/api\/discussions\/([^/]+)\/messages$/)) && m === 'POST') {
    const g = db.discussion_groups.find((x) => x.id === match[1]);
    if (!g) throw new Error('未找到该讨论组');
    if (!g.joined) {
      g.joined = true;
      g.member_count = (g.member_count || 1) + 1;
    }
    const msg = {
      id: newId('dmsg'),
      group_id: g.id,
      author_id: body.author_id || 'user_demo',
      author_name: body.author_name || '团子麻麻',
      author_avatar: body.author_avatar || '/assets/mascot/cat_peeking.png',
      content: (body.content || '').trim(),
      image_url: body.image_url || null,
      created_at: nowIso
    };
    db.discussion_messages.push(msg);
    saveDb(db);
    return { message: msg };
  }

  if ((match = path.match(/^\/api\/discussions\/([^/]+)$/)) && m === 'GET') {
    const g = db.discussion_groups.find((x) => x.id === match[1]);
    if (!g) throw new Error('未找到该讨论组');
    const msgs = db.discussion_messages
      .filter((x) => x.group_id === g.id)
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
    return { group: enrichDiscussionGroup(db, g), messages: msgs };
  }

  // ---------- SMART COLLAR GPS & HEALTH ----------
  if ((match = path.match(/^\/api\/collar\/([^/]+)\/status$/)) && m === 'GET') {
    const pet = db.pets.find((p) => p.id === match[1]) || db.pets[0];
    if (!pet) throw new Error('未找到该宠物档案');
    const dev = ensureCollarDevice(db, pet);
    return buildCollarResponse(db, pet, dev, query.owner_lat, query.owner_lng);
  }

  if ((match = path.match(/^\/api\/collar\/([^/]+)\/telemetry$/)) && m === 'POST') {
    const pet = db.pets.find((p) => p.id === match[1]) || db.pets[0];
    if (!pet) throw new Error('未找到该宠物档案');
    const dev = ensureCollarDevice(db, pet);
    if (body.lat !== undefined) dev.lat = Number(body.lat);
    if (body.lng !== undefined) dev.lng = Number(body.lng);
    if (body.address) dev.address = body.address;
    if (body.battery_pct !== undefined) dev.battery_pct = Number(body.battery_pct);
    if (body.signal_level !== undefined) dev.signal_level = Number(body.signal_level);
    if (body.heart_rate_bpm !== undefined) dev.heart_rate_bpm = Number(body.heart_rate_bpm);
    if (body.temperature_c !== undefined) dev.temperature_c = Number(body.temperature_c);
    if (body.resp_rate_rpm !== undefined) dev.resp_rate_rpm = Number(body.resp_rate_rpm);
    if (body.steps_today !== undefined) dev.steps_today = Number(body.steps_today);
    if (body.sleep_hours !== undefined) dev.sleep_hours = Number(body.sleep_hours);
    if (body.activity_state) dev.activity_state = body.activity_state;
    dev.updated_at = nowIso;
    db.collar_tracks.push({
      id: newId('trk'),
      pet_id: pet.id,
      lat: dev.lat,
      lng: dev.lng,
      heart_rate_bpm: dev.heart_rate_bpm,
      temperature_c: dev.temperature_c,
      recorded_at: nowIso
    });
    saveDb(db);
    return buildCollarResponse(db, pet, dev, null, null);
  }

  if ((match = path.match(/^\/api\/collar\/([^/]+)\/simulate-move$/)) && m === 'POST') {
    const pet = db.pets.find((p) => p.id === match[1]) || db.pets[0];
    if (!pet) throw new Error('未找到该宠物档案');
    const dev = ensureCollarDevice(db, pet);
    const oLat = body.owner_lat !== undefined && body.owner_lat !== null ? Number(body.owner_lat) : Number(dev.fence_lat);
    const oLng = body.owner_lng !== undefined && body.owner_lng !== null ? Number(body.owner_lng) : Number(dev.fence_lng);
    const mode = body.mode || 'walk';

    if (mode === 'nearby') {
      const ang = Math.random() * Math.PI * 2;
      const d = 0.0008 + Math.random() * 0.0005;
      dev.lat = Number((oLat + Math.sin(ang) * d).toFixed(6));
      dev.lng = Number((oLng + Math.cos(ang) * d * 1.15).toFixed(6));
      dev.fence_lat = oLat;
      dev.fence_lng = oLng;
      dev.activity_state = '在你附近散步探索';
      dev.address = '距你附近百米草坪活动区';
    } else if (mode === 'escape') {
      dev.lat = Number((Number(dev.fence_lat) + 0.0038).toFixed(6));
      dev.lng = Number((Number(dev.fence_lng) + 0.0022).toFixed(6));
      dev.activity_state = '快速奔跑中（偏离安全区）';
      dev.address = '已偏离安全围栏 · 滨江步道外段';
    } else if (mode === 'return') {
      dev.lat = Number((oLat + 0.00025).toFixed(6));
      dev.lng = Number((oLng + 0.00022).toFixed(6));
      dev.activity_state = '已回到主人身边';
      dev.address = '主人身边安全活动区';
    } else {
      dev.lat = Number((Number(dev.lat) + (Math.random() - 0.48) * 0.0007).toFixed(6));
      dev.lng = Number((Number(dev.lng) + (Math.random() - 0.48) * 0.0007).toFixed(6));
      const states = ['草坪散步探索中', '闻嗅花草中', '小跑撒欢中', '树荫歇脚中'];
      dev.activity_state = states[Math.floor(Math.random() * states.length)];
    }
    dev.heart_rate_bpm = Math.max(70, Math.min(165, Number(dev.heart_rate_bpm) + Math.floor(Math.random() * 11) - 5));
    dev.steps_today = Number(dev.steps_today) + 50 + Math.floor(Math.random() * 110);
    dev.updated_at = nowIso;
    db.collar_tracks.push({
      id: newId('trk'),
      pet_id: pet.id,
      lat: dev.lat,
      lng: dev.lng,
      heart_rate_bpm: dev.heart_rate_bpm,
      temperature_c: dev.temperature_c,
      recorded_at: nowIso
    });
    saveDb(db);
    return buildCollarResponse(db, pet, dev, oLat, oLng);
  }

  if ((match = path.match(/^\/api\/collar\/([^/]+)\/fence$/)) && m === 'PATCH') {
    const pet = db.pets.find((p) => p.id === match[1]) || db.pets[0];
    if (!pet) throw new Error('未找到该宠物档案');
    const dev = ensureCollarDevice(db, pet);
    if (body.fence_enabled !== undefined) dev.fence_enabled = Boolean(body.fence_enabled);
    if (body.fence_radius_m !== undefined) dev.fence_radius_m = Number(body.fence_radius_m);
    if (body.fence_lat !== undefined) dev.fence_lat = Number(body.fence_lat);
    if (body.fence_lng !== undefined) dev.fence_lng = Number(body.fence_lng);
    dev.updated_at = nowIso;
    saveDb(db);
    return buildCollarResponse(db, pet, dev, null, null);
  }

  if ((match = path.match(/^\/api\/collar\/([^/]+)\/settings$/)) && m === 'PATCH') {
    const pet = db.pets.find((p) => p.id === match[1]) || db.pets[0];
    if (!pet) throw new Error('未找到该宠物档案');
    const dev = ensureCollarDevice(db, pet);
    if (body.update_interval_sec !== undefined) {
      dev.update_interval_sec = Number(body.update_interval_sec) || 300;
    }
    dev.updated_at = nowIso;
    saveDb(db);
    return buildCollarResponse(db, pet, dev, null, null);
  }

  if ((match = path.match(/^\/api\/collar\/([^/]+)\/sync-health$/)) && m === 'POST') {
    const pet = db.pets.find((p) => p.id === match[1]) || db.pets[0];
    if (!pet) throw new Error('未找到该宠物档案');
    const dev = ensureCollarDevice(db, pet);
    const rec = {
      id: newId('rec'),
      pet_id: pet.id,
      category: 'health',
      sub_type: '项圈监测',
      title: `项圈监测：心率${dev.heart_rate_bpm}bpm · 体温${Number(dev.temperature_c).toFixed(1)}°C`,
      photos: [],
      note: `智能项圈（${dev.collar_sn}）实时健康同步：心率 ${dev.heart_rate_bpm} bpm，体温 ${Number(dev.temperature_c).toFixed(1)}°C，呼吸 ${dev.resp_rate_rpm} 次/分，今日步数 ${dev.steps_today} 步，位置：${dev.address}。`,
      amount: null,
      weight_kg: null,
      medication_name: null,
      occurred_at: nowIso,
      visibility: 'private',
      hide_sensitive: true,
      source: 'manual',
      linked_product_id: null,
      created_at: nowIso
    };
    db.records.unshift(rec);
    saveDb(db);
    return { synced: true, record: rec };
  }

  throw new Error(`本地离线模式暂不支持该接口：${m} ${path}`);
}

function reset() {
  _memCache = buildSeedDb();
  // 首帧仅驻留内存，发生数据写入时再落盘，避免冷启动阻塞 wx.setStorageSync
  return _memCache;
}

module.exports = {
  handle,
  loadDb,
  reset
};
