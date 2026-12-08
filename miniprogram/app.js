// miniprogram/app.js
const api = require('./utils/api');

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
    this.refreshPets();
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
      const items = res.items || [];
      this.globalData.pets = items;
      if (items.length > 0) {
        const exists = items.find((p) => p.id === this.globalData.currentPetId);
        const active = exists || items[0];
        this.globalData.currentPetId = active.id;
        this.globalData.currentPet = active;
      } else {
        this.globalData.currentPetId = null;
        this.globalData.currentPet = null;
      }
      return items;
    } catch (err) {
      console.warn('refreshPets failed:', err);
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
