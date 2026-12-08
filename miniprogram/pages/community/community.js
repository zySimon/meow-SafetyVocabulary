const api = require('../../utils/api');

const ALL_STICKERS = [
  { id: 'deworm', tag: '#打卡', title: '驱虫打卡', desc: '晒驱虫疫苗打卡，自动同步档案', color: 'tile-yellow', img: '/assets/icons/daily_deworm.png', group: 'review', mode: 'posts', postType: 'daily' },
  { id: 'qa', tag: '#问答', title: '经验问答', desc: '关联公开宠物档案提问，好经验一键入档', color: 'tile-sky', img: '/assets/mascot/cat_peeking.png', group: 'qa', mode: 'posts', postType: 'qa' },
  { id: 'walk', tag: '#同城', title: '同城遛狗', desc: '仅展城市/区县，发现同城遛宠群与草坪局', color: 'tile-mint', img: '/assets/icons/daily_walk.png', group: 'local', mode: 'local_all' },
  { id: 'friendly', tag: '#地图', title: '宠物友好', desc: '宠物友好咖啡馆、公园与补给清单', color: 'tile-lavender', img: '/assets/mascot/cat_face_happy.png', group: 'local', mode: 'friendly' },
  { id: 'help', tag: '#互助', title: '寻宠互助', desc: '同城走失协查与应急互助', color: 'tile-yellow', img: '/assets/mascot/cat_face_calm.png', group: 'local', mode: 'posts', postType: 'help' },
  { id: 'review', tag: '#实测', title: '好物测评', desc: '真实低敏主粮、猫砂与护理好物实测', color: 'tile-pink', img: '/assets/icons/daily_feed.png', group: 'review', mode: 'posts', postType: 'review' },
  { id: 'party', tag: '#活动', title: '周末聚会', desc: '同城毛孩子线下聚会 · 绑宠报名与现场打卡', color: 'tile-lavender', img: '/assets/illustrations/scene_community.png', group: 'local', mode: 'events' },
  { id: 'notes', tag: '#笔记', title: '收藏备注', desc: '从社区评论一键收藏到自家毛孩子档案的经验', color: 'tile-mint', img: '/assets/mascot/yellow_flower.png', group: 'qa', mode: 'notes' },
  { id: 'badge', tag: '#勋章', title: '成长勋章', desc: '参与官方打卡挑战，点亮毛孩子成长贴纸', color: 'tile-sky', img: '/assets/icons/daily_photo.png', group: 'review', mode: 'badges' }
];

const DISCUSSION_FEATURE = {
  id: 'discussions',
  tag: '#讨论组',
  title: '宠物讨论组',
  desc: '金渐层、边牧、博美等品种专属圈子 · 支持自建与自定义头像',
  color: 'tile-yellow',
  img: '/assets/illustrations/scene_discussion_group.jpg',
  mode: 'discussions'
};

const PRESET_GROUP_AVATARS = [
  '/assets/illustrations/scene_discussion_group.jpg',
  '/assets/mascot/cat_face_happy.png',
  '/assets/mascot/cat_peeking.png',
  '/assets/icons/daily_walk.png',
  '/assets/mascot/cat_pillow_rest.png'
];

Page({
  data: {
    hubFilter: 'all',
    visibleStickers: ALL_STICKERS,
    activeFeature: null,
    posts: [],
    groups: [],
    events: [],
    experienceNotes: [],
    petStats: { companion_days: 0, record_count: 0, sticker_count: 0 },
    currentPetName: '',
    commentDrafts: {},
    showPostModal: false,
    newPostType: 'qa',
    newPostTitle: '',
    newPostContent: '',
    newPostImages: [],
    newPostPreviews: [],
    showOnboarding: false,

    // 宠物讨论组状态
    discussions: [],
    discSpeciesFilter: 'all', // all | joined | cat | dog
    discSearch: '',
    activeDiscussion: null,
    discussionMessages: [],
    discMsgDraft: '',
    discMsgImage: '',
    discMsgImagePreview: '',
    showCreateDiscModal: false,
    presetAvatars: PRESET_GROUP_AVATARS,
    newDiscName: '',
    newDiscBreed: '',
    newDiscSpecies: 'cat',
    newDiscDesc: '',
    newDiscAvatar: '/assets/illustrations/scene_discussion_group.jpg',
    newDiscAvatarPreview: '/assets/illustrations/scene_discussion_group.jpg'
  },

  async onShow() {
    if (typeof this.getTabBar === 'function' && this.getTabBar()) {
      this.getTabBar().setData({ selected: 2 });
    }
    if (this.data.activeDiscussion) {
      await this.loadDiscussionDetail(this.data.activeDiscussion.id);
    } else if (this.data.activeFeature) {
      await this.loadFeatureData(this.data.activeFeature);
    }
  },

  setHubFilter(e) {
    const val = e.currentTarget.dataset.val;
    const list = val === 'all' ? ALL_STICKERS : ALL_STICKERS.filter((item) => item.group === val);
    this.setData({ hubFilter: val, visibleStickers: list });
  },

  async openFeature(e) {
    const id = e.currentTarget.dataset.id;
    const feat = id === 'discussions' ? DISCUSSION_FEATURE : ALL_STICKERS.find((s) => s.id === id);
    if (!feat) return;
    this.setData({
      activeFeature: feat,
      activeDiscussion: null,
      newPostType: feat.postType || 'daily'
    });
    await this.loadFeatureData(feat);
  },

  backToHub() {
    this.setData({ activeFeature: null, activeDiscussion: null });
  },

  async loadFeatureData(feat) {
    try {
      const app = getApp();
      await app.refreshPets();
      const pet = app.globalData.currentPet;

      if (feat.mode === 'discussions') {
        await this.loadDiscussions();
      } else if (feat.mode === 'posts') {
        const postRes = await api.listPosts(feat.postType || 'all');
        const posts = (postRes.items || []).map((p) => ({
          ...p,
          resolvedAvatar: api.resolveMediaUrl(p.author_avatar),
          resolvedImages: (p.images || []).map((u) => api.resolveMediaUrl(u))
        }));
        this.setData({ posts });
      } else if (feat.mode === 'local_all') {
        const [groupRes, eventRes] = await Promise.all([api.listLocalGroups(), api.listEvents()]);
        this.setData({ groups: groupRes.items || [], events: eventRes.items || [] });
      } else if (feat.mode === 'events') {
        const eventRes = await api.listEvents();
        this.setData({ events: eventRes.items || [] });
      } else if (feat.mode === 'friendly') {
        const [postRes, groupRes] = await Promise.all([api.listPosts('help'), api.listLocalGroups()]);
        const posts = (postRes.items || []).map((p) => ({
          ...p,
          resolvedAvatar: api.resolveMediaUrl(p.author_avatar),
          resolvedImages: (p.images || []).map((u) => api.resolveMediaUrl(u))
        }));
        const groups = (groupRes.items || []).filter((g) => g.category === 'friendly_place' || g.category === 'city');
        this.setData({ posts, groups });
      } else if (feat.mode === 'notes') {
        this.setData({
          experienceNotes: (pet && pet.experience_notes) || [],
          currentPetName: (pet && pet.name) || '毛孩子'
        });
      } else if (feat.mode === 'badges') {
        const [postRes, statsRes] = await Promise.all([
          api.listPosts('topic'),
          pet ? api.getPetStats(pet.id) : Promise.resolve({ companion_days: 0, record_count: 0, sticker_count: 0 })
        ]);
        const posts = (postRes.items || []).map((p) => ({
          ...p,
          resolvedAvatar: api.resolveMediaUrl(p.author_avatar),
          resolvedImages: (p.images || []).map((u) => api.resolveMediaUrl(u))
        }));
        this.setData({
          posts,
          petStats: statsRes,
          currentPetName: (pet && pet.name) || '毛孩子'
        });
      }
    } catch (e) {
      console.warn('loadFeatureData failed:', e);
    }
  },

  // ====== 宠物讨论组交互 ======
  async loadDiscussions() {
    const f = this.data.discSpeciesFilter;
    const species = f === 'cat' || f === 'dog' ? f : 'all';
    const joinedOnly = f === 'joined';
    const res = await api.listDiscussions(species, joinedOnly, this.data.discSearch);
    const items = (res.items || []).map((g) => ({
      ...g,
      resolvedAvatar: api.resolveMediaUrl(g.avatar_url)
    }));
    this.setData({ discussions: items });
  },

  setDiscFilter(e) {
    this.setData({ discSpeciesFilter: e.currentTarget.dataset.val }, () => this.loadDiscussions());
  },

  onDiscSearchInput(e) {
    this.setData({ discSearch: e.detail.value }, () => this.loadDiscussions());
  },

  async toggleJoinDiscussion(e) {
    const id = e.currentTarget.dataset.id;
    const res = await api.toggleJoinDiscussion(id);
    wx.showToast({
      title: res.group && res.group.joined ? `已加入「${res.group.name}」` : '已退出讨论组',
      icon: 'none'
    });
    if (this.data.activeDiscussion && this.data.activeDiscussion.id === id) {
      await this.loadDiscussionDetail(id);
    }
    await this.loadDiscussions();
  },

  async openDiscussionRoom(e) {
    const id = e.currentTarget.dataset.id;
    await this.loadDiscussionDetail(id);
  },

  async loadDiscussionDetail(id) {
    try {
      const res = await api.getDiscussionDetail(id);
      const group = { ...res.group, resolvedAvatar: api.resolveMediaUrl(res.group.avatar_url) };
      const msgs = (res.messages || []).map((m) => ({
        ...m,
        resolvedAvatar: api.resolveMediaUrl(m.author_avatar),
        resolvedImage: m.image_url ? api.resolveMediaUrl(m.image_url) : ''
      }));
      this.setData({ activeDiscussion: group, discussionMessages: msgs });
    } catch (err) {
      wx.showToast({ title: '读取讨论组失败', icon: 'none' });
    }
  },

  backToDiscussionList() {
    this.setData({ activeDiscussion: null }, () => this.loadDiscussions());
  },

  onDiscMsgInput(e) {
    this.setData({ discMsgDraft: e.detail.value });
  },

  chooseDiscMsgPhoto() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      success: async (res) => {
        const files = (res && res.tempFiles) || [];
        if (!files.length) return;
        wx.showLoading({ title: '上传图片...' });
        try {
          const up = await api.uploadPhoto(files[0].tempFilePath);
          this.setData({ discMsgImage: up.url, discMsgImagePreview: api.resolveMediaUrl(up.url) });
        } catch (err) {
          wx.showToast({ title: err.message || '上传失败', icon: 'none' });
        } finally {
          try { wx.hideLoading(); } catch (e) {}
        }
      }
    });
  },

  async sendDiscussionMessage() {
    const group = this.data.activeDiscussion;
    const text = (this.data.discMsgDraft || '').trim();
    if (!group || !text) return;
    const pet = getApp().globalData.currentPet;
    await api.postDiscussionMessage(group.id, {
      author_name: pet ? `${pet.name}的铲屎官` : '团子麻麻',
      author_avatar: pet ? pet.avatar_url : '/assets/mascot/cat_peeking.png',
      content: text,
      image_url: this.data.discMsgImage || null
    });
    this.setData({ discMsgDraft: '', discMsgImage: '', discMsgImagePreview: '' });
    await this.loadDiscussionDetail(group.id);
    wx.showToast({ title: '已发送！', icon: 'success' });
  },

  async saveDiscussionMsgToPet(e) {
    const app = getApp();
    if (!app.globalData.currentPetId) {
      this.setData({ showOnboarding: true });
      return;
    }
    const mid = e.currentTarget.dataset.id;
    await api.saveDiscussionMsgToPet(mid, {
      pet_id: app.globalData.currentPetId,
      tag: this.data.activeDiscussion ? `${this.data.activeDiscussion.breed_tag}经验` : '讨论组收藏'
    });
    await app.refreshPets();
    wx.showToast({ title: '已收藏到宠物档案备注！', icon: 'success' });
  },

  // 创建讨论组弹窗（支持自定义上传头像 + 内置头像）
  openCreateDiscModal() {
    this.setData({
      showCreateDiscModal: true,
      newDiscName: '',
      newDiscBreed: '',
      newDiscSpecies: 'cat',
      newDiscDesc: '',
      newDiscAvatar: '/assets/illustrations/scene_discussion_group.jpg',
      newDiscAvatarPreview: '/assets/illustrations/scene_discussion_group.jpg'
    });
  },

  closeCreateDiscModal() {
    this.setData({ showCreateDiscModal: false });
  },

  onCreateDiscInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  selectDiscSpecies(e) {
    this.setData({ newDiscSpecies: e.currentTarget.dataset.species });
  },

  selectPresetDiscAvatar(e) {
    const url = e.currentTarget.dataset.url;
    this.setData({ newDiscAvatar: url, newDiscAvatarPreview: url });
  },

  chooseCustomDiscAvatar() {
    wx.chooseMedia({
      count: 1,
      mediaType: ['image'],
      success: async (res) => {
        const files = (res && res.tempFiles) || [];
        if (!files.length) return;
        wx.showLoading({ title: '上传群头像...' });
        try {
          const up = await api.uploadPhoto(files[0].tempFilePath);
          this.setData({
            newDiscAvatar: up.url,
            newDiscAvatarPreview: api.resolveMediaUrl(up.url)
          });
          try { wx.hideLoading(); } catch (e) {}
          wx.showToast({ title: '自定义群头像已上传', icon: 'success' });
        } catch (err) {
          try { wx.hideLoading(); } catch (e) {}
          wx.showToast({ title: err.message || '头像上传失败', icon: 'none' });
        }
      }
    });
  },

  async submitCreateDiscussion() {
    const name = (this.data.newDiscName || '').trim();
    if (!name) {
      wx.showToast({ title: '请填写讨论组名称', icon: 'none' });
      return;
    }
    const pet = getApp().globalData.currentPet;
    try {
      const res = await api.createDiscussion({
        name,
        breed_tag: (this.data.newDiscBreed || '').trim() || name.replace('讨论组', ''),
        species: this.data.newDiscSpecies,
        avatar_url: this.data.newDiscAvatar,
        description: (this.data.newDiscDesc || '').trim() || `欢迎同品种家长加入「${name}」交流经验～`,
        creator_name: pet ? `${pet.name}的铲屎官` : '团子麻麻'
      });
      this.setData({ showCreateDiscModal: false, discSpeciesFilter: 'all', discSearch: '' });
      wx.showToast({ title: '讨论组创建成功！', icon: 'success' });
      await this.loadDiscussions();
      if (res.group && res.group.id) {
        await this.loadDiscussionDetail(res.group.id);
      }
    } catch (err) {
      wx.showToast({ title: err.message || '创建失败', icon: 'none' });
    }
  },

  // ====== 原有帖子/活动交互 ======
  async likePost(e) {
    const id = e.currentTarget.dataset.id;
    await api.likePost(id);
    if (this.data.activeFeature) await this.loadFeatureData(this.data.activeFeature);
  },

  onCommentInput(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({ [`commentDrafts.${id}`]: e.detail.value });
  },

  async submitComment(e) {
    const postId = e.currentTarget.dataset.id;
    const text = (this.data.commentDrafts[postId] || '').trim();
    if (!text) return;
    await api.createComment(postId, { content: text });
    this.setData({ [`commentDrafts.${postId}`]: '' });
    wx.showToast({ title: '评论已发布', icon: 'success' });
    if (this.data.activeFeature) await this.loadFeatureData(this.data.activeFeature);
  },

  async saveCommentToArchive(e) {
    const app = getApp();
    if (!app.globalData.currentPetId) {
      this.setData({ showOnboarding: true });
      return;
    }
    const commentId = e.currentTarget.dataset.id;
    try {
      await api.saveCommentToPet(commentId, {
        pet_id: app.globalData.currentPetId,
        tag: '社区经验收藏'
      });
      await app.refreshPets();
      wx.showToast({ title: '已收藏到宠物档案备注！', icon: 'success' });
      if (this.data.activeFeature) await this.loadFeatureData(this.data.activeFeature);
    } catch (err) {
      wx.showToast({ title: err.message || '收藏失败', icon: 'none' });
    }
  },

  async toggleJoinGroup(e) {
    const id = e.currentTarget.dataset.id;
    await api.toggleJoinGroup(id);
    wx.showToast({ title: '社群状态已更新', icon: 'none' });
    if (this.data.activeFeature) await this.loadFeatureData(this.data.activeFeature);
  },

  openEventDetail(e) {
    const id = e.currentTarget.dataset.id;
    wx.navigateTo({ url: `/pages/event-detail/event-detail?id=${id}` });
  },

  openPostModal() {
    this.setData({ showPostModal: true });
  },

  closePostModal() {
    this.setData({ showPostModal: false });
  },

  selectPostType(e) {
    this.setData({ newPostType: e.currentTarget.dataset.type });
  },

  onPostInput(e) {
    this.setData({ [e.currentTarget.dataset.field]: e.detail.value });
  },

  choosePostPhoto() {
    wx.chooseMedia({
      count: 3,
      mediaType: ['image'],
      success: async (res) => {
        const imgs = [...this.data.newPostImages];
        const prevs = [...this.data.newPostPreviews];
        wx.showLoading({ title: '上传配图...' });
        for (const f of res.tempFiles) {
          try {
            const up = await api.uploadPhoto(f.tempFilePath);
            imgs.push(up.url);
            prevs.push(api.resolveMediaUrl(up.url));
          } catch (e) {
            wx.showToast({ title: e.message || '图片上传失败', icon: 'none' });
          }
        }
        try { wx.hideLoading(); } catch (e) {}
        this.setData({ newPostImages: imgs, newPostPreviews: prevs });
      }
    });
  },

  async submitNewPost() {
    const app = getApp();
    if (!this.data.newPostContent.trim()) {
      wx.showToast({ title: '请输入帖子内容', icon: 'none' });
      return;
    }
    await api.createPost({
      pet_id: app.globalData.currentPetId || null,
      post_type: this.data.newPostType,
      title: this.data.newPostTitle.trim(),
      content: this.data.newPostContent.trim(),
      images: this.data.newPostImages,
      show_location: this.data.newPostType === 'help'
    });
    this.setData({ showPostModal: false, newPostTitle: '', newPostContent: '', newPostImages: [], newPostPreviews: [] });
    wx.showToast({ title: '发布成功！', icon: 'success' });
    if (this.data.activeFeature) await this.loadFeatureData(this.data.activeFeature);
  },

  noop() {},

  onOnboardingClose() {
    this.setData({ showOnboarding: false });
  },

  onPetCreated() {
    this.setData({ showOnboarding: false });
    if (this.data.activeFeature) this.loadFeatureData(this.data.activeFeature);
  }
});
