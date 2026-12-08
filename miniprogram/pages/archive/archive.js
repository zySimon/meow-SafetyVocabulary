const api = require('../../utils/api');

const WEEKDAYS = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'];

Page({
  data: {
    dateText: '',
    pets: [],
    currentPet: null,
    nextReminder: null,
    overdueCount: 0,
    showCatBubble: false,
    showOnboarding: false,
    showCompleteModal: false,
    completeMedName: '',
    completeWeight: '',
    completeNote: '',
    completeSyncPost: false,
    completeHideSensitive: true,
    tiles: [
      { id: 'feed', label: '喂食喝水', category: 'care', subType: '喂食喝水', color: 'tile-pink', img: '/assets/icons/daily_feed.png' },
      { id: 'deworm', label: '驱虫疫苗', category: 'health', subType: '驱虫疫苗', color: 'tile-yellow', img: '/assets/icons/daily_deworm.png' },
      { id: 'poop', label: '排便观察', category: 'health', subType: '排便观察', color: 'tile-aqua', img: '/assets/icons/daily_poop.png' },
      { id: 'walk', label: '遛弯玩耍', category: 'growth', subType: '遛弯玩耍', color: 'tile-mint', img: '/assets/icons/daily_walk.png' },
      { id: 'bath', label: '洗澡美容', category: 'care', subType: '洗澡美容', color: 'tile-lavender', img: '/assets/icons/daily_bath.png' },
      { id: 'photo', label: '拍下瞬间', category: 'growth', subType: '拍下瞬间', color: 'tile-sky', img: '/assets/icons/daily_photo.png' }
    ]
  },

  onLoad() {
    const now = new Date();
    this.setData({
      dateText: `${now.getMonth() + 1}月${now.getDate()}日 ${WEEKDAYS[now.getDay()]}`
    });
  },

  async onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 0 });
    }
    await this.loadData();
  },

  async loadData() {
    const app = getApp();
    await app.refreshPets();
    const currentPet = app.globalData.currentPet;
    this.setData({
      pets: app.globalData.pets,
      currentPet
    });

    if (!currentPet) {
      this.setData({ nextReminder: null, overdueCount: 0 });
      return;
    }
    try {
      const remRes = await api.listReminders(currentPet.id);
      const next = remRes.next_up;
      if (next) {
        next.timeLabel = (next.next_trigger_at || '').slice(11, 16) || '19:00';
      }
      this.setData({
        nextReminder: next,
        overdueCount: remRes.overdue_count || 0
      });
    } catch (e) {
      console.warn(e);
    }
  },

  switchPet(e) {
    const petId = e.currentTarget.dataset.id;
    getApp().setCurrentPet(petId);
    this.loadData();
  },

  ensurePetThen(callback) {
    if (!this.data.currentPet) {
      this.setData({ showOnboarding: true });
      return;
    }
    callback();
  },

  onTapTile(e) {
    const { category, subtype } = e.currentTarget.dataset;
    this.ensurePetThen(() => {
      wx.navigateTo({
        url: `/pages/record-create/record-create?category=${category}&subType=${encodeURIComponent(subtype)}`
      });
    });
  },

  onTapPeekingCat() {
    if (this._catBubbleTimer) clearTimeout(this._catBubbleTimer);
    this.setData({ showCatBubble: true });
    this._catBubbleTimer = setTimeout(() => {
      this.setData({ showCatBubble: false });
      this._catBubbleTimer = null;
    }, 2200);
  },

  openAiVet() {
    this.ensurePetThen(() => {
      wx.navigateTo({ url: '/pages/ai-vet/ai-vet' });
    });
  },

  openPetCard() {
    this.ensurePetThen(() => {
      wx.navigateTo({ url: '/pages/pet-card/pet-card' });
    });
  },

  openCompleteModal() {
    if (!this.data.nextReminder) return;
    this.setData({
      showCompleteModal: true,
      completeMedName: this.data.nextReminder.type === 'deworming' ? '海乐妙' : '',
      completeWeight: this.data.currentPet ? String(this.data.currentPet.weight_kg) : '',
      completeNote: '',
      completeSyncPost: false,
      completeHideSensitive: true
    });
  },

  closeCompleteModal() {
    this.setData({ showCompleteModal: false });
  },

  onFieldInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  onToggleSyncPost(e) {
    this.setData({ completeSyncPost: e.detail.value });
  },

  onToggleHideSensitive(e) {
    this.setData({ completeHideSensitive: e.detail.value });
  },

  async submitCompleteReminder() {
    const rem = this.data.nextReminder;
    if (!rem) return;
    try {
      const res = await api.reminderAction(rem.id, {
        action: 'complete',
        medication_name: this.data.completeMedName.trim() || null,
        weight_kg: parseFloat(this.data.completeWeight) || null,
        note: this.data.completeNote.trim(),
        sync_to_post: this.data.completeSyncPost,
        hide_sensitive: this.data.completeHideSensitive
      });
      this.setData({ showCompleteModal: false });
      const nextMsg = res.next_reminder
        ? `已入档并推算下期：${res.next_reminder.next_trigger_at.slice(0, 10)}`
        : '打卡已入档！';
      wx.showToast({ title: nextMsg, icon: 'success', duration: 2200 });
      await this.loadData();
    } catch (err) {
      wx.showToast({ title: err.message || '打卡失败', icon: 'none' });
    }
  },

  async snoozeReminder() {
    const rem = this.data.nextReminder;
    if (!rem) return;
    await api.reminderAction(rem.id, { action: 'snooze', snooze_minutes: 60 });
    this.setData({ showCompleteModal: false });
    wx.showToast({ title: '已延后 1 小时提醒', icon: 'none' });
    await this.loadData();
  },

  async skipReminder() {
    const rem = this.data.nextReminder;
    if (!rem) return;
    await api.reminderAction(rem.id, { action: 'skip', skip_reason: '本次顺延' });
    this.setData({ showCompleteModal: false });
    wx.showToast({ title: '已跳过本次并排好下期', icon: 'none' });
    await this.loadData();
  },

  onOnboardingClose() {
    this.setData({ showOnboarding: false });
  },

  onPetCreated() {
    this.setData({ showOnboarding: false });
    this.loadData();
  }
});
