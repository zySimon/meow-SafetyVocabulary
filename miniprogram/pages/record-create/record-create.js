const api = require('../../utils/api');

Page({
  data: {
    rows: [
      { id: 'photo', img: '/assets/icons/daily_photo.png', label: '拍张照片', category: 'growth', subType: '拍下瞬间' },
      { id: 'health', img: '/assets/icons/daily_deworm.png', label: '健康记录', category: 'health', subType: '驱虫疫苗' },
      { id: 'care', img: '/assets/icons/daily_feed.png', label: '日常照护', category: 'care', subType: '喂食喝水' },
      { id: 'growth', img: '/assets/icons/daily_walk.png', label: '成长里程碑', category: 'growth', subType: '成长里程碑' },
      { id: 'expense', img: '/assets/mascot/cat_face_checkup.png', label: '养宠消费', category: 'expense', subType: '养宠消费' }
    ],
    activeRow: null,
    category: 'growth',
    subType: '拍下瞬间',
    photos: [],
    photoPreviews: [],
    note: '',
    medicationName: '',
    weightKg: '',
    amount: '',
    autoNextReminder: false,
    nextReminderDays: 30,
    syncToPost: false,
    hideSensitive: true,
    showSyncConfirm: false,
    showOnboarding: false,
    saving: false
  },

  onLoad(options) {
    if (options && options.category) {
      const subType = decodeURIComponent(options.subType || '日常记录');
      this.setData({
        activeRow: options.category,
        category: options.category,
        subType,
        autoNextReminder: subType.includes('驱虫')
      });
    }
  },

  onSelectRow(e) {
    const app = getApp();
    if (!app.globalData.currentPetId) {
      this.setData({ showOnboarding: true });
      return;
    }
    const { id, category, subtype } = e.currentTarget.dataset;
    this.setData({
      activeRow: id,
      category,
      subType: subtype,
      autoNextReminder: category === 'health'
    });
    if (id === 'photo') {
      this.choosePhoto();
    }
  },

  choosePhoto() {
    wx.chooseMedia({
      count: 3,
      mediaType: ['image'],
      success: async (res) => {
        const urls = [...this.data.photos];
        const previews = [...this.data.photoPreviews];
        wx.showLoading({ title: '上传压缩中...' });
        for (const f of res.tempFiles) {
          try {
            const uploaded = await api.uploadPhoto(f.tempFilePath);
            urls.push(uploaded.url);
            previews.push(api.resolveMediaUrl(uploaded.url));
          } catch (e) {
            wx.showToast({ title: e.message || '图片上传失败', icon: 'none' });
          }
        }
        wx.hideLoading();
        this.setData({ photos: urls, photoPreviews: previews });
      }
    });
  },

  onInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  onToggleAutoReminder(e) {
    this.setData({ autoNextReminder: e.detail.value });
  },

  onToggleHideSensitive(e) {
    this.setData({ hideSensitive: e.detail.value });
  },

  submitPrivate() {
    this.doSave(false);
  },

  openSyncConfirm() {
    this.setData({ showSyncConfirm: true, hideSensitive: true });
  },

  closeSyncConfirm() {
    this.setData({ showSyncConfirm: false });
  },

  confirmSyncSave() {
    this.setData({ showSyncConfirm: false });
    this.doSave(true);
  },

  async doSave(syncToPost) {
    const app = getApp();
    if (!app.globalData.currentPetId) {
      this.setData({ showOnboarding: true });
      return;
    }
    if (this.data.saving) return;
    this.setData({ saving: true });
    try {
      const res = await api.createRecord({
        pet_id: app.globalData.currentPetId,
        category: this.data.category,
        sub_type: this.data.subType,
        photos: this.data.photos,
        note: this.data.note.trim() || `随手记录了「${this.data.subType}」`,
        medication_name: this.data.medicationName.trim() || null,
        weight_kg: parseFloat(this.data.weightKg) || null,
        amount: parseFloat(this.data.amount) || null,
        visibility: syncToPost ? 'public' : 'private',
        hide_sensitive: this.data.hideSensitive,
        sync_to_post: syncToPost,
        auto_create_next_reminder: this.data.autoNextReminder,
        next_reminder_days: Number(this.data.nextReminderDays) || 30
      });
      await app.refreshPets();
      let tip = '已沉淀至成长档案';
      if (res.next_reminder) tip += ' + 已设下期提醒';
      if (res.synced_post) tip += ' + 已去敏发社区';
      wx.showToast({ title: tip, icon: 'success', duration: 2000 });
      setTimeout(() => wx.navigateBack(), 900);
    } catch (err) {
      wx.showToast({ title: err.message || '保存失败', icon: 'none' });
    } finally {
      this.setData({ saving: false });
    }
  },

  noop() {},

  onOnboardingClose() {
    this.setData({ showOnboarding: false });
  },

  onPetCreated() {
    this.setData({ showOnboarding: false });
  }
});
