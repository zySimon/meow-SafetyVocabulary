Component({
  data: {
    selected: 0
  },
  methods: {
    switchTab(e) {
      const { index, path } = e.currentTarget.dataset;
      this.setData({ selected: Number(index) });
      wx.switchTab({ url: path });
    },
    openRecordCreate() {
      wx.navigateTo({ url: '/pages/record-create/record-create' });
    }
  }
});
