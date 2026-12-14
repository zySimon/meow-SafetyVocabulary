const api = require('../../utils/api');

const SYMPTOM_CARDS = [
  { key: '软便', label: '软便', img: '/assets/mascot/symptom_soft_stool.png' },
  { key: '呕吐', label: '呕吐', img: '/assets/mascot/symptom_vomit.png' },
  { key: '精神差', label: '精神差', img: '/assets/mascot/symptom_lethargic.png' },
  { key: '皮肤红疹', label: '皮肤红疹', img: '/assets/mascot/symptom_rash.png' },
  { key: '打喷嚏', label: '打喷嚏', img: '/assets/mascot/symptom_sneeze.png' },
  { key: '不爱吃', label: '不爱吃', img: '/assets/mascot/symptom_no_appetite.png' }
];

Page({
  data: {
    step: 'input', // 'input' | 'result'
    currentPet: null,
    allergiesText: '',
    symptomCards: SYMPTOM_CARDS,
    selectedMap: {},
    selectedList: [],
    textDesc: '',
    photoUrls: [],
    photoPreviews: [],
    analyzing: false,
    triageLog: null,
    history: [],
    savedRecordDone: false,
    savedReminderDone: false,
    showOnboarding: false
  },

  async onShow() {
    const app = getApp();
    if (!app.globalData.currentPet && typeof app.bootstrapFromLocal === 'function') {
      app.bootstrapFromLocal();
    }
    const cachedPet = app.globalData.currentPet;
    if (cachedPet) {
      const cachedHist = api.getCachedAiHistorySync(cachedPet.id);
      this.setData({
        currentPet: cachedPet,
        allergiesText: Array.isArray(cachedPet.allergies) ? cachedPet.allergies.join('、') : '',
        history: (cachedHist && cachedHist.items) || []
      });
    }
    await app.refreshPets();
    const currentPet = app.globalData.currentPet;
    if (currentPet) {
      try {
        const hist = await api.listAiHistory(currentPet.id);
        this.setData({
          currentPet,
          allergiesText: Array.isArray(currentPet.allergies) ? currentPet.allergies.join('、') : '',
          history: hist.items || []
        });
      } catch (e) {
        console.warn(e);
      }
    }
  },

  toggleSymptom(e) {
    const key = e.currentTarget.dataset.key;
    const map = { ...this.data.selectedMap };
    map[key] = !map[key];
    const selectedList = Object.keys(map).filter((k) => map[k]);
    this.setData({ selectedMap: map, selectedList });
  },

  onTextInput(e) {
    this.setData({ textDesc: e.detail.value });
  },

  choosePhoto() {
    wx.chooseMedia({
      count: 2,
      mediaType: ['image'],
      success: async (res) => {
        const urls = [...this.data.photoUrls];
        const previews = [...this.data.photoPreviews];
        wx.showLoading({ title: '上传症状照片...' });
        for (const f of res.tempFiles) {
          try {
            const up = await api.uploadPhoto(f.tempFilePath);
            urls.push(up.url);
            previews.push(api.resolveMediaUrl(up.url));
          } catch (e) {
            wx.showToast({ title: e.message || '图片上传失败', icon: 'none' });
          }
        }
        wx.hideLoading();
        this.setData({ photoUrls: urls, photoPreviews: previews });
      }
    });
  },

  async submitAnalysis() {
    let pet = this.data.currentPet;
    if (!pet) {
      const app = getApp();
      await app.refreshPets();
      pet = app.globalData.currentPet;
      if (pet) {
        const allergiesText = Array.isArray(pet.allergies) ? pet.allergies.join('、') : '';
        this.setData({ currentPet: pet, allergiesText });
      }
    }
    if (!pet) {
      this.setData({ showOnboarding: true });
      return;
    }
    if (!this.data.selectedList.length && !this.data.textDesc.trim() && !this.data.photoUrls.length) {
      wx.showToast({ title: '请先点选症状或写两句描述', icon: 'none' });
      return;
    }
    if (this.data.analyzing) return;
    this.setData({ analyzing: true });
    try {
      const log = await api.runAiTriage({
        pet_id: pet.id,
        symptoms: this.data.selectedList,
        text: this.data.textDesc.trim(),
        image_urls: this.data.photoUrls
      });
      log.resolvedPhotos = (log.photo_urls || []).map((u) => api.resolveMediaUrl(u));
      this.setData({
        step: 'result',
        triageLog: log,
        savedRecordDone: Boolean(log.saved_record_id),
        savedReminderDone: Boolean(log.linked_reminder_id)
      });
      const hist = await api.listAiHistory(pet.id);
      this.setData({ history: hist.items || [] });
    } catch (err) {
      wx.showToast({ title: err.message || '分析失败', icon: 'none' });
    } finally {
      this.setData({ analyzing: false });
    }
  },

  openHistoryItem(e) {
    const idx = Number(e.currentTarget.dataset.index);
    const log = this.data.history[idx];
    if (!log) return;
    log.resolvedPhotos = (log.photo_urls || []).map((u) => api.resolveMediaUrl(u));
    this.setData({
      step: 'result',
      triageLog: log,
      savedRecordDone: Boolean(log.saved_record_id),
      savedReminderDone: Boolean(log.linked_reminder_id)
    });
  },

  backToInput() {
    this.setData({ step: 'input' });
  },

  async handleSaveRecord() {
    const log = this.data.triageLog;
    if (!log) return;
    try {
      await api.saveTriageRecord(log.id);
      this.setData({ savedRecordDone: true });
      wx.showToast({ title: '已存入健康档案（私密）', icon: 'success' });
    } catch (err) {
      wx.showToast({ title: err.message || '存入失败', icon: 'none' });
    }
  },

  async handleCreateReminder() {
    const log = this.data.triageLog;
    if (!log) return;
    const hours = (log.result && log.result.suggested_followup_hours) || 12;
    try {
      await api.createTriageReminder(log.id, { hours });
      this.setData({ savedReminderDone: true });
      wx.showToast({ title: `已设 ${hours} 小时后复查提醒`, icon: 'success' });
    } catch (err) {
      wx.showToast({ title: err.message || '设提醒失败', icon: 'none' });
    }
  },

  openExportPdf() {
    wx.navigateTo({ url: '/pages/pet-card/pet-card' });
  },

  onOnboardingClose() {
    this.setData({ showOnboarding: false });
  },

  async onPetCreated() {
    this.setData({ showOnboarding: false });
    const app = getApp();
    const currentPet = app.globalData.currentPet;
    const allergiesText =
      currentPet && Array.isArray(currentPet.allergies) ? currentPet.allergies.join('、') : '';
    this.setData({ currentPet, allergiesText });
  }
});
