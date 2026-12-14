Component({
  properties: {
    label: { type: String, value: 'AI症状快查' },
    subLabel: { type: String, value: '' },
    icon: { type: String, value: '/assets/mascot/cat_face_vaccine.png' },
    large: { type: Boolean, value: false },
    liveDot: { type: Boolean, value: false },
    tone: { type: String, value: 'yellow' }
  },
  methods: {
    onTap() {
      this.triggerEvent('tapfab');
    }
  }
});
