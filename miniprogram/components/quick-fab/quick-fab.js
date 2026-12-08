Component({
  properties: {
    label: { type: String, value: 'AI症状快查' }
  },
  methods: {
    onTap() {
      this.triggerEvent('tapfab');
    }
  }
});
