// miniprogram/app.js
const api = require('./utils/api');
const localStore = require('./utils/local-store');

App({
  globalData: {
    apiBaseUrl: 'http://127.0.0.1:8000',
    pets: [],
    currentPetId: null,
    currentPet: null,
    guestMode: false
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
    // 启动瞬间先从本地预置库同步装载默认宠物（团子、豆包），杜绝首帧空数据闪烁
    this.bootstrapFromLocal();
    this.refreshPets();
  },

  bootstrapFromLocal() {
    try {
      const seeded = localStore.handle('GET', '/api/pets');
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

  async refreshPets() {
    if (this.globalData.guestMode) {
      this.globalData.pets = [];
      this.globalData.currentPetId = null;
      this.globalData.currentPet = null;
      return [];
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
      } else if (this.globalData.pets.length === 0) {
        this.bootstrapFromLocal();
      }
      return this.globalData.pets;
    } catch (err) {
      console.warn('refreshPets failed:', err);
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
