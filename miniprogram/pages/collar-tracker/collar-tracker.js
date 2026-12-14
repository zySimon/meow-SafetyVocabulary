const api = require('../../utils/api');
const tencentMap = require('../../utils/tencent-map');

const FREQUENCY_OPTIONS = [
  { sec: 60, label: '1min', tag: '实时', mode: '高频实时追踪', days: 2 },
  { sec: 300, label: '5min', tag: '推荐', mode: '平衡推荐', days: 5 },
  { sec: 600, label: '10min', tag: '省电', mode: '日常省电', days: 7 },
  { sec: 1800, label: '30min', tag: '长效', mode: '长效守护', days: 12 },
  { sec: 3600, label: '1h', tag: '待机', mode: '超长待机', days: 18 }
];

function formatCountdown(sec) {
  const s = Math.max(0, Math.floor(sec));
  const hh = Math.floor(s / 3600);
  const mm = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return hh > 0 ? `${p(hh)}:${p(mm)}:${p(rem)}` : `${p(mm)}:${p(rem)}`;
}

Page({
  data: {
    pets: [],
    currentPet: null,
    collar: null,
    petAvatarResolved: '/assets/mascot/cat_face_happy.png',
    ownerLat: 31.1818,
    ownerLng: 121.4578,
    realGpsActive: false,

    // 地图展示字段
    mapLat: 31.1822,
    mapLng: 121.4582,
    mapScale: 16,
    markers: [],
    polylines: [],
    circles: [],
    includePoints: [],

    // 预格式化展示文案（避免 WXML 内调用 JS 方法）
    distanceLabel: '测算中...',
    walkMinutes: 1,
    displayAddress: '正在定位...',
    updatedTimeShort: '刚刚',
    signalBars: '满格',
    routeSourceLabel: '实时测距',
    tempText: '38.4',
    stepsText: '3,480',
    sleepText: '13.5',
    coordText: '31.1827, 121.4588',

    // 更新频率（1min / 5min / 10min / 30min / 1h）
    frequencyOptions: FREQUENCY_OPTIONS,
    updateIntervalSec: 300,
    intervalLabel: '5min',
    intervalMode: '平衡推荐',
    batteryDays: 5,
    autoRefreshEnabled: true,
    remainingSec: 300,
    countdownText: '05:00',

    // 页内指南针寻宠导航模式（解决 DevTools 游客号 wx.openLocation 白屏问题）
    navGuidanceOpen: false,
    bearingDeg: 45,
    bearingText: '东北方向',

    syncedArchive: false
  },

  onLoad() {
    if (wx.createMapContext) {
      this.mapCtx = wx.createMapContext('petCollarMap', this);
    }
    // 1. 0ms 首帧同步直出缓存项圈数据，绝不阻塞等待 wx.getLocation
    this.renderFromCacheSync();
    // 2. 并行在后台获取真实 GPS 与最新后端状态
    this.initLiveInBackground();
  },

  onShow() {
    if (this.data.autoRefreshEnabled) {
      this.startCountdownTimer();
    }
  },

  onHide() {
    this.stopCountdownTimer();
  },

  onUnload() {
    this.stopCountdownTimer();
  },

  renderFromCacheSync() {
    const app = getApp();
    if (!app.globalData.currentPet && typeof app.bootstrapFromLocal === 'function') {
      app.bootstrapFromLocal();
    }
    const pets = app.globalData.pets || [];
    const pet = app.globalData.currentPet || pets[0];
    if (!pet) return;
    const cached = api.getCachedCollarStatusSync(pet.id, this.data.ownerLat, this.data.ownerLng);
    this.setData({ pets, currentPet: pet });
    if (cached) {
      this.applyCollarToMapSync(cached);
    }
  },

  async initLiveInBackground() {
    const app = getApp();
    // 不阻塞首屏：并行刷新宠物与系统 GPS
    const [loc] = await Promise.all([
      tencentMap.getOwnerLocation(),
      app.refreshPets(false)
    ]);
    this.setData({
      ownerLat: loc.lat,
      ownerLng: loc.lng,
      realGpsActive: Boolean(loc.realGps)
    });
    await this.loadCollarData();
    if (this.data.autoRefreshEnabled) {
      this.startCountdownTimer();
    }
  },

  async switchPet(e) {
    const petId = e.currentTarget.dataset.id;
    getApp().setCurrentPet(petId);
    this.setData({ syncedArchive: false });
    this.renderFromCacheSync();
    await this.loadCollarData();
  },

  async loadCollarData() {
    const app = getApp();
    const pets = app.globalData.pets || [];
    const pet = app.globalData.currentPet || pets[0];
    if (!pet) return;

    try {
      const collar = await api.getCollarStatus(pet.id, this.data.ownerLat, this.data.ownerLng);
      await this.applyCollarToMap(collar, true);
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '获取项圈定位失败', icon: 'none' });
    }
  },

  buildMapViewPatch(collar, routeInfo, addressOverride) {
    const petLat = Number(collar.location.lat);
    const petLng = Number(collar.location.lng);
    const oLat = Number(this.data.ownerLat);
    const oLng = Number(this.data.ownerLng);

    const distM = routeInfo.distance_m;
    const distLabel = tencentMap.formatDistance(distM);
    const walkMin = routeInfo.walk_minutes;
    const bearing = tencentMap.calcBearingInfo(oLat, oLng, petLat, petLng);
    const address = addressOverride || collar.location.address || '智能项圈实时位置';
    const avatarIcon =
      collar.pet_avatar && collar.pet_avatar.startsWith('/assets/')
        ? collar.pet_avatar
        : '/assets/mascot/cat_face_happy.png';

    const markers = [
      {
        id: 1,
        latitude: petLat,
        longitude: petLng,
        iconPath: avatarIcon,
        width: 48,
        height: 44,
        anchor: { x: 0.5, y: 0.5 },
        callout: {
          content: `${collar.pet_name} · 距你 ${distLabel}\n心率 ${collar.vitals.heart_rate_bpm}bpm · ${collar.vitals.temperature_c}°C`,
          color: '#2F2B28',
          fontSize: 12,
          borderRadius: 12,
          borderWidth: 2,
          borderColor: collar.fence.is_outside ? '#C62828' : '#2F2B28',
          bgColor: collar.fence.is_outside ? '#FFE2DF' : '#FCEEC3',
          padding: 8,
          display: 'ALWAYS',
          textAlign: 'center'
        }
      },
      {
        id: 2,
        latitude: oLat,
        longitude: oLng,
        iconPath: '/assets/icons/daily_walk.png',
        width: 30,
        height: 30,
        anchor: { x: 0.5, y: 0.5 },
        callout: {
          content: '我的位置',
          color: '#FFFFFF',
          fontSize: 11,
          borderRadius: 10,
          bgColor: '#332E2B',
          padding: 6,
          display: 'ALWAYS'
        }
      }
    ];

    const polylines = [];
    if (routeInfo.points && routeInfo.points.length >= 2) {
      polylines.push({
        points: routeInfo.points,
        color: collar.fence.is_outside ? '#C62828DD' : '#3B82F6CC',
        width: 4,
        dottedLine: routeInfo.source !== 'tencent_map_walking',
        arrowLine: true
      });
    }
    const trackPts = (collar.track || []).map((t) => ({
      latitude: Number(t.lat),
      longitude: Number(t.lng)
    }));
    if (trackPts.length >= 2) {
      polylines.push({
        points: trackPts,
        color: '#2E9B47CC',
        width: 5,
        dottedLine: false
      });
    }

    const circles = [];
    if (collar.fence && collar.fence.enabled) {
      circles.push({
        latitude: Number(collar.fence.lat),
        longitude: Number(collar.fence.lng),
        radius: Number(collar.fence.radius_m) || 300,
        color: collar.fence.is_outside ? '#C62828AA' : '#2E9B4799',
        fillColor: collar.fence.is_outside ? '#FFCDD244' : '#A5D6A736',
        strokeWidth: 2
      });
    }

    const includePoints =
      distM > 20000
        ? [{ latitude: petLat, longitude: petLng }]
        : [
            { latitude: petLat, longitude: petLng },
            { latitude: oLat, longitude: oLng }
          ];
    const centerLat = distM > 20000 ? petLat : (petLat + oLat) / 2;
    const centerLng = distM > 20000 ? petLng : (petLng + oLng) / 2;
    const scale = distM > 20000 ? 16 : distM > 1500 ? 14 : distM > 400 ? 15 : 16;

    const sigMap = { 4: '满格', 3: '良好', 2: '一般', 1: '较弱', 0: '无信号' };
    const updStr = (collar.device && collar.device.updated_at) || '';
    const stepsNum = Number(collar.vitals.steps_today) || 0;
    const ivSec = Number(collar.device && collar.device.update_interval_sec) || this.data.updateIntervalSec || 300;
    const ivOpt = FREQUENCY_OPTIONS.find((x) => x.sec === ivSec) || FREQUENCY_OPTIONS[1];

    return {
      collar,
      petAvatarResolved: api.resolveMediaUrl(collar.pet_avatar) || '/assets/mascot/cat_face_happy.png',
      mapLat: centerLat,
      mapLng: centerLng,
      mapScale: scale,
      markers,
      polylines,
      circles,
      includePoints,
      distanceLabel: distLabel,
      walkMinutes: walkMin,
      displayAddress: address,
      updatedTimeShort: updStr.length >= 19 ? updStr.slice(11, 19) : '刚刚',
      signalBars: sigMap[collar.device.signal_level] || '满格',
      routeSourceLabel:
        routeInfo.source === 'tencent_map_walking' ? '腾讯步行路径' : '高精度球面测距',
      tempText: Number(collar.vitals.temperature_c).toFixed(1),
      stepsText: stepsNum.toLocaleString ? stepsNum.toLocaleString() : String(stepsNum),
      sleepText: Number(collar.vitals.sleep_hours).toFixed(1),
      coordText: `${petLat.toFixed(5)}, ${petLng.toFixed(5)}`,
      bearingDeg: bearing.degrees,
      bearingText: bearing.directionText,
      updateIntervalSec: ivOpt.sec,
      intervalLabel: ivOpt.label,
      intervalMode: ivOpt.mode,
      batteryDays: ivOpt.days
    };
  },

  applyCollarToMapSync(collar) {
    if (!collar || !collar.location) return;
    const petLat = Number(collar.location.lat);
    const petLng = Number(collar.location.lng);
    const oLat = Number(this.data.ownerLat);
    const oLng = Number(this.data.ownerLng);
    const dist = tencentMap.haversineDistanceMeters(oLat, oLng, petLat, petLng);
    const patch = this.buildMapViewPatch(
      collar,
      {
        distance_m: dist,
        walk_minutes: Math.max(1, Math.round(dist / 72)),
        points: [
          { latitude: oLat, longitude: oLng },
          { latitude: petLat, longitude: petLng }
        ],
        source: 'haversine'
      },
      collar.location.address
    );
    patch.remainingSec = patch.updateIntervalSec;
    patch.countdownText = formatCountdown(patch.updateIntervalSec);
    this.setData(patch);
  },

  async applyCollarToMap(collar, resetCountdown = false) {
    if (!collar || !collar.location) return;
    const petLat = Number(collar.location.lat);
    const petLng = Number(collar.location.lng);
    const oLat = Number(this.data.ownerLat);
    const oLng = Number(this.data.ownerLng);

    const routeInfo = await tencentMap.calcWalkingRoute(oLat, oLng, petLat, petLng);
    let address = collar.location.address || '智能项圈实时位置';
    if (tencentMap.getMapKey()) {
      const geo = await tencentMap.reverseGeocode(petLat, petLng);
      if (geo && geo.address) address = geo.address;
    }
    const patch = this.buildMapViewPatch(collar, routeInfo, address);
    if (resetCountdown) {
      patch.remainingSec = patch.updateIntervalSec;
      patch.countdownText = formatCountdown(patch.updateIntervalSec);
    }
    this.setData(patch);
  },

  // ====== 更新频率控制（1min / 5min / 10min / 30min / 1h） ======
  async selectUpdateInterval(e) {
    const sec = Number(e.currentTarget.dataset.sec) || 300;
    const opt = FREQUENCY_OPTIONS.find((x) => x.sec === sec) || FREQUENCY_OPTIONS[1];
    this.setData({
      updateIntervalSec: opt.sec,
      intervalLabel: opt.label,
      intervalMode: opt.mode,
      batteryDays: opt.days,
      autoRefreshEnabled: true,
      remainingSec: opt.sec,
      countdownText: formatCountdown(opt.sec)
    });
    this.startCountdownTimer();

    const pet = this.data.currentPet;
    if (pet) {
      try {
        const updated = await api.updateCollarSettings(pet.id, { update_interval_sec: opt.sec });
        if (updated && updated.location) {
          this.setData({ collar: updated });
        }
      } catch (err) {
        console.warn('updateCollarSettings failed:', err);
      }
    }
    wx.showToast({ title: `已切换为每 ${opt.label} 自动更新`, icon: 'none' });
  },

  toggleAutoRefresh() {
    const next = !this.data.autoRefreshEnabled;
    this.setData({ autoRefreshEnabled: next });
    if (next) {
      this.setData({
        remainingSec: this.data.updateIntervalSec,
        countdownText: formatCountdown(this.data.updateIntervalSec)
      });
      this.startCountdownTimer();
      wx.showToast({ title: `已开启每 ${this.data.intervalLabel} 自动刷新`, icon: 'none' });
    } else {
      this.stopCountdownTimer();
      this.setData({ countdownText: '已暂停' });
      wx.showToast({ title: '已暂停自动定时刷新', icon: 'none' });
    }
  },

  startCountdownTimer() {
    this.stopCountdownTimer();
    this._countdownTimer = setInterval(() => {
      if (!this.data.autoRefreshEnabled) return;
      const left = Number(this.data.remainingSec) - 1;
      if (left <= 0) {
        const iv = Number(this.data.updateIntervalSec) || 300;
        this.setData({ remainingSec: iv, countdownText: formatCountdown(iv) });
        this.loadCollarData();
      } else {
        this.setData({ remainingSec: left, countdownText: formatCountdown(left) });
      }
    }, 1000);
  },

  stopCountdownTimer() {
    if (this._countdownTimer) {
      clearInterval(this._countdownTimer);
      this._countdownTimer = null;
    }
  },

  async refreshNow() {
    wx.showLoading({ title: '正在定位项圈...' });
    try {
      const loc = await tencentMap.getOwnerLocation();
      this.setData({
        ownerLat: loc.lat,
        ownerLng: loc.lng,
        realGpsActive: Boolean(loc.realGps)
      });
      await this.loadCollarData();
      wx.showToast({ title: '位置与体征已刷新', icon: 'success' });
    } catch (e) {
      wx.showToast({ title: '刷新失败', icon: 'none' });
    } finally {
      try {
        wx.hideLoading();
      } catch (e) {}
    }
  },

  async simulateMove(e) {
    const pet = this.data.currentPet;
    if (!pet) return;
    const mode = e.currentTarget.dataset.mode || 'walk';
    try {
      const updated = await api.simulateCollarMove(pet.id, {
        owner_lat: this.data.ownerLat,
        owner_lng: this.data.ownerLng,
        mode
      });
      await this.applyCollarToMap(updated, true);
      const tips = {
        walk: '项圈已上报新坐标与步数',
        nearby: '已将演示项圈移至你附近百米内',
        escape: '已触发电子围栏越界测试！',
        return: '毛孩子已回到你身边安全区'
      };
      wx.showToast({ title: tips[mode] || '位置已更新', icon: 'none' });
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '操作失败', icon: 'none' });
    }
  },

  // ====== 寻宠导航：先在页内亮出指南针+路线聚焦，再可选调起系统导航（杜绝开发者工具白屏） ======
  startInAppNavigation() {
    const collar = this.data.collar;
    if (!collar || !collar.location) return;
    this.setData({ navGuidanceOpen: true });
    if (this.mapCtx && this.mapCtx.includePoints && this.data.includePoints.length) {
      try {
        this.mapCtx.includePoints({
          points: this.data.includePoints,
          padding: [56, 48, 56, 48]
        });
      } catch (e) {}
    }
    wx.showToast({
      title: `朝${this.data.bearingText}走 ${this.data.distanceLabel}`,
      icon: 'none'
    });
  },

  closeNavGuidance() {
    this.setData({ navGuidanceOpen: false });
  },

  openSystemMapApp() {
    const collar = this.data.collar;
    if (!collar || !collar.location) return;
    tencentMap
      .openTencentNavigation(
        collar.location.lat,
        collar.location.lng,
        `${collar.pet_name}（智能项圈定位）`,
        this.data.displayAddress
      )
      .catch(() => {
        wx.showToast({ title: '请在真机微信中打开系统地图导航', icon: 'none' });
      });
  },

  copyPetLocation() {
    const text = `${this.data.collar ? this.data.collar.pet_name : '宠物'}实时位置：${this.data.displayAddress}（坐标 ${this.data.coordText}）`;
    wx.setClipboardData({
      data: text,
      success: () => wx.showToast({ title: '已复制位置与坐标', icon: 'success' })
    });
  },

  onMarkerTap(e) {
    if (e && e.detail && e.detail.markerId === 1) {
      this.startInAppNavigation();
    }
  },

  async toggleFenceEnabled(e) {
    const pet = this.data.currentPet;
    if (!pet) return;
    const updated = await api.updateCollarFence(pet.id, {
      fence_enabled: Boolean(e.detail.value)
    });
    await this.applyCollarToMap(updated, false);
  },

  async changeFenceRadius(e) {
    const pet = this.data.currentPet;
    if (!pet) return;
    const radius = Number(e.currentTarget.dataset.radius) || 300;
    const updated = await api.updateCollarFence(pet.id, {
      fence_enabled: true,
      fence_radius_m: radius
    });
    await this.applyCollarToMap(updated, false);
    wx.showToast({ title: `安全围栏半径已设为 ${radius} 米`, icon: 'none' });
  },

  async syncHealthToArchive() {
    const pet = this.data.currentPet;
    if (!pet) return;
    try {
      await api.syncCollarHealth(pet.id);
      this.setData({ syncedArchive: true });
      wx.showToast({ title: '项圈监测已存入成长档案！', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '同步失败', icon: 'none' });
    }
  }
});
