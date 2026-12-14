const api = require('../../utils/api');

const CAT_FACES = {
  health: '/assets/mascot/cat_face_vaccine.png',
  care: '/assets/mascot/cat_face_happy.png',
  growth: '/assets/mascot/cat_face_calm.png',
  expense: '/assets/mascot/cat_face_checkup.png'
};

Page({
  data: {
    currentPet: null,
    viewTab: 'timeline', // 'timeline' | 'category' | 'weight'
    category: 'all',
    timelineGroups: [],
    weightPoints: [],
    maxWeight: 5.0,
    minWeight: 4.0,
    showOnboarding: false
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 1 });
    }
    // 0ms 缓存直出 + 后台静默同步
    this.renderFromCacheSync();
    this.loadArchive();
  },

  buildArchivePatch(pet, recRes, wtRes) {
    const groups = ((recRes && recRes.timeline_groups) || []).map((g) => ({
      month: g.month,
      records: (g.records || []).map((r) => ({
        ...r,
        dateShort: (r.occurred_at || '').slice(5, 10).replace('-', '.'),
        faceIcon: CAT_FACES[r.category] || '/assets/mascot/cat_face_happy.png',
        resolvedPhotos: (r.photos || []).map((u) => api.resolveMediaUrl(u))
      }))
    }));
    const pts = (wtRes && wtRes.points) || [];
    const vals = pts.map((p) => p.weight_kg);
    const maxW = Math.max(...vals, 1);
    const minW = Math.min(...vals, 0);
    const span = Math.max(0.5, maxW - minW);
    const normalized = pts.map((p) => ({
      ...p,
      barPct: Math.round(28 + ((p.weight_kg - minW) / span) * 65)
    }));
    return {
      currentPet: pet,
      timelineGroups: groups,
      weightPoints: normalized,
      maxWeight: maxW,
      minWeight: minW
    };
  },

  renderFromCacheSync() {
    const app = getApp();
    if (!app.globalData.currentPet && typeof app.bootstrapFromLocal === 'function') {
      app.bootstrapFromLocal();
    }
    const pet = app.globalData.currentPet;
    if (!pet) return;
    const recRes = api.getCachedRecordsSync(pet.id, this.data.category);
    const wtRes = api.getCachedWeightTrendSync(pet.id);
    this.setData(this.buildArchivePatch(pet, recRes, wtRes));
  },

  async loadArchive() {
    const app = getApp();
    await app.refreshPets();
    const pet = app.globalData.currentPet;
    if (!pet) {
      this.setData({ currentPet: null });
      return;
    }

    try {
      const [recRes, wtRes] = await Promise.all([
        api.listRecords(pet.id, this.data.category),
        api.getWeightTrend(pet.id)
      ]);
      this.setData(this.buildArchivePatch(pet, recRes, wtRes));
    } catch (e) {
      console.warn(e);
    }
  },

  switchViewTab(e) {
    this.setData({ viewTab: e.currentTarget.dataset.tab });
  },

  switchCategory(e) {
    this.setData({ category: e.currentTarget.dataset.cat }, () => this.loadArchive());
  },

  openPetCard() {
    if (!this.data.currentPet) {
      this.setData({ showOnboarding: true });
      return;
    }
    wx.navigateTo({ url: '/pages/pet-card/pet-card' });
  },

  openAiVet() {
    wx.navigateTo({ url: '/pages/ai-vet/ai-vet' });
  },

  onOnboardingClose() {
    this.setData({ showOnboarding: false });
  },

  onPetCreated() {
    this.setData({ showOnboarding: false });
    this.loadArchive();
  }
});
