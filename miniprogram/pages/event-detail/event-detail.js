const api = require('../../utils/api');

Page({
  data: {
    eventId: '',
    event: null,
    currentPet: null,
    isRegistered: false,
    isCheckedIn: false,
    checkinNote: '和同城毛孩子玩得很开心！',
    checkinPhoto: '',
    syncToPost: true,
    showOnboarding: false
  },

  onLoad(options) {
    this.setData({ eventId: options.id || 'evt_binjiang_picnic' });
  },

  async onShow() {
    const app = getApp();
    if (!app.globalData.currentPet) {
      await app.refreshPets();
    }
    this.setData({ currentPet: app.globalData.currentPet });
    await this.loadEvent();
  },

  async loadEvent() {
    try {
      const res = await api.getEventDetail(this.data.eventId);
      const ev = res.event;
      const petId = this.data.currentPet && this.data.currentPet.id;
      const me = (ev.participants || []).find((p) => p.pet_id === petId);
      this.setData({
        event: ev,
        isRegistered: Boolean(me),
        isCheckedIn: Boolean(me && me.checked_in)
      });
    } catch (err) {
      wx.showToast({ title: '读取活动失败', icon: 'none' });
    }
  },

  onNoteInput(e) {
    this.setData({ checkinNote: e.detail.value });
  },

  onToggleSync(e) {
    this.setData({ syncToPost: e.detail.value });
  },

  chooseCheckinPhoto() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      success: async (res) => {
        const temp = res.tempFiles[0].tempFilePath;
        try {
          const up = await api.uploadPhoto(temp);
          this.setData({ checkinPhoto: up.url });
        } catch (e) {
          this.setData({ checkinPhoto: temp });
        }
      }
    });
  },

  async handleRegister() {
    if (!this.data.currentPet) {
      this.setData({ showOnboarding: true });
      return;
    }
    try {
      const res = await api.registerEvent(this.data.eventId, {
        pet_id: this.data.currentPet.id
      });
      wx.showToast({ title: res.message || '报名成功，已设活动前2h提醒', icon: 'success', duration: 2200 });
      await this.loadEvent();
    } catch (err) {
      wx.showToast({ title: err.message || '报名失败', icon: 'none' });
    }
  },

  async handleCheckin() {
    if (!this.data.currentPet) {
      this.setData({ showOnboarding: true });
      return;
    }
    try {
      await api.checkinEvent(this.data.eventId, {
        pet_id: this.data.currentPet.id,
        photo_url: this.data.checkinPhoto || null,
        note: this.data.checkinNote.trim(),
        sync_to_post: this.data.syncToPost
      });
      wx.showToast({ title: '打卡成功！已写入成长档案', icon: 'success', duration: 2200 });
      await this.loadEvent();
    } catch (err) {
      wx.showToast({ title: err.message || '打卡失败', icon: 'none' });
    }
  },

  onOnboardingClose() {
    this.setData({ showOnboarding: false });
  },

  onPetCreated() {
    this.setData({ showOnboarding: false, currentPet: getApp().globalData.currentPet });
    this.loadEvent();
  }
});
