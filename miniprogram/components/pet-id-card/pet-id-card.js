const api = require('../../utils/api');

Component({
  properties: {
    pet: { type: Object, value: null },
    publicView: { type: Boolean, value: false }
  },
  data: {
    allergiesText: '',
    taboosText: '',
    resolvedAvatar: '/assets/mascot/cat_peeking.png'
  },
  observers: {
    pet(val) {
      if (!val) {
        this.setData({ allergiesText: '', taboosText: '', resolvedAvatar: '/assets/mascot/cat_peeking.png' });
        return;
      }
      const allergies = Array.isArray(val.allergies) ? val.allergies.join('、') : '';
      const taboos = Array.isArray(val.taboos) ? val.taboos.join('、') : '';
      this.setData({
        allergiesText: allergies,
        taboosText: taboos,
        resolvedAvatar: api.resolveMediaUrl(val.avatar_url) || '/assets/mascot/cat_peeking.png'
      });
    }
  },
  methods: {
    onExportPdf() {
      this.triggerEvent('exportpdf');
    },
    onSharePoster() {
      this.triggerEvent('shareposter');
    },
    onChangeAvatar() {
      this.triggerEvent('changeavatar');
    }
  }
});
