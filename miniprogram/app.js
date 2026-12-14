// miniprogram/app.js
const api = require('./utils/api');

App({
  globalData: {
    apiBaseUrl: 'http://127.0.0.1:8000',
    tencentMapKey: '', // 可在此填入腾讯位置服务 Key（lbs.qq.com）
    pets: [],
    currentPetId: null,
    currentPet: null,
    guestMode: false,
    _lastPetsSyncAt: 0
  },

  onLaunch() {
    try {
      const savedBase = wx.getStorageSync('apiBaseUrl');
      if (savedBase) {
        this.globalData.apiBaseUrl = savedBase;
      }
    } catch (e) {
      // ignore storage errors
    }
    // 0ms 同步装载默认/缓存宠物，实现与「爪友圈」一致的首屏秒开
    this.bootstrapFromLocal();
    // 后台静默拉取最新数据，绝不阻塞首屏渲染
    this.refreshPets(false);
  },

  bootstrapFromLocal() {
    try {
      const seeded = api.getCachedPetsSync();
      const items = (seeded && seeded.items) || [];
      if (items.length > 0 && this.globalData.pets.length === 0) {
        this.globalData.pets = items;
        this.globalData.currentPetId = items[0].id;
        this.globalData.currentPet = items[0];
      }
    } catch (e) {
      // ignore
    }
  },

  onError(err) {
    console.warn('[App onError]', err);
  },

  async refreshPets(force = false) {
    if (this.globalData.guestMode) {
      this.globalData.pets = [];
      this.globalData.currentPetId = null;
      this.globalData.currentPet = null;
      return [];
    }
    // 短时间内（4秒内）已有新鲜同步且非强制刷新，直接秒返回内存态，消除切页卡顿
    if (!force && this.globalData.pets.length > 0 && Date.now() - this.globalData._lastPetsSyncAt < 4000) {
      return this.globalData.pets;
    }
    try {
      const res = await api.listPets();
      const items = (res && res.items) || [];
      if (items.length > 0) {
        this.globalData.pets = items;
        const exists = items.find((p) => p.id === this.globalData.currentPetId);
        const active = exists || items[0];
        this.globalData.currentPetId = active.id;
        this.globalData.currentPet = active;
        this.globalData._lastPetsSyncAt = Date.now();
      } else if (this.globalData.pets.length === 0) {
        this.bootstrapFromLocal();
      }
      return this.globalData.pets;
    } catch (err) {
      if (this.globalData.pets.length === 0) {
        this.bootstrapFromLocal();
      }
      return this.globalData.pets;
    }
  },

  setCurrentPet(petId) {
    const target = this.globalData.pets.find((p) => p.id === petId);
    if (target) {
      this.globalData.currentPetId = target.id;
      this.globalData.currentPet = target;
    }
  }
});
