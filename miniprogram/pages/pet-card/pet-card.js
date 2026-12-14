const api = require('../../utils/api');

const ALL_FIELDS = [
  { key: 'name', label: '宠物昵称' },
  { key: 'breed', label: '品种' },
  { key: 'age', label: '年龄' },
  { key: 'weight_kg', label: '体重' },
  { key: 'neutered', label: '绝育状态' },
  { key: 'vaccine_status', label: '疫苗状态' },
  { key: 'allergies', label: '过敏史' },
  { key: 'taboos', label: '饮食禁忌' }
];

function safeHideLoading() {
  try {
    wx.hideLoading();
  } catch (e) {
    // ignore
  }
}

function drawRoundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function getSafeImagePath(src) {
  return new Promise((resolve) => {
    if (!src) return resolve('');
    // 本地包内路径或远程路径均通过 wx.getImageInfo 转为 Canvas 2D 可安全绘制的本地临时路径
    wx.getImageInfo({
      src,
      success: (info) => resolve((info && info.path) || src),
      fail: () => resolve(src)
    });
  });
}

function loadCanvasImage(canvas, src) {
  return new Promise(async (resolve) => {
    if (!canvas || typeof canvas.createImage !== 'function' || !src) {
      return resolve(null);
    }
    const resolvedSrc = await getSafeImagePath(src);
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(null);
      }
    }, 3000);
    try {
      const img = canvas.createImage();
      img.onload = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(img);
        }
      };
      img.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(null);
        }
      };
      img.src = resolvedSrc;
    } catch (err) {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve(null);
      }
    }
  });
}

Page({
  data: {
    pet: null,
    publicPreview: null,
    viewMode: 'owner',
    fieldOptions: ALL_FIELDS,
    publicFieldsMap: {},
    exporting: false,
    posterReady: false,
    posterTempPath: '',
    showPosterModal: false
  },

  _posterCanvas: null,

  async onShow() {
    await this.loadCard();
  },

  async loadCard() {
    try {
      const app = getApp();
      if (!app || !app.globalData) return;
      if (!app.globalData.currentPetId) {
        await app.refreshPets();
      }
      const petId = app.globalData.currentPetId;
      if (!petId) return;
      const res = await api.getPetCard(petId, 'owner');
      if (!res || !res.pet) {
        wx.showToast({ title: '未获取到档案数据', icon: 'none' });
        return;
      }
      const map = {};
      (res.pet.card_public_fields || []).forEach((k) => {
        map[k] = true;
      });
      this.setData({
        pet: res.pet,
        publicPreview: res.public_preview || res.pet,
        publicFieldsMap: map
      });
    } catch (e) {
      wx.showToast({ title: (e && e.message) || '请确认后端服务已启动', icon: 'none' });
    }
  },

  switchView(e) {
    this.setData({ viewMode: e.currentTarget.dataset.mode });
  },

  async toggleField(e) {
    if (!this.data.pet) return;
    const key = e.currentTarget.dataset.key;
    const map = { ...this.data.publicFieldsMap };
    map[key] = !map[key];
    const nextFields = Object.keys(map).filter((k) => map[k]);
    this.setData({ publicFieldsMap: map });
    try {
      await api.updatePet(this.data.pet.id, { card_public_fields: nextFields });
      await this.loadCard();
      wx.showToast({ title: '名片可见字段已更新', icon: 'none' });
    } catch (err) {
      wx.showToast({ title: (err && err.message) || '保存失败', icon: 'none' });
    }
  },

  handleChangeAvatar() {
    if (!this.data.pet) return;
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      success: async (res) => {
        const files = (res && res.tempFiles) || [];
        if (!files.length || !files[0].tempFilePath) return;
        wx.showLoading({ title: '上传压缩头像...' });
        try {
          const uploaded = await api.uploadPhoto(files[0].tempFilePath);
          await api.updatePet(this.data.pet.id, { avatar_url: uploaded.url });
          await getApp().refreshPets();
          await this.loadCard();
          safeHideLoading();
          wx.showToast({ title: '头像已更新！', icon: 'success' });
        } catch (err) {
          safeHideLoading();
          wx.showToast({ title: (err && err.message) || '头像更新失败', icon: 'none' });
        }
      },
      fail: () => {}
    });
  },

  handleSharePoster() {
    if (!this.data.publicPreview) {
      wx.showToast({ title: '请先加载宠物档案', icon: 'none' });
      return;
    }
    // 将 <canvas type="2d"> 直接展示在弹窗内绘制，避免离屏 Canvas 在开发者工具中取不到上下文报错
    this.setData({ showPosterModal: true, posterReady: false, posterTempPath: '' }, () => {
      wx.showLoading({ title: '绘制手账名片...' });
      setTimeout(() => {
        this._drawPosterOnCanvas();
      }, 80);
    });
  },

  _drawPosterOnCanvas() {
    try {
      const query = wx.createSelectorQuery().in(this);
      query
        .select('#sharePosterCanvas')
        .fields({ node: true, size: true })
        .exec(async (res) => {
          try {
            if (!res || !res[0] || !res[0].node) {
              safeHideLoading();
              wx.showToast({ title: '画布初始化失败，请重试', icon: 'none' });
              return;
            }
            const canvas = res[0].node;
            this._posterCanvas = canvas;
            const ctx = canvas.getContext('2d');
            if (!ctx) {
              safeHideLoading();
              wx.showToast({ title: '无法获取 2D 画布上下文', icon: 'none' });
              return;
            }
            let dpr = 2;
            try {
              if (wx.getWindowInfo) {
                dpr = Math.min(3, wx.getWindowInfo().pixelRatio || 2);
              }
            } catch (e) {
              dpr = 2;
            }

            const W = 300;
            const H = 430;
            canvas.width = W * dpr;
            canvas.height = H * dpr;
            ctx.scale(dpr, dpr);

            const pub = this.data.publicPreview || this.data.pet || {};

            // 1. 绘本奶油纸底色 + 炭黑细描边外框
            ctx.fillStyle = '#FDFBF5';
            ctx.fillRect(0, 0, W, H);
            drawRoundRect(ctx, 10, 10, W - 20, H - 20, 20);
            ctx.fillStyle = '#FFFDF8';
            ctx.fill();
            ctx.lineWidth = 2;
            ctx.strokeStyle = '#2F2B28';
            ctx.stroke();

            // 2. 顶部手账标题 + 暖奶油黄装饰线
            ctx.fillStyle = '#2F2B28';
            ctx.font = 'bold 18px sans-serif';
            ctx.fillText('电子宠物档案名片', 24, 42);
            ctx.strokeStyle = '#FCEEC3';
            ctx.lineWidth = 5;
            ctx.beginPath();
            ctx.moveTo(24, 49);
            ctx.lineTo(170, 49);
            ctx.stroke();

            // 3. 宠物圆头像 + 姓名/品种/年龄/体重
            const avatarSrc = api.resolveMediaUrl(pub.avatar_url) || '/assets/mascot/cat_peeking.png';
            const avatarImg = await loadCanvasImage(canvas, avatarSrc);
            ctx.save();
            ctx.beginPath();
            ctx.arc(54, 92, 26, 0, Math.PI * 2);
            ctx.fillStyle = '#FCEEC3';
            ctx.fill();
            ctx.clip();
            if (avatarImg) {
              ctx.drawImage(avatarImg, 28, 66, 52, 52);
            }
            ctx.restore();
            ctx.beginPath();
            ctx.arc(54, 92, 26, 0, Math.PI * 2);
            ctx.lineWidth = 1.8;
            ctx.strokeStyle = '#2F2B28';
            ctx.stroke();

            ctx.fillStyle = '#2F2B28';
            ctx.font = 'bold 20px sans-serif';
            ctx.fillText(pub.name || '毛孩子', 92, 88);
            ctx.fillStyle = '#7A746E';
            ctx.font = '12px sans-serif';
            const metaParts = [
              pub.breed || '保密品种',
              pub.age_label || '',
              pub.weight_kg ? `${pub.weight_kg}kg` : ''
            ].filter(Boolean);
            ctx.fillText(metaParts.join(' · '), 92, 108);

            // 4. 疫苗状态统一暖奶油胶囊
            drawRoundRect(ctx, 24, 132, W - 48, 32, 16);
            ctx.fillStyle = '#FCEEC3';
            ctx.fill();
            ctx.lineWidth = 1.5;
            ctx.strokeStyle = '#2F2B28';
            ctx.stroke();
            ctx.fillStyle = '#2F2B28';
            ctx.font = 'bold 12px sans-serif';
            ctx.fillText(`免疫状态：${pub.vaccine_status || '仅自己可见'}`, 38, 152);

            // 5. 核心档案盒主插画 scene_archive_box.png
            const sceneImg = await loadCanvasImage(canvas, '/assets/illustrations/scene_archive_box.png');
            if (sceneImg) {
              ctx.drawImage(sceneImg, 40, 178, 220, 165);
            }

            // 6. 底部隐私去敏保护印章
            drawRoundRect(ctx, 22, 358, W - 44, 46, 12);
            ctx.fillStyle = '#FCEEC3';
            ctx.fill();
            ctx.fillStyle = '#2F2B28';
            ctx.font = 'bold 11px sans-serif';
            ctx.fillText('✓ 公开分享版 · 已自动隐藏病历与费用明细', 34, 378);
            ctx.fillStyle = '#7A746E';
            ctx.font = '10px sans-serif';
            ctx.fillText('毛孩子手账 · 把毛孩子的日常好好存着', 34, 394);

            safeHideLoading();
            this.setData({ posterReady: true });
          } catch (innerErr) {
            safeHideLoading();
            console.warn('drawPoster inner error:', innerErr);
            wx.showToast({ title: '名片绘制异常，请重试', icon: 'none' });
          }
        });
    } catch (err) {
      safeHideLoading();
      wx.showToast({ title: '生成失败', icon: 'none' });
    }
  },

  savePosterToAlbum() {
    if (!this._posterCanvas || !this.data.posterReady) {
      wx.showToast({ title: '名片正在绘制中', icon: 'none' });
      return;
    }
    wx.showLoading({ title: '导出名片图片...' });
    wx.canvasToTempFilePath({
      canvas: this._posterCanvas,
      fileType: 'png',
      success: (out) => {
        safeHideLoading();
        if (!out || !out.tempFilePath) {
          wx.showToast({ title: '导出图片失败', icon: 'none' });
          return;
        }
        wx.saveImageToPhotosAlbum({
          filePath: out.tempFilePath,
          success: () => {
            wx.showToast({ title: '已保存到手机相册！', icon: 'success' });
          },
          fail: () => {
            wx.showToast({ title: '请在设置中允许相册权限', icon: 'none' });
          }
        });
      },
      fail: (err) => {
        safeHideLoading();
        wx.showToast({ title: (err && err.errMsg) || '导出名片失败', icon: 'none' });
      }
    });
  },

  closePosterModal() {
    this._posterCanvas = null;
    this.setData({ showPosterModal: false, posterReady: false });
  },

  async handleExportPdf() {
    if (!this.data.pet || this.data.exporting) return;
    this.setData({ exporting: true });
    wx.showLoading({ title: '生成就诊PDF...' });
    try {
      await api.exportPetPdf(this.data.pet.id);
      safeHideLoading();
    } catch (err) {
      safeHideLoading();
      wx.showToast({ title: (err && err.message) || '导出失败', icon: 'none' });
    } finally {
      this.setData({ exporting: false });
    }
  }
});
