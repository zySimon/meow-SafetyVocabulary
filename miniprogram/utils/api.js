// miniprogram/utils/api.js
// 高速缓存优先 (SWR) + 并发请求去重 + 离线兜底 API 客户端
const localStore = require('./local-store');

// 短暂断网记忆窗口（6 秒），避免后端未启动时并发请求重复等待超时
let _offlineUntil = 0;

// 内存 GET 响应缓存 & 并发去重表（让首帧与 Tab 切换达到 0ms 零等待流畅度）
const _responseCache = {};
const _inFlight = {};

function getBaseUrl() {
  try {
    const app = getApp();
    return (app && app.globalData && app.globalData.apiBaseUrl) || 'http://127.0.0.1:8000';
  } catch (e) {
    return 'http://127.0.0.1:8000';
  }
}

function getCachedSync(path) {
  if (_responseCache[path] !== undefined) {
    return _responseCache[path];
  }
  try {
    const localVal = localStore.handle('GET', path, null);
    _responseCache[path] = localVal;
    return localVal;
  } catch (e) {
    return null;
  }
}

function invalidateCache(prefix = '') {
  Object.keys(_responseCache).forEach((k) => {
    if (!prefix || k.indexOf(prefix) === 0) {
      delete _responseCache[k];
    }
  });
}

function fallbackLocal(method, path, data, originalErrMsg) {
  try {
    const res = localStore.handle(method, path, data);
    if (method === 'GET') {
      _responseCache[path] = res;
    } else {
      invalidateCache();
    }
    return Promise.resolve(res);
  } catch (localErr) {
    return Promise.reject(new Error((localErr && localErr.message) || originalErrMsg || '请求失败'));
  }
}

function request(method, path, data = null) {
  const m = (method || 'GET').toUpperCase();

  // 并发 GET 去重：防止 app.onLaunch + 页面 onShow 重复打相同接口
  if (m === 'GET' && _inFlight[path]) {
    return _inFlight[path];
  }

  if (Date.now() < _offlineUntil) {
    return fallbackLocal(m, path, data);
  }

  const promise = new Promise((resolve, reject) => {
    const timeoutMs = path && path.indexOf('/api/ai/triage') === 0 ? 15000 : 2500;
    try {
      wx.request({
        url: `${getBaseUrl()}${path}`,
        method: m,
        data,
        timeout: timeoutMs,
        header: { 'Content-Type': 'application/json' },
        success(res) {
          try {
            if (res && res.statusCode >= 200 && res.statusCode < 300) {
              _offlineUntil = 0;
              const body = res.data || {};
              if (m === 'GET') {
                _responseCache[path] = body;
              } else {
                invalidateCache();
              }
              resolve(body);
            } else if (res && res.statusCode >= 500) {
              _offlineUntil = Date.now() + 6000;
              fallbackLocal(m, path, data, `服务异常 (${res.statusCode})`).then(resolve).catch(reject);
            } else {
              const detail = res && res.data && typeof res.data === 'object' ? res.data.detail : '';
              reject(new Error(detail || `请求失败 (${res ? res.statusCode : 'unknown'})`));
            }
          } catch (err) {
            fallbackLocal(m, path, data, err && err.message).then(resolve).catch(reject);
          }
        },
        fail(err) {
          _offlineUntil = Date.now() + 6000;
          fallbackLocal(m, path, data, err && err.errMsg).then(resolve).catch(reject);
        }
      });
    } catch (syncErr) {
      _offlineUntil = Date.now() + 6000;
      fallbackLocal(m, path, data, syncErr && syncErr.message).then(resolve).catch(reject);
    }
  });

  if (m === 'GET') {
    _inFlight[path] = promise;
    const clear = () => {
      if (_inFlight[path] === promise) delete _inFlight[path];
    };
    promise.then(clear, clear);
  }

  return promise;
}

function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return '';
  if (
    url.startsWith('http://') ||
    url.startsWith('https://') ||
    url.startsWith('wxfile://') ||
    url.startsWith('/assets/')
  ) {
    return url;
  }
  if (url.startsWith('/uploads/')) {
    return `${getBaseUrl()}${url}`;
  }
  return url;
}

function uploadPhoto(filePath) {
  if (Date.now() < _offlineUntil) {
    return Promise.resolve({ url: filePath, full_url: filePath, localFallback: true });
  }
  return new Promise((resolve) => {
    try {
      wx.uploadFile({
        url: `${getBaseUrl()}/api/upload`,
        filePath,
        name: 'file',
        timeout: 6000,
        success(res) {
          try {
            const parsed = typeof res.data === 'string' ? JSON.parse(res.data) : res.data;
            if (res.statusCode >= 200 && res.statusCode < 300 && parsed && parsed.url) {
              resolve(parsed);
              return;
            }
          } catch (e) {}
          resolve({ url: filePath, full_url: filePath, localFallback: true });
        },
        fail() {
          _offlineUntil = Date.now() + 6000;
          resolve({ url: filePath, full_url: filePath, localFallback: true });
        }
      });
    } catch (e) {
      resolve({ url: filePath, full_url: filePath, localFallback: true });
    }
  });
}

function exportPetPdf(petId) {
  return new Promise((resolve, reject) => {
    const userDir = wx.env && wx.env.USER_DATA_PATH;
    const opts = {
      url: `${getBaseUrl()}/api/pets/${petId}/export-pdf`,
      success(res) {
        try {
          const targetPath = (res && (res.filePath || res.tempFilePath)) || '';
          if (res && res.statusCode === 200 && targetPath) {
            wx.openDocument({
              filePath: targetPath,
              fileType: 'pdf',
              showMenu: true,
              success: () => resolve(targetPath),
              fail: (e) => reject(new Error((e && e.errMsg) || '打开就诊 PDF 失败'))
            });
          } else {
            reject(new Error(`导出 PDF 失败 (${res ? res.statusCode : 'empty'})`));
          }
        } catch (err) {
          reject(new Error((err && err.message) || 'PDF 处理失败'));
        }
      },
      fail(err) {
        reject(new Error((err && err.errMsg) || '下载 PDF 失败，请检查本地 FastAPI(8000) 是否启动'));
      }
    };
    if (userDir) {
      opts.filePath = `${userDir}/pet_card_${petId}_${Date.now()}.pdf`;
    }
    wx.downloadFile(opts);
  });
}

function collarStatusPath(petId, ownerLat = null, ownerLng = null) {
  const qs = [];
  if (ownerLat !== null && ownerLat !== undefined) qs.push(`owner_lat=${encodeURIComponent(ownerLat)}`);
  if (ownerLng !== null && ownerLng !== undefined) qs.push(`owner_lng=${encodeURIComponent(ownerLng)}`);
  const suffix = qs.length ? `?${qs.join('&')}` : '';
  return `/api/collar/${encodeURIComponent(petId)}/status${suffix}`;
}

module.exports = {
  getBaseUrl,
  resolveMediaUrl,
  getCachedSync,
  invalidateCache,

  // Pets
  listPets: () => request('GET', '/api/pets'),
  getCachedPetsSync: () => getCachedSync('/api/pets'),
  createPet: (payload) => request('POST', '/api/pets', payload),
  updatePet: (id, payload) => request('PATCH', `/api/pets/${id}`, payload),
  getPetCard: (id, view = 'owner') => request('GET', `/api/pets/${id}/card?view=${view}`),
  getPetStats: (id) => request('GET', `/api/pets/${id}/stats`),
  getCachedPetStatsSync: (id) => getCachedSync(`/api/pets/${id}/stats`),
  getWeightTrend: (id) => request('GET', `/api/pets/${id}/weight-trend`),
  getCachedWeightTrendSync: (id) => getCachedSync(`/api/pets/${id}/weight-trend`),
  exportPetPdf,

  // Records
  listRecords: (petId, category = 'all') =>
    request('GET', `/api/records?pet_id=${encodeURIComponent(petId || '')}&category=${encodeURIComponent(category)}`),
  getCachedRecordsSync: (petId, category = 'all') =>
    getCachedSync(`/api/records?pet_id=${encodeURIComponent(petId || '')}&category=${encodeURIComponent(category)}`),
  createRecord: (payload) => request('POST', '/api/records', payload),
  uploadPhoto,

  // Reminders
  listReminders: (petId = '', status = 'all') =>
    request('GET', `/api/reminders?pet_id=${encodeURIComponent(petId)}&status=${encodeURIComponent(status)}`),
  getCachedRemindersSync: (petId = '', status = 'all') =>
    getCachedSync(`/api/reminders?pet_id=${encodeURIComponent(petId)}&status=${encodeURIComponent(status)}`),
  createReminder: (payload) => request('POST', '/api/reminders', payload),
  reminderAction: (id, payload) => request('POST', `/api/reminders/${id}/action`, payload),

  // AI Triage
  runAiTriage: (payload) => request('POST', '/api/ai/triage', payload),
  listAiHistory: (petId = '') => request('GET', `/api/ai/triage/history?pet_id=${encodeURIComponent(petId)}`),
  getCachedAiHistorySync: (petId = '') => getCachedSync(`/api/ai/triage/history?pet_id=${encodeURIComponent(petId)}`),
  saveTriageRecord: (logId) => request('POST', `/api/ai/triage/${logId}/save-record`, {}),
  createTriageReminder: (logId, payload = {}) => request('POST', `/api/ai/triage/${logId}/create-reminder`, payload),

  // Community & Local
  listPosts: (postType = 'all') => request('GET', `/api/posts?post_type=${encodeURIComponent(postType)}`),
  createPost: (payload) => request('POST', '/api/posts', payload),
  likePost: (id) => request('POST', `/api/posts/${id}/like`, {}),
  createComment: (postId, payload) => request('POST', `/api/posts/${postId}/comments`, payload),
  saveCommentToPet: (commentId, payload) => request('POST', `/api/comments/${commentId}/save-to-pet`, payload),
  listLocalGroups: () => request('GET', '/api/local/groups'),
  toggleJoinGroup: (id) => request('POST', `/api/local/groups/${id}/join`, {}),
  listEvents: () => request('GET', '/api/events'),
  getEventDetail: (id) => request('GET', `/api/events/${id}`),
  registerEvent: (id, payload) => request('POST', `/api/events/${id}/register`, payload),
  checkinEvent: (id, payload) => request('POST', `/api/events/${id}/checkin`, payload),

  // Pet Discussion Groups
  listDiscussions: (species = 'all', joinedOnly = false, search = '') =>
    request(
      'GET',
      `/api/discussions?species=${encodeURIComponent(species)}&joined_only=${joinedOnly ? 'true' : 'false'}&search=${encodeURIComponent(search)}`
    ),
  createDiscussion: (payload) => request('POST', '/api/discussions', payload),
  getDiscussionDetail: (id) => request('GET', `/api/discussions/${id}`),
  toggleJoinDiscussion: (id) => request('POST', `/api/discussions/${id}/join`, {}),
  postDiscussionMessage: (id, payload) => request('POST', `/api/discussions/${id}/messages`, payload),
  saveDiscussionMsgToPet: (msgId, payload) => request('POST', `/api/discussions/messages/${msgId}/save-to-pet`, payload),

  // Smart Collar GPS & Health Monitoring
  getCollarStatus: (petId, ownerLat = null, ownerLng = null) =>
    request('GET', collarStatusPath(petId, ownerLat, ownerLng)),
  getCachedCollarStatusSync: (petId, ownerLat = null, ownerLng = null) =>
    getCachedSync(collarStatusPath(petId, ownerLat, ownerLng)),
  pushCollarTelemetry: (petId, payload) => request('POST', `/api/collar/${encodeURIComponent(petId)}/telemetry`, payload),
  simulateCollarMove: (petId, payload = {}) => request('POST', `/api/collar/${encodeURIComponent(petId)}/simulate-move`, payload),
  updateCollarFence: (petId, payload) => request('PATCH', `/api/collar/${encodeURIComponent(petId)}/fence`, payload),
  updateCollarSettings: (petId, payload) => request('PATCH', `/api/collar/${encodeURIComponent(petId)}/settings`, payload),
  syncCollarHealth: (petId) => request('POST', `/api/collar/${encodeURIComponent(petId)}/sync-health`, {})
};
