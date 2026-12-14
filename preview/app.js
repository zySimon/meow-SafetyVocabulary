/* preview/app.js — Phase 1.5 客户验收级交互逻辑（全套手绘切图资产 + 真实图片压缩上传 + 多模态 AI + HTML5 Canvas 分享名片 + 单页就诊 PDF） */
(() => {
  const state = {
    screen: 'today', // pet-card | today | record | ai-vet | timeline | ai-result | community | profile | event-detail
    prevScreen: 'today',
    guestMode: false,
    pets: [],
    currentPetId: null,
    stats: null,
    reminders: [],
    nextReminder: null,
    overdueCount: 0,
    records: [],
    timelineGroups: [],
    weightPoints: [],
    timelineTab: 'timeline',
    timelineCategory: 'all',
    petCardView: 'owner',
    // Record Create
    recordActiveRow: null,
    recordCategory: 'growth',
    recordSubType: '拍下瞬间',
    recordPhotos: [],
    // AI Vet
    aiSelectedSymptoms: [],
    aiText: '',
    aiPhotos: [],
    aiAnalyzing: false,
    aiHistory: [],
    aiCurrentLog: null,
    // Community & Local (极简九宫格入口 -> 点击单项才进入专属内容)
    commHubFilter: 'all', // all | qa | local | review
    commActiveFeature: null, // null = 仅展示九宫格；string id = 展示该功能专属内容
    commFilter: 'all',
    posts: [],
    groups: [],
    events: [],
    activeEvent: null,
    activeEventCheckinPhoto: '',
    // Pet Discussion Groups (宠物讨论组)
    discussions: [],
    discFilter: 'all', // all | joined | cat | dog
    discSearch: '',
    activeDiscussion: null,
    activeDiscussionMessages: [],
    discMsgPhoto: '',
    // Profile
    profilePanel: '',
    // Smart Collar GPS & Health
    collar: null,
    collarAutoTrack: false,
    collarSynced: false
  };

  const WAVE_SVG = `
    <svg class="wave-underline" viewBox="0 0 120 10" preserveAspectRatio="none">
      <path d="M2 6 Q 16 1, 30 6 T 58 6 T 86 6 T 118 6" fill="none" stroke="#FCEEC3" stroke-width="5.5" stroke-linecap="round"/>
    </svg>`;

  const SUN_SVG = `
    <svg class="sun-doodle" viewBox="0 0 48 48" fill="none">
      <circle cx="24" cy="24" r="9.5" fill="#FCEEC3" stroke="#2F2B28" stroke-width="1.8"/>
      <g stroke="#2F2B28" stroke-width="2" stroke-linecap="round">
        <line x1="24" y1="5" x2="24" y2="10"/><line x1="24" y1="38" x2="24" y2="43"/>
        <line x1="5" y1="24" x2="10" y2="24"/><line x1="38" y1="24" x2="43" y2="24"/>
        <line x1="10.5" y1="10.5" x2="14" y2="14"/><line x1="34" y1="34" x2="37.5" y2="37.5"/>
        <line x1="37.5" y1="10.5" x2="34" y2="14"/><line x1="14" y1="34" x2="10.5" y2="37.5"/>
      </g>
    </svg>`;

  const CAT_FACES = {
    health: '/assets/mascot/cat_face_vaccine.png',
    care: '/assets/mascot/cat_face_happy.png',
    growth: '/assets/mascot/cat_face_calm.png',
    expense: '/assets/mascot/cat_face_checkup.png'
  };

  const SYMPTOMS = [
    { key: '软便', img: '/assets/mascot/symptom_soft_stool.png' },
    { key: '呕吐', img: '/assets/mascot/symptom_vomit.png' },
    { key: '精神差', img: '/assets/mascot/symptom_lethargic.png' },
    { key: '皮肤红疹', img: '/assets/mascot/symptom_rash.png' },
    { key: '打喷嚏', img: '/assets/mascot/symptom_sneeze.png' },
    { key: '不爱吃', img: '/assets/mascot/symptom_no_appetite.png' }
  ];

  function toast(msg) {
    const el = document.getElementById('toastBanner');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2500);
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function api(method, path, body = null) {
    const opts = { method, headers: {} };
    if (body !== null) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    const res = await fetch(path, opts);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.detail || `请求失败 (${res.status})`);
    }
    return data;
  }

  async function uploadFile(file) {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/upload', { method: 'POST', body: fd });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.detail || '图片上传失败');
    }
    return data;
  }

  function currentPet() {
    if (state.guestMode) return null;
    return state.pets.find((p) => p.id === state.currentPetId) || state.pets[0] || null;
  }

  function titleHtml(text, subtitle = '') {
    return `
      <div class="journal-title-wrap">
        <h1 class="journal-title">${esc(text)}</h1>
        ${WAVE_SVG}
      </div>
      ${subtitle ? `<p class="journal-subtitle">${esc(subtitle)}</p>` : ''}
    `;
  }

  async function syncAllData() {
    if (!state.guestMode) {
      const petRes = await api('GET', '/api/pets');
      state.pets = petRes.items || [];
      if (state.pets.length && !state.pets.some((p) => p.id === state.currentPetId)) {
        state.currentPetId = state.pets[0].id;
      }
    }

    const pet = currentPet();
    const discSp = state.discFilter === 'cat' || state.discFilter === 'dog' ? state.discFilter : 'all';
    const discJoined = state.discFilter === 'joined' ? 'true' : 'false';
    const [postRes, groupRes, eventRes, discRes] = await Promise.all([
      api('GET', `/api/posts?post_type=${encodeURIComponent(state.commFilter)}`),
      api('GET', '/api/local/groups'),
      api('GET', '/api/events'),
      api('GET', `/api/discussions?species=${discSp}&joined_only=${discJoined}&search=${encodeURIComponent(state.discSearch || '')}`)
    ]);
    state.posts = postRes.items || [];
    state.groups = groupRes.items || [];
    state.events = eventRes.items || [];
    state.discussions = discRes.items || [];

    if (pet) {
      const [statsRes, remRes, recRes, wtRes, aiRes, collarRes] = await Promise.all([
        api('GET', `/api/pets/${pet.id}/stats`),
        api('GET', `/api/reminders?pet_id=${pet.id}`),
        api('GET', `/api/records?pet_id=${pet.id}&category=${state.timelineCategory}`),
        api('GET', `/api/pets/${pet.id}/weight-trend`),
        api('GET', `/api/ai/triage/history?pet_id=${pet.id}`),
        api('GET', `/api/collar/${pet.id}/status`).catch(() => null)
      ]);
      state.stats = statsRes;
      state.reminders = remRes.items || [];
      state.nextReminder = remRes.next_up || null;
      state.overdueCount = remRes.overdue_count || 0;
      state.records = recRes.items || [];
      state.timelineGroups = recRes.timeline_groups || [];
      state.weightPoints = wtRes.points || [];
      state.aiHistory = aiRes.items || [];
      state.collar = collarRes;
      if (!state.aiCurrentLog && state.aiHistory.length) {
        state.aiCurrentLog = state.aiHistory[0];
      }
    } else {
      state.stats = { companion_days: 0, record_count: 0, sticker_count: 0, overdue_reminders: 0 };
      state.reminders = [];
      state.nextReminder = null;
      state.timelineGroups = [];
      state.weightPoints = [];
      state.aiHistory = [];
      state.collar = null;
    }
  }

  function navigate(screenName, opts = {}) {
    if (opts.requirePet && !currentPet()) {
      openOnboardingModal(() => navigate(screenName));
      return;
    }
    state.prevScreen = state.screen;
    state.screen = screenName;
    updateNavigationChrome();
    render();
  }

  function updateNavigationChrome() {
    document.querySelectorAll('#screenSwitcher .sw-btn[data-screen]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.screen === state.screen);
    });
    const tabMap = {
      today: 'today',
      timeline: 'timeline',
      community: 'community',
      profile: 'profile',
      'pet-card': 'today',
      'event-detail': 'community'
    };
    const activeTab = tabMap[state.screen] || '';
    document.querySelectorAll('#bottomTabbar .tab-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.tab === activeTab);
    });
  }

  // ====== HTML5 Canvas 动态绘制绘本手账风「公开版宠物档案卡」海报 ======
  function loadHtmlImage(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = src;
    });
  }

  function roundRectPath(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  async function openSharePosterModal(pet) {
    const pubSet = new Set(pet.card_public_fields || []);
    const W = 340;
    const H = 486;
    const dpr = 2;
    const canvas = document.createElement('canvas');
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);

    // 1. 奶油纸底色 + 炭黑细描边手账外框
    ctx.fillStyle = '#FDFBF5';
    ctx.fillRect(0, 0, W, H);
    roundRectPath(ctx, 12, 12, W - 24, H - 24, 22);
    ctx.fillStyle = '#FFFDF8';
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = '#2F2B28';
    ctx.stroke();

    // 2. 标题 + 浅蓝波浪装饰线
    ctx.fillStyle = '#2F2B28';
    ctx.font = '800 20px "PingFang SC", "Hiragino Sans GB", sans-serif';
    ctx.fillText('电子宠物档案名片', 26, 46);
    ctx.strokeStyle = '#FCEEC3';
    ctx.lineWidth = 5.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(26, 53);
    ctx.lineTo(188, 53);
    ctx.stroke();

    // 3. 宠物圆头像 + 姓名/品种/年龄/体重徽章
    const avatarImg = await loadHtmlImage(pet.avatar_url || '/assets/mascot/cat_peeking.png');
    ctx.save();
    ctx.beginPath();
    ctx.arc(58, 100, 28, 0, Math.PI * 2);
    ctx.fillStyle = '#FCEEC3';
    ctx.fill();
    ctx.clip();
    if (avatarImg) {
      ctx.drawImage(avatarImg, 30, 72, 56, 56);
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(58, 100, 28, 0, Math.PI * 2);
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#2F2B28';
    ctx.stroke();

    const displayName = pubSet.has('name') ? pet.name : '匿名毛孩子';
    const metaBadges = [
      pubSet.has('breed') ? pet.breed : '保密品种',
      pubSet.has('age') ? pet.age_label : '',
      pubSet.has('weight_kg') ? `${pet.weight_kg}kg` : ''
    ].filter(Boolean);

    ctx.fillStyle = '#2F2B28';
    ctx.font = '800 21px "PingFang SC", sans-serif';
    ctx.fillText(displayName, 98, 96);
    ctx.fillStyle = '#7A746E';
    ctx.font = '600 12.5px "PingFang SC", sans-serif';
    ctx.fillText(metaBadges.join(' · '), 98, 118);

    // 4. 免疫状态徽章条
    roundRectPath(ctx, 26, 142, W - 52, 34, 17);
    ctx.fillStyle = '#FCEEC3';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#2F2B28';
    ctx.stroke();
    ctx.fillStyle = '#2F2B28';
    ctx.font = '700 12.5px "PingFang SC", sans-serif';
    const vacText = pubSet.has('vaccine_status') ? pet.vaccine_status : '免疫状态仅自己可见';
    ctx.fillText(`免疫状态：${vacText}`, 40, 163);

    // 5. scene_archive_box.png 核心场景主插画
    const sceneImg = await loadHtmlImage('/assets/illustrations/scene_archive_box.png');
    if (sceneImg) {
      ctx.drawImage(sceneImg, 44, 188, 252, 188);
    }

    // 6. 底部隐私脱敏标识
    roundRectPath(ctx, 24, 404, W - 48, 52, 14);
    ctx.fillStyle = '#FCEEC3';
    ctx.fill();
    ctx.fillStyle = '#2F2B28';
    ctx.font = '700 12px "PingFang SC", sans-serif';
    ctx.fillText('✓ 公开分享版 · 已自动隐藏病历与费用明细', 38, 426);
    ctx.fillStyle = '#7A746E';
    ctx.font = '600 11px "PingFang SC", sans-serif';
    ctx.fillText('毛孩子手账 · 把毛孩子的日常好好存着', 38, 444);

    const dataUrl = canvas.toDataURL('image/png');
    const modalRoot = document.getElementById('modalRoot');
    modalRoot.innerHTML = `
      <div class="sheet-backdrop" id="posterMask">
        <div class="poster-modal-card">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <strong style="font-size:15px;">公开版宠物档案名片海报</strong>
            <button class="back-btn" id="posterClose">✕</button>
          </div>
          <img class="poster-preview-image" id="generatedPosterImg" src="${dataUrl}" alt="分享名片海报" />
          <div style="display:flex; gap:10px; margin-top:14px;">
            <button class="sketch-outline-btn" id="posterCancel" style="flex:1;">关闭</button>
            <a class="sketch-cta-btn" id="posterDownloadLink" href="${dataUrl}" download="${esc(pet.name)}_电子宠物名片.png" style="flex:1.4; text-decoration:none;">
              一键下载 PNG 海报 ↓
            </a>
          </div>
        </div>
      </div>`;
    modalRoot.querySelector('#posterClose').onclick = () => (modalRoot.innerHTML = '');
    modalRoot.querySelector('#posterCancel').onclick = () => (modalRoot.innerHTML = '');
    modalRoot.querySelector('#posterDownloadLink').onclick = () => toast('名片 PNG 海报已触发下载！');
  }

  // ====== 屏 1：宠物档案卡 ======
  function renderPetCard() {
    const pet = currentPet();
    if (!pet) {
      return `
        <div class="pet-card-hero">
          ${titleHtml('宠物档案卡', '把毛孩子的日常好好存着')}
          <img class="pet-card-art" src="/assets/illustrations/scene_empty_state.png" alt="空状态" />
          <p style="font-size:13px; color:var(--color-ink-sub); margin-bottom:18px;">当前为游客浏览状态，30 秒即可为毛孩子生成专属电子名片！</p>
          <button class="sketch-cta-btn" id="openOnboardingFromCard">30 秒快速建档 →</button>
        </div>`;
    }

    const pubSet = new Set(pet.card_public_fields || []);
    const isPublic = state.petCardView === 'public';
    const allFields = [
      ['name', '宠物昵称'],
      ['breed', '品种'],
      ['age', '年龄'],
      ['weight_kg', '体重'],
      ['neutered', '绝育状态'],
      ['vaccine_status', '疫苗状态'],
      ['allergies', '过敏史'],
      ['taboos', '饮食禁忌']
    ];

    const displayName = !isPublic || pubSet.has('name') ? pet.name : '匿名毛孩子';
    const displayBreed = !isPublic || pubSet.has('breed') ? pet.breed : '保密品种';
    const displayWeight = !isPublic || pubSet.has('weight_kg') ? `${pet.weight_kg}kg` : '体重保密';
    const displayVac = !isPublic || pubSet.has('vaccine_status') ? pet.vaccine_status : '免疫状态仅自己可见';

    return `
      <div class="back-bar">
        <button class="back-btn" id="cardBackBtn">‹</button>
        <div style="display:flex; gap:6px;">
          <button class="pill-tag ${!isPublic ? 'active' : ''}" data-card-view="owner">完整档案</button>
          <button class="pill-tag ${isPublic ? 'active' : ''}" data-card-view="public">公开名片</button>
        </div>
      </div>

      <div class="pet-card-hero">
        ${titleHtml('宠物档案卡', '把毛孩子的日常好好存着')}

        <div style="width:100%; display:flex; justify-content:space-between; align-items:center; margin-top:10px;">
          <label class="avatar-upload-pill" title="上传照片更换宠物头像">
            <img src="${esc(pet.avatar_url || '/assets/mascot/cat_peeking.png')}" alt="头像" />
            <span>换头像</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" id="cardAvatarUpload" style="display:none;" />
          </label>
          <div class="pet-card-callout" style="margin:0; text-align:right;">
            ${esc(displayBreed)} ${esc(displayWeight)}
            <span>${esc(displayVac)}</span>
          </div>
        </div>

        <img class="pet-card-art" src="/assets/illustrations/scene_archive_box.png" alt="档案盒主插画" />

        <div class="meta-pills-wrap">
          <span class="pill-tag">${esc(displayName)}</span>
          ${!isPublic || pubSet.has('age') ? `<span class="pill-tag">${esc(pet.age_label)}</span>` : ''}
          ${!isPublic || pubSet.has('neutered') ? `<span class="pill-tag">${pet.neutered ? '已绝育' : '未绝育'}</span>` : ''}
        </div>

        ${
          !isPublic
            ? `<div class="allergy-alert">
                 <strong style="color:#C62828;">过敏史与饮食禁忌（就诊必看）：</strong><br/>
                 过敏：${esc((pet.allergies || []).join('、') || '暂无')}<br/>
                 禁忌：${esc((pet.taboos || []).join('、') || '暂无')}
               </div>`
            : `<div class="advice-card-yellow" style="width:100%; text-align:left;">
                 <strong>公开名片已自动脱敏：</strong>已自动隐藏病历与费用明细，仅展示已勾选字段。
               </div>`
        }

        <div style="width:100%; display:flex; gap:9px;">
          <button class="sketch-outline-btn" id="generatePosterBtn" style="flex:1; background:#FCEEC3;">生成分享名片</button>
          <button class="sketch-cta-btn" id="exportPdfBtn" style="flex:1.25;">导出就诊PDF →</button>
        </div>

        <div class="sketch-card" style="width:100%; margin-top:14px; text-align:left;">
          <div style="font-size:13px; font-weight:800; margin-bottom:8px;">公开名片可见字段开关</div>
          <div style="display:flex; flex-wrap:wrap; gap:6px;">
            ${allFields
              .map(
                ([key, label]) => `
                <button class="pill-tag ${pubSet.has(key) ? 'active' : ''}" data-toggle-card-field="${key}">
                  ${pubSet.has(key) ? '✓ ' : '+ '}${label}
                </button>`
              )
              .join('')}
          </div>
        </div>
      </div>`;
  }

  // ====== 屏 2：今天（主页） ======
  function renderToday() {
    const pet = currentPet();
    const now = new Date();
    const wk = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][now.getDay()];
    const dateStr = `${now.getMonth() + 1}月${now.getDate()}日 ${wk}`;
    const rem = state.nextReminder;
    const remTime = rem ? (rem.next_trigger_at || '').slice(11, 16) || '19:00' : '';

    const tiles = [
      { id: 'feed', label: '喂食喝水', cat: 'care', cls: 'tile-pink', img: '/assets/icons/daily_feed.png' },
      { id: 'deworm', label: '驱虫疫苗', cat: 'health', cls: 'tile-yellow', img: '/assets/icons/daily_deworm.png' },
      { id: 'poop', label: '排便观察', cat: 'health', cls: 'tile-aqua', img: '/assets/icons/daily_poop.png' },
      { id: 'walk', label: '遛弯玩耍', cat: 'growth', cls: 'tile-mint', img: '/assets/icons/daily_walk.png' },
      { id: 'bath', label: '洗澡美容', cat: 'care', cls: 'tile-lavender', img: '/assets/icons/daily_bath.png' },
      { id: 'photo', label: '拍下瞬间', cat: 'growth', cls: 'tile-sky', img: '/assets/icons/daily_photo.png' }
    ];

    return `
      <div class="pet-switcher-bar">
        <div class="pet-pills-scroll">
          ${
            state.guestMode || !state.pets.length
              ? `<button class="pill-tag active" id="guestStartBtn">游客浏览中 · 点此 30 秒建档</button>`
              : state.pets
                  .map(
                    (p) =>
                      `<button class="pill-tag ${pet && p.id === pet.id ? 'active' : ''}" data-switch-pet="${p.id}">${esc(p.name)} · ${esc(p.breed)}</button>`
                  )
                  .join('')
          }
        </div>
        <button class="pill-tag tile-yellow" id="todayCardBtn">档案卡</button>
      </div>

      <div class="today-header">
        <div>
          <div class="date-line">${dateStr}</div>
          ${titleHtml('今天')}
        </div>
        ${SUN_SVG}
        <div class="peeking-wrap" id="todayCatGreetBtn" title="点点小猫打招呼">
          <div class="speech-bubble" id="todayCatBubble">喵，今天过的怎么样？</div>
          <img class="peeking-cat-img" id="todayCatImg" src="/assets/mascot/cat_peeking.png" alt="探头金渐层小猫" />
        </div>
      </div>

      <!-- 2×3 马卡龙柔雾功能块（全部替换为 daily_icons_sheet 切图透明 PNG） -->
      <div class="today-tiles">
        ${tiles
          .map(
            (t) => `
          <button class="macaron-tile ${t.cls}" data-tile-cat="${t.cat}" data-tile-sub="${t.label}">
            <img src="${t.img}" width="54" height="50" style="object-fit:contain;" alt="${t.label}" />
            <span>${t.label}</span>
          </button>`
          )
          .join('')}
      </div>

      <button class="ai-banner-btn" id="todayAiBannerBtn">
        <div style="display:flex; align-items:center; gap:10px;">
          <img src="/assets/illustrations/scene_ai_vet.png" width="44" height="36" style="object-fit:contain;" alt="AI听诊助手" />
          <div>
            <div style="font-size:13.5px; font-weight:800;">AI 症状快查 · 多模态看图初筛</div>
            <div style="font-size:11.5px; color:var(--color-ink-sub);">软便 / 呕吐 / 红疹 拍图+档案分析与红线预警</div>
          </div>
        </div>
        <strong style="font-size:16px;">→</strong>
      </button>

      ${
        rem
          ? `<div class="reminder-sticky-note" id="todayReminderCard">
               <div>
                 <div style="font-size:12px; color:var(--color-ink-sub); font-weight:700;">
                   ${rem.status === 'overdue' ? '逾期补录提醒：' : '今日提醒：'}
                   ${state.overdueCount > 0 ? `<span class="small-badge" style="background:#FFE2DF; color:#C62828; margin-left:4px;">逾期 ${state.overdueCount}</span>` : ''}
                 </div>
                 <div style="font-size:17px; font-weight:800; margin-top:2px;">${esc(rem.title)} ${remTime}</div>
                 <div style="font-size:11px; color:var(--color-ink-sub); margin-top:3px;">点击 1 步打卡完成 · 自动入档并推算下期</div>
               </div>
               <img src="/assets/icons/daily_deworm.png" width="44" height="44" style="object-fit:contain;" alt="提醒" />
             </div>`
          : `<div class="reminder-sticky-note" id="todayNoRemCard">
               <div>
                 <div style="font-size:12px; color:var(--color-ink-sub); font-weight:700;">今日待办已清零</div>
                 <div style="font-size:15px; font-weight:800; margin-top:2px;">去「我的」添加新的周期守护提醒</div>
               </div>
               <img src="/assets/illustrations/scene_empty_state.png" width="54" height="42" style="object-fit:contain;" alt="空状态" />
             </div>`
      }

      <!-- 右下角大号小猫悬浮标：点击进入智能项圈实时 GPS 定位与健康监测 -->
      <div style="overflow:hidden; padding-bottom:4px;">
        <button class="today-collar-fab" id="todayCollarFabBtn" title="实时查看宠物在哪与项圈健康监测">
          <div class="today-collar-fab-icon">
            <img src="/assets/mascot/cat_face_happy.png" alt="宠物定位" />
            <span class="collar-live-dot"></span>
          </div>
          <div style="text-align:left;">
            <div style="font-size:13.5px; font-weight:800; color:#2F2B28; line-height:1.2;">宠物在哪</div>
            <div style="font-size:10.5px; font-weight:700; color:#5A534D; margin-top:2px;">
              ${state.collar ? `距我 ${esc(state.collar.distance_label)}` : '项圈定位'}
            </div>
          </div>
        </button>
      </div>
    `;
  }

  // ====== 屏 2B：智能项圈实时 GPS 定位与健康监测（腾讯地图风格可视化） ======
  function renderCollarTracker() {
    const pet = currentPet();
    const c = state.collar;
    if (!pet || !c) {
      return `
        <div class="back-bar"><button class="pill-tag" id="collarBackBtn">‹ 返回今天</button></div>
        <div class="sketch-card" style="text-align:center; padding:26px;">
          <img src="/assets/illustrations/scene_empty_state.png" width="120" alt="未绑定项圈" />
          <p class="muted" style="margin-top:8px;">请先选择或创建宠物档案后查看智能项圈定位</p>
        </div>`;
    }

    // 将真实 GCJ-02 经纬度投影到 340×220 矢量地图画布
    const oLat = c.owner_location.lat;
    const oLng = c.owner_location.lng;
    const pLat = c.location.lat;
    const pLng = c.location.lng;
    const fLat = c.fence.lat;
    const fLng = c.fence.lng;
    const allPts = [
      { lat: oLat, lng: oLng },
      { lat: pLat, lng: pLng },
      { lat: fLat, lng: fLng },
      ...(c.track || [])
    ];
    const centerLat = (oLat + pLat) / 2;
    const centerLng = (oLng + pLng) / 2;
    const maxSpan = Math.max(
      0.0028,
      ...allPts.map((pt) => Math.max(Math.abs(pt.lat - centerLat) * 2.4, Math.abs(pt.lng - centerLng) * 2.2))
    );
    const proj = (lat, lng) => ({
      x: Math.max(24, Math.min(316, 170 + ((lng - centerLng) / maxSpan) * 260)),
      y: Math.max(24, Math.min(196, 110 - ((lat - centerLat) / maxSpan) * 165))
    });
    const op = proj(oLat, oLng);
    const pp = proj(pLat, pLng);
    const fp = proj(fLat, fLng);
    const fencePxR = Math.max(26, Math.min(92, (c.fence.radius_m / 111000 / maxSpan) * 180));
    const trackPoly = (c.track || []).map((t) => {
      const q = proj(t.lat, t.lng);
      return `${q.x.toFixed(1)},${q.y.toFixed(1)}`;
    }).join(' ');
    const midX = (op.x + pp.x) / 2;
    const midY = (op.y + pp.y) / 2;

    return `
      <div class="back-bar" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
        <button class="pill-tag" id="collarBackBtn">‹ 返回今天</button>
        <span class="pill-tag" style="background:#DDF0DF; color:#1F602D; border-color:#2F2B28;">● GPS 在线 · ${c.device.battery_pct}%</span>
      </div>

      <div class="pet-switcher-bar">
        <div class="pet-pills-scroll">
          ${state.pets
            .map(
              (p) =>
                `<button class="pill-tag ${p.id === pet.id ? 'active' : ''}" data-switch-pet="${p.id}">${esc(p.name)} · ${esc(p.breed)}</button>`
            )
            .join('')}
        </div>
      </div>

      <div class="collar-hero-card ${c.fence.is_outside ? 'alert' : ''}">
        <div style="display:flex; justify-content:space-between; align-items:center; gap:8px;">
          <div style="display:flex; align-items:center; gap:10px;">
            <img src="${esc(c.pet_avatar)}" width="48" height="44" style="border-radius:12px; border:1.5px solid #2F2B28; background:#FCEEC3; object-fit:contain;" alt="${esc(c.pet_name)}" />
            <div>
              <div style="font-size:11px; color:var(--color-ink-sub); font-weight:700;">${esc(c.pet_name)} · ${esc(c.device.activity_state)}</div>
              <div style="font-size:21px; font-weight:800; color:#2F2B28;">距离我 ${esc(c.distance_label)}</div>
            </div>
          </div>
          <span class="pill-tag tile-yellow" style="font-size:11px;">步行约 ${c.walk_minutes} 分钟</span>
        </div>
        <div style="margin-top:8px; font-size:11.5px; background:#FDFBF5; border:1.5px dashed #DCD6CC; border-radius:10px; padding:6px 10px;">
          📍 ${esc(c.location.address)}
        </div>
        <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:8px; font-size:10.5px; color:#5A534D;">
          <span class="small-badge">🔋 ${c.device.battery_pct}%</span>
          <span class="small-badge">📶 4G/GPS 满格</span>
          <span class="small-badge">🏷 ${esc(c.device.collar_sn)}</span>
        </div>
      </div>

      ${
        c.health_alerts && c.health_alerts.length
          ? `<div class="red-alert-box" style="margin-top:10px;">
               <strong>⚠️ 智能项圈实时预警</strong>
               ${c.health_alerts.map((a) => `<div style="font-size:11.5px; margin-top:4px;">• ${esc(a)}</div>`).join('')}
             </div>`
          : ''
      }

      <!-- 腾讯地图坐标系实时位置可视化 -->
      <div class="collar-map-stage">
        <svg class="collar-map-svg" viewBox="0 0 340 220">
          <!-- 公园草坪与道路网格 -->
          <rect width="340" height="220" fill="#EDF4E8"/>
          <path d="M0 55 H340 M0 150 H340 M85 0 V220 M245 0 V220" stroke="#FFFFFF" stroke-width="6"/>
          <path d="M0 105 Q 160 85, 340 120" fill="none" stroke="#CFE3F7" stroke-width="14" opacity="0.65"/>
          <rect x="108" y="68" width="120" height="68" rx="14" fill="#DDF0DF" stroke="#B7DDBB" stroke-width="1.5"/>

          <!-- 电子安全围栏 -->
          ${
            c.fence.enabled
              ? `<circle cx="${fp.x.toFixed(1)}" cy="${fp.y.toFixed(1)}" r="${fencePxR.toFixed(1)}" fill="${c.fence.is_outside ? 'rgba(229,57,53,0.16)' : 'rgba(46,155,71,0.16)'}" stroke="${c.fence.is_outside ? '#C62828' : '#2E9B47'}" stroke-width="2" stroke-dasharray="5 4"/>`
              : ''
          }

          <!-- 宠物近期 GPS 活动轨迹 -->
          ${trackPoly ? `<polyline points="${trackPoly}" fill="none" stroke="#2E9B47" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/>` : ''}

          <!-- 主人 -> 宠物 测距引导线 -->
          <line x1="${op.x.toFixed(1)}" y1="${op.y.toFixed(1)}" x2="${pp.x.toFixed(1)}" y2="${pp.y.toFixed(1)}" stroke="${c.fence.is_outside ? '#C62828' : '#3B82F6'}" stroke-width="2.5" stroke-dasharray="5 4"/>
          <rect x="${(midX - 30).toFixed(1)}" y="${(midY - 11).toFixed(1)}" width="60" height="20" rx="10" fill="#FFFDF8" stroke="#2F2B28" stroke-width="1.5"/>
          <text x="${midX.toFixed(1)}" y="${(midY + 3).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="800" fill="#2F2B28">${esc(c.distance_label)}</text>

          <!-- 我的位置标 -->
          <circle cx="${op.x.toFixed(1)}" cy="${op.y.toFixed(1)}" r="12" fill="rgba(59,130,246,0.22)"/>
          <circle cx="${op.x.toFixed(1)}" cy="${op.y.toFixed(1)}" r="6" fill="#3B82F6" stroke="#FFFFFF" stroke-width="2"/>
          <text x="${op.x.toFixed(1)}" y="${(op.y + 19).toFixed(1)}" text-anchor="middle" font-size="10" font-weight="800" fill="#2F2B28">我</text>

          <!-- 宠物实时位置标 -->
          <circle cx="${pp.x.toFixed(1)}" cy="${pp.y.toFixed(1)}" r="20" fill="${c.fence.is_outside ? '#FFE2DF' : '#FCEEC3'}" stroke="${c.fence.is_outside ? '#C62828' : '#2F2B28'}" stroke-width="2.2"/>
          <image href="${esc(c.pet_avatar)}" x="${(pp.x - 16).toFixed(1)}" y="${(pp.y - 16).toFixed(1)}" width="32" height="32"/>
        </svg>
        <div class="collar-map-bar">
          <span>腾讯地图 GCJ-02 · ${c.tencent_map_configured ? '腾讯API已连' : '球面测距就绪'}</span>
          <span>${c.location.lat.toFixed(4)}, ${c.location.lng.toFixed(4)}</span>
        </div>
      </div>

      <!-- 实时定位与模拟测试按钮 -->
      <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:10px;">
        <button class="pill-tag active" id="collarRefreshBtn">📡 立即定位</button>
        <button class="pill-tag tile-yellow" data-sim-collar="walk">🐾 模拟走动</button>
        <button class="pill-tag" style="background:#FFE2DF; color:#B71C1C; border-color:#B71C1C;" data-sim-collar="escape">🚨 越界测试</button>
        <button class="pill-tag tile-mint" data-sim-collar="return">🏠 回到身边</button>
      </div>

      <!-- 项圈健康监测面板 -->
      <div class="sketch-card" style="margin-top:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div>
            <strong style="font-size:14.5px;">项圈健康监测</strong>
            <div style="font-size:11px; color:var(--color-ink-sub);">实时体征采集 · 心率/体温/呼吸/步数</div>
          </div>
          <span class="pill-tag" style="background:${c.health_status === 'normal' ? '#DDF0DF' : '#FFE2DF'}; color:${c.health_status === 'normal' ? '#1F602D' : '#C62828'};">
            ${c.health_status === 'normal' ? '✓ 体征平稳' : '! 需留意'}
          </span>
        </div>

        <div class="collar-vitals-grid">
          <div class="collar-vital-tile tile-pink">
            <div style="font-size:11px; font-weight:700;">实时心率</div>
            <div><span class="v-num">${c.vitals.heart_rate_bpm}</span> <small>bpm</small></div>
            <div style="font-size:10px; color:var(--color-ink-sub);">参考 ${c.vitals.heart_rate_range}</div>
          </div>
          <div class="collar-vital-tile tile-yellow">
            <div style="font-size:11px; font-weight:700;">体表体温</div>
            <div><span class="v-num">${Number(c.vitals.temperature_c).toFixed(1)}</span> <small>°C</small></div>
            <div style="font-size:10px; color:var(--color-ink-sub);">参考 ${c.vitals.temperature_range}</div>
          </div>
          <div class="collar-vital-tile tile-sky">
            <div style="font-size:11px; font-weight:700;">静息呼吸</div>
            <div><span class="v-num">${c.vitals.resp_rate_rpm}</span> <small>次/分</small></div>
            <div style="font-size:10px; color:var(--color-ink-sub);">参考 ${c.vitals.resp_rate_range}</div>
          </div>
          <div class="collar-vital-tile tile-mint">
            <div style="font-size:11px; font-weight:700;">今日步数</div>
            <div><span class="v-num">${c.vitals.steps_today}</span> <small>步</small></div>
            <div style="font-size:10px; color:var(--color-ink-sub);">睡眠 ${Number(c.vitals.sleep_hours).toFixed(1)} 小时</div>
          </div>
        </div>

        <div style="display:flex; gap:6px; align-items:center; margin-top:10px; flex-wrap:wrap;">
          <span style="font-size:11.5px; font-weight:700;">更新频率：</span>
          ${[
            { sec: 60, label: '1min' },
            { sec: 300, label: '5min' },
            { sec: 600, label: '10min' },
            { sec: 1800, label: '30min' },
            { sec: 3600, label: '1h' }
          ]
            .map(
              (f) =>
                `<button class="pill-tag ${(c.device.update_interval_sec || 300) === f.sec ? 'active' : ''}" data-collar-interval="${f.sec}">${f.label}</button>`
            )
            .join('')}
          <span style="font-size:10.5px; color:var(--color-ink-sub);">预计续航约 ${c.device.estimated_battery_days || 5} 天</span>
        </div>

        <div style="display:flex; gap:6px; align-items:center; margin-top:10px; flex-wrap:wrap;">
          <span style="font-size:11.5px; font-weight:700;">电子围栏半径：</span>
          ${[150, 300, 500, 1000]
            .map(
              (r) =>
                `<button class="pill-tag ${c.fence.radius_m === r ? 'active' : ''}" data-fence-radius="${r}">${r >= 1000 ? '1km' : r + 'm'}</button>`
            )
            .join('')}
        </div>

        <button class="sketch-cta-btn" id="collarSyncHealthBtn" style="margin-top:12px;">
          ${state.collarSynced ? '✓ 已同步今日体征到成长档案' : '同步今日项圈监测至健康档案 ★'}
        </button>
      </div>
    `;
  }

  // ====== 屏 3：记一件小事 ======
  function renderRecordCreate() {
    const rows = [
      { id: 'photo', label: '拍张照片', cat: 'growth', sub: '拍下瞬间', img: '/assets/icons/daily_photo.png' },
      { id: 'health', label: '健康记录', cat: 'health', sub: '驱虫疫苗', img: '/assets/icons/daily_deworm.png' },
      { id: 'care', label: '日常照护', cat: 'care', sub: '喂食喝水', img: '/assets/icons/daily_feed.png' },
      { id: 'growth', label: '成长里程碑', cat: 'growth', sub: '成长里程碑', img: '/assets/icons/daily_walk.png' },
      { id: 'expense', label: '养宠消费', cat: 'expense', sub: '养宠消费', img: '/assets/mascot/cat_face_checkup.png' }
    ];

    return `
      <div class="back-bar">
        <button class="back-btn" id="recBackBtn">‹</button>
        <span style="font-size:12px; color:var(--color-ink-sub);">${currentPet() ? `当前：${esc(currentPet().name)}` : '未建档'}</span>
      </div>

      <div style="text-align:center;">
        ${titleHtml('记一件小事', '照片优先，自动沉淀档案')}
      </div>

      <div class="record-rows-list">
        ${rows
          .map(
            (r) => `
          <button class="record-row-btn ${state.recordActiveRow === r.id ? 'selected' : ''}" data-rec-row="${r.id}" data-rec-cat="${r.cat}" data-rec-sub="${r.sub}">
            <span class="record-row-left">
              <img src="${r.img}" width="32" height="30" style="object-fit:contain;" alt="${r.label}" />
              <span>${r.label}</span>
            </span>
            <span>›</span>
          </button>`
          )
          .join('')}
      </div>

      ${
        state.recordActiveRow
          ? `<div class="sketch-card" style="margin-top:14px;">
               <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                 <strong style="font-size:14px;">快速记录 · ${esc(state.recordSubType)}</strong>
                 <label class="pill-tag tile-sky" style="cursor:pointer;">
                   + 上传照片 (${state.recordPhotos.length})
                   <input type="file" accept="image/jpeg,image/png,image/webp" id="recPhotoInput" style="display:none;" />
                 </label>
               </div>
               ${
                 state.recordPhotos.length
                   ? `<div class="upload-thumbs" style="margin-bottom:10px;">
                        ${state.recordPhotos.map((u) => `<img class="upload-thumb-img" src="${esc(u)}" alt="上传图" />`).join('')}
                      </div>`
                   : ''
               }
               <textarea class="field-control" id="recNoteInput" rows="2" placeholder="一句话记录小状态（不填也可直接存档）"></textarea>
               ${state.recordCategory === 'health' ? `<input class="field-control" id="recMedInput" placeholder="药名 / 疫苗名称（如：海乐妙）" />` : ''}
               <div style="display:flex; gap:8px;">
                 <input class="field-control" id="recWeightInput" type="number" step="0.05" placeholder="顺手记体重 kg" />
                 ${state.recordCategory === 'expense' || state.recordCategory === 'health' ? `<input class="field-control" id="recAmountInput" type="number" step="0.1" placeholder="金额 ¥（默认私密）" />` : ''}
               </div>
               <label style="display:flex; align-items:center; gap:8px; font-size:12.5px; margin-bottom:12px;">
                 <input type="checkbox" id="recNextRemCheck" ${state.recordCategory === 'health' ? 'checked' : ''} />
                 <span>自动推算 +30 天下一次周期提醒</span>
               </label>
               <div style="display:flex; gap:8px;">
                 <button class="sketch-cta-btn" id="recSavePrivateBtn" style="height:42px; font-size:13.5px;">仅私密存档</button>
                 <button class="sketch-outline-btn" id="recSaveSyncBtn" style="height:42px; font-size:13px;">存档并同步社区</button>
               </div>
             </div>`
          : ''
      }

      <div style="display:flex; justify-content:center; margin-top:18px;">
        <img src="/assets/mascot/cat_running.png" width="165" height="86" style="object-fit:contain;" alt="奔跑小猫与黄色四瓣花" />
      </div>
    `;
  }

  // ====== 屏 4：AI 症状快查 ======
  function renderAiVet() {
    const pet = currentPet();
    const sel = new Set(state.aiSelectedSymptoms);

    return `
      ${
        state.aiAnalyzing
          ? `<div class="ai-loading-overlay">
               <div class="ai-loading-box">
                 <img src="/assets/illustrations/scene_ai_vet.png" alt="小猫健康助手" />
                 <div style="font-size:15px; font-weight:800; margin-top:8px;">小猫健康助手正在结合档案分析…</div>
                 <div style="font-size:11.5px; color:var(--color-ink-sub); margin-top:6px;">已自动拼接品种、月龄、体重、免疫与过敏禁忌上下文</div>
               </div>
             </div>`
          : ''
      }

      <div class="back-bar">
        <button class="back-btn" id="aiBackBtn">‹</button>
        <span style="font-size:12px; color:var(--color-ink-sub);">${pet ? `绑定：${esc(pet.name)} (${pet.weight_kg}kg)` : '请先建档'}</span>
      </div>

      <div style="text-align:center;">
        ${titleHtml('AI症状快查', '关联档案，不用全网乱搜')}
      </div>

      ${
        pet
          ? `<div class="tile-sky" style="border:1.5px solid #2F2B28; border-radius:12px; padding:7px 11px; margin-top:10px; font-size:11.5px;">
               <strong>自动注入档案：</strong>${esc(pet.breed)} · ${esc(pet.age_label)} · ${pet.weight_kg}kg · 过敏：${esc((pet.allergies || []).join('、') || '无')}
             </div>`
          : ''
      }

      <!-- 2×3 手绘水彩症状猫咪格（symptoms_sheet.png 切图） -->
      <div class="symptom-grid">
        ${SYMPTOMS.map(
          (s) => `
          <button class="symptom-card ${sel.has(s.key) ? 'selected' : ''}" data-symptom="${s.key}">
            <img src="${s.img}" style="width:86px; height:64px; object-fit:contain;" alt="${s.key}" />
            <span>${s.key}</span>
          </button>`
        ).join('')}
      </div>

      <!-- 底部拍图/文字输入 -->
      <div class="symptom-input-bar">
        <input id="aiTextInput" value="${esc(state.aiText)}" placeholder="拍图或写两句症状" />
        <label style="cursor:pointer; display:flex; align-items:center;" title="拍图或上传症状照片">
          <img src="/assets/icons/daily_photo.png" width="28" height="26" style="object-fit:contain;" alt="拍图" />
          <input type="file" accept="image/jpeg,image/png,image/webp" id="aiPhotoInput" style="display:none;" />
        </label>
      </div>

      ${
        state.aiPhotos.length
          ? `<div class="upload-thumbs">
               ${state.aiPhotos.map((u) => `<img class="upload-thumb-img" src="${esc(u)}" alt="症状实拍" />`).join('')}
             </div>`
          : ''
      }

      <div style="font-size:11.5px; color:var(--color-ink-sub); margin:8px 0 8px;">*仅供参考，不替代兽医</div>

      <button class="sketch-cta-btn" id="aiSubmitBtn">AI立即分析 ★</button>

      ${
        state.aiHistory.length
          ? `<div style="margin-top:16px;">
               <div style="font-size:13px; font-weight:800; margin-bottom:8px;">历史问诊记录</div>
               ${state.aiHistory
                 .slice(0, 4)
                 .map(
                   (h, idx) => `
                 <div class="sketch-row" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px; cursor:pointer;" data-open-ai-hist="${idx}">
                   <div>
                     <div style="font-size:13px; font-weight:700;">${esc(h.result.headline)}</div>
                     <div style="font-size:11px; color:var(--color-ink-sub);">${esc(h.created_at.replace('T', ' ').slice(0, 16))}</div>
                   </div>
                   <span class="risk-badge risk-${h.risk_level}">${esc(h.result.risk_label)}</span>
                 </div>`
                 )
                 .join('')}
             </div>`
          : ''
      }
    `;
  }

  // ====== 屏 5：成长档案 ======
  function renderTimeline() {
    const pet = currentPet();
    const pts = state.weightPoints || [];

    let weightSvg = '';
    if (pts.length) {
      const vals = pts.map((p) => p.weight_kg);
      const minW = Math.min(...vals) - 0.25;
      const maxW = Math.max(...vals) + 0.25;
      const span = Math.max(0.4, maxW - minW);
      const w = 310;
      const h = 132;
      const coords = pts.map((p, i) => {
        const x = pts.length === 1 ? w / 2 : 28 + (i * (w - 56)) / (pts.length - 1);
        const y = h - 28 - ((p.weight_kg - minW) / span) * (h - 54);
        return { x, y, ...p };
      });
      const poly = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
      weightSvg = `
        <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:140px; background:#FDFBF5; border-radius:14px;">
          ${coords.length >= 2 ? `<polyline points="${poly}" fill="none" stroke="#2F2B28" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>` : ''}
          ${coords
            .map(
              (c) => `
            <circle cx="${c.x.toFixed(1)}" cy="${c.y.toFixed(1)}" r="4.8" fill="#FCEEC3" stroke="#2F2B28" stroke-width="1.8"/>
            <text x="${c.x.toFixed(1)}" y="${(c.y - 9).toFixed(1)}" text-anchor="middle" font-size="10.5" font-weight="700" fill="#2F2B28">${c.weight_kg}kg</text>
            <text x="${c.x.toFixed(1)}" y="${h - 8}" text-anchor="middle" font-size="10" fill="#7A746E">${esc(c.label)}</text>`
            )
            .join('')}
        </svg>`;
    }

    return `
      <div style="display:flex; justify-content:space-between; align-items:flex-start;">
        <div>${titleHtml('成长档案', '点滴日常，都好好存着')}</div>
        <button class="pill-tag tile-yellow" id="timelineCardBtn">档案卡/PDF</button>
      </div>

      <div style="display:flex; gap:7px; margin-top:12px;">
        <button class="pill-tag ${state.timelineTab === 'timeline' ? 'active' : ''}" data-tl-tab="timeline">时间线</button>
        <button class="pill-tag ${state.timelineTab === 'category' ? 'active' : ''}" data-tl-tab="category">分类</button>
        <button class="pill-tag ${state.timelineTab === 'weight' ? 'active' : ''}" data-tl-tab="weight">体重趋势</button>
      </div>

      ${
        state.timelineTab === 'category'
          ? `<div style="display:flex; gap:6px; margin-top:10px; flex-wrap:wrap;">
               ${[
                 ['all', '全部'],
                 ['health', '健康'],
                 ['care', '照护'],
                 ['growth', '成长'],
                 ['expense', '消费']
               ]
                 .map(
                   ([c, l]) =>
                     `<button class="pill-tag ${state.timelineCategory === c ? 'tile-yellow' : ''}" data-tl-cat="${c}">${l}</button>`
                 )
                 .join('')}
             </div>`
          : ''
      }

      ${
        state.timelineTab === 'weight'
          ? `<div class="sketch-card" style="margin-top:14px;">
               <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                 <strong style="font-size:14px;">${pet ? esc(pet.name) : '宠物'} 体重变化曲线</strong>
                 <span class="pill-tag tile-mint">${pet ? pet.weight_kg : '-'} kg</span>
               </div>
               ${weightSvg || '<p style="font-size:12px; color:var(--color-ink-sub);">暂无体重数据</p>'}
               <p style="font-size:11.5px; color:var(--color-ink-sub); margin:8px 0 0;">随手记录或提醒打卡填写体重后，曲线与就诊 PDF 自动同步。</p>
             </div>`
          : `<div style="margin-top:8px;">
               ${
                 state.timelineGroups.length
                   ? state.timelineGroups
                       .map(
                         (g) => `
                       <div class="month-divider">${esc(g.month)}</div>
                       ${g.records
                         .map((r) => {
                           const mmdd = (r.occurred_at || '').slice(5, 10).replace('-', '.');
                           const face = CAT_FACES[r.category] || '/assets/mascot/cat_face_happy.png';
                           return `
                           <div class="timeline-item" style="align-items:flex-start;">
                             <img class="timeline-face" src="${face}" alt="${esc(r.sub_type)}" />
                             <div style="flex:1; min-width:0;">
                               <div style="display:flex; justify-content:space-between; align-items:center;">
                                 <strong style="font-size:12.5px;">${mmdd}</strong>
                                 <span class="small-badge tile-yellow">${esc(r.sub_type)}</span>
                               </div>
                               <div style="font-size:13.5px; font-weight:700; margin-top:2px;">${esc(r.title)}</div>
                               ${r.note ? `<div style="font-size:11.5px; color:var(--color-ink-sub); margin-top:3px; line-height:1.4;">${esc(r.note)}</div>` : ''}
                               ${
                                 (r.photos || []).length
                                   ? `<div class="upload-thumbs">
                                        ${r.photos.map((ph) => `<img class="upload-thumb-img" src="${esc(ph)}" alt="记录图" />`).join('')}
                                      </div>`
                                   : ''
                               }
                             </div>
                           </div>`;
                         })
                         .join('')}`
                       )
                       .join('')
                   : `<div class="sketch-card" style="margin-top:14px; text-align:center;">
                        <img src="/assets/illustrations/scene_empty_state.png" width="140" height="106" style="object-fit:contain; margin-bottom:8px;" alt="空状态" />
                        <div style="font-size:13px; color:var(--color-ink-sub);">暂无成长记录，点底部蓝色 + 开始记录吧！</div>
                      </div>`
               }
             </div>`
      }
    `;
  }

  // ====== 屏 6：AI 分析结果 ======
  function renderAiResult() {
    const log = state.aiCurrentLog;
    if (!log) {
      return `
        <div class="back-bar"><button class="back-btn" id="resBackBtn">‹</button></div>
        ${titleHtml('AI分析结果')}
        <div class="sketch-card" style="margin-top:16px; text-align:center;">
          <img src="/assets/illustrations/scene_empty_state.png" width="140" height="106" style="object-fit:contain;" alt="空状态" />
          <p style="font-size:13px; color:var(--color-ink-sub);">还没有分诊结果，先去做一次 AI 症状快查吧！</p>
          <button class="sketch-cta-btn" id="goAiVetBtn">前往 AI 症状快查 ★</button>
        </div>`;
    }

    const res = log.result || {};
    const snap = log.pet_snapshot || {};
    const isRed = log.risk_level === 'red';
    const dStr = (log.created_at || '').slice(0, 10).replace(/^(\d{4})-(\d{2})-(\d{2})$/, '$1年$2月$3日');

    return `
      <!-- 顶部按 green / amber / red 动态切换状态色条 -->
      <div class="status-color-bar status-bar-${log.risk_level}">
        ${esc(res.risk_label || '居家观察')} · ${res.is_fallback ? '档案规则初筛引擎' : '多模态视觉大模型初筛'}
      </div>

      <div class="back-bar">
        <button class="back-btn" id="resBackBtn">‹</button>
        <span style="font-size:12px; font-weight:700;">${esc(dStr)}</span>
      </div>

      ${titleHtml('AI分析结果')}

      ${
        isRed
          ? `<div style="background:#FFE2DF; border:2px solid #C62828; border-radius:16px; padding:12px 14px; margin-top:10px; color:#C62828;">
               <div style="font-size:15px; font-weight:800;">紧急送医红线预警</div>
               <div style="font-size:12px; margin-top:4px; line-height:1.45;">
                 检测到高危关键词【${esc((res.matched_red_keywords || []).join('、'))}】，禁止仅居家观察或使用偏方，请立即前往附近 24 小时宠物医院！
               </div>
               <button id="redExportPdfBtn" style="margin-top:8px; width:100%; border:none; border-radius:999px; background:#C62828; color:#fff; font-weight:700; height:36px; font-size:12.5px; cursor:pointer;">
                 一键导出就诊 PDF 携带急诊 →
               </button>
             </div>`
          : ''
      }

      <div class="result-art-box">
        <img src="/assets/illustrations/scene_ai_vet.png" alt="AI听诊猫咪助手" />
      </div>

      ${
        (log.photo_urls || []).length
          ? `<div class="upload-thumbs" style="justify-content:center; margin-bottom:8px;">
               ${log.photo_urls.map((u) => `<img class="upload-thumb-img" src="${esc(u)}" alt="问诊实拍" />`).join('')}
             </div>`
          : ''
      }

      <div style="text-align:center;">
        <span class="risk-badge risk-${log.risk_level}">${esc(res.risk_label || '居家观察')}</span>
        <h2 style="font-size:19px; font-weight:800; margin:8px 0 3px;">${esc(res.headline || '')}</h2>
        <div style="font-size:12.5px; color:var(--color-ink-sub);">
          ${esc(snap.breed || '')} · ${snap.weight_kg || ''}kg · ${esc(snap.age_label || '')}
        </div>
      </div>

      <div class="advice-card-yellow">
        <div style="font-weight:800; margin-bottom:4px;">可能原因</div>
        ${(res.possible_causes || []).map((c) => `<div>• ${esc(c)}</div>`).join('')}

        <div style="font-weight:800; margin:8px 0 4px;">可执行观察 / 护理步骤</div>
        ${(res.home_care_steps || []).map((s, i) => `<div>${i + 1}. ${esc(s)}</div>`).join('')}

        <div style="font-weight:800; color:#C62828; margin:8px 0 4px;">立即送医红旗提示</div>
        ${(res.red_flags || []).map((f) => `<div style="color:#C62828;">${esc(f)}</div>`).join('')}

        <div style="font-size:11px; color:var(--color-ink-sub); border-top:1px dashed #C7B78A; padding-top:7px; margin-top:8px;">
          ${esc(res.disclaimer || '')}
        </div>
      </div>

      <div style="display:flex; gap:10px; margin-top:10px;">
        <button class="sketch-cta-btn" id="aiSaveRecordBtn" style="height:44px; font-size:13.5px;">
          ${log.saved_record_id ? '✓ 已存入健康档案' : '存入健康档案'}
        </button>
        <button class="sketch-cta-btn" id="aiCreateRemBtn" style="height:44px; font-size:13.5px;">
          ${log.linked_reminder_id ? '✓ 已设复查提醒' : `设复查提醒 (${res.suggested_followup_hours || 12}h)`}
        </button>
      </div>
    `;
  }

  const COMMUNITY_FEATURES = [
    { id: 'deworm', tag: '打卡', title: '驱虫打卡', desc: '晒驱虫疫苗打卡，自动同步成长档案', cls: 'tile-yellow', img: '/assets/icons/daily_deworm.png', group: 'review', mode: 'posts', postType: 'daily' },
    { id: 'qa', tag: '问答', title: '经验问答', desc: '关联公开宠物档案提问，好经验一键收藏进档案', cls: 'tile-sky', img: '/assets/mascot/cat_peeking.png', group: 'qa', mode: 'posts', postType: 'qa' },
    { id: 'walk', tag: '同城', title: '同城遛狗', desc: '仅展城市/区县，发现同城遛宠群与草坪活动', cls: 'tile-mint', img: '/assets/icons/daily_walk.png', group: 'local', mode: 'local_all' },
    { id: 'friendly', tag: '地图', title: '宠物友好', desc: '宠物友好咖啡馆、公园与饮水补给攻略', cls: 'tile-lavender', img: '/assets/mascot/cat_face_happy.png', group: 'local', mode: 'friendly' },
    { id: 'help', tag: '互助', title: '寻宠互助', desc: '同城走失协查与养宠互助专区', cls: 'tile-yellow', img: '/assets/mascot/cat_face_calm.png', group: 'local', mode: 'posts', postType: 'help' },
    { id: 'review', tag: '实测', title: '好物测评', desc: '玻璃胃主粮、猫砂与护理用品真实回购实测', cls: 'tile-pink', img: '/assets/icons/daily_feed.png', group: 'review', mode: 'posts', postType: 'review' },
    { id: 'party', tag: '活动', title: '周末聚会', desc: '同城毛孩子线下聚会 · 绑宠报名与现场打卡', cls: 'tile-lavender', img: '/assets/illustrations/scene_community.png', group: 'local', mode: 'events' },
    { id: 'notes', tag: '笔记', title: '收藏备注', desc: '从社区评论一键收藏到自家宠物档案的护理心得', cls: 'tile-mint', img: '/assets/mascot/yellow_flower.png', group: 'qa', mode: 'notes' },
    { id: 'badge', tag: '勋章', title: '成长勋章', desc: '参与官方打卡挑战，点亮毛孩子成长贴纸', cls: 'tile-sky', img: '/assets/icons/daily_photo.png', group: 'review', mode: 'badges' }
  ];

  // ====== 屏 7：社区同城（先呈现极简九宫格，点击某功能再展开专属内容） ======
  function renderCommunity() {
    const pet = currentPet();
    const feat = state.commActiveFeature === 'discussions'
      ? { id: 'discussions', mode: 'discussions' }
      : (state.commActiveFeature ? COMMUNITY_FEATURES.find((f) => f.id === state.commActiveFeature) : null);

    // 视图 1：极简九宫格主界面（不堆砌长流）
    if (!feat) {
      const visible =
        state.commHubFilter === 'all'
          ? COMMUNITY_FEATURES
          : COMMUNITY_FEATURES.filter((f) => f.group === state.commHubFilter);

      return `
        <div style="display:flex; justify-content:space-between; align-items:flex-start;">
          <div>${titleHtml('社区同城', '经验互助，收藏进档案')}</div>
          <button class="pill-tag active" id="openNewPostBtn">+ 发帖</button>
        </div>

        <div style="display:flex; gap:6px; margin-top:12px; flex-wrap:wrap;">
          <button class="pill-tag ${state.commHubFilter === 'all' ? 'active' : ''}" data-hub-filter="all">全部</button>
          <button class="pill-tag ${state.commHubFilter === 'qa' ? 'active' : ''}" data-hub-filter="qa">问答</button>
          <button class="pill-tag ${state.commHubFilter === 'local' ? 'active' : ''}" data-hub-filter="local">同城</button>
          <button class="pill-tag ${state.commHubFilter === 'review' ? 'active' : ''}" data-hub-filter="review">★测评</button>
        </div>

        <div class="sticker-grid-3x3" style="margin-top:14px;">
          ${visible
            .map(
              (s) => `
            <button class="sticker-cell ${s.cls}" style="min-height:102px; padding:10px 6px 8px;" data-open-feature="${s.id}">
              <span class="st-top" style="opacity:0.65; font-size:10px;">#${s.tag}</span>
              <img src="${s.img}" width="46" height="40" style="object-fit:contain;" alt="${s.title}" />
              <span class="st-bot" style="font-weight:800; font-size:11.5px;">${s.title}</span>
            </button>`
            )
            .join('')}
        </div>

        <!-- 社区同城底部空白区：宠物讨论组特色卡片（使用用户上传的双猫聊天插画） -->
        <button class="disc-banner-card" id="openDiscussionsCard">
          <img class="disc-banner-thumb" src="/assets/illustrations/scene_discussion_group.jpg" alt="宠物讨论组" />
          <div style="flex:1; min-width:0;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:6px;">
              <strong style="font-size:15px; color:var(--color-ink);">宠物讨论组</strong>
              <span class="small-badge tile-yellow" style="border:1.3px solid #2F2B28;">加入 / 自建 →</span>
            </div>
            <div style="font-size:11.5px; color:var(--color-ink-sub); margin-top:5px; line-height:1.4;">
              金渐层 · 边牧 · 博美等品种交流圈<br/>支持加入已有讨论组或自定义头像建组
            </div>
          </div>
        </button>
      `;
    }

    // 视图 1.5：宠物讨论组（讨论组列表 & 单个讨论组聊天室）
    if (state.commActiveFeature === 'discussions') {
      if (state.activeDiscussion) {
        const g = state.activeDiscussion;
        return `
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <button class="pill-tag" id="discBackListBtn">‹ 返回讨论组</button>
            <button class="pill-tag ${g.joined ? '' : 'active'}" data-toggle-disc-join="${g.id}">
              ${g.joined ? '✓ 已加入' : '+ 加入讨论组'}
            </button>
          </div>

          <div class="sketch-card" style="display:flex; align-items:center; gap:11px; margin-bottom:12px;">
            <img class="disc-avatar-circle" style="width:54px; height:54px;" src="${esc(g.avatar_url)}" alt="${esc(g.name)}" />
            <div style="flex:1; min-width:0;">
              <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                <strong style="font-size:15px;">${esc(g.name)}</strong>
                <span class="small-badge tile-yellow">${esc(g.breed_tag)}</span>
              </div>
              <div style="font-size:11.5px; color:var(--color-ink-sub); margin-top:4px; line-height:1.4;">
                ${g.member_count} 位家长 · ${esc(g.description)}
              </div>
            </div>
          </div>

          <div style="margin-bottom:12px;">
            ${state.activeDiscussionMessages
              .map(
                (m) => `
              <div class="sketch-card" style="margin-bottom:10px;">
                <div style="display:flex; justify-content:space-between; align-items:center;">
                  <div style="display:flex; align-items:center; gap:7px;">
                    <img src="${esc(m.author_avatar)}" width="26" height="26" style="border-radius:50%; object-fit:cover; border:1.2px solid #2F2B28; background:#FDFBF5;" />
                    <strong style="font-size:12px;">${esc(m.author_name)}</strong>
                  </div>
                  <button class="pill-tag tile-yellow" style="padding:2px 8px; font-size:10.5px;" data-save-dmsg="${m.id}">★ 收藏进档案</button>
                </div>
                <div style="font-size:12.5px; line-height:1.5; margin-top:7px;">${esc(m.content)}</div>
                ${m.image_url ? `<div class="upload-thumbs"><img class="upload-thumb-img" style="width:82px; height:82px;" src="${esc(m.image_url)}" alt="讨论配图" /></div>` : ''}
              </div>`
              )
              .join('')}
          </div>

          <div class="sketch-card">
            <div style="display:flex; gap:6px; align-items:center;">
              <input class="field-control" id="discMsgInput" style="margin:0; height:36px; font-size:12px;" placeholder="在「${esc(g.name)}」聊两句..." />
              <label class="pill-tag tile-sky" style="cursor:pointer; padding:6px 10px;">
                图
                <input type="file" accept="image/jpeg,image/png,image/webp" id="discMsgPhotoInput" style="display:none;" />
              </label>
              <button class="pill-tag active" id="discSendMsgBtn">发送</button>
            </div>
            ${state.discMsgPhoto ? `<div class="upload-thumbs"><img class="upload-thumb-img" src="${esc(state.discMsgPhoto)}" alt="待发图" /></div>` : ''}
          </div>
        `;
      }

      return `
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
          <button class="pill-tag" id="commBackHubBtn">‹ 返回九宫格</button>
          <button class="pill-tag active" id="openCreateDiscBtn">+ 创建讨论组</button>
        </div>

        <div style="background:#FDF7E9; border:1.8px solid #2F2B28; border-radius:18px; overflow:hidden; margin-bottom:12px;">
          <img src="/assets/illustrations/scene_discussion_group.jpg" style="width:100%; height:186px; object-fit:contain; display:block;" alt="宠物讨论组主图" />
          <div style="padding:10px 12px; background:#FCEEC3; border-top:1.6px solid #2F2B28;">
            <strong style="font-size:15px; display:block;">宠物讨论组</strong>
            <span style="font-size:11.5px; color:#5A534D;">金渐层、边牧、博美、布偶、柯基…加入同品种圈子，或自定义头像创建讨论组</span>
          </div>
        </div>

        <input class="field-control" id="discSearchInput" value="${esc(state.discSearch)}" placeholder="搜索品种讨论组（如：金渐层 / 边牧 / 博美）" />

        <div style="display:flex; gap:6px; margin-bottom:12px; flex-wrap:wrap;">
          <button class="pill-tag ${state.discFilter === 'all' ? 'active' : ''}" data-disc-filter="all">全部 (${state.discussions.length})</button>
          <button class="pill-tag ${state.discFilter === 'joined' ? 'active' : ''}" data-disc-filter="joined">我已加入</button>
          <button class="pill-tag ${state.discFilter === 'cat' ? 'active' : ''}" data-disc-filter="cat">猫咪</button>
          <button class="pill-tag ${state.discFilter === 'dog' ? 'active' : ''}" data-disc-filter="dog">狗狗</button>
        </div>

        <div>
          ${
            state.discussions.length
              ? state.discussions
                  .map(
                    (g) => `
                  <div class="sketch-card" style="margin-bottom:10px;">
                    <div style="display:flex; align-items:center; gap:10px;">
                      <img class="disc-avatar-circle" src="${esc(g.avatar_url)}" alt="${esc(g.name)}" style="cursor:pointer;" data-enter-disc="${g.id}" />
                      <div style="flex:1; min-width:0; cursor:pointer;" data-enter-disc="${g.id}">
                        <div style="display:flex; align-items:center; gap:6px; flex-wrap:wrap;">
                          <strong style="font-size:14px;">${esc(g.name)}</strong>
                          <span class="small-badge tile-sky">${esc(g.breed_tag)}</span>
                        </div>
                        <div style="font-size:11.5px; color:#5A534D; margin:3px 0; line-height:1.4; overflow:hidden; text-overflow:ellipsis; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical;">
                          ${esc(g.description)}
                        </div>
                        <div style="font-size:11px; color:var(--color-ink-sub);">${g.member_count} 位家长 · ${g.message_count} 条讨论</div>
                      </div>
                      <button class="pill-tag ${g.joined ? '' : 'active'}" data-toggle-disc-join="${g.id}">
                        ${g.joined ? '已加入' : '+ 加入'}
                      </button>
                    </div>
                  </div>`
                  )
                  .join('')
              : `<div class="sketch-card" style="text-align:center;">
                   <img src="/assets/illustrations/scene_empty_state.png" width="124" height="96" style="object-fit:contain;" alt="空状态" />
                   <div style="font-size:12px; color:var(--color-ink-sub); margin-top:6px;">没找到匹配的讨论组，点右上角「+ 创建讨论组」建一个吧！</div>
                 </div>`
          }
        </div>
      `;
    }

    // 视图 2：选中某一功能后的专属内容页
    const renderPostCard = (p) => `
      <div class="sketch-card" style="margin-bottom:12px;">
        <div style="display:flex; justify-content:space-between; align-items:center;">
          <div style="display:flex; align-items:center; gap:8px;">
            <img src="${esc(p.author_avatar)}" width="30" height="30" style="object-fit:cover; border-radius:50%; background:#FDFBF5; border:1.2px solid #2F2B28;" />
            <div>
              <div style="font-size:12.5px; font-weight:800;">${esc(p.author_name)}</div>
              <div style="font-size:10.5px; color:var(--color-ink-sub);">${esc(p.city_district || '养宠经验圈')}</div>
            </div>
          </div>
          <span class="small-badge ${feat.cls}">${esc(feat.title)}</span>
        </div>

        ${
          p.pet_public_summary
            ? `<div class="tile-mint" style="border-radius:10px; padding:5px 10px; font-size:11px; font-weight:700; margin-top:8px;">
                 关联公开档案：${esc(p.pet_public_summary.name)} · ${esc(p.pet_public_summary.breed)} · ${p.pet_public_summary.weight_kg || '-'}kg
               </div>`
            : ''
        }

        <div style="font-size:14px; font-weight:800; margin-top:8px;">${esc(p.title)}</div>
        <div style="font-size:12.5px; line-height:1.5; margin-top:4px;">${esc(p.content)}</div>

        ${
          (p.images || []).length
            ? `<div class="upload-thumbs">
                 ${p.images.map((im) => `<img class="upload-thumb-img" style="width:78px; height:78px;" src="${esc(im)}" alt="帖子配图" />`).join('')}
               </div>`
            : ''
        }

        ${
          p.has_medical_tip
            ? `<div class="tile-yellow" style="border-radius:10px; padding:6px 10px; font-size:11px; margin-top:8px;">
                 ${esc(p.medical_disclaimer)}
               </div>`
            : ''
        }

        <div style="display:flex; justify-content:space-between; align-items:center; margin-top:9px; font-size:12px;">
          <button class="pill-tag" data-like-post="${p.id}">♡ 赞 ${p.likes_count}</button>
          <span style="color:var(--color-ink-sub);">评论 ${(p.comments || []).length}</span>
        </div>

        ${
          (p.comments || []).length
            ? `<div style="background:#FDFBF5; border-radius:12px; padding:8px 10px; margin-top:8px;">
                 ${p.comments
                   .map(
                     (c) => `
                   <div style="padding:5px 0; border-bottom:1px dashed #E5DDD0;">
                     <div style="display:flex; justify-content:space-between; align-items:center;">
                       <strong style="font-size:11.5px;">${esc(c.author_name)}</strong>
                       <button class="pill-tag tile-yellow" style="padding:2px 8px; font-size:10.5px;" data-save-cmt="${c.id}">★ 收藏进档案备注</button>
                     </div>
                     <div style="font-size:12px; margin-top:3px; line-height:1.45;">${esc(c.content)}</div>
                   </div>`
                   )
                   .join('')}
               </div>`
            : ''
        }

        <div style="display:flex; gap:6px; margin-top:8px;">
          <input class="field-control" style="margin:0; height:34px; font-size:12px;" data-cmt-input="${p.id}" placeholder="写一条养宠经验评论..." />
          <button class="pill-tag active" data-send-cmt="${p.id}">发送</button>
        </div>
      </div>`;

    let bodyHtml = '';
    if (feat.mode === 'posts') {
      bodyHtml = state.posts.length
        ? state.posts.map(renderPostCard).join('')
        : `<div class="sketch-card" style="text-align:center;">
             <img src="/assets/illustrations/scene_empty_state.png" width="136" height="106" style="object-fit:contain;" alt="空状态" />
             <div style="font-size:12.5px; color:var(--color-ink-sub); margin-top:6px;">该板块暂无动态，点右上角「+ 发帖」成为第一位分享者吧！</div>
           </div>`;
    } else if (feat.mode === 'local_all' || feat.mode === 'events') {
      bodyHtml = `
        <div style="font-size:13.5px; font-weight:800; margin-bottom:8px;">同城活动（仅展城市/区县）</div>
        ${state.events
          .map(
            (ev) => `
          <div class="sketch-card" style="margin-bottom:12px; cursor:pointer;" data-open-event="${ev.id}">
            <div style="background:#FDFBF5; border-radius:14px; padding:8px; text-align:center; margin-bottom:8px;">
              <img src="/assets/illustrations/scene_community.png" width="180" height="118" style="object-fit:contain;" alt="同城活动插画" />
            </div>
            <div style="display:flex; justify-content:space-between; align-items:center;">
              <span class="pill-tag tile-mint">${esc(ev.city_district)}</span>
              <span style="font-size:11.5px; color:var(--color-ink-sub);">${ev.participant_count}/${ev.max_participants} 宠已报名</span>
            </div>
            <div style="font-size:15px; font-weight:800; margin-top:8px;">${esc(ev.title)}</div>
            <div style="font-size:11.5px; color:var(--color-ink-sub); margin-top:3px;">时间：${esc(ev.event_time.replace('T', ' ').slice(0, 16))}</div>
            <div class="tile-yellow" style="border-radius:10px; padding:7px 10px; font-size:11.5px; margin-top:8px;">安全提示：${esc(ev.safety_tips)}</div>
            <button class="sketch-cta-btn" style="height:40px; font-size:13px; margin-top:10px;">查看详情 · 绑宠报名 / 现场打卡 →</button>
          </div>`
          )
          .join('')}
        ${
          feat.mode === 'local_all'
            ? `<div style="font-size:13.5px; font-weight:800; margin:14px 0 8px;">同城 / 同品种互助群</div>
               ${state.groups
                 .map(
                   (g) => `
                 <div class="sketch-row" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                   <div style="padding-right:8px;">
                     <div style="font-size:13px; font-weight:800;">${esc(g.name)}</div>
                     <div style="font-size:11px; color:var(--color-ink-sub);">${esc(g.city_district)} · ${g.member_count} 位家长</div>
                   </div>
                   <button class="pill-tag ${g.joined ? '' : 'active'}" data-join-group="${g.id}">${g.joined ? '已加入' : '+ 加入'}</button>
                 </div>`
                 )
                 .join('')}`
            : ''
        }`;
    } else if (feat.mode === 'friendly') {
      const friendlyGroups = state.groups.filter((g) => g.category === 'friendly_place' || g.category === 'city');
      bodyHtml = `
        ${state.posts.map(renderPostCard).join('')}
        <div style="font-size:13.5px; font-weight:800; margin:12px 0 8px;">宠物友好地图与同城群</div>
        ${friendlyGroups
          .map(
            (g) => `
          <div class="sketch-row" style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
            <div style="padding-right:8px;">
              <div style="font-size:13px; font-weight:800;">${esc(g.name)}</div>
              <div style="font-size:11px; color:var(--color-ink-sub);">${esc(g.city_district)} · ${g.member_count} 位家长</div>
            </div>
            <button class="pill-tag ${g.joined ? '' : 'active'}" data-join-group="${g.id}">${g.joined ? '已加入' : '+ 加入'}</button>
          </div>`
          )
          .join('')}`;
    } else if (feat.mode === 'notes') {
      const notes = (pet && pet.experience_notes) || [];
      bodyHtml = notes.length
        ? notes
            .map(
              (n) => `
            <div class="sketch-card" style="margin-bottom:10px;">
              <span class="pill-tag tile-yellow">${esc(n.tag)} · 来自 ${esc(n.source_author)}</span>
              <div style="font-size:13px; line-height:1.5; margin-top:8px;">${esc(n.content)}</div>
              <div style="font-size:11px; color:var(--color-ink-sub); margin-top:6px;">已沉淀至「${esc(pet.name)}」档案 · ${esc(n.saved_at)}</div>
            </div>`
            )
            .join('')
        : `<div class="sketch-card" style="text-align:center;">
             <img src="/assets/illustrations/scene_empty_state.png" width="136" height="106" style="object-fit:contain;" alt="空备注" />
             <div style="font-size:12.5px; color:var(--color-ink-sub); margin-top:6px;">还没有收藏的经验备注，去「经验问答」评论区点收藏吧！</div>
           </div>`;
    } else if (feat.mode === 'badges') {
      const st = state.stats || { companion_days: 0, record_count: 0, sticker_count: 0 };
      bodyHtml = `
        <div class="sketch-card" style="margin-bottom:12px;">
          <div style="font-size:13.5px; font-weight:800; margin-bottom:8px;">${pet ? esc(pet.name) : '毛孩子'} 的成长勋章</div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px;">
            <div class="tile-yellow" style="border:1.5px solid #2F2B28; border-radius:14px; padding:10px; text-align:center;">
              <strong style="font-size:18px; display:block;">${st.sticker_count} 张</strong>
              <span style="font-size:11px; color:var(--color-ink-sub);">已点亮贴纸</span>
            </div>
            <div class="tile-mint" style="border:1.5px solid #2F2B28; border-radius:14px; padding:10px; text-align:center;">
              <strong style="font-size:18px; display:block;">${st.record_count} 条</strong>
              <span style="font-size:11px; color:var(--color-ink-sub);">累计档案记录</span>
            </div>
          </div>
        </div>
        ${state.posts.map(renderPostCard).join('')}`;
    }

    return `
      <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
        <button class="pill-tag" id="commBackHubBtn">‹ 返回九宫格</button>
        ${
          feat.mode === 'posts' || feat.mode === 'friendly'
            ? `<button class="pill-tag active" id="openNewPostBtn">+ 发帖</button>`
            : ''
        }
      </div>

      <div class="${feat.cls}" style="border:1.8px solid #2F2B28; border-radius:18px; padding:12px 14px; display:flex; align-items:center; gap:12px; margin-bottom:14px;">
        <img src="${feat.img}" width="54" height="48" style="object-fit:contain; flex-shrink:0;" alt="${feat.title}" />
        <div>
          <div style="font-size:16px; font-weight:800;">${esc(feat.title)}</div>
          <div style="font-size:11.5px; color:#5A534D; margin-top:2px;">${esc(feat.desc)}</div>
        </div>
      </div>

      <div>${bodyHtml}</div>
    `;
  }

  // ====== 同城活动详情与现场打卡 ======
  function renderEventDetail() {
    const ev = state.activeEvent;
    if (!ev) return renderCommunity();
    const pet = currentPet();
    const me = pet && (ev.participants || []).find((p) => p.pet_id === pet.id);

    return `
      <div class="back-bar">
        <button class="back-btn" id="evBackBtn">‹</button>
        <span class="pill-tag tile-mint">${esc(ev.city_district)} · 仅展区县</span>
      </div>
      <div style="background:#FFFDF8; border:1.6px solid #2F2B28; border-radius:18px; padding:10px; text-align:center; margin-bottom:10px;">
        <img src="/assets/illustrations/scene_community.png" width="196" height="128" style="object-fit:contain;" alt="同城聚会头图" />
      </div>
      ${titleHtml(ev.title, `活动时间：${ev.event_time.replace('T', ' ').slice(0, 16)}`)}

      <div class="sketch-card" style="margin-top:12px;">
        <div style="font-size:13px; font-weight:800;">活动介绍 & 宠物要求</div>
        <p style="font-size:12.5px; line-height:1.5; margin:6px 0;">${esc(ev.description)}</p>
        <p style="font-size:12px; color:var(--color-ink-sub); margin:4px 0;">要求：${esc(ev.pet_requirements)}</p>
      </div>

      <div class="advice-card-yellow">
        <strong>同城线下安全提示：</strong>${esc(ev.safety_tips)}
      </div>

      <div class="sketch-card" style="margin-bottom:12px;">
        <div style="font-size:13px; font-weight:800; margin-bottom:8px;">已报名毛孩子 (${ev.participant_count}/${ev.max_participants})</div>
        <div style="display:flex; flex-wrap:wrap; gap:6px;">
          ${
            ev.participants.length
              ? ev.participants.map((p) => `<span class="pill-tag tile-yellow">${esc(p.pet_name)} (${esc(p.pet_breed)})${p.checked_in ? ' ✓已打卡' : ''}</span>`).join('')
              : '<span style="font-size:12px; color:var(--color-ink-sub);">快来成为第一只报名的毛孩子！</span>'
          }
        </div>
      </div>

      ${!me ? `<button class="sketch-cta-btn" id="evRegisterBtn" style="margin-bottom:12px;">绑宠报名（自动写入活动前 2h 提醒）</button>` : ''}

      ${
        !me || !me.checked_in
          ? `<div class="sketch-card">
               <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
                 <strong style="font-size:13.5px;">现场打卡（自动写入成长记录）</strong>
                 <label class="pill-tag tile-sky" style="cursor:pointer;">
                   ${state.activeEventCheckinPhoto ? '✓ 已传现场照' : '+ 拍现场照'}
                   <input type="file" accept="image/jpeg,image/png,image/webp" id="evPhotoInput" style="display:none;" />
                 </label>
               </div>
               ${
                 state.activeEventCheckinPhoto
                   ? `<div class="upload-thumbs" style="margin-bottom:8px;">
                        <img class="upload-thumb-img" src="${esc(state.activeEventCheckinPhoto)}" alt="现场打卡照" />
                      </div>`
                   : ''
               }
               <input class="field-control" id="evCheckinNote" value="带毛孩子来同城聚会晒太阳，开心满分！" />
               <label style="display:flex; align-items:center; gap:8px; font-size:12px; margin-bottom:10px;">
                 <input type="checkbox" id="evCheckinSync" checked />
                 <span>同步生成一条社区打卡帖（仅展示区县）</span>
               </label>
               <button class="sketch-cta-btn" id="evCheckinBtn">现场拍照打卡 →</button>
             </div>`
          : `<div class="tile-mint" style="border:1.8px solid #2F2B28; border-radius:16px; padding:12px; text-align:center; font-size:13px; font-weight:700;">
               ✓ 已完成现场打卡，成长记录与社区动态已自动沉淀！
             </div>`
      }
    `;
  }

  // ====== 屏 8：我的小角落 ======
  function renderProfile() {
    const pet = currentPet();
    const st = state.stats || { companion_days: 0, record_count: 0, sticker_count: 0, overdue_reminders: 0 };

    return `
      <div style="display:flex; justify-content:space-between; align-items:flex-start;">
        <div>${titleHtml('我的小角落', '把毛孩子的日子，好好收着')}</div>
        ${
          pet
            ? `<label class="avatar-upload-pill" title="更换当前宠物头像">
                 <img src="${esc(pet.avatar_url || '/assets/mascot/cat_peeking.png')}" alt="头像" />
                 <span>换头像</span>
                 <input type="file" accept="image/jpeg,image/png,image/webp" id="profAvatarUpload" style="display:none;" />
               </label>`
            : ''
        }
      </div>

      <div style="display:flex; gap:6px; flex-wrap:wrap; margin-top:10px;">
        ${state.pets
          .map(
            (p) =>
              `<button class="pill-tag ${pet && p.id === pet.id ? 'active' : ''}" data-switch-pet="${p.id}">${esc(p.name)}</button>`
          )
          .join('')}
        <button class="pill-tag tile-sky" id="profAddPetBtn">+ 添毛孩子</button>
      </div>

      <div style="display:flex; justify-content:center; margin:8px 0 4px;">
        <img src="/assets/illustrations/scene_archive_box.png" width="230" height="176" style="object-fit:contain;" alt="我的档案盒主插画" />
      </div>

      <div class="profile-stats">
        <div><strong>${st.companion_days}天</strong><span>陪伴</span></div>
        <div><strong>${st.record_count}条</strong><span>记录</span></div>
        <div><strong>${st.sticker_count}张</strong><span>贴纸</span></div>
      </div>

      <button class="sketch-cta-btn" id="profOpenCardBtn">打开宠物档案卡 →</button>

      <div style="margin-top:12px; border-top:1px solid #E9E2D8;">
        <button class="profile-menu-item" data-prof-panel="reminders">
          <span style="display:flex; align-items:center; gap:8px;">
            <img src="/assets/icons/daily_deworm.png" width="22" height="22" style="object-fit:contain;" alt="提醒" />
            <span>精细提醒 19:00</span>
            ${st.overdue_reminders > 0 ? `<span class="small-badge" style="background:#FFE2DF; color:#C62828;">逾期 ${st.overdue_reminders}</span>` : ''}
          </span>
          <span>›</span>
        </button>

        ${
          state.profilePanel === 'reminders'
            ? `<div class="sketch-card" style="margin:8px 0;">
                 <div style="display:flex; gap:6px; margin-bottom:10px;">
                   <input class="field-control" id="newRemTitleInput" style="margin:0; height:34px;" placeholder="新增提醒（如：洗耳朵）" />
                   <button class="pill-tag active" id="addRemBtn">添加</button>
                 </div>
                 ${state.reminders
                   .map(
                     (r) => `
                   <div style="display:flex; justify-content:space-between; align-items:center; padding:8px 0; border-bottom:1px dashed #E7E0D4;">
                     <div style="padding-right:6px;">
                       <div style="font-size:13px; font-weight:700;">${esc(r.title)}</div>
                       <div style="font-size:11px; color:var(--color-ink-sub);">${esc(r.next_trigger_at.replace('T', ' ').slice(0, 16))} · ${esc(r.status)}</div>
                     </div>
                     ${
                       r.status !== 'done' && r.status !== 'skipped'
                         ? `<div style="display:flex; gap:5px;">
                              <button class="pill-tag tile-mint" data-prof-complete="${r.id}">${r.status === 'overdue' ? '补录' : '完成'}</button>
                              <button class="pill-tag" data-prof-skip="${r.id}">跳过</button>
                            </div>`
                         : `<span style="font-size:11px; color:var(--color-ink-sub);">${r.status === 'done' ? '✓已完成' : '已跳过'}</span>`
                     }
                   </div>`
                   )
                   .join('')}
               </div>`
            : ''
        }

        <button class="profile-menu-item" data-prof-panel="privacy">
          <span style="display:flex; align-items:center; gap:8px;">
            <img src="/assets/icons/daily_walk.png" width="22" height="22" style="object-fit:contain;" alt="隐私" />
            <span>隐私与同城</span>
          </span>
          <span>›</span>
        </button>
        ${
          state.profilePanel === 'privacy' && pet
            ? `<div class="sketch-card" style="margin:8px 0; font-size:12.5px;">
                 <label style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
                   <span>发帖默认隐藏价格与病历明细</span>
                   <input type="checkbox" data-priv-toggle="default_hide_sensitive" ${pet.privacy_settings.default_hide_sensitive ? 'checked' : ''} />
                 </label>
                 <label style="display:flex; justify-content:space-between; align-items:center;">
                   <span>同城圈仅展示区县定位（${esc(pet.privacy_settings.city_district || '上海市 · 徐汇区')}）</span>
                   <input type="checkbox" data-priv-toggle="allow_city_discovery" ${pet.privacy_settings.allow_city_discovery ? 'checked' : ''} />
                 </label>
               </div>`
            : ''
        }

        <button class="profile-menu-item" data-prof-panel="notes">
          <span style="display:flex; align-items:center; gap:8px;">
            <img src="/assets/mascot/yellow_flower.png" width="22" height="22" style="object-fit:contain;" alt="备注" />
            <span>收藏的经验备注 (${pet ? (pet.experience_notes || []).length : 0})</span>
          </span>
          <span>›</span>
        </button>
        ${
          state.profilePanel === 'notes' && pet
            ? `<div class="sketch-card" style="margin:8px 0;">
                 ${
                   (pet.experience_notes || []).length
                     ? pet.experience_notes
                         .map(
                           (n) => `
                       <div style="background:#FDFBF5; border-radius:10px; padding:8px 10px; margin-bottom:8px;">
                         <div style="font-size:11px; font-weight:700; color:var(--color-ink-sub);">${esc(n.tag)} · 来自 ${esc(n.source_author)}</div>
                         <div style="font-size:12.5px; margin-top:3px; line-height:1.45;">${esc(n.content)}</div>
                       </div>`
                         )
                         .join('')
                     : `<div style="text-align:center;">
                          <img src="/assets/illustrations/scene_empty_state.png" width="110" height="84" style="object-fit:contain;" alt="空备注" />
                          <div style="font-size:12px; color:var(--color-ink-sub);">去「社区同城」点收藏评论，经验会自动存入这里！</div>
                        </div>`
                 }
               </div>`
            : ''
        }

        <button class="profile-menu-item" data-prof-panel="mall">
          <span style="display:flex; align-items:center; gap:8px;">
            <img src="/assets/icons/daily_feed.png" width="22" height="22" style="object-fit:contain;" alt="好物" />
            <span>好物小铺 · 敬请期待</span>
          </span>
          <span>›</span>
        </button>
        ${
          state.profilePanel === 'mall'
            ? `<div class="advice-card-yellow" style="margin:8px 0;">
                 <strong>二期场景化宠物商城（已预留 product_id 钩子）：</strong><br/>
                 未来将按驱虫周期、体质过敏项与 AI 建议温和推荐安心护理品与主粮，绝不强行弹窗。
               </div>`
            : ''
        }
      </div>
    `;
  }

  // ====== 弹窗：3 步冷启动快速建档 ======
  function openOnboardingModal(onDone) {
    let step = 1;
    let form = {
      species: 'cat',
      avatar_url: '/assets/illustrations/scene_archive_box.png',
      name: '',
      breed: '金渐层',
      birthday: '2025-07-01',
      weight_kg: '4.5',
      create_first_reminder: true
    };
    const root = document.getElementById('modalRoot');

    const draw = () => {
      root.innerHTML = `
        <div class="sheet-backdrop" id="obMask">
          <div class="sheet-panel">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
              <strong style="font-size:16px;">30 秒生成首张宠物档案卡 (${step}/3)</strong>
              <button class="back-btn" id="obClose">✕</button>
            </div>

            ${
              step === 1
                ? `<div style="font-size:12.5px; color:var(--color-ink-sub); margin-bottom:10px;">第 1 步：选择品类与头像（也支持上传真机照片）</div>
                   <div style="display:flex; gap:8px; margin-bottom:12px;">
                     <button class="pill-tag ${form.species === 'cat' ? 'active' : ''}" data-ob-sp="cat" style="flex:1; justify-content:center;">猫咪</button>
                     <button class="pill-tag ${form.species === 'dog' ? 'active' : ''}" data-ob-sp="dog" style="flex:1; justify-content:center;">狗狗</button>
                   </div>
                   <div style="display:grid; grid-template-columns:repeat(4,1fr); gap:8px; margin-bottom:10px;">
                     ${[
                       '/assets/illustrations/scene_archive_box.png',
                       '/assets/mascot/cat_peeking.png',
                       '/assets/mascot/cat_running.png',
                       '/assets/illustrations/scene_ai_vet.png'
                     ]
                       .map(
                         (u) => `
                       <button data-ob-av="${u}" style="border:1.8px solid ${form.avatar_url === u ? '#2F2B28' : '#DCD6CC'}; background:${form.avatar_url === u ? '#FCEEC3' : '#fff'}; border-radius:12px; padding:6px; cursor:pointer;">
                         <img src="${u}" width="46" height="40" style="object-fit:contain;" />
                       </button>`
                       )
                       .join('')}
                   </div>
                   <label class="pill-tag tile-yellow" style="cursor:pointer; margin-bottom:14px;">
                     + 上传真实宠物头像照片
                     <input type="file" accept="image/jpeg,image/png,image/webp" id="obUploadAvatar" style="display:none;" />
                   </label>
                   <button class="sketch-cta-btn" id="obNext">下一步 →</button>`
                : ''
            }

            ${
              step === 2
                ? `<div style="font-size:12.5px; color:var(--color-ink-sub); margin-bottom:10px;">第 2 步：毛孩子的名字与品种</div>
                   <input class="field-control" id="obName" placeholder="宠物昵称（如：麻薯、雪球）" value="${esc(form.name)}" />
                   <input class="field-control" id="obBreed" placeholder="品种（如：金渐层、柯基）" value="${esc(form.breed)}" />
                   <div style="display:flex; gap:8px;">
                     <button class="sketch-outline-btn" id="obPrev" style="width:110px;">上一步</button>
                     <button class="sketch-cta-btn" id="obNext">下一步 →</button>
                   </div>`
                : ''
            }

            ${
              step === 3
                ? `<div style="font-size:12.5px; color:var(--color-ink-sub); margin-bottom:10px;">第 3 步：生日与体重（AI 症状快查自动带入）</div>
                   <input class="field-control" id="obBirth" type="date" value="${esc(form.birthday)}" />
                   <input class="field-control" id="obWeight" type="number" step="0.1" value="${esc(form.weight_kg)}" placeholder="体重 kg" />
                   <label style="display:flex; align-items:center; gap:8px; font-size:12.5px; background:#FCEEC3; padding:10px 12px; border-radius:12px; margin-bottom:14px;">
                     <input type="checkbox" id="obRem" ${form.create_first_reminder ? 'checked' : ''} />
                     <span>同步开启首条驱虫周期提醒（推荐）</span>
                   </label>
                   <div style="display:flex; gap:8px;">
                     <button class="sketch-outline-btn" id="obPrev" style="width:110px;">上一步</button>
                     <button class="sketch-cta-btn" id="obSubmit">生成档案卡 ★</button>
                   </div>`
                : ''
            }
          </div>
        </div>`;

      root.querySelector('#obClose').onclick = () => (root.innerHTML = '');
      root.querySelectorAll('[data-ob-sp]').forEach((b) => {
        b.onclick = () => {
          form.species = b.dataset.obSp;
          form.breed = form.species === 'dog' ? '柯基' : '金渐层';
          draw();
        };
      });
      root.querySelectorAll('[data-ob-av]').forEach((b) => {
        b.onclick = () => {
          form.avatar_url = b.dataset.obAv;
          draw();
        };
      });
      const obUp = root.querySelector('#obUploadAvatar');
      if (obUp) {
        obUp.onchange = async (e) => {
          const f = e.target.files[0];
          if (!f) return;
          try {
            const up = await uploadFile(f);
            form.avatar_url = up.url;
            toast('自定义头像已上传！');
            draw();
          } catch (err) {
            toast(err.message);
          }
        };
      }
      const prevBtn = root.querySelector('#obPrev');
      if (prevBtn) prevBtn.onclick = () => { step--; draw(); };
      const nextBtn = root.querySelector('#obNext');
      if (nextBtn) {
        nextBtn.onclick = () => {
          if (step === 2) {
            form.name = root.querySelector('#obName').value.trim();
            form.breed = root.querySelector('#obBreed').value.trim() || '金渐层';
            if (!form.name) return toast('请先给毛孩子起个昵称～');
          }
          step++;
          draw();
        };
      }
      const subBtn = root.querySelector('#obSubmit');
      if (subBtn) {
        subBtn.onclick = async () => {
          form.birthday = root.querySelector('#obBirth').value;
          form.weight_kg = parseFloat(root.querySelector('#obWeight').value) || 4.5;
          form.create_first_reminder = root.querySelector('#obRem').checked;
          try {
            const res = await api('POST', '/api/pets', form);
            state.guestMode = false;
            updateGuestBtn();
            await syncAllData();
            state.currentPetId = res.pet.id;
            await syncAllData();
            root.innerHTML = '';
            toast(`欢迎「${res.pet.name}」！首张电子档案卡已生成`);
            if (onDone) onDone();
            else render();
          } catch (err) {
            toast(err.message);
          }
        };
      }
    };
    draw();
  }

  // ====== 弹窗：提醒快速完成（带真实选图上传） ======
  function openReminderCompleteModal(rem) {
    const pet = currentPet();
    const root = document.getElementById('modalRoot');
    let uploadedPhotos = [];
    root.innerHTML = `
      <div class="sheet-backdrop">
        <div class="sheet-panel">
          <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
            <strong style="font-size:15px;">打卡完成 · ${esc(rem.title)}</strong>
            <button class="back-btn" id="rcClose">✕</button>
          </div>
          <input class="field-control" id="rcMed" value="${rem.type === 'deworming' ? '海乐妙' : ''}" placeholder="药名 / 护理项目（选填）" />
          <input class="field-control" id="rcWeight" type="number" step="0.05" value="${pet ? pet.weight_kg : ''}" placeholder="顺手记体重 kg（选填）" />
          <div style="display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;">
            <label class="pill-tag tile-sky" style="cursor:pointer;">
              + 拍药盒/凭证照
              <input type="file" accept="image/jpeg,image/png,image/webp" id="rcPhoto" style="display:none;" />
            </label>
            <span id="rcPhotoCount" style="font-size:11.5px; color:var(--color-ink-sub);"></span>
          </div>
          <input class="field-control" id="rcNote" placeholder="备注（选填）" />
          <label style="display:flex; align-items:center; gap:8px; font-size:12.5px; margin-bottom:8px;">
            <input type="checkbox" id="rcSync" />
            <span>同步发社区晒打卡</span>
          </label>
          <label id="rcSensWrap" style="display:none; align-items:center; gap:8px; font-size:12px; background:#FCEEC3; padding:8px 10px; border-radius:10px; margin-bottom:10px;">
            <input type="checkbox" id="rcHideSens" checked />
            <span>隐藏价格与病历明细（推荐默认勾选）</span>
          </label>
          <button class="sketch-cta-btn" id="rcDoneBtn">确认完成并推算 +30 天下期</button>
          <div style="display:flex; gap:8px; margin-top:8px;">
            <button class="sketch-outline-btn" id="rcSnoozeBtn" style="height:38px; font-size:12.5px;">延后 1 小时</button>
            <button class="sketch-outline-btn" id="rcSkipBtn" style="height:38px; font-size:12.5px;">跳过本次</button>
          </div>
        </div>
      </div>`;

    root.querySelector('#rcClose').onclick = () => (root.innerHTML = '');
    root.querySelector('#rcPhoto').onchange = async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const up = await uploadFile(f);
        uploadedPhotos.push(up.url);
        root.querySelector('#rcPhotoCount').textContent = `已传 ${uploadedPhotos.length} 张`;
        toast('打卡照片已压缩上传');
      } catch (err) {
        toast(err.message);
      }
    };
    const syncEl = root.querySelector('#rcSync');
    syncEl.onchange = () => {
      root.querySelector('#rcSensWrap').style.display = syncEl.checked ? 'flex' : 'none';
    };
    root.querySelector('#rcDoneBtn').onclick = async () => {
      try {
        const res = await api('POST', `/api/reminders/${rem.id}/action`, {
          action: 'complete',
          medication_name: root.querySelector('#rcMed').value.trim() || null,
          weight_kg: parseFloat(root.querySelector('#rcWeight').value) || null,
          photos: uploadedPhotos,
          note: root.querySelector('#rcNote').value.trim(),
          sync_to_post: syncEl.checked,
          hide_sensitive: root.querySelector('#rcHideSens').checked
        });
        root.innerHTML = '';
        await syncAllData();
        render();
        toast(res.next_reminder ? `已入档！下次提醒：${res.next_reminder.next_trigger_at.slice(0, 10)}` : '打卡已入档！');
      } catch (err) {
        toast(err.message);
      }
    };
    root.querySelector('#rcSnoozeBtn').onclick = async () => {
      await api('POST', `/api/reminders/${rem.id}/action`, { action: 'snooze', snooze_minutes: 60 });
      root.innerHTML = '';
      await syncAllData();
      render();
      toast('已延后 1 小时提醒');
    };
    root.querySelector('#rcSkipBtn').onclick = async () => {
      await api('POST', `/api/reminders/${rem.id}/action`, { action: 'skip', skip_reason: '本次顺延' });
      root.innerHTML = '';
      await syncAllData();
      render();
      toast('已跳过本次并排好下个周期');
    };
  }

  function openSyncConfirmModal(onConfirm) {
    const root = document.getElementById('modalRoot');
    root.innerHTML = `
      <div class="sheet-backdrop">
        <div class="sheet-panel">
          <strong style="font-size:15px;">同步发社区 · 隐私二次确认</strong>
          <p style="font-size:12px; color:var(--color-ink-sub); margin:6px 0 10px;">
            默认勾选去敏保护，消费金额、药名与病历明细仅保存在私密档案中，不在社区展示。
          </p>
          <label style="display:flex; align-items:center; gap:8px; background:#FCEEC3; padding:10px 12px; border-radius:12px; font-size:13px; font-weight:700; margin-bottom:14px;">
            <input type="checkbox" id="syncHideSens" checked />
            <span>隐藏价格与病历明细（推荐）</span>
          </label>
          <div style="display:flex; gap:8px;">
            <button class="sketch-outline-btn" id="syncCancel">取消</button>
            <button class="sketch-cta-btn" id="syncOk">确认存档并发布</button>
          </div>
        </div>
      </div>`;
    root.querySelector('#syncCancel').onclick = () => (root.innerHTML = '');
    root.querySelector('#syncOk').onclick = () => {
      const hideSensitive = root.querySelector('#syncHideSens').checked;
      root.innerHTML = '';
      onConfirm(hideSensitive);
    };
  }

  // ====== 弹窗：创建宠物讨论组（支持自定义上传头像 + 预设手绘头像） ======
  function openCreateDiscussionModal() {
    const root = document.getElementById('modalRoot');
    const presets = [
      '/assets/illustrations/scene_discussion_group.jpg',
      '/assets/mascot/cat_face_happy.png',
      '/assets/mascot/cat_peeking.png',
      '/assets/icons/daily_walk.png',
      '/assets/mascot/cat_pillow_rest.png'
    ];
    let species = 'cat';
    let avatarUrl = presets[0];
    let draftName = '';
    let draftBreed = '';
    let draftDesc = '';

    const draw = () => {
      root.innerHTML = `
        <div class="sheet-backdrop">
          <div class="sheet-panel">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
              <strong style="font-size:15px;">创建宠物讨论组</strong>
              <button class="back-btn" id="cdClose">✕</button>
            </div>

            <div style="display:flex; align-items:center; gap:12px; background:#FFFFFF; border:1.6px solid #2F2B28; border-radius:14px; padding:10px; margin-bottom:10px;">
              <img class="disc-avatar-preview" id="cdAvatarPreview" src="${esc(avatarUrl)}" alt="讨论组头像" />
              <div style="flex:1;">
                <label class="pill-tag tile-sky" style="cursor:pointer;">
                  + 上传自定义头像
                  <input type="file" accept="image/jpeg,image/png,image/webp" id="cdAvatarFile" style="display:none;" />
                </label>
                <div style="display:flex; gap:6px; margin-top:8px;">
                  ${presets
                    .map(
                      (p) => `<img class="disc-preset-avatar ${avatarUrl === p ? 'active' : ''}" src="${p}" data-cd-preset="${p}" alt="预设头像" />`
                    )
                    .join('')}
                </div>
              </div>
            </div>

            <div style="display:flex; gap:6px; margin-bottom:10px;">
              ${[['cat', '猫咪'], ['dog', '狗狗'], ['other', '小宠']]
                .map(([sp, lbl]) => `<button class="pill-tag ${species === sp ? 'active' : ''}" data-cd-sp="${sp}">${lbl}</button>`)
                .join('')}
            </div>

            <input class="field-control" id="cdName" value="${esc(draftName)}" placeholder="讨论组名称（如：萨摩耶讨论组 / 美短讨论组）" />
            <input class="field-control" id="cdBreed" value="${esc(draftBreed)}" placeholder="品种标签（如：萨摩耶 / 美短）" />
            <textarea class="field-control" id="cdDesc" rows="2" placeholder="讨论组简介（如：分享喂养、梳毛与日常趣事）">${esc(draftDesc)}</textarea>
            <button class="sketch-cta-btn" id="cdSubmit">创建并加入讨论组 ★</button>
          </div>
        </div>`;

      root.querySelector('#cdClose').onclick = () => (root.innerHTML = '');
      const syncDrafts = () => {
        draftName = root.querySelector('#cdName')?.value || '';
        draftBreed = root.querySelector('#cdBreed')?.value || '';
        draftDesc = root.querySelector('#cdDesc')?.value || '';
      };
      root.querySelectorAll('[data-cd-sp]').forEach((b) => {
        b.onclick = () => { syncDrafts(); species = b.dataset.cdSp; draw(); };
      });
      root.querySelectorAll('[data-cd-preset]').forEach((img) => {
        img.onclick = () => { syncDrafts(); avatarUrl = img.dataset.cdPreset; draw(); };
      });
      root.querySelector('#cdAvatarFile').onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        syncDrafts();
        try {
          const up = await uploadFile(f);
          avatarUrl = up.url;
          toast('自定义讨论组头像已上传！');
          draw();
        } catch (err) {
          toast(err.message);
        }
      };
      root.querySelector('#cdSubmit').onclick = async () => {
        syncDrafts();
        if (!draftName.trim()) return toast('请填写讨论组名称');
        const pet = currentPet();
        try {
          const res = await api('POST', '/api/discussions', {
            name: draftName.trim(),
            breed_tag: draftBreed.trim() || draftName.trim().replace('讨论组', ''),
            species,
            avatar_url: avatarUrl,
            description: draftDesc.trim() || `欢迎同品种家长一起交流「${draftName.trim()}」喂养与日常经验～`,
            creator_name: pet ? `${pet.name}的铲屎官` : '团子麻麻'
          });
          root.innerHTML = '';
          state.discFilter = 'all';
          state.discSearch = '';
          await syncAllData();
          if (res.group && res.group.id) {
            const detail = await api('GET', `/api/discussions/${res.group.id}`);
            state.activeDiscussion = detail.group;
            state.activeDiscussionMessages = detail.messages || [];
          }
          render();
          toast(`已创建并加入「${res.group.name}」！`);
        } catch (err) {
          toast(err.message);
        }
      };
    };
    draw();
  }

  // ====== 弹窗：社区发新帖（支持真实选图上传） ======
  function openNewPostModal() {
    const root = document.getElementById('modalRoot');
    let postType = 'qa';
    let postImages = [];
    const draw = () => {
      root.innerHTML = `
        <div class="sheet-backdrop">
          <div class="sheet-panel">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:10px;">
              <strong style="font-size:15px;">发布社区新动态</strong>
              <button class="back-btn" id="npClose">✕</button>
            </div>
            <div style="display:flex; gap:6px; margin-bottom:10px;">
              ${[['qa', '经验问答'], ['daily', '晒宠打卡'], ['review', '好物测评'], ['help', '同城互助']]
                .map(([t, l]) => `<button class="pill-tag ${postType === t ? 'active' : ''}" data-np-t="${t}">${l}</button>`)
                .join('')}
            </div>
            <input class="field-control" id="npTitle" placeholder="标题（选填）" />
            <textarea class="field-control" id="npBody" rows="3" placeholder="问答帖将自动挂载当前宠物的公开档案摘要，医疗相关帖自动显示免责提示"></textarea>
            <div style="margin-bottom:10px;">
              <label class="pill-tag tile-sky" style="cursor:pointer;">
                + 上传配图 (${postImages.length})
                <input type="file" accept="image/jpeg,image/png,image/webp" id="npPhotoInput" style="display:none;" />
              </label>
              ${
                postImages.length
                  ? `<div class="upload-thumbs">
                       ${postImages.map((u) => `<img class="upload-thumb-img" src="${esc(u)}" alt="配图" />`).join('')}
                     </div>`
                  : ''
              }
            </div>
            <button class="sketch-cta-btn" id="npSubmit">发布到社区</button>
          </div>
        </div>`;
      root.querySelector('#npClose').onclick = () => (root.innerHTML = '');
      root.querySelectorAll('[data-np-t]').forEach((b) => {
        b.onclick = () => { postType = b.dataset.npT; draw(); };
      });
      root.querySelector('#npPhotoInput').onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const up = await uploadFile(f);
          postImages.push(up.url);
          toast('配图上传成功');
          draw();
        } catch (err) {
          toast(err.message);
        }
      };
      root.querySelector('#npSubmit').onclick = async () => {
        const content = root.querySelector('#npBody').value.trim();
        if (!content) return toast('请先输入内容');
        const pet = currentPet();
        await api('POST', '/api/posts', {
          pet_id: pet ? pet.id : null,
          post_type: postType,
          title: root.querySelector('#npTitle').value.trim(),
          content,
          images: postImages,
          show_location: postType === 'help'
        });
        root.innerHTML = '';
        await syncAllData();
        render();
        toast('社区动态已发布！');
      };
    };
    draw();
  }

  function render() {
    const root = document.getElementById('screenRoot');
    const views = {
      'pet-card': renderPetCard,
      today: renderToday,
      collar: renderCollarTracker,
      record: renderRecordCreate,
      'ai-vet': renderAiVet,
      timeline: renderTimeline,
      'ai-result': renderAiResult,
      community: renderCommunity,
      'event-detail': renderEventDetail,
      profile: renderProfile
    };
    root.innerHTML = (views[state.screen] || renderToday)();
    root.scrollTop = 0;
    bindScreenEvents();
  }

  async function handleAvatarUpload(file) {
    const pet = currentPet();
    if (!pet || !file) return;
    try {
      const up = await uploadFile(file);
      await api('PATCH', `/api/pets/${pet.id}`, { avatar_url: up.url });
      await syncAllData();
      render();
      toast(`头像已更新并压缩至 ${up.width}×${up.height}！`);
    } catch (err) {
      toast(err.message);
    }
  }

  function bindScreenEvents() {
    const root = document.getElementById('screenRoot');

    root.querySelectorAll('[data-switch-pet]').forEach((b) => {
      b.onclick = async () => {
        state.currentPetId = b.dataset.switchPet;
        state.aiCurrentLog = null;
        await syncAllData();
        render();
      };
    });

    // 头像上传（档案卡 & 我的页）
    const cardAv = root.querySelector('#cardAvatarUpload');
    if (cardAv) cardAv.onchange = (e) => handleAvatarUpload(e.target.files[0]);
    const profAv = root.querySelector('#profAvatarUpload');
    if (profAv) profAv.onchange = (e) => handleAvatarUpload(e.target.files[0]);

    // 屏1 宠物档案卡
    const cardBack = root.querySelector('#cardBackBtn');
    if (cardBack) cardBack.onclick = () => navigate('today');
    const obFromCard = root.querySelector('#openOnboardingFromCard');
    if (obFromCard) obFromCard.onclick = () => openOnboardingModal();
    root.querySelectorAll('[data-card-view]').forEach((b) => {
      b.onclick = () => {
        state.petCardView = b.dataset.cardView;
        render();
      };
    });
    const posterBtn = root.querySelector('#generatePosterBtn');
    if (posterBtn) {
      posterBtn.onclick = () => {
        const pet = currentPet();
        if (pet) openSharePosterModal(pet);
      };
    }
    const expBtn = root.querySelector('#exportPdfBtn');
    if (expBtn) {
      expBtn.onclick = () => {
        const pet = currentPet();
        if (!pet) return;
        window.open(`/api/pets/${pet.id}/export-pdf`, '_blank');
        toast(`已打开「${pet.name}」单页就诊 PDF！`);
      };
    }
    root.querySelectorAll('[data-toggle-card-field]').forEach((b) => {
      b.onclick = async () => {
        const pet = currentPet();
        const key = b.dataset.toggleCardField;
        const set = new Set(pet.card_public_fields || []);
        if (set.has(key)) set.delete(key);
        else set.add(key);
        await api('PATCH', `/api/pets/${pet.id}`, { card_public_fields: [...set] });
        await syncAllData();
        render();
        toast('名片公开字段已更新');
      };
    });

    // 屏2 今天
    const guestBtn = root.querySelector('#guestStartBtn');
    if (guestBtn) guestBtn.onclick = () => openOnboardingModal();
    const todayCardBtn = root.querySelector('#todayCardBtn');
    if (todayCardBtn) todayCardBtn.onclick = () => navigate('pet-card');
    const catGreet = root.querySelector('#todayCatGreetBtn');
    if (catGreet) {
      catGreet.onclick = () => {
        const bubble = root.querySelector('#todayCatBubble');
        const catImg = root.querySelector('#todayCatImg');
        if (!bubble) return;
        bubble.classList.add('show');
        if (catImg) catImg.classList.add('bounce');
        clearTimeout(catGreet._t);
        catGreet._t = setTimeout(() => {
          bubble.classList.remove('show');
          if (catImg) catImg.classList.remove('bounce');
        }, 2200);
      };
    }
    const aiBanner = root.querySelector('#todayAiBannerBtn');
    if (aiBanner) aiBanner.onclick = () => navigate('ai-vet', { requirePet: true });
    const collarFab = root.querySelector('#todayCollarFabBtn');
    if (collarFab) collarFab.onclick = () => { state.collarSynced = false; navigate('collar', { requirePet: true }); };

    // 屏2B 智能项圈定位与健康监测
    const collarBack = root.querySelector('#collarBackBtn');
    if (collarBack) collarBack.onclick = () => navigate('today');
    const collarRefresh = root.querySelector('#collarRefreshBtn');
    if (collarRefresh) {
      collarRefresh.onclick = async () => {
        await syncAllData();
        render();
        toast('已刷新项圈实时定位与体征！');
      };
    }
    root.querySelectorAll('[data-sim-collar]').forEach((b) => {
      b.onclick = async () => {
        const pet = currentPet();
        if (!pet) return;
        const mode = b.dataset.simCollar;
        state.collar = await api('POST', `/api/collar/${pet.id}/simulate-move`, { mode });
        render();
        toast(mode === 'escape' ? '已触发电子围栏越界告警！' : '项圈实时位置已更新');
      };
    });
    root.querySelectorAll('[data-collar-interval]').forEach((b) => {
      b.onclick = async () => {
        const pet = currentPet();
        if (!pet) return;
        const sec = Number(b.dataset.collarInterval);
        state.collar = await api('PATCH', `/api/collar/${pet.id}/settings`, { update_interval_sec: sec });
        render();
        toast(`项圈更新频率已设为 ${state.collar.device.update_interval_label}`);
      };
    });
    root.querySelectorAll('[data-fence-radius]').forEach((b) => {
      b.onclick = async () => {
        const pet = currentPet();
        if (!pet) return;
        const r = Number(b.dataset.fenceRadius);
        state.collar = await api('PATCH', `/api/collar/${pet.id}/fence`, { fence_enabled: true, fence_radius_m: r });
        render();
        toast(`安全电子围栏已设为 ${r} 米`);
      };
    });
    const collarSync = root.querySelector('#collarSyncHealthBtn');
    if (collarSync) {
      collarSync.onclick = async () => {
        const pet = currentPet();
        if (!pet) return;
        await api('POST', `/api/collar/${pet.id}/sync-health`, {});
        state.collarSynced = true;
        await syncAllData();
        render();
        toast('项圈健康监测已沉淀至成长档案！');
      };
    }

    root.querySelectorAll('[data-tile-cat]').forEach((b) => {
      b.onclick = () => {
        if (!currentPet()) return openOnboardingModal(() => navigate('record'));
        state.recordActiveRow = b.dataset.tileCat === 'health' ? 'health' : (b.dataset.tileCat === 'care' ? 'care' : 'growth');
        state.recordCategory = b.dataset.tileCat;
        state.recordSubType = b.dataset.tileSub;
        navigate('record');
      };
    });
    const remCard = root.querySelector('#todayReminderCard');
    if (remCard && state.nextReminder) {
      remCard.onclick = () => openReminderCompleteModal(state.nextReminder);
    }
    const noRem = root.querySelector('#todayNoRemCard');
    if (noRem) noRem.onclick = () => { state.profilePanel = 'reminders'; navigate('profile'); };

    // 屏3 记一件小事
    const recBack = root.querySelector('#recBackBtn');
    if (recBack) recBack.onclick = () => navigate('today');
    root.querySelectorAll('[data-rec-row]').forEach((b) => {
      b.onclick = () => {
        if (!currentPet()) return openOnboardingModal();
        state.recordActiveRow = b.dataset.recRow;
        state.recordCategory = b.dataset.recCat;
        state.recordSubType = b.dataset.recSub;
        render();
      };
    });
    const recPhoto = root.querySelector('#recPhotoInput');
    if (recPhoto) {
      recPhoto.onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const up = await uploadFile(f);
          state.recordPhotos.push(up.url);
          toast(`照片已压缩上传 (${up.width}×${up.height})`);
          render();
        } catch (err) {
          toast(err.message);
        }
      };
    }
    const doSaveRecord = async (syncToPost, hideSensitive) => {
      const pet = currentPet();
      if (!pet) return openOnboardingModal();
      const note = (root.querySelector('#recNoteInput')?.value || '').trim() || `随手记录了「${state.recordSubType}」`;
      const med = root.querySelector('#recMedInput')?.value.trim() || null;
      const wt = parseFloat(root.querySelector('#recWeightInput')?.value) || null;
      const amt = parseFloat(root.querySelector('#recAmountInput')?.value) || null;
      const autoRem = Boolean(root.querySelector('#recNextRemCheck')?.checked);

      const res = await api('POST', '/api/records', {
        pet_id: pet.id,
        category: state.recordCategory,
        sub_type: state.recordSubType,
        photos: state.recordPhotos,
        note,
        medication_name: med,
        weight_kg: wt,
        amount: amt,
        visibility: syncToPost ? 'public' : 'private',
        hide_sensitive: hideSensitive,
        sync_to_post: syncToPost,
        auto_create_next_reminder: autoRem,
        next_reminder_days: 30
      });
      state.recordActiveRow = null;
      state.recordPhotos = [];
      await syncAllData();
      let msg = '已沉淀至成长档案';
      if (res.next_reminder) msg += ' + 已设下期提醒';
      if (res.synced_post) msg += ' + 已去敏发帖';
      toast(msg);
      navigate('timeline');
    };
    const privBtn = root.querySelector('#recSavePrivateBtn');
    if (privBtn) privBtn.onclick = () => doSaveRecord(false, true);
    const syncBtn = root.querySelector('#recSaveSyncBtn');
    if (syncBtn) syncBtn.onclick = () => openSyncConfirmModal((hide) => doSaveRecord(true, hide));

    // 屏4 AI 症状快查
    const aiBack = root.querySelector('#aiBackBtn');
    if (aiBack) aiBack.onclick = () => navigate('today');
    root.querySelectorAll('[data-symptom]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.symptom;
        const set = new Set(state.aiSelectedSymptoms);
        if (set.has(k)) set.delete(k);
        else set.add(k);
        state.aiSelectedSymptoms = [...set];
        render();
      };
    });
    const aiTextEl = root.querySelector('#aiTextInput');
    if (aiTextEl) aiTextEl.oninput = (e) => (state.aiText = e.target.value);
    const aiPhoto = root.querySelector('#aiPhotoInput');
    if (aiPhoto) {
      aiPhoto.onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const up = await uploadFile(f);
          state.aiPhotos.push(up.url);
          toast('症状实拍照片已压缩上传！');
          render();
        } catch (err) {
          toast(err.message);
        }
      };
    }
    const aiSubmit = root.querySelector('#aiSubmitBtn');
    if (aiSubmit) {
      aiSubmit.onclick = async () => {
        const pet = currentPet();
        if (!pet) return openOnboardingModal();
        if (!state.aiSelectedSymptoms.length && !state.aiText.trim() && !state.aiPhotos.length) {
          return toast('请先选择症状标签、输入描述或上传一张症状图');
        }
        state.aiAnalyzing = true;
        render();
        // 至少展示 450ms 手账风小猫健康助手加载反馈，体验更柔和自然
        const minWait = new Promise((r) => setTimeout(r, 450));
        try {
          const [log] = await Promise.all([
            api('POST', '/api/ai/triage', {
              pet_id: pet.id,
              symptoms: state.aiSelectedSymptoms,
              text: state.aiText.trim(),
              image_urls: state.aiPhotos
            }),
            minWait
          ]);
          state.aiAnalyzing = false;
          state.aiCurrentLog = log;
          state.aiSelectedSymptoms = [];
          state.aiText = '';
          state.aiPhotos = [];
          await syncAllData();
          navigate('ai-result');
        } catch (err) {
          state.aiAnalyzing = false;
          render();
          toast(err.message);
        }
      };
    }
    root.querySelectorAll('[data-open-ai-hist]').forEach((el) => {
      el.onclick = () => {
        state.aiCurrentLog = state.aiHistory[Number(el.dataset.openAiHist)];
        navigate('ai-result');
      };
    });

    // 屏5 成长档案
    const tlCard = root.querySelector('#timelineCardBtn');
    if (tlCard) tlCard.onclick = () => navigate('pet-card');
    root.querySelectorAll('[data-tl-tab]').forEach((b) => {
      b.onclick = () => {
        state.timelineTab = b.dataset.tlTab;
        render();
      };
    });
    root.querySelectorAll('[data-tl-cat]').forEach((b) => {
      b.onclick = async () => {
        state.timelineCategory = b.dataset.tlCat;
        await syncAllData();
        render();
      };
    });

    // 屏6 AI 分析结果
    const resBack = root.querySelector('#resBackBtn');
    if (resBack) resBack.onclick = () => navigate('ai-vet');
    const goAi = root.querySelector('#goAiVetBtn');
    if (goAi) goAi.onclick = () => navigate('ai-vet');
    const redPdf = root.querySelector('#redExportPdfBtn');
    if (redPdf) {
      redPdf.onclick = () => {
        const pet = currentPet();
        if (pet) window.open(`/api/pets/${pet.id}/export-pdf`, '_blank');
      };
    }
    const aiSaveRec = root.querySelector('#aiSaveRecordBtn');
    if (aiSaveRec && state.aiCurrentLog) {
      aiSaveRec.onclick = async () => {
        const res = await api('POST', `/api/ai/triage/${state.aiCurrentLog.id}/save-record`, {});
        state.aiCurrentLog.saved_record_id = res.record.id;
        await syncAllData();
        render();
        toast('已存入健康档案（默认私密+敏感标记）');
      };
    }
    const aiCreateRem = root.querySelector('#aiCreateRemBtn');
    if (aiCreateRem && state.aiCurrentLog) {
      aiCreateRem.onclick = async () => {
        const hours = (state.aiCurrentLog.result && state.aiCurrentLog.result.suggested_followup_hours) || 12;
        const res = await api('POST', `/api/ai/triage/${state.aiCurrentLog.id}/create-reminder`, { hours });
        state.aiCurrentLog.linked_reminder_id = res.reminder.id;
        await syncAllData();
        render();
        toast(`已设 ${hours} 小时后复查观察提醒！`);
      };
    }

    // 屏7 社区同城（九宫格主入口 + 宠物讨论组 + 单功能子视图）
    const npBtn = root.querySelector('#openNewPostBtn');
    if (npBtn) npBtn.onclick = () => openNewPostModal();
    const backHubBtn = root.querySelector('#commBackHubBtn');
    if (backHubBtn) {
      backHubBtn.onclick = () => {
        state.commActiveFeature = null;
        state.activeDiscussion = null;
        render();
      };
    }
    const openDiscCard = root.querySelector('#openDiscussionsCard');
    if (openDiscCard) {
      openDiscCard.onclick = async () => {
        state.commActiveFeature = 'discussions';
        state.activeDiscussion = null;
        await syncAllData();
        render();
      };
    }
    const openCreateDisc = root.querySelector('#openCreateDiscBtn');
    if (openCreateDisc) openCreateDisc.onclick = () => openCreateDiscussionModal();

    const discSearchEl = root.querySelector('#discSearchInput');
    if (discSearchEl) {
      discSearchEl.oninput = async (e) => {
        state.discSearch = e.target.value;
        const pos = e.target.selectionStart;
        await syncAllData();
        render();
        const refreshed = document.querySelector('#discSearchInput');
        if (refreshed) {
          refreshed.focus();
          refreshed.setSelectionRange(pos, pos);
        }
      };
    }
    root.querySelectorAll('[data-disc-filter]').forEach((b) => {
      b.onclick = async () => {
        state.discFilter = b.dataset.discFilter;
        await syncAllData();
        render();
      };
    });
    root.querySelectorAll('[data-toggle-disc-join]').forEach((b) => {
      b.onclick = async () => {
        const gid = b.dataset.toggleDiscJoin;
        const res = await api('POST', `/api/discussions/${gid}/join`, {});
        if (state.activeDiscussion && state.activeDiscussion.id === gid) {
          state.activeDiscussion = res.group;
        }
        await syncAllData();
        render();
        toast(res.group.joined ? `已加入「${res.group.name}」` : `已退出「${res.group.name}」`);
      };
    });
    root.querySelectorAll('[data-enter-disc]').forEach((el) => {
      el.onclick = async () => {
        const gid = el.dataset.enterDisc;
        const detail = await api('GET', `/api/discussions/${gid}`);
        state.activeDiscussion = detail.group;
        state.activeDiscussionMessages = detail.messages || [];
        state.discMsgPhoto = '';
        render();
      };
    });
    const discBackList = root.querySelector('#discBackListBtn');
    if (discBackList) {
      discBackList.onclick = async () => {
        state.activeDiscussion = null;
        await syncAllData();
        render();
      };
    }
    const discPhotoInp = root.querySelector('#discMsgPhotoInput');
    if (discPhotoInp) {
      discPhotoInp.onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const up = await uploadFile(f);
          state.discMsgPhoto = up.url;
          toast('配图已上传');
          render();
        } catch (err) {
          toast(err.message);
        }
      };
    }
    const discSendBtn = root.querySelector('#discSendMsgBtn');
    if (discSendBtn && state.activeDiscussion) {
      discSendBtn.onclick = async () => {
        const content = (root.querySelector('#discMsgInput')?.value || '').trim();
        if (!content) return;
        const pet = currentPet();
        await api('POST', `/api/discussions/${state.activeDiscussion.id}/messages`, {
          author_name: pet ? `${pet.name}的铲屎官` : '团子麻麻',
          author_avatar: pet ? pet.avatar_url : '/assets/mascot/cat_peeking.png',
          content,
          image_url: state.discMsgPhoto || null
        });
        state.discMsgPhoto = '';
        const detail = await api('GET', `/api/discussions/${state.activeDiscussion.id}`);
        state.activeDiscussion = detail.group;
        state.activeDiscussionMessages = detail.messages || [];
        await syncAllData();
        render();
        toast('已发送至讨论组！');
      };
    }
    root.querySelectorAll('[data-save-dmsg]').forEach((b) => {
      b.onclick = async () => {
        const pet = currentPet();
        if (!pet) return openOnboardingModal();
        await api('POST', `/api/discussions/messages/${b.dataset.saveDmsg}/save-to-pet`, {
          pet_id: pet.id,
          tag: state.activeDiscussion ? `${state.activeDiscussion.breed_tag}讨论组` : '讨论组收藏'
        });
        await syncAllData();
        render();
        toast(`已收藏进「${pet.name}」的档案备注！`);
      };
    });
    root.querySelectorAll('[data-hub-filter]').forEach((b) => {
      b.onclick = () => {
        state.commHubFilter = b.dataset.hubFilter;
        render();
      };
    });
    root.querySelectorAll('[data-open-feature]').forEach((b) => {
      b.onclick = async () => {
        const fid = b.dataset.openFeature;
        const feat = COMMUNITY_FEATURES.find((f) => f.id === fid);
        if (!feat) return;
        state.commActiveFeature = fid;
        if (feat.mode === 'posts') state.commFilter = feat.postType || 'all';
        else if (feat.mode === 'friendly') state.commFilter = 'help';
        else if (feat.mode === 'badges') state.commFilter = 'topic';
        await syncAllData();
        render();
      };
    });
    root.querySelectorAll('[data-like-post]').forEach((b) => {
      b.onclick = async () => {
        await api('POST', `/api/posts/${b.dataset.likePost}/like`, {});
        await syncAllData();
        render();
      };
    });
    root.querySelectorAll('[data-send-cmt]').forEach((b) => {
      b.onclick = async () => {
        const pid = b.dataset.sendCmt;
        const inp = root.querySelector(`[data-cmt-input="${pid}"]`);
        const content = (inp?.value || '').trim();
        if (!content) return;
        await api('POST', `/api/posts/${pid}/comments`, { content });
        await syncAllData();
        render();
        toast('评论已发布');
      };
    });
    root.querySelectorAll('[data-save-cmt]').forEach((b) => {
      b.onclick = async () => {
        const pet = currentPet();
        if (!pet) return openOnboardingModal();
        await api('POST', `/api/comments/${b.dataset.saveCmt}/save-to-pet`, {
          pet_id: pet.id,
          tag: '社区经验收藏'
        });
        await syncAllData();
        render();
        toast(`已收藏进「${pet.name}」的档案备注！`);
      };
    });
    root.querySelectorAll('[data-join-group]').forEach((b) => {
      b.onclick = async () => {
        await api('POST', `/api/local/groups/${b.dataset.joinGroup}/join`, {});
        await syncAllData();
        render();
        toast('同城社群状态已更新');
      };
    });
    root.querySelectorAll('[data-open-event]').forEach((card) => {
      card.onclick = async () => {
        const res = await api('GET', `/api/events/${card.dataset.openEvent}`);
        state.activeEvent = res.event;
        state.activeEventCheckinPhoto = '';
        navigate('event-detail');
      };
    });

    // 同城活动详情
    const evBack = root.querySelector('#evBackBtn');
    if (evBack) evBack.onclick = () => navigate('community');
    const evPhoto = root.querySelector('#evPhotoInput');
    if (evPhoto) {
      evPhoto.onchange = async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        try {
          const up = await uploadFile(f);
          state.activeEventCheckinPhoto = up.url;
          toast('现场打卡照片已压缩上传');
          render();
        } catch (err) {
          toast(err.message);
        }
      };
    }
    const evReg = root.querySelector('#evRegisterBtn');
    if (evReg && state.activeEvent) {
      evReg.onclick = async () => {
        const pet = currentPet();
        if (!pet) return openOnboardingModal();
        const res = await api('POST', `/api/events/${state.activeEvent.id}/register`, { pet_id: pet.id });
        state.activeEvent = res.event;
        await syncAllData();
        render();
        toast(res.message || '报名成功，已写入活动前 2h 提醒！');
      };
    }
    const evChk = root.querySelector('#evCheckinBtn');
    if (evChk && state.activeEvent) {
      evChk.onclick = async () => {
        const pet = currentPet();
        if (!pet) return openOnboardingModal();
        const note = root.querySelector('#evCheckinNote')?.value.trim() || '活动现场打卡完成';
        const syncToPost = Boolean(root.querySelector('#evCheckinSync')?.checked);
        const res = await api('POST', `/api/events/${state.activeEvent.id}/checkin`, {
          pet_id: pet.id,
          photo_url: state.activeEventCheckinPhoto || null,
          note,
          sync_to_post: syncToPost
        });
        state.activeEvent = res.event;
        await syncAllData();
        render();
        toast('现场打卡成功！已写入成长档案');
      };
    }

    // 屏8 我的小角落
    const addPetBtn = root.querySelector('#profAddPetBtn');
    if (addPetBtn) addPetBtn.onclick = () => openOnboardingModal();
    const profCardBtn = root.querySelector('#profOpenCardBtn');
    if (profCardBtn) profCardBtn.onclick = () => navigate('pet-card');
    root.querySelectorAll('[data-prof-panel]').forEach((b) => {
      b.onclick = () => {
        const p = b.dataset.profPanel;
        state.profilePanel = state.profilePanel === p ? '' : p;
        render();
      };
    });
    const addRemBtn = root.querySelector('#addRemBtn');
    if (addRemBtn) {
      addRemBtn.onclick = async () => {
        const pet = currentPet();
        const title = root.querySelector('#newRemTitleInput')?.value.trim();
        if (!pet || !title) return;
        const dt = new Date(Date.now() + 24 * 3600 * 1000);
        const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}T19:00:00`;
        await api('POST', '/api/reminders', {
          pet_id: pet.id,
          title,
          type: 'custom',
          next_trigger_at: iso,
          repeat_rule: 'monthly',
          repeat_days: 30,
          advance_minutes: 30,
          dnd_range: '22:00-08:00'
        });
        await syncAllData();
        render();
        toast('周期提醒已创建');
      };
    }
    root.querySelectorAll('[data-prof-complete]').forEach((b) => {
      b.onclick = async () => {
        const res = await api('POST', `/api/reminders/${b.dataset.profComplete}/action`, {
          action: 'complete',
          hide_sensitive: true
        });
        await syncAllData();
        render();
        toast(res.next_reminder ? '已完成补录并推算下期！' : '已完成并入档！');
      };
    });
    root.querySelectorAll('[data-prof-skip]').forEach((b) => {
      b.onclick = async () => {
        await api('POST', `/api/reminders/${b.dataset.profSkip}/action`, {
          action: 'skip',
          skip_reason: '本次跳过'
        });
        await syncAllData();
        render();
        toast('已跳过本次');
      };
    });
    root.querySelectorAll('[data-priv-toggle]').forEach((inp) => {
      inp.onchange = async () => {
        const pet = currentPet();
        if (!pet) return;
        await api('PATCH', `/api/pets/${pet.id}`, {
          privacy_settings: { [inp.dataset.privToggle]: inp.checked }
        });
        await syncAllData();
        toast('隐私设置已保存');
      };
    });
  }

  function updateGuestBtn() {
    const btn = document.getElementById('guestModeBtn');
    btn.textContent = state.guestMode ? '游客模式: 开' : '游客模式: 关';
    btn.classList.toggle('guest-on', state.guestMode);
  }

  document.querySelectorAll('#screenSwitcher .sw-btn[data-screen]').forEach((btn) => {
    btn.onclick = () => {
      if (btn.dataset.screen === 'community') {
        state.commActiveFeature = null;
        state.activeDiscussion = null;
      }
      navigate(btn.dataset.screen);
    };
  });
  document.getElementById('guestModeBtn').onclick = async () => {
    state.guestMode = !state.guestMode;
    updateGuestBtn();
    await syncAllData();
    if (state.guestMode) {
      navigate('community');
      toast('已切换未建档游客模式：可直接逛社区，点打卡/AI查病唤起3步建档');
    } else {
      navigate('today');
      toast('已恢复默认演示账号（团子 & 豆包）');
    }
  };
  document.querySelectorAll('#bottomTabbar .tab-btn').forEach((btn) => {
    btn.onclick = () => {
      if (btn.dataset.tab === 'community') {
        state.commActiveFeature = null;
        state.activeDiscussion = null;
      }
      navigate(btn.dataset.tab);
    };
  });
  document.getElementById('centerPlusBtn').onclick = () => navigate('record', { requirePet: true });

  syncAllData()
    .then(() => {
      updateNavigationChrome();
      render();
    })
    .catch((err) => {
      document.getElementById('screenRoot').innerHTML = `<div class="sketch-card">加载失败：${esc(err.message)}</div>`;
    });
})();
