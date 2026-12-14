const api = require('../../utils/api');

Page({
  data: {
    pets: [],
    currentPet: null,
    stats: { companion_days: 128, record_count: 6, sticker_count: 15, overdue_reminders: 0 },
    reminders: [],
    activePanel: '', // '' | 'reminders' | 'privacy' | 'notes' | 'mall'
    showOnboarding: false,
    newRemTitle: '',
    newRemRepeat: 'monthly'
  },

  onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 3 });
    }
    this.renderFromCacheSync();
    this.loadProfile();
  },

  renderFromCacheSync() {
    const app = getApp();
    if (!app.globalData.currentPet && typeof app.bootstrapFromLocal === 'function') {
      app.bootstrapFromLocal();
    }
    const pet = app.globalData.currentPet;
    const patch = { pets: app.globalData.pets, currentPet: pet };
    if (pet) {
      const statsRes = api.getCachedPetStatsSync(pet.id);
      const remRes = api.getCachedRemindersSync(pet.id);
      if (statsRes) patch.stats = statsRes;
      if (remRes) patch.reminders = remRes.items || [];
    }
    this.setData(patch);
  },

  async loadProfile() {
    const app = getApp();
    await app.refreshPets();
    const pet = app.globalData.currentPet;
    if (!pet) {
      this.setData({ pets: app.globalData.pets, currentPet: null });
      return;
    }

    try {
      const [statsRes, remRes] = await Promise.all([
        api.getPetStats(pet.id),
        api.listReminders(pet.id)
      ]);
      this.setData({
        pets: app.globalData.pets,
        currentPet: pet,
        stats: statsRes,
        reminders: remRes.items || []
      });
    } catch (e) {
      console.warn(e);
    }
  },

  switchPet(e) {
    getApp().setCurrentPet(e.currentTarget.dataset.id);
    this.renderFromCacheSync();
    this.loadProfile();
  },

  openAddPet() {
    this.setData({ showOnboarding: true });
  },

  openPetCard() {
    if (!this.data.currentPet) {
      this.setData({ showOnboarding: true });
      return;
    }
    wx.navigateTo({ url: '/pages/pet-card/pet-card' });
  },

  togglePanel(e) {
    const panel = e.currentTarget.dataset.panel;
    this.setData({ activePanel: this.data.activePanel === panel ? '' : panel });
  },

  async completeReminder(e) {
    const id = e.currentTarget.dataset.id;
    const res = await api.reminderAction(id, { action: 'complete', hide_sensitive: true });
    const msg = res.next_reminder ? '已补录并推算下期！' : '已完成并入档！';
    wx.showToast({ title: msg, icon: 'success' });
    this.loadProfile();
  },

  async skipReminder(e) {
    const id = e.currentTarget.dataset.id;
    await api.reminderAction(id, { action: 'skip', skip_reason: '手动跳过' });
    wx.showToast({ title: '已跳过本次', icon: 'none' });
    this.loadProfile();
  },

  onRemInput(e) {
    this.setData({ newRemTitle: e.detail.value });
  },

  async addQuickReminder() {
    if (!this.data.currentPet || !this.data.newRemTitle.trim()) return;
    const dt = new Date(Date.now() + 24 * 3600 * 1000);
    const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}T19:00:00`;
    await api.createReminder({
      pet_id: this.data.currentPet.id,
      title: this.data.newRemTitle.trim(),
      type: 'custom',
      next_trigger_at: iso,
      repeat_rule: 'monthly',
      repeat_days: 30,
      advance_minutes: 30,
      dnd_range: '22:00-08:00'
    });
    this.setData({ newRemTitle: '' });
    wx.showToast({ title: '精细提醒已添加', icon: 'success' });
    this.loadProfile();
  },

  async togglePrivacySetting(e) {
    if (!this.data.currentPet) return;
    const key = e.currentTarget.dataset.key;
    const val = e.detail.value;
    await api.updatePet(this.data.currentPet.id, {
      privacy_settings: { [key]: val }
    });
    wx.showToast({ title: '隐私设置已保存', icon: 'none' });
    this.loadProfile();
  },

  onOnboardingClose() {
    this.setData({ showOnboarding: false });
  },

  onPetCreated() {
    this.setData({ showOnboarding: false });
    this.loadProfile();
  }
});
