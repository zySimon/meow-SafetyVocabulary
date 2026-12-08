const api = require('../../utils/api');

Component({
  properties: {
    visible: { type: Boolean, value: false }
  },
  data: {
    step: 1,
    species: 'cat',
    avatar_url: '/assets/mascot/cat_archive_box.png',
    avatars: [
      { label: '金渐层', url: '/assets/mascot/cat_archive_box.png' },
      { label: '探头猫', url: '/assets/mascot/cat_peeking.png' },
      { label: '元气跑', url: '/assets/mascot/cat_running.png' },
      { label: '软绵绵', url: '/assets/mascot/cat_pillow_rest.png' }
    ],
    name: '',
    breed: '金渐层',
    gender: 'female',
    birthday: '2025-07-01',
    weight_kg: '4.5',
    create_first_reminder: true,
    submitting: false
  },
  methods: {
    noop() {},
    onClose() {
      this.triggerEvent('close');
    },
    selectSpecies(e) {
      const species = e.currentTarget.dataset.species;
      this.setData({ species, breed: species === 'dog' ? '柯基' : '金渐层' });
    },
    selectAvatar(e) {
      this.setData({ avatar_url: e.currentTarget.dataset.url });
    },
    onInput(e) {
      this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
    },
    onDateChange(e) {
      this.setData({ birthday: e.detail.value });
    },
    toggleReminder(e) {
      this.setData({ create_first_reminder: e.detail.value });
    },
    nextStep() {
      if (this.data.step === 2 && !this.data.name.trim()) {
        wx.showToast({ title: '请先给毛孩子起个名字', icon: 'none' });
        return;
      }
      this.setData({ step: Math.min(3, this.data.step + 1) });
    },
    prevStep() {
      this.setData({ step: Math.max(1, this.data.step - 1) });
    },
    async submitCreate() {
      if (this.data.submitting) return;
      this.setData({ submitting: true });
      try {
        const res = await api.createPet({
          name: this.data.name.trim() || '团子',
          species: this.data.species,
          breed: this.data.breed.trim() || '金渐层',
          gender: this.data.gender,
          birthday: this.data.birthday,
          weight_kg: parseFloat(this.data.weight_kg) || 4.5,
          avatar_url: this.data.avatar_url,
          create_first_reminder: this.data.create_first_reminder,
          first_reminder_title: '体内驱虫提醒'
        });
        const app = getApp();
        app.globalData.guestMode = false;
        await app.refreshPets();
        if (res.pet && res.pet.id) {
          app.setCurrentPet(res.pet.id);
        }
        wx.showToast({ title: '首张档案卡已生成！', icon: 'success' });
        this.setData({ step: 1, name: '', submitting: false });
        this.triggerEvent('created', { pet: res.pet });
      } catch (err) {
        wx.showToast({ title: err.message || '建档失败', icon: 'none' });
        this.setData({ submitting: false });
      }
    }
  }
});
